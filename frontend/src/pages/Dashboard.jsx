import { useEffect, useMemo, useRef, useState } from "react";
import { adminRevokeCert, listAllCerts } from "../api.js";
import Email from "../components/Email.jsx";
import Names from "../components/Names.jsx";
import FailedRequests from "../components/FailedRequests.jsx";
import People from "../components/People.jsx";
import { daysUntil, formatDate, shortList, statusOf } from "../util.js";

const isLive = (cert) => ["Active", "Expires soon"].includes(statusOf(cert)[0]);
// A replaced certificate still works until it expires, so it can be revoked too.
const canRevoke = (cert) => !cert.demo && (isLive(cert) || (statusOf(cert)[0] === "Replaced" && daysUntil(cert.notAfter) > 0));
const isExpiring = (cert) => statusOf(cert)[0] === "Expires soon";

const FILTERS = [
  ["all", "All", (cert) => !cert.demo],
  ["active", "Active", (cert) => !cert.demo && isLive(cert)],
  ["expiring", "Expiring soon", (cert) => !cert.demo && isExpiring(cert)],
  ["ended", "Ended", (cert) => !cert.demo && !isLive(cert)],
  ["samples", "Samples", (cert) => cert.demo],
];

function issuedThisMonth(cert) {
  const now = new Date();
  const issued = new Date(cert.issuedAt);
  return issued.getMonth() === now.getMonth() && issued.getFullYear() === now.getFullYear();
}

function expiryNote(cert) {
  if (!isLive(cert)) return "";
  const days = daysUntil(cert.notAfter);
  const left = days === 1 ? "1 day left" : `${days} days left`;
  if (cert.renewError) return `${left}, renewal failed`;
  return cert.autoRenew ? `${left}, renews automatically` : left;
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState("");
  const [note, setNote] = useState("");
  const failedRef = useRef(null);
  const tableRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    listAllCerts()
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  // The list can be long, so bring the result to where the person can see it.
  useEffect(() => {
    messageRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [error, note]);

  async function onRevoke(cert) {
    const names = shortList(cert.domains);
    const who = cert.owner ? cert.owner.email : "a removed account";
    const question = `Revoke the certificate for ${names}, requested by ${who}? Visitors may see security warnings on that site until a new one is installed. This can’t be undone.`;
    if (!window.confirm(question)) return;
    setError("");
    setNote("");
    setBusyId(cert.id);
    try {
      await adminRevokeCert(cert.id);
      setData(await listAllCerts());
      setNote(`The certificate for ${names} is revoked. The owner can still request another. To stop that, block the website or suspend the account in Accounts.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  function showPerson(email) {
    setSearch(email);
    setFilter("all");
    tableRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  const certs = data?.certs || [];
  const real = certs.filter((cert) => !cert.demo);
  const samples = certs.length - real.length;

  const rows = useMemo(() => {
    const matches = FILTERS.find(([key]) => key === filter)[2];
    const term = search.trim().toLowerCase();
    const found = certs.filter(
      (cert) =>
        matches(cert) &&
        [...cert.domains, cert.owner?.email, cert.owner?.name].some((text) => String(text || "").toLowerCase().includes(term))
    );
    if (sort === "expiry") {
      // Certificates still in use come first, soonest to expire at the top.
      found.sort((a, b) => isLive(b) - isLive(a) || new Date(a.notAfter) - new Date(b.notAfter));
    }
    return found;
  }, [data, filter, search, sort]);

  if (!data) {
    return (
      <div className="container page">
        <h1>Dashboard</h1>
        {error ? <p className="banner warn" role="alert">{error}</p> : <p className="muted" role="status">Loading…</p>}
      </div>
    );
  }

  const unsolved = data.failures.filter((failure) => !failure.solved).length;

  const stats = [
    ["Certificates issued", real.length, `${real.filter(issuedThisMonth).length} this month`, "all"],
    ["Active now", real.filter(isLive).length, "In use and not expired", "active"],
    ["Expiring soon", real.filter(isExpiring).length, "Within 14 days", "expiring"],
  ];

  return (
    <div className="container page">
      <div className="stack page-intro">
        <h1>Dashboard</h1>
        <p className="lede">Who uses this site, and every certificate issued on it.</p>
      </div>

      <div className="stats">
        {stats.map(([label, value, note, key]) => (
          <button
            className={key === "expiring" && value > 0 ? "stat alert" : "stat"}
            type="button"
            key={key}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            <span className="stat-label">{label}</span>
            <strong>{value}</strong>
            <span className="hint">{note}</span>
          </button>
        ))}
        <button className={unsolved > 0 ? "stat alert" : "stat"} type="button" onClick={() => failedRef.current?.scrollIntoView({ behavior: "smooth" })}>
          <span className="stat-label">Failed requests</span>
          <strong>{unsolved}</strong>
          <span className="hint">Not solved yet</span>
        </button>
      </div>

      {(error || note) && (
        <p className={error ? "banner warn dash-message" : "banner ok dash-message"} role={error ? "alert" : "status"} ref={messageRef}>
          {error || note}
        </p>
      )}

      <div className="panel dash" ref={tableRef}>
        <div className="dash-tools">
          <div className="field grow">
            <label htmlFor="dashSearch">Search</label>
            <input
              id="dashSearch"
              type="search"
              placeholder="Website or person"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="dashFilter">Show</label>
            <select id="dashFilter" value={filter} onChange={(e) => setFilter(e.target.value)}>
              {FILTERS.map(([key, label, test]) => (
                <option key={key} value={key}>{label} ({certs.filter(test).length})</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="dashSort">Sort by</label>
            <select id="dashSort" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="expiry">Expiring first</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="muted dash-empty">
            {real.length === 0 && filter === "all" && !search
              ? "No certificates have been issued yet. They’ll appear here as soon as someone requests one."
              : "Nothing matches. Try another search or choose All."}
          </p>
        ) : (
          <table className="table dash-table cert-table" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Website</th>
                <th role="columnheader" scope="col">Requested by</th>
                <th role="columnheader" scope="col">Issued</th>
                <th role="columnheader" scope="col">Expires</th>
                <th role="columnheader" scope="col">Status</th>
                <th role="columnheader" scope="col"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((cert) => {
                const [label, tone] = statusOf(cert);
                return (
                  <tr role="row" key={cert.id}>
                    <th role="rowheader" scope="row"><Names domains={cert.domains} /></th>
                    <td role="cell" data-label="Requested by">
                      <span className="wrap">
                        {cert.owner ? <Email value={cert.owner.email} /> : "Account removed"}
                        {cert.owner?.name && <span className="hint">{cert.owner.name}</span>}
                      </span>
                    </td>
                    <td role="cell" data-label="Issued">
                      <span>
                        {formatDate(cert.issuedAt)}
                        {cert.renewal && <span className="hint">Renewal</span>}
                        {cert.ca === "google" && <span className="hint">Google</span>}
                        {cert.source === "api" && <span className="hint">By script</span>}
                      </span>
                    </td>
                    <td role="cell" data-label="Expires">
                      <span>
                        {formatDate(cert.notAfter)}
                        <span className="hint">{expiryNote(cert)}</span>
                      </span>
                    </td>
                    <td role="cell" data-label="Status"><span className={`tag ${tone}`}>{label}</span></td>
                    <td role="cell" className="dash-action">
                      {canRevoke(cert) && (
                        <button
                          className="btn danger"
                          type="button"
                          disabled={Boolean(busyId)}
                          aria-label={`Revoke ${shortList(cert.domains)}`}
                          onClick={() => onRevoke(cert)}
                        >
                          {busyId === cert.id ? "Revoking…" : "Revoke"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {samples > 0 && (
        <p className="hint">
          Totals leave out {samples} practice {samples === 1 ? "certificate" : "certificates"} for example.com. Choose
          Samples to see {samples === 1 ? "it" : "them"}.
        </p>
      )}
      <People people={data.people} onShow={showPerson} />
      <div ref={failedRef}>
        <FailedRequests failures={data.failures} />
      </div>
    </div>
  );
}
