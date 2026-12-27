import { useEffect, useState } from "react";
import { connectGoogle, googleStatus, setGoogleEnabled } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import Shield from "./Shield.jsx";

const COMMANDS = `gcloud services enable publicca.googleapis.com
gcloud publicca external-account-keys create`;

export default function GooglePanel() {
  const { refreshUser } = useAuth();
  const [status, setStatus] = useState({ connected: false, enabled: false });
  const [keyId, setKeyId] = useState("");
  const [hmacKey, setHmacKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    googleStatus().then(setStatus).catch((err) => setError(err.message));
  }, []);

  async function run(work, done) {
    setError("");
    setNote("");
    setBusy(true);
    try {
      setStatus(await work());
      setKeyId("");
      setHmacKey("");
      setNote(done);
      await refreshUser();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel setting">
      <div className="stack tight">
        <Shield size={52} mark="check" />
        <h2 className="small">Google certificates</h2>
        <p className="muted">
          Lets people choose Google Trust Services instead of Let’s Encrypt. It’s free, and every Google certificate is
          requested through your own Google Cloud account.
        </p>
      </div>
      <div className="stack tight">
        {status.connected && (
          <>
            <p>
              <span className={status.enabled ? "tag good" : "tag off"}>{status.enabled ? "On" : "Off"}</span>
            </p>
            <div className="actions">
              <button
                className={status.enabled ? "btn danger" : "btn primary"}
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => setGoogleEnabled(!status.enabled),
                    status.enabled
                      ? "Google is off. Certificates already issued keep working."
                      : "Google is on. People can now choose it."
                  )
                }
              >
                {status.enabled ? "Turn off" : "Turn on"}
              </button>
            </div>
          </>
        )}
        {!status.enabled && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              run(() => connectGoogle({ keyId, hmacKey }), "Google is connected. People can now choose it.");
            }}
          >
            {status.connected && <p className="muted">Or connect a different Google Cloud account:</p>}
            <ol className="setup">
              <li>
                Open{" "}
                <a href="https://shell.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud Shell</a>, sign
                in and choose a project.
              </li>
              <li>
                Paste these two lines and press Enter:
                <code className="code-block">{COMMANDS}</code>
              </li>
              <li>Copy the two values it shows into the boxes below within 7 days. They work once.</li>
            </ol>
            <div className="field">
              <label htmlFor="googleKeyId">keyId</label>
              <input
                id="googleKeyId"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck="false"
                required
                value={keyId}
                onChange={(e) => setKeyId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="googleHmac">b64MacKey</label>
              <input
                id="googleHmac"
                type="password"
                autoComplete="new-password"
                required
                value={hmacKey}
                onChange={(e) => setHmacKey(e.target.value)}
              />
              <p className="hint">
                By connecting, you accept Google’s{" "}
                <a href="https://pki.goog/repository/" target="_blank" rel="noreferrer">Subscriber Agreement</a>.
              </p>
            </div>
            <div className="actions">
              <button className="btn primary" type="submit" disabled={busy}>Connect Google</button>
            </div>
          </form>
        )}
        {error && <p className="banner warn" role="alert">{error}</p>}
        {note && <p className="banner ok" role="status">{note}</p>}
      </div>
    </section>
  );
}
