import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hashPassword, verifyPassword } from "./auth.js";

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

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name || "",
    createdAt: user.createdAt,
  };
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
  const user = {
    id: randomUUID(),
    email: normalized,
    name: String(name || "").trim().slice(0, 80),
    passwordHash: await hashPassword(password),
    createdAt: Date.now(),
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
