// Runs both providers against a small in-memory ACME server.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, createPublicKey } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HMAC = Buffer.from("k".repeat(32));
const accounts = new Map();
const authzs = [];
const orders = [];
let server, base, app, appServer, root;

const read = (value) => JSON.parse(Buffer.from(value, "base64url").toString() || "null");

async function ca(req, res) {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (status, body, headers = {}) =>
    res.writeHead(status, { "replay-nonce": "n", "content-type": "application/json", ...headers }).end(JSON.stringify(body));
  if (req.url === "/directory") {
    return send(200, { newNonce: `${base}/nonce`, newAccount: `${base}/account`, newOrder: `${base}/order`, revokeCert: `${base}/revoke` });
  }
  if (req.url === "/nonce") return send(200, {});
  const jws = JSON.parse(raw);
  const header = read(jws.protected);
  const body = jws.payload ? read(jws.payload) : null;
  if (req.url === "/account") {
    const eab = body.externalAccountBinding;
    if (eab) {
      const expected = createHmac("sha256", HMAC).update(`${eab.protected}.${eab.payload}`).digest("base64url");
      assert.deepEqual(read(eab.payload), header.jwk);
      if (eab.signature !== expected) return send(403, { detail: "Bad external account binding." });
    }
    const url = `${base}/account/${accounts.size}`;
    accounts.set(url, { eab: Boolean(eab) });
    return send(201, {}, { location: url });
  }
  if (req.url.startsWith("/account/")) return send(200, {});
  const [, kind, index] = req.url.split("/");
  if (req.url === "/order") {
    const names = body.identifiers.map((i) => i.value);
    const authorizations = names.map((name) => {
      // Like the real ones: anything already open or passed is handed out again.
      let id = authzs.findIndex((a) => a.account === header.kid && a.name === name && ["pending", "valid"].includes(a.status));
      if (id < 0) id = authzs.push({ account: header.kid, name, status: "pending" }) - 1;
      return `${base}/authz/${id}`;
    });
    orders.push({ names, authorizations });
    return send(201, { status: "pending", authorizations }, { location: `${base}/order/${orders.length - 1}` });
  }
  if (kind === "authz") {
    if (body?.status === "deactivated") authzs[index].status = "deactivated";
    const { name, status } = authzs[index];
    return send(200, { status, identifier: { value: name }, challenges: ["http-01", "dns-01"].map((type) => ({ type, token: `t${index}`, status, url: `${base}/challenge/${index}` })) });
  }
  if (kind === "challenge") {
    if (authzs[index].status === "pending") authzs[index].status = "valid";
    return send(200, {});
  }
  const order = orders[index];
  if (kind === "order" && order.certificate) return send(200, { status: "valid", certificate: `${base}/cert/${index}` });
  if (kind === "order") {
    const states = order.authorizations.map((a) => authzs[a.split("/").pop()].status);
    const status = states.every((s) => s === "valid") ? "ready" : states.includes("deactivated") ? "invalid" : "pending";
    return send(200, { status, authorizations: order.authorizations, finalize: `${base}/finalize/${index}` });
  }
  if (kind === "finalize") {
    const pem = `-----BEGIN CERTIFICATE REQUEST-----\n${Buffer.from(body.csr, "base64url").toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END CERTIFICATE REQUEST-----\n`;
    order.csr = execFileSync("openssl", ["req", "-noout", "-verify", "-text"], { input: pem, stdio: ["pipe", "pipe", "ignore"] }).toString();
    order.certificate = true;
    return send(200, { status: "valid", certificate: `${base}/cert/${index}` });
  }
  if (kind === "cert") return res.writeHead(200, { "replay-nonce": "n" }).end("-----BEGIN CERTIFICATE-----\nAA==\n-----END CERTIFICATE-----\n");
  return send(200, {});
}

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${s.address().port}`)));

before(async () => {
  root = process.cwd();
  process.chdir(mkdtempSync(join(tmpdir(), "sslgenro-")));
  server = createServer(ca);
  base = await listen(server);
  const { PROVIDERS } = await import("../backend/src/acme.js");
  for (const provider of Object.values(PROVIDERS)) provider.live = provider.staging = `${base}/directory`;
  const { handler } = await import("../backend/src/app.js");
  appServer = createServer(handler);
  app = await listen(appServer);
});

after(() => {
  process.chdir(root);
  server.close();
  appServer.close();
});

async function call(method, path, token, body) {
  const res = await fetch(app + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: token ? `Bearer ${token}` : "" },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

const join2 = async (email) => (await call("POST", "/api/auth/signup", null, { email, password: "password1" })).data.token;
const order = (token, domains, extra = {}) =>
  call("POST", "/api/orders", token, { domains, email: "shared@real.co", agreeTos: true, ...extra });

test("both providers issue, and one member can't reuse another's proof", async () => {
  const admin = await join2("admin@real.co");
  const alice = await join2("alice@real.co");
  const mallory = await join2("mallory@real.co");

  assert.equal((await order(alice, "alice.com", { ca: "google" })).status, 400);
  assert.equal((await call("GET", "/api/settings/google", alice)).status, 403);
  assert.equal((await call("POST", "/api/settings/google", alice, {})).status, 403);
  const key = { keyId: "abcdef123456", hmacKey: HMAC.toString("base64url") };
  assert.equal((await call("POST", "/api/settings/google", admin, { ...key, hmacKey: "x".repeat(43) })).status, 400);
  assert.deepEqual((await call("GET", "/api/site")).data, { google: false });
  assert.deepEqual((await call("POST", "/api/settings/google", admin, key)).data, { connected: true, enabled: true });
  assert.deepEqual((await call("GET", "/api/site")).data, { google: true });

  for (const provider of ["letsencrypt", "google"]) {
    const name = `${provider}-shop.com`;
    const first = await order(alice, name, { ca: provider });
    assert.equal(first.status, 201);

    // While Alice's check is open, and again once it has passed.
    const early = await order(mallory, name, { ca: provider });
    assert.equal(early.status, 201);
    assert.notEqual(early.data.challenges[0].token, first.data.challenges[0].token);

    const again = await order(alice, name, { ca: provider });
    const issued = await call("POST", `/api/orders/${again.data.id}/issue`, alice);
    assert.equal(issued.status, 200, JSON.stringify(issued.data));
    assert.equal(createPublicKey(issued.data.certificate.privateKey).asymmetricKeyType, provider === "google" ? "rsa" : "ec");

    const stolen = await order(mallory, name, { ca: provider });
    assert.equal(stolen.status, 201);
    const state = authzs[Number(stolen.data.challenges[0].token.slice(1))];
    assert.equal(state.status, "pending", "a fresh check is required");
  }
  const googleCsr = orders.findLast((o) => o.csr && o.names[0].startsWith("google")).csr;
  assert.match(googleCsr, /Public-Key: \(2048 bit\)/);
  assert.match(googleCsr, /DNS:google-shop.com/);

  // Alice keeps her own passed check when she asks again.
  const mine = await order(alice, "alice.com");
  await call("POST", `/api/orders/${mine.data.id}/issue`, alice);
  const repeat = await order(alice, "alice.com");
  assert.equal(repeat.data.challenges[0].token, mine.data.challenges[0].token);

  const certs = (await call("GET", "/api/certs", alice)).data.certs;
  assert.deepEqual(certs.map((c) => c.ca).sort(), ["google", "letsencrypt", "letsencrypt"]);
  assert.ok(!JSON.stringify(await call("GET", "/api/admin/certs", admin)).includes("PRIVATE KEY"));

  assert.equal((await call("PATCH", "/api/settings/google", admin, { enabled: false })).data.enabled, false);
  assert.equal((await order(alice, "alice.com", { ca: "google" })).status, 400);
  assert.equal((await order(alice, "alice.com")).status, 201);
});

test("a request opened before proofs were tracked has to start again", async () => {
  const token = await join2("old@real.co");
  const made = await order(token, "old.com");
  const kv = await import("../backend/src/kv.js");
  for (const { id } of await kv.list("proofs")) await kv.del("proofs", id);
  assert.equal((await call("POST", `/api/orders/${made.data.id}/issue`, token)).status, 409);
});

test("up to 100 names, and wildcards that make a name redundant", async () => {
  const token = await join2("many@real.co");
  const names = (n) => Array.from({ length: n }, (_, i) => `n${i}.many.com`).join(", ");
  assert.equal((await order(token, names(101))).status, 400);
  const made = await order(token, names(100));
  assert.equal(made.data.challenges.length, 100);
  assert.deepEqual(made.data.challenges.map((c) => c.domain), made.data.domains);
  const issued = await call("POST", `/api/orders/${made.data.id}/issue`, token);
  assert.equal(issued.status, 200);
  assert.match(orders.findLast((o) => o.csr).csr, /DNS:n99\.many\.com/);

  const redundant = await order(token, "*.wild.com, www.wild.com", { verificationType: "dns" });
  assert.equal(redundant.status, 400);
  assert.match(redundant.data.error, /already covers www\.wild\.com/);
  assert.equal((await order(token, "wild.com, *.wild.com, a.b.wild.com", { verificationType: "dns" })).status, 201);
});

test("API keys work on the API only, and private keys can stay with the caller", async () => {
  const token = await join2("script@real.co");
  const made = await call("POST", "/api/keys", token, { name: "Server" });
  assert.equal(made.status, 201);
  const { key } = made.data;
  assert.equal(made.data.keys[0].lastUsedAt, null);
  const kv = await import("../backend/src/kv.js");
  assert.ok(!JSON.stringify(await kv.list("apikeys")).includes(key));

  for (const path of ["/api/certs", "/api/keys", "/api/auth/me", "/api/settings", "/api/admin/users"]) {
    assert.equal((await call("GET", path, key)).status, 401, path);
  }
  assert.equal((await call("GET", "/api/v1/certificates", token)).status, 401);
  assert.equal((await call("GET", "/api/v1/certificates", `${key}x`)).status, 401);

  const { generateKeyPairSync } = await import("node:crypto");
  const { createCsrDer } = await import("../backend/src/csr.js");
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
  const csr = `-----BEGIN CERTIFICATE REQUEST-----\n${createCsrDer(["api.com"], pem).toString("base64")}\n-----END CERTIFICATE REQUEST-----\n`;
  const start = (extra) => call("POST", "/api/v1/orders", key, { domains: ["api.com"], agreeTos: true, ...extra });
  assert.equal((await start({ agreeTos: "no" })).status, 400);
  assert.equal((await start({ provider: "other" })).status, 400);
  assert.equal((await start({ csr: "junk" })).status, 400);
  assert.equal((await start({ domains: ["example.com"] })).status, 400);

  const first = await start({ csr });
  assert.equal(first.status, 201);
  assert.match(first.data.challenges[0].path, /^\/\.well-known\/acme-challenge\//);
  const issued = await call("POST", `/api/v1/orders/${first.data.id}/issue`, key);
  assert.equal(issued.status, 200, JSON.stringify(issued.data));
  assert.equal(issued.data.privateKey, null);

  const second = await start({});
  const own = await call("POST", `/api/v1/orders/${second.data.id}/issue`, key);
  assert.match(own.data.privateKey, /PRIVATE KEY/);
  const list = (await call("GET", "/api/v1/certificates", key)).data.certificates;
  assert.deepEqual(list.map((c) => c.status).sort(), ["active", "replaced"]);

  const other = await join2("nosy@real.co");
  const otherKey = (await call("POST", "/api/keys", other, { name: "x" })).data.key;
  for (const path of [`orders/${first.data.id}`, `certificates/${first.data.id}`]) {
    assert.equal((await call("GET", `/api/v1/${path}`, otherKey)).status, 404);
  }
  const id = (await call("GET", "/api/keys", token)).data.keys[0].id;
  assert.equal((await call("DELETE", `/api/keys/${id}`, other)).status, 404);

  // Suspending stops the key at once; deleting it stops it for good.
  const { setSuspended } = await import("../backend/src/moderation.js");
  const userId = (await call("GET", "/api/auth/me", token)).data.user.id;
  await setSuspended(userId, true);
  assert.equal((await call("GET", "/api/v1/certificates", key)).status, 403);
  await setSuspended(userId, false);
  assert.equal((await call("DELETE", `/api/keys/${id}`, token)).data.keys.length, 0);
  assert.equal((await call("GET", "/api/v1/certificates", key)).status, 401);
});

test("new members confirm their email once the site can send it", async () => {
  const { createServer: tcp } = await import("node:net");
  const mails = [];
  const smtp = tcp((socket) => {
    let data = null;
    socket.write("220 t\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (data !== null) {
        data += text;
        if (data.endsWith("\r\n.\r\n")) { mails.push(data); data = null; socket.write("250 ok\r\n"); }
      } else if (text.startsWith("DATA")) { data = ""; socket.write("354 go\r\n"); }
      else socket.write("250 ok\r\n");
    });
    socket.on("error", () => {});
  });
  await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
  const env = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.address().port), SMTP_FROM: "site@b.co", SMTP_STARTTLS: "0" };
  const tokenIn = (mail) => {
    const parts = mail.split("Content-Transfer-Encoding: base64\r\n\r\n");
    return Buffer.from(parts[1].split("--")[0], "base64").toString().match(/#confirm\?token=([0-9a-f]{64})/)[1];
  };
  const before = await join2("before@real.co");
  Object.assign(process.env, env);
  try {
    const { data } = await call("POST", "/api/auth/signup", null, { email: "new@real.co", password: "password1" });
    assert.equal(data.user.confirmed, false);
    assert.equal(mails.length, 1);
    assert.equal((await order(data.token, "new.com")).status, 403);
    assert.equal((await call("POST", "/api/keys", data.token, { name: "x" })).status, 403);
    assert.equal((await call("GET", "/api/auth/me", before)).data.user.confirmed, true);

    assert.equal((await call("POST", "/api/auth/confirm/resend", data.token)).status, 200);
    assert.equal(mails.length, 2);
    assert.equal((await call("POST", "/api/auth/confirm", null, { token: "0".repeat(64) })).status, 400);
    assert.equal((await call("POST", "/api/auth/confirm", null, {})).status, 400);
    const token = tokenIn(mails[0]);
    assert.deepEqual((await call("POST", "/api/auth/confirm", null, { token })).data, { ok: true, email: "new@real.co" });
    assert.equal((await call("POST", "/api/auth/confirm", null, { token })).status, 200);
    assert.equal((await order(data.token, "new.com")).status, 201);

    // An administrator can do it for someone whose mail never arrives.
    const stuck = (await call("POST", "/api/auth/signup", null, { email: "stuck@real.co", password: "password1" })).data;
    const admin = (await call("POST", "/api/auth/login", null, { email: "admin@real.co", password: "password1" })).data.token;
    const listed = (await call("GET", "/api/admin/users", admin)).data.users;
    assert.deepEqual(listed.filter((u) => !u.confirmed).map((u) => u.email), ["stuck@real.co"]);
    assert.equal((await call("POST", "/api/admin/confirm", stuck.token, { userId: stuck.user.id })).status, 403);
    assert.equal((await call("POST", "/api/admin/confirm", admin, { userId: stuck.user.id })).status, 200);
    assert.equal((await call("GET", "/api/auth/me", stuck.token)).data.user.confirmed, true);
  } finally {
    for (const name of Object.keys(env)) delete process.env[name];
    smtp.close();
  }
});

test("administrators see who signs in and can revoke anyone's certificate", async () => {
  const login = (email) => call("POST", "/api/auth/login", null, { email, password: "password1" });
  const admin = (await login("admin@real.co")).data.token;
  const member = await join2("revoke@real.co");
  await login("revoke@real.co");
  const made = await order(member, "revoke-me.com");
  assert.equal((await call("POST", `/api/orders/${made.data.id}/issue`, member)).status, 200);
  const path = `/api/admin/certs/${made.data.id}/revoke`;
  assert.equal((await call("POST", path, member)).status, 403);
  const done = await call("POST", path, admin);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.ok(!JSON.stringify(done.data).includes("PRIVATE KEY"));
  const own = (await call("GET", `/api/certs/${made.data.id}`, member)).data.cert;
  assert.deepEqual([own.status, own.revokedByAdmin], ["revoked", true]);
  assert.equal((await call("POST", path, admin)).status, 200);
  assert.equal((await call("POST", `/api/admin/certs/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/revoke`, admin)).status, 404);

  const { people } = (await call("GET", "/api/admin/certs", admin)).data;
  const person = people.find((p) => p.email === "revoke@real.co");
  assert.deepEqual([person.signIns.length, person.certificates], [2, 1]);
  assert.ok(Date.now() - person.lastActiveAt < 60_000);
  assert.ok(!JSON.stringify(people).includes("password"));

  // Signing out ends the session but keeps the record of the sign-in.
  await call("POST", "/api/auth/logout", member);
  const after = (await call("GET", "/api/admin/certs", admin)).data.people.find((p) => p.email === "revoke@real.co");
  assert.equal(after.signIns.length, 2);
});
