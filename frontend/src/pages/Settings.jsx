import { useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { changePassword, saveSettings, setToken, testDns, testMail } from "../api.js";

const SMTP_PRESETS = {
  gmail: { host: "smtp.gmail.com", port: 587, hint: "Use a Gmail app password, not your normal login." },
  o365: { host: "smtp.office365.com", port: 587, hint: "Office 365 / Exchange Online SMTP AUTH must be enabled." },
  custom: { host: "", port: 587, hint: "Private Postfix, Mailcow, or any submission host." },
};

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const smtp = user?.smtp || {};
  const dns = user?.dns || {};
  const notify = user?.notify || {};
  const [form, setForm] = useState({
    name: user?.name || "",
    onIssue: notify.onIssue !== false,
    onExpiry: notify.onExpiry !== false,
    onRenew: notify.onRenew !== false,
    extraRecipients: (notify.extraRecipients || []).join(", "),
    preset: smtp.preset || "gmail",
    host: smtp.host || SMTP_PRESETS[smtp.preset || "gmail"].host,
    port: smtp.port || 587,
    username: smtp.username || "",
    fromEmail: smtp.fromEmail || "",
    fromName: smtp.fromName || "SSLgenro",
    password: "",
    dnsProvider: dns.provider && dns.provider !== "none" ? dns.provider : "cloudflare",
    zone: dns.zone || "",
    token: "",
  });
  const [busy, setBusy] = useState("");
  const [mailNote, setMailNote] = useState("");
  const [mailError, setMailError] = useState("");
  const [dnsNote, setDnsNote] = useState("");
  const [dnsError, setDnsError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passNote, setPassNote] = useState("");
  const [passError, setPassError] = useState("");

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function applyPreset(preset) {
    const meta = SMTP_PRESETS[preset] || SMTP_PRESETS.custom;
    setForm((prev) => ({
      ...prev,
      preset,
      host: meta.host || prev.host,
      port: meta.port || prev.port,
    }));
  }

  async function persist(extra = {}) {
    const payload = {
      name: form.name,
      notify: {
        onIssue: form.onIssue,
        onExpiry: form.onExpiry,
        onRenew: form.onRenew,
        extraRecipients: form.extraRecipients,
      },
      smtp: {
        preset: form.preset,
        host: form.host,
        port: Number(form.port) || 587,
        username: form.username,
        fromEmail: form.fromEmail,
        fromName: form.fromName,
        password: form.password || undefined,
      },
      dns: {
        provider: extra.dnsProvider ?? form.dnsProvider,
        zone: form.zone,
        token: form.token || undefined,
      },
    };
    await saveSettings(payload);
    setForm((prev) => ({ ...prev, password: "", token: "" }));
    await refreshUser();
  }

  async function onSaveMail(event) {
    event.preventDefault();
    setMailError("");
    setMailNote("");
    setBusy("mail");
    try {
      await persist();
      setMailNote("Email settings saved. Passwords are stored on the server and not shown again.");
    } catch (err) {
      setMailError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function onSaveDns(event) {
    event.preventDefault();
    setDnsError("");
    setDnsNote("");
    setBusy("dns");
    try {
      await persist({ dnsProvider: "cloudflare" });
      setDnsNote("Cloudflare token saved. Auto-renew can publish TXT records without a second manual step.");
    } catch (err) {
      setDnsError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function onDisconnectDns() {
    setDnsError("");
    setDnsNote("");
    setBusy("dns");
    try {
      await saveSettings({ dns: { provider: "none", zone: "", token: "" } });
      setForm((prev) => ({ ...prev, dnsProvider: "cloudflare", zone: "", token: "" }));
      await refreshUser();
      setDnsNote("Cloudflare disconnected.");
    } catch (err) {
      setDnsError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function onTestMail() {
    setMailError("");
    setMailNote("");
    setBusy("test-mail");
    try {
      const result = await testMail();
      setMailNote(`Test message sent to ${result.to}.`);
    } catch (err) {
      setMailError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function onTestDns() {
    setDnsError("");
    setDnsNote("");
    setBusy("test-dns");
    try {
      const result = await testDns();
      const names = (result.zones || []).slice(0, 8).join(", ");
      setDnsNote(names ? `Cloudflare connected. Zones: ${names}` : "Cloudflare token accepted.");
    } catch (err) {
      setDnsError(err.message);
    } finally {
      setBusy("");
    }
  }

  const presetMeta = SMTP_PRESETS[form.preset] || SMTP_PRESETS.custom;

  return (
    <section className="page">
      <div className="container settings-layout">
        <header className="page-head">
          <div>
            <p className="eyebrow">Settings</p>
            <h1>Email and Cloudflare</h1>
            <p className="lede">
              Connect a mailbox to send issued PEMs and expiry notices. Connect Cloudflare so SSLgenro can publish DNS
              TXT records on renew without asking you to paste them again.
            </p>
          </div>
        </header>

        <form
          className="panel settings-panel"
          onSubmit={async (event) => {
            event.preventDefault();
            setPassError("");
            setPassNote("");
            if (nextPassword !== confirmPassword) {
              setPassError("Passwords do not match.");
              return;
            }
            setBusy("password");
            try {
              const data = await changePassword({ currentPassword, password: nextPassword });
              if (data.token) setToken(data.token);
              setCurrentPassword("");
              setNextPassword("");
              setConfirmPassword("");
              setPassNote("Password updated. Other sessions were signed out.");
            } catch (err) {
              setPassError(err.message);
            } finally {
              setBusy("");
            }
          }}
        >
          <header className="panel-head">
            <p className="eyebrow">Account</p>
            <h2>Change password</h2>
            <p>Use this when you still know the current password. Forgot it? Use Sign in, then Forgot password.</p>
          </header>
          <label htmlFor="currentPassword">Current password</label>
          <input
            id="currentPassword"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
          />
          <label htmlFor="nextPassword">New password</label>
          <input
            id="nextPassword"
            type="password"
            required
            minLength={8}
            value={nextPassword}
            onChange={(e) => setNextPassword(e.target.value)}
            autoComplete="new-password"
            placeholder="At least 8 characters"
          />
          <label htmlFor="confirmPassword">Confirm new password</label>
          <input
            id="confirmPassword"
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
          />
          {passError && <p className="banner warn">{passError}</p>}
          {passNote && <p className="banner ok">{passNote}</p>}
          <div className="actions">
            <button className="primary-btn" type="submit" disabled={Boolean(busy)}>
              Update password
            </button>
          </div>
        </form>

        <form className="panel settings-panel" onSubmit={onSaveMail}>
          <header className="panel-head">
            <p className="eyebrow">Email</p>
            <h2>SMTP mailbox</h2>
            <p>Gmail, Office 365, or a private Postfix host. Used only for this account.</p>
          </header>

          <label htmlFor="displayName">Display name</label>
          <input id="displayName" type="text" value={form.name} onChange={(e) => update("name", e.target.value)} />

          <label className="check-row">
            <input type="checkbox" checked={form.onIssue} onChange={(e) => update("onIssue", e.target.checked)} />
            <span>Email certificate files when a cert is issued</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={form.onExpiry} onChange={(e) => update("onExpiry", e.target.checked)} />
            <span>Email about 7 days before expiry</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={form.onRenew} onChange={(e) => update("onRenew", e.target.checked)} />
            <span>Email new PEMs after auto-renew</span>
          </label>
          <label htmlFor="extraRecipients">Extra recipients</label>
          <input
            id="extraRecipients"
            type="text"
            placeholder="security@company.com, noc@company.com"
            value={form.extraRecipients}
            onChange={(e) => update("extraRecipients", e.target.value)}
          />

          <span className="label-like">Provider</span>
          <div className="segmented" role="radiogroup" aria-label="SMTP provider">
            {Object.keys(SMTP_PRESETS).map((key) => (
              <button
                key={key}
                type="button"
                className={form.preset === key ? "seg active" : "seg"}
                onClick={() => applyPreset(key)}
              >
                {key === "o365" ? "Office 365" : key === "gmail" ? "Gmail" : "Postfix / custom"}
              </button>
            ))}
          </div>
          <p className="field-hint">{presetMeta.hint}</p>
          <label htmlFor="smtpHost">Host</label>
          <input id="smtpHost" type="text" value={form.host} onChange={(e) => update("host", e.target.value)} />
          <label htmlFor="smtpPort">Port</label>
          <input id="smtpPort" type="text" value={form.port} onChange={(e) => update("port", e.target.value)} />
          <label htmlFor="smtpUser">Username</label>
          <input
            id="smtpUser"
            type="text"
            autoComplete="off"
            placeholder="ops@company.com"
            value={form.username}
            onChange={(e) => update("username", e.target.value)}
          />
          <label htmlFor="fromEmail">From address</label>
          <input
            id="fromEmail"
            type="email"
            placeholder="sslgenro@company.com"
            value={form.fromEmail}
            onChange={(e) => update("fromEmail", e.target.value)}
          />
          <label htmlFor="fromName">From name</label>
          <input id="fromName" type="text" value={form.fromName} onChange={(e) => update("fromName", e.target.value)} />
          <label htmlFor="smtpPass">Password / app password</label>
          <input
            id="smtpPass"
            type="password"
            autoComplete="new-password"
            placeholder={smtp.configured ? "Saved — leave blank to keep" : "Required for Gmail and Office 365"}
            value={form.password}
            onChange={(e) => update("password", e.target.value)}
          />
          <p className="field-hint">
            {smtp.configured
              ? "Email is connected on this account."
              : "Not connected. Mail is skipped until you save a host and from-address."}
          </p>
          {mailError && <p className="banner warn">{mailError}</p>}
          {mailNote && <p className="banner ok">{mailNote}</p>}
          <div className="actions">
            <button className="primary-btn" type="submit" disabled={Boolean(busy)}>
              Save email
            </button>
            <button className="secondary-btn" type="button" onClick={onTestMail} disabled={Boolean(busy)}>
              Send test email
            </button>
          </div>
        </form>

        <form className="panel settings-panel" onSubmit={onSaveDns}>
          <header className="panel-head">
            <p className="eyebrow">Cloudflare</p>
            <h2>DNS API connection</h2>
            <p>
              Create a token with Zone:DNS:Edit. SSLgenro uses it to publish and remove <code>_acme-challenge</code> TXT
              records so auto-renew does not need a second manual step.
            </p>
          </header>
          <label htmlFor="cfZone">Zone (optional)</label>
          <input
            id="cfZone"
            type="text"
            placeholder="company.com"
            value={form.zone}
            onChange={(e) => update("zone", e.target.value)}
          />
          <label htmlFor="cfToken">API token</label>
          <input
            id="cfToken"
            type="password"
            autoComplete="new-password"
            placeholder={dns.configured ? "Saved — leave blank to keep" : "Paste Cloudflare API token"}
            value={form.token}
            onChange={(e) => update("token", e.target.value)}
          />
          <p className="field-hint">
            {dns.configured
              ? "Cloudflare is connected on this account."
              : "Not connected. DNS-01 renew will still require a manual TXT record."}
          </p>
          {dnsError && <p className="banner warn">{dnsError}</p>}
          {dnsNote && <p className="banner ok">{dnsNote}</p>}
          <div className="actions">
            <button className="primary-btn" type="submit" disabled={Boolean(busy)}>
              Save Cloudflare
            </button>
            <button className="secondary-btn" type="button" onClick={onTestDns} disabled={Boolean(busy)}>
              Test connection
            </button>
            {dns.configured && (
              <button className="ghost danger" type="button" onClick={onDisconnectDns} disabled={Boolean(busy)}>
                Disconnect
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
