import Shield from "../components/Shield.jsx";

const STEPS = [
  ["Name your site", "Enter up to ten addresses for one certificate, such as yourshop.com and www.yourshop.com."],
  ["Prove it’s yours", "Upload one small file or add one DNS record. You can test it before Let’s Encrypt checks."],
  ["Download and install", "Get the certificate, full chain and private key, ready for your host."],
];

const AUDIENCES = [
  ["Shop owners", "Clear the browser warning yourself, with plain instructions at each step."],
  ["Freelancers and agencies", "Keep every client’s certificates in one vault and see what expires next."],
  ["IT teams", "Issue wildcards over DNS, and let Cloudflare domains renew on their own."],
];

const KINDS = [
  ["check", "Single name", "yourshop.com", "One address, one certificate."],
  ["list", "Several names", "yourshop.com, www, blog", "Up to ten names on the same certificate."],
  ["star", "Wildcard", "*.yourshop.com", "Every subdomain at that level, proved over DNS."],
];

export default function Home({ signedIn }) {
  const start = signedIn ? "#new" : "#signup";
  return (
    <>
      <section className="band white">
        <div className="container split hero">
          <div className="stack">
            <h1 className="display">Put the S in your https.</h1>
            <p className="lede">
              Get a trusted Let’s Encrypt certificate for any domain you control. We walk you through proving it’s
              yours, then keep the certificate safe in your vault.
            </p>
            <div className="actions">
              <a className="btn primary" href={start}>Get a certificate</a>
              <a className="btn outline" href="#how">See how it works</a>
            </div>
          </div>
          <div className="hero-photo">
            <img
              src="/images/engineer.webp"
              width="1024"
              height="1024"
              alt="An engineer holding an open laptop between rows of server racks"
            />
            <div className="hero-badge">
              <Shield size={74} />
              <div>
                <strong>yourshop.com is protected</strong>
                <span>Signed by Let’s Encrypt. Valid for 90 days.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container stack">
          <h2>Visitors see the difference before they see your site</h2>
          <img
            className="rounded"
            src="/images/http-vs-https.webp"
            width="1344"
            height="756"
            loading="lazy"
            alt="Side by side: yourshop.com over HTTP is marked Not Secure with an open red padlock; over HTTPS it is marked Secure with a closed green padlock"
          />
          <div className="captions">
            <p><strong>Without a certificate.</strong> Browsers warn people before they type anything.</p>
            <p><strong>With one.</strong> Everything between the visitor and your site is encrypted.</p>
          </div>
        </div>
      </section>

      <section className="band white">
        <div className="container stack">
          <h2>Three steps, no command line</h2>
          <ol className="steps">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <h3>{i + 1}. {title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="band">
        <div className="container split">
          <img
            className="scene"
            src="/images/browser-shield-server.webp"
            width="1024"
            height="1024"
            loading="lazy"
            alt="A web browser linked to a server through a gold padlock and shield"
          />
          <div className="stack">
            <h2>For whoever ends up looking after the website</h2>
            <div className="ruled">
              {AUDIENCES.map(([title, text]) => (
                <div key={title}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="band dark">
        <div className="container split">
          <div className="stack">
            <h2>One shield for every kind of site</h2>
            {KINDS.map(([mark, title, example, text]) => (
              <div className="kind" key={title}>
                <Shield size={68} mark={mark} />
                <div>
                  <h3>{title}</h3>
                  <code>{example}</code>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
          <img
            className="rounded"
            src="/images/glass-shield.webp"
            width="1024"
            height="1024"
            loading="lazy"
            alt="A green glass shield with a gold tick"
          />
        </div>
      </section>

      <section className="band white">
        <div className="container split">
          <img
            className="rounded wide"
            src="/images/laptop-tunnel-server.webp"
            width="1152"
            height="864"
            loading="lazy"
            alt="A laptop connected to a server through a locked green tunnel"
          />
          <div className="stack">
            <h2>Never caught out by an expiry date</h2>
            <p className="lede">
              Certificates last 90 days. Connect your mailbox and we’ll email you about a week before one runs out.
              Connect Cloudflare and we’ll renew it for you.
            </p>
            <div className="actions">
              <a className="btn primary" href={start}>{signedIn ? "New certificate" : "Create account"}</a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
