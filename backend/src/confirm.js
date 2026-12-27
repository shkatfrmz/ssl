import { createHash, randomBytes } from "node:crypto";
import * as kv from "./kv.js";
import { isAdmin } from "./users.js";

const TTL_SEC = 24 * 60 * 60;

const digest = (token) => createHash("sha256").update(String(token || "")).digest("hex");

// Accounts made before this existed, or while the site couldn't send email,
// have no needsConfirm mark and carry on as they were. Confirmations are kept
// apart from the account, so saving an account can never undo one.
export async function isConfirmed(user) {
  if (isAdmin(user) || !user.needsConfirm) return true;
  return Boolean(await kv.get("confirmed", user.id));
}

export async function listConfirmed() {
  return new Set((await kv.list("confirmed")).map((row) => row.id));
}

export function setConfirmed(userId) {
  return kv.put("confirmed", userId, { at: Date.now() });
}

export async function assertConfirmed(user) {
  if (await isConfirmed(user)) return;
  throw Object.assign(new Error(`Confirm your email first. Use the link we sent to ${user.email}.`), { status: 403 });
}

export async function createConfirmToken(userId) {
  const token = randomBytes(32).toString("hex");
  await kv.put("confirm-tokens", digest(token), { userId, expiresAt: Date.now() + TTL_SEC * 1000 }, { ttl: TTL_SEC });
  return token;
}

// The link keeps working until it expires, so opening it twice isn't an error.
export async function readConfirmToken(token) {
  const record = await kv.get("confirm-tokens", digest(token));
  return record && Date.now() < record.expiresAt ? record.userId : null;
}

export async function pruneConfirmTokens() {
  for (const { id, value } of await kv.list("confirm-tokens")) {
    if (Date.now() > value.expiresAt) await kv.del("confirm-tokens", id);
  }
}
