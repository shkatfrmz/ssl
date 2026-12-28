import ScriptDemo from "../components/ScriptDemo.jsx";
import Shield from "../components/Shield.jsx";
import { certificateLife } from "../util.js";

const STEPS = [
  ["Name your site", "Enter up to 100 addresses for one certificate, such as yourdomain.com and www.yourdomain.com."],
  ["Prove it’s yours", "Upload one small file or add one DNS record. You can test it before the official check."],
  ["Download and install", "Get the certificate, full chain and private key, ready for your host."],
];

const AUDIENCES = [
  ["Business owners", "Clear the browser warning yourself, with plain instructions at each step."],
  ["Freelancers and agencies", "Keep every client’s certificates in one vault and see what expires next."],
  ["IT teams", "Let servers renew their own certificates, or request them from your tools with the API."],
];

const KINDS = [
  ["check", "Single name", "yourdomain.com", "One address, one certificate."],
  ["list", "Several names", "yourdomain.com, www, blog", "Up to 100 names on the same certificate."],
  ["star", "Wildcard", "*.yourdomain.com", "Every subdomain at that level, proved over DNS."],
];

const AUTOMATION = [
  ["Linux and Windows", "Ready-made scripts that run daily with cron or Task Scheduler."],
  ["Your key stays with you", "The scripts make the private key on your server, and it never leaves."],
  ["An API for your own tools", "Request certificates from a batch job or any program you write."],
];

export default function Home({ signedIn, google }) {
  const life = certificateLife();
  const start = signedIn ? "#new" : "#signup";
  return (
    <>
      <section className="band white">
        <div className="container split hero">
          <div className="stack">
            <h1 className="display">Secure your website with a trusted SSL certificate</h1>
            <p className="lede">
              Issued by {google ? "Let’s Encrypt or Google Trust Services" : "Let’s Encrypt"} for any domain you control. We walk you through proving it’s yours, then keep the
              certificate safe in your vault.
            </p>
            <p>
              <strong>Each certificate is valid for {life.days} ({life.about}).</strong> Request a new one here,
              or <a href="#automate">let your server renew it automatically</a>.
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
                <strong>yourdomain.com is protected</strong>
                <span>Signed by Let’s Encrypt. Valid for {life.days}.</span>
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
            alt="Side by side: yourdomain.com over HTTP is marked Not Secure with an open red padlock; over HTTPS it is marked Secure with a closed green padlock"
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

      <section className="band dark">
        <div className="container split">
          <div className="stack">
            <h2>Set it up once, and it renews itself</h2>
            <p className="lede">
              If you can run a script on your server, it can request the certificate, install it and renew it before it
              runs out.
            </p>
            <div className="ruled">
              {AUTOMATION.map(([title, text]) => (
                <div key={title}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
            <div className="actions">
              <a className="btn gold" href="#automate">Set up automatic renewal</a>
            </div>
          </div>
          <ScriptDemo />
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
              Certificates last {life.days}. Your vault shows when each one runs out and warns you two weeks ahead, so you
              have time to request a new one. Or let your server renew them by itself.
            </p>
            <div className="actions">
              <a className="btn primary" href={start}>{signedIn ? "New certificate" : "Create account"}</a>
              <a className="btn outline" href="#automate">Renew automatically</a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
