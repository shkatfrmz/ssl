import * as kv from "./kv.js";
import { assertDomains, parseDomains } from "./validate.js";

const FAILURE_TTL_SEC = 90 * 24 * 60 * 60;

function forbidden(message) {
  return Object.assign(new Error(message), { status: 403 });
}

// Suspensions are stored apart from the account, so saving an account (such as
// a password change already in progress) can never undo one.
export async function isSuspended(userId) {
  return Boolean(await kv.get("suspensions", String(userId)));
}

export async function assertNotSuspended(userId) {
  if (await isSuspended(userId)) {
    throw forbidden("This account is suspended. Contact the site's administrator.");
  }
}

export function setSuspended(userId, suspended) {
  return suspended ? kv.put("suspensions", userId, { at: Date.now() }) : kv.del("suspensions", userId);
}

export async function listSuspended() {
  return new Map((await kv.list("suspensions")).map((row) => [row.id, row.value.at]));
}

export function blockName(raw) {
  const [name = ""] = parseDomains(String(raw || ""));
  const domain = name.replace(/^\*\./, "");
  assertDomains(domain ? [domain] : []);
  return domain;
}

export function addBlock(domain) {
  return kv.put("blocks", domain, { domain, createdAt: Date.now() });
}

export function removeBlock(domain) {
  return kv.del("blocks", domain);
}

export async function listBlocks() {
  return (await kv.list("blocks")).map((row) => row.value).sort((a, b) => a.domain.localeCompare(b.domain));
}

// A block covers the name and everything under it, including wildcards that
// would reach it from one level up.
export function isCovered(requested, blocked) {
  const name = requested.replace(/^\*\./, "");
  if (name === blocked || name.endsWith(`.${blocked}`)) return true;
  return requested.startsWith("*.") && blocked.slice(blocked.indexOf(".") + 1) === name;
}

export async function assertNotBlocked(domains) {
  const blocks = await listBlocks();
  const hit = domains.find((domain) => blocks.some((block) => isCovered(domain, block.domain)));
  if (hit) throw forbidden(`Certificates for ${hit} aren't available on this site. Contact the administrator.`);
}

// Keeps one record per request, updated on each retry. Never blocks the caller.
export async function recordFailure({ id, userId, domains, step, message }) {
  try {
    const previous = await kv.get("failures", id);
    const now = Date.now();
    await kv.put(
      "failures",
      id,
      {
        id,
        userId,
        domains,
        step,
        message: String(message || "Unknown error.").slice(0, 600),
        attempts: (previous?.attempts || 0) + 1,
        firstAt: previous?.firstAt || now,
        lastAt: now,
      },
      { ttl: FAILURE_TTL_SEC }
    );
  } catch (err) {
    console.error("failure record", err.message);
  }
}

// Runs one step of a request and records why it failed. Our own storage being
// down says nothing about the request, so that is left out.
export async function recordingFailure(details, work) {
  try {
    return await work();
  } catch (err) {
    // Node reports any connection problem as a bare "fetch failed".
    const message = err.message === "fetch failed" ? "Could not connect to Let's Encrypt." : err.message;
    if (err.status !== 503) await recordFailure({ ...details, message });
    throw err;
  }
}

export async function listFailures() {
  return (await kv.list("failures")).map((row) => row.value).sort((a, b) => b.lastAt - a.lastAt);
}

export async function pruneFailures() {
  const oldest = Date.now() - FAILURE_TTL_SEC * 1000;
  for (const failure of await listFailures()) if (failure.lastAt < oldest) await kv.del("failures", failure.id);
}
