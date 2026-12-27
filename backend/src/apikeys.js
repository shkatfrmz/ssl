import { createHash, randomBytes, randomUUID } from "node:crypto";
import * as kv from "./kv.js";

const PREFIX = "sslgenro_";
const MAX_KEYS = 10;
const USE_EVERY_MS = 10 * 60 * 1000;

// Keys are long and random, so a plain hash is enough to store them safely.
const keyHash = (key) => createHash("sha256").update(key).digest("hex");

async function ownKeys(userId) {
  return (await kv.list("apikeys")).filter((row) => row.value.userId === userId);
}

export async function listApiKeys(userId) {
  const uses = new Map((await kv.list("apikey-uses")).map((row) => [row.id, row.value.at]));
  return (await ownKeys(userId))
    .map(({ value }) => ({
      id: value.id,
      name: value.name,
      ending: value.ending,
      createdAt: value.createdAt,
      lastUsedAt: uses.get(value.id) || null,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

// The full key is returned here once and can never be read again.
export async function createApiKey(userId, rawName) {
  const name = String(rawName || "").trim().slice(0, 60) || "API key";
  if ((await ownKeys(userId)).length >= MAX_KEYS) {
    throw Object.assign(new Error(`You can have ${MAX_KEYS} keys. Delete one you no longer use.`), { status: 400 });
  }
  const key = PREFIX + randomBytes(32).toString("base64url");
  await kv.put("apikeys", keyHash(key), {
    id: randomUUID(),
    userId,
    name,
    ending: key.slice(-4),
    createdAt: Date.now(),
  });
  return key;
}

export async function deleteApiKey(userId, id) {
  const row = (await ownKeys(userId)).find((entry) => entry.value.id === id);
  if (!row) throw Object.assign(new Error("Key not found."), { status: 404 });
  await kv.del("apikeys", row.id);
  await kv.del("apikey-uses", id);
}

export async function ownerOfKey(req) {
  const key = (req.headers.authorization || "").replace(/^bearer\s+/i, "").trim();
  const entry = key.startsWith(PREFIX) ? await kv.get("apikeys", keyHash(key)) : null;
  if (!entry) throw Object.assign(new Error("Send a valid API key."), { status: 401 });
  // Kept apart from the key, so noting a use can't bring back a deleted key.
  const last = await kv.get("apikey-uses", entry.id);
  if (!last || Date.now() - last.at > USE_EVERY_MS) await kv.put("apikey-uses", entry.id, { at: Date.now() });
  return entry.userId;
}
