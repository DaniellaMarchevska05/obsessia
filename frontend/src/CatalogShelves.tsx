import { Alert } from "./Alert";
import { catalogNotice } from "./readerNotices";
import { useEffect, useState, useRef } from "react";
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
  const track = useRef<HTMLDivElement>(null);
  const [canPrevious, setCanPrevious] = useState(false);
  const [canNext, setCanNext] = useState(false);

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
  }, [reload, shelf, props.taste.allow_unknown, props.taste.allow_adult]);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const update = () => {
      setCanPrevious(element.scrollLeft > 2);
      setCanNext(
        element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, [items, loading]);
  const scrollShelf = (direction: number) => {
    const element = track.current;
    if (element)
      element.scrollBy({
        left: direction * element.clientWidth * 0.85,
        behavior: "auto",
      });
  };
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
        <Alert
          actions={
            <button onClick={() => setReload((x) => x + 1)}>
              Retry {name}
            </button>
          }
        >
          {error}
        </Alert>
      ) : visible.length ? (
        <div className="shelf-row">
          <button
            className="shelf-arrow"
            aria-label={`Previous ${name} stories`}
            disabled={!canPrevious}
            onClick={() => scrollShelf(-1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="m14 6-6 6 6 6" />
            </svg>
          </button>
          <div
            ref={track}
            className="shelf-track"
            tabIndex={0}
            role="group"
            aria-label={`${name} stories`}
          >
            <StoryGrid
              titles={visible}
              recommendations={[]}
              onSelect={props.onSelect}
            />
          </div>
          <button
            className="shelf-arrow"
            aria-label={`Next ${name} stories`}
            disabled={!canNext}
            onClick={() => scrollShelf(1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="m10 6 6 6-6 6" />
            </svg>
          </button>
        </div>
      ) : !notice ? (
        <p className="shelf-empty">
          No stories on this shelf yet{" "}
          <button onClick={props.onControls}>Review content controls</button>
        </p>
      ) : null}
      {!loading && notice && (
        <Alert
          tone="notice"
          actions={
            <button onClick={() => setReload((x) => x + 1)}>
              Try loading {name} again
            </button>
          }
        >
          {notice}
        </Alert>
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
