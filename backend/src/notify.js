import { sendMail, issuedEmail, expiryEmail, renewedEmail, pemAttachments, smtpReady } from "./mailer.js";

export function recipientsFor(user, cert) {
  const extra = user.notify?.extraRecipients || [];
  const list = [user.email, cert?.notifyEmail, ...(Array.isArray(extra) ? extra : String(extra).split(/[,\s]+/))];
  return [...new Set(list.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
}

export async function notifyUser(user, { subject, text, attachments, to }) {
  if (!smtpReady(user.smtp || {})) return { skipped: true, reason: "smtp" };
  const dest = to || recipientsFor(user);
  return sendMail(user.smtp, { to: dest, subject, text, attachments });
}

export async function notifyIssued(user, cert) {
  if (user.notify?.onIssue === false) return { skipped: true };
  const mail = issuedEmail(cert);
  return notifyUser(user, { ...mail, attachments: pemAttachments(cert), to: recipientsFor(user, cert) });
}

export async function notifyExpiry(user, cert, days) {
  if (user.notify?.onExpiry === false) return { skipped: true };
  const mail = expiryEmail(cert, days);
  return notifyUser(user, { ...mail, to: recipientsFor(user, cert) });
}

export async function notifyRenewed(user, cert) {
  if (user.notify?.onRenew === false) return { skipped: true };
  const mail = renewedEmail(cert);
  return notifyUser(user, { ...mail, attachments: pemAttachments(cert), to: recipientsFor(user, cert) });
}
