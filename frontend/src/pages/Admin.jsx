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
    <div className="container page">
      <div className="stack page-intro">
        <h1>Accounts</h1>
        <p className="lede">Help someone who’s locked out: email them a reset link, or set a new password yourself.</p>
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
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}
