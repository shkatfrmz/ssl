import { useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { forgotPassword } from "../api.js";
import AuthPanel from "../components/AuthPanel.jsx";

const COPY = {
  login: ["Welcome back", "Sign in to issue certificates and open your vault."],
  signup: ["Create your account", "Then request your first certificate."],
  forgot: ["Reset your password", "We’ll email a link that works once, for one hour, if this address has an account."],
};

export default function Auth({ initialMode = "login" }) {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setNote("");
    setBusy(true);
    try {
      if (mode === "signup") {
        await signup({ email, password, name });
      } else if (mode === "forgot") {
        const data = await forgotPassword(email);
        setNote(data.message || "If that email has an account, a reset link was sent.");
      } else {
        await login({ email, password });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const [title, intro] = COPY[mode];

  function switchTo(next) {
    setMode(next);
    setError("");
    setNote("");
  }

  return (
    <AuthPanel title={title} intro={intro}>
      <form onSubmit={onSubmit}>
        {mode === "signup" && (
          <div className="field">
            <label htmlFor="name">Name</label>
            <input id="name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourdomain.com"
          />
        </div>
        {mode !== "forgot" && (
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>
        )}
        {error && <p className="banner warn" role="alert">{error}</p>}
        {note && <p className="banner ok" role="status">{note}</p>}
        <button className="btn primary" type="submit" disabled={busy}>
          {mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
        </button>
      </form>
      <div className="auth-links">
        {mode === "login" && (
          <>
            <button className="text-link" type="button" onClick={() => switchTo("forgot")}>Forgot password?</button>
            <button className="text-link" type="button" onClick={() => switchTo("signup")}>Create an account</button>
          </>
        )}
        {mode !== "login" && (
          <button className="text-link" type="button" onClick={() => switchTo("login")}>Back to sign in</button>
        )}
      </div>
    </AuthPanel>
  );
}
