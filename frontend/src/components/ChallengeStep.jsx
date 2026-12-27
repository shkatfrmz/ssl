import { useState } from "react";
import { PROVIDER_NAMES, download, shortList } from "../util.js";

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

function Challenge({ many, name, children }) {
  if (!many) {
    return (
      <section className="challenge">
        <h3>{name}</h3>
        {children}
      </section>
    );
  }
  return (
    <details className="challenge-row">
      <summary>{name}</summary>
      <div className="challenge">{children}</div>
    </details>
  );
}

export default function ChallengeStep({ order, busy, checkNote, onCheck, onIssue, onReset }) {
  const dns = order.verificationType === "dns";
  const many = order.challenges.length > 4;

  function downloadList() {
    const rows = order.challenges.map((c) =>
      dns ? [c.recordName, "TXT", c.recordValue] : [c.domain, `/.well-known/acme-challenge/${c.token}`, c.keyAuthorization]
    );
    const head = dns ? ["Name", "Type", "Value"] : ["Website", "File", "Contents"];
    download(dns ? "dns-records.csv" : "files.csv", [head, ...rows].map((row) => row.join(",")).join("\r\n"));
  }

  return (
    <div className="stack">
      <div className="stack tight">
        <h2 className="small">Prove {shortList(order.domains)} {order.domains.length > 3 ? "are" : "is"} yours</h2>
        <p className="muted">
          {dns
            ? `Add the TXT ${order.challenges.length > 1 ? "records" : "record"} below at your domain provider, wait a few minutes, then check.`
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

      {many && (
        <div className="banner note stack tight">
          <p>
            There are <strong>{order.challenges.length} {dns ? "records" : "files"}</strong> to add, one for each name.
            Download them as a spreadsheet, or open a name below.
          </p>
          <button className="btn quiet" type="button" onClick={downloadList}>Download all</button>
        </div>
      )}

      {order.challenges.map((challenge) => (
        <Challenge many={many} name={challenge.domain} key={`${challenge.domain}-${challenge.token}`}>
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
        </Challenge>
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
