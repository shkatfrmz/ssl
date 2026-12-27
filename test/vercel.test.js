import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";

const strings = new Map();
const sets = new Map();
let redisDown = false;
let api, redisServer, apiServer;

function run([cmd, key, ...args]) {
  const set = sets.get(key) || sets.set(key, new Set()).get(key);
  switch (cmd) {
    case "GET": return strings.get(key) ?? null;
    case "MGET": return [key, ...args].map((k) => strings.get(k) ?? null);
    case "SET":
      if (args.includes("NX") && strings.has(key)) return null;
      strings.set(key, args[0]);
      return "OK";
    case "DEL": return Number(strings.delete(key));
    case "SADD": args.forEach((a) => set.add(a)); return 1;
    case "SREM": args.forEach((a) => set.delete(a)); return 1;
    case "INCRBY": strings.set(key, (strings.get(key) || 0) + args[0]); return strings.get(key);
    case "EXPIRE": return 1;
    case "SMEMBERS": return [...set];
    default: throw new Error(cmd);
  }
}

const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${server.address().port}`)));

before(async () => {
  redisServer = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    if (redisDown) return res.writeHead(500).end("{}");
    assert.equal(req.headers.authorization, "Bearer t");
    res.end(JSON.stringify(JSON.parse(raw).map((c) => ({ result: run(c) }))));
  });
  Object.assign(process.env, {
    VERCEL: "1",
    KV_REST_API_URL: await listen(redisServer),
    KV_REST_API_TOKEN: "t",
    DATA_KEY: "x".repeat(40),
    CRON_SECRET: "cron-secret",
  });
  const { default: handler } = await import("../api/index.js");
  apiServer = createServer(handler);
  api = await listen(apiServer);
});

after(() => {
  redisServer.close();
  apiServer.close();
});

async function call(method, path, { token, body, auth } = {}) {
  const res = await fetch(api + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: auth || (token ? `Bearer ${token}` : "") },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, data: await res.json() };
}

test("account and certificate flow", async () => {
  const first = await call("POST", "/api/auth/signup", { body: { email: "a@b.co", password: "password1" } });
  assert.equal(first.status, 201);
  assert.equal(first.data.user.role, "admin");
  assert.match(first.headers.get("set-cookie"), /Secure/);
  const token = first.data.token;
  assert.equal((await call("POST", "/api/auth/signup", { body: { email: "A@b.co", password: "password1" } })).status, 409);
  const second = await call("POST", "/api/auth/signup", { body: { email: "c@d.co", password: "password2" } });
  assert.equal(second.data.user.role, "user");

  const order = await call("POST", "/api/orders", { token, body: { domains: "example.com", agreeTos: true, autoRenew: true } });
  assert.equal(order.status, 201);
  const id = order.data.id;
  assert.equal((await call("POST", `/api/orders/${id}/check`, { token })).status, 200);
  const issued = await call("POST", `/api/orders/${id}/issue`, { token });
  assert.match(issued.data.certificate.privateKey, /PRIVATE KEY/);
  assert.equal((await call("GET", "/api/certs", { token })).data.certs.length, 1);
  assert.equal((await call("GET", `/api/certs/${id}`, { token: second.data.token })).status, 404);

  for (const [key, value] of strings) {
    if (key.includes(":rate:")) continue;
    assert.ok(!key.includes(token));
    assert.doesNotMatch(value + Buffer.from(value, "base64").toString("latin1"), /PRIVATE KEY|a@b\.co|passwordHash/);
  }

  await call("POST", "/api/auth/password", { token, body: { currentPassword: "password1", password: "password3" } });
  assert.equal((await call("GET", "/api/auth/me", { token })).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "a@b.co", password: "password3" } })).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "a@b.co", password: "password1" } })).status, 401);
});

test("only administrators can use settings", async () => {
  const login = await call("POST", "/api/auth/login", { body: { email: "c@d.co", password: "password2" } });
  const token = login.data.token;
  assert.equal(login.data.user.emailReady, false);
  const smtp = { host: "127.0.0.1", port: 1, username: "c", password: "p", fromEmail: "c@d.co" };
  assert.equal((await call("PATCH", "/api/settings", { token, body: { smtp } })).status, 403);
  for (const [method, path] of [["GET", ""], ["POST", "/test-mail"], ["POST", "/test-dns"]]) {
    assert.equal((await call(method, `/api/settings${path}`, { token })).status, 403);
  }
  const order = await call("POST", "/api/orders", { token, body: { domains: "example.com", agreeTos: true, autoRenew: true } });
  assert.equal(order.data.autoRenew, false);
  const change = await call("POST", "/api/auth/password", { token, body: { currentPassword: "password2", password: "password4" } });
  assert.equal(change.status, 200);
  await call("POST", "/api/auth/password", { token: change.data.token, body: { currentPassword: "password4", password: "password2" } });
});

test("settings a member saved earlier are ignored", async () => {
  const { accountFor } = await import("../backend/src/users.js");
  const old = { id: "x", role: "user", smtp: { host: "h", password: "p" }, dns: { provider: "cloudflare", token: "t" } };
  assert.deepEqual([accountFor(old).smtp, accountFor(old).dns], [{}, { provider: "none" }]);
  const admin = { ...old, role: "admin" };
  assert.equal(accountFor(admin), admin);
});

test("members are mailed from the site's mailbox, at their own address, without files", async () => {
  const { createServer: tcp } = await import("node:net");
  let mail = "";
  const smtpServer = tcp((socket) => {
    let inData = false;
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      mail += text;
      if (inData) {
        if (text.includes("\r\n.\r\n")) { inData = false; socket.write("250 ok\r\n"); }
        return;
      }
      if (/^DATA/m.test(text)) { inData = true; socket.write("354 go\r\n"); }
      else socket.write(/^QUIT/m.test(text) ? "221 bye\r\n" : "250 ok\r\n");
    });
    socket.on("error", () => {});
  });
  await new Promise((r) => smtpServer.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpServer.address().port), SMTP_FROM: "site@b.co", SMTP_STARTTLS: "0" });
  try {
    const { notifyExpiry, notifyRenewed, notifyIssued } = await import("../backend/src/notify.js");
    const member = { role: "user", email: "m@b.co", smtp: {}, notify: { extraRecipients: ["other@b.co"] } };
    const cert = { domains: ["yourshop.com"], notifyEmail: "victim@b.co", privateKey: "SECRETKEY", certificate: "C", chain: "C", notAfter: new Date().toUTCString() };
    assert.equal((await notifyIssued(member, cert)).skipped, true);
    await notifyExpiry(member, cert, 5);
    await notifyRenewed(member, cert);
    assert.match(mail, /RCPT TO:<m@b\.co>/);
    assert.doesNotMatch(mail, /victim|other@|SECRETKEY|filename=/);
    assert.ok(!mail.includes(Buffer.from("SECRETKEY").toString("base64")));
  } finally {
    for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_FROM", "SMTP_STARTTLS"]) delete process.env[k];
    smtpServer.close();
  }
});

test("password reset does not reveal accounts", async () => {
  const known = await call("POST", "/api/auth/forgot", { body: { email: "a@b.co" } });
  const unknown = await call("POST", "/api/auth/forgot", { body: { email: "nobody@b.co" } });
  assert.equal(known.status, 503);
  assert.deepEqual([known.status, known.data], [unknown.status, unknown.data]);
});

test("ADMIN_EMAIL cannot be claimed by signing up", async () => {
  process.env.ADMIN_EMAIL = "boss@b.co";
  const res = await call("POST", "/api/auth/signup", { body: { email: "boss@b.co", password: "password1" } });
  delete process.env.ADMIN_EMAIL;
  assert.equal(res.data.user.role, "user");
});

test("login guessing is limited per account", async () => {
  const statuses = [];
  for (let i = 0; i < 12; i++) {
    statuses.push((await call("POST", "/api/auth/login", { body: { email: "victim@b.co", password: "x" } })).status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.deepEqual(statuses.slice(10), [429, 429]);
});

test("administrators see every certificate ever issued, without keys", async () => {
  const signIn = async (email, password) => (await call("POST", "/api/auth/login", { body: { email, password } })).data.token;
  const member = await signIn("c@d.co", "password2");
  const admin = await signIn("a@b.co", "password3");
  assert.equal((await call("GET", "/api/admin/certs", { token: member })).status, 403);

  const { saveCert } = await import("../backend/src/certs.js");
  const userId = (await call("GET", "/api/auth/me", { token: member })).data.user.id;
  const id = "00000000-0000-4000-8000-000000000001";
  const notAfter = new Date(Date.now() + 5 * 86_400_000).toUTCString();
  await saveCert({ id, userId, domains: ["yourdomain.com"], status: "revoked", privateKey: "TOPSECRET", certificate: "PEMBODY", chain: "PEMBODY", notAfter, autoRenew: true, createdAt: Date.now() });

  const find = async () => {
    const { data } = await call("GET", "/api/admin/certs", { token: admin });
    assert.doesNotMatch(JSON.stringify(data), /TOPSECRET|PEMBODY|passwordHash|PRIVATE KEY/);
    return data.certs.find((cert) => cert.id === id);
  };
  const before = await find();
  assert.deepEqual([before.owner.email, before.domains, before.notAfter], ["c@d.co", ["yourdomain.com"], notAfter]);
  assert.equal(before.autoRenew, false);
  assert.equal(before.deletedAt, null);

  assert.equal((await call("DELETE", `/api/certs/${id}`, { token: member })).status, 200);
  assert.equal((await call("GET", `/api/certs/${id}`, { token: member })).status, 404);
  assert.ok((await find()).deletedAt);
});

test("suspending, blocking and failed requests", async () => {
  const login = (email, password) => call("POST", "/api/auth/login", { body: { email, password } });
  const admin = (await login("a@b.co", "password3")).data;
  const member = (await login("c@d.co", "password2")).data;
  const as = { token: admin.token };
  for (const [method, path] of [["POST", "suspend"], ["GET", "blocks"], ["POST", "blocks"], ["DELETE", "blocks"]]) {
    assert.equal((await call(method, `/api/admin/${path}`, { token: member.token, body: method === "GET" ? undefined : {} })).status, 403);
  }

  assert.equal((await call("POST", "/api/admin/suspend", { ...as, body: { userId: admin.user.id, suspended: true } })).status, 400);
  assert.equal((await call("POST", "/api/admin/suspend", { ...as, body: { userId: member.user.id, suspended: true } })).status, 200);
  assert.equal((await call("GET", "/api/certs", { token: member.token })).status, 401);
  assert.equal((await login("c@d.co", "password2")).status, 403);
  assert.equal((await login("c@d.co", "wrong-password")).status, 401);
  assert.equal((await call("POST", "/api/admin/suspend", { ...as, body: { userId: member.user.id, suspended: false } })).status, 200);
  const back = await login("c@d.co", "password2");
  assert.equal(back.status, 200);

  assert.equal((await call("POST", "/api/admin/blocks", { ...as, body: { domain: "nope" } })).status, 400);
  const added = await call("POST", "/api/admin/blocks", { ...as, body: { domain: "https://*.Blocked-Site.com/path" } });
  assert.deepEqual(added.data.blocks.map((b) => b.domain), ["blocked-site.com"]);
  const order = await call("POST", "/api/orders", {
    token: back.data.token,
    body: { domains: "www.blocked-site.com", email: "c@realmail.co", agreeTos: true },
  });
  assert.equal(order.status, 403);
  const seen = (await call("GET", "/api/admin/certs", as)).data.failures.find((f) => f.domains[0] === "www.blocked-site.com");
  assert.deepEqual([seen.step, seen.owner.email, seen.attempts, seen.solved], ["blocked", "c@d.co", 1, false]);
  assert.equal((await call("DELETE", "/api/admin/blocks", { ...as, body: { domain: "blocked-site.com" } })).data.blocks.length, 0);

  const { isCovered, recordFailure } = await import("../backend/src/moderation.js");
  assert.ok(isCovered("*.site.com", "a.site.com"));
  assert.ok(isCovered("a.b.site.com", "site.com"));
  assert.ok(!isCovered("notsite.com", "site.com"));
  assert.ok(!isCovered("site.com", "a.site.com"));

  const { saveCert } = await import("../backend/src/certs.js");
  const failure = { id: "f1", userId: member.user.id, domains: ["fixed.com"], step: "check", message: "404" };
  await recordFailure(failure);
  await recordFailure(failure);
  const find = async () => (await call("GET", "/api/admin/certs", as)).data.failures.find((f) => f.id === "f1");
  assert.deepEqual([(await find()).attempts, (await find()).solved], [2, false]);
  await saveCert({ id: "c1", userId: member.user.id, domains: ["fixed.com", "www.fixed.com"], status: "active", createdAt: Date.now() + 1 });
  assert.equal((await find()).solved, true);
});

test("cron needs the secret", async () => {
  assert.equal((await call("GET", "/api/cron/maintenance")).status, 401);
  assert.equal((await call("GET", "/api/cron/maintenance", { auth: "Bearer cron-secret" })).status, 200);
});

test("a storage outage is an error, not an empty database", async () => {
  redisDown = true;
  const res = await call("POST", "/api/auth/signup", { body: { email: "evil@b.co", password: "password1" } });
  redisDown = false;
  assert.equal(res.status, 503);
});

test("missing configuration is reported", async () => {
  const saved = process.env.DATA_KEY;
  delete process.env.DATA_KEY;
  const res = await call("POST", "/api/auth/signup", { body: { email: "z@b.co", password: "password1" } });
  process.env.DATA_KEY = saved;
  assert.equal(res.status, 503);
  assert.match(res.data.error, /DATA_KEY/);
});

test("bodies parsed by Vercel are accepted", async () => {
  const { default: handler } = await import("../api/index.js");
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    Object.defineProperty(req, "body", { get: () => JSON.parse(raw) });
    handler(req, res);
  });
  const url = await listen(server);
  const res = await fetch(`${url}/api/auth/login`, { method: "POST", body: JSON.stringify({ email: "c@d.co", password: "password2" }) });
  const bad = await fetch(`${url}/api/auth/login`, { method: "POST", body: "{nope" });
  server.close();
  assert.equal(res.status, 200);
  assert.equal(bad.status, 400);
});

test("CSR is valid according to openssl", async () => {
  const { createCsrDer } = await import("../backend/src/csr.js");
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const long = `${"a".repeat(60)}.example.org`;
  for (const domains of [["example.org", "*.example.org"], [long], Array.from({ length: 10 }, (_, i) => `host-${i}.example.org`)]) {
    const out = execFileSync("openssl", ["req", "-inform", "DER", "-noout", "-verify", "-text"], {
      input: createCsrDer(domains, pem), stdio: ["pipe", "pipe", "pipe"], encoding: "utf8",
    });
    for (const d of domains) assert.ok(out.includes(`DNS:${d}`));
  }
  assert.throws(() => execFileSync("openssl", ["req", "-inform", "DER", "-noout", "-verify"], { input: Buffer.from("junk"), stdio: "pipe" }));
});

test("visitor address on Vercel and behind a local proxy", async () => {
  const { clientIp } = await import("../backend/src/limits.js");
  const req = (remoteAddress, headers = {}) => ({ headers, socket: { remoteAddress } });
  assert.equal(clientIp(req("10.0.0.1", { "x-real-ip": "9.9.9.9" })), "9.9.9.9");
  delete process.env.VERCEL;
  try {
    assert.equal(clientIp(req("::ffff:127.0.0.1", { "x-forwarded-for": "1.1.1.1, 2.2.2.2" })), "2.2.2.2");
    assert.equal(clientIp(req("127.0.0.1")), null);
    assert.equal(clientIp(req("5.5.5.5", { "x-forwarded-for": "1.1.1.1" })), "5.5.5.5");
  } finally {
    process.env.VERCEL = "1";
  }
});
