import type { Dispatch, SetStateAction } from "react";
import { api, type Title, type Entry, type Collection, type User } from "./api";
import { Cover } from "./Cover";
type Run = (fn: () => Promise<void>) => Promise<void>;
export function AuthDialog({
  register,
  setRegister,
  run,
  setUser,
  setAuth,
  error,
  loading,
}: {
  register: boolean;
  setRegister: Dispatch<SetStateAction<boolean>>;
  run: Run;
  setUser: (user: User) => void;
  setAuth: Dispatch<SetStateAction<boolean>>;
  error: string;
  loading: boolean;
}) {
  return (
    <dialog open aria-modal="true" aria-labelledby="auth-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          run(async () => {
            const r = await api(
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
          {register ? "Make yourself at home." : "Welcome back."}
        </h2>
        {error && <p role="alert">{error}</p>}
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
            type="password"
            minLength={10}
            autoComplete={register ? "new-password" : "current-password"}
            required
          />
        </label>
        <button className="primary" disabled={loading}>
          {register ? "Create account" : "Sign in"}
        </button>
        <button type="button" onClick={() => setRegister(!register)}>
          {register ? "Already have an account?" : "Create an account"}
        </button>
      </form>
    </dialog>
  );
}
