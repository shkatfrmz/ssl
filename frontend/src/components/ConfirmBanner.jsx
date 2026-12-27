import { useEffect, useState } from "react";
import { resendConfirm } from "../api.js";
import { useAuth } from "../AuthContext.jsx";

export default function ConfirmBanner({ email }) {
  const { refreshUser } = useAuth();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // People usually confirm in another tab, so look again when they come back.
  useEffect(() => {
    const onFocus = () => refreshUser().catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshUser]);

  async function onResend() {
    setNote("");
    setError("");
    setBusy(true);
    try {
      const result = await resendConfirm();
      if (result.confirmed) await refreshUser();
      else setNote("Sent. It can take a minute to arrive.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container confirm-strip">
      <div className="banner soon">
        <div>
          <p>
            <strong>Confirm your email to request certificates.</strong> We sent a link to {email}. Check your spam folder
            too.
          </p>
          {note && <p role="status">{note}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
        <button className="btn quiet" type="button" disabled={busy} onClick={onResend}>Send it again</button>
      </div>
    </div>
  );
}
