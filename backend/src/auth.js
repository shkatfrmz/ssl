import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, unlink, readdir } from "node:fs/promises";
import { join } from "node:path";

const scryptAsync = promisify(scrypt);
const SESSION_DIR = join(process.cwd(), "data", "sessions");
const COOKIE = "sslgenro";
const MAX_AGE_SEC = 30 * 24 * 60 * 60;

await mkdir(SESSION_DIR, { recursive: true });

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `${salt.toString("hex")}:${Buffer.from(hash).toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored || "").split(":");
  if (!saltHex || !hashHex) return false;
  const actual = Buffer.from(hashHex, "hex");
  const hash = await scryptAsync(password, Buffer.from(saltHex, "hex"), 64);
  const computed = Buffer.from(hash);
  if (computed.length !== actual.length) return false;
  return timingSafeEqual(computed, actual);
}

export function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function sessionToken() {
  return randomBytes(32).toString("hex");
}

function sessionPath(token) {
  return join(SESSION_DIR, `${token}.json`);
}

export async function createSession(userId) {
  const token = sessionToken();
  const session = {
    token,
    userId,
    createdAt: Date.now(),
    expiresAt: Date.now() + MAX_AGE_SEC * 1000,
  };
  await writeFile(sessionPath(token), JSON.stringify(session));
  return session;
}

export async function getSession(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  try {
    const session = JSON.parse(await readFile(sessionPath(token), "utf8"));
    if (Date.now() > session.expiresAt) {
      await unlink(sessionPath(token)).catch(() => {});
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export async function destroySession(token) {
  if (!token) return;
  await unlink(sessionPath(token)).catch(() => {});
}

export async function destroySessionsForUser(userId) {
  let files = [];
  try {
    files = await readdir(SESSION_DIR);
  } catch {
    return;
  }
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const session = JSON.parse(await readFile(join(SESSION_DIR, file), "utf8"));
      if (session.userId === userId) await unlink(join(SESSION_DIR, file)).catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

export function setSessionCookie(res, token) {
  const parts = [
    `${COOKIE}=${token}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${MAX_AGE_SEC}`,
  ];
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

export function readSessionToken(req) {
  const auth = req.headers.authorization || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return parseCookies(req)[COOKIE] || "";
}
