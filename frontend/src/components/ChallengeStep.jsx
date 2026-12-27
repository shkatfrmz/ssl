import { useState } from "react";
import { PROVIDER_NAMES } from "../util.js";

function CopyField({ label, value }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const node = document.createElement("textarea");
      node.value = value;
      document.body.appendChild(node);
      node.select();
      document.execCommand("copy");
      node.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div className="copy-field">
      <div className="copy-label">
        <span>{label}</span>
        <button type="button" className="btn quiet" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <code>{value}</code>
    </div>
  );
}

export default function ChallengeStep({ order, busy, checkNote, onCheck, onIssue, onReset }) {
  const dns = order.verificationType === "dns";

  return (
    <div className="stack">
      <div className="stack tight">
        <h2 className="small">Prove {order.domains.join(", ")} is yours</h2>
        <p className="muted">
          {dns
            ? "Add the TXT record below at your domain provider, wait a few minutes, then check it."
            : `Add the file below to your site so ${PROVIDER_NAMES[order.ca]} can open it over plain http.`}
        </p>
      </div>

      {order.demo && (
        <p className="banner note">
          This is a practice run for example.com, so there’s nothing to upload. Continue to see a sample certificate.
        </p>
      )}
      {order.autoPublished && (
        <p className="banner ok">
          Cloudflare has added the records for you. Wait a minute, then check. We remove them once it’s issued.
        </p>
      )}
      {order.autoPublishError && (
        <p className="banner warn">Cloudflare couldn’t add the records: {order.autoPublishError}. Add them yourself below.</p>
      )}

      {order.challenges.map((challenge) => (
        <section className="challenge" key={`${challenge.domain}-${challenge.token}`}>
          <h3>{challenge.domain}</h3>
          {dns ? (
            <>
              <CopyField label="Record type" value="TXT" />
              <CopyField label="Name" value={challenge.recordName} />
              <CopyField label="Value" value={challenge.recordValue} />
              <p className="hint">Some providers add your domain to the name for you. If so, enter only the first part.</p>
            </>
          ) : (
            <>
              <CopyField label="Folder" value="/.well-known/acme-challenge/" />
              <CopyField label="File name, with no extension" value={challenge.token} />
              <CopyField label="File contents" value={challenge.keyAuthorization} />
              <p className="hint">
                When it’s in place,{" "}
                <a href={challenge.fileUrl} target="_blank" rel="noreferrer">this address</a> should show one line of
                text.
              </p>
            </>
          )}
        </section>
      ))}

      {checkNote && <p className="banner ok" role="status">{checkNote}</p>}

      <div className="actions">
        <button className={checkNote ? "btn quiet" : "btn primary"} type="button" onClick={onCheck} disabled={Boolean(busy)}>
          {dns ? "Check the record" : "Check the file"}
        </button>
        <button className={checkNote ? "btn primary" : "btn quiet"} type="button" onClick={onIssue} disabled={Boolean(busy)}>
          Issue certificate
        </button>
        <button className="text-link" type="button" onClick={onReset} disabled={Boolean(busy)}>Cancel</button>
      </div>
    </div>
  );
}
