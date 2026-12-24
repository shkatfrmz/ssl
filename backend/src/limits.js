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
  orderUser: [20, HOUR],
  mailUser: [10, HOUR],
};

export function clientIp(req) {
  // Vercel overwrites x-real-ip, so visitors cannot forge it there.
  const ip = process.env.VERCEL ? req.headers["x-real-ip"] : req.socket?.remoteAddress;
  return String(ip || "unknown");
}

export async function limit(rule, subject) {
  const [max, windowSec] = RULES[rule];
  const id = createHash("sha256").update(String(subject).trim().toLowerCase()).digest("hex").slice(0, 32);
  if ((await kv.hit(`${rule}:${id}`, windowSec)) > max) {
    throw Object.assign(new Error("Too many attempts. Wait a while and try again."), { status: 429 });
  }
}
