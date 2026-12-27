import { randomUUID, createHash } from "node:crypto";
import * as kv from "./kv.js";
import { hashPassword, verifyPassword } from "./auth.js";
import { publicSmtp } from "./mailer.js";
import { publicDns } from "./dns.js";

const EMAIL_NS = "users/by-email";

function emailKey(email) {
  return createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex");
}

function defaultNotify() {
  return {
    onIssue: true,
    onExpiry: true,
    onRenew: true,
    extraRecipients: [],
  };
}

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name || "",
    role: user.role || "user",
    createdAt: user.createdAt,
    smtp: publicSmtp(user.smtp || {}),
    dns: publicDns(user.dns || {}),
    notify: { ...defaultNotify(), ...(user.notify || {}) },
  };
}

export function publicAccount(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name || "",
    role: user.role || "user",
    createdAt: user.createdAt,
  };
}

export function isAdmin(user) {
  return (user?.role || "user") === "admin";
}

export function getUser(id) {
  return kv.get("users", String(id));
}

// Mail and Cloudflare settings belong to administrators only. Anything a member
// saved before that rule is ignored, and dropped the next time they are saved.
export function accountFor(user) {
  return isAdmin(user) ? user : { ...user, smtp: {}, dns: { provider: "none" }, notify: defaultNotify() };
}

export async function getUserByEmail(email) {
  const idx = await kv.get(EMAIL_NS, emailKey(email));
  return idx ? getUser(idx.id) : null;
}

export async function createUser({ email, password, name, needsConfirm = false }) {
  const normalized = String(email).trim().toLowerCase();
  const existing = await getUserByEmail(normalized);
  if (existing) {
    throw Object.assign(new Error("An account with this email already exists."), { status: 409 });
  }
  if (!password || String(password).length < 8) {
    throw Object.assign(new Error("Password must be at least 8 characters."), { status: 400 });
  }
  const users = await listUsers();
  // Addresses are not verified at signup, so matching ADMIN_EMAIL here would let
  // anyone claim the role. ensureAdmin() promotes that account later instead.
  const role = users.length ? "user" : "admin";
  const user = {
    id: randomUUID(),
    email: normalized,
    name: String(name || "").trim().slice(0, 80),
    passwordHash: await hashPassword(password),
    createdAt: Date.now(),
    role,
    needsConfirm: needsConfirm && role !== "admin",
    smtp: {},
    dns: { provider: "none" },
    notify: defaultNotify(),
  };
  const claimed = await kv.put(EMAIL_NS, emailKey(normalized), { id: user.id, email: normalized }, { onlyNew: true });
  if (!claimed) {
    throw Object.assign(new Error("An account with this email already exists."), { status: 409 });
  }
  try {
    await kv.put("users", user.id, user);
  } catch (err) {
    await kv.del(EMAIL_NS, emailKey(normalized)).catch(() => {});
    throw err;
  }
  return user;
}

export async function authenticate(email, password) {
  const user = await getUserByEmail(String(email || "").trim().toLowerCase());
  if (!user) {
    throw Object.assign(new Error("Invalid email or password."), { status: 401 });
  }
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    throw Object.assign(new Error("Invalid email or password."), { status: 401 });
  }
  return user;
}

export async function saveUser(user) {
  await kv.put("users", user.id, user);
  return user;
}

export async function listUsers() {
  return (await kv.list("users")).map((row) => row.value);
}

export async function updateSettings(user, body) {
  if (body.name !== undefined) user.name = String(body.name || "").trim().slice(0, 80);
  if (body.notify) {
    user.notify = {
      ...defaultNotify(),
      ...(user.notify || {}),
      onIssue: body.notify.onIssue !== false,
      onExpiry: body.notify.onExpiry !== false,
      onRenew: body.notify.onRenew !== false,
      extraRecipients: Array.isArray(body.notify.extraRecipients)
        ? body.notify.extraRecipients
        : String(body.notify.extraRecipients || "")
            .split(/[,\s]+/)
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean),
    };
  }
  if (body.smtp) {
    const prev = user.smtp || {};
    user.smtp = {
      preset: body.smtp.preset || prev.preset || "custom",
      host: body.smtp.host !== undefined ? String(body.smtp.host).trim() : prev.host,
      port: body.smtp.port !== undefined ? Number(body.smtp.port) : prev.port,
      secure: body.smtp.secure !== undefined ? Boolean(body.smtp.secure) : prev.secure,
      username: body.smtp.username !== undefined ? String(body.smtp.username).trim() : prev.username,
      fromEmail: body.smtp.fromEmail !== undefined ? String(body.smtp.fromEmail).trim() : prev.fromEmail,
      fromName: body.smtp.fromName !== undefined ? String(body.smtp.fromName).trim() : prev.fromName,
      password: body.smtp.password ? String(body.smtp.password) : prev.password,
    };
  }
  if (body.dns) {
    const prev = user.dns || {};
    user.dns = {
      provider: body.dns.provider || prev.provider || "none",
      zone: body.dns.zone !== undefined ? String(body.dns.zone).trim() : prev.zone,
      token: body.dns.token !== undefined ? String(body.dns.token).trim() : prev.token,
    };
  }
  await saveUser(user);
  return user;
}

function assertPassword(password) {
  if (!password || String(password).length < 8) {
    throw Object.assign(new Error("Password must be at least 8 characters."), { status: 400 });
  }
}

export async function setPassword(user, password) {
  assertPassword(password);
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = Date.now();
  await saveUser(user);
  return user;
}

export async function changePassword(user, currentPassword, nextPassword) {
  const ok = await verifyPassword(currentPassword, user.passwordHash);
  if (!ok) {
    throw Object.assign(new Error("Current password is incorrect."), { status: 400 });
  }
  if (String(currentPassword) === String(nextPassword)) {
    throw Object.assign(new Error("Choose a different password."), { status: 400 });
  }
  return setPassword(user, nextPassword);
}

export async function ensureAdmin() {
  const users = await listUsers();
  const bootstrap = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (bootstrap) {
    const match = users.find((u) => u.email === bootstrap);
    if (match && match.role !== "admin") {
      match.role = "admin";
      await saveUser(match);
    }
  }
  if (users.some((u) => u.role === "admin")) return;
  const first = users.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  if (first) {
    first.role = "admin";
    await saveUser(first);
  }
}
