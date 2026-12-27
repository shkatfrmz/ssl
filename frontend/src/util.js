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

export const EXPIRY_WARNING_DAYS = 14;

export function statusOf(cert) {
  const days = daysUntil(cert.notAfter);
  if (cert.deletedAt) return ["Deleted", "off"];
  if (cert.status === "revoked") return ["Revoked", "bad"];
  if (cert.status === "replaced") return ["Replaced", "off"];
  if (days !== null && days <= 0) return ["Expired", "bad"];
  if (days !== null && days <= EXPIRY_WARNING_DAYS) return ["Expires soon", "soon"];
  return ["Active", "good"];
}
