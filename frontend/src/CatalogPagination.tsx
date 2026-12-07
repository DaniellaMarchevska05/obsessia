import { Alert } from "./Alert";
import { catalogNotice } from "./readerNotices";
import { useState } from "react";
import { ApiError, StaleRequest, type Title } from "./api";
import { useRequests } from "./requests";

type CatalogPage = {
  items: Title[];
  has_more?: boolean;
  next_cursor?: string | null;
  warnings?: string[];
};
export function CatalogPagination({
  initialPage,
  path,
  onAppend,
  onRestart,
}: {
  initialPage: CatalogPage;
  path: string;
  onAppend: (items: Title[]) => void;
  onRestart: () => void;
}) {
  const request = useRequests();
  const [cursor, setCursor] = useState(
    initialPage.has_more ? initialPage.next_cursor : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [status, setStatus] = useState("");
  const [hasStories, setHasStories] = useState(initialPage.items.length > 0);
  const [availabilityNotice, setAvailabilityNotice] = useState<string | null>(
    () => catalogNotice(initialPage.warnings, initialPage.items.length > 0),
  );
  async function loadMore() {
    if (!cursor || busy) return;
    setBusy(true);
    setError("");
    setStatus("Loading more stories…");
    try {
      const page = await request<CatalogPage>(
        `${path}&${new URLSearchParams({ cursor })}`,
      );
      onAppend(page.items);
      const anyStories = hasStories || page.items.length > 0;
      setHasStories(anyStories);
      // A consumed partial page cannot be repaired by retrying its cursor.
      // Keep the notice until a fresh first-page request replaces this view.
      const notice =
        catalogNotice(page.warnings, anyStories) || availabilityNotice;
      setAvailabilityNotice(notice);
      const next = page.has_more ? page.next_cursor : null;
      setCursor(next);
      if (page.has_more && !next) {
        setExpired(true);
        setError(
          "We couldn’t load the next page. Refresh to continue browsing.",
        );
        setStatus("");
        return;
      }
      setStatus(
        next
          ? page.items.length
            ? "More stories loaded."
            : "There are more stories to check. Keep browsing."
          : notice
            ? "Refresh to check for more stories."
            : page.has_more === false
              ? "You’ve reached the end of these results."
              : "More stories loaded.",
      );
    } catch (e) {
      if (e instanceof StaleRequest) return;
      setStatus("");
      setExpired(
        e instanceof ApiError && (e.status === 410 || e.status === 422),
      );
      setError(
        e instanceof ApiError && e.status === 422
          ? "These results have changed. Refresh to continue browsing."
          : e instanceof Error
            ? e.message
            : "Could not load more stories. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!cursor && !status && !error && !availabilityNotice) return null;
  const moreAction =
    !expired && cursor ? (
      <button disabled={busy} onClick={loadMore}>
        {busy
          ? "Loading more…"
          : error
            ? "Try loading more again"
            : "Load more"}
      </button>
    ) : null;
  const refreshAction = <button onClick={onRestart}>Refresh stories</button>;
  return (
    <div className="catalog-pagination">
      {error && (
        <Alert actions={expired ? refreshAction : moreAction}>{error}</Alert>
      )}
      {status && (
        <p role="status" aria-live="polite">
          {status}
        </p>
      )}
      {availabilityNotice && (
        <Alert
          tone="notice"
          actions={
            <>
              {!expired && refreshAction}
              {!error && moreAction}
            </>
          }
        >
          {availabilityNotice}
        </Alert>
      )}
      {!error && !availabilityNotice && moreAction}
    </div>
  );
}
