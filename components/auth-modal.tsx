"use client";

import { useEffect, useState } from "react";
import { backend } from "@/lib/backend";
import { IconCheck, IconCloud } from "./icons";

interface Props {
  configured: boolean;
  mode: "local" | "cloud";
  user: { email: string; name: string } | null;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onResetDemo: () => void;
}

export function AuthModal({ configured, mode, user, onClose, onAuthenticated, onSignOut, onResetDemo }: Props) {
  const [tab, setTab] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async () => {
    const client = backend();
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        tab === "signin"
          ? await client.auth.signIn.email({ email: email.trim(), password })
          : await client.auth.signUp.email({ email: email.trim(), password, name: name.trim() || email.split("@")[0] });
      if (result.error) {
        setError(explain(result.error));
        return;
      }
      await onAuthenticated();
    } catch {
      setError("Something went wrong before the request left the browser.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onClick={onClose} role="presentation">
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h2>{mode === "cloud" ? "Cloud workspace" : "Sign in to sync"}</h2>
            <p>
              {mode === "cloud"
                ? "This workspace is stored in the Amplify backend, scoped to your account by row level security."
                : "Keep the same ledger across devices. Without an account, everything stays in this browser."}
            </p>
          </div>
          <button className="btn" data-size="sm" data-variant="ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="modal-body">
          {mode === "cloud" && user ? (
            <>
              <div className="local-note">
                <IconCloud />
                <div>
                  <b>{user.name || user.email}</b>
                  <div style={{ marginTop: 2, color: "var(--muted)" }}>{user.email}</div>
                </div>
              </div>
              <p style={{ fontSize: 12, color: "var(--muted)", margin: "12px 0 14px" }}>
                Rows are owner-scoped: the database policies in <span className="mono">migrations/</span>{" "}
                decide what this account can read, and no client sends an owner id.
              </p>
              <button className="btn" onClick={() => void onSignOut()} style={{ width: "100%", justifyContent: "center" }}>
                Sign out to the local workspace
              </button>
            </>
          ) : !configured ? (
            <>
              <div className="local-note">
                <IconCheck />
                <div>
                  <b>Trial build: local workspace</b>
                  <div style={{ marginTop: 4 }}>
                    This preview was built with the Amplify skill but no backend URL is attached, so
                    Relay keeps your ledger in this browser. The deployed build signs you in with
                    email and password and stores the same rows in Amplify&apos;s managed Postgres.
                  </div>
                </div>
              </div>
              <button className="btn" data-variant="primary" style={{ marginTop: 14, width: "100%", justifyContent: "center" }} onClick={onClose}>
                Keep working locally
              </button>
              <button className="btn" style={{ marginTop: 8, width: "100%", justifyContent: "center" }} onClick={onResetDemo}>
                Reset the sample floor
              </button>
            </>
          ) : (
            <>
              <div className="auth-tabs">
                <button data-active={tab === "signin"} onClick={() => setTab("signin")}>
                  Sign in
                </button>
                <button data-active={tab === "signup"} onClick={() => setTab("signup")}>
                  Create account
                </button>
              </div>

              {error ? <div className="form-error">{error}</div> : null}

              {tab === "signup" ? (
                <label className="field">
                  <span>Name</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} placeholder="J. Park" />
                </label>
              ) : null}

              <label className="field">
                <span>Work email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@plant.example"
                  autoComplete="email"
                />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete={tab === "signin" ? "current-password" : "new-password"}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void submit();
                  }}
                />
              </label>

              <button
                className="btn"
                data-variant="primary"
                style={{ width: "100%", justifyContent: "center" }}
                disabled={busy || email.length < 3 || password.length < 8}
                onClick={() => void submit()}
              >
                {busy ? "Working…" : tab === "signin" ? "Sign in" : "Create account"}
              </button>
              <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 10, lineHeight: 1.45 }}>
                No email verification step in this build: sign-up returns a session straight away.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function explain(error: { code?: string; status?: number; message?: string }): string {
  if (error.status === 0) return "Can't reach the workspace right now. Check the connection and try again.";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match an account.";
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "That email already has an account — sign in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 8 characters.";
    case "VALIDATION_ERROR":
      return "That email address doesn't look right.";
    default:
      return error.message ?? "Sign-in failed. Try again.";
  }
}
