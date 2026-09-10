import { useEffect, useState } from "react";
import { deleteCert, getCert, listCerts, renewCert, revokeCert } from "../api.js";

function download(filename, content) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Vault({ onIssue }) {
  const [certs, setCerts] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [openId, setOpenId] = useState("");
  const [detail, setDetail] = useState(null);

  async function refresh() {
    const data = await listCerts();
    setCerts(data.certs || []);
  }

  useEffect(() => {
    refresh().catch((err) => setError(err.message));
  }, []);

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
    if (!window.confirm("Revoke this certificate with Let's Encrypt? Browsers will stop trusting it.")) return;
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
    if (!window.confirm("Renew now? DNS-01 needs a Cloudflare token in Settings so TXT records are published automatically.")) return;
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
    if (!window.confirm("Delete this certificate from your vault? Active certs are revoked first when possible.")) return;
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

  return (
    <section className="page">
      <div className="container">
        <header className="page-head">
          <div>
            <p className="eyebrow">Vault</p>
            <h1>Your issued certificates</h1>
            <p className="lede">Download PEMs, revoke with Let's Encrypt, or remove the record from SSLgenro.</p>
          </div>
          <button className="primary-btn" type="button" onClick={onIssue}>
            Issue new
          </button>
        </header>

        {error && <p className="banner warn">{error}</p>}

        {!certs.length && (
          <div className="panel empty-vault">
            <h2>No certificates yet</h2>
            <p className="lede">Issue your first certificate to populate this vault.</p>
            <button className="primary-btn" type="button" onClick={onIssue}>
              Start issuance
            </button>
          </div>
        )}

        <div className="vault-list">
          {certs.map((cert) => (
            <article className="vault-card" key={cert.id}>
              <div>
                <h3>{cert.domains.join(", ")}</h3>
                <p className="field-hint">
                  {cert.status === "revoked" ? "Revoked" : cert.status === "replaced" ? "Replaced" : "Active"}
                  {cert.demo ? " · preview" : ""}
                  {cert.autoRenew ? " · auto-renew" : ""}
                  {cert.notAfter ? ` · until ${cert.notAfter}` : ""}
                  {cert.renewError ? ` · renew error: ${cert.renewError}` : ""}
                </p>
              </div>
              <div className="actions">
                <button className="ghost" type="button" disabled={busyId === cert.id} onClick={() => onOpen(cert.id)}>
                  Open
                </button>
                {cert.status === "active" && (
                  <button className="ghost" type="button" disabled={busyId === cert.id} onClick={() => onRenew(cert.id)}>
                    Renew
                  </button>
                )}
                {cert.status === "active" && (
                  <button className="ghost danger" type="button" disabled={busyId === cert.id} onClick={() => onRevoke(cert.id)}>
                    Revoke
                  </button>
                )}
                <button className="ghost danger" type="button" disabled={busyId === cert.id} onClick={() => onDelete(cert.id)}>
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>

        {detail && (
          <div className="panel vault-detail">
            <header className="panel-head">
              <h2>{detail.domains.join(", ")}</h2>
              <p>
                Status: {detail.status}
                {detail.revokedAt ? ` · revoked ${detail.revokedAt}` : ""}
              </p>
            </header>
            <div className="actions">
              <button
                className="secondary-btn"
                type="button"
                onClick={() => download(`${detail.domains[0]}.crt`, detail.certificate || "")}
              >
                Download certificate
              </button>
              <button
                className="secondary-btn"
                type="button"
                onClick={() => download(`${detail.domains[0]}.key`, detail.privateKey || "")}
              >
                Download private key
              </button>
              <button
                className="secondary-btn"
                type="button"
                onClick={() => download(`${detail.domains[0]}-fullchain.pem`, detail.chain || "")}
              >
                Download full chain
              </button>
            </div>
            <textarea readOnly value={detail.certificate || ""} spellCheck="false" />
          </div>
        )}
      </div>
    </section>
  );
}
