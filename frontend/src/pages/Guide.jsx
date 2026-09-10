export default function Guide({ onStart }) {
  return (
    <section className="page">
      <div className="container narrow">
        <p className="eyebrow">Operations</p>
        <h1>How issuance works</h1>
        <p className="lede">
          SSLgenro is a control plane in front of the Let's Encrypt ACME v2 API. You prove control of a domain; we
          finalize a CSR and return PEM files. Nothing is installed on your origin automatically.
        </p>
        <ol className="guide-list numbered">
          <li>
            <strong>Open an order.</strong> Hostnames plus a real contact email become a Let's Encrypt account and
            ACME order.
          </li>
          <li>
            <strong>HTTP-01.</strong> Serve a token at
            <code> http://host/.well-known/acme-challenge/&lt;token&gt;</code>.
          </li>
          <li>
            <strong>DNS-01.</strong> Publish <code>_acme-challenge.host</code> TXT. Required for wildcards.
          </li>
          <li>
            <strong>Self-test.</strong> SSLgenro fetches the file or TXT before asking Let's Encrypt, to avoid burning
            validation attempts.
          </li>
          <li>
            <strong>Issue.</strong> Let's Encrypt validates from multiple networks, then signs a 90-day certificate.
          </li>
        </ol>
        <p className="lede">
          Production rate limits apply. If Let's Encrypt reports it is busy, wait a few minutes and retry.
        </p>
        <button className="primary-btn" type="button" onClick={onStart}>
          Open the issuance desk
        </button>
      </div>
    </section>
  );
}
