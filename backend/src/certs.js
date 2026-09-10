import { mkdir, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";

const CERT_DIR = join(process.cwd(), "data", "certs");
await mkdir(CERT_DIR, { recursive: true });

function pathFor(id) {
  return join(CERT_DIR, `${id}.json`);
}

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
  await writeFile(pathFor(cert.id), JSON.stringify(cert, null, 2));
  return cert;
}

export async function getCert(id) {
  try {
    return JSON.parse(await readFile(pathFor(id), "utf8"));
  } catch {
    return null;
  }
}

export async function listCerts(userId) {
  let files = [];
  try {
    files = await readdir(CERT_DIR);
  } catch {
    return [];
  }
  const certs = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const cert = JSON.parse(await readFile(join(CERT_DIR, file), "utf8"));
      if (cert.userId === userId) certs.push(cert);
    } catch {
      /* ignore */
    }
  }
  certs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return certs;
}

export async function removeCert(id) {
  await unlink(pathFor(id)).catch(() => {});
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
