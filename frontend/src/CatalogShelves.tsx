import { catalogNotice } from "./readerNotices";
import { useEffect, useState } from "react";
import { useRequests } from "./requests";
import { StaleRequest, type Title, type Taste } from "./api";
import { StoryGrid } from "./StoryGrid";
type Props = {
  taste: Taste;
  onSelect: (title: Title) => void;
  onView: (shelf: string) => void;
  onControls: () => void;
};
function Shelf({
  name,
  shelf,
  ...props
}: Props & { name: string; shelf: string }) {
  const request = useRequests();
  const [items, setItems] = useState<Title[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [reload, setReload] = useState(0),
    [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setNotice(null);
    request(
      "/catalog?" +
        new URLSearchParams({
          shelf,
          limit: "24",
          allow_unknown: String(props.taste.allow_unknown),
          allow_adult: String(props.taste.allow_adult),
        }),
    )
      .then((result) => {
        if (active) {
          setItems(result.items);
          setNotice(catalogNotice(result.warnings, result.items.length > 0));
        }
      })
      .catch((e) => {
        if (active && !(e instanceof StaleRequest)) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);
  const visible = items;
  return (
    <section className="shelf" aria-label={name}>
      <div className="sectiontitle">
        <h2>{name}</h2>
        <button onClick={() => props.onView(shelf)}>
          View all <span className="sr-only">{name}</span>
        </button>
      </div>
      {loading ? (
        <div className="shelf-loading" role="status">
          Loading {name.toLowerCase()}…
        </div>
      ) : error ? (
        <p role="alert">
          {error}{" "}
          <button onClick={() => setReload((x) => x + 1)}>Retry {name}</button>
        </p>
      ) : visible.length ? (
        <div className="shelf-track">
          <StoryGrid
            titles={visible.slice(0, 7)}
            recommendations={[]}
            onSelect={props.onSelect}
          />
        </div>
      ) : !notice ? (
        <p className="shelf-empty">
          No stories on this shelf yet{" "}
          <button onClick={props.onControls}>Review content controls</button>
        </p>
      ) : null}
      {!loading && notice && (
        <p role="status">
          {notice}{" "}
          <button onClick={() => setReload((x) => x + 1)}>
            Try loading {name} again
          </button>
        </p>
      )}
    </section>
  );
}
export const editorialShelves = [
  { id: "shoujo", name: "Shoujo essentials" },
  { id: "bl", name: "Popular BL" },
  { id: "historical-romance", name: "Historical romance favorites" },
  { id: "josei-romance", name: "Josei romance" },
  { id: "fantasy-adventure", name: "Fantasy & adventure" },
];
export function CatalogShelves(props: Props) {
  return (
    <>
      {editorialShelves.map((s) => (
        <Shelf key={s.id} {...props} name={s.name} shelf={s.id} />
      ))}
    </>
  );
}
