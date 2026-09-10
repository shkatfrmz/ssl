import { useEffect, useState } from "react";
import { adminReset, listUsers } from "../api.js";

export default function Admin() {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState("");
  const [passwords, setPasswords] = useState({});

  async function refresh() {
    const data = await listUsers();
    setUsers(data.users || []);
  }

  useEffect(() => {
    refresh().catch((err) => setError(err.message));
  }, []);

  async function sendLink(user) {
    setError("");
    setNote("");
    setBusyId(user.id);
    try {
      await adminReset({ userId: user.id });
      setNote(`Reset email sent to ${user.email}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function setDirect(user) {
    const password = passwords[user.id] || "";
    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    setError("");
    setNote("");
    setBusyId(user.id);
    try {
      await adminReset({ userId: user.id, password });
      setPasswords((prev) => ({ ...prev, [user.id]: "" }));
      setNote(`Password updated for ${user.email}. Their other sessions were signed out.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="page">
      <div className="container">
        <header className="page-head">
          <div>
            <p className="eyebrow">Admin</p>
            <h1>Accounts</h1>
            <p className="lede">
              Reset a forgotten password by email, or set a new password directly. The first account on this instance is
              an administrator.
            </p>
          </div>
        </header>
        {error && <p className="banner warn">{error}</p>}
        {note && <p className="banner ok">{note}</p>}
        <div className="vault-list">
          {users.map((account) => (
            <article className="vault-card admin-card" key={account.id}>
              <div>
                <h3>{account.email}</h3>
                <p className="field-hint">
                  {account.name || "No name"} · {account.role === "admin" ? "Administrator" : "User"}
                </p>
              </div>
              <div className="admin-reset">
                <input
                  type="password"
                  placeholder="Set new password"
                  value={passwords[account.id] || ""}
                  onChange={(e) => setPasswords((prev) => ({ ...prev, [account.id]: e.target.value }))}
                  autoComplete="new-password"
                />
                <div className="actions">
                  <button
                    className="ghost"
                    type="button"
                    disabled={busyId === account.id}
                    onClick={() => setDirect(account)}
                  >
                    Set password
                  </button>
                  <button
                    className="ghost"
                    type="button"
                    disabled={busyId === account.id}
                    onClick={() => sendLink(account)}
                  >
                    Email reset link
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
