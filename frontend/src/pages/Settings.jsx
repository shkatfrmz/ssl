import { useState } from "react";
import Shield from "../components/Shield.jsx";
import { useAuth } from "../AuthContext.jsx";
import { changePassword, saveSettings, setToken, testDns, testMail } from "../api.js";

const SMTP_PRESETS = {
  gmail: { host: "smtp.gmail.com", port: 587, hint: "Use a Gmail app password, not your normal login." },
  o365: { host: "smtp.office365.com", port: 587, hint: "SMTP AUTH has to be turned on for the mailbox." },
  custom: { host: "", port: 587, hint: "Any mail server that accepts SMTP, such as Postfix or Mailcow." },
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
      setMailNote("Saved. Send a test to make sure it works.");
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
      setDnsNote("Saved. Certificates set to renew will now do so on their own.");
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

  const onSavePassword = async (event) => {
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
      setPassNote("Password changed. You’ve been signed out everywhere else.");
    } catch (err) {
      setPassError(err.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="container page">
      <h1>Settings</h1>

      <section className="panel setting">
        <div className="stack tight">
          <Shield size={52} mark="list" />
          <h2 className="small">Email</h2>
          <p className="muted">
            Sends your reminders and new certificates.
            {user?.role === "admin" && " As administrator, your mailbox also sends password resets for everyone."}
          </p>
          <p className="hint">{smtp.configured ? "Connected." : "Not connected, so no email is sent yet."}</p>
        </div>
        <form onSubmit={onSaveMail}>
          <div className="field">
            <label htmlFor="displayName">Your name</label>
            <input id="displayName" type="text" autoComplete="name" value={form.name} onChange={(e) => update("name", e.target.value)} />
          </div>
          <fieldset>
            <legend>Email provider</legend>
            <div className="choices">
              {Object.keys(SMTP_PRESETS).map((key) => (
                <label className="choice" key={key}>
                  <input type="radio" name="preset" checked={form.preset === key} onChange={() => applyPreset(key)} />
                  <strong>{key === "o365" ? "Office 365" : key === "gmail" ? "Gmail" : "Other"}</strong>
                </label>
              ))}
            </div>
            <p className="hint">{presetMeta.hint}</p>
          </fieldset>
          <div className="pair">
            <div className="field">
              <label htmlFor="smtpHost">Mail server</label>
              <input id="smtpHost" type="text" value={form.host} onChange={(e) => update("host", e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="smtpPort">Port</label>
              <input id="smtpPort" type="text" inputMode="numeric" value={form.port} onChange={(e) => update("port", e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="smtpUser">Username</label>
            <input
              id="smtpUser"
              type="text"
              autoComplete="off"
              placeholder="you@yourshop.com"
              value={form.username}
              onChange={(e) => update("username", e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="smtpPass">App password</label>
            <input
              id="smtpPass"
              type="password"
              autoComplete="new-password"
              placeholder={smtp.configured ? "Saved. Leave blank to keep it" : "Required for Gmail and Office 365"}
              value={form.password}
              onChange={(e) => update("password", e.target.value)}
            />
          </div>
          <div className="pair even">
            <div className="field">
              <label htmlFor="fromEmail">From address</label>
              <input
                id="fromEmail"
                type="email"
                placeholder="you@yourshop.com"
                value={form.fromEmail}
                onChange={(e) => update("fromEmail", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="fromName">From name</label>
              <input id="fromName" type="text" value={form.fromName} onChange={(e) => update("fromName", e.target.value)} />
            </div>
          </div>
          <div className="checks">
            <label className="check">
              <input type="checkbox" checked={form.onIssue} onChange={(e) => update("onIssue", e.target.checked)} />
              <span>Email me the files when a certificate is issued<span className="hint">This includes the private key.</span></span>
            </label>
            <label className="check">
              <input type="checkbox" checked={form.onExpiry} onChange={(e) => update("onExpiry", e.target.checked)} />
              <span>Email me about 7 days before one expires</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={form.onRenew} onChange={(e) => update("onRenew", e.target.checked)} />
              <span>Email me the new files after a renewal<span className="hint">This includes the private key.</span></span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="extraRecipients">Also send to</label>
            <input
              id="extraRecipients"
              type="text"
              placeholder="it@yourshop.com, owner@yourshop.com"
              value={form.extraRecipients}
              onChange={(e) => update("extraRecipients", e.target.value)}
            />
          </div>
          {mailError && <p className="banner warn" role="alert">{mailError}</p>}
          {mailNote && <p className="banner ok" role="status">{mailNote}</p>}
          <div className="actions">
            <button className="btn primary" type="submit" disabled={Boolean(busy)}>Save email</button>
            <button className="btn quiet" type="button" onClick={onTestMail} disabled={Boolean(busy)}>Send a test</button>
          </div>
        </form>
      </section>

      <section className="panel setting">
        <div className="stack tight">
          <Shield size={52} mark="star" />
          <h2 className="small">Cloudflare</h2>
          <p className="muted">Lets SSLgenro add and remove DNS records, so certificates renew without you.</p>
          <p className="hint">{dns.configured ? "Connected." : "Not connected."}</p>
        </div>
        <form onSubmit={onSaveDns}>
          <div className="field">
            <label htmlFor="cfZone">Domain (optional)</label>
            <input id="cfZone" type="text" placeholder="yourshop.com" value={form.zone} onChange={(e) => update("zone", e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="cfToken">API token</label>
            <input
              id="cfToken"
              type="password"
              autoComplete="new-password"
              placeholder={dns.configured ? "Saved. Leave blank to keep it" : "Paste your token"}
              value={form.token}
              onChange={(e) => update("token", e.target.value)}
            />
            <p className="hint">Create it in Cloudflare with the Zone, DNS, Edit permission for this domain only.</p>
          </div>
          {dnsError && <p className="banner warn" role="alert">{dnsError}</p>}
          {dnsNote && <p className="banner ok" role="status">{dnsNote}</p>}
          <div className="actions">
            <button className="btn primary" type="submit" disabled={Boolean(busy)}>
              {dns.configured ? "Save Cloudflare" : "Connect Cloudflare"}
            </button>
            {dns.configured && (
              <>
                <button className="btn quiet" type="button" onClick={onTestDns} disabled={Boolean(busy)}>Test connection</button>
                <button className="btn danger" type="button" onClick={onDisconnectDns} disabled={Boolean(busy)}>Disconnect</button>
              </>
            )}
          </div>
        </form>
      </section>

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
            <button className="btn primary" type="submit" disabled={Boolean(busy)}>Change password</button>
          </div>
        </form>
      </section>
    </div>
  );
}
