import type { Dispatch, SetStateAction, ReactNode } from "react";
import {
  api,
  type Taste,
  type Collection,
  type Title,
  type Entry,
} from "./api";
import { Cover } from "./Cover";
type Run = (fn: () => Promise<void>) => Promise<void>;
export function CollectionsPage({
  collections,
  run,
  setReload,
  loading,
  cards,
}: {
  collections: Collection[];
  run: Run;
  setReload: Dispatch<SetStateAction<number>>;
  loading: boolean;
  cards: (titles: Title[]) => ReactNode;
}) {
  return (
    <>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const data = new FormData(f);
          run(async () => {
            await api("/collections", "POST", {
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
                await api("/collections/" + c.id, "PATCH", {
                  name: d.get("name"),
                  description: d.get("description"),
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
            <button>Save changes</button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await api("/collections/" + c.id, "DELETE");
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
                  await api(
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
