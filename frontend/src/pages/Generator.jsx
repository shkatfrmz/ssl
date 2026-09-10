import { useMemo, useState } from "react";
import { checkOrder, createOrder, issueOrder } from "../api.js";
import ChallengeStep from "../components/ChallengeStep.jsx";
import ResultStep from "../components/ResultStep.jsx";

const INITIAL = {
  domains: "",
  email: "",
  verificationType: "http",
  reminder: true,
  autoRenew: true,
  agreeTos: false,
};

function stepIndex(order) {
  if (!order) return 1;
  if (order.certificate) return 3;
  return 2;
}

export default function Generator({ onGuide, user }) {
  const [form, setForm] = useState({ ...INITIAL, email: user?.email || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState(null);
  const [checkNote, setCheckNote] = useState("");

  const wildcard = useMemo(() => form.domains.includes("*"), [form.domains]);
  const verificationType = wildcard ? "dns" : form.verificationType;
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
        reminder: form.reminder,
        autoRenew: form.autoRenew,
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
        setError(
          `${err.message}\n\n${failures.map((f) => `${f.domain}: ${(f.errors || []).join(" ")}`).join("\n")}`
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

  return (
    <section className="hero">
      <div className="container generator-layout">
        <aside className="pitch">
          <p className="eyebrow">TLS issuance desk</p>
          <h1>Trusted certificates, issued in minutes.</h1>
          <p className="lede">
            SSLgenro talks to the Let's Encrypt ACME API on your behalf. Prove domain control, then download a 90-day
            certificate, chain, and private key. Store SMTP and a DNS token in Settings for mail and unattended renew.
          </p>
          <ul className="pitch-list">
            <li>
              <span>01</span>
              Single-name, SAN, and wildcard coverage
            </li>
            <li>
              <span>02</span>
              HTTP-01 file or DNS-01 TXT validation
            </li>
            <li>
              <span>03</span>
              Self-test before Let's Encrypt is asked to check
            </li>
          </ul>
          <button className="text-link" type="button" onClick={onGuide}>
            Read the issuance guide
          </button>
        </aside>

        <div className="workspace">
          <ol className="stepper" aria-label="Issuance steps">
            <li className={currentStep === 1 ? "active" : currentStep > 1 ? "done" : ""}>Request</li>
            <li className={currentStep === 2 ? "active" : currentStep > 2 ? "done" : ""}>Validate</li>
            <li className={currentStep === 3 ? "active" : ""}>Download</li>
          </ol>

          <div className="panel" id="ssl-gen-wrapper">
            {!order && (
              <>
                <header className="panel-head">
                  <h2>New certificate order</h2>
                  <p>Enter public hostnames. Wildcard names such as *.company.com require DNS validation.</p>
                </header>

                <form id="sslForm" onSubmit={onSubmit}>
                  <label htmlFor="domainName">Hostnames</label>
                  <input
                    id="domainName"
                    name="domainName"
                    type="text"
                    placeholder="app.company.com, www.company.com"
                    value={form.domains}
                    onChange={(e) => update("domains", e.target.value)}
                    onBlur={(e) => {
                      const cleaned = sanitizeDomains(e.target.value);
                      update("domains", cleaned);
                      if (cleaned.includes("*")) update("verificationType", "dns");
                    }}
                    required
                  />
                  <p className="field-hint">Comma-separated. Apex and www are usually both required.</p>

                  <label htmlFor="emailAddress">Account email</label>
                  <input
                    id="emailAddress"
                    name="emailAddress"
                    type="email"
                    placeholder="ops@company.com"
                    value={form.email}
                    onChange={(e) => update("email", e.target.value)}
                    required
                  />
                  <p className="field-hint">Used as the Let's Encrypt account contact. Must be a real mailbox.</p>

                  <span className="label-like">Validation method</span>
                  <div className="segmented" role="radiogroup" aria-label="Validation method">
                    <button
                      type="button"
                      className={verificationType === "http" ? "seg active" : "seg"}
                      disabled={wildcard}
                      onClick={() => update("verificationType", "http")}
                    >
                      HTTP file
                    </button>
                    <button
                      type="button"
                      className={verificationType === "dns" ? "seg active" : "seg"}
                      onClick={() => update("verificationType", "dns")}
                    >
                      DNS TXT
                    </button>
                  </div>
                  {wildcard && <p className="field-hint">Wildcard orders are locked to DNS TXT records.</p>}

                  <label className="check-row">
                    <input
                      id="reminder"
                      type="checkbox"
                      checked={form.reminder}
                      onChange={(e) => update("reminder", e.target.checked)}
                    />
                    <span>Email a reminder 7 days before expiry (requires SMTP in Settings)</span>
                  </label>

                  <label className="check-row">
                    <input
                      id="autoRenew"
                      type="checkbox"
                      checked={form.autoRenew}
                      onChange={(e) => update("autoRenew", e.target.checked)}
                    />
                    <span>Auto-renew with stored DNS API credentials and email the new PEMs</span>
                  </label>

                  <label className="check-row">
                    <input
                      id="agreeTos"
                      type="checkbox"
                      checked={form.agreeTos}
                      onChange={(e) => update("agreeTos", e.target.checked)}
                      required
                    />
                    <span>
                      I accept the{" "}
                      <a
                        href="https://letsencrypt.org/documents/LE-SA-v1.3-September-21-2022.pdf"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Let's Encrypt Subscriber Agreement
                      </a>
                    </span>
                  </label>

                  <button className="primary-btn" type="submit" disabled={Boolean(busy)}>
                    Start validation
                  </button>
                </form>
                <p className="fine-print">
                  example.com runs in preview mode. Any other public domain is submitted to Let's Encrypt production.
                </p>
              </>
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
          </div>
        </div>
      </div>

      <div className="container trust-row">
        <article>
          <h3>HTTP-01</h3>
          <p>Serve a one-line token from /.well-known/acme-challenge on each hostname.</p>
        </article>
        <article>
          <h3>DNS-01</h3>
          <p>Publish _acme-challenge TXT records. Required for wildcard certificates.</p>
        </article>
        <article>
          <h3>90-day leaf</h3>
          <p>Download the certificate, intermediate, full chain, and PKCS#8 private key.</p>
        </article>
      </div>

      {error && (
        <div className="toast error-toast" role="alert">
          <div>
            <strong>Issuance blocked</strong>
            <pre>{error}</pre>
          </div>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            Close
          </button>
        </div>
      )}

      {busy && (
        <div className="spinner-bg">
          <div className="busy-card">
            <div className="nb-spinner" />
            <p>
              {busy === "create" && "Opening an ACME order…"}
              {busy === "check" && "Checking your challenge from the public internet…"}
              {busy === "issue" && "Asking Let's Encrypt to validate and sign…"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
