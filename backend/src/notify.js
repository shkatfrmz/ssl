import { issuedEmail, expiryEmail, renewedEmail, pemAttachments } from "./emails.js";
import { sendMail, smtpReady } from "./mailer.js";
import { siteMailer } from "./sitemail.js";
import { isAdmin } from "./users.js";

// Members' mail leaves from the site's mailbox, so it only ever goes to the
// member's own address and never carries certificate files or keys.
export function recipientsFor(user, cert) {
  if (!isAdmin(user)) return [user.email];
  const extra = user.notify?.extraRecipients || [];
  const list = [user.email, cert?.notifyEmail, ...(Array.isArray(extra) ? extra : String(extra).split(/[,\s]+/))];
  return [...new Set(list.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
}

export async function notifyUser(user, { subject, text, html, attachments, to }) {
  const smtp = smtpReady(user.smtp || {}) ? user.smtp : await siteMailer();
  if (!smtp) return { skipped: true, reason: "smtp" };
  return sendMail(smtp, { to: to || recipientsFor(user), subject, text, html, attachments: isAdmin(user) ? attachments : undefined });
}

export async function notifyIssued(user, cert) {
  if (!isAdmin(user) || user.notify?.onIssue === false) return { skipped: true };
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
  const mail = renewedEmail(cert, { attached: isAdmin(user) });
  return notifyUser(user, { ...mail, attachments: pemAttachments(cert), to: recipientsFor(user, cert) });
}
