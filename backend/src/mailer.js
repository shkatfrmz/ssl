import { connect as tlsConnect } from "node:tls";
import { createConnection } from "node:net";

const PRESETS = {
  gmail: { host: "smtp.gmail.com", port: 587, secure: false },
  o365: { host: "smtp.office365.com", port: 587, secure: false },
  custom: { host: "", port: 587, secure: false },
};

export function smtpPreset(name) {
  return { ...(PRESETS[name] || PRESETS.custom) };
}

function encodeUtf8(str) {
  return `=?UTF-8?B?${Buffer.from(String(str), "utf8").toString("base64")}?=`;
}

function wrapBase64(b64) {
  return String(b64).replace(/(.{76})/g, "$1\r\n");
}

function buildMime({ from, to, subject, text, attachments = [] }) {
  const boundary = `sslgenro-${Date.now().toString(36)}`;
  const toList = Array.isArray(to) ? to.join(", ") : to;
  const headers = [
    `From: ${from}`,
    `To: ${toList}`,
    `Subject: ${encodeUtf8(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  const parts = [];
  parts.push(`--${boundary}`);
  parts.push("Content-Type: text/plain; charset=utf-8");
  parts.push("Content-Transfer-Encoding: 8bit");
  parts.push("");
  parts.push(text.replace(/\n/g, "\r\n"));
  for (const file of attachments) {
    parts.push(`--${boundary}`);
    parts.push(`Content-Type: application/octet-stream; name="${file.filename}"`);
    parts.push("Content-Transfer-Encoding: base64");
    parts.push(`Content-Disposition: attachment; filename="${file.filename}"`);
    parts.push("");
    parts.push(wrapBase64(Buffer.from(file.content, "utf8").toString("base64")));
  }
  parts.push(`--${boundary}--`);
  parts.push("");
  return `${headers.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`;
}

function readReply(socket) {
  return new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => {
      socket.off("data", onData);
      reject(new Error("SMTP timed out waiting for a reply."));
    }, 20000);
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || "";
      if (/^\d{3} /.test(last)) {
        clearTimeout(timer);
        socket.off("data", onData);
        resolve({ code: Number(last.slice(0, 3)), text: buf });
      }
    };
    socket.on("data", onData);
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function writeLine(socket, line) {
  socket.write(`${line}\r\n`);
}

async function command(socket, line, expect) {
  if (line !== null) writeLine(socket, line);
  const reply = await readReply(socket);
  if (expect && !expect.includes(reply.code)) {
    throw new Error(`SMTP ${reply.code}: ${reply.text.trim()}`);
  }
  return reply;
}

function upgradeTls(socket, host) {
  return new Promise((resolve, reject) => {
    const tlsSock = tlsConnect({ socket, servername: host, rejectUnauthorized: true }, () => resolve(tlsSock));
    tlsSock.once("error", reject);
  });
}

function openSocket({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const onErr = (err) => reject(err);
    const onReady = (socket) => {
      socket.setTimeout(25000, () => socket.destroy(new Error("SMTP socket timed out.")));
      resolve(socket);
    };
    if (secure) {
      const socket = tlsConnect({ host, port, servername: host }, () => onReady(socket));
      socket.once("error", onErr);
    } else {
      const socket = createConnection({ host, port }, () => onReady(socket));
      socket.once("error", onErr);
    }
  });
}

export function publicSmtp(smtp = {}) {
  const preset = smtp.preset || "custom";
  const defaults = smtpPreset(preset);
  return {
    preset,
    host: smtp.host || defaults.host,
    port: Number(smtp.port || defaults.port || 587),
    secure: Boolean(smtp.secure),
    username: smtp.username || "",
    fromEmail: smtp.fromEmail || smtp.username || "",
    fromName: smtp.fromName || "SSLgenro",
    configured: smtpReady({ ...smtp, preset, host: smtp.host || defaults.host }),
  };
}

export function smtpReady(smtp = {}) {
  const from = smtp.fromEmail || smtp.username;
  const host = smtp.host;
  if (!from || !host) return false;
  if (smtp.password) return true;
  return (smtp.preset || "custom") === "custom";
}

export async function sendMail(smtp, { to, subject, text, attachments = [] }) {
  const preset = smtpPreset(smtp.preset || "custom");
  const host = smtp.host || preset.host;
  const port = Number(smtp.port || preset.port || 587);
  // Port 465 speaks TLS from the first byte; the others upgrade with STARTTLS.
  const secure = port === 465 || Boolean(smtp.secure ?? preset.secure);
  const username = smtp.username || smtp.fromEmail;
  const password = smtp.password;
  const fromEmail = smtp.fromEmail || username;
  if (!host || !fromEmail) {
    throw Object.assign(new Error("SMTP is not fully configured."), { status: 400 });
  }
  const recipients = (Array.isArray(to) ? to : String(to).split(/[,\s]+/)).map((e) => e.trim()).filter(Boolean);
  if (!recipients.length) throw Object.assign(new Error("No notification recipients."), { status: 400 });

  let socket = await openSocket({ host, port, secure });
  socket.setEncoding("utf8");
  await command(socket, null, [220]);
  await command(socket, `EHLO sslgenro.local`, [250]);
  const useStartTls = !secure && port !== 465 && port !== 25 && smtp.starttls !== false;
  if (useStartTls) {
    await command(socket, "STARTTLS", [220]);
    socket = await upgradeTls(socket, host);
    socket.setEncoding("utf8");
    await command(socket, `EHLO sslgenro.local`, [250]);
  }
  if (username && password) {
    await command(socket, "AUTH LOGIN", [334]);
    await command(socket, Buffer.from(username).toString("base64"), [334]);
    await command(socket, Buffer.from(password).toString("base64"), [235]);
  }
  await command(socket, `MAIL FROM:<${fromEmail}>`, [250]);
  for (const rcpt of recipients) {
    await command(socket, `RCPT TO:<${rcpt}>`, [250, 251]);
  }
  await command(socket, "DATA", [354]);
  const fromHeader = smtp.fromName ? `${encodeUtf8(smtp.fromName)} <${fromEmail}>` : fromEmail;
  const mime = buildMime({ from: fromHeader, to: recipients, subject, text, attachments });
  socket.write(`${mime.replace(/^\./gm, "..")}\r\n.\r\n`);
  await command(socket, null, [250]);
  try {
    writeLine(socket, "QUIT");
  } catch {
    /* ignore */
  }
  socket.end();
  return { ok: true, to: recipients };
}

export function issuedEmail(cert) {
  const names = cert.domains.join(", ");
  return {
    subject: `SSLgenro: certificate issued for ${names}`,
    text: [
      `A Let's Encrypt certificate was issued for:`,
      names,
      "",
      cert.notAfter ? `Valid until: ${cert.notAfter}` : "",
      "",
      "The certificate, private key, and full chain are attached.",
      "Install them on your edge and keep the private key secret.",
      "",
      "SSLgenro",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function expiryEmail(cert, days) {
  const names = cert.domains.join(", ");
  return {
    subject: `SSLgenro: certificate for ${names} expires in ${days} day${days === 1 ? "" : "s"}`,
    text: [
      `Your certificate for ${names} expires on ${cert.notAfter || "the listed date"}.`,
      "",
      cert.autoRenew
        ? "Auto-renew is enabled. SSLgenro will attempt unattended renewal if DNS API credentials are stored."
        : "Auto-renew is off. Sign in to SSLgenro and issue a replacement before expiry.",
      "",
      "SSLgenro",
    ].join("\n"),
  };
}

export function renewedEmail(cert) {
  const names = cert.domains.join(", ");
  return {
    subject: `SSLgenro: certificate renewed for ${names}`,
    text: [
      `Your certificate was renewed without a manual DNS/HTTP challenge.`,
      `Names: ${names}`,
      cert.notAfter ? `New expiry: ${cert.notAfter}` : "",
      "",
      "Replace the previous files on your server with the attachments.",
      "",
      "SSLgenro",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function resetEmail({ origin, token }) {
  const link = `${origin.replace(/\/$/, "")}/#reset?token=${token}`;
  return {
    subject: "SSLgenro: reset your password",
    text: [
      "A password reset was requested for your SSLgenro account.",
      "",
      "Open this link within one hour:",
      link,
      "",
      "If you did not request this, ignore the message. Your password stays the same.",
      "",
      "SSLgenro",
    ].join("\n"),
  };
}

export function adminResetEmail({ origin, token, adminEmail }) {
  const link = `${origin.replace(/\/$/, "")}/#reset?token=${token}`;
  return {
    subject: "SSLgenro: an administrator reset your password",
    text: [
      `An administrator (${adminEmail}) started a password reset for your SSLgenro account.`,
      "",
      "Set a new password with this link (valid one hour):",
      link,
      "",
      "If this was unexpected, contact your operator.",
      "",
      "SSLgenro",
    ].join("\n"),
  };
}

export function pemAttachments(cert) {
  const slug = (cert.domains?.[0] || "certificate").replace(/^\*\./, "").replace(/[^a-z0-9.-]/gi, "-");
  return [
    { filename: `${slug}.crt`, content: cert.certificate || "" },
    { filename: `${slug}.key`, content: cert.privateKey || "" },
    { filename: `${slug}-fullchain.pem`, content: cert.chain || cert.certificate || "" },
  ].filter((f) => f.content);
}
