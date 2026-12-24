import { smtpReady } from "./mailer.js";
import { isAdmin, listUsers } from "./users.js";

function platformSmtp() {
  const host = process.env.SMTP_HOST;
  const fromEmail = process.env.SMTP_FROM || process.env.SMTP_USER;
  if (!host || !fromEmail) return null;
  return {
    preset: "custom",
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "1",
    starttls: process.env.SMTP_STARTTLS !== "0", // "0" only for a relay on the same machine
    username: process.env.SMTP_USER || "",
    password: process.env.SMTP_PASS || "",
    fromEmail,
    fromName: process.env.SMTP_FROM_NAME || "SSLgenro",
  };
}

// The mailbox that serves the whole site: the server's own, or an administrator's.
export async function siteMailer() {
  const platform = platformSmtp();
  if (platform && smtpReady(platform)) return platform;
  const admin = (await listUsers()).find((u) => isAdmin(u) && smtpReady(u.smtp || {}));
  return admin?.smtp || null;
}
