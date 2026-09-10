import { useState } from "react";
import { resetPassword, setToken } from "../api.js";
import { useAuth } from "../AuthContext.jsx";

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
    <section className="hero">
      <div className="container auth-layout">
        <aside className="pitch">
          <p className="eyebrow">Password reset</p>
          <h1>Choose a new password.</h1>
          <p className="lede">This link works once and expires after one hour.</p>
        </aside>
        <div className="panel auth-panel">
          <form onSubmit={onSubmit}>
            <label htmlFor="newPassword">New password</label>
            <input
              id="newPassword"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
            <label htmlFor="confirmPassword">Confirm password</label>
            <input
              id="confirmPassword"
              type="password"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat the new password"
            />
            {error && <p className="banner warn">{error}</p>}
            <button className="primary-btn" type="submit" disabled={busy}>
              Save password
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
