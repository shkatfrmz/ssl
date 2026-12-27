// Record storage. Uses Upstash Redis over REST when it is configured (Vercel),
// otherwise JSON files under ./data (local or VPS).
//
// get() returns null only when a record does not exist. Storage failures throw,
// so an outage can never look like "no users yet" or "no account key".
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, readdir } from "node:fs/promises";
import { join } from "node:path";

// Vercel preview deployments share the database but must never see live records.
const PREVIEW = process.env.VERCEL_ENV === "preview";
const PREFIX = PREVIEW ? "sslgenro-preview" : "sslgenro";
const DATA_DIR = join(process.cwd(), "data");

const redisUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const redisToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

function unavailable(message) {
  return Object.assign(new Error(message), { status: 503 });
}

function useRedis() {
  if (redisUrl() && redisToken()) return true;
  if (process.env.VERCEL) {
    throw unavailable("Storage is not configured. Connect an Upstash Redis database to this Vercel project and redeploy.");
  }
  return false;
}

function dataKey() {
  const secret = process.env.DATA_KEY || (PREVIEW ? `preview:${redisToken()}` : "");
  if (secret.length < 32) {
    throw unavailable("DATA_KEY is missing or shorter than 32 characters. Set it in the project's environment variables and redeploy.");
  }
  return createHash("sha256").update(secret).digest();
}

// Records hold private keys, SMTP passwords and DNS tokens, so they are
// encrypted before leaving the server. The Redis key is bound in as AAD.
function seal(name, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey(), iv);
  cipher.setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function unseal(name, raw) {
  const buf = Buffer.from(raw, "base64");
  try {
    const decipher = createDecipheriv("aes-256-gcm", dataKey(), buf.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8"));
  } catch (err) {
    if (err.status) throw err;
    throw unavailable("Stored data could not be decrypted. Check that DATA_KEY has not changed.");
  }
}

async function redis(commands) {
  let res;
  let data;
  try {
    res = await fetch(`${redisUrl().replace(/\/$/, "")}/multi-exec`, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(10_000),
    });
    data = await res.json();
  } catch (err) {
    console.error("redis request failed", err.message);
    throw unavailable("Storage is unavailable. Try again shortly.");
  }
  if (!res.ok || !Array.isArray(data) || data.some((r) => r.error)) {
    console.error("redis error", res.status, JSON.stringify(data).slice(0, 300));
    throw unavailable("Storage is unavailable. Try again shortly.");
  }
  return data.map((r) => r.result);
}

const redisKey = (ns, id) => `${PREFIX}:${ns}:${id}`;
const indexKey = (ns) => `${PREFIX}:index:${ns}`;
const filePath = (ns, id) => join(DATA_DIR, ns, `${id}.json`);

export async function get(ns, id) {
  if (useRedis()) {
    const key = redisKey(ns, id);
    const [raw] = await redis([["GET", key]]);
    return raw === null ? null : unseal(key, raw);
  }
  try {
    return JSON.parse(await readFile(filePath(ns, id), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

// ttl is in seconds and only applies to Redis; files are pruned by maintenance.
// With onlyNew, returns false and writes nothing if the record exists.
export async function put(ns, id, value, { ttl, onlyNew = false } = {}) {
  if (useRedis()) {
    const key = redisKey(ns, id);
    const set = ["SET", key, seal(key, value)];
    if (ttl) set.push("EX", ttl);
    if (onlyNew) set.push("NX");
    const [result] = await redis([set, ["SADD", indexKey(ns), id]]);
    return result === "OK";
  }
  await mkdir(join(DATA_DIR, ns), { recursive: true });
  try {
    await writeFile(filePath(ns, id), JSON.stringify(value, null, 2), { flag: onlyNew ? "wx" : "w", mode: 0o600 });
    return true;
  } catch (err) {
    if (onlyNew && err.code === "EEXIST") return false;
    throw err;
  }
}

export async function del(ns, id) {
  if (useRedis()) {
    await redis([["DEL", redisKey(ns, id)], ["SREM", indexKey(ns), id]]);
    return;
  }
  await unlink(filePath(ns, id)).catch((err) => {
    if (err.code !== "ENOENT") throw err;
  });
}

const localHits = new Map();

// Counts `by` hits in a fixed window and returns the total so far.
export async function hit(id, windowSec, by = 1) {
  const slot = Math.floor(Date.now() / 1000 / windowSec);
  if (useRedis()) {
    const key = `${PREFIX}:rate:${id}:${slot}`;
    const [count] = await redis([["INCRBY", key, by], ["EXPIRE", key, windowSec]]);
    return count;
  }
  const now = Date.now();
  for (const [key, entry] of localHits) if (entry.until < now) localHits.delete(key);
  const key = `${id}:${slot}`;
  const entry = localHits.get(key) || { count: 0, until: now + windowSec * 1000 };
  entry.count += by;
  localHits.set(key, entry);
  return entry.count;
}

// Returns [{ id, value }] for every record in the namespace.
export async function list(ns) {
  if (useRedis()) {
    const [ids] = await redis([["SMEMBERS", indexKey(ns)]]);
    const out = [];
    const expired = [];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const [values] = await redis([["MGET", ...batch.map((id) => redisKey(ns, id))]]);
      values.forEach((raw, n) => {
        if (raw === null) expired.push(batch[n]);
        else out.push({ id: batch[n], value: unseal(redisKey(ns, batch[n]), raw) });
      });
    }
    if (expired.length) await redis([["SREM", indexKey(ns), ...expired]]);
    return out;
  }
  let files;
  try {
    files = await readdir(join(DATA_DIR, ns));
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const out = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const id = file.slice(0, -5);
    const value = await get(ns, id);
    if (value) out.push({ id, value });
  }
  return out;
}
