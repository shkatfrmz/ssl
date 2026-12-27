import { createHash } from "node:crypto";
import * as kv from "./kv.js";

const HOUR = 60 * 60;

// [max requests, window in seconds]
const RULES = {
  signupIp: [5, HOUR],
  loginIp: [30, 15 * 60],
  loginEmail: [10, 15 * 60],
  forgotIp: [10, HOUR],
  forgotEmail: [3, HOUR],
  resetIp: [10, HOUR],
  confirmIp: [30, HOUR],
  confirmUser: [5, HOUR],
  orderUser: [20, HOUR],
  mailUser: [10, HOUR],
  apiUser: [300, HOUR],
  // Google allows the site 100 new requests an hour; the rest is for renewals.
  googleSite: [80, HOUR],
  // It also allows 300 new ownership checks an hour, one for each name.
  googleNames: [240, HOUR],
};

// Returns null when the visitor's address cannot be known, which skips the
// per-address limits; the per-account ones still apply.
export function clientIp(req) {
  // Vercel overwrites x-real-ip, so visitors cannot forge it there.
  if (process.env.VERCEL) return String(req.headers["x-real-ip"] || "unknown");
  const peer = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  if (peer !== "::1" && !peer.startsWith("127.")) return peer || null;
  // Behind a proxy on the same server: the last entry is the one it added.
  return String(req.headers["x-forwarded-for"] || "").split(",").pop().trim() || null;
}

export async function limit(rule, subject, { by = 1, message = "Too many attempts. Wait a while and try again." } = {}) {
  if (subject === null) return;
  const [max, windowSec] = RULES[rule];
  const id = createHash("sha256").update(String(subject).trim().toLowerCase()).digest("hex").slice(0, 32);
  if ((await kv.hit(`${rule}:${id}`, windowSec, by)) > max) {
    throw Object.assign(new Error(message), { status: 429 });
  }
}
