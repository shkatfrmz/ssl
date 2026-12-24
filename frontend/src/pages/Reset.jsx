import { useState } from "react";
import { resetPassword, setToken } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import AuthPanel from "../components/AuthPanel.jsx";

export default function Reset({ token, onDone }) {
  const { refreshUser } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const data = await resetPassword({ token, password });
      setToken(data.token || "");
      await refreshUser();
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPanel title="Choose a new password" intro="This link works once and expires after one hour.">
          <form onSubmit={onSubmit}>
            <div className="field">
<label htmlFor="newPassword">New password</label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
</div>
            <div className="field">
<label htmlFor="confirmPassword">Confirm password</label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat the new password"
            />
</div>
            {error && <p className="banner warn" role="alert">{error}</p>}
            <button className="btn primary" type="submit" disabled={busy}>
              Save password
            </button>
          </form>
    </AuthPanel>
  );
}
