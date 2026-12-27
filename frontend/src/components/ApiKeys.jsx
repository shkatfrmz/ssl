import { useEffect, useState } from "react";
import { createApiKey, deleteApiKey, listApiKeys } from "../api.js";
import { formatDate } from "../util.js";
import CopyField from "./CopyField.jsx";

export default function ApiKeys() {
  const [keys, setKeys] = useState([]);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listApiKeys()
      .then((data) => setKeys(data.keys))
      .catch((err) => setError(err.message));
  }, []);

  async function run(work) {
    setError("");
    setBusy(true);
    try {
      const data = await work();
      setKeys(data.keys);
      setFresh(data.key || "");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack tight">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => createApiKey(name))) setName("");
        }}
      >
        <div className="field">
          <label htmlFor="keyName">Name for the new key</label>
          <div className="inline-add">
            <input
              id="keyName"
              type="text"
              maxLength={60}
              placeholder="Web server"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn primary" type="submit" disabled={busy}>Create key</button>
          </div>
        </div>
      </form>
      {error && <p className="banner warn" role="alert">{error}</p>}
      {fresh && (
        <div className="banner ok stack tight" role="status">
          <CopyField label="Copy your key now" value={fresh} />
          <p>We can’t show it again. Anyone who has it can request certificates from your account.</p>
        </div>
      )}
      {keys.length > 0 && (
        <ul className="blocks">
          {keys.map((key) => (
            <li key={key.id}>
              <span>
                {key.name}
                <span className="hint">
                  Ends in {key.ending} · {key.lastUsedAt ? `Last used ${formatDate(key.lastUsedAt)}` : "Not used yet"}
                </span>
              </span>
              <button
                className="btn danger"
                type="button"
                disabled={busy}
                aria-label={`Delete ${key.name}`}
                onClick={() => {
                  if (window.confirm(`Delete “${key.name}”? Scripts using it will stop renewing certificates.`)) {
                    run(() => deleteApiKey(key.id));
                  }
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
