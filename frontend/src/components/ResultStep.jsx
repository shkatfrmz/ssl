function download(filename, content) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function Area({ title, value, filename, hint }) {
  return (
    <div className="pem-block">
      <div className="copy-label">
        <div>
          <h3>{title}</h3>
          {hint && <p className="field-hint">{hint}</p>}
        </div>
        <button type="button" className="ghost" onClick={() => download(filename, value)}>
          Download
        </button>
      </div>
      <textarea readOnly value={value} spellCheck="false" />
    </div>
  );
}

export default function ResultStep({ order, onReset }) {
  const cert = order.certificate;
  const slug = (order.domains[0] || "certificate").replace(/^\*\./, "").replace(/[^a-z0-9.-]/gi, "-");

  return (
    <div>
      <header className="panel-head">
        <p className="eyebrow success-label">Issued</p>
        <h2>Certificate ready for {order.domains.join(", ")}</h2>
        <p>
          {cert.notAfter ? `Valid until ${cert.notAfter}. ` : ""}
          Install the leaf and private key on your edge. Keep the key secret.
        </p>
      </header>

      {order.demo && (
        <p className="banner warn">
          This is a preview bundle and will not be trusted by browsers. Repeat with a domain you control for a real
          Let's Encrypt certificate.
        </p>
      )}

      <Area title="Certificate" hint="domain.crt" value={cert.certificate} filename={`${slug}.crt`} />
      <Area
        title="CA bundle"
        hint="intermediate"
        value={cert.intermediate || cert.chain}
        filename={`${slug}.ca-bundle`}
      />
      <Area title="Private key" hint="PKCS#8" value={cert.privateKey} filename={`${slug}.key`} />
      <Area title="Full chain" hint="leaf + intermediate" value={cert.chain} filename={`${slug}-fullchain.pem`} />

      <div className="actions">
        <button className="primary-btn" type="button" onClick={onReset}>
          Issue another certificate
        </button>
      </div>
    </div>
  );
}
