const ITEMS = [
  {
    q: "Is this a real Let's Encrypt certificate?",
    a: "Yes. SSLgenro uses the production ACME API. example.com stays in preview mode so the interface can be walked without domain control.",
  },
  {
    q: "Does Let's Encrypt connect to SSLgenro?",
    a: "No. Validation targets your domain. Publish the HTTP file or DNS TXT record on infrastructure you control.",
  },
  {
    q: "Can I issue a wildcard?",
    a: "Yes. Enter *.company.com (usually with company.com as well). HTTP is disabled; follow the DNS TXT table.",
  },
  {
    q: "Where is the private key stored?",
    a: "It is generated at finalize time and returned to the browser. Orders are retained only a few days for download retries. Treat the key as a secret.",
  },
  {
    q: "Why did HTTP validation fail?",
    a: "Typical causes: HTTPS redirects that drop the path, a CDN interstitial, apex vs www mismatch, or IPv6 pointing at a different origin.",
  },
  {
    q: "What if I forget my password?",
    a: "On Sign in, use Forgot password. A one-hour reset link is emailed if SMTP is configured. Signed-in users can change the password in Settings. Administrators can set a new password for any account from Accounts.",
  },
];

export default function Faq({ onStart }) {
  return (
    <section className="page">
      <div className="container narrow">
        <p className="eyebrow">Reference</p>
        <h1>FAQ</h1>
        {ITEMS.map((item) => (
          <article className="faq-item" key={item.q}>
            <h3>{item.q}</h3>
            <p>{item.a}</p>
          </article>
        ))}
        <button className="primary-btn" type="button" onClick={onStart}>
          Issue a certificate
        </button>
      </div>
    </section>
  );
}
