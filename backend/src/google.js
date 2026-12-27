import * as kv from "./kv.js";
import { AcmeClient, accountRecordId } from "./acme.js";

function badKey(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// Google's API wraps the key in base64 a second time; its command line doesn't.
function readHmacKey(raw) {
  const key = Buffer.from(raw, "base64url");
  const text = key.toString("latin1");
  return /^[A-Za-z0-9_-]{40,}=*$/.test(text) ? Buffer.from(text, "base64url") : key;
}

export async function googleStatus(mode) {
  const account = await kv.get("accounts", accountRecordId({ ca: "google", mode }));
  return { connected: Boolean(account), enabled: Boolean(account?.enabled) };
}

export async function assertGoogleOn(mode) {
  if (!(await googleStatus(mode)).enabled) {
    throw Object.assign(new Error("Google Trust Services isn't available on this site right now."), { status: 400 });
  }
}

// Google's setup key registers one account and then stops working, so only the
// resulting account is kept and the key itself is never stored.
export async function connectGoogle({ keyId, hmacKey, email, mode }) {
  const id = String(keyId || "").trim();
  const secret = String(hmacKey || "").trim();
  if (!/^[A-Za-z0-9_-]{8,}$/.test(id)) throw badKey("Check the key ID. Copy the keyId value exactly.");
  if (!/^[A-Za-z0-9_+/-]{20,}=*$/.test(secret)) throw badKey("Check the secret. Copy the b64MacKey value exactly.");
  try {
    await new AcmeClient({ email, mode, ca: "google" }).register({ keyId: id, hmacKey: readHmacKey(secret) });
  } catch (err) {
    if (!err.data) throw err;
    console.error("google connect", err.message);
    throw badKey("Google didn't accept these values. Each pair works once, so run the second line again and paste the new pair.");
  }
  return googleStatus(mode);
}

export async function setGoogleEnabled(enabled, mode) {
  const id = accountRecordId({ ca: "google", mode });
  const account = await kv.get("accounts", id);
  if (!account) throw badKey("Connect Google Trust Services first.");
  await kv.put("accounts", id, { ...account, enabled });
  return googleStatus(mode);
}
