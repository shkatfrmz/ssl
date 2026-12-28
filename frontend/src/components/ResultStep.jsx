import Shield from "./Shield.jsx";
import { download, formatDate, shortList } from "../util.js";

function File({ title, hint, value, filename, primary }) {
  return (
    <div className="file">
      <div>
        <h3>{title}</h3>
        <p className="hint">{hint}</p>
      </div>
      <button type="button" className={primary ? "btn primary" : "btn quiet"} onClick={() => download(filename, value)}>
        Download
      </button>
      <details>
        <summary>Show text</summary>
        <textarea readOnly value={value} spellCheck="false" aria-label={title} />
      </details>
    </div>
  );
}

export default function ResultStep({ order, onReset }) {
  const cert = order.certificate;
  const slug = (order.domains[0] || "certificate").replace(/^\*\./, "").replace(/[^a-z0-9.-]/gi, "-");

  // The scripts can't do wildcards, so they aren't offered for one.
  const canAutomate = !order.demo && !order.domains.some((domain) => domain.startsWith("*."));

  return (
    <div className="stack">
      <div className="result-head">
        <Shield size={72} />
        <div className="stack tight">
          <h2 className="small">{shortList(order.domains)} {order.domains.length > 3 ? "are" : "is"} ready</h2>
          <p className="muted">
            {cert.notAfter ? `Valid until ${formatDate(cert.notAfter)}. ` : ""}A copy is in <a href="#vault">your vault</a>.
          </p>
        </div>
      </div>

      {order.demo && (
        <p className="banner note">
          This is a sample, so browsers won’t trust it. Repeat with a domain you control for a real certificate.
        </p>
      )}

      <div className="files">
        <File title="Full chain" hint="What most web servers ask for" value={cert.chain} filename={`${slug}-fullchain.pem`} primary />
        <File title="Private key" hint="Keep this secret" value={cert.privateKey} filename={`${slug}.key`} primary />
        <File title="Certificate only" hint="For hosting panels with separate boxes" value={cert.certificate} filename={`${slug}.crt`} />
        <File title="CA bundle" hint="The other half, for the same panels" value={cert.intermediate || cert.chain} filename={`${slug}.ca-bundle`} />
      </div>

      {canAutomate && (
        <p className="banner ok">
          Next time, your server can do this for you. <a href="#automate">Set up automatic renewal</a>
        </p>
      )}

      <div className="actions">
        <button className="btn outline" type="button" onClick={onReset}>New certificate</button>
      </div>
    </div>
  );
}
