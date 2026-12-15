import { validResponse } from "./responseValidation";
export type User = {
  id: string;
  email: string;
  display_name: string;
  needs_username?: boolean;
};
export type Title = {
  id: string;
  title: string;
  alternative_titles?: string[];
  description: string;
  cover_url: string | null;
  kind: string;
  genres: string[];
  tropes: string[];
  content_rating: string;
  sources: { provider: string; url: string; attribution: string }[];
};
export type Entry = {
  title: Title;
  status: string;
  progress: number;
  rating: number | null;
  favorite: boolean;
};
export type Collection = {
  id: string;
  name: string;
  description: string;
  color: string;
  title_ids: string[];
  titles: Title[];
};
export type Taste = {
  preferred_genres: string[];
  preferred_tropes: string[];
  disliked_tropes: string[];
  preferred_settings: string[];
  preferred_archetypes: string[];
  dealbreakers: string[];
  allow_adult: boolean;
  allow_unknown: boolean;
  spoiler_safe: boolean;
  novelty_weight: number;
};
export const defaultTaste: Taste = {
  preferred_genres: [],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_adult: false,
  allow_unknown: true,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
export type RegistrationConflictCode = "username_taken" | "email_taken";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: RegistrationConflictCode,
  ) {
    super(message);
  }
}
export class StaleRequest extends Error {}
function requestMessage(
  status: number,
  path: string,
  code?: RegistrationConflictCode,
): string {
  if (status === 401)
    return path === "/auth/login"
      ? "Email or password is incorrect."
      : "Please sign in again to continue.";
  if (status === 403) return "You don't have permission to make this change.";
  if (status === 404) return "This item isn't available.";
  if (status === 409 && path === "/auth/username")
    return code === "username_taken"
      ? "Username is already taken. Choose another."
      : "We couldn’t save your username. Please try again.";
  if (status === 409)
    return path === "/auth/register"
      ? code === "email_taken"
        ? "This email address is already registered. Sign in or use a different email."
        : code === "username_taken"
          ? "Username is already taken. Choose another."
          : "Account creation is unavailable right now. Please try again."
      : "This item has changed. Refresh and try again.";
  if (status === 410)
    return "These results have expired. Refresh to continue browsing.";
  if (status === 413)
    return "Your submission is too large. Please use a smaller file.";
  if (status === 415) return "Choose a PNG, JPEG or WebP image.";
  if (status === 400 || status === 422)
    return "Check your details and try again.";
  if (status === 429)
    return "You're going a little fast. Wait a moment and try again.";
  return "Something went wrong. Please try again.";
}
let generation = 0;
export const sessionVersion = () => generation;
const pending = new Set<AbortController>();
const sessionListeners = new Set<() => void>();
export function subscribeSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}
export function invalidateSession() {
  generation++;
  for (const controller of pending) controller.abort();
  pending.clear();
  for (const listener of sessionListeners) listener();
}
async function request<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const owner = generation,
    controller = new AbortController();
  pending.add(controller);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const r = await fetch("/api" + path, {
      method,
      credentials: "include",
      signal: controller.signal,
      headers:
        body instanceof FormData
          ? {}
          : body
            ? { "Content-Type": "application/json" }
            : {},
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
    if (owner !== generation || controller.signal.aborted)
      throw new StaleRequest();
    if (!r.ok) {
      if (r.status === 401 && !path.startsWith("/auth/")) {
        invalidateSession();
        window.dispatchEvent(new Event("session-expired"));
      }
      let code: RegistrationConflictCode | undefined;
      if (
        r.status === 409 &&
        (path === "/auth/register" || path === "/auth/username")
      ) {
        const payload = await r.json().catch(() => null);
        const candidate = payload?.detail?.code;
        if (
          candidate === "username_taken" ||
          (path === "/auth/register" && candidate === "email_taken")
        )
          code = candidate;
        if (owner !== generation || controller.signal.aborted)
          throw new StaleRequest();
      }
      throw new ApiError(r.status, requestMessage(r.status, path, code), code);
    }
    const data =
      r.status === 204
        ? undefined
        : await r.json().catch(() => {
            throw new ApiError(
              502,
              "We couldn't load this response. Please try again.",
            );
          });
    if (owner !== generation || controller.signal.aborted)
      throw new StaleRequest();
    if (!validResponse(path, method, data))
      throw new ApiError(
        502,
        "We couldn't load this response. Please try again.",
      );
    return data as T;
  } catch (e) {
    if (owner !== generation || controller.signal.aborted)
      throw new StaleRequest();
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      0,
      "Could not connect. Check your connection and try again.",
    );
  } finally {
    pending.delete(controller);
    signal?.removeEventListener("abort", abort);
  }
}

// Every preference writer shares this queue, including the full taste form.
// Capture session ownership before waiting so queued saves cannot cross accounts.
let preferenceWrites: Promise<unknown> = Promise.resolve();
export function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (path !== "/taste" || method !== "PUT")
    return request<T>(path, method, body, signal);
  const owner = sessionVersion();
  const write = preferenceWrites
    .catch(() => {})
    .then(() => {
      if (owner !== sessionVersion() || signal?.aborted)
        throw new StaleRequest();
      return request<T>(path, method, body, signal);
    });
  preferenceWrites = write;
  return write;
}
