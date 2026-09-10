# SSLgenro

Account-backed Let's Encrypt certificate desk. Sign up, prove domain control with HTTP or DNS, then keep issued PEMs in a private vault. Revoke against Let's Encrypt or delete the record at any time.

## Stack

- Frontend: Vite + React (port 5173), proxies `/api` to the backend
- Backend: Node.js ACME v2 client talking to Let's Encrypt (port 3001)
- Auth: scrypt passwords, httpOnly session cookie (Bearer token also accepted)
- First signed-up account is an administrator (or `ADMIN_EMAIL`). Admins can reset any user password.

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
6. In Settings, store SMTP (Gmail app password, Office 365, or Postfix) so issue and expiry mail is sent
7. Optional: store a Cloudflare Zone DNS Edit token so DNS-01 certificates auto-renew without a second TXT step

Issued certificates and expiry reminders are emailed only after SMTP is saved. Let's Encrypt always re-validates on renew; unattended DNS-01 renew publishes `_acme-challenge` TXT records through Cloudflare, then removes them.

Forgot password emails a one-hour `#reset?token=` link. Platform SMTP can be set with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. If those are unset, SSLgenro uses the administrator's saved mailbox. Admins can also set a password directly from Accounts.
