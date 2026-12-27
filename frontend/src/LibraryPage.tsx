import { useState, type Dispatch, type SetStateAction } from "react";
import type { Title, Entry } from "./api";
import { Cover } from "./Cover";
export function LibraryPage({
  entries,
  loading,
  navigate,
  setSelected,
}: {
  entries: Entry[];
  loading: boolean;
  navigate: (page: string) => void;
  setSelected: Dispatch<SetStateAction<Title | null>>;
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const filters = [
    "all",
    "reading",
    "wishlist",
    "completed",
    "on_hold",
    "dropped",
    "favorites",
  ];
  const matchesFilter = (entry: Entry, value: string) =>
    value === "all" ||
    (value === "favorites" ? entry.favorite : entry.status === value);
  const visible = entries.filter(
    (entry) =>
      matchesFilter(entry, filter) &&
      [entry.title.title, ...(entry.title.alternative_titles || [])].some(
        (name) =>
          name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      ),
  );
  return (
    <>
      {entries.length > 0 && (
        <section className="library-controls" aria-label="Filter your library">
          <label>
            Search your library
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search saved titles"
            />
          </label>
          <div className="tabs" aria-label="Reading status filters">
            {filters.map((value) => (
              <button
                key={value}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === "all" ? "All stories" : value.replaceAll("_", " ")}{" "}
                <span>
                  (
                  {
                    entries.filter((entry) => matchesFilter(entry, value))
                      .length
                  }
                  )
                </span>
              </button>
            ))}
          </div>
          <p role="status">
            {visible.length} {visible.length === 1 ? "story" : "stories"} on
            this shelf
          </p>
        </section>
      )}
      {entries.length > 0 && visible.length === 0 && !loading && (
        <section className="empty">
          <h2>No stories on this shelf yet.</h2>
          <p>Try another reading status or a different title.</p>
          <button
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
          >
            Clear filters
          </button>
        </section>
      )}
      {!entries.length && !loading && (
        <section className="empty">
          <h2>Your first chapter starts here.</h2>
          <p>Open any title to add it to your reading list or wishlist.</p>
          <button onClick={() => navigate("Explore")}>Explore stories</button>
        </section>
      )}
      {visible.map((e) => (
        <section className="libraryrow" key={e.title.id}>
          <button
            aria-label={`Open ${e.title.title}`}
            onClick={() => setSelected(e.title)}
          >
            <Cover title={e.title} />
          </button>
          <div>
            <h2>{e.title.title}</h2>
            <p>
              {e.status.replace("_", " ")} · {e.progress} chapters read ·{" "}
              {e.rating ? `${e.rating}/10` : "Unrated"}{" "}
              {e.favorite ? "· Favorite" : ""}
            </p>
            <button onClick={() => setSelected(e.title)}>Update reading</button>
          </div>
        </section>
      ))}
    </>
  );
}
