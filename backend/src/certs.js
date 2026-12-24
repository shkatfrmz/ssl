import * as kv from "./kv.js";

export function publicCert(cert, { includeSecrets = false } = {}) {
  const base = {
    id: cert.id,
    userId: cert.userId,
    domains: cert.domains,
    status: cert.status,
    mode: cert.mode,
    demo: Boolean(cert.demo),
    issuedAt: cert.issuedAt,
    notAfter: cert.notAfter,
    issuer: cert.issuer,
    revokedAt: cert.revokedAt || null,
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

export async function saveCert(cert) {
  await kv.put("certs", cert.id, cert);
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

export function removeCert(id) {
  return kv.del("certs", id);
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
