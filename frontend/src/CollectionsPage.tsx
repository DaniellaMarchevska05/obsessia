import { Alert } from "./Alert";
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
  const { run, error, busy, retry, clearError, canRetry } = useOperation();
  return (
    <>
      {error && (
        <Alert
          actions={
            canRetry ? <button onClick={retry}>Try again</button> : undefined
          }
        >
          {error}
        </Alert>
      )}
      <form
        className="collection-form"
        onChange={clearError}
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
        <label>
          Collection name
          <input
            name="name"
            aria-label="Collection name"
            placeholder="Name a new collection"
            required
          />
        </label>
        <label>
          Description
          <input
            name="description"
            aria-label="Collection description"
            placeholder="A note about this shelf"
          />
        </label>
        <label className="collection-color">
          Shelf color
          <input
            type="color"
            name="color"
            aria-label="Collection color"
            defaultValue="#b32735"
          />
        </label>
        <button className="primary" disabled={busy}>
          Create shelf
        </button>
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
            className="collection-form"
            onChange={clearError}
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
            <label>
              Collection name
              <input
                aria-label="Rename collection"
                name="name"
                defaultValue={c.name}
                required
              />
            </label>
            <label>
              Description
              <input
                aria-label="Edit description"
                name="description"
                defaultValue={c.description}
              />
            </label>
            <label className="collection-color">
              Shelf color
              <input
                type="color"
                name="color"
                aria-label="Edit collection color"
                defaultValue={c.color}
              />
            </label>
            <div className="form-actions">
              <button className="primary" disabled={busy}>
                Save changes
              </button>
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
            </div>
          </form>
          {!c.titles?.length ? (
            <p>
              Open a title and add it to this collection to start your shelf.
            </p>
          ) : (
            <div className="grid">
              {(c.titles || []).map((t) => (
                <div className="collection-item" key={t.id}>
                  {cards([t])}
                  <button
                    className="remove-title"
                    aria-label={`Remove from shelf: ${t.title}`}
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
                    Remove from shelf
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}
