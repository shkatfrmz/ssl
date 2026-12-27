import { useEffect, useState } from "react";
import { adminReset, confirmAccount, listUsers, suspendAccount } from "../api.js";
import BlockedSites from "../components/BlockedSites.jsx";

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

  async function confirmFor(user) {
    setError("");
    setNote("");
    setBusyId(user.id);
    try {
      await confirmAccount(user.id);
      await refresh();
      setNote(`${user.email} is confirmed and can request certificates.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function toggleSuspended(user) {
    const suspend = !user.suspendedAt;
    const question = `Suspend ${user.email}? They’ll be signed out and can’t sign in until you restore the account. Certificates they already have keep working.`;
    if (suspend && !window.confirm(question)) return;
    setError("");
    setNote("");
    setBusyId(user.id);
    try {
      await suspendAccount(user.id, suspend);
      await refresh();
      setNote(suspend ? `${user.email} is suspended.` : `${user.email} can sign in again.`);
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
    <div className="container page">
      <div className="stack page-intro">
        <h1>Accounts</h1>
        <p className="lede">Help someone who’s locked out: email them a reset link or set a new password. You can also suspend an account or
          block a website.</p>
      </div>
      {error && <p className="banner warn" role="alert">{error}</p>}
      {note && <p className="banner ok" role="status">{note}</p>}
      <div className="panel accounts">
        {users.map((account) => (
          <div className="account" key={account.id}>
            <div>
              <h2 className="tiny">{account.email}</h2>
              <p className="hint">
                {account.name || "No name"} · {account.role === "admin" ? "Administrator" : "Member"}
              </p>
              {account.suspendedAt && <span className="tag bad">Suspended</span>}
              {!account.confirmed && <span className="tag soon">Email not confirmed</span>}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setDirect(account);
              }}
            >
              <label className="sr-only" htmlFor={`pw-${account.id}`}>New password for {account.email}</label>
              <input
                id={`pw-${account.id}`}
                type="password"
                placeholder="New password"
                value={passwords[account.id] || ""}
                onChange={(e) => setPasswords((prev) => ({ ...prev, [account.id]: e.target.value }))}
                autoComplete="new-password"
              />
              <button className="btn quiet" type="submit" disabled={busyId === account.id}>Set password</button>
              <button className="btn quiet" type="button" disabled={busyId === account.id} onClick={() => sendLink(account)}>
                Email reset link
              </button>
              {!account.confirmed && (
                <button className="btn quiet" type="button" disabled={busyId === account.id} onClick={() => confirmFor(account)}>
                  Confirm email
                </button>
              )}
              {account.role !== "admin" && (
                <button
                  className={account.suspendedAt ? "btn quiet" : "btn danger"}
                  type="button"
                  disabled={busyId === account.id}
                  onClick={() => toggleSuspended(account)}
                >
                  {account.suspendedAt ? "Restore" : "Suspend"}
                </button>
              )}
            </form>
          </div>
        ))}
      </div>
      <BlockedSites />
    </div>
  );
}
