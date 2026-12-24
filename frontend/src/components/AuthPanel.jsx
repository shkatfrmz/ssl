import Shield from "./Shield.jsx";

export default function AuthPanel({ title, intro, children }) {
  return (
    <div className="auth">
      <div className="auth-photo">
        <img src="/images/lock-and-key.webp" width="864" height="1152" alt="" />
        <div className="auth-badge">
          <Shield size={64} mark="lock" />
          <p>Every certificate and key, in one private vault.</p>
        </div>
      </div>
      <div className="auth-form">
        <div className="stack">
          <h1>{title}</h1>
          <p className="muted">{intro}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
