// The words and design of every email the site sends. Email apps ignore most
// modern CSS, so the layout is a table with the styles written inline.

const GREEN = "#0b4f42";
const GOLD = "#e9b44c";
const INK = "#10231e";
const MUTED = "#52655f";
const LINE = "#dbe4df";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const PROVIDERS = { letsencrypt: "Let’s Encrypt", google: "Google Trust Services" };

const siteOrigin = () => (process.env.APP_ORIGIN || "").replace(/\/$/, "");

const escape = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function longDate(value) {
  const date = new Date(value || NaN);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function shortNames(domains) {
  return domains.length > 2 ? `${domains[0]} and ${domains.length - 1} more` : domains.join(" and ");
}

function listNames(domains) {
  return domains.length > 10 ? `${domains.slice(0, 10).join(", ")} and ${domains.length - 10} more` : domains.join(", ");
}

function row(label, value, last) {
  const border = last ? "" : `border-bottom:1px solid ${LINE};`;
  return `<tr>
<td style="padding:12px 16px;${border}color:${MUTED};font-size:14px;width:32%;vertical-align:top">${escape(label)}</td>
<td style="padding:12px 16px;${border}color:${INK};font-size:15px;font-weight:600;word-break:break-word">${escape(value)}</td>
</tr>`;
}

// One column, so long file names still fit on a phone.
function fileRow(name, purpose, last) {
  const border = last ? "" : `border-bottom:1px solid ${LINE};`;
  return `<tr>
<td style="padding:12px 16px;${border}color:${INK};font-size:15px;font-weight:600;word-break:break-word">${escape(name)}<br><span style="color:${MUTED};font-size:14px;font-weight:400">${escape(purpose)}</span></td>
</tr>`;
}

function table(rows, draw = row) {
  const body = rows.map(([label, value], i) => draw(label, value, i === rows.length - 1)).join("\n");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border:1px solid ${LINE};border-radius:10px;border-collapse:separate">${body}</table>`;
}

const heading = (text) => `<h2 style="margin:0 0 12px;font-size:17px;line-height:1.4;color:${INK}">${escape(text)}</h2>`;
const paragraph = (text) => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:${INK}">${escape(text)}</p>`;

// Builds the plain and designed versions from the same content, so they agree.
function compose({ subject, preview, title, intro, details = [], sections = [], button, note }) {
  const origin = siteOrigin();
  const facts = details.filter(([, value]) => value);

  const text = [
    title,
    "",
    intro,
    ...(facts.length ? ["", ...facts.map(([label, value]) => `${label}: ${value}`)] : []),
    ...sections.flatMap((s) => ["", s.title, ...s.rows.map(([label, value]) => `- ${label}: ${value}`)]),
    ...(button ? ["", `${button.label}:`, button.url] : []),
    ...(note ? ["", note] : []),
    "",
    "SSLgenro",
    ...(origin ? [origin] : []),
    "",
  ].join("\n");

  const logo = origin.startsWith("https://")
    ? `<td style="padding-right:12px"><img src="${escape(origin)}/apple-touch-icon.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:8px"></td>`
    : "";
  const link = button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td style="border-radius:8px;background:${GREEN}"><a href="${escape(button.url)}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none">${escape(button.label)}</a></td></tr></table>`
    : "";
  const warning = note
    ? `<p style="margin:0;padding:14px 16px;border-left:4px solid ${GOLD};background:#fdf5e2;font-size:14px;line-height:1.6;color:${INK}">${escape(note)}</p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f6f4;font-family:${FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(preview || intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6f4">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:${FONT}">
<tr><td style="padding:20px 28px;background:${GREEN};border-bottom:4px solid ${GOLD};border-radius:12px 12px 0 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo}<td style="font-size:20px;font-weight:700;color:#ffffff">SSLgenro</td></tr></table>
</td></tr>
<tr><td style="padding:32px 28px;background:#ffffff;border-radius:0 0 12px 12px">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:${INK};word-break:break-word">${escape(title)}</h1>
${paragraph(intro)}
${facts.length ? table(facts) : ""}
${sections.map((s) => heading(s.title) + table(s.rows, fileRow)).join("\n")}
${link}
${warning}
</td></tr>
<tr><td style="padding:20px 28px;font-size:13px;line-height:1.6;color:${MUTED};text-align:center">
Sent by SSLgenro${origin ? ` · <a href="${escape(origin)}" style="color:${MUTED}">${escape(origin.replace(/^https?:\/\//, ""))}</a>` : ""}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject, text, html };
}

function certDetails(cert) {
  return [
    [cert.domains.length > 1 ? "Websites" : "Website", listNames(cert.domains)],
    ["Issued by", cert.demo ? "Sample, not trusted by browsers" : PROVIDERS[cert.ca] || PROVIDERS.letsencrypt],
    ["Valid until", longDate(cert.notAfter)],
  ];
}

const vaultButton = (label) => (siteOrigin() ? { label, url: `${siteOrigin()}/#vault` } : null);
const KEY_WARNING =
  "The private key is attached. Don’t forward this email, and delete it once you’ve saved the files. A copy stays in your vault.";

function attachedFiles(cert) {
  return pemAttachments(cert).map((file) => [file.filename, file.purpose]);
}

export function issuedEmail(cert) {
  return compose({
    subject: `Your SSL certificate for ${shortNames(cert.domains)} is ready`,
    title: "Your certificate is ready",
    intro: "Your SSL certificate has been issued. Install the attached files on your web server to turn on HTTPS.",
    details: certDetails(cert),
    sections: [{ title: "Attached files", rows: attachedFiles(cert) }],
    button: vaultButton("Open your vault"),
    note: KEY_WARNING,
  });
}

export function renewedEmail(cert, { attached }) {
  return compose({
    subject: `Your SSL certificate for ${shortNames(cert.domains)} was renewed`,
    title: "Your certificate was renewed",
    intro: attached
      ? "Replace the old files on your web server with the attached ones."
      : "Download the new files from your vault and replace the old ones on your web server.",
    details: certDetails(cert),
    sections: attached ? [{ title: "Attached files", rows: attachedFiles(cert) }] : [],
    button: vaultButton("Open your vault"),
    note: attached ? KEY_WARNING : null,
  });
}

export function expiryEmail(cert, days) {
  const when = days <= 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`;
  return compose({
    subject: `Your SSL certificate for ${shortNames(cert.domains)} expires ${when}`,
    title: `Your certificate expires ${when}`,
    intro: cert.autoRenew
      ? "It’s set to renew by itself, but that hasn’t happened yet. Check your vault, and request a new one if it isn’t replaced soon."
      : "After that, browsers will warn people who visit your site. Request a new certificate and install it before then.",
    details: certDetails(cert),
    button: siteOrigin() ? { label: "Request a new certificate", url: `${siteOrigin()}/#new` } : null,
  });
}

export function confirmEmail({ origin, token }) {
  return compose({
    subject: "Confirm your email for SSLgenro",
    title: "Confirm your email",
    intro: "Thanks for creating an SSLgenro account. Confirm this address to start requesting certificates. The link works for 24 hours.",
    button: { label: "Confirm email", url: `${origin.replace(/\/$/, "")}/#confirm?token=${token}` },
    note: "If you didn’t create this account, don’t use the link. The account can’t request certificates without it.",
  });
}

export function resetEmail({ origin, token }) {
  return compose({
    subject: "Reset your SSLgenro password",
    title: "Reset your password",
    intro: "Someone asked to reset the password for your SSLgenro account. This link works once, for the next hour.",
    button: { label: "Choose a new password", url: `${origin.replace(/\/$/, "")}/#reset?token=${token}` },
    note: "If this wasn’t you, ignore this email. Your password stays the same.",
  });
}

export function adminResetEmail({ origin, token, adminEmail }) {
  return compose({
    subject: "Set a new SSLgenro password",
    title: "Set a new password",
    intro: `The administrator (${adminEmail}) sent you a link to set a new password. It works once, for the next hour.`,
    button: { label: "Choose a new password", url: `${origin.replace(/\/$/, "")}/#reset?token=${token}` },
    note: "If you weren’t expecting this, contact the administrator before using the link.",
  });
}

export function testEmail() {
  return compose({
    subject: "SSLgenro email is working",
    title: "Your email is working",
    intro: "This is a test. Certificates, expiry reminders and password resets will be sent from this address.",
  });
}

export function pemAttachments(cert) {
  const slug = (cert.domains?.[0] || "certificate").replace(/^\*\./, "").replace(/[^a-z0-9.-]/gi, "-");
  return [
    { filename: `${slug}-fullchain.pem`, content: cert.chain || cert.certificate || "", purpose: "What most web servers ask for" },
    { filename: `${slug}.key`, content: cert.privateKey || "", purpose: "Private key. Keep it secret" },
    { filename: `${slug}.crt`, content: cert.certificate || "", purpose: "Certificate only, for some hosting panels" },
  ].filter((f) => f.content);
}
