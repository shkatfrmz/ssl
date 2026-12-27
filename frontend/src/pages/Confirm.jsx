import { useState } from "react";
import { confirmEmail } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import AuthPanel from "../components/AuthPanel.jsx";

// Confirming takes a press, because mail scanners open links on their own.
export default function Confirm({ token }) {
  const { user, refreshUser } = useAuth();
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onConfirm() {
    setError("");
    setBusy(true);
    try {
      const { email } = await confirmEmail(token);
      if (user) await refreshUser();
      setDone(email);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthPanel title="Your email is confirmed" intro={`${done} can now request certificates.`}>
        <div className="actions">
          {user ? (
            <a className="btn primary" href="#new">Request a certificate</a>
          ) : (
            <a className="btn primary" href="#signin">Sign in</a>
          )}
        </div>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel title="Confirm your email" intro="One press and your account is ready to request certificates.">
      <div className="stack tight">
        {error && <p className="banner warn" role="alert">{error}</p>}
        <div className="actions">
          <button className="btn primary" type="button" disabled={busy} onClick={onConfirm}>Confirm email</button>
        </div>
      </div>
    </AuthPanel>
  );
}
