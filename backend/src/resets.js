import { createHash, randomBytes } from "node:crypto";
import * as kv from "./kv.js";

const TTL_SEC = 60 * 60;

function digest(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createResetToken(userId) {
  const token = randomBytes(32).toString("hex");
  const hash = digest(token);
  const now = Date.now();
  await kv.put("resets", hash, { hash, userId, createdAt: now, expiresAt: now + TTL_SEC * 1000 }, { ttl: TTL_SEC });
  return token;
}

export async function consumeResetToken(token) {
  const hash = digest(String(token || ""));
  const record = await kv.get("resets", hash);
  if (!record) return null;
  await kv.del("resets", hash);
  return Date.now() > record.expiresAt ? null : record;
}

export async function pruneResets() {
  const now = Date.now();
  for (const { id, value } of await kv.list("resets")) {
    if (now > value.expiresAt) await kv.del("resets", id);
  }
}
