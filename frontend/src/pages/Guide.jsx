import Shield from "../components/Shield.jsx";
import { certificateLife } from "../util.js";

const life = certificateLife();

const GOOGLE_QUESTION = [
  "Let’s Encrypt or Google: which should I choose?",
  "Both are free and trusted by browsers. If you’re not sure, keep Let’s Encrypt. Choose Google Trust Services if Let’s Encrypt is having trouble or its certificates last a shorter time. If your domain has a CAA record, it must allow the one you choose: letsencrypt.org or pki.goog.",
];

const QUESTIONS = [
  ["Is it a real Let’s Encrypt certificate?", "Yes. SSLgenro uses their live service. Only example.com gives a sample, so you can try every step without a domain."],
  ["How long does a certificate last?", `${life.days} (${life.about}). Let’s Encrypt sets this for every certificate it signs, so it can’t be made longer. Request a new one here before it runs out and install it the same way.`],
  ["Does Let’s Encrypt connect to SSLgenro?", "No. They check your domain directly, so the file or DNS record has to be on hosting you control."],
  ["Can I get a wildcard?", "Yes. Enter *.yourdomain.com, usually with yourdomain.com as well. Wildcards always need a DNS record."],
  ["Where is my private key kept?", "In your vault, so you can download it again. Treat it as a secret, and delete the certificate if you no longer need it."],
  ["Can it renew by itself?", "Not for most accounts. Your vault warns you two weeks ahead, so you can request a new one. The site’s administrator can connect Cloudflare to renew their own certificates."],
  ["Why did my file check fail?", "Often a redirect that drops the path, a CDN page in the way, or the plain and www addresses pointing to different servers."],
  ["What if I forget my password?", "Choose Forgot password when you sign in. If email isn’t set up on this site, ask the administrator to set a new one."],
];

export default function Guide({ google }) {
  const questions = google ? [QUESTIONS[0], GOOGLE_QUESTION, ...QUESTIONS.slice(1)] : QUESTIONS;
  return (
    <>
      <section className="band white">
        <div className="container">
          <div className="stack page-intro">
            <h1>How it works</h1>
            <p className="lede">
              Let’s Encrypt only signs a certificate once you’ve shown that you control the domain. Here’s what you’ll
              do.
            </p>
          </div>
          <ol className="walkthrough">
            <li className="split">
              <div className="stack tight">
                <h2>1. Name your site</h2>
                <p>
                  Type the addresses you want to protect and a contact email. A wildcard such as *.yourdomain.com covers
                  its subdomains.
                </p>
              </div>
              <img className="rounded" src="/images/laptop-tunnel-server.webp" width="1152" height="864" alt="" />
            </li>
            <li className="split flip">
              <div className="stack tight">
                <h2>2. Prove it’s yours</h2>
                <p>
                  Add a file to your site, or a DNS record at your domain provider. Check it here first, so you don’t
                  use up Let’s Encrypt attempts.
                </p>
                <code className="code-block">http://yourdomain.com/.well-known/acme-challenge/token</code>
              </div>
              <img className="rounded key" src="/images/lock-and-key.webp" width="864" height="1152" loading="lazy" alt="" />
            </li>
            <li className="split">
              <div className="stack tight">
                <h2>3. Download and install</h2>
                <p>
                  You get the certificate, full chain and private key. Add them in your hosting panel or web server.
                  Keep the key secret.
                </p>
                <p>It’s valid for {life.days} ({life.about}). Before then, request a new one and install it the same way.</p>
              </div>
              <img className="rounded" src="/images/glass-shield.webp" width="1024" height="1024" loading="lazy" alt="" />
            </li>
          </ol>
        </div>
      </section>
      <section className="band" id="questions">
        <div className="container questions">
          <div className="stack">
            <h2>Questions people ask</h2>
            <Shield size={110} />
          </div>
          <div>
            {questions.map(([q, a], i) => (
              <details key={q} open={i === 0}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
