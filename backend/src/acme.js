import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  X509Certificate,
} from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCsrDer } from "./csr.js";

const DIRECTORY_URLS = {
  live: "https://acme-v02.api.letsencrypt.org/directory",
  staging: "https://acme-staging-v02.api.letsencrypt.org/directory",
};

const ACCOUNT_DIR = join(process.cwd(), "data", "accounts");
await mkdir(ACCOUNT_DIR, { recursive: true });

function b64url(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return bytes.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlJson(obj) {
  return b64url(JSON.stringify(obj));
}

function jwkThumbprint(jwk) {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  return b64url(createHash("sha256").update(canonical).digest());
}

function encodeLength(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derSequence(...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x30]), encodeLength(body.length), body]);
}

function derInteger(buf) {
  let bytes = Buffer.from(buf);
  if (bytes[0] & 0x80) bytes = Buffer.concat([Buffer.from([0x00]), bytes]);
  return Buffer.concat([Buffer.from([0x02]), encodeLength(bytes.length), bytes]);
}

function derBitString(buf) {
  const body = Buffer.concat([Buffer.from([0x00]), buf]);
  return Buffer.concat([Buffer.from([0x03]), encodeLength(body.length), body]);
}

function derOctetString(buf) {
  return Buffer.concat([Buffer.from([0x04]), encodeLength(buf.length), buf]);
}

function derOid(oid) {
  const parts = oid.split(".").map((n) => parseInt(n, 10));
  const bytes = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const stack = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      stack.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    bytes.push(...stack);
  }
  const body = Buffer.from(bytes);
  return Buffer.concat([Buffer.from([0x06]), encodeLength(body.length), body]);
}

function derUtf8(str) {
  const body = Buffer.from(str, "utf8");
  return Buffer.concat([Buffer.from([0x0c]), encodeLength(body.length), body]);
}

function derSet(...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x31]), encodeLength(body.length), body]);
}

function derContext(tag, constructed, ...parts) {
  const body = Buffer.concat(parts);
  const first = (constructed ? 0xa0 : 0x80) | tag;
  return Buffer.concat([Buffer.from([first]), encodeLength(body.length), body]);
}

function buildCsrDer(domains, privateKey, publicSpki) {
  const cn = domains[0].replace(/^\*\./, "");
  const version = derInteger(Buffer.from([0x00]));
  const subject = derSequence(derSet(derSequence(derOid("2.5.4.3"), derUtf8(cn))));
  const sanValues = domains.map((d) => {
    const dns = Buffer.from(d, "ascii");
    return Buffer.concat([Buffer.from([0x82]), encodeLength(dns.length), dns]);
  });
  const sanExt = derSequence(derOid("2.5.29.17"), derOctetString(derSequence(...sanValues)));
  const extReq = derSequence(derOid("1.2.840.113549.1.9.14"), derSet(derSequence(sanExt)));
  const attributes = derContext(0, true, extReq);
  const certificationRequestInfo = derSequence(version, subject, publicSpki, attributes);
  const sig = cryptoSign("sha256", certificationRequestInfo, {
    key: privateKey,
    dsaEncoding: "der",
  });
  const alg = derSequence(derOid("1.2.840.10045.4.3.2"));
  return derSequence(certificationRequestInfo, alg, derBitString(sig));
}

export class AcmeClient {
  constructor({ email, mode = "live" }) {
    this.email = email.toLowerCase();
    this.mode = mode === "staging" ? "staging" : "live";
    this.directory = null;
    this.nonce = null;
    this.accountUrl = null;
    this.accountKey = null;
    this.jwk = null;
  }

  accountPath() {
    const hash = createHash("sha256").update(`${this.mode}:${this.email}`).digest("hex").slice(0, 16);
    return join(ACCOUNT_DIR, `${hash}.json`);
  }

  async loadOrCreateAccountKey() {
    const path = this.accountPath();
    try {
      const saved = JSON.parse(await readFile(path, "utf8"));
      this.accountKey = createPrivateKey(saved.privateKeyPem);
      this.accountUrl = saved.accountUrl || null;
    } catch {
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      this.accountKey = privateKey;
      this.accountUrl = null;
    }
    const jwk = createPublicKey(this.accountKey).export({ format: "jwk" });
    this.jwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  }

  async persistAccount() {
    const pem = this.accountKey.export({ type: "pkcs8", format: "pem" });
    await writeFile(
      this.accountPath(),
      JSON.stringify(
        { email: this.email, mode: this.mode, accountUrl: this.accountUrl, privateKeyPem: pem },
        null,
        2
      )
    );
  }

  async fetchDirectory() {
    const res = await fetch(DIRECTORY_URLS[this.mode], {
      headers: { "User-Agent": "SSLgenro/1.0" },
    });
    if (!res.ok) throw new Error(`Could not reach Let's Encrypt directory (${res.status}).`);
    this.directory = await res.json();
    this.nonce = res.headers.get("replay-nonce") || this.nonce;
  }

  async freshNonce() {
    if (this.nonce) {
      const n = this.nonce;
      this.nonce = null;
      return n;
    }
    const res = await fetch(this.directory.newNonce, {
      method: "HEAD",
      headers: { "User-Agent": "SSLgenro/1.0" },
    });
    const n = res.headers.get("replay-nonce");
    if (!n) throw new Error("Let's Encrypt did not return a nonce.");
    return n;
  }

  signPayload(protectedHeader, payload) {
    const prot = b64urlJson(protectedHeader);
    const pay = payload === "" ? "" : b64urlJson(payload);
    const sig = cryptoSign("sha256", Buffer.from(`${prot}.${pay}`), {
      key: this.accountKey,
      dsaEncoding: "ieee-p1363",
    });
    return { protected: prot, payload: pay, signature: b64url(sig) };
  }

  async post(url, payload, { kid = true, accept } = {}) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const nonce = await this.freshNonce();
      const header = { alg: "ES256", nonce, url };
      if (kid && this.accountUrl) header.kid = this.accountUrl;
      else header.jwk = this.jwk;
      const body = payload === undefined ? this.signPayload(header, "") : this.signPayload(header, payload);
      const headers = {
        "Content-Type": "application/jose+json",
        "User-Agent": "SSLgenro/1.0",
      };
      if (accept) headers.Accept = accept;
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      this.nonce = res.headers.get("replay-nonce") || this.nonce;
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }
      if (res.status === 400 && String(data?.type || "").includes("badNonce")) continue;
      return { res, data, location: res.headers.get("location"), text };
    }
    throw new Error("Let's Encrypt rejected the request (bad nonce).");
  }

  async ensureAccount() {
    await this.loadOrCreateAccountKey();
    await this.fetchDirectory();
    if (this.accountUrl) {
      const { res } = await this.post(this.accountUrl, undefined);
      if (res.ok) return;
    }
    const { res, data, location } = await this.post(
      this.directory.newAccount,
      {
        termsOfServiceAgreed: true,
        contact: [`mailto:${this.email}`],
      },
      { kid: false }
    );
    if (!res.ok && res.status !== 201) {
      const msg = data?.detail || "Could not create a Let's Encrypt account.";
      throw Object.assign(new Error(msg), { status: 502, data });
    }
    this.accountUrl = location || this.accountUrl;
    await this.persistAccount();
  }

  keyAuthorization(token) {
    return `${token}.${jwkThumbprint(this.jwk)}`;
  }

  async createOrder(domains) {
    await this.ensureAccount();
    const { res, data, location } = await this.post(this.directory.newOrder, {
      identifiers: domains.map((value) => ({ type: "dns", value })),
    });
    if (!res.ok && res.status !== 201) {
      const msg = data?.detail || "Let's Encrypt could not create this order.";
      throw Object.assign(new Error(msg), { status: 502, data });
    }
    return { orderUrl: location, order: data };
  }

  async getOrder(orderUrl) {
    const { res, data } = await this.post(orderUrl, undefined);
    if (!res.ok) throw Object.assign(new Error(data?.detail || "Could not load ACME order."), { status: 502, data });
    return data;
  }

  async getAuthorization(url) {
    const { res, data } = await this.post(url, undefined);
    if (!res.ok) throw Object.assign(new Error(data?.detail || "Could not load authorization."), { status: 502, data });
    return data;
  }

  async buildChallenges(order, verificationType) {
    const challenges = [];
    for (const authUrl of order.authorizations) {
      const authz = await this.getAuthorization(authUrl);
      const domain = authz.identifier.value;
      const wildcard = Boolean(authz.wildcard);
      const name = wildcard ? `*.${domain}` : domain;
      const type = verificationType === "dns" ? "dns-01" : "http-01";
      const challenge = (authz.challenges || []).find((c) => c.type === type);
      if (!challenge) {
        throw Object.assign(new Error(`No ${type} challenge available for ${name}.`), { status: 502 });
      }
      const keyAuth = this.keyAuthorization(challenge.token);
      if (type === "http-01") {
        challenges.push({
          domain: name,
          type: "http-01",
          token: challenge.token,
          keyAuthorization: keyAuth,
          url: challenge.url,
          authUrl,
          filePath: `/.well-known/acme-challenge/${challenge.token}`,
          fileUrl: `http://${domain}/.well-known/acme-challenge/${challenge.token}`,
          status: challenge.status,
        });
      } else {
        const digest = b64url(createHash("sha256").update(keyAuth).digest());
        challenges.push({
          domain: name,
          type: "dns-01",
          token: challenge.token,
          keyAuthorization: keyAuth,
          url: challenge.url,
          authUrl,
          recordName: `_acme-challenge.${domain}`,
          recordValue: digest,
          status: challenge.status,
        });
      }
    }
    return challenges;
  }

  async selfTestHttp(challenge) {
    const host = challenge.domain.replace(/^\*\./, "");
    const urls = [
      challenge.fileUrl,
      `http://${host}/.well-known/acme-challenge/${challenge.token}`,
    ];
    const errors = [];
    const seen = new Set();
    for (const url of urls) {
      if (seen.has(url)) continue;
      seen.add(url);
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(url, {
          redirect: "follow",
          signal: controller.signal,
          headers: { "User-Agent": "SSLgenro-selftest/1.0" },
        });
        clearTimeout(timer);
        const text = (await res.text()).trim();
        if (res.ok && text === challenge.keyAuthorization) return { ok: true, url, body: text };
        errors.push(`${url} returned HTTP ${res.status} with unexpected content.`);
      } catch (err) {
        errors.push(`${url}: ${err.message}`);
      }
    }
    return { ok: false, errors };
  }

  async selfTestDns(challenge) {
    const name = challenge.recordName;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, {
        headers: { Accept: "application/dns-json", "User-Agent": "SSLgenro-selftest/1.0" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json();
      const answers = (data.Answer || []).map((a) => String(a.data || "").replace(/"/g, "").trim());
      if (answers.includes(challenge.recordValue)) return { ok: true, answers };
      return { ok: false, errors: [`TXT ${name} currently has: ${answers.join(", ") || "(no record)"}`] };
    } catch (err) {
      return { ok: false, errors: [err.message] };
    }
  }

  async validateChallenge(challengeUrl) {
    const { res, data } = await this.post(challengeUrl, {});
    if (!res.ok) throw Object.assign(new Error(data?.detail || "Let's Encrypt rejected the challenge."), { status: 502, data });
    return data;
  }

  async waitReady(orderUrl, timeoutMs = 90000) {
    const start = Date.now();
    let order = await this.getOrder(orderUrl);
    while (Date.now() - start < timeoutMs) {
      if (order.status === "ready" || order.status === "valid") return order;
      if (order.status === "invalid") {
        const details = [];
        for (const url of order.authorizations || []) {
          try {
            const authz = await this.getAuthorization(url);
            const failed = (authz.challenges || []).find((c) => c.status === "invalid");
            details.push(failed?.error?.detail || `Authorization for ${authz.identifier?.value} is ${authz.status}.`);
          } catch {
            /* ignore */
          }
        }
        throw Object.assign(new Error(details.filter(Boolean).join(" ") || "Let's Encrypt marked the order invalid."), {
          status: 400,
        });
      }
      await new Promise((r) => setTimeout(r, 2500));
      order = await this.getOrder(orderUrl);
    }
    throw Object.assign(new Error("Timed out waiting for Let's Encrypt to validate ownership."), { status: 504 });
  }

  async issueCertificate(orderUrl, domains) {
    let order = await this.getOrder(orderUrl);
    if (order.status !== "ready" && order.status !== "valid") {
      order = await this.waitReady(orderUrl);
    }
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const keyPem = privateKey.export({ type: "pkcs8", format: "pem" });
    const csrDer = await createCsrDer(domains, keyPem);
    const csr = b64url(csrDer);
    const { res, data } = await this.post(order.finalize, { csr });
    if (!res.ok) {
      throw Object.assign(new Error(data?.detail || "Could not finalize the certificate order."), { status: 502, data });
    }
    let current = data;
    const start = Date.now();
    while (current.status !== "valid") {
      if (current.status === "invalid") {
        throw Object.assign(new Error(current?.error?.detail || "Certificate finalization failed."), { status: 400 });
      }
      if (Date.now() - start > 90000) {
        throw Object.assign(new Error("Timed out waiting for the certificate to be issued."), { status: 504 });
      }
      await new Promise((r) => setTimeout(r, 2000));
      current = await this.getOrder(orderUrl);
    }
    const certUrl = current.certificate;
    this.lastCertificateUrl = certUrl;
    const { text } = await this.post(certUrl, undefined, { accept: "application/pem-certificate-chain" });
    return this.packCertificate(text, privateKey, domains);
  }

  packCertificate(chainPem, privateKey, domains) {
    const blocks = chainPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
    const leaf = blocks[0] || "";
    const intermediate = blocks.slice(1).join("\n");
    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" });
    let notAfter = null;
    let issuer = null;
    try {
      const x509 = new X509Certificate(leaf);
      notAfter = x509.validTo;
      issuer = x509.issuer;
    } catch {
      /* ignore */
    }
    return {
      certificate: leaf,
      intermediate,
      chain: `${blocks.join("\n\n")}\n`,
      privateKey: privateKeyPem,
      domains,
      notAfter,
      issuer,
      issuedAt: new Date().toISOString(),
      certificateUrl: this.lastCertificateUrl || null,
    };
  }

  async revokeCertificate(pem, reason = 1) {
    await this.ensureAccount();
    const derB64 = pem
      .replace(/-----BEGIN CERTIFICATE-----/, "")
      .replace(/-----END CERTIFICATE-----/, "")
      .replace(/\s+/g, "");
    const der = Buffer.from(derB64, "base64");
    const { res, data } = await this.post(this.directory.revokeCert, {
      certificate: b64url(der),
      reason,
    });
    if (!res.ok && res.status !== 200) {
      const already = String(data?.type || "").includes("alreadyRevoked");
      if (already) return { already: true };
      throw Object.assign(new Error(data?.detail || "Let's Encrypt could not revoke this certificate."), {
        status: 502,
        data,
      });
    }
    return { ok: true };
  }
}
