import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Modal } from "./Modal";
import { Alert } from "./Alert";
import { useRequests } from "./requests";
import {
  ApiError,
  StaleRequest,
  sessionVersion,
  subscribeSession,
  type User,
} from "./api";

type Props = {
  register: boolean;
  setRegister: Dispatch<SetStateAction<boolean>>;
  setUser: (user: User) => void;
  setAuth: Dispatch<SetStateAction<boolean>>;
  loading: boolean;
};
function authMessage(error: unknown, register: boolean): string {
  const status = error instanceof ApiError ? error.status : 500;
  if (status === 0)
    return "Could not connect. Check your connection and try again.";
  if (status === 401 && !register)
    return "Email or password is incorrect. Check your details and try again.";
  if (status === 409 && register && error instanceof ApiError) {
    if (error.code === "username_taken")
      return "Username is already taken. Choose another.";
    if (error.code === "email_taken")
      return "This email address is already registered. Sign in or use a different email.";
    return "Account creation is unavailable right now. Please try again.";
  }
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  if (status === 400 || status === 422)
    return "Check your account details and try again.";
  return register
    ? "Account creation is unavailable right now. Please try again."
    : "Sign in is unavailable right now. Please try again.";
}
export function AuthDialog(props: Props) {
  return (
    <Modal
      className="auth-dialog"
      labelledBy="auth-title"
      onClose={() => props.setAuth(false)}
    >
      {/* Mode owns its fields and request lifetime. Switching never reuses a failed payload. */}
      <AuthForm key={props.register ? "register" : "login"} {...props} />
    </Modal>
  );
}
function AuthForm({ register, setRegister, setUser, setAuth, loading }: Props) {
  const request = useRequests();
  const form = useRef<HTMLFormElement>(null),
    focusInvalid = useRef<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [validation, setValidation] = useState<Record<string, string>>({});
  const alive = useRef(true),
    pending = useRef(false),
    operation = useRef(0);
  useEffect(() => {
    alive.current = true;
    const unsubscribe = subscribeSession(() => {
      operation.current++;
      pending.current = false;
      setBusy(false);
      setError("");
    });
    return () => {
      alive.current = false;
      operation.current++;
      unsubscribe();
    };
  }, []);
  useLayoutEffect(() => {
    if (!focusInvalid.current) return;
    const field = form.current?.elements.namedItem(focusInvalid.current);
    focusInvalid.current = null;
    if (field instanceof HTMLInputElement) field.focus();
  }, [validation]);
  return (
    <>
      <form
        ref={form}
        className="auth-form"
        noValidate
        aria-busy={busy}
        onChange={(event) => {
          setError("");
          if (!(event.target instanceof HTMLInputElement)) return;
          const name = event.target.name;
          setValidation((current) => {
            const next = { ...current };
            delete next[name];
            return next;
          });
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending.current || loading) return;
          const fields = Array.from(event.currentTarget.elements).filter(
            (element): element is HTMLInputElement =>
              element instanceof HTMLInputElement,
          );
          const errors: Record<string, string> = {};
          for (const field of fields) {
            if (
              field.name === "display_name" &&
              !field.value.normalize("NFKC").trim()
            ) {
              errors[field.name] = "Enter a username.";
              continue;
            }
            if (field.checkValidity()) continue;
            errors[field.name] = field.validity.valueMissing
              ? field.name === "email"
                ? "Enter your email address."
                : field.name === "password"
                  ? "Enter your password."
                  : "Enter a username."
              : field.validity.typeMismatch
                ? "Enter an email address like name@example.com."
                : field.validity.tooShort
                  ? "Use at least 10 characters."
                  : field.name === "email"
                    ? "Use an email address of 254 characters or fewer."
                    : field.name === "password"
                      ? "Use 128 characters or fewer."
                      : "Use 100 characters or fewer.";
          }
          setValidation(errors);
          setError("");
          if (Object.keys(errors).length) {
            focusInvalid.current =
              fields.find((field) => errors[field.name])?.name || null;
            return;
          }
          pending.current = true;
          const id = ++operation.current,
            owner = sessionVersion();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          setBusy(true);
          setError("");
          try {
            const response = await request<{ user: User }>(
              "/auth/" + (register ? "register" : "login"),
              "POST",
              data,
            );
            if (
              !alive.current ||
              id !== operation.current ||
              owner !== sessionVersion()
            )
              return;
            if (!response?.user?.id)
              throw new ApiError(502, "Invalid account response");
            setUser(response.user);
            setAuth(false);
          } catch (error) {
            if (
              alive.current &&
              id === operation.current &&
              owner === sessionVersion() &&
              !(error instanceof StaleRequest)
            )
              setError(authMessage(error, register));
          } finally {
            if (alive.current && id === operation.current) {
              pending.current = false;
              setBusy(false);
            }
          }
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
        <div className="auth-fields">
          {register && (
            <label>
              <span id="auth-name-label">Username</span>
              <input
                aria-labelledby="auth-name-label"
                name="display_name"
                autoComplete="username"
                maxLength={100}
                required
                disabled={busy}
                aria-invalid={!!validation.display_name || undefined}
                aria-describedby={
                  validation.display_name ? "name-error" : "username-hint"
                }
              />
              {validation.display_name ? (
                <small className="field-error" id="name-error">
                  {validation.display_name}
                </small>
              ) : (
                <small id="username-hint">
                  Usernames are case-insensitive.
                </small>
              )}
            </label>
          )}
          <label>
            <span id="auth-email-label">Email</span>
            <input
              aria-labelledby="auth-email-label"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              disabled={busy}
              aria-invalid={!!validation.email || undefined}
              aria-describedby={validation.email ? "email-error" : undefined}
            />
            {validation.email && (
              <small className="field-error" id="email-error">
                {validation.email}
              </small>
            )}
          </label>
          <label>
            <span id="auth-password-label">Password</span>
            <input
              name="password"
              aria-labelledby="auth-password-label"
              type="password"
              minLength={10}
              maxLength={128}
              aria-invalid={!!validation.password || undefined}
              aria-describedby={
                validation.password
                  ? "password-error"
                  : register
                    ? "password-hint"
                    : undefined
              }
              autoComplete={register ? "new-password" : "current-password"}
              required
              disabled={busy}
            />
            {validation.password ? (
              <small className="field-error" id="password-error">
                {validation.password}
              </small>
            ) : (
              register && (
                <small id="password-hint">Use at least 10 characters.</small>
              )
            )}
          </label>
        </div>
        <div className="auth-actions">
          {error && <Alert id="auth-error">{error}</Alert>}
          <button className="primary" disabled={loading || busy}>
            {busy
              ? register
                ? "Creating account…"
                : "Signing in…"
              : register
                ? "Create account"
                : "Sign in"}
          </button>
          <p className="auth-switch">
            {register ? "Already a member?" : "New to Obsessia?"}{" "}
            <button
              className="text-action"
              type="button"
              disabled={busy}
              onClick={() => setRegister(!register)}
            >
              {register ? "Sign in instead" : "Create an account"}
            </button>
          </p>
        </div>
      </form>
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {busy ? (register ? "Creating account…" : "Signing in…") : ""}
      </span>
    </>
  );
}
