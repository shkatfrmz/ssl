import { useEffect, useRef, useState } from "react";
import { AuthProvider, useAuth } from "./AuthContext.jsx";
import Shield from "./components/Shield.jsx";
import Home from "./pages/Home.jsx";
import Generator from "./pages/Generator.jsx";
import Guide from "./pages/Guide.jsx";
import Auth from "./pages/Auth.jsx";
import PasswordPanel from "./components/PasswordPanel.jsx";
import Vault from "./pages/Vault.jsx";
import Settings from "./pages/Settings.jsx";
import Reset from "./pages/Reset.jsx";
import ConfirmBanner from "./components/ConfirmBanner.jsx";
import Confirm from "./pages/Confirm.jsx";
import Automate from "./pages/Automate.jsx";
import Admin from "./pages/Admin.jsx";
import { siteInfo } from "./api.js";
import { certificateLife } from "./util.js";
import Dashboard from "./pages/Dashboard.jsx";

const PAGES = ["home", "how", "questions", "signin", "signup", "new", "vault", "settings", "password", "accounts", "dashboard", "automate"];
const PRIVATE = ["new", "vault", "settings", "password", "accounts", "dashboard"];

function readHash() {
  const [path, query = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  if (path === "reset" || path === "confirm") return { page: path, token: new URLSearchParams(query).get("token") || "" };
  return { page: PAGES.includes(path) ? path : "", token: "" };
}

function NavLink({ to, page, children }) {
  return (
    <a className="nav-link" href={`#${to}`} aria-current={page === to ? "page" : undefined}>
      {children}
    </a>
  );
}

function Shell() {
  const { user, ready, logout } = useAuth();
  const [route, setRoute] = useState(readHash);
  const [google, setGoogle] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef(null);

  useEffect(() => {
    const onHash = () => {
      setRoute(readHash());
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    const onPress = (event) => {
      if (!event.target.closest(".site-header")) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [menuOpen]);

  useEffect(() => {
    siteInfo()
      .then((site) => setGoogle(site.google))
      .catch(() => {});
  }, [user]);

  const admin = user?.role === "admin";
  const start = admin ? "dashboard" : "new";
  let page = route.page || (user ? start : "home");
  if (user && (page === "signin" || page === "signup")) page = start;
  if (user && !admin && (page === "accounts" || page === "dashboard")) page = "new";
  if (user && !admin && page === "settings") page = "password";
  if (admin && page === "password") page = "settings";
  if ((page === "reset" || page === "confirm") && !route.token) page = "signin";

  useEffect(() => {
    if (page === "questions") document.getElementById("questions")?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [page, ready]);

  const needsAuth = !user && (PRIVATE.includes(page) || page === "signin" || page === "signup");

  return (
    <div className="shell">
      <header className="site-header">
        <div className="container header-inner">
          <a className="logo" href="#home">
            <Shield size={30} />
            SSLgenro
          </a>
          <button
            className="menu-button"
            type="button"
            ref={menuButton}
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            aria-label="Menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={menuOpen ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
          </button>
          <nav
            className={menuOpen ? "nav open" : "nav"}
            id="main-nav"
            aria-label="Main"
            onClick={(event) => event.target.closest("a") && setMenuOpen(false)}
          >
            {user ? (
              <>
                {admin && <NavLink to="dashboard" page={page}>Dashboard</NavLink>}
                <NavLink to="new" page={page}>New certificate</NavLink>
                <NavLink to="vault" page={page}>Vault</NavLink>
                {admin ? (
                  <>
                    <NavLink to="settings" page={page}>Settings</NavLink>
                    <NavLink to="accounts" page={page}>Accounts</NavLink>
                  </>
                ) : (
                  <NavLink to="password" page={page}>Password</NavLink>
                )}
                <NavLink to="automate" page={page}>Automate</NavLink>
                <NavLink to="how" page={page}>How it works</NavLink>
                <button
                  className="btn quiet"
                  type="button"
                  title={user.email}
                  onClick={async () => {
                    setMenuOpen(false);
                    window.location.hash = "home";
                    await logout();
                  }}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink to="automate" page={page}>Automate</NavLink>
                <NavLink to="how" page={page}>How it works</NavLink>
                <NavLink to="questions" page={page}>Questions</NavLink>
                <NavLink to="signin" page={page}>Sign in</NavLink>
                <a className="btn primary" href="#signup">Create account</a>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        {ready && user && !user.confirmed && page !== "confirm" && <ConfirmBanner email={user.email} />}
        {page === "home" && <Home google={google} signedIn={Boolean(user)} />}
        {(page === "how" || page === "questions") && <Guide google={google} />}
        {page === "automate" && (ready ? <Automate user={user} google={google} /> : null)}
        {page === "confirm" && <Confirm token={route.token} />}
        {page === "reset" && (
          <Reset
            token={route.token}
            onDone={() => {
              window.location.hash = "vault";
            }}
          />
        )}
        {!ready && page !== "home" && page !== "how" && page !== "questions" && page !== "reset" && page !== "confirm" && (
          <div className="container page">
            <p className="lede" role="status">Loading…</p>
          </div>
        )}
        {ready && needsAuth && <Auth key={page === "signup" ? "signup" : "signin"} initialMode={page === "signup" ? "signup" : "login"} />}
        {ready && user && page === "new" && <Generator user={user} google={google} />}
        {ready && user && page === "vault" && <Vault user={user} />}
        {ready && user && page === "settings" && <Settings />}
        {ready && user && page === "password" && (
          <div className="container page">
            <h1>Your password</h1>
            <PasswordPanel />
          </div>
        )}
        {ready && user && page === "accounts" && <Admin />}
        {ready && user && page === "dashboard" && <Dashboard />}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span className="logo">
            <Shield size={30} />
            SSLgenro
          </span>
          <p>
            {google ? (
              <>
                Certificates are signed by Let’s Encrypt or Google Trust Services. SSLgenro is not affiliated with Let’s
                Encrypt, ISRG or Google.
              </>
            ) : (
              <>
                Certificates are signed by Let’s Encrypt and last {certificateLife().days}. SSLgenro is not affiliated
                with Let’s Encrypt or ISRG.
              </>
            )}
          </p>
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
