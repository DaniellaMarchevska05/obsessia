import { Alert } from "./Alert";
import { isMangaUpdatesUrl, isMangaUpdatesSource } from "./sourceLinks";
import Markdown, { defaultUrlTransform } from "react-markdown";
import { useEffect, useState, type ComponentProps } from "react";
import { Modal } from "./Modal";
import { useRequests, useOperation } from "./requests";
import { StaleRequest, type Taste } from "./api";
import type { Dispatch, SetStateAction } from "react";
import { type Title, type Entry, type Collection, type User } from "./api";
import { Cover } from "./Cover";
function synopsisUrl(url: string, key: string): string | undefined {
  // Retain react-markdown's sanitization, then restrict links to absolute web
  // URLs. Image sources never reach the DOM, even inside a closed disclosure.
  const safe = defaultUrlTransform(url);
  if (key !== "href" || !/^https?:\/\//i.test(safe) || isMangaUpdatesUrl(safe))
    return undefined;
  try {
    const parsed = new URL(safe);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? safe
      : undefined;
  } catch {
    return undefined;
  }
}
function TitleEditor({
  setAuth,
  selected,
  setSelected,
  user,
  entries,
  collections,
  setNotice,
  setReload,
  loading,
}: {
  setAuth: Dispatch<SetStateAction<boolean>>;
  selected: Title;
  setSelected: Dispatch<SetStateAction<Title | null>>;
  user: User | null;
  entries: Entry[];
  collections: Collection[];
  setNotice: Dispatch<SetStateAction<string>>;
  setReload: Dispatch<SetStateAction<number>>;
  loading: boolean;
}) {
  const request = useRequests();
  const { run, error, busy, retry, clearError, canRetry } = useOperation();
  return (
    <>
      <button
        className="close"
        aria-label="Close title"
        onClick={() => setSelected(null)}
      >
        ×
      </button>
      <div className="detail">
        <Cover title={selected} />
        <div>
          <small>
            {selected.kind} ·{" "}
            {(
              {
                safe: "No mature content flagged",
                suggestive: "Suggestive content",
                erotica: "Adult sexual content",
                explicit: "Explicit adult content",
                unknown: "Content rating not confirmed",
              } as Record<string, string>
            )[selected.content_rating] || "Content rating not confirmed"}
          </small>
          <h2 id="title-title">{selected.title}</h2>
          <p>{selected.genres.join(" · ")}</p>
          {selected.sources
            .filter((s) => !isMangaUpdatesSource(s))
            .map((s, i) => (
              <p key={i}>
                <a
                  href={/^https?:/.test(s.url) ? s.url : undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {s.provider}
                </a>
              </p>
            ))}
        </div>
      </div>
      {selected.alternative_titles?.length ? (
        <details className="other-titles">
          <summary>Other titles</summary>
          <ul>
            {selected.alternative_titles.map((title, index) => (
              <li key={index}>{title}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <details className="synopsis">
        <summary>
          Synopsis <small>May contain spoilers</small>
        </summary>
        <div className="synopsis-content">
          <Markdown
            skipHtml
            urlTransform={synopsisUrl}
            components={{
              a: ({ href, children }) =>
                href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                ) : (
                  <span>{children}</span>
                ),
              img: ({ alt }) => (alt ? <span>{alt}</span> : null),
            }}
          >
            {selected.description?.trim()
              ? selected.description
              : "No synopsis available."}
          </Markdown>
        </div>
      </details>
      {error && (
        <Alert
          actions={
            canRetry ? (
              <button type="button" onClick={retry}>
                Try again
              </button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      )}
      {user ? (
        <>
          <form
            className="entryform"
            onChange={clearError}
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              run(async () => {
                await request(
                  "/library/" + encodeURIComponent(selected.id),
                  "PUT",
                  {
                    status: d.get("status"),
                    progress: Number(d.get("progress")),
                    rating: d.get("rating") ? Number(d.get("rating")) : null,
                    favorite: d.get("favorite") === "on",
                  },
                );
                setNotice("Reading saved.");
                setSelected(null);
                setReload((x) => x + 1);
              });
            }}
          >
            <label>
              Reading status
              <select
                name="status"
                defaultValue={
                  entries.find((e) => e.title.id === selected.id)?.status ||
                  "wishlist"
                }
              >
                {["wishlist", "reading", "completed", "on_hold", "dropped"].map(
                  (s) => (
                    <option key={s} value={s}>
                      {s === "on_hold"
                        ? "On hold"
                        : s[0].toUpperCase() + s.slice(1)}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              <span id="reading-progress-label">Chapters read</span>
              <input
                aria-labelledby="reading-progress-label"
                aria-describedby="reading-progress-hint"
                name="progress"
                type="number"
                min="0"
                defaultValue={
                  entries.find((e) => e.title.id === selected.id)?.progress || 0
                }
              />
              <small id="reading-progress-hint">
                Your personal progress. Obsessia does not host chapters.
              </small>
            </label>
            <label>
              Rating / 10
              <input
                name="rating"
                type="number"
                min="1"
                max="10"
                defaultValue={
                  entries.find((e) => e.title.id === selected.id)?.rating || ""
                }
              />
            </label>
            <label>
              <input
                name="favorite"
                type="checkbox"
                defaultChecked={
                  entries.find((e) => e.title.id === selected.id)?.favorite
                }
              />
              Favorite
            </label>
            <div className="form-actions">
              <button className="primary" disabled={loading || busy}>
                Save reading
              </button>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    await request(
                      "/library/" + encodeURIComponent(selected.id),
                      "DELETE",
                    );
                    setSelected(null);
                    setReload((x) => x + 1);
                  })
                }
              >
                Remove from library
              </button>
            </div>
          </form>
          <div className="title-collection">
            <label>
              Add to collection
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value)
                    run(async () => {
                      await request(
                        `/collections/${e.target.value}/titles/${encodeURIComponent(selected.id)}`,
                        "PUT",
                      );
                      setNotice("Added to collection.");
                      setSelected(null);
                    });
                }}
              >
                <option value="">Choose a shelf</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="tabs">
              {["like", "dislike", "not_interested"].map((signal) => (
                <button
                  key={signal}
                  onClick={() =>
                    run(async () => {
                      await request("/feedback", "POST", {
                        title_id: selected.id,
                        signal,
                      });
                      setNotice("Feedback saved.");
                      setSelected(null);
                    })
                  }
                >
                  {signal.replaceAll("_", " ")}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <button
          className="primary"
          onClick={() => {
            setSelected(null);
            setAuth(true);
          }}
        >
          Sign in to save this story
        </button>
      )}
    </>
  );
}

type Props = Omit<
  ComponentProps<typeof TitleEditor>,
  "entries" | "collections"
> & { taste: Taste };
export function TitleDialog(props: Props) {
  const request = useRequests();
  const [data, setData] = useState<{
      title: Title;
      entries: Entry[];
      collections: Collection[];
    } | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    const load = async () => {
      const title = await request<Title>(
        "/catalog/" +
          encodeURIComponent(props.selected.id) +
          "?" +
          new URLSearchParams({
            allow_unknown: String(props.taste.allow_unknown),
            allow_adult: String(props.taste.allow_adult),
          }),
      );
      if (title.id !== props.selected.id)
        throw Error("We could not load this story. Please try again.");
      const [library, collections] = props.user
        ? await Promise.all([request("/library"), request("/collections")])
        : [{ items: [] }, { items: [] }];
      if (active)
        setData({
          title,
          entries: library.items,
          collections: collections.items,
        });
    };
    load().catch((e) => {
      if (active && !(e instanceof StaleRequest)) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [retry]);
  return (
    <Modal
      className="title-dialog"
      labelledBy="title-title"
      onClose={() => props.setSelected(null)}
    >
      {data ? (
        <TitleEditor
          {...props}
          selected={data.title}
          entries={data.entries}
          collections={data.collections}
        />
      ) : (
        <>
          <button
            className="close"
            aria-label="Close title"
            onClick={() => props.setSelected(null)}
          >
            ×
          </button>
          <h2 id="title-title">Story details</h2>
          {error ? (
            <Alert
              actions={
                <button onClick={() => setRetry((x) => x + 1)}>
                  Retry details
                </button>
              }
            >
              {error}
            </Alert>
          ) : (
            <p role="status">Loading title and saved reading…</p>
          )}
        </>
      )}
    </Modal>
  );
}
