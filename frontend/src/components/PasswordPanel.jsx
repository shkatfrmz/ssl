import { useState } from "react";
import { changePassword, setToken } from "../api.js";
import Shield from "./Shield.jsx";

export default function PasswordPanel() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passNote, setPassNote] = useState("");
  const [passError, setPassError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSavePassword = async (event) => {
    event.preventDefault();
    setPassError("");
    setPassNote("");
    if (nextPassword !== confirmPassword) {
      setPassError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const data = await changePassword({ currentPassword, password: nextPassword });
      if (data.token) setToken(data.token);
      setCurrentPassword("");
      setNextPassword("");
      setConfirmPassword("");
      setPassNote("Password changed. You’ve been signed out everywhere else.");
    } catch (err) {
      setPassError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel setting">
      <div className="stack tight">
        <Shield size={52} mark="lock" />
        <h2 className="small">Password</h2>
        <p className="muted">Changing it signs you out everywhere else.</p>
      </div>
      <form onSubmit={onSavePassword}>
        {[
          ["currentPassword", "Current password", currentPassword, setCurrentPassword, "current-password"],
          ["nextPassword", "New password", nextPassword, setNextPassword, "new-password"],
          ["confirmPassword", "New password again", confirmPassword, setConfirmPassword, "new-password"],
        ].map(([id, label, value, set, autoComplete]) => (
          <div className="field" key={id}>
            <label htmlFor={id}>{label}</label>
            <input
              id={id}
              type="password"
              required
              minLength={id === "currentPassword" ? undefined : 8}
              autoComplete={autoComplete}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          </div>
        ))}
        {passError && <p className="banner warn" role="alert">{passError}</p>}
        {passNote && <p className="banner ok" role="status">{passNote}</p>}
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy}>Change password</button>
        </div>
      </form>
    </section>
  );
}
