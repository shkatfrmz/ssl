// The public API for scripts. It accepts API keys only, and API keys work
// nowhere else, so a leaked key can't reach account or administrator pages.
import { ownerOfKey } from "./apikeys.js";
import { getCert, listCerts, saveCert } from "./certs.js";
import { limit } from "./limits.js";
import { assertNotSuspended } from "./moderation.js";
import { getUser } from "./users.js";

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

const yes = (value) => value === true || ["true", "yes", "1"].includes(String(value).toLowerCase());

export function csrFromPem(pem) {
  if (!pem) return null;
  const match = String(pem).match(/^\s*-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----([A-Za-z0-9+/=\s]+)-----END (?:NEW )?CERTIFICATE REQUEST-----\s*$/);
  if (!match || match[1].length > 20_000) throw fail(400, "csr must be one certificate request in PEM format.");
  return Buffer.from(match[1], "base64").toString("base64url");
}

// Key owners always act as ordinary members, even administrators.
async function requireKeyOwner(req) {
  const user = await getUser(await ownerOfKey(req));
  if (!user) throw fail(401, "Account not found.");
  await assertNotSuspended(user.id);
  await limit("apiUser", user.id);
  return { ...user, role: "user", smtp: {}, dns: { provider: "none" } };
}

function orderView(order) {
  return {
    id: order.id,
    status: order.status,
    domains: order.domains,
    provider: order.ca,
    verification: order.verificationType,
    challenges: order.challenges.map((c) =>
      c.type === "dns-01"
        ? { domain: c.domain, recordName: c.recordName, recordType: "TXT", recordValue: c.recordValue }
        : { domain: c.domain, url: c.fileUrl, path: c.filePath, contents: c.keyAuthorization }
    ),
  };
}

// The same facts as plain lines, so shell scripts need no JSON parser.
function orderLines(order) {
  const lines = order.challenges.map((c) =>
    c.type === "dns-01" ? `TXT ${c.recordName} ${c.recordValue}` : `FILE ${c.token} ${c.keyAuthorization}`
  );
  return [`ORDER ${order.id}`, ...lines, ""].join("\n");
}

function certView(cert, full) {
  const view = {
    id: cert.id,
    domains: cert.domains,
    provider: cert.ca || "letsencrypt",
    status: cert.status,
    issuedAt: cert.issuedAt,
    expiresAt: cert.notAfter ? new Date(cert.notAfter).toISOString() : null,
  };
  if (!full) return view;
  return { ...view, certificate: cert.certificate, chain: cert.chain, privateKey: cert.privateKey || null };
}

// A script replaces its own certificates, so the older one needs no reminders.
async function retireOlder(cert) {
  const names = [...cert.domains].sort().join();
  for (const other of await listCerts(cert.userId)) {
    if (other.id === cert.id || other.source !== "api" || other.status !== "active") continue;
    if ([...other.domains].sort().join() !== names) continue;
    await saveCert({ ...other, status: "replaced", replacedBy: cert.id });
  }
}

export async function handleV1(req, res, pathname, { json, readBody, openOrder, checkOrder, issueOrder, ownedOrder }) {
  const plain = String(req.headers.accept || "").includes("text/plain");
  const send = (status, body, text) => {
    if (!plain || text === undefined) return json(res, status, body);
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(text);
  };

  try {
    const user = await requireKeyOwner(req);
    const route = pathname.slice("/api/v1/".length);
    const [kind, id, action, ...rest] = route.split("/");
    if (rest.length || (id && !/^[0-9a-f-]{36}$/i.test(id))) throw fail(404, "Not found.");

    if (kind === "orders" && !id && req.method === "POST") {
      const body = await readBody(req);
      if (body.provider && !["letsencrypt", "google"].includes(body.provider)) {
        throw fail(400, 'provider must be "letsencrypt" or "google".');
      }
      const domains = Array.isArray(body.domains) ? body.domains.join(",") : body.domains;
      const order = await openOrder(
        user,
        { domains, ca: body.provider, verificationType: body.verification, agreeTos: yes(body.agreeTos), reminder: true },
        { source: "api", csr: csrFromPem(body.csr) }
      );
      return send(201, orderView(order), orderLines(order));
    }
    if (kind === "orders" && id && !action && req.method === "GET") {
      const order = await ownedOrder(id, user);
      return send(200, orderView(order), orderLines(order));
    }
    if (kind === "orders" && action === "check" && req.method === "POST") {
      const { status, body } = await checkOrder(id, user);
      const reasons = (body.failures || []).map((f) => `${f.domain}: ${f.errors.join(" ")}`);
      const result = body.ok ? body : { error: body.message, failures: body.failures };
      return send(status, result, [body.message, ...reasons, ""].join("\n"));
    }
    if (kind === "orders" && action === "issue" && req.method === "POST") {
      await issueOrder(id, user);
      const cert = await getCert(id);
      if (!cert) throw fail(404, "This certificate was deleted.");
      await retireOlder(cert).catch((err) => console.error("retire older", err.message));
      return send(200, certView(cert, true), cert.chain);
    }
    if (kind === "certificates" && !id && req.method === "GET") {
      const certs = await listCerts(user.id);
      return send(200, { certificates: certs.map((cert) => certView(cert)) });
    }
    if (kind === "certificates" && id && !action && req.method === "GET") {
      const cert = await getCert(id);
      if (!cert || cert.userId !== user.id) throw fail(404, "Certificate not found.");
      return send(200, certView(cert, true), cert.chain);
    }
    throw fail(404, "Not found.");
  } catch (err) {
    const message = err.message || "Unexpected server error.";
    return send(err.status || 500, { error: message }, `${message}\n`);
  }
}
