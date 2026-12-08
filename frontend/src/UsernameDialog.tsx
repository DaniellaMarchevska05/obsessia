import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, type User } from "./api";
import { Alert } from "./Alert";
import { Modal } from "./Modal";
import { useOperation, useRequests } from "./requests";

export function UsernameDialog({
  user,
  onComplete,
  onSignOut,
  signingOut,
  signOutError,
}: {
  user: User;
  onComplete: (user: User) => void;
  onSignOut: () => void;
  signingOut: boolean;
  signOutError: string;
}) {
  const request = useRequests();
  const { run, busy, error, clearError } = useOperation();
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [validation, setValidation] = useState("");
  useLayoutEffect(() => {
    if (validation) input.current?.focus();
  }, [validation]);
  return (
    <Modal
      className="auth-dialog"
      labelledBy="username-title"
      onClose={() => {}}
    >
      <form
        className="auth-form"
        noValidate
        aria-busy={busy || signingOut}
        onSubmit={(event) => {
          event.preventDefault();
          if (pending.current || signingOut) return;
          const field = input.current!;
          if (!field.value.normalize("NFKC").trim()) {
            setValidation("Enter a username.");
            field.focus();
            return;
          }
          if (!field.checkValidity()) {
            setValidation("Use 100 characters or fewer.");
            field.focus();
            return;
          }
          setValidation("");
          pending.current = true;
          void run(async () => {
            const response = await request<{ user: User }>(
              "/auth/username",
              "POST",
              {
                display_name: field.value,
              },
            );
            if (
              response?.user?.id !== user.id ||
              response.user.needs_username !== false
            )
              throw new ApiError(
                502,
                "We couldn’t save your username. Please try again.",
              );
            onComplete(response.user);
          }).finally(() => {
            pending.current = false;
          });
        }}
      >
        <div className="auth-fields">
          <h2 id="username-title">Choose a username</h2>
          <p>
            Your account needs a unique username. Choose one to continue.
          </p>
        </div>
        <label>
          <span id="username-label">Username</span>
          <input
            ref={input}
            name="display_name"
            aria-labelledby="username-label"
            aria-invalid={!!validation || undefined}
            aria-describedby={
              validation ? "username-error" : "claim-username-hint"
            }
            defaultValue={user.display_name}
            required
            maxLength={100}
            autoComplete="username"
            disabled={busy || signingOut}
            onChange={() => {
              setValidation("");
              clearError();
            }}
          />
          {validation ? (
            <small className="field-error" id="username-error">
              {validation}
            </small>
          ) : (
            <small id="claim-username-hint">
              Usernames are case-insensitive.
            </small>
          )}
        </label>
        <div className="auth-actions">
          {(signOutError || error) && <Alert>{signOutError || error}</Alert>}
          <button className="primary" disabled={busy || signingOut}>
            {busy ? "Saving username…" : "Save username"}
          </button>
          <button
            type="button"
            className="text-action"
            onClick={onSignOut}
            disabled={signingOut}
          >
            {signingOut
              ? "Signing out…"
              : signOutError
                ? "Retry sign out"
                : "Sign out"}
          </button>
        </div>
      </form>
      <span className="sr-only" role="status" aria-live="polite">
        {signingOut ? "Signing out…" : busy ? "Saving username…" : ""}
      </span>
    </Modal>
  );
}
