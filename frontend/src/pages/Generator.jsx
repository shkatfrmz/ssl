import { useMemo, useState } from "react";
import { checkOrder, createOrder, issueOrder } from "../api.js";
import { MAX_NAMES, PROVIDER_NAMES, certificateLife } from "../util.js";
import ChallengeStep from "../components/ChallengeStep.jsx";
import ResultStep from "../components/ResultStep.jsx";

const INITIAL = {
  domains: "",
  ca: "letsencrypt",
  email: "",
  verificationType: "http",
  reminder: true,
  autoRenew: true,
  agreeTos: false,
};

const AGREEMENTS = {
  letsencrypt: "https://letsencrypt.org/documents/LE-SA-v1.3-September-21-2022.pdf",
  google: "https://pki.goog/repository/",
};

function stepIndex(order) {
  if (!order) return 1;
  if (order.certificate) return 3;
  return 2;
}

export default function Generator({ user, google }) {
  const [form, setForm] = useState({ ...INITIAL, email: user?.email || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState(null);
  const [checkNote, setCheckNote] = useState("");

  const count = form.domains.split(/[,\s]+/).filter(Boolean).length;
  const wildcard = useMemo(() => form.domains.includes("*"), [form.domains]);
  const verificationType = wildcard ? "dns" : form.verificationType;
  const ca = google ? form.ca : "letsencrypt";
  const currentStep = stepIndex(order);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function sanitizeDomains(value) {
    return value.replace(/https?:\/\//gi, "").replace(/\//g, "");
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setCheckNote("");
    setBusy("create");
    try {
      const created = await createOrder({
        domains: sanitizeDomains(form.domains),
        email: form.email,
        verificationType,
        ca,
        reminder: form.reminder,
        autoRenew: user?.role === "admin" && form.autoRenew,
        agreeTos: form.agreeTos,
      });
      setOrder(created);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onCheck() {
    if (!order) return;
    setError("");
    setBusy("check");
    try {
      const result = await checkOrder(order.id);
      setCheckNote(result.message);
      setOrder((prev) => ({ ...prev, status: "self_tested" }));
    } catch (err) {
      const failures = err.data?.failures;
      if (failures?.length) {
        const rest = failures.length > 5 ? `\n…and ${failures.length - 5} more.` : "";
        setError(
          `${err.message}\n\n${failures.slice(0, 5).map((f) => `${f.domain}: ${(f.errors || []).join(" ")}`).join("\n")}${rest}`
        );
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function onIssue() {
    if (!order) return;
    setError("");
    setBusy("issue");
    try {
      const issued = await issueOrder(order.id);
      setOrder(issued);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setOrder(null);
    setError("");
    setCheckNote("");
    setForm({ ...INITIAL, email: user?.email || "" });
  }

  const provider = PROVIDER_NAMES[order?.ca || ca];
  const life = certificateLife(ca);
  const admin = user?.role === "admin";
  const cloudflare = Boolean(user?.dns?.configured);

  return (
    <div className="container page">
      <h1>New certificate</h1>
      <ol className="stepper">
        {["Name your site", "Prove it’s yours", "Download"].map((label, i) => (
          <li
            key={label}
            className={currentStep >= i + 1 ? "on" : ""}
            aria-current={currentStep === i + 1 ? "step" : undefined}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      <div className={order ? "" : "with-aside"}>
        <div className="panel">
          {!order && (
            <form onSubmit={onSubmit}>
              <div className="field">
                <label htmlFor="domainName">Website addresses</label>
                <textarea
                  id="domainName"
                  className="names-box"
                  rows={2}
                  autoCapitalize="none"
                  spellCheck="false"
                  placeholder="yourdomain.com, www.yourdomain.com"
                  value={form.domains}
                  onChange={(e) => update("domains", e.target.value)}
                  onBlur={(e) => {
                    const cleaned = sanitizeDomains(e.target.value);
                    update("domains", cleaned);
                    if (cleaned.includes("*")) update("verificationType", "dns");
                  }}
                  required
                />
                <p className="hint">
                  Up to {MAX_NAMES}, separated by commas or new lines. Most sites need both the plain and www address.
                </p>
                {count > 1 && (
                  <p className={count > MAX_NAMES ? "hint over" : "hint"} role="status">
                    {count} of {MAX_NAMES} names
                  </p>
                )}
              </div>
              {ca !== "google" && <div className="field">
                <label htmlFor="emailAddress">Contact email</label>
                <input
                  id="emailAddress"
                  type="email"
                  placeholder="you@yourdomain.com"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  required
                />
                <p className="hint">Let’s Encrypt uses this for your account. It must be a real mailbox.</p>
              </div>}
              <fieldset>
                <legend>How will you prove it’s yours?</legend>
                <div className="choices">
                  <label className="choice">
                    <input
                      type="radio"
                      name="method"
                      checked={verificationType === "http"}
                      disabled={wildcard}
                      onChange={() => update("verificationType", "http")}
                    />
                    <span>
                      <strong>Upload a file</strong>
                      <span className="hint">Best if you can add files to your site.</span>
                    </span>
                  </label>
                  <label className="choice">
                    <input
                      type="radio"
                      name="method"
                      checked={verificationType === "dns"}
                      onChange={() => update("verificationType", "dns")}
                    />
                    <span>
                      <strong>Add a DNS record</strong>
                      <span className="hint">Best if you manage the domain. Needed for wildcards.</span>
                    </span>
                  </label>
                </div>
                {wildcard && <p className="hint">Wildcards can only be proved with a DNS record.</p>}
              </fieldset>
              {google && (
                <fieldset>
                  <legend>Who should issue it?</legend>
                  <div className="choices">
                    {Object.entries(PROVIDER_NAMES).map(([id, name]) => (
                      <label className="choice" key={id}>
                        <input
                          type="radio"
                          name="provider"
                          checked={ca === id}
                          onChange={() => setForm((prev) => ({ ...prev, ca: id, agreeTos: false }))}
                        />
                        <span>
                          <strong>{name}</strong>
                          <span className="hint">Free. Valid for {certificateLife(id).days}.</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div className="checks">
                <label className="check">
                  <input type="checkbox" checked={form.reminder} onChange={(e) => update("reminder", e.target.checked)} />
                  <span>
                    Email me about 7 days before it expires
                    {!user?.emailReady && (
                      <span className="hint">
                        {admin ? (
                          <>Needs email set up in <a href="#settings">Settings</a>.</>
                        ) : (
                          "This site isn’t sending email yet, so check your vault too."
                        )}
                      </span>
                    )}
                  </span>
                </label>
                {admin && (
                  <label className="check">
                    <input type="checkbox" checked={form.autoRenew} onChange={(e) => update("autoRenew", e.target.checked)} />
                    <span>
                      Renew it for me
                      {!cloudflare && <span className="hint">Needs Cloudflare connected in <a href="#settings">Settings</a>.</span>}
                    </span>
                  </label>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={form.agreeTos}
                    onChange={(e) => update("agreeTos", e.target.checked)}
                    required
                  />
                  <span>
                    I accept the{" "}
                    <a href={AGREEMENTS[ca]} target="_blank" rel="noreferrer">{provider} Subscriber Agreement</a>
                    {ca === "google" && " and authorize SSLgenro to request this certificate for me"}
                  </span>
                </label>
              </div>
              <p className="banner ok">
                Your certificate will be valid for {life.days} ({life.about}). {provider} sets this limit.
              </p>
              <div className="actions">
                <button className="btn primary" type="submit" disabled={Boolean(busy)}>Continue</button>
              </div>
            </form>
          )}

          {order && !order.certificate && (
            <ChallengeStep
              order={order}
              busy={busy}
              checkNote={checkNote}
              onCheck={onCheck}
              onIssue={onIssue}
              onReset={reset}
            />
          )}

          {order?.certificate && <ResultStep order={order} onReset={reset} />}

          {error && <p className="banner warn pre" role="alert">{error}</p>}
          {busy && (
            <p className="banner busy" role="status">
              {busy === "create" && `Opening your request with ${provider}…`}
              {busy === "check" && "Checking from the public internet…"}
              {busy === "issue" && `${provider} is checking and signing. This can take a minute or two…`}
            </p>
          )}
        </div>

        {!order && (
          <aside className="stack">
            <img
              className="scene"
              src="/images/browser-shield-server.webp"
              width="1024"
              height="1024"
              alt=""
            />
            <h2 className="small">Just trying it out?</h2>
            <p className="muted">
              Enter example.com to walk through every step. You’ll get a sample certificate that browsers don’t trust.
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}
