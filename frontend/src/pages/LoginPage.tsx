import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth-context";
import { Notice } from "../components/Ui";

type FormMode = "sign-in" | "sign-up";

export function LoginPage() {
  const { signIn, signUp, sessionMessage } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<FormMode>("sign-in");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "sign-up") {
        await signUp({ company_name: companyName, name, email, password });
      } else {
        await signIn(email, password);
      }
      navigate("/dashboard", { replace: true });
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to authenticate. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function changeMode(nextMode: FormMode) {
    setMode(nextMode);
    setError(null);
  }

  return (
    <main className="auth-page">
      <section className="auth-aside">
        <div className="auth-brand">
          <span className="brand-mark">N</span>
          <span>NOVIQ</span>
        </div>
        <div className="auth-pitch">
          <p className="eyebrow eyebrow-light">PROJECTS, IN FOCUS</p>
          <h1>Make good work easier to see.</h1>
          <p>
            Keep your projects, team tasks, and documents in one calm,
            connected workspace.
          </p>
        </div>
        <div className="auth-aside-note">
          <span className="online-dot" />
          Your workspace, ready when you are
        </div>
      </section>

      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-heading">
            <p className="eyebrow">WELCOME TO NOVIQ</p>
            <h2>{mode === "sign-in" ? "Sign in to your workspace" : "Create your workspace"}</h2>
            <p>
              {mode === "sign-in"
                ? "Use your work email and password to continue."
                : "Your account starts a new tenant workspace."}
            </p>
          </div>

          <div className="auth-tabs" role="tablist" aria-label="Account action">
            <button
              aria-selected={mode === "sign-in"}
              className={mode === "sign-in" ? "auth-tab auth-tab-active" : "auth-tab"}
              onClick={() => changeMode("sign-in")}
              role="tab"
              type="button"
            >
              Sign in
            </button>
            <button
              aria-selected={mode === "sign-up"}
              className={mode === "sign-up" ? "auth-tab auth-tab-active" : "auth-tab"}
              onClick={() => changeMode("sign-up")}
              role="tab"
              type="button"
            >
              Create workspace
            </button>
          </div>

          {sessionMessage && <Notice tone="info">{sessionMessage}</Notice>}
          {error && <Notice>{error}</Notice>}

          <form className="form-stack" onSubmit={handleSubmit}>
            {mode === "sign-up" && (
              <>
                <label className="field">
                  <span>Your name</span>
                  <input
                    autoComplete="name"
                    maxLength={255}
                    onChange={(event) => setName(event.target.value)}
                    required
                    value={name}
                  />
                </label>
                <label className="field">
                  <span>Company or workspace name</span>
                  <input
                    autoComplete="organization"
                    maxLength={255}
                    onChange={(event) => setCompanyName(event.target.value)}
                    required
                    value={companyName}
                  />
                </label>
              </>
            )}
            <label className="field">
              <span>Work email</span>
              <input
                autoComplete="email"
                maxLength={255}
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                maxLength={128}
                minLength={mode === "sign-up" ? 8 : 1}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
              {mode === "sign-up" && (
                <small>Use at least 8 characters. Passwords are never stored in this browser.</small>
              )}
            </label>
            <button className="button button-primary auth-submit" disabled={submitting}>
              {submitting
                ? "Please wait..."
                : mode === "sign-in"
                  ? "Sign in"
                  : "Create workspace"}
            </button>
          </form>

          <p className="auth-footnote">
            NOVIQ uses your account role and tenant from the authenticated API
            session. Workspace IDs are never submitted by the browser.
          </p>
        </div>
      </section>
    </main>
  );
}
