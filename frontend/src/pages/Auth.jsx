import { useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { forgotPassword } from "../api.js";

export default function Auth() {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState("login");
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

  return (
    <section className="hero auth-hero">
      <div className="container auth-layout">
        <aside className="pitch">
          <p className="eyebrow">Let's Encrypt desk</p>
          <h1>Issue trusted TLS certificates in minutes.</h1>
          <p className="lede">
            Sign in to prove domain control, download PEMs, and keep a private vault with revoke, renew, and expiry
            mail.
          </p>
          <div className="tls-visual" aria-hidden="true">
            <svg viewBox="0 0 420 220" width="100%" height="220">
              <defs>
                <linearGradient id="tlsGlow" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#3ee0c5" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#6aa8ff" stopOpacity="0.7" />
                </linearGradient>
              </defs>
              <rect x="18" y="28" width="180" height="164" rx="18" fill="rgba(16,35,59,0.85)" stroke="rgba(148,197,255,0.22)" />
              <path d="M108 52l62 24v42c0 32-22 60-62 74-40-14-62-42-62-74V76l62-24z" fill="none" stroke="url(#tlsGlow)" strokeWidth="4" />
              <path d="M82 118l18 18 38-42" fill="none" stroke="#3ee0c5" strokeWidth="5" strokeLinecap="round" />
              <rect x="222" y="44" width="180" height="132" rx="16" fill="rgba(12,26,46,0.92)" stroke="rgba(62,224,197,0.28)" />
              <text x="246" y="78" fill="#93a4bb" fontSize="11" fontFamily="IBM Plex Mono, monospace">CERTIFICATE</text>
              <text x="246" y="104" fill="#e8eef7" fontSize="16" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700">app.company.com</text>
              <text x="246" y="128" fill="#3ee0c5" fontSize="12" fontFamily="IBM Plex Mono, monospace">CN=Let's Encrypt</text>
              <text x="246" y="150" fill="#93a4bb" fontSize="11" fontFamily="IBM Plex Mono, monospace">90-day leaf · SAN/wildcard</text>
              <circle cx="204" cy="110" r="18" fill="#10233b" stroke="#3ee0c5" />
              <path d="M196 110h16M204 102v16" stroke="#3ee0c5" strokeWidth="2" />
            </svg>
          </div>
          <ul className="pitch-list compact">
            <li>
              <span>01</span>
              HTTP file or DNS TXT validation
            </li>
            <li>
              <span>02</span>
              Wildcard, SAN, and auto-renew
            </li>
            <li>
              <span>03</span>
              Vault, revoke, and expiry mail
            </li>
          </ul>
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
            {mode !== "forgot" && (
              <>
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
              </>
            )}
            {mode === "forgot" && (
              <p className="field-hint">We email a one-hour reset link if this address has an account.</p>
            )}
            {error && <p className="banner warn">{error}</p>}
            {note && <p className="banner ok">{note}</p>}
            <button className="primary-btn" type="submit" disabled={busy}>
              {mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
            </button>
          </form>
          {mode === "login" && (
            <button className="text-link" type="button" onClick={() => setMode("forgot")}>
              Forgot password
            </button>
          )}
          {mode === "forgot" && (
            <button className="text-link" type="button" onClick={() => setMode("login")}>
              Back to sign in
            </button>
          )}
        </div>
      </div>
      <div className="container landing-strip">
        <article>
          <h3>HTTP-01</h3>
          <p>Serve a one-line token from /.well-known/acme-challenge on each hostname.</p>
        </article>
        <article>
          <h3>DNS-01</h3>
          <p>Publish TXT records, or let Cloudflare do it for unattended renewals.</p>
        </article>
        <article>
          <h3>Private vault</h3>
          <p>Download the leaf, chain, and key. Revoke with Let's Encrypt when needed.</p>
        </article>
      </div>
    </section>
  );
}
