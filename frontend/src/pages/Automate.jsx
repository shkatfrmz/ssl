import { useState } from "react";
import ApiKeys from "../components/ApiKeys.jsx";
import CopyField from "../components/CopyField.jsx";
import Shield from "../components/Shield.jsx";

const SITE = window.location.origin;

const LINUX_INSTALL = `sudo curl -fsSL ${SITE}/sslgenro.sh -o /usr/local/bin/sslgenro
sudo chmod 755 /usr/local/bin/sslgenro
sudo install -m 600 /dev/null /etc/sslgenro.conf
sudo nano /etc/sslgenro.conf`;

const LINUX_CONF = `SITE=${SITE}
API_KEY=paste-your-key-here
DOMAINS="yourdomain.com, www.yourdomain.com"
WEBROOT=/var/www/html
CERT_DIR=/etc/ssl/sslgenro
RELOAD="systemctl reload nginx"
AGREE_TOS=no`;

const LINUX_NGINX = `ssl_certificate     /etc/ssl/sslgenro/fullchain.pem;
ssl_certificate_key /etc/ssl/sslgenro/privkey.pem;`;

const LINUX_CRON = `echo "17 3 * * * root /usr/local/bin/sslgenro" | sudo tee /etc/cron.d/sslgenro`;

const WINDOWS_INSTALL = `$dir = "C:\\Program Files\\SSLgenro"
New-Item -ItemType Directory -Force $dir
icacls $dir /inheritance:r /grant "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
Invoke-WebRequest ${SITE}/sslgenro.ps1 -OutFile "$dir\\sslgenro.ps1" -UseBasicParsing
notepad "$dir\\sslgenro.json"`;

const WINDOWS_CONF = `{
  "Site": "${SITE}",
  "ApiKey": "paste-your-key-here",
  "Domains": ["yourdomain.com", "www.yourdomain.com"],
  "WebRoot": "C:\\\\inetpub\\\\wwwroot",
  "IisSite": "Default Web Site",
  "AgreeTos": false
}`;

const WINDOWS_RUN = `powershell -NoProfile -ExecutionPolicy Bypass -File "C:\\Program Files\\SSLgenro\\sslgenro.ps1"`;

const WINDOWS_TASK = `$run = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -ExecutionPolicy Bypass -File "C:\\Program Files\\SSLgenro\\sslgenro.ps1"'
$when = New-ScheduledTaskTrigger -Daily -At 3:17am
Register-ScheduledTask -TaskName "SSLgenro" -Action $run -Trigger $when -User "SYSTEM" -RunLevel Highest`;

const API_REQUEST = `curl ${SITE}/api/v1/orders \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"domains": ["yourdomain.com"], "verification": "http", "agreeTos": true}'`;

const ENDPOINTS = [
  ["POST /api/v1/orders", "Start a request. Returns its id and the file or DNS record to add for each name."],
  ["POST /api/v1/orders/{id}/check", "Test that the files or records can be seen. Optional, but it avoids failed attempts."],
  ["POST /api/v1/orders/{id}/issue", "Get the certificate. This can take a few minutes."],
  ["GET /api/v1/orders/{id}", "See a request again."],
  ["GET /api/v1/certificates", "List your certificates and when they expire."],
  ["GET /api/v1/certificates/{id}", "Download one certificate."],
];

const FIELDS = [
  ["domains", "Up to 100 names."],
  ["verification", "http (the default) or dns. Wildcards need dns."],
  ["provider", "letsencrypt (the default) or google, when this site offers it."],
  ["agreeTos", "true, to accept the provider’s subscriber agreement."],
  ["csr", "Optional. Your own certificate request in PEM format, so the private key never leaves your server."],
];

function Step({ title, children }) {
  return (
    <li>
      <h3>{title}</h3>
      {children}
    </li>
  );
}

function Agreement({ google }) {
  return (
    <>
      the{" "}
      <a href="https://letsencrypt.org/documents/LE-SA-v1.3-September-21-2022.pdf" target="_blank" rel="noreferrer">
        Let’s Encrypt agreement
      </a>
      {google && (
        <>
          , or{" "}
          <a href="https://pki.goog/repository/" target="_blank" rel="noreferrer">Google’s</a> if you choose Google
        </>
      )}
    </>
  );
}

function Linux({ google }) {
  return (
    <ol className="setup-steps">
      <Step title="Install the script">
        <CopyField label="Run in a terminal" value={LINUX_INSTALL} />
      </Step>
      <Step title="Fill in the settings">
        <CopyField label="/etc/sslgenro.conf" value={LINUX_CONF} />
        <p className="muted">
          WEBROOT is the folder your website is served from. RELOAD is the command that makes your web server pick up
          new files. Change AGREE_TOS to yes once you accept <Agreement google={google} />.
          {google && <> To use Google, add a line with PROVIDER=google.</>}
        </p>
      </Step>
      <Step title="Get the first certificate">
        <CopyField label="Run in a terminal" value="sudo sslgenro" />
        <p className="muted">Then point your web server at the files. For nginx:</p>
        <CopyField label="nginx" value={LINUX_NGINX} />
      </Step>
      <Step title="Run it every day">
        <CopyField label="Run in a terminal" value={LINUX_CRON} />
      </Step>
    </ol>
  );
}

function Windows({ google }) {
  return (
    <ol className="setup-steps">
      <Step title="Install the script">
        <p className="muted">Open PowerShell with Run as administrator.</p>
        <CopyField label="Run in PowerShell" value={WINDOWS_INSTALL} />
      </Step>
      <Step title="Fill in the settings">
        <CopyField label="sslgenro.json" value={WINDOWS_CONF} />
        <p className="muted">
          WebRoot is the folder your website is served from, and IisSite is its name in IIS. Change AgreeTos to true
          once you accept <Agreement google={google} />.
          {google && <> To use Google, add "Provider": "google".</>} Not using IIS? Replace IisSite with PfxFile and
          PfxPassword to save a .pfx file instead.
        </p>
      </Step>
      <Step title="Get the first certificate">
        <CopyField label="Run in PowerShell" value={WINDOWS_RUN} />
        <p className="muted">The script adds the certificate to Windows and turns on HTTPS for the site in IIS.</p>
      </Step>
      <Step title="Run it every day">
        <CopyField label="Run in PowerShell" value={WINDOWS_TASK} />
      </Step>
    </ol>
  );
}

function Api() {
  return (
    <div className="stack">
      <p>
        Send your key with every request. Answers are JSON, and errors come with a message in “error”. You can make 20
        certificate requests and 300 calls an hour.
      </p>
      <CopyField label="Start a request" value={API_REQUEST} />
      <dl className="reference">
        {ENDPOINTS.map(([call, what]) => (
          <div key={call}>
            <dt>{call}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <h3>What to send when starting a request</h3>
      <dl className="reference">
        {FIELDS.map(([field, what]) => (
          <div key={field}>
            <dt>{field}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const GUIDES = [
  ["linux", "Linux", Linux],
  ["windows", "Windows", Windows],
  ["api", "Your own program", Api],
];

export default function Automate({ user, google }) {
  const [guide, setGuide] = useState("linux");
  const Guide = GUIDES.find(([id]) => id === guide)[2];

  return (
    <div className="container page">
      <div className="stack page-intro">
        <h1>Renew automatically</h1>
        <p className="lede">
          Let your own server request certificates, install them and renew them 20 days before they run out.
        </p>
      </div>

      <section className="panel setting">
        <div className="stack tight">
          <Shield size={52} mark="lock" />
          <h2 className="small">API keys</h2>
          <p className="muted">
            A key lets a script request certificates for your account. It can’t sign in, change your account or see
            anyone else’s certificates.
          </p>
        </div>
        {user ? (
          <ApiKeys />
        ) : (
          <div className="stack tight">
            <p>Create a free account to get a key.</p>
            <div className="actions">
              <a className="btn primary" href="#signup">Create account</a>
              <a className="btn quiet" href="#signin">Sign in</a>
            </div>
          </div>
        )}
      </section>

      <section className="panel stack">
        <h2 className="small">Set it up</h2>
        <fieldset>
          <legend className="sr-only">Choose a guide</legend>
          <div className="choices three">
            {GUIDES.map(([id, label]) => (
              <label className="choice" key={id}>
                <input type="radio" name="guide" checked={guide === id} onChange={() => setGuide(id)} />
                <span><strong>{label}</strong></span>
              </label>
            ))}
          </div>
        </fieldset>
        {guide !== "api" && (
          <p className="muted">
            Your website must already open over plain http, because that’s how ownership is checked. The scripts don’t
            do wildcards.
          </p>
        )}
        <Guide google={google} />
      </section>
    </div>
  );
}
