import type { Dispatch, SetStateAction } from "react";
import { api, type Title, type Entry, type Collection, type User } from "./api";
import { Cover } from "./Cover";
type Run = (fn: () => Promise<void>) => Promise<void>;
export function TitleDialog({
  setAuth,
  selected,
  setSelected,
  user,
  entries,
  collections,
  run,
  setNotice,
  setReload,
  error,
  loading,
}: {
  setAuth: Dispatch<SetStateAction<boolean>>;
  selected: Title;
  setSelected: Dispatch<SetStateAction<Title | null>>;
  user: User | null;
  entries: Entry[];
  collections: Collection[];
  run: Run;
  setNotice: Dispatch<SetStateAction<string>>;
  setReload: Dispatch<SetStateAction<number>>;
  error: string;
  loading: boolean;
}) {
  return (
    <dialog open aria-modal="true" aria-labelledby="title-title">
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
            {selected.kind} · {selected.content_rating}
          </small>
          <h2 id="title-title">{selected.title}</h2>
          <p>{selected.genres.join(" · ")}</p>
          <details>
            <summary>Read synopsis (may contain spoilers)</summary>
            <p>{selected.description || "No synopsis available."}</p>
          </details>
          {selected.sources.map((s, i) => (
            <p key={i}>
              <a
                href={/^https?:/.test(s.url) ? s.url : undefined}
                target="_blank"
                rel="noreferrer"
              >
                {s.attribution || s.provider} ↗
              </a>
            </p>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {user ? (
        <>
          <form
            key={
              selected.id +
              JSON.stringify(entries.find((e) => e.title.id === selected.id))
            }
            className="entryform"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              run(async () => {
                await api(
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
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              Chapter
              <input
                name="progress"
                type="number"
                min="0"
                defaultValue={
                  entries.find((e) => e.title.id === selected.id)?.progress || 0
                }
              />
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
            <button className="primary" disabled={loading}>
              Save reading
            </button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await api(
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
          </form>
          <label>
            Add to collection
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value)
                  run(async () => {
                    await api(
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
                    await api("/feedback", "POST", {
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
    </dialog>
  );
}
