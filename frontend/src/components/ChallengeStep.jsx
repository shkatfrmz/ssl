import { useState } from "react";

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
        <button type="button" className="ghost" onClick={copy}>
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
    <div>
      <header className="panel-head">
        <p className="eyebrow">{dns ? "DNS-01" : "HTTP-01"}</p>
        <h2>Prove control of {order.domains.join(", ")}</h2>
        <p>
          {dns
            ? "Create the TXT records at your DNS provider, wait for propagation, then run the self-test."
            : "Publish the challenge files on each hostname so Let's Encrypt can fetch them over HTTP."}
        </p>
      </header>

      {order.demo && (
        <p className="banner warn">
          Preview order: example.com cannot be validated by Let's Encrypt. Continue to see a sample download screen.
        </p>
      )}

      {order.autoPublished && (
        <p className="banner ok">
          Cloudflare published the TXT records from Settings. Wait a minute, then self-test. They are removed after issue.
        </p>
      )}
      {order.autoPublishError && (
        <p className="banner warn">Automatic DNS publish failed: {order.autoPublishError}. Add the TXT records below manually.</p>
      )}

      <ol className="guide-list">
        {dns ? (
          <>
            <li>Add a TXT record for each hostname in the table.</li>
            <li>
              Name is <code>_acme-challenge</code> (some panels want the FQDN).
            </li>
            <li>Paste the value exactly. TTL can stay at the default.</li>
            <li>Wait a few minutes, then self-test and issue.</li>
          </>
        ) : (
          <>
            <li>
              Create <code>/.well-known/acme-challenge/</code> in the site root.
            </li>
            <li>Upload a file named after the token, body equal to the key authorization.</li>
            <li>Open the public URL. You should see a single line of text, not HTML.</li>
            <li>Self-test, then issue the certificate.</li>
          </>
        )}
      </ol>

      {order.challenges.map((challenge) => (
        <article className="challenge-card" key={`${challenge.domain}-${challenge.token}`}>
          <h3>{challenge.domain}</h3>
          {!dns ? (
            <>
              <CopyField label="File name" value={challenge.token} />
              <CopyField label="File contents" value={challenge.keyAuthorization} />
              <CopyField label="Must be reachable at" value={challenge.fileUrl} />
            </>
          ) : (
            <>
              <table className="dns-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Name</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>TXT</td>
                    <td>{challenge.recordName}</td>
                    <td>{challenge.recordValue}</td>
                  </tr>
                </tbody>
              </table>
              <CopyField label="Record name" value={challenge.recordName} />
              <CopyField label="TXT value" value={challenge.recordValue} />
            </>
          )}
        </article>
      ))}

      {checkNote && <p className="banner ok">{checkNote}</p>}

      <div className="actions">
        <button className="primary-btn" type="button" onClick={onCheck} disabled={Boolean(busy)}>
          {dns ? "Check DNS" : "Run self-test"}
        </button>
        <button className="secondary-btn" type="button" onClick={onIssue} disabled={Boolean(busy)}>
          Issue certificate
        </button>
        <button className="text-link" type="button" onClick={onReset}>
          Cancel order
        </button>
      </div>
    </div>
  );
}
