import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  X509Certificate,
} from "node:crypto";
import * as kv from "./kv.js";
import { createCsrDer } from "./csr.js";
import { pool } from "./pool.js";

export const PROVIDERS = {
  letsencrypt: {
    name: "Let's Encrypt",
    live: "https://acme-v02.api.letsencrypt.org/directory",
    staging: "https://acme-staging-v02.api.letsencrypt.org/directory",
  },
  google: {
    name: "Google Trust Services",
    live: "https://dv.acme-v02.api.pki.goog/directory",
    staging: "https://dv.acme-v02.test-api.pki.goog/directory",
  },
};

const PROOF_TTL_SEC = 90 * 24 * 60 * 60;

// Let's Encrypt accounts follow the contact email. Google allows one account
// per setup key, so the whole site shares one.
export function accountRecordId({ ca, mode, email }) {
  if (ca === "google") return `google-${mode}`;
  return createHash("sha256").update(`${mode}:${email}`).digest("hex").slice(0, 16);
}

const proofId = (authUrl) => createHash("sha256").update(authUrl).digest("hex");

export async function pruneProofs() {
  const oldest = Date.now() - PROOF_TTL_SEC * 1000;
  for (const { id, value } of await kv.list("proofs")) if (value.at < oldest) await kv.del("proofs", id);
}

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

export class AcmeClient {
  constructor({ email, mode = "live", ca = "letsencrypt" }) {
    this.ca = ca === "google" ? "google" : "letsencrypt";
    this.provider = PROVIDERS[this.ca];
    this.email = email.toLowerCase();
    this.mode = mode === "staging" ? "staging" : "live";
    this.directory = null;
    this.nonces = [];
    this.accountUrl = null;
    this.accountKey = null;
    this.jwk = null;
  }

  accountId() {
    return accountRecordId(this);
  }

  async send(url, options) {
    try {
      return await fetch(url, options);
    } catch {
      throw Object.assign(new Error(`Could not connect to ${this.provider.name}.`), { status: 502 });
    }
  }

  useAccountKey(key) {
    this.accountKey = key;
    const jwk = createPublicKey(key).export({ format: "jwk" });
    this.jwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  }

  async loadOrCreateAccountKey() {
    const saved = await kv.get("accounts", this.accountId());
    if (saved) {
      this.useAccountKey(createPrivateKey(saved.privateKeyPem));
      this.accountUrl = saved.accountUrl || null;
    } else {
      this.useAccountKey(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey);
      this.accountUrl = null;
    }
  }

  async persistAccount(extra = {}) {
    const pem = this.accountKey.export({ type: "pkcs8", format: "pem" });
    await kv.put("accounts", this.accountId(), {
      email: this.email,
      mode: this.mode,
      accountUrl: this.accountUrl,
      privateKeyPem: pem,
      ...extra,
    });
  }

  async fetchDirectory() {
    const res = await this.send(this.provider[this.mode], {
      headers: { "User-Agent": "SSLgenro/1.0" },
    });
    if (!res.ok) throw new Error(`${this.provider.name} is not responding (${res.status}).`);
    this.directory = await res.json();
    this.keepNonce(res);
  }

  keepNonce(res) {
    const nonce = res.headers.get("replay-nonce");
    if (nonce && this.nonces.length < 20) this.nonces.push(nonce);
  }

  async freshNonce() {
    if (this.nonces.length) return this.nonces.pop();
    const res = await this.send(this.directory.newNonce, {
      method: "HEAD",
      headers: { "User-Agent": "SSLgenro/1.0" },
    });
    const n = res.headers.get("replay-nonce");
    if (!n) throw new Error(`${this.provider.name} did not return a nonce.`);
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
    for (let attempt = 0; attempt < 5; attempt++) {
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
      const res = await this.send(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      this.keepNonce(res);
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }
      if (res.status === 400 && String(data?.type || "").includes("badNonce")) {
        this.nonces = [];
        continue;
      }
      // Asked to slow down. Short waits are normal for certificates with many names.
      const wait = Number(res.headers.get("retry-after"));
      if ([429, 503].includes(res.status) && wait > 0 && wait <= 60 && attempt < 4) {
        await new Promise((done) => setTimeout(done, wait * 1000));
        continue;
      }
      return { res, data, location: res.headers.get("location"), text };
    }
    throw new Error(`${this.provider.name} rejected the request (bad nonce).`);
  }

  async ensureAccount() {
    await this.loadOrCreateAccountKey();
    await this.fetchDirectory();
    if (this.accountUrl) {
      const { res } = await this.post(this.accountUrl, undefined);
      if (res.ok) return;
    }
    if (this.ca === "google") {
      throw Object.assign(new Error("Google Trust Services needs to be connected again in Settings."), { status: 502 });
    }
    await this.createAccount();
    await this.persistAccount();
  }

  async createAccount(binding) {
    const { res, data, location } = await this.post(
      this.directory.newAccount,
      {
        termsOfServiceAgreed: true,
        contact: [`mailto:${this.email}`],
        ...(binding && { externalAccountBinding: this.bindAccount(binding) }),
      },
      { kid: false }
    );
    if (!res.ok || !location) {
      const msg = data?.detail || `Could not create a ${this.provider.name} account.`;
      throw Object.assign(new Error(msg), { status: 502, data });
    }
    this.accountUrl = location;
  }

  bindAccount({ keyId, hmacKey }) {
    const prot = b64urlJson({ alg: "HS256", kid: keyId, url: this.directory.newAccount });
    const pay = b64urlJson(this.jwk);
    const signature = b64url(createHmac("sha256", hmacKey).update(`${prot}.${pay}`).digest());
    return { protected: prot, payload: pay, signature };
  }

  // Creates a new account from a one-time setup key.
  async register(binding) {
    this.useAccountKey(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey);
    this.accountUrl = null;
    await this.fetchDirectory();
    await this.createAccount(binding);
    await this.persistAccount({ enabled: true });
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
      const msg = data?.detail || `${this.provider.name} could not create this order.`;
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

  // Providers remember a passed check and reuse it for the next order on the
  // same account. Accounts can be shared between members here, so each check
  // belongs to the member who started it and nobody else can benefit from it.
  async claimProof(authUrl, authz, type, userId) {
    const id = proofId(authUrl);
    const usable = (authz.challenges || []).some((c) => c.type === type);
    const owner = await kv.get("proofs", id);
    if (owner) return owner.userId === userId && (usable || authz.status === "pending");
    if (authz.status !== "pending") return false;
    if (await kv.put("proofs", id, { userId, at: Date.now() }, { ttl: PROOF_TTL_SEC, onlyNew: true })) return true;
    return (await kv.get("proofs", id))?.userId === userId;
  }

  async assertOwnProofs(challenges, userId) {
    await pool(challenges, 10, async ({ authUrl }) => {
      if ((await kv.get("proofs", proofId(authUrl)))?.userId !== userId) {
        throw Object.assign(new Error("This request is out of date. Start a new one."), { status: 409 });
      }
    });
  }

  async startOrder(domains, verificationType, userId) {
    const type = verificationType === "dns" ? "dns-01" : "http-01";
    for (let attempt = 0; attempt < 3; attempt++) {
      const { orderUrl, order } = await this.createOrder(domains);
      let clean = true;
      const authorizations = await pool(order.authorizations, 10, async (authUrl) => {
        const authz = await this.getAuthorization(authUrl);
        if (!(await this.claimProof(authUrl, authz, type, userId))) {
          clean = false;
          // Cancelling it makes the provider ask for a fresh check next time.
          await this.post(authUrl, { status: "deactivated" });
        }
        return { authUrl, authz };
      });
      if (clean) {
        const challenges = this.buildChallenges(authorizations, type);
        challenges.sort((a, b) => domains.indexOf(a.domain) - domains.indexOf(b.domain));
        return { orderUrl, challenges };
      }
    }
    throw Object.assign(
      new Error(`${this.provider.name} couldn't start a new ownership check for this website. Try again later.`),
      { status: 409 }
    );
  }

  buildChallenges(authorizations, type) {
    const challenges = [];
    for (const { authUrl, authz } of authorizations) {
      const domain = authz.identifier.value;
      const wildcard = Boolean(authz.wildcard);
      const name = wildcard ? `*.${domain}` : domain;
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
    if (!res.ok) throw Object.assign(new Error(data?.detail || `${this.provider.name} rejected the challenge.`), { status: 502, data });
    return data;
  }

  async validateAll(challenges) {
    await pool(challenges, 10, (challenge) => this.validateChallenge(challenge.url));
  }

  async waitReady(orderUrl) {
    const start = Date.now();
    let order = await this.getOrder(orderUrl);
    const timeoutMs = 90_000 + (order.authorizations?.length || 0) * 900;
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
        throw Object.assign(new Error(details.filter(Boolean).join(" ") || `${this.provider.name} marked the order invalid.`), {
          status: 400,
        });
      }
      await new Promise((r) => setTimeout(r, 2500));
      order = await this.getOrder(orderUrl);
    }
    throw Object.assign(new Error(`Timed out waiting for ${this.provider.name} to validate ownership.`), { status: 504 });
  }

  // With a csr the private key stays with whoever made it, and we never see it.
  async issueCertificate(orderUrl, domains, csr = null) {
    let order = await this.getOrder(orderUrl);
    if (order.status !== "ready" && order.status !== "valid") {
      order = await this.waitReady(orderUrl);
    }
    let keyPem = null;
    if (!csr) {
      // Google gives RSA certificates 90 days but ECDSA ones only 60.
      const { privateKey } =
        this.ca === "google"
          ? generateKeyPairSync("rsa", { modulusLength: 2048 })
          : generateKeyPairSync("ec", { namedCurve: "P-256" });
      keyPem = privateKey.export({ type: "pkcs8", format: "pem" });
      csr = b64url(createCsrDer(domains, keyPem));
    }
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
    return this.packCertificate(text, keyPem, domains);
  }

  packCertificate(chainPem, privateKeyPem, domains) {
    const blocks = chainPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
    const leaf = blocks[0] || "";
    const intermediate = blocks.slice(1).join("\n");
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
      throw Object.assign(new Error(data?.detail || `${this.provider.name} could not revoke this certificate.`), {
        status: 502,
        data,
      });
    }
    return { ok: true };
  }
}
