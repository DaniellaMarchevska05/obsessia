import { Modal } from "./Modal";
import { useRequests, useOperation } from "./requests";
import type { Dispatch, SetStateAction } from "react";
import type { User } from "./api";
export function AuthDialog({
  register,
  setRegister,
  setUser,
  setAuth,
  loading,
}: {
  register: boolean;
  setRegister: Dispatch<SetStateAction<boolean>>;
  setUser: (user: User) => void;
  setAuth: Dispatch<SetStateAction<boolean>>;
  loading: boolean;
}) {
  const request = useRequests();
  const { run, error, busy, retry } = useOperation();
  return (
    <Modal
      className="auth-dialog"
      labelledBy="auth-title"
      onClose={() => setAuth(false)}
    >
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          run(async () => {
            const r = await request(
              "/auth/" + (register ? "register" : "login"),
              "POST",
              Object.fromEntries(d),
            );
            setUser(r.user);
            setAuth(false);
          });
        }}
      >
        <button
          type="button"
          className="close"
          onClick={() => setAuth(false)}
          aria-label="Close sign in"
        >
          ×
        </button>
        <h2 id="auth-title">
          {register ? "Create your account" : "Sign in to Obsessia"}
        </h2>
        {error && (
          <p role="alert">
            {error}
            <button type="button" onClick={retry}>
              Retry operation
            </button>
          </p>
        )}
        <div className="auth-fields">
          {register && (
            <label>
              Display name
              <input name="display_name" autoComplete="name" required />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input
              name="password"
              aria-label="Password"
              type="password"
              minLength={10}
              aria-describedby={register ? "password-hint" : undefined}
              autoComplete={register ? "new-password" : "current-password"}
              required
            />
            {register && (
              <small id="password-hint">Use at least 10 characters.</small>
            )}
          </label>
        </div>
        <div className="auth-actions">
          <button className="primary" disabled={loading || busy}>
            {register ? "Create account" : "Sign in"}
          </button>
          <p className="auth-switch">
            {register ? "Already a member?" : "New to Obsessia?"}{" "}
            <button
              className="text-action"
              type="button"
              onClick={() => setRegister(!register)}
            >
              {register ? "Sign in instead" : "Create an account"}
            </button>
          </p>
        </div>
      </form>
    </Modal>
  );
}
