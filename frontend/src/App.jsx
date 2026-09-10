import { useEffect, useMemo, useState } from "react";
import { AuthProvider, useAuth } from "./AuthContext.jsx";
import Generator from "./pages/Generator.jsx";
import Guide from "./pages/Guide.jsx";
import Faq from "./pages/Faq.jsx";
import Auth from "./pages/Auth.jsx";
import Vault from "./pages/Vault.jsx";
import Settings from "./pages/Settings.jsx";
import Reset from "./pages/Reset.jsx";
import Admin from "./pages/Admin.jsx";

const PUBLIC_PAGES = {
  guide: "How it works",
  faq: "FAQ",
};

function resetTokenFromHash() {
  if (typeof window === "undefined") return "";
  const raw = window.location.hash || "";
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : "";
  return new URLSearchParams(query).get("token") || "";
}

function Shell() {
  const { user, ready, logout } = useAuth();
  const [page, setPage] = useState("generator");
  const [resetToken, setResetToken] = useState(resetTokenFromHash);
  const year = useMemo(() => new Date().getFullYear(), []);

  const gated = page === "generator" || page === "vault" || page === "settings" || page === "admin";

  useEffect(() => {
    function onHash() {
      setResetToken(resetTokenFromHash());
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function clearResetHash() {
    if (typeof window !== "undefined" && window.location.hash.startsWith("#reset")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setResetToken("");
    setPage("generator");
  }

  return (
    <div className="shell">
      <div className="bg-grid" aria-hidden="true" />
      <header className="site-header">
        <div className="container header-inner">
          <a
            className="logo"
            href="#home"
            onClick={() => setPage(user ? "generator" : "guide")}
          >
            <span className="logo-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="22" height="22">
                <path
                  d="M16 3l11 5v8.2c0 6.4-4.2 12.2-11 14.8C9.2 28.4 5 22.6 5 16.2V8l11-5z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path d="M11 16.2l3.2 3.2L21.4 12" fill="none" stroke="currentColor" strokeWidth="2.2" />
              </svg>
            </span>
            <span className="logo-text">
              SSL<span>genro</span>
            </span>
          </a>
          <nav className="nav">
            {user && (
              <>
                <button
                  className={page === "generator" ? "nav-link active" : "nav-link"}
                  onClick={() => setPage("generator")}
                  type="button"
                >
                  Issue
                </button>
                <button
                  className={page === "vault" ? "nav-link active" : "nav-link"}
                  onClick={() => setPage("vault")}
                  type="button"
                >
                  Vault
                </button>
                {user.role === "admin" && (
                  <button
                    className={page === "admin" ? "nav-link active" : "nav-link"}
                    onClick={() => setPage("admin")}
                    type="button"
                  >
                    Accounts
                  </button>
                )}
              </>
            )}
            {Object.entries(PUBLIC_PAGES).map(([key, label]) => (
              <button
                key={key}
                className={page === key ? "nav-link active" : "nav-link"}
                onClick={() => setPage(key)}
                type="button"
              >
                {label}
              </button>
            ))}
            {user ? (
              <>
                <button
                  className={page === "settings" ? "nav-link active" : "nav-link"}
                  onClick={() => setPage("settings")}
                  type="button"
                >
                  Settings
                </button>
                <span className="nav-user">{user.email}</span>
                <button className="nav-cta" type="button" onClick={() => logout()}>
                  Sign out
                </button>
              </>
            ) : (
              <button className="nav-cta" type="button" onClick={() => setPage("generator")}>
                Sign in
              </button>
            )}
          </nav>
        </div>
      </header>

      <main>
        {!ready && (
          <section className="page">
            <div className="container">
              <p className="lede">Loading session…</p>
            </div>
          </section>
        )}
        {ready && resetToken && (
          <Reset token={resetToken} onDone={clearResetHash} />
        )}
        {ready && !resetToken && gated && !user && <Auth />}
        {ready && !resetToken && page === "generator" && user && <Generator user={user} onGuide={() => setPage("guide")} />}
        {ready && !resetToken && page === "vault" && user && <Vault onIssue={() => setPage("generator")} />}
        {ready && !resetToken && page === "settings" && user && <Settings />}
        {ready && !resetToken && page === "admin" && user?.role === "admin" && <Admin />}
        {ready && page === "guide" && <Guide onStart={() => setPage("generator")} />}
        {ready && page === "faq" && <Faq onStart={() => setPage("generator")} />}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div>
            <strong className="footer-brand">SSLgenro</strong>
            <p>Public ACME issuance for operators who need a trusted certificate.</p>
          </div>
          <div className="footer-meta">
            <p>Leaf certificates are signed by Let's Encrypt and expire after 90 days.</p>
            <p className="muted">Copyright {year} SSLgenro. Not affiliated with Let's Encrypt or ISRG.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
