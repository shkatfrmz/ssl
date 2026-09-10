import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { hashPassword, verifyPassword } from "./auth.js";
import { publicSmtp } from "./mailer.js";
import { publicDns } from "./dns.js";

const USER_DIR = join(process.cwd(), "data", "users");
const INDEX_DIR = join(USER_DIR, "by-email");

await mkdir(INDEX_DIR, { recursive: true });

function userPath(id) {
  return join(USER_DIR, `${id}.json`);
}

function emailKey(email) {
  return createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex");
}

function emailPath(email) {
  return join(INDEX_DIR, `${emailKey(email)}.json`);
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

export async function getUser(id) {
  try {
    return JSON.parse(await readFile(userPath(id), "utf8"));
  } catch {
    return null;
  }
}

export async function getUserByEmail(email) {
  try {
    const idx = JSON.parse(await readFile(emailPath(email), "utf8"));
    return getUser(idx.id);
  } catch {
    return null;
  }
}

export async function createUser({ email, password, name }) {
  const normalized = String(email).trim().toLowerCase();
  const existing = await getUserByEmail(normalized);
  if (existing) {
    throw Object.assign(new Error("An account with this email already exists."), { status: 409 });
  }
  if (!password || String(password).length < 8) {
    throw Object.assign(new Error("Password must be at least 8 characters."), { status: 400 });
  }
  const users = await listUsers();
  const bootstrap = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const role = !users.length || (bootstrap && normalized === bootstrap) ? "admin" : "user";
  const user = {
    id: randomUUID(),
    email: normalized,
    name: String(name || "").trim().slice(0, 80),
    passwordHash: await hashPassword(password),
    createdAt: Date.now(),
    role,
    smtp: {},
    dns: { provider: "none" },
    notify: defaultNotify(),
  };
  await writeFile(userPath(user.id), JSON.stringify(user, null, 2));
  await writeFile(emailPath(normalized), JSON.stringify({ id: user.id, email: normalized }));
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
  await writeFile(userPath(user.id), JSON.stringify(user, null, 2));
  return user;
}

export async function listUsers() {
  let files = [];
  try {
    files = await readdir(USER_DIR);
  } catch {
    return [];
  }
  const users = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      users.push(JSON.parse(await readFile(join(USER_DIR, file), "utf8")));
    } catch {
      /* ignore */
    }
  }
  return users;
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
