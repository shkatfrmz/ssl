export function download(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function daysUntil(value) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : Math.ceil((time - Date.now()) / 86_400_000);
}

export const MAX_NAMES = 100;

export function shortList(domains, shown = 3) {
  const more = domains.length - shown;
  return more > 0 ? `${domains.slice(0, shown).join(", ")} and ${more} more` : domains.join(", ");
}

export const PROVIDER_NAMES = { letsencrypt: "Let’s Encrypt", google: "Google Trust Services" };

export const EXPIRY_WARNING_DAYS = 14;

// Let's Encrypt sets how long certificates last and has announced these cuts:
// https://letsencrypt.org/2025/12/02/from-90-to-45.html
// Google's stay at 90 days because we request RSA certificates from them.
export function certificateLife(ca = "letsencrypt", now = Date.now()) {
  if (ca === "google") return { days: "90 days", about: "3 months" };
  if (now >= Date.UTC(2028, 1, 16)) return { days: "45 days", about: "about 6 weeks" };
  if (now >= Date.UTC(2027, 1, 10)) return { days: "64 days", about: "about 2 months" };
  return { days: "90 days", about: "3 months" };
}

export function statusOf(cert) {
  const days = daysUntil(cert.notAfter);
  if (cert.deletedAt) return ["Deleted", "off"];
  if (cert.status === "revoked") return ["Revoked", "bad"];
  if (cert.status === "replaced") return ["Replaced", "off"];
  if (days !== null && days <= 0) return ["Expired", "bad"];
  if (days !== null && days <= EXPIRY_WARNING_DAYS) return ["Expires soon", "soon"];
  return ["Active", "good"];
}
