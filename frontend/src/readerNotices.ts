// Only recognized availability states become reader-facing notices. Provider
// diagnostics and unknown warning strings are never rendered verbatim.
const imagePartialWarnings = new Set([
  "Some image catalog searches were unavailable; results may be incomplete.",
  "Some image candidates could not be checked against catalog details.",
]);
const availabilityWarnings = new Set([
  "A retrieval branch was unavailable; other branches continued.",
  "The bounded provider request budget expired. Please try again.",
  "A catalog provider is unavailable; results may be incomplete.",
  "MangaUpdates editorial retrieval is unavailable or incomplete.",
  "MangaUpdates reports a partial or limited editorial response.",
  "MangaUpdates reports a partial or limited response.",
  "Some MangaDex candidates could not be verified.",
  "Catalog unavailable: configure a MangaUpdates MCP server.",
  "Editorial shelves require a MangaUpdates MCP server.",
  "MangaDex MCP requires a title query; browse is unavailable.",
]);
export function catalogNotice(
  warnings: unknown,
  hasItems: boolean,
): string | null {
  if (
    Array.isArray(warnings) &&
    warnings.some((warning) => imagePartialWarnings.has(warning))
  )
    return hasItems
      ? "The search is incomplete. You can compare these possible matches or try again."
      : "The search could not finish. Please try again.";
  if (
    !Array.isArray(warnings) ||
    !warnings.some((w) => typeof w === "string" && availabilityWarnings.has(w))
  )
    return null;
  return hasItems
    ? "Some stories could not be loaded. You can browse these or try again."
    : "Stories could not be loaded right now. Please try again.";
}
