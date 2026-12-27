import { useEffect, useRef, useState } from "react";
import { deleteCert, getCert, listCerts, renewCert, revokeCert } from "../api.js";
import Shield from "../components/Shield.jsx";
import Names from "../components/Names.jsx";
import { EXPIRY_WARNING_DAYS, daysUntil, download, formatDate, shortList, statusOf } from "../util.js";

export default function Vault({ user }) {
  const [certs, setCerts] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [openId, setOpenId] = useState("");
  const [detail, setDetail] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const detailRef = useRef(null);
  const cloudflare = Boolean(user?.dns?.configured);

  async function refresh() {
    const data = await listCerts();
    setCerts(data.certs || []);
  }

  useEffect(() => {
    refresh()
      .catch((err) => setError(err.message))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (openId) detailRef.current?.scrollIntoView({ block: "nearest" });
  }, [openId]);

  async function onOpen(id) {
    setError("");
    setBusyId(id);
    try {
      const data = await getCert(id);
      setDetail(data.cert);
      setOpenId(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function onRevoke(id) {
    if (!window.confirm("Revoke this certificate? Browsers will stop trusting it, and this can’t be undone.")) return;
    setError("");
    setBusyId(id);
    try {
      await revokeCert(id);
      await refresh();
      if (openId === id) {
        const data = await getCert(id);
        setDetail(data.cert);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function onRenew(id) {
    if (!window.confirm("Renew this certificate now? It takes a minute or two.")) return;
    setError("");
    setBusyId(id);
    try {
      const data = await renewCert(id);
      await refresh();
      setDetail(data.cert);
      setOpenId(data.cert.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function onDelete(id) {
    if (!window.confirm("Delete this certificate from your vault? If it’s still active, it is revoked too, and browsers will stop trusting it. The site’s administrator can still see that it was issued.")) return;
    setError("");
    setBusyId(id);
    try {
      await deleteCert(id);
      if (openId === id) {
        setOpenId("");
        setDetail(null);
      }
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  const expiring = certs.filter((cert) => {
    const days = daysUntil(cert.notAfter);
    return (
      cert.status === "active" && !cert.demo && days !== null && days > 0 && days <= EXPIRY_WARNING_DAYS &&
      !(cert.autoRenew && cloudflare)
    );
  });

  function noteFor(cert) {
    if (cert.renewError) return `Renewal failed: ${cert.renewError}`;
    if (cert.revokedAt) return `Revoked ${formatDate(cert.revokedAt)}${cert.revokedByAdmin ? " by the site’s administrator" : ""}`;
    if (cert.demo) return "Sample, not trusted by browsers";
    if (cert.status === "active" && cert.autoRenew && cloudflare) return "Renews automatically";
    if (cert.status === "active" && cert.reminder && user?.emailReady) return "Reminder on";
    return "";
  }

  return (
    <div className="container page">
      <div className="page-head">
        <div className="title-shield">
          <Shield size={64} mark="lock" />
          <h1>Your vault</h1>
        </div>
        <a className="btn primary" href="#new">New certificate</a>
      </div>

      {error && <p className="banner warn" role="alert">{error}</p>}
      {expiring.map((cert) => (
        <div className="banner soon" key={cert.id}>
          <p>
            <strong>
              {shortList(cert.domains)} expires in {daysUntil(cert.notAfter)}{" "}
              {daysUntil(cert.notAfter) === 1 ? "day" : "days"}.
            </strong>{" "}
            It won’t renew by itself, so request a new one.
          </p>
          <a className="btn quiet" href="#new">Replace it</a>
        </div>
      ))}

      {!loaded && <p className="muted" role="status">Loading…</p>}
      {loaded && !certs.length && !error && (
        <div className="panel empty">
          <h2 className="small">No certificates yet</h2>
          <p className="muted">Your certificates and keys will be kept here once you’ve requested one.</p>
          <a className="btn primary" href="#new">Get your first certificate</a>
        </div>
      )}

      {certs.length > 0 && (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Your certificates">
          <table className="table dash-table vault-table">
            <thead>
              <tr>
                <th scope="col">Website</th>
                <th scope="col">Status</th>
                <th scope="col">Expires</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {certs.map((cert) => {
                const [label, tone] = statusOf(cert);
                const busy = busyId === cert.id;
                return (
                  <tr key={cert.id}>
                    <th scope="row">
                      <Names domains={cert.domains} />
                      <span className="hint">{noteFor(cert)}</span>
                      {cert.ca === "google" && <span className="hint">Google Trust Services</span>}
                      {cert.source === "api" && <span className="hint">Requested by a script</span>}
                    </th>
                    <td data-label="Status"><span className={`tag ${tone}`}>{label}</span></td>
                    <td data-label="Expires">{cert.status === "revoked" ? "No longer valid" : formatDate(cert.notAfter)}</td>
                    <td className="row-buttons">
                      <div className="row-actions">
                        <button className="btn quiet" type="button" disabled={busy} onClick={() => onOpen(cert.id)}>Open</button>
                        {cert.status === "active" && (cloudflare || cert.demo) && (
                          <button className="btn quiet" type="button" disabled={busy} onClick={() => onRenew(cert.id)}>Renew</button>
                        )}
                        {cert.status === "active" && (
                          <button className="btn danger" type="button" disabled={busy} onClick={() => onRevoke(cert.id)}>Revoke</button>
                        )}
                        <button className="btn danger" type="button" disabled={busy} onClick={() => onDelete(cert.id)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <section className="panel stack" ref={detailRef} aria-label="Certificate files">
          <h2 className="small">{shortList(detail.domains)}</h2>
          <div className="actions">
            <button className="btn primary" type="button" onClick={() => download(`${detail.domains[0]}-fullchain.pem`, detail.chain || "")}>
              Download full chain
            </button>
            {detail.privateKey && (
              <button className="btn primary" type="button" onClick={() => download(`${detail.domains[0]}.key`, detail.privateKey)}>
                Download private key
              </button>
            )}
            <button className="btn quiet" type="button" onClick={() => download(`${detail.domains[0]}.crt`, detail.certificate || "")}>
              Download certificate only
            </button>
            <button
              className="text-link"
              type="button"
              onClick={() => {
                setDetail(null);
                setOpenId("");
              }}
            >
              Close
            </button>
          </div>
          {!detail.privateKey && (
            <p className="muted">The private key was made on your server and stays there. We don’t have a copy.</p>
          )}
          <textarea readOnly value={detail.certificate || ""} spellCheck="false" aria-label="Certificate text" />
        </section>
      )}
    </div>
  );
}
