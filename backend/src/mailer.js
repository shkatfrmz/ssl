import { randomUUID } from "node:crypto";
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

// Header text is split so that no encoded piece passes the 75 character limit.
function encodeUtf8(str) {
  const pieces = [];
  let piece = "";
  for (const char of String(str)) {
    if (Buffer.byteLength(piece + char) > 42) {
      pieces.push(piece);
      piece = "";
    }
    piece += char;
  }
  pieces.push(piece);
  return pieces.map((p) => `=?UTF-8?B?${Buffer.from(p, "utf8").toString("base64")}?=`).join("\r\n ");
}

function base64Lines(content) {
  return Buffer.from(content, "utf8").toString("base64").replace(/(.{76})(?=.)/g, "$1\r\n");
}

function textPart(type, content) {
  return [`Content-Type: ${type}; charset=utf-8`, "Content-Transfer-Encoding: base64", "", base64Lines(content)];
}

export function buildMime({ from, fromEmail, to, subject, text, html, attachments = [] }) {
  const id = randomUUID();
  const mixed = `mixed-${id}`;
  const alternative = `alternative-${id}`;
  const lines = [
    `From: ${from}`,
    `To: ${Array.isArray(to) ? to.join(", ") : to}`,
    `Subject: ${encodeUtf8(subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}@${fromEmail.split("@")[1] || "sslgenro.local"}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    "",
    `--${alternative}`,
    ...textPart("text/plain", text),
  ];
  if (html) lines.push(`--${alternative}`, ...textPart("text/html", html));
  lines.push(`--${alternative}--`);
  for (const file of attachments) {
    lines.push(
      `--${mixed}`,
      `Content-Type: application/octet-stream; name="${file.filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${file.filename}"`,
      "",
      base64Lines(file.content)
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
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

export async function sendMail(smtp, { to, subject, text, html, attachments = [] }) {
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
  const mime = buildMime({ from: fromHeader, fromEmail, to: recipients, subject, text, html, attachments });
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
