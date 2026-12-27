import * as kv from "./kv.js";

export function publicCert(cert, { includeSecrets = false } = {}) {
  const base = {
    id: cert.id,
    userId: cert.userId,
    domains: cert.domains,
    status: cert.status,
    mode: cert.mode,
    ca: cert.ca || "letsencrypt",
    source: cert.source || "web",
    demo: Boolean(cert.demo),
    issuedAt: cert.issuedAt,
    notAfter: cert.notAfter,
    issuer: cert.issuer,
    revokedAt: cert.revokedAt || null,
    revokedByAdmin: Boolean(cert.revokedByAdmin),
    createdAt: cert.createdAt,
    reminder: Boolean(cert.reminder),
    autoRenew: Boolean(cert.autoRenew),
    verificationType: cert.verificationType || null,
    lastRenewedAt: cert.lastRenewedAt || null,
    renewError: cert.renewError || null,
  };
  if (!includeSecrets) return base;
  return {
    ...base,
    certificate: cert.certificate,
    intermediate: cert.intermediate,
    chain: cert.chain,
    privateKey: cert.privateKey,
  };
}

// The ledger keeps one entry for every certificate ever issued, so totals stay
// right after a member deletes theirs. It never holds certificates or keys.
function ledgerEntry(cert, deletedAt = null) {
  return {
    id: cert.id,
    userId: cert.userId,
    domains: cert.domains,
    ca: cert.ca || "letsencrypt",
    source: cert.source || "web",
    demo: Boolean(cert.demo),
    status: cert.status,
    issuedAt: cert.createdAt || Date.parse(cert.issuedAt) || null,
    notAfter: cert.notAfter,
    autoRenew: Boolean(cert.autoRenew),
    renewedFrom: cert.renewedFrom || null,
    renewError: cert.renewError || null,
    deletedAt,
  };
}

export async function listLedger() {
  const entries = new Map((await kv.list("ledger")).map((row) => [row.id, row.value]));
  // Covers certificates issued before the ledger existed.
  for (const cert of await listEveryCert()) entries.set(cert.id, ledgerEntry(cert));
  return [...entries.values()].sort((a, b) => (b.issuedAt || 0) - (a.issuedAt || 0));
}

export async function saveCert(cert) {
  await kv.put("certs", cert.id, cert);
  // The certificate itself is safe by now, so a failure here must not lose it.
  await kv.put("ledger", cert.id, ledgerEntry(cert)).catch((err) => console.error("ledger", cert.id, err.message));
  return cert;
}

export function getCert(id) {
  return kv.get("certs", id);
}

export async function listEveryCert() {
  return (await kv.list("certs")).map((row) => row.value);
}

export async function listCerts(userId) {
  const certs = (await listEveryCert()).filter((cert) => cert.userId === userId);
  return certs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function removeCert(cert) {
  await kv.put("ledger", cert.id, ledgerEntry(cert, Date.now()));
  await kv.del("certs", cert.id);
}

export function certFromOrder(order) {
  const issued = order.certificate || {};
  return {
    id: order.id,
    userId: order.userId,
    accountEmail: order.email,
    domains: order.domains,
    status: "active",
    mode: order.mode,
    ca: order.ca || "letsencrypt",
    source: order.source || "web",
    demo: Boolean(order.demo),
    certificateUrl: order.certificateUrl || issued.certificateUrl || null,
    certificate: issued.certificate,
    intermediate: issued.intermediate,
    chain: issued.chain,
    privateKey: issued.privateKey,
    notAfter: issued.notAfter,
    issuer: issued.issuer,
    issuedAt: issued.issuedAt,
    createdAt: Date.now(),
    revokedAt: null,
    reminder: Boolean(order.reminder),
    autoRenew: Boolean(order.autoRenew),
    notifyEmail: order.email,
    verificationType: order.verificationType || null,
  };
}
