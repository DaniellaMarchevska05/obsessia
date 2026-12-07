/** Match the actual hostname, never a lookalike or a URL's path/query. */
export function isMangaUpdatesUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/\.+$/, "");
    return host === "mangaupdates.com" || host.endsWith(".mangaupdates.com");
  } catch {
    return false;
  }
}
export function isMangaUpdatesSource(source: {
  provider: string;
  url: string;
}): boolean {
  return (
    source.provider.replace(/\s+/g, "").toLowerCase() === "mangaupdates" ||
    isMangaUpdatesUrl(source.url)
  );
}
