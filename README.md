# SSLgenro

Account-backed Let's Encrypt certificate desk. Sign up, prove domain control with HTTP or DNS, then keep issued PEMs in a private vault. Revoke against Let's Encrypt or delete the record at any time.

## Stack

- Frontend: Vite + React (port 5173), proxies `/api` to the backend
- Backend: Node.js ACME v2 client talking to Let's Encrypt (port 3001)
- Auth: scrypt passwords, httpOnly session cookie (Bearer token also accepted)
- First signed-up account is an administrator. An existing account matching `ADMIN_EMAIL` is promoted at startup or by the daily job, so register it before setting the variable. Admins can reset any user password.

## Run locally

```bash
# Install frontend dependencies
cd frontend
npm install

# Start both services
cd ..
chmod +x start.sh
./start.sh
```

Open http://localhost:5173

Optional environment on the API:

- `ACME_MODE=live` (default) uses Let's Encrypt production
- `ACME_MODE=staging` uses the staging directory
- `PORT=3001`

`example.com` orders run in demo mode so the UI can be previewed without domain control.

## Flow

1. Create an account and sign in
2. Submit domain(s), contact email, HTTP or DNS, and accept the Let's Encrypt Subscriber Agreement
3. Publish the challenge file or TXT record
4. Self-test from SSLgenro, then issue
5. Manage downloads, revocation, and deletion from the vault
6. The Dashboard shows administrators every certificate issued on the site, with its owner and expiry date. It never shows certificates or keys, and entries stay after a member deletes theirs.
7. Accounts lets administrators reset passwords, suspend members and block websites. A block covers the name and everything under it.
8. Settings are for administrators only. There, store SMTP (Gmail app password, Office 365, or Postfix) so issue and expiry mail is sent
9. Optional: connect Google Trust Services in Settings to offer it next to Let's Encrypt. The setup key is used once and never stored.
10. Once the site can send email, new members confirm their address before they can request certificates. Administrators can also confirm someone in Accounts.
11. Automate gives each account API keys, plus scripts for Linux (`sslgenro.sh`) and Windows (`sslgenro.ps1`) that request and renew certificates. The API lives under `/api/v1`.
12. Optional: store a Cloudflare Zone DNS Edit token so DNS-01 certificates auto-renew without a second TXT step

Issued certificates and expiry reminders are emailed only after SMTP is saved. Let's Encrypt always re-validates on renew; unattended DNS-01 renew publishes `_acme-challenge` TXT records through Cloudflare, then removes them.

Forgot password emails a one-hour `#reset?token=` link. Platform SMTP can be set with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. If those are unset, SSLgenro uses the administrator's saved mailbox. Admins can also set a password directly from Accounts.

Members get expiry reminders from the site's mailbox, without certificate files. An administrator's Cloudflare token is only ever used for that administrator's own certificates.

## Deploy on Vercel

`vercel.json` serves the frontend as static files, `backend/src/app.js` as one function under `/api`, and runs renewals and expiry notices once a day.

1. Import the repository in Vercel. Keep the root directory as `./`.
2. In the project's Storage tab, connect an Upstash Redis database. It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Add these environment variables, then redeploy:
   - `DATA_KEY`: 32+ random characters. Encrypts everything stored in Redis. Back it up: if it is lost or changed, stored accounts and certificates cannot be read.
   - `CRON_SECRET`: 32+ random characters. Protects the daily job.
   - `APP_ORIGIN`: the site address, such as `https://your-project.vercel.app`. Used in password reset links.
4. Create your own account straight away. The first account becomes the administrator.

Preview deployments keep separate records under their own prefix and use Let's Encrypt's staging service, so their certificates are not trusted by browsers. Connect Redis to the Preview environment to use them.

Without Redis settings the API keeps using JSON files in `backend/data`, as before. Run the tests with `npm test`.
