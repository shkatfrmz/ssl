import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMime } from "../backend/src/mailer.js";
import * as emails from "../backend/src/emails.js";

const cert = {
  domains: ["yourdomain.com", "www.yourdomain.com"],
  ca: "google",
  notAfter: "Mar 27 06:35:52 2027 GMT",
  certificate: "CERT",
  chain: "CHAIN",
  privateKey: "KEY",
};

test("emails carry matching plain and designed versions, never the key itself", () => {
  process.env.APP_ORIGIN = "https://getcrt.example";
  const link = { origin: "https://getcrt.example", token: "abc" };
  const all = [
    emails.issuedEmail(cert),
    emails.renewedEmail(cert, { attached: true }),
    emails.renewedEmail(cert, { attached: false }),
    emails.expiryEmail(cert, 1),
    emails.resetEmail(link),
    emails.adminResetEmail({ ...link, adminEmail: '<b>"x"@y.co' }),
    emails.testEmail(),
  ];
  for (const mail of all) {
    assert.ok(mail.subject && mail.text && mail.html.startsWith("<!DOCTYPE html>"));
    assert.doesNotMatch(mail.html + mail.text, /undefined|null|NaN|Invalid/);
    assert.doesNotMatch(mail.html, /<b>/);
  }
  assert.match(all[0].text, /Valid until: March 27, 2027/);
  assert.match(all[0].html, /Google Trust Services/);
  assert.doesNotMatch(all[2].html, /attached/i);
  assert.match(all[3].subject, /expires in 1 day$/);
  assert.match(all[4].html, /href="https:\/\/getcrt\.example\/#reset\?token=abc"/);
  delete process.env.APP_ORIGIN;
});

test("messages are well formed", () => {
  const many = { ...cert, domains: Array.from({ length: 100 }, (_, i) => `n${i}.yourdomain.com`) };
  const mail = emails.issuedEmail(many);
  const raw = buildMime({ from: "a@b.co", fromEmail: "a@b.co", to: ["c@d.co"], ...mail, attachments: emails.pemAttachments(many) });
  assert.ok(raw.split("\r\n").every((line) => line.length <= 200));
  assert.doesNotMatch(raw, /[^\r]\n/);
  assert.match(raw, /^Date: \w{3}, \d{2} \w{3} \d{4} [\d:]+ \+0000$/m);
  assert.match(raw, /^Message-ID: <[^>]+@b\.co>$/m);
  assert.equal(raw.match(/filename="/g).length, 3);
});
