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
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    credentials: "include",
    headers:
      body instanceof FormData
        ? {}
        : body
          ? { "Content-Type": "application/json" }
          : {},
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const e = await r
      .json()
      .catch(() => ({ detail: "Connection failed. Please try again." }));
    throw Error(
      typeof e.detail === "string"
        ? e.detail
        : "Please check your information and try again.",
    );
  }
  return r.status === 204 ? (undefined as T) : await r.json();
}
