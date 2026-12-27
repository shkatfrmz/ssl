import { randomUUID } from "node:crypto";
import { accountFor, listUsers } from "./users.js";
import { listEveryCert, saveCert, certFromOrder } from "./certs.js";
import { saveOrder } from "./store.js";
import { publishChallenges, cleanupChallenges } from "./dns.js";
import { notifyExpiry, notifyRenewed } from "./notify.js";
import { assertGoogleOn } from "./google.js";
import { assertNotBlocked, listSuspended, recordFailure } from "./moderation.js";

const EXPIRY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

function expiryMs(cert) {
  if (!cert.notAfter) return 0;
  const t = Date.parse(cert.notAfter);
  return Number.isFinite(t) ? t : 0;
}

function daysLeft(cert) {
  const t = expiryMs(cert);
  if (!t) return 999;
  return Math.max(0, Math.ceil((t - Date.now()) / (24 * 60 * 60 * 1000)));
}

export async function listAllCerts() {
  const users = new Map((await listUsers()).map((user) => [user.id, accountFor(user)]));
  const suspended = await listSuspended();
  const certs = await listEveryCert();
  return certs
    .filter((cert) => users.has(cert.userId) && !suspended.has(cert.userId))
    .map((cert) => ({ user: users.get(cert.userId), cert }));
}

async function sendExpiryNotice(user, cert) {
  if (cert.status !== "active" || cert.demo) return;
  if (user.notify?.onExpiry === false && !cert.reminder) return;
  const left = daysLeft(cert);
  if (left > 7) return;
  const last = cert.lastExpiryNoticeAt || 0;
  if (Date.now() - last < 20 * 60 * 60 * 1000) return;
  try {
    await notifyExpiry(user, cert, left);
    cert.lastExpiryNoticeAt = Date.now();
    await saveCert(cert);
  } catch (err) {
    console.error("expiry mail failed", cert.id, err.message);
  }
}

export async function renewCertificate(user, cert, { clientFor, acmMode }) {
  if (cert.status !== "active") {
    throw Object.assign(new Error("Only active certificates can be renewed."), { status: 400 });
  }
  if (cert.demo) {
    const notAfter = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toUTCString();
    cert.notAfter = notAfter;
    cert.issuedAt = new Date().toISOString();
    cert.lastRenewedAt = Date.now();
    cert.renewError = null;
    await saveCert(cert);
    try {
      await notifyRenewed(user, cert);
    } catch {
      /* ignore demo mail failures */
    }
    return cert;
  }

  await assertNotBlocked(cert.domains);
  const dns = user.dns || {};
  const canAutoDns = dns.provider === "cloudflare" && dns.token;
  const verificationType = canAutoDns
    ? "dns"
    : cert.verificationType || (cert.domains.some((d) => String(d).startsWith("*.")) ? "dns" : "http");
  if (verificationType === "dns" && !canAutoDns) {
    throw Object.assign(
      new Error("Store a Cloudflare API token in Settings so SSLgenro can publish TXT records without a second manual step."),
      { status: 400 }
    );
  }
  if (verificationType === "http") {
    throw Object.assign(
      new Error("Unattended renew needs DNS API credentials. HTTP-01 always uses a new token, so the original file cannot be reused."),
      { status: 400 }
    );
  }

  const mode = cert.mode === "staging" ? "staging" : acmMode || "live";
  if (cert.ca === "google") await assertGoogleOn(mode);
  const client = clientFor(cert.accountEmail || user.email, mode, cert.ca);
  const { orderUrl, challenges } = await client.startOrder(cert.domains, verificationType, user.id);
  let published = [];
  try {
    if (verificationType === "dns") {
      published = await publishChallenges(dns, challenges);
      await new Promise((r) => setTimeout(r, 8000));
    }
    await client.ensureAccount();
    for (const challenge of challenges) {
      await client.validateChallenge(challenge.url);
    }
    await client.waitReady(orderUrl);
    const certificate = await client.issueCertificate(orderUrl, cert.domains);
    const id = randomUUID();
    const nextOrder = {
      id,
      userId: user.id,
      status: "issued",
      domains: cert.domains,
      email: cert.accountEmail || user.email,
      verificationType,
      reminder: Boolean(cert.reminder),
      autoRenew: true,
      mode: cert.mode,
      ca: cert.ca,
      demo: false,
      createdAt: Date.now(),
      orderUrl,
      challenges,
      certificate,
      certificateUrl: certificate.certificateUrl,
    };
    await saveOrder(nextOrder);
    const stored = certFromOrder(nextOrder);
    stored.autoRenew = true;
    stored.reminder = Boolean(cert.reminder);
    stored.notifyEmail = cert.notifyEmail || user.email;
    stored.verificationType = verificationType;
    stored.renewedFrom = cert.id;
    stored.lastRenewedAt = Date.now();
    await saveCert(stored);
    cert.status = "replaced";
    cert.replacedBy = stored.id;
    cert.renewError = null;
    await saveCert(cert);
    try {
      await notifyRenewed(user, stored);
    } catch (err) {
      console.error("renew mail failed", stored.id, err.message);
    }
    return stored;
  } finally {
    await cleanupChallenges(dns, published);
  }
}

// budgetMs stops new renewals from starting late in a time-limited serverless
// run. Anything skipped is picked up next time, least recently tried first.
export async function runMaintenance({ clientFor, acmMode, budgetMs = Infinity }) {
  const rows = await listAllCerts();
  rows.sort((a, b) => (a.cert.lastRenewAttemptAt || 0) - (b.cert.lastRenewAttemptAt || 0));
  const now = Date.now();
  for (const { user, cert } of rows) {
    if (cert.status !== "active") continue;
    await sendExpiryNotice(user, cert);
    const exp = expiryMs(cert);
    const due = cert.autoRenew && exp && exp - now <= EXPIRY_WINDOW_MS;
    if (!due) continue;
    if (Date.now() - now > budgetMs) continue;
    const lastTry = cert.lastRenewAttemptAt || 0;
    if (now - lastTry < 6 * 60 * 60 * 1000) continue;
    cert.lastRenewAttemptAt = now;
    await saveCert(cert);
    try {
      await renewCertificate(user, cert, { clientFor, acmMode });
    } catch (err) {
      cert.renewError = err.message;
      await saveCert(cert);
      await recordFailure({ id: cert.id, userId: user.id, domains: cert.domains, step: "renewal", message: err.message });
      console.error("auto-renew failed", cert.id, err.message);
    }
  }
}

export function startMaintenance({ clientFor, acmMode }) {
  const tick = () => runMaintenance({ clientFor, acmMode }).catch((err) => console.error("maintenance", err));
  setTimeout(tick, 15_000);
  setInterval(tick, 60 * 60 * 1000);
}
