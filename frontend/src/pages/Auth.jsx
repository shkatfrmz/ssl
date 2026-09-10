import { useState } from "react";
import { useAuth } from "../AuthContext.jsx";

export default function Auth() {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "signup") {
        await signup({ email, password, name });
      } else {
        await login({ email, password });
      }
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
          <p className="eyebrow">Account required</p>
          <h1>Sign in to issue and manage certificates.</h1>
          <p className="lede">
            Each operator keeps a private vault: issued PEMs, revocation against Let's Encrypt, and deletion from
            SSLgenro.
          </p>
        </aside>
        <div className="panel auth-panel">
          <div className="segmented">
            <button type="button" className={mode === "login" ? "seg active" : "seg"} onClick={() => setMode("login")}>
              Sign in
            </button>
            <button type="button" className={mode === "signup" ? "seg active" : "seg"} onClick={() => setMode("signup")}>
              Create account
            </button>
          </div>
          <form onSubmit={onSubmit}>
            {mode === "signup" && (
              <>
                <label htmlFor="name">Name</label>
                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                />
              </>
            )}
            <label htmlFor="email">Work email</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@company.com"
            />
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
            {error && <p className="banner warn">{error}</p>}
            <button className="primary-btn" type="submit" disabled={busy}>
              {mode === "signup" ? "Create account" : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
