import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, readdir } from "node:fs/promises";
import { join } from "node:path";

const RESET_DIR = join(process.cwd(), "data", "resets");
const TTL_MS = 60 * 60 * 1000;

await mkdir(RESET_DIR, { recursive: true });

function digest(token) {
  return createHash("sha256").update(token).digest("hex");
}

function pathFor(hash) {
  return join(RESET_DIR, `${hash}.json`);
}

export async function createResetToken(userId) {
  const token = randomBytes(32).toString("hex");
  const hash = digest(token);
  const record = {
    hash,
    userId,
    createdAt: Date.now(),
    expiresAt: Date.now() + TTL_MS,
  };
  await writeFile(pathFor(hash), JSON.stringify(record));
  return token;
}

export async function consumeResetToken(token) {
  const hash = digest(String(token || ""));
  let record;
  try {
    record = JSON.parse(await readFile(pathFor(hash), "utf8"));
  } catch {
    return null;
  }
  await unlink(pathFor(hash)).catch(() => {});
  if (!record || Date.now() > record.expiresAt) return null;
  return record;
}

export async function pruneResets() {
  let files = [];
  try {
    files = await readdir(RESET_DIR);
  } catch {
    return;
  }
  const now = Date.now();
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const record = JSON.parse(await readFile(join(RESET_DIR, file), "utf8"));
      if (now > record.expiresAt) await unlink(join(RESET_DIR, file)).catch(() => {});
    } catch {
      /* ignore */
    }
  }
}
