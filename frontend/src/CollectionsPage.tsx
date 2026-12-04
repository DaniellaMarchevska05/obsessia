import { useRequests, useOperation } from "./requests";
import type { Dispatch, SetStateAction, ReactNode } from "react";
import type { Collection, Title } from "./api";
export function CollectionsPage({
  collections,
  setReload,
  loading,
  cards,
}: {
  collections: Collection[];
  setReload: Dispatch<SetStateAction<number>>;
  loading: boolean;
  cards: (titles: Title[]) => ReactNode;
}) {
  const request = useRequests();
  const { run, error, busy, retry } = useOperation();
  return (
    <>
      {error && (
        <p role="alert">
          {error}
          <button onClick={retry}>Retry operation</button>
        </p>
      )}
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const data = new FormData(f);
          run(async () => {
            await request("/collections", "POST", {
              name: data.get("name"),
              description: data.get("description"),
              color: data.get("color"),
            });
            f.reset();
            setReload((x) => x + 1);
          });
        }}
      >
        <input
          name="name"
          aria-label="Collection name"
          placeholder="Name a new collection"
          required
        />
        <input
          name="description"
          aria-label="Collection description"
          placeholder="A note about this shelf"
        />
        <input
          type="color"
          name="color"
          aria-label="Collection color"
          defaultValue="#702d49"
        />
        <button>Create shelf ↗</button>
      </form>
      {!collections.length && !loading && (
        <section className="empty">
          <h2>A shelf for every feeling.</h2>
          <p>Create a collection, then add stories from their title details.</p>
        </section>
      )}
      {collections.map((c) => (
        <section
          className="collection"
          key={c.id}
          style={{ borderColor: c.color }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              run(async () => {
                await request("/collections/" + c.id, "PATCH", {
                  name: d.get("name"),
                  description: d.get("description"),
                  color: d.get("color"),
                });
                setReload((x) => x + 1);
              });
            }}
          >
            <input
              aria-label="Rename collection"
              name="name"
              defaultValue={c.name}
              required
            />
            <input
              aria-label="Edit description"
              name="description"
              defaultValue={c.description}
            />
            <label className="collection-color">
              Shelf color
              <input
                type="color"
                name="color"
                aria-label="Edit collection color"
                defaultValue={c.color}
              />
            </label>
            <button>Save changes</button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await request("/collections/" + c.id, "DELETE");
                  setReload((x) => x + 1);
                })
              }
            >
              Delete shelf
            </button>
          </form>
          {cards(c.titles || [])}
          {(c.titles || []).map((t) => (
            <button
              key={t.id}
              onClick={() =>
                run(async () => {
                  await request(
                    `/collections/${c.id}/titles/${encodeURIComponent(t.id)}`,
                    "DELETE",
                  );
                  setReload((x) => x + 1);
                })
              }
            >
              Remove {t.title}
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
