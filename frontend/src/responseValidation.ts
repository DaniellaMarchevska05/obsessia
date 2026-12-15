// Validate the fields consumed by rendering before data enters component state.
// Extra provider metadata is preserved; unknown endpoints are left to their callers.
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === "string";
const strings = (value: unknown) => Array.isArray(value) && value.every(string);
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value);
const list = (value: unknown, item: (entry: unknown) => boolean) =>
  Array.isArray(value) && value.every(item);
const title = (value: unknown): boolean =>
  object(value) &&
  string(value.id) &&
  string(value.title) &&
  string(value.kind) &&
  strings(value.genres) &&
  string(value.content_rating) &&
  (value.tropes === undefined || strings(value.tropes)) &&
  (value.rating == null || number(value.rating)) &&
  (value.year == null || number(value.year)) &&
  (value.status == null || string(value.status)) &&
  (value.cover_url == null || string(value.cover_url)) &&
  (value.description == null || string(value.description)) &&
  (value.alternative_titles == null || strings(value.alternative_titles)) &&
  list(
    value.sources,
    (source) => object(source) && string(source.provider) && string(source.url),
  );
const recommendation = (value: unknown) =>
  object(value) &&
  title(value.title) &&
  strings(value.reasons) &&
  strings(value.cautions);
const items = (value: unknown, item: (entry: unknown) => boolean) =>
  object(value) && list(value.items, item);

export function validResponse(
  path: string,
  method: string,
  value: unknown,
): boolean {
  const endpoint = path.split("?")[0];
  if (
    ["/auth/me", "/auth/login", "/auth/register", "/auth/username"].includes(
      endpoint,
    )
  )
    return (
      object(value) &&
      object(value.user) &&
      string(value.user.id) &&
      value.user.id.length > 0 &&
      string(value.user.display_name) &&
      (value.user.email === undefined || string(value.user.email)) &&
      (value.user.needs_username === undefined ||
        typeof value.user.needs_username === "boolean")
    );
  if (endpoint === "/taste") {
    return (
      object(value) &&
      [
        "preferred_genres",
        "preferred_tropes",
        "disliked_tropes",
        "preferred_settings",
        "preferred_archetypes",
        "dealbreakers",
      ].every((key) => strings(value[key])) &&
      ["allow_unknown", "allow_adult", "spoiler_safe"].every(
        (key) => typeof value[key] === "boolean",
      ) &&
      number(value.novelty_weight) &&
      (value.novelty_weight as number) >= 0 &&
      (value.novelty_weight as number) <= 1
    );
  }
  if (method === "GET" && endpoint === "/catalog")
    return (
      items(value, title) &&
      object(value) &&
      (value.has_more === undefined || typeof value.has_more === "boolean") &&
      (value.next_cursor == null || string(value.next_cursor))
    );
  if (method === "GET" && endpoint.startsWith("/catalog/")) return title(value);
  if (endpoint === "/recommendations") return items(value, recommendation);
  if (endpoint === "/discover" || endpoint === "/identify-image")
    return (
      items(value, recommendation) &&
      object(value) &&
      string(value.message) &&
      (value.thread_id == null || string(value.thread_id))
    );
  if (method === "GET" && endpoint === "/library")
    return items(
      value,
      (entry) =>
        object(entry) &&
        title(entry.title) &&
        string(entry.status) &&
        number(entry.progress) &&
        (entry.rating == null || number(entry.rating)) &&
        typeof entry.favorite === "boolean",
    );
  if (method === "GET" && endpoint === "/collections")
    return items(
      value,
      (collection) =>
        object(collection) &&
        string(collection.id) &&
        string(collection.name) &&
        string(collection.color) &&
        (collection.description == null || string(collection.description)) &&
        (collection.titles == null || list(collection.titles, title)),
    );
  if (method === "GET" && endpoint === "/dna")
    return (
      object(value) &&
      number(value.reading_count) &&
      list(
        value.axes,
        (axis) =>
          object(axis) &&
          string(axis.name) &&
          number(axis.value) &&
          (axis.value as number) >= 0 &&
          (axis.value as number) <= 1,
      ) &&
      strings(value.top_genres) &&
      strings(value.top_tropes) &&
      strings(value.disliked_tropes)
    );
  return true;
}
