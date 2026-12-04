import { useEffect, useState } from "react";
import { useRequests } from "./requests";
import { StaleRequest, type Title, type Taste } from "./api";
import { StoryGrid } from "./StoryGrid";
type Props = {
  recentIds: string[];
  taste: Taste;
  onSelect: (title: Title) => void;
  onView: (category: string, gems: boolean) => void;
  onControls: () => void;
};
function Shelf({
  name,
  category,
  gems,
  ...props
}: Props & { name: string; category: string; gems: boolean }) {
  const request = useRequests();
  const [items, setItems] = useState<Title[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [reload, setReload] = useState(0),
    [notes, setNotes] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request(
      "/catalog?" +
        new URLSearchParams({
          category,
          hidden_gems: String(gems),
          limit: "24",
          allow_unknown: String(props.taste.allow_unknown),
          allow_adult: String(props.taste.allow_adult),
        }),
    )
      .then((result) => {
        if (active) {
          setItems(result.items);
          setNotes(result.warnings || []);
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
  const visible = gems
    ? items.filter((title) => !props.recentIds.includes(title.id))
    : items;
  return (
    <section className="shelf" aria-label={name}>
      <div className="sectiontitle">
        <h2>{name}</h2>
        <button onClick={() => props.onView(category, gems)}>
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
      ) : (
        <p className="shelf-empty">
          {gems && items.length
            ? "No additional hidden gems available under your current preferences."
            : "No eligible titles available."}{" "}
          <button onClick={props.onControls}>Review content controls</button>
        </p>
      )}
      {notes.length > 0 && (
        <details className="catalog-notes">
          <summary>{name} catalog notes</summary>
          {notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </details>
      )}
    </section>
  );
}
export function CatalogShelves(props: Props) {
  return (
    <>
      <Shelf {...props} name="Boys’ love" category="bl" gems={false} />
      <Shelf {...props} name="Hidden gems" category="all" gems />
    </>
  );
}
