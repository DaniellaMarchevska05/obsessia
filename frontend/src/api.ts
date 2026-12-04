export type User = { id: string; email: string; display_name: string };
export type Title = {
  id: string;
  title: string;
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
  allow_unknown: false,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export class StaleRequest extends Error {}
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
    const data =
      r.status === 204
        ? undefined
        : await r.json().catch(() => ({ detail: "Invalid server response." }));
    if (owner !== generation || controller.signal.aborted)
      throw new StaleRequest();
    if (!r.ok) {
      if (r.status === 401 && !path.startsWith("/auth/")) {
        invalidateSession();
        window.dispatchEvent(new Event("session-expired"));
      }
      throw new ApiError(
        r.status,
        typeof data?.detail === "string"
          ? data.detail
          : "Please check your information and try again.",
      );
    }
    return data as T;
  } catch (e) {
    if (owner !== generation || controller.signal.aborted)
      throw new StaleRequest();
    throw e;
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
