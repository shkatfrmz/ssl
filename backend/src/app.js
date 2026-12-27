import { randomUUID, generateKeyPairSync, createHash, timingSafeEqual } from "node:crypto";
import { listLogins, listSeen, noteSeen, pruneLogins } from "./activity.js";
import { AcmeClient, pruneProofs } from "./acme.js";
import { assertGoogleOn, connectGoogle, googleStatus, setGoogleEnabled } from "./google.js";
import { parseDomains, assertDomains, assertEmail, needsDns } from "./validate.js";
import { saveOrder, getOrder, pruneOrders } from "./store.js";
import {
  createSession,
  destroySession,
  destroySessionsForUser,
  getSession,
  readSessionToken,
  setSessionCookie,
  clearSessionCookie,
} from "./auth.js";
import {
  createUser,
  authenticate,
  getUser,
  getUserByEmail,
  publicUser,
  publicAccount,
  updateSettings,
  setPassword,
  changePassword,
  ensureAdmin,
  isAdmin,
  accountFor,
  listUsers,
} from "./users.js";
import { saveCert, getCert, listCerts, listLedger, removeCert, publicCert, certFromOrder } from "./certs.js";
import { sendMail, smtpReady } from "./mailer.js";
import { adminResetEmail, confirmEmail, resetEmail, testEmail } from "./emails.js";
import {
  assertConfirmed,
  createConfirmToken,
  isConfirmed,
  listConfirmed,
  pruneConfirmTokens,
  readConfirmToken,
  setConfirmed,
} from "./confirm.js";
import { createResetToken, consumeResetToken, pruneResets } from "./resets.js";
import { notifyIssued } from "./notify.js";
import { clientIp, limit } from "./limits.js";
import { siteMailer } from "./sitemail.js";
import {
  addBlock,
  assertNotBlocked,
  assertNotSuspended,
  blockName,
  isSuspended,
  listBlocks,
  listFailures,
  listSuspended,
  pruneFailures,
  recordFailure,
  recordingFailure,
  removeBlock,
  setSuspended,
} from "./moderation.js";
import { pool } from "./pool.js";
import { createApiKey, deleteApiKey, listApiKeys } from "./apikeys.js";
import { handleV1 } from "./api-v1.js";
import { runMaintenance, renewCertificate } from "./renew.js";
import { publishChallenges, cleanupChallenges, verifyCloudflare } from "./dns.js";

// Previews always use the staging directory, so testing cannot use up live limits.
export const ACME_MODE =
  process.env.ACME_MODE === "staging" || process.env.VERCEL_ENV === "preview" ? "staging" : "live";
const MAX_BODY = 1_000_000;

function json(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

// Forms are for shell scripts using the API, which send a key and no cookies.
// Elsewhere only JSON is read, so another website's form can't act for a visitor.
function parseBody(req, raw) {
  if (!raw) return {};
  const form = String(req.headers["content-type"] || "").startsWith("application/x-www-form-urlencoded");
  if (form && String(req.url).startsWith("/api/v1/")) return Object.fromEntries(new URLSearchParams(raw));
  return JSON.parse(raw);
}

// Vercel may parse the body before the handler runs and expose it as req.body.
function preparsedBody(req) {
  if (!("body" in req)) return undefined;
  try {
    const body = req.body;
    if (typeof body === "string" || Buffer.isBuffer(body)) return parseBody(req, String(body));
    return body ?? (req.readableEnded ? {} : undefined);
  } catch {
    throw Object.assign(new Error("Invalid JSON body."), { status: 400 });
  }
}

async function readBody(req) {
  const parsed = preparsedBody(req);
  return parsed === undefined ? readStream(req) : parsed;
}

function readStream(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Request too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(parseBody(req, raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

// What the signed-in person's own pages need to know.
async function userView(user) {
  const account = accountFor(user);
  return {
    ...publicUser(account),
    emailReady: smtpReady(account.smtp || {}) || Boolean(await siteMailer()),
    confirmed: await isConfirmed(account),
  };
}

async function requireUser(req) {
  const token = readSessionToken(req);
  const session = await getSession(token);
  if (!session) {
    throw Object.assign(new Error("Sign in to continue."), { status: 401 });
  }
  const user = await getUser(session.userId);
  if (!user) {
    throw Object.assign(new Error("Account not found."), { status: 401 });
  }
  await assertNotSuspended(user.id);
  await noteSeen(user.id);
  return accountFor(user);
}

function publicOrder(order, extra = {}) {
  return {
    id: order.id,
    status: order.status,
    domains: order.domains,
    email: order.email,
    verificationType: order.verificationType,
    reminder: Boolean(order.reminder),
    autoRenew: Boolean(order.autoRenew),
    autoPublished: Boolean(order.autoPublished),
    autoPublishError: order.autoPublishError || null,
    mode: order.mode,
    ca: order.ca || "letsencrypt",
    demo: Boolean(order.demo),
    createdAt: order.createdAt,
    challenges: (order.challenges || []).map((c) => ({
      domain: c.domain,
      type: c.type,
      token: c.token,
      keyAuthorization: c.keyAuthorization,
      filePath: c.filePath,
      fileUrl: c.fileUrl,
      recordName: c.recordName,
      recordValue: c.recordValue,
      status: c.status,
    })),
    certificate: order.certificate
      ? {
          domains: order.certificate.domains,
          certificate: order.certificate.certificate,
          intermediate: order.certificate.intermediate,
          chain: order.certificate.chain,
          privateKey: order.certificate.privateKey,
          notAfter: order.certificate.notAfter,
          issuer: order.certificate.issuer,
          issuedAt: order.certificate.issuedAt,
        }
      : null,
    error: order.error || null,
    ...extra,
  };
}

function isDemoRequest(domains, flag) {
  if (flag) return true;
  if (process.env.ACME_MODE === "demo") return true;
  return domains.every(
    (d) => d === "example.com" || d === "www.example.com" || d.endsWith(".example.com") || d === "*.example.com"
  );
}

function demoToken(domain) {
  return createHash("sha256").update(`sslgenro-demo:${domain}`).digest("hex").slice(0, 43);
}

function buildDemoChallenges(domains, verificationType) {
  return domains.map((domain) => {
    const token = demoToken(domain);
    const keyAuthorization = `${token}.demo-thumbprint-sslgenro`;
    if (verificationType === "dns") {
      const host = domain.replace(/^\*\./, "");
      return {
        domain,
        type: "dns-01",
        token,
        keyAuthorization,
        recordName: `_acme-challenge.${host}`,
        recordValue: createHash("sha256").update(keyAuthorization).digest("base64url"),
        status: "pending",
      };
    }
    return {
      domain,
      type: "http-01",
      token,
      keyAuthorization,
      filePath: `/.well-known/acme-challenge/${token}`,
      fileUrl: `http://${domain}/.well-known/acme-challenge/${token}`,
      status: "pending",
    };
  });
}

function buildDemoCertificate(domains) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const notAfter = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const fakeLeaf = [
    "-----BEGIN CERTIFICATE-----",
    "This is a DEMO certificate from SSLgenro. It is not trusted and will",
    "not work in browsers. Issue a real certificate with a domain you own.",
    Buffer.from(domains.join(",")).toString("base64"),
    "-----END CERTIFICATE-----",
  ].join("\n");
  return {
    certificate: fakeLeaf,
    intermediate: "-----BEGIN CERTIFICATE-----\nDEMO-INTERMEDIATE\n-----END CERTIFICATE-----\n",
    chain: `${fakeLeaf}\n-----BEGIN CERTIFICATE-----\nDEMO-INTERMEDIATE\n-----END CERTIFICATE-----\n`,
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
    domains,
    notAfter: notAfter.toUTCString(),
    issuer: "CN=SSLgenro Demo (not a CA)",
    issuedAt: new Date().toISOString(),
    demo: true,
  };
}

const clients = new Map();
export function clientFor(email, mode, ca = "letsencrypt") {
  const key = ca === "google" ? `google:${mode}` : `${mode}:${email.toLowerCase()}`;
  if (!clients.has(key)) clients.set(key, new AcmeClient({ email, mode, ca }));
  return clients.get(key);
}

async function ownedOrder(id, user) {
  const order = await getOrder(id);
  if (!order || order.userId !== user.id) {
    throw Object.assign(new Error("Order not found or expired."), { status: 404 });
  }
  return order;
}

async function ownedCert(id, user) {
  const cert = await getCert(id);
  if (!cert || cert.userId !== user.id) {
    throw Object.assign(new Error("Certificate not found."), { status: 404 });
  }
  return cert;
}

async function handleSignup(req, res) {
  const body = await readBody(req);
  assertEmail(body.email, { strictContact: false });
  await limit("signupIp", clientIp(req));
  // Without a mailbox nobody could ever confirm, so then it isn't asked for.
  const smtp = await siteMailer();
  const user = await createUser({
    email: body.email,
    password: body.password,
    name: body.name,
    needsConfirm: Boolean(smtp),
  });
  if (user.needsConfirm) {
    // The account exists by now, and the page offers to send the link again.
    await sendConfirmMail(req, user, smtp).catch((err) => console.error("confirm mail failed", err.message));
  }
  const session = await createSession(user.id);
  setSessionCookie(res, session.token);
  return json(res, 201, { user: await userView(user), token: session.token });
}

async function sendConfirmMail(req, user, smtp) {
  const token = await createConfirmToken(user.id);
  await sendMail(smtp, { to: user.email, ...confirmEmail({ origin: requestOrigin(req), token }) });
}

async function handleConfirm(req, res) {
  const body = await readBody(req);
  await limit("confirmIp", clientIp(req));
  const user = await getUser((await readConfirmToken(body.token)) || "none");
  if (!user) {
    throw Object.assign(new Error("This link is invalid or expired. Sign in and send yourself a new one."), { status: 400 });
  }
  await setConfirmed(user.id);
  return json(res, 200, { ok: true, email: user.email });
}

async function handleResendConfirm(req, res, user) {
  if (await isConfirmed(user)) return json(res, 200, { ok: true, confirmed: true });
  await limit("confirmUser", user.id);
  const smtp = await siteMailer();
  if (!smtp) {
    throw Object.assign(new Error("This site can't send email right now. Ask the administrator to confirm you."), { status: 503 });
  }
  try {
    await sendConfirmMail(req, user, smtp);
  } catch (err) {
    console.error("confirm mail failed", err.message);
    throw Object.assign(new Error("The email couldn't be sent. Try again later, or ask the administrator to confirm you."), { status: 502 });
  }
  return json(res, 200, { ok: true });
}

async function handleLogin(req, res) {
  const body = await readBody(req);
  await limit("loginIp", clientIp(req));
  await limit("loginEmail", body.email || "");
  const user = await authenticate(body.email, body.password);
  await assertNotSuspended(user.id);
  const session = await createSession(user.id);
  setSessionCookie(res, session.token);
  return json(res, 200, { user: await userView(user), token: session.token });
}

async function handleLogout(req, res) {
  await destroySession(readSessionToken(req));
  clearSessionCookie(res);
  return json(res, 200, { ok: true });
}

function requestOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:5173";
  return process.env.APP_ORIGIN || `${proto}://${host}`;
}

function resetMailUnavailable() {
  return Object.assign(
    new Error("Password reset email is not configured. Ask an administrator to set a new password."),
    { status: 503 }
  );
}

async function sendResetMail(req, user, { admin } = {}) {
  const smtp = await siteMailer();
  if (!smtp) {
    throw resetMailUnavailable();
  }
  const token = await createResetToken(user.id);
  const mail = admin
    ? adminResetEmail({ origin: requestOrigin(req), token, adminEmail: admin.email })
    : resetEmail({ origin: requestOrigin(req), token });
  await sendMail(smtp, { to: user.email, ...mail });
  return token;
}

async function handleForgot(req, res) {
  const body = await readBody(req);
  assertEmail(body.email, { strictContact: false });
  await limit("forgotIp", clientIp(req));
  await limit("forgotEmail", body.email);
  // Checked before the lookup so the answer does not reveal who has an account.
  if (!(await siteMailer())) throw resetMailUnavailable();
  const user = await getUserByEmail(String(body.email).trim().toLowerCase());
  const generic = { ok: true, message: "If that email has an account, a reset link was sent." };
  if (!user || (await isSuspended(user.id))) return json(res, 200, generic);
  await sendResetMail(req, user).catch((err) => console.error("reset mail failed", err.message));
  return json(res, 200, generic);
}

async function handleReset(req, res) {
  const body = await readBody(req);
  await limit("resetIp", clientIp(req));
  const record = await consumeResetToken(body.token);
  if (!record) {
    throw Object.assign(new Error("This reset link is invalid or expired."), { status: 400 });
  }
  const user = await getUser(record.userId);
  if (!user) {
    throw Object.assign(new Error("Account not found."), { status: 404 });
  }
  await assertNotSuspended(user.id);
  await setPassword(user, body.password);
  // The link was sent to this address, so using it proves the same thing.
  await setConfirmed(user.id);
  await destroySessionsForUser(user.id);
  const session = await createSession(user.id);
  setSessionCookie(res, session.token);
  return json(res, 200, { user: await userView(user), token: session.token });
}

async function handleChangePassword(req, res, user) {
  const body = await readBody(req);
  await changePassword(user, body.currentPassword, body.password);
  await destroySessionsForUser(user.id);
  const session = await createSession(user.id);
  setSessionCookie(res, session.token);
  return json(res, 200, { ok: true, token: session.token, user: await userView(user) });
}

async function requireAdmin(user) {
  if (!isAdmin(user)) {
    throw Object.assign(new Error("Administrator access required."), { status: 403 });
  }
}

async function handleAdminUsers(res, user) {
  await requireAdmin(user);
  const [users, suspended, confirmed] = await Promise.all([listUsers(), listSuspended(), listConfirmed()]);
  return json(res, 200, {
    users: users.map((u) => ({
      ...publicAccount(u),
      suspendedAt: suspended.get(u.id) || null,
      confirmed: isAdmin(u) || !u.needsConfirm || confirmed.has(u.id),
    })),
  });
}

async function handleAdminConfirm(req, res, admin) {
  await requireAdmin(admin);
  const target = await getUser((await readBody(req)).userId || "none");
  if (!target) throw Object.assign(new Error("Account not found."), { status: 404 });
  await setConfirmed(target.id);
  return json(res, 200, { ok: true });
}

async function handleAdminCerts(res, user) {
  await requireAdmin(user);
  const [ledger, users, failed, logins, seen] = await Promise.all([
    listLedger(),
    listUsers(),
    listFailures(),
    listLogins(),
    listSeen(),
  ]);
  const owners = new Map(users.map((owner) => [owner.id, owner]));
  const certs = ledger.map(({ userId, renewedFrom, ...entry }) => {
    const owner = owners.get(userId);
    const dns = owner ? accountFor(owner).dns || {} : {};
    return {
      ...entry,
      renewal: Boolean(renewedFrom),
      autoRenew: entry.autoRenew && dns.provider === "cloudflare" && Boolean(dns.token),
      owner: owner ? { email: owner.email, name: owner.name || "" } : null,
    };
  });
  // A failure counts as solved once the same person got a certificate covering
  // the same websites, whichever request that came from.
  const failures = failed.map(({ userId, ...failure }) => {
    const owner = owners.get(userId);
    const solved = ledger.some(
      (cert) =>
        cert.userId === userId &&
        !cert.demo &&
        cert.issuedAt >= failure.lastAt &&
        failure.domains.every((domain) => cert.domains.includes(domain))
    );
    return { ...failure, solved, owner: owner ? { email: owner.email, name: owner.name || "" } : null };
  });
  const people = users.map((person) => {
    const signIns = logins.filter((login) => login.userId === person.id).map((login) => login.at);
    const own = ledger.filter((cert) => cert.userId === person.id && !cert.demo);
    return {
      id: person.id,
      email: person.email,
      name: person.name || "",
      admin: isAdmin(person),
      createdAt: person.createdAt,
      signIns,
      lastActiveAt: Math.max(seen.get(person.id) || 0, ...signIns) || null,
      certificates: own.length,
    };
  });
  return json(res, 200, { certs, failures, people });
}

async function handleSuspend(req, res, admin) {
  await requireAdmin(admin);
  const body = await readBody(req);
  const target = await getUser(body.userId);
  if (!target) throw Object.assign(new Error("Account not found."), { status: 404 });
  if (isAdmin(target)) {
    throw Object.assign(new Error("Administrators can't be suspended."), { status: 400 });
  }
  const suspend = body.suspended === true;
  await setSuspended(target.id, suspend);
  if (suspend) await destroySessionsForUser(target.id);
  return json(res, 200, { ok: true });
}

async function handleBlocks(req, res, admin) {
  await requireAdmin(admin);
  if (req.method === "POST") await addBlock(blockName((await readBody(req)).domain));
  if (req.method === "DELETE") await removeBlock(blockName((await readBody(req)).domain));
  return json(res, 200, { blocks: await listBlocks() });
}

async function handleAdminReset(req, res, admin) {
  await requireAdmin(admin);
  const body = await readBody(req);
  const email = String(body.email || "").trim().toLowerCase();
  const user = body.userId ? await getUser(body.userId) : await getUserByEmail(email);
  if (!user) {
    throw Object.assign(new Error("Account not found."), { status: 404 });
  }
  if (body.password) {
    await setPassword(user, body.password);
    await destroySessionsForUser(user.id);
    return json(res, 200, { ok: true, mode: "password", user: publicAccount(user) });
  }
  await sendResetMail(req, user, { admin });
  return json(res, 200, { ok: true, mode: "email", user: publicAccount(user) });
}

async function handleMe(req, res) {
  const user = await requireUser(req);
  return json(res, 200, { user: await userView(user) });
}

async function handleCreate(req, res, user) {
  return json(res, 201, publicOrder(await openOrder(user, await readBody(req))));
}

async function openOrder(user, body, { source = "web", csr = null } = {}) {
  await assertConfirmed(user);
  await limit("orderUser", user.id);
  const domains = parseDomains(body.domains || body.domainName || "");
  assertDomains(domains);
  const demo = isDemoRequest(domains, body.demo);
  if (demo && source === "api") {
    throw Object.assign(new Error("The API issues real certificates. Use a domain you control."), { status: 400 });
  }
  const contactEmail = String(body.email || user.email).trim().toLowerCase();
  assertEmail(contactEmail, { strictContact: !demo });
  const verificationType = needsDns(domains, body.verificationType === "dns" ? "dns" : "http") ? "dns" : "http";
  const ca = body.ca === "google" ? "google" : "letsencrypt";
  if (!body.agreeTos) {
    throw Object.assign(new Error("Accept the certificate provider's agreement to continue."), { status: 400 });
  }
  if (ca === "google") {
    await assertGoogleOn(ACME_MODE);
    if (!demo) {
      const message = "This site has reached Google's hourly limit. Choose Let's Encrypt, or try again in an hour.";
      await limit("googleSite", "all", { message });
      await limit("googleNames", "all", { by: domains.length, message });
    }
  }

  const id = randomUUID();
  const attempt = { id, userId: user.id, domains };
  await recordingFailure({ ...attempt, step: "blocked" }, () => assertNotBlocked(domains));
  const base = {
    id,
    userId: user.id,
    status: "pending",
    domains,
    email: contactEmail,
    verificationType,
    reminder: Boolean(body.reminder),
    autoRenew: isAdmin(user) && Boolean(body.autoRenew),
    mode: demo ? "demo" : ACME_MODE,
    ca,
    source,
    csr,
    agreedAt: Date.now(),
    demo,
    createdAt: Date.now(),
    accountEmail: contactEmail,
  };

  if (demo) {
    base.challenges = buildDemoChallenges(domains, verificationType);
    await saveOrder(base);
    return base;
  }

  const client = clientFor(base.email, ACME_MODE, ca);
  const { orderUrl, challenges } = await recordingFailure({ ...attempt, step: "request" }, () =>
    client.startOrder(domains, verificationType, user.id)
  );
  base.orderUrl = orderUrl;
  base.challenges = challenges;
  if (verificationType === "dns" && user.dns?.provider === "cloudflare" && user.dns?.token) {
    try {
      base.dnsRecords = await publishChallenges(user.dns, challenges);
      base.autoPublished = true;
    } catch (err) {
      base.autoPublishError = err.message;
    }
  }
  await saveOrder(base);
  return base;
}

async function handleCheck(id, res, user) {
  const { status, body } = await checkOrder(id, user);
  return json(res, status, body);
}

async function checkOrder(id, user) {
  const order = await ownedOrder(id, user);
  if (order.demo) {
    order.status = "self_tested";
    await saveOrder(order);
    return { status: 200, body: { ok: true, demo: true, message: "Demo self-test passed. Continue to issue a sample certificate." } };
  }
  const client = clientFor(order.email, order.mode, order.ca);
  await client.ensureAccount();
  const results = await pool(order.challenges, 20, async (challenge) => {
    const result =
      challenge.type === "dns-01" ? await client.selfTestDns(challenge) : await client.selfTestHttp(challenge);
    return { domain: challenge.domain, ...result };
  });
  const failures = results.filter((result) => !result.ok).map(({ domain, errors }) => ({ domain, errors }));
  if (failures.length) {
    await recordFailure({
      id: order.id,
      userId: user.id,
      domains: order.domains,
      step: "check",
      // The website is enough here; the full challenge address only adds noise.
      message: failures
        .map((failure) =>
          failure.errors[0]
            .replace(/^https?:\/\/([^/]+)\/[^\s:]*/, "$1")
            .replace(/: (fetch failed|This operation was aborted)$/, " could not be reached.")
        )
        .join("\n"),
    });
    const message =
      order.verificationType === "dns"
        ? "SSLgenro could not see the required TXT records yet. DNS can take a few minutes to propagate."
        : "SSLgenro could not download the verification file(s). Confirm the file is publicly reachable over HTTP.";
    return { status: 400, body: { ok: false, message, failures } };
  }
  order.status = "self_tested";
  await saveOrder(order);
  return { status: 200, body: { ok: true, message: "Ownership files/records look good. You can issue the certificate." } };
}

async function handleIssue(id, res, user) {
  return json(res, 200, publicOrder(await issueOrder(id, user)));
}

async function issueOrder(id, user) {
  const order = await ownedOrder(id, user);
  if (order.certificate) return order;

  if (order.demo) {
    order.certificate = buildDemoCertificate(order.domains);
    order.status = "issued";
    await saveOrder(order);
    const stored = certFromOrder(order);
    await saveCert(stored);
    await notifyIssued(user, stored).catch((err) => console.error("issue mail failed", err.message));
    return order;
  }

  const attempt = { id: order.id, userId: user.id, domains: order.domains };
  await recordingFailure({ ...attempt, step: "blocked" }, () => assertNotBlocked(order.domains));
  const certificate = await recordingFailure({ ...attempt, step: "issue" }, async () => {
    const client = clientFor(order.email, order.mode, order.ca);
    await client.assertOwnProofs(order.challenges, user.id);
    await client.ensureAccount();
    await client.validateAll(order.challenges);
    await client.waitReady(order.orderUrl);
    return client.issueCertificate(order.orderUrl, order.domains, order.csr);
  });
  order.certificate = certificate;
  order.certificateUrl = certificate.certificateUrl;
  order.status = "issued";
  order.error = null;
  await saveOrder(order);
  const stored = certFromOrder(order);
  await saveCert(stored);
  if (order.dnsRecords?.length) {
    await cleanupChallenges(user.dns || {}, order.dnsRecords).catch(() => {});
  }
  await notifyIssued(user, stored).catch((err) => console.error("issue mail failed", err.message));
  return order;
}

async function handleSettings(req, res, user) {
  const body = await readBody(req);
  const updated = await updateSettings(user, body);
  return json(res, 200, { user: await userView(updated) });
}

async function handleTestMail(req, res, user) {
  if (!smtpReady(user.smtp || {})) {
    throw Object.assign(new Error("Save SMTP host and from-address in Settings first."), { status: 400 });
  }
  await limit("mailUser", user.id);
  const to = user.email;
  await sendMail(user.smtp, { to, ...testEmail() });
  return json(res, 200, { ok: true, to });
}

async function handleTestDns(req, res, user) {
  const dns = user.dns || {};
  if (dns.provider !== "cloudflare" || !dns.token) {
    throw Object.assign(new Error("Save a Cloudflare API token in Settings first."), { status: 400 });
  }
  const result = await verifyCloudflare(dns);
  return json(res, 200, result);
}

async function handleRenew(id, res, user) {
  const cert = await ownedCert(id, user);
  const renewed = await renewCertificate(user, cert, { clientFor, acmMode: ACME_MODE });
  return json(res, 200, { cert: publicCert(renewed, { includeSecrets: true }) });
}

async function handleRevoke(id, req, res, user) {
  return json(res, 200, { cert: publicCert(await revoke(await ownedCert(id, user), user)) });
}

async function handleAdminRevoke(id, res, admin) {
  await requireAdmin(admin);
  const cert = await getCert(id);
  if (!cert) {
    throw Object.assign(new Error("The owner has already deleted this certificate."), { status: 404 });
  }
  // The provider needs the account that requested it, which is the owner's.
  const owner = (await getUser(cert.userId)) || admin;
  // Reason 0 is "unspecified": nothing says the private key was stolen.
  const done = await revoke(cert, owner, { reason: 0, byAdmin: cert.userId !== admin.id });
  return json(res, 200, { cert: publicCert(done) });
}

async function revoke(cert, owner, { reason, byAdmin = false } = {}) {
  if (cert.status === "revoked") return cert;
  if (!cert.demo && cert.certificate && cert.certificate.includes("BEGIN CERTIFICATE") && !cert.certificate.includes("DEMO")) {
    const client = clientFor(cert.accountEmail || owner.email, cert.mode === "demo" ? "live" : cert.mode, cert.ca);
    await client.revokeCertificate(cert.certificate, reason);
  }
  cert.status = "revoked";
  cert.revokedAt = new Date().toISOString();
  cert.revokedByAdmin = byAdmin;
  return saveCert(cert);
}

async function handleGoogle(req, res, admin) {
  if (req.method === "POST") {
    const { keyId, hmacKey } = await readBody(req);
    return json(res, 200, await connectGoogle({ keyId, hmacKey, email: admin.email, mode: ACME_MODE }));
  }
  if (req.method === "PATCH") {
    return json(res, 200, await setGoogleEnabled((await readBody(req)).enabled === true, ACME_MODE));
  }
  return json(res, 200, await googleStatus(ACME_MODE));
}

function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(req.headers.authorization || ""), digest(`Bearer ${secret}`));
}

export async function housekeeping() {
  await pruneOrders();
  await pruneResets();
  await pruneLogins();
  await pruneConfirmTokens();
  await pruneFailures();
  await pruneProofs();
  await ensureAdmin();
}

async function handleCron(req, res) {
  if (!cronAuthorized(req)) return json(res, 401, { error: "Unauthorized." });
  await housekeeping();
  await runMaintenance({ clientFor, acmMode: ACME_MODE, budgetMs: 90_000 });
  return json(res, 200, { ok: true });
}

export async function handler(req, res) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const { pathname } = url;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      });
      return res.end();
    }

    if (req.method === "GET" && pathname === "/api/health") {
      return json(res, 200, { ok: true, service: "sslgenro", acmeMode: ACME_MODE });
    }

    if (req.method === "GET" && pathname === "/api/site") {
      return json(res, 200, { google: (await googleStatus(ACME_MODE)).enabled });
    }

    if (req.method === "GET" && pathname === "/api/cron/maintenance") return await handleCron(req, res);

    if (req.method === "POST" && pathname === "/api/auth/signup") return await handleSignup(req, res);
    if (req.method === "POST" && pathname === "/api/auth/login") return await handleLogin(req, res);
    if (req.method === "POST" && pathname === "/api/auth/logout") return await handleLogout(req, res);
    if (req.method === "GET" && pathname === "/api/auth/me") return await handleMe(req, res);
    if (req.method === "POST" && pathname === "/api/auth/forgot") return await handleForgot(req, res);
    if (req.method === "POST" && pathname === "/api/auth/reset") return await handleReset(req, res);
    if (req.method === "POST" && pathname === "/api/auth/confirm") return await handleConfirm(req, res);

    if (pathname.startsWith("/api/v1/")) {
      return await handleV1(req, res, pathname, { json, readBody, openOrder, checkOrder, issueOrder, ownedOrder });
    }

    const user = await requireUser(req);

    if (req.method === "GET" && pathname === "/api/keys") {
      return json(res, 200, { keys: await listApiKeys(user.id) });
    }
    if (req.method === "POST" && pathname === "/api/keys") {
      await assertConfirmed(user);
      const key = await createApiKey(user.id, (await readBody(req)).name);
      return json(res, 201, { key, keys: await listApiKeys(user.id) });
    }
    const keyMatch = pathname.match(/^\/api\/keys\/([0-9a-f-]{36})$/i);
    if (req.method === "DELETE" && keyMatch) {
      await deleteApiKey(user.id, keyMatch[1]);
      return json(res, 200, { keys: await listApiKeys(user.id) });
    }

    if (req.method === "POST" && pathname === "/api/auth/password") {
      return await handleChangePassword(req, res, user);
    }
    if (req.method === "GET" && pathname === "/api/admin/users") {
      return await handleAdminUsers(res, user);
    }
    if (req.method === "GET" && pathname === "/api/admin/certs") {
      return await handleAdminCerts(res, user);
    }
    if (req.method === "POST" && pathname === "/api/auth/confirm/resend") {
      return await handleResendConfirm(req, res, user);
    }
    const adminRevokeMatch = pathname.match(/^\/api\/admin\/certs\/([0-9a-f-]{36})\/revoke$/i);
    if (req.method === "POST" && adminRevokeMatch) {
      return await handleAdminRevoke(adminRevokeMatch[1], res, user);
    }
    if (req.method === "POST" && pathname === "/api/admin/confirm") {
      return await handleAdminConfirm(req, res, user);
    }
    if (req.method === "POST" && pathname === "/api/admin/suspend") {
      return await handleSuspend(req, res, user);
    }
    if (["GET", "POST", "DELETE"].includes(req.method) && pathname === "/api/admin/blocks") {
      return await handleBlocks(req, res, user);
    }
    if (req.method === "POST" && pathname === "/api/admin/reset") {
      return await handleAdminReset(req, res, user);
    }

    if (pathname === "/api/settings" || pathname.startsWith("/api/settings/")) await requireAdmin(user);
    if (req.method === "GET" && pathname === "/api/settings") {
      return json(res, 200, { user: await userView(user) });
    }
    if (req.method === "PATCH" && pathname === "/api/settings") {
      return await handleSettings(req, res, user);
    }
    if (["GET", "POST", "PATCH"].includes(req.method) && pathname === "/api/settings/google") {
      return await handleGoogle(req, res, user);
    }
    if (req.method === "POST" && pathname === "/api/settings/test-mail") {
      return await handleTestMail(req, res, user);
    }
    if (req.method === "POST" && pathname === "/api/settings/test-dns") {
      return await handleTestDns(req, res, user);
    }

    if (req.method === "POST" && pathname === "/api/orders") {
      return await handleCreate(req, res, user);
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([0-9a-f-]{36})$/i);
    if (req.method === "GET" && orderMatch) {
      const order = await ownedOrder(orderMatch[1], user);
      return json(res, 200, publicOrder(order));
    }

    const checkMatch = pathname.match(/^\/api\/orders\/([0-9a-f-]{36})\/check$/i);
    if (req.method === "POST" && checkMatch) {
      return await handleCheck(checkMatch[1], res, user);
    }

    const issueMatch = pathname.match(/^\/api\/orders\/([0-9a-f-]{36})\/issue$/i);
    if (req.method === "POST" && issueMatch) {
      return await handleIssue(issueMatch[1], res, user);
    }

    if (req.method === "GET" && pathname === "/api/certs") {
      const certs = await listCerts(user.id);
      return json(res, 200, { certs: certs.map((c) => publicCert(c)) });
    }

    const certMatch = pathname.match(/^\/api\/certs\/([0-9a-f-]{36})$/i);
    if (req.method === "GET" && certMatch) {
      const cert = await ownedCert(certMatch[1], user);
      return json(res, 200, { cert: publicCert(cert, { includeSecrets: true }) });
    }

    const revokeMatch = pathname.match(/^\/api\/certs\/([0-9a-f-]{36})\/revoke$/i);
    if (req.method === "POST" && revokeMatch) {
      return await handleRevoke(revokeMatch[1], req, res, user);
    }

    const renewMatch = pathname.match(/^\/api\/certs\/([0-9a-f-]{36})\/renew$/i);
    if (req.method === "POST" && renewMatch) {
      return await handleRenew(renewMatch[1], res, user);
    }

    if (req.method === "DELETE" && certMatch) {
      const cert = await ownedCert(certMatch[1], user);
      if (cert.status === "active" && !cert.demo && cert.certificate && !cert.certificate.includes("DEMO")) {
        try {
          const client = clientFor(cert.accountEmail || user.email, cert.mode === "demo" ? "live" : cert.mode, cert.ca);
          await client.revokeCertificate(cert.certificate);
        } catch {
          /* still allow local delete */
        }
      }
      await removeCert(cert);
      return json(res, 200, { ok: true });
    }

    json(res, 404, { error: "Not found." });
  } catch (err) {
    const status = err.status || 500;
    json(res, status, { error: err.message || "Unexpected server error." });
  }
}
