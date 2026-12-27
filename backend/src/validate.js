const DOMAIN_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The most that Let's Encrypt and Google accept on one certificate.
export const MAX_NAMES = 100;

export function parseDomains(raw) {
  if (!raw || typeof raw !== "string") return [];
  const parts = raw
    .split(/[,\s]+/)
    .map((d) =>
      d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "")
        .replace(/:\d+$/, "")
    )
    .filter(Boolean);

  const unique = [...new Set(parts)];
  return unique;
}

export function assertDomains(domains) {
  if (!domains.length) {
    throw Object.assign(new Error("Enter at least one domain name."), { status: 400 });
  }
  if (domains.length > MAX_NAMES) {
    throw Object.assign(new Error(`You can include at most ${MAX_NAMES} names per certificate.`), { status: 400 });
  }
  for (const domain of domains) {
    if (domain.includes("localhost") || domain.endsWith(".local") || domain.endsWith(".internal") || domain.endsWith(".lan")) {
      throw Object.assign(new Error(`"${domain}" is not a public domain Let's Encrypt can issue for.`), { status: 400 });
    }
    if (!DOMAIN_RE.test(domain)) {
      throw Object.assign(new Error(`"${domain}" is not a valid domain name.`), { status: 400 });
    }
    // Let's Encrypt refuses the whole request when a wildcard makes a name redundant.
    const wildcard = `*.${domain.slice(domain.indexOf(".") + 1)}`;
    if (!domain.startsWith("*.") && domains.includes(wildcard)) {
      throw Object.assign(new Error(`${wildcard} already covers ${domain}. Remove ${domain} and try again.`), { status: 400 });
    }
  }
}

export function assertEmail(email, { strictContact = true } = {}) {
  if (!email || !EMAIL_RE.test(email)) {
    throw Object.assign(new Error("Enter a valid email address for your Let's Encrypt account."), { status: 400 });
  }
  if (!strictContact) return;
  const domain = email.split("@")[1] || "";
  if (
    domain === "example.com" ||
    domain === "example.org" ||
    domain === "example.net" ||
    domain.endsWith(".example") ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".localhost") ||
    domain.endsWith(".test")
  ) {
    throw Object.assign(
      new Error("Let's Encrypt rejects this email domain. Use a real mailbox you can receive mail at."),
      { status: 400 }
    );
  }
}

export function needsDns(domains, verificationType) {
  const wildcard = domains.some((d) => d.startsWith("*."));
  if (wildcard && verificationType !== "dns") {
    throw Object.assign(new Error("Wildcard certificates require DNS verification."), { status: 400 });
  }
  return verificationType === "dns" || wildcard;
}
