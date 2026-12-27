import { pool } from "./pool.js";
function apexOf(name) {
  const host = String(name || "")
    .replace(/^\*\./, "")
    .replace(/\.$/, "")
    .toLowerCase();
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return host;
  return parts.slice(-2).join(".");
}

export function publicDns(dns = {}) {
  return {
    provider: dns.provider || "none",
    zone: dns.zone || "",
    configured: Boolean(dns.provider && dns.provider !== "none" && dns.token),
  };
}

async function cf(path, token, { method = "GET", body } = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const msg = data?.errors?.[0]?.message || `Cloudflare API ${res.status}`;
    throw Object.assign(new Error(msg), { status: 502, data });
  }
  return data;
}

async function zoneId(token, domain, preferred) {
  if (preferred) {
    const exact = await cf(`/zones?name=${encodeURIComponent(preferred)}`, token);
    if (exact.result?.[0]?.id) return exact.result[0].id;
  }
  const apex = apexOf(domain);
  const listed = await cf(`/zones?name=${encodeURIComponent(apex)}`, token);
  if (listed.result?.[0]?.id) return listed.result[0].id;
  throw Object.assign(new Error(`No Cloudflare zone found for ${apex}.`), { status: 400 });
}

export async function upsertTxt({ token, zone, name, content }) {
  const zid = await zoneId(token, name.replace(/^_acme-challenge\./, ""), zone);
  const existing = await cf(
    `/zones/${zid}/dns_records?type=TXT&name=${encodeURIComponent(name)}`,
    token
  );
  for (const rec of existing.result || []) {
    if (rec.content === content) return { id: rec.id, zoneId: zid, reused: true };
  }
  const created = await cf(`/zones/${zid}/dns_records`, token, {
    method: "POST",
    body: { type: "TXT", name, content, ttl: 60 },
  });
  return { id: created.result.id, zoneId: zid };
}

export async function deleteTxt({ token, zoneId, recordId }) {
  if (!zoneId || !recordId) return;
  await cf(`/zones/${zoneId}/dns_records/${recordId}`, token, { method: "DELETE" }).catch(() => {});
}

export async function publishChallenges(dns, challenges) {
  if (!dns?.token || dns.provider !== "cloudflare") {
    throw Object.assign(new Error("Store a Cloudflare API token in Settings to auto-renew without repeating TXT steps."), {
      status: 400,
    });
  }
  const published = [];
  try {
    const records = challenges.filter((challenge) => challenge.type === "dns-01");
    await pool(records, 5, async (challenge) => {
      const rec = await upsertTxt({
        token: dns.token,
        zone: dns.zone,
        name: challenge.recordName,
        content: challenge.recordValue,
      });
      published.push(rec);
    });
  } catch (err) {
    await cleanupChallenges(dns, published);
    throw err;
  }
  return published;
}

export async function cleanupChallenges(dns, published = []) {
  if (!dns?.token) return;
  await pool(published, 5, (rec) => deleteTxt({ token: dns.token, zoneId: rec.zoneId, recordId: rec.id }));
}

export async function verifyCloudflare(dns = {}) {
  if (!dns.token) {
    throw Object.assign(new Error("Save a Cloudflare API token first."), { status: 400 });
  }
  const listed = await cf("/zones?per_page=20", dns.token);
  const zones = (listed.result || []).map((z) => z.name);
  if (dns.zone) {
    const match = zones.find((name) => name === String(dns.zone).toLowerCase()) || (await zoneId(dns.token, dns.zone, dns.zone));
    return { ok: true, zones, zone: dns.zone, matched: Boolean(match) };
  }
  return { ok: true, zones };
}
