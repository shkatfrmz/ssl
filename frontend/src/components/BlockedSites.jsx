import { useEffect, useState } from "react";
import { addBlock, listBlocks, removeBlock } from "../api.js";
import Shield from "./Shield.jsx";

export default function BlockedSites() {
  const [blocks, setBlocks] = useState([]);
  const [domain, setDomain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listBlocks()
      .then((data) => setBlocks(data.blocks))
      .catch((err) => setError(err.message));
  }, []);

  async function change(work) {
    setError("");
    setBusy(true);
    try {
      setBlocks((await work()).blocks);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel setting">
      <div className="stack tight">
        <Shield size={52} mark="lock" />
        <h2 className="small">Blocked websites</h2>
        <p className="muted">
          Nobody can request or renew a certificate for these, or for anything under them. Certificates already issued
          keep working until they expire.
        </p>
      </div>
      <div className="stack tight">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (await change(() => addBlock(domain))) setDomain("");
          }}
        >
          <div className="field">
            <label htmlFor="blockDomain">Website</label>
            <div className="inline-add">
              <input
                id="blockDomain"
                type="text"
                autoCapitalize="none"
                spellCheck="false"
                placeholder="yourdomain.com"
                required
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
              <button className="btn primary" type="submit" disabled={busy}>Block</button>
            </div>
          </div>
        </form>
        {error && <p className="banner warn" role="alert">{error}</p>}
        {blocks.length === 0 ? (
          <p className="hint">Nothing is blocked.</p>
        ) : (
          <ul className="blocks">
            {blocks.map((block) => (
              <li key={block.domain}>
                <span>{block.domain}</span>
                <button
                  className="btn quiet"
                  type="button"
                  disabled={busy}
                  aria-label={`Unblock ${block.domain}`}
                  onClick={() => change(() => removeBlock(block.domain))}
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
