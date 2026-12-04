import { TitleDialog } from "./TitleDialog";
import { AuthDialog } from "./AuthDialog";
import { LibraryPage } from "./LibraryPage";
import { CollectionsPage } from "./CollectionsPage";
import { TastePage } from "./TastePage";
import { Cover } from "./Cover";
import { ReadingDNA } from "./ReadingDNA";
import { StoryGrid, type Recommendation } from "./StoryGrid";
import { useEffect, useState } from "react";
import {
  api,
  defaultTaste,
  type Title,
  type Taste,
  type Entry,
  type Collection,
} from "./api";
import "./style.css";
const pages = [
  "Explore",
  "Find a story",
  "My library",
  "Collections",
  "Your taste",
  "Reading DNA",
];
function App() {
  const [page, setPage] = useState("Explore"),
    [user, setUser] = useState<any>(null),
    [auth, setAuth] = useState(false),
    [register, setRegister] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(false),
    [titles, setTitles] = useState<Title[]>([]),
    [category, setCategory] = useState("all"),
    [gems, setGems] = useState(false),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [taste, setTaste] = useState<Taste>(defaultTaste),
    [controls, setControls] = useState(false),
    [warnings, setWarnings] = useState<string[]>([]),
    [selected, setSelected] = useState<Title | null>(null),
    [entries, setEntries] = useState<Entry[]>([]),
    [collections, setCollections] = useState<Collection[]>([]),
    [dna, setDna] = useState<any>(null),
    [mode, setMode] = useState("conversation"),
    [thread, setThread] = useState<string>(),
    [messages, setMessages] = useState<{ role: string; text: string }[]>([]),
    [recommendations, setRecommendations] = useState<Recommendation[]>([]),
    [view, setView] = useState("browse"),
    [legal, setLegal] = useState<string | null>(null),
    [caps, setCaps] = useState<any>(null),
    [reload, setReload] = useState(0);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Something went wrong");
  const run = async (fn: () => Promise<void>) => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    api("/auth/me")
      .then((x) => setUser(x.user))
      .catch(() => {});
    api("/capabilities")
      .then(setCaps)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (user) api<Taste>("/taste").then(setTaste).catch(fail);
    else setTaste(defaultTaste);
  }, [user]);
  useEffect(() => {
    let active = true;
    setError("");
    setLoading(true);
    let path =
      page === "Explore"
        ? `/${view === "for-you" ? "recommendations" : "catalog"}?${new URLSearchParams({ query: search, category, hidden_gems: String(gems), allow_unknown: String(taste.allow_unknown), allow_adult: String(taste.allow_adult), limit: "24" })}`
        : page === "My library"
          ? "/library"
          : page === "Collections"
            ? "/collections"
            : page === "Reading DNA"
              ? "/dna"
              : null;
    if (!path || (!user && page !== "Explore")) {
      setLoading(false);
      return;
    }
    api(path)
      .then((x) => {
        if (!active) return;
        if (page === "Explore") {
          setTitles(
            view === "for-you"
              ? x.items.map((r: Recommendation) => r.title)
              : x.items,
          );
          setRecommendations(view === "for-you" ? x.items : []);
          setWarnings(x.warnings || []);
        }
        if (page === "My library") setEntries(x.items);
        if (page === "Collections") setCollections(x.items);
        if (page === "Reading DNA") setDna(x);
      })
      .catch((e) => {
        if (active) fail(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    page,
    search,
    category,
    gems,
    taste.allow_unknown,
    taste.allow_adult,
    user,
    reload,
    view,
  ]);
  useEffect(() => {
    if (!selected) return;
    api("/collections")
      .then((x) => setCollections(x.items))
      .catch(() => {});
    api("/library")
      .then((x) => setEntries(x.items))
      .catch(() => {});
  }, [selected]);
  useEffect(() => {
    const dialog = document.querySelector("dialog");
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement;
    const nodes = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button,input,textarea,select,a[href]",
        ),
      ).filter((n) => !n.hasAttribute("disabled"));
    nodes()[0]?.focus();
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAuth(false);
        setSelected(null);
        setLegal(null);
      }
      if (e.key === "Tab") {
        const n = nodes();
        if (e.shiftKey && document.activeElement === n[0]) {
          e.preventDefault();
          n[n.length - 1]?.focus();
        } else if (!e.shiftKey && document.activeElement === n[n.length - 1]) {
          e.preventDefault();
          n[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [auth, selected, legal]);
  const navigate = (p: string) => {
    setPage(p);
    setError("");
    setNotice("");
    setSelected(null);
  };
  const protectedPage = !user && !["Explore", "Find a story"].includes(page);
  const cards = (list: Title[]) => (
    <StoryGrid
      titles={list}
      recommendations={recommendations}
      onSelect={setSelected}
    />
  );
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="#" onClick={() => navigate("Explore")}>
          obsessia<span>THE READING ROOM</span>
        </a>
        <nav aria-label="Main navigation">
          {pages.map((p, i) => (
            <button
              key={p}
              aria-current={page === p ? "page" : undefined}
              onClick={() => navigate(p)}
            >
              <span className="navindex">0{i + 1}</span>
              {p}
            </button>
          ))}
        </nav>
        <div className="sidefoot">
          <p>
            A little more
            <br />
            obsessed with stories.
          </p>
          <button
            onClick={() =>
              user
                ? run(async () => {
                    await api("/auth/logout", "POST");
                    setUser(null);
                    setEntries([]);
                    setCollections([]);
                    setMessages([]);
                    setThread(undefined);
                  })
                : setAuth(true)
            }
          >
            {user ? "Sign out" : "Enter your reading room"} ↗
          </button>
        </div>
      </aside>
      <main id="main" className={page === "Explore" ? "explore" : undefined}>
        <header className="topbar">
          <span>Manga. Manhwa. Manhua.</span>
          <button onClick={() => setAuth(true)}>
            {user?.display_name || user?.email || "Sign in"} ↗
          </button>
        </header>
        <div className="pagehead">
          <span className="eyebrow">YOUR NEXT CHAPTER</span>
          <h1>
            {page === "Explore" ? (
              <>
                <em>One more chapter.</em>
              </>
            ) : (
              page
            )}
          </h1>
          <p>
            {page === "Explore"
              ? "Follow a feeling. Find your next obsession. Make yourself at home."
              : page === "Find a story"
                ? "A mood, a half remembered scene, a story you can’t quite name."
                : page === "My library"
                  ? "The stories you’re living in, and the ones waiting for you."
                  : page === "Collections"
                    ? "Put stories in conversation. Curate a shelf of your own."
                    : page === "Your taste"
                      ? "The details that make a story feel like yours."
                      : "A portrait drawn from your reading, never a guess about you."}
          </p>
        </div>
        {error && (
          <div role="alert" className="message error">
            {error}
            <button onClick={() => setReload((x) => x + 1)}>Retry</button>
          </div>
        )}
        {notice && (
          <p role="status" className="message">
            {notice}
          </p>
        )}
        {protectedPage ? (
          <section className="empty">
            <span className="ornament">O.</span>
            <h2>A room of your own.</h2>
            <p>Sign in to save your reading life across visits.</p>
            <button className="primary" onClick={() => setAuth(true)}>
              Sign in or create account
            </button>
          </section>
        ) : (
          <>
            {page === "Explore" && (
              <>
                <div className="tabs">
                  <button
                    aria-pressed={view === "browse"}
                    onClick={() => setView("browse")}
                  >
                    Browse
                  </button>
                  <button
                    aria-pressed={view === "for-you"}
                    onClick={() => setView("for-you")}
                  >
                    For you
                  </button>
                </div>
                {view === "for-you" && (
                  <p>
                    {user
                      ? "Recommendations shaped by your saved taste."
                      : "Sign in to personalize recommendations. These use default content preferences."}
                  </p>
                )}
                <form
                  className="search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setView("browse");
                    setSearch(query);
                  }}
                >
                  <input
                    aria-label="Search titles"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by title…"
                  />
                  <button type="submit">Search ↗</button>
                </form>
                <div className="toolbar">
                  <div className="tabs">
                    {["all", "bl", "manga", "manhwa", "manhua"].map((c) => (
                      <button
                        key={c}
                        aria-pressed={category === c}
                        onClick={() => setCategory(c)}
                      >
                        {c === "all"
                          ? "All stories"
                          : c === "bl"
                            ? "BL"
                            : c[0].toUpperCase() + c.slice(1)}
                      </button>
                    ))}
                  </div>
                  <button aria-pressed={gems} onClick={() => setGems(!gems)}>
                    ◇ Hidden gems
                  </button>
                  <button
                    aria-expanded={controls}
                    onClick={() => setControls(!controls)}
                  >
                    Content controls ⌄
                  </button>
                </div>
                {controls && (
                  <section className="controls">
                    <h3>Your boundaries, your choice.</h3>
                    <p>
                      BL is a category, independent of content ratings. Many
                      provider records have no verified rating.
                    </p>
                    {(["allow_unknown", "allow_adult"] as const).map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={taste[k]}
                          onChange={(e) => {
                            const next = { ...taste, [k]: e.target.checked };
                            if (user)
                              run(async () => {
                                await api("/taste", "PUT", next);
                                setTaste(next);
                              });
                            else setTaste(next);
                          }}
                        />
                        {k === "allow_unknown"
                          ? "Include titles with unknown content ratings"
                          : "Include adult content"}
                      </label>
                    ))}
                  </section>
                )}
                <div className="sectiontitle">
                  <h2>
                    {gems
                      ? "Beyond the well worn shelf"
                      : category === "bl"
                        ? "Boys’ love, in every shade"
                        : "The discovery shelf"}
                  </h2>
                  <span>{titles.length} stories</span>
                </div>
                {warnings.length > 0 && (
                  <details className="catalog-notes">
                    <summary>Catalog notes ({warnings.length})</summary>
                    <ul>
                      {warnings.map((warning, index) => (
                        <li key={index}>{warning}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {!loading && !titles.length && (
                  <section className="empty">
                    <span className="ornament">↗</span>
                    <h2>Leave room for a new story.</h2>
                    <p>
                      {taste.allow_unknown
                        ? "No stories found. Try another search, or return when the catalog is available."
                        : "Unrated stories are tucked away by default. Many catalog titles have no verified content rating; you can choose to include them."}
                    </p>
                    <button onClick={() => setControls(true)}>
                      Review content controls
                    </button>
                  </section>
                )}
                {!loading && cards(titles)}
              </>
            )}
            {page === "Find a story" && (
              <>
                <div className="tabs">
                  {["conversation", "title_finder", "image"].map((m) => (
                    <button
                      aria-pressed={mode === m}
                      key={m}
                      onClick={() => {
                        setMode(m);
                        setThread(undefined);
                      }}
                    >
                      {m === "conversation"
                        ? "Talk it through"
                        : m === "title_finder"
                          ? "Find a forgotten title"
                          : "From an image"}
                    </button>
                  ))}
                </div>
                <section className="conversation">
                  {messages.length ? (
                    messages.map((m, i) => (
                      <p className={"bubble " + m.role} key={i}>
                        <small>{m.role === "you" ? "YOU" : "OBSESSIA"}</small>
                        {m.text}
                      </p>
                    ))
                  ) : (
                    <>
                      <h2>
                        “Something slow burn,
                        <br />
                        with people who feel real.”
                      </h2>
                      <p>
                        Tell us what matters: mood, setting, relationships, and
                        what you’d rather avoid.
                      </p>
                    </>
                  )}
                  {!user ? (
                    <button className="primary" onClick={() => setAuth(true)}>
                      Sign in to discover
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        run(async () => {
                          let result;
                          if (mode === "image") {
                            const file = (
                              form.elements.namedItem(
                                "image",
                              ) as HTMLInputElement
                            ).files?.[0];
                            if (!file) throw Error("Choose an image first.");
                            if (file.size > 5 * 1024 * 1024)
                              throw Error("Choose an image smaller than 5 MB.");
                            const data = new FormData();
                            data.append("image", file);
                            data.append("query", query);
                            result = await api("/identify-image", "POST", data);
                          } else
                            result = await api("/discover", "POST", {
                              query,
                              mode,
                              thread_id: thread,
                            });
                          setMessages((m) => [
                            ...m,
                            { role: "you", text: query || "Image submitted" },
                            { role: "assistant", text: result.message },
                            ...(result.warnings || []).map((text: string) => ({
                              role: "assistant",
                              text,
                            })),
                          ]);
                          setThread(result.thread_id);
                          setTitles(result.items.map((r: any) => r.title));
                          setRecommendations(result.items);
                          setQuery("");
                        });
                      }}
                    >
                      {mode === "image" && (
                        <>
                          <div
                            className="capabilities"
                            aria-label="Image capabilities"
                          >
                            <p>
                              Text recognition (OCR):{" "}
                              {caps?.ocr === true
                                ? "Available. Visible text can help find a title."
                                : caps?.ocr === false
                                  ? "Unavailable on this server."
                                  : "Status unavailable; checked when you submit."}
                            </p>
                            <p>
                              Visual identification:{" "}
                              {caps?.vision === true
                                ? "Available. Visual clues can help search the catalog."
                                : caps?.vision === false
                                  ? "Unavailable on this server."
                                  : "Status unavailable; checked when you submit."}
                            </p>
                            <p>
                              Neither method guarantees a match. Results explain
                              which evidence was found.
                            </p>
                          </div>
                          <label>
                            Image (maximum 5 MB)
                            <input
                              name="image"
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              required
                            />
                          </label>
                        </>
                      )}
                      <label>
                        Your story clues
                        <textarea
                          required={mode !== "image"}
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="What are you looking for?"
                        />
                      </label>
                      <button disabled={loading} className="primary">
                        {loading ? "Thinking…" : "Find my next chapter ↗"}
                      </button>
                    </form>
                  )}
                </section>
                {messages.length > 0 && cards(titles)}
              </>
            )}
            {page === "My library" && (
              <LibraryPage
                entries={entries}
                loading={loading}
                navigate={navigate}
                setSelected={setSelected}
              />
            )}
            {page === "Collections" && (
              <CollectionsPage
                collections={collections}
                run={run}
                setReload={setReload}
                loading={loading}
                cards={cards}
              />
            )}
            {page === "Your taste" && (
              <TastePage
                taste={taste}
                setTaste={setTaste}
                run={run}
                setNotice={setNotice}
                loading={loading}
              />
            )}
            {page === "Reading DNA" && dna && <ReadingDNA dna={dna} />}
          </>
        )}
        {loading && (
          <div className="skeletons" role="status" aria-label="Loading">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
        <footer>
          <button onClick={() => setLegal("Privacy")}>Privacy</button>
          <button onClick={() => setLegal("Terms")}>Terms</button>Obsessia · A
          place for your next obsession.
          <span>
            Catalog and covers supplied by their attributed providers.
          </span>
        </footer>
      </main>
      {legal && (
        <dialog open aria-modal="true">
          <button
            className="close"
            aria-label="Close policy"
            onClick={() => setLegal(null)}
          >
            ×
          </button>
          <h2>{legal}</h2>
          <p>
            {legal === "Privacy"
              ? "Your account, saved reading, preferences, and discovery conversations are stored by this service. Images are sent for identification only when you submit them. Covers load from external providers, which receive normal browser requests. Never include sensitive personal information in discovery prompts."
              : "Obsessia helps you discover and organize reading. Catalog metadata and covers belong to their respective providers and rights holders; source links appear in title details. Recommendations are suggestions, not guarantees. Content ratings may be missing or incomplete."}
          </p>
        </dialog>
      )}
      {auth && (
        <AuthDialog
          register={register}
          setRegister={setRegister}
          run={run}
          setUser={setUser}
          setAuth={setAuth}
          error={error}
          loading={loading}
        />
      )}
      {selected && (
        <TitleDialog
          setAuth={setAuth}
          selected={selected}
          setSelected={setSelected}
          user={user}
          entries={entries}
          collections={collections}
          run={run}
          setNotice={setNotice}
          setReload={setReload}
          error={error}
          loading={loading}
        />
      )}
    </>
  );
}
export default App;
