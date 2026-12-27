import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { noteLogin } from "./activity.js";
import * as kv from "./kv.js";

const scryptAsync = promisify(scrypt);
const COOKIE = "sslgenro";
const MAX_AGE_SEC = 30 * 24 * 60 * 60;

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

// Only a hash of the token is stored, so reading storage does not yield logins.
function sessionId(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId) {
  const token = sessionToken();
  const now = Date.now();
  const session = { userId, createdAt: now, expiresAt: now + MAX_AGE_SEC * 1000 };
  await kv.put("sessions", sessionId(token), session, { ttl: MAX_AGE_SEC });
  await noteLogin(sessionId(token), userId, now);
  return { ...session, token };
}

export async function getSession(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await kv.get("sessions", sessionId(token));
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    await kv.del("sessions", sessionId(token));
    return null;
  }
  return session;
}

export async function destroySession(token) {
  if (!token) return;
  await kv.del("sessions", sessionId(token));
}

export async function destroySessionsForUser(userId) {
  for (const { id, value } of await kv.list("sessions")) {
    if (value.userId === userId) await kv.del("sessions", id);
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
  if (process.env.VERCEL) parts.push("Secure");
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
