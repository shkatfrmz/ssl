import * as kv from "./kv.js";

const HOUR = 60 * 60 * 1000;
const KEEP_SEC = 90 * 24 * 60 * 60;
const lastWrite = new Map();

// Notes that someone is using the site, at most once an hour each. People stay
// signed in for a month, so sign-ins alone would miss most visits.
export async function noteSeen(userId) {
  const now = Date.now();
  if (now - (lastWrite.get(userId) || 0) < HOUR) return;
  lastWrite.set(userId, now);
  await kv.put("seen", userId, { at: now }).catch((err) => console.error("seen", err.message));
}

// Uses the session's id, so sign-ins from before this existed can be read from
// the sessions themselves without counting any twice.
export async function noteLogin(sessionId, userId, at) {
  await kv.put("logins", sessionId, { userId, at }, { ttl: KEEP_SEC }).catch((err) => console.error("login", err.message));
}

export async function listLogins() {
  const [sessions, logins] = await Promise.all([kv.list("sessions"), kv.list("logins")]);
  const all = new Map(sessions.map(({ id, value }) => [id, { userId: value.userId, at: value.createdAt }]));
  for (const { id, value } of logins) all.set(id, value);
  const oldest = Date.now() - KEEP_SEC * 1000;
  return [...all.values()].filter((login) => login.at >= oldest);
}

export async function listSeen() {
  return new Map((await kv.list("seen")).map((row) => [row.id, row.value.at]));
}

export async function pruneLogins() {
  const oldest = Date.now() - KEEP_SEC * 1000;
  for (const { id, value } of await kv.list("logins")) if (value.at < oldest) await kv.del("logins", id);
}
