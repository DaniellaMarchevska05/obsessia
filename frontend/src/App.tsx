import {
  useBrowserRoute,
  readRoute,
  pageNames as pages,
  categories,
  shelfIds,
  type PageName,
} from "./navigation";
import { Alert } from "./Alert";
import { CatalogPagination } from "./CatalogPagination";
import { catalogNotice } from "./readerNotices";
import { CatalogShelves, editorialShelves } from "./CatalogShelves";
import { DiscoveryPage } from "./DiscoveryPage";
import { Modal } from "./Modal";
import {
  invalidateSession,
  StaleRequest,
  ApiError,
  sessionVersion,
} from "./api";
import { useOperation } from "./requests";
import { TitleDialog } from "./TitleDialog";
import { UsernameDialog } from "./UsernameDialog";
import { AuthDialog } from "./AuthDialog";
import { LibraryPage } from "./LibraryPage";
import { CollectionsPage } from "./CollectionsPage";
import { TastePage } from "./TastePage";
import { Cover } from "./Cover";
import { ReadingDNA } from "./ReadingDNA";
import { StoryGrid, type Recommendation } from "./StoryGrid";
import { useEffect, useState, useRef } from "react";
import {
  api,
  defaultTaste,
  type Title,
  type Taste,
  type Entry,
  type Collection,
} from "./api";
import "./style.css";
function App() {
  const [route, setRoute] = useBrowserRoute();
  const { page, mode, shelf, category, gems, search, view } = route;
  const [user, setUser] = useState<any>(null),
    [authReady, setAuthReady] = useState(false),
    [bootstrapError, setBootstrapError] = useState(""),
    [bootstrapReload, setBootstrapReload] = useState(0),
    [tasteOwner, setTasteOwner] = useState<string | null>(null),
    [auth, setAuth] = useState(false),
    [register, setRegister] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(false),
    [titles, setTitles] = useState<Title[]>([]),
    [catalogOwner, setCatalogOwner] = useState(""),
    [catalogPage, setCatalogPage] = useState<{
      items: Title[];
      has_more?: boolean;
      next_cursor?: string | null;
    }>({ items: [] }),
    [query, setQuery] = useState(search),
    [taste, setTaste] = useState<Taste>(defaultTaste),
    [controls, setControls] = useState(false),
    [tasteReady, setTasteReady] = useState(false),
    [tasteError, setTasteError] = useState(""),
    [tasteReload, setTasteReload] = useState(0),
    [catalogMessage, setCatalogMessage] = useState<string | null>(null),
    [selected, setSelected] = useState<Title | null>(null),
    [entries, setEntries] = useState<Entry[]>([]),
    [collections, setCollections] = useState<Collection[]>([]),
    [dna, setDna] = useState<any>(null),
    [privateOwners, setPrivateOwners] = useState({
      library: "",
      collections: "",
      dna: "",
    }),
    [recommendations, setRecommendations] = useState<Recommendation[]>([]),
    [legal, setLegal] = useState<string | null>(null),
    [caps, setCaps] = useState<any>(null),
    [reload, setReload] = useState(0);
  const {
    run: operate,
    busy: mutating,
    error: mutationError,
    retry: retryMutation,
  } = useOperation();
  const run = async (fn: () => Promise<void>) => {
    setNotice("");
    await operate(fn);
  };
  useEffect(() => {
    setQuery(route.search);
    setSelected(null);
  }, [route]);
  useEffect(() => {
    // Leaving Explore dismisses controls; returning via a recovery action can open them.
    if (page !== "Explore") setControls(false);
    setNotice("");
  }, [page]);
  const {
    run: savePreference,
    error: preferenceError,
    busy: savingPreference,
  } = useOperation();
  const owner = user?.id || "anonymous";
  const hydrated =
    authReady && !user?.needs_username && tasteReady && tasteOwner === owner;
  const savedPolicyReady = hydrated && !savingPreference && !preferenceError;
  const savedPolicyPage =
    ["Find a story", "My library", "Collections", "Reading DNA"].includes(
      page,
    ) ||
    (page === "Explore" && view === "for-you");
  const contentOwner = JSON.stringify([
    owner,
    taste.allow_unknown,
    taste.allow_adult,
    taste.disliked_tropes,
    taste.dealbreakers,
  ]);
  const discoveryOwner = JSON.stringify([owner, taste]);
  const home =
    page === "Explore" &&
    view === "browse" &&
    category === "all" &&
    !gems &&
    !search &&
    !shelf;
  const shelfName = editorialShelves.find((s) => s.id === shelf)?.name;
  const catalogKey = JSON.stringify([
    contentOwner,
    view === "for-you" ? taste : null,
    search,
    shelf,
    category,
    gems,
    view,
  ]);
  const catalogPath = `/${view === "for-you" ? "recommendations" : "catalog"}?${new URLSearchParams({ ...(view === "browse" && shelf ? { shelf } : { query: search, category, hidden_gems: String(gems) }), allow_unknown: String(taste.allow_unknown), allow_adult: String(taste.allow_adult), limit: "24" })}`;
  const currentCatalog = useRef(catalogKey);
  currentCatalog.current = catalogKey;
  const fail = (e: unknown) => {
    if (!(e instanceof StaleRequest))
      setError(e instanceof Error ? e.message : "Request failed.");
  };
  useEffect(() => {
    let active = true;
    const generation = sessionVersion();
    setBootstrapError("");
    api("/auth/me")
      .then((x) => {
        if (!x?.user?.id) throw Error("Invalid session response");
        if (active && generation === sessionVersion()) {
          setUser(x.user);
          setAuthReady(true);
        }
      })
      .catch((e) => {
        if (
          !active ||
          generation !== sessionVersion() ||
          e instanceof StaleRequest
        )
          return;
        if (e instanceof ApiError && e.status === 401) setAuthReady(true);
        else
          setBootstrapError(
            "Could not check your session. Retry to load your catalog.",
          );
      });
    return () => {
      active = false;
    };
  }, [bootstrapReload]);
  useEffect(() => {
    api("/capabilities")
      .then(setCaps)
      .catch(() => {});
  }, []);
  useEffect(() => {
    let active = true;
    setTasteReady(false);
    setTasteOwner(null);
    setTasteError("");
    const controller = new AbortController();
    if (user?.needs_username) return () => controller.abort();
    if (user)
      api<Taste>("/taste", "GET", undefined, controller.signal)
        .then((value) => {
          if (active) {
            setTaste(value);
            setTasteOwner(user.id);
            setTasteReady(true);
          }
        })
        .catch((e) => {
          if (active && !(e instanceof StaleRequest))
            setTasteError(
              e instanceof Error ? e.message : "Could not load preferences.",
            );
        });
    else {
      setTaste(defaultTaste);
      setTasteOwner("anonymous");
      setTasteReady(true);
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [user, tasteReload]);
  useEffect(() => {
    let active = true;
    setError("");
    setCatalogMessage(null);
    setCatalogPage({ items: [] });
    setLoading(true);
    if (!hydrated) return;
    if (savedPolicyPage && !savedPolicyReady) {
      setLoading(false);
      return;
    }
    if (home) {
      setLoading(false);
      return;
    }
    let path =
      page === "Explore"
        ? catalogPath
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
    const controller = new AbortController();
    api(path, "GET", undefined, controller.signal)
      .then((x) => {
        if (!active) return;
        if (page === "Explore") {
          setCatalogOwner(catalogKey);
          setCatalogPage(x);
          setTitles(
            view === "for-you"
              ? x.items.map((r: Recommendation) => r.title)
              : x.items,
          );
          setRecommendations(view === "for-you" ? x.items : []);
          setCatalogMessage(catalogNotice(x.warnings, x.items.length > 0));
        }
        if (page === "My library") {
          setEntries(x.items);
          setPrivateOwners((current) => ({
            ...current,
            library: contentOwner,
          }));
        }
        if (page === "Collections") {
          setCollections(x.items);
          setPrivateOwners((current) => ({
            ...current,
            collections: contentOwner,
          }));
        }
        if (page === "Reading DNA") {
          setDna(x);
          setPrivateOwners((current) => ({ ...current, dna: contentOwner }));
        }
      })
      .catch((e) => {
        if (active) fail(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    hydrated,
    savedPolicyReady,
    savedPolicyPage,
    home,
    page,
    search,
    shelf,
    category,
    gems,
    taste,
    contentOwner,
    user,
    reload,
    view,
  ]);
  const clearPrivate = () => {
    setUser(null);
    setEntries([]);
    setCollections([]);
    setDna(null);
    setPrivateOwners({ library: "", collections: "", dna: "" });
    setTitles([]);
    setRecommendations([]);
    setTaste(defaultTaste);
    setSelected(null);
    setAuth(false);
    setRegister(false);
    setQuery(readRoute().search);
    setCatalogMessage(null);
    setControls(false);
  };
  useEffect(() => {
    const expire = () => {
      clearPrivate();
      setNotice("Your session expired. Sign in to continue.");
    };
    window.addEventListener("session-expired", expire);
    return () => window.removeEventListener("session-expired", expire);
  }, []);
  const signOut = () => {
    const claimUser = user?.needs_username ? user : null;
    invalidateSession();
    const generation = sessionVersion();
    setAuthReady(false);
    setBootstrapError("");
    clearPrivate();
    if (claimUser) setUser(claimUser);
    run(async () => {
      await api("/auth/logout", "POST");
      if (generation !== sessionVersion()) return;
      if (claimUser) clearPrivate();
      setAuthReady(true);
      setNotice("You are signed out.");
    });
  };
  const acceptUser = (next: any) => {
    invalidateSession();
    clearPrivate();
    setUser(next);
    setAuthReady(true);
    setBootstrapError("");
  };
  const tasteDraft = useRef(taste);
  tasteDraft.current = taste;
  const updateContent = (
    key: "allow_unknown" | "allow_adult",
    value: boolean,
  ) => {
    const next = { ...tasteDraft.current, [key]: value };
    tasteDraft.current = next;
    setTaste(next);
    if (user) {
      // Responses read under the old persisted policy cannot own the new view.
      setPrivateOwners({ library: "", collections: "", dna: "" });
      setCatalogOwner("");
      savePreference(async () => {
        await api("/taste", "PUT", next);
      });
    }
  };
  const navigate = (p: string) => {
    if (pages.includes(p as PageName)) setRoute({ page: p as PageName });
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
  if (user?.needs_username)
    return (
      <UsernameDialog
        key={user.id}
        user={user}
        onComplete={acceptUser}
        onSignOut={signOut}
        signingOut={mutating}
        signOutError={mutationError}
      />
    );
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <a
          className="brand"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            setRoute({
              page: "Explore",
              category: "all",
              gems: false,
              shelf: "",
              search: "",
              view: "browse",
            });
            setSelected(null);
          }}
        >
          obsessia
        </a>
        <nav aria-label="Main navigation">
          {pages.map((p) => (
            <button
              key={p}
              aria-current={page === p ? "page" : undefined}
              onClick={() => navigate(p)}
            >
              {p}
            </button>
          ))}
        </nav>
        {user ? (
          <div className="account-actions">
            <span className="account-name">
              {user.display_name || user.email}
            </span>
            <button onClick={signOut} disabled={mutating}>
              Sign out
            </button>
          </div>
        ) : (
          <button onClick={() => setAuth(true)}>Sign in</button>
        )}
      </header>
      <main
        tabIndex={-1}
        id="main"
        className={page === "Explore" ? "explore" : undefined}
      >
        <div className="pagehead">
          <h1>
            {page === "Explore"
              ? shelfName ||
                (category === "all"
                  ? "Discover manga"
                  : category === "bl"
                    ? "Boys’ love"
                    : category[0].toUpperCase() + category.slice(1))
              : page}
          </h1>
          {page === "Explore" && (
            <div className="tabs">
              <button
                aria-pressed={view === "browse"}
                onClick={() => {
                  setRoute({ view: "browse", shelf: "" });
                }}
              >
                Browse
              </button>
              <button
                aria-pressed={view === "for-you"}
                onClick={() => {
                  setRoute({ view: "for-you", shelf: "" });
                }}
              >
                For you
              </button>
            </div>
          )}
        </div>
        <div className="feedback-stack">
          {bootstrapError && (
            <Alert
              actions={
                <button onClick={() => setBootstrapReload((x) => x + 1)}>
                  Retry session
                </button>
              }
            >
              {bootstrapError}
            </Alert>
          )}
          {tasteError && (
            <Alert
              actions={
                <button onClick={() => setTasteReload((value) => value + 1)}>
                  Retry preferences
                </button>
              }
            >
              {tasteError}
            </Alert>
          )}
          {mutationError && (
            <Alert
              actions={<button onClick={retryMutation}>Retry sign out</button>}
            >
              {mutationError}
            </Alert>
          )}
          {error && (
            <Alert
              actions={
                <button onClick={() => setReload((x) => x + 1)}>Retry</button>
              }
            >
              {error}
            </Alert>
          )}
          {notice && <Alert tone="success">{notice}</Alert>}
        </div>
        {protectedPage ? (
          <section className="empty">
            <h2>Sign in to your library</h2>
            <p>Sign in to save your reading life across visits.</p>
            <button className="primary" onClick={() => setAuth(true)}>
              Sign in or create account
            </button>
          </section>
        ) : savedPolicyPage && hydrated && !savedPolicyReady ? (
          preferenceError ? (
            <Alert
              actions={
                <button
                  onClick={() => {
                    setRoute({ page: "Explore", view: "browse" });
                    setControls(true);
                  }}
                >
                  Review content controls
                </button>
              }
            >
              Save your content choices before loading these stories.
            </Alert>
          ) : (
            <p role="status">Saving your content choices…</p>
          )
        ) : (
          <>
            {page === "Explore" && (
              <>
                {shelf && (
                  <button
                    className="back-to-browse"
                    onClick={() => {
                      setRoute({
                        shelf: "",
                        category: "all",
                        gems: false,
                        search: "",
                        view: "browse",
                      });
                    }}
                  >
                    Back to browse
                  </button>
                )}
                <div className="catalog-tools">
                  <form
                    className="search"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const submitted = query.trim().slice(0, 200);
                      setQuery(submitted);
                      setRoute({
                        view: "browse",
                        shelf: "",
                        search: submitted,
                      });
                    }}
                  >
                    <input
                      aria-label="Search titles"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search by title…"
                    />
                    <button type="submit">Search</button>
                  </form>
                </div>
                {view === "for-you" && (
                  <p>
                    {user
                      ? "Recommendations shaped by your saved taste."
                      : "Sign in to personalize recommendations. These use default content preferences."}
                  </p>
                )}
                <div className="toolbar">
                  <div className="tabs">
                    {categories.map((c) => (
                      <button
                        key={c}
                        aria-pressed={category === c}
                        onClick={() => {
                          setRoute({ shelf: "", category: c });
                        }}
                      >
                        {c === "all"
                          ? "All stories"
                          : c === "bl"
                            ? "BL"
                            : c[0].toUpperCase() + c.slice(1)}
                      </button>
                    ))}
                  </div>
                  <button
                    aria-pressed={gems}
                    onClick={() => {
                      setRoute({ shelf: "", gems: !gems });
                    }}
                  >
                    Hidden gems
                  </button>
                  <button
                    aria-label="Content controls"
                    aria-expanded={controls}
                    onClick={() => setControls(!controls)}
                  >
                    Content controls
                    {hydrated && taste.allow_unknown
                      ? " · Unrated included"
                      : ""}
                  </button>
                </div>
                {controls && (
                  <section className="controls">
                    <h3>Your boundaries, your choice.</h3>
                    {preferenceError && (
                      <Alert
                        actions={
                          <button
                            onClick={() =>
                              updateContent(
                                "allow_unknown",
                                tasteDraft.current.allow_unknown,
                              )
                            }
                          >
                            Retry content controls
                          </button>
                        }
                      >
                        {preferenceError}
                      </Alert>
                    )}
                    <p>
                      BL is separate from adult content. Many stories have no
                      confirmed content rating.
                    </p>
                    {(["allow_unknown", "allow_adult"] as const).map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={taste[k]}
                          disabled={!hydrated}
                          onChange={(e) => {
                            updateContent(k, e.target.checked);
                          }}
                        />
                        {k === "allow_unknown"
                          ? "Include titles with unknown content ratings"
                          : "Include adult content"}
                      </label>
                    ))}
                  </section>
                )}
                {!home && (
                  <section aria-label={shelfName || "Catalog results"}>
                    <div
                      className={`sectiontitle${shelf ? " focused-shelf-count" : ""}`}
                    >
                      {!shelf && (
                        <h2>
                          {gems
                            ? "Hidden gems"
                            : view === "for-you"
                              ? "Recommended for you"
                              : shelfName || "Catalog results"}
                        </h2>
                      )}
                      <span>{titles.length} titles</span>
                    </div>
                    {hydrated &&
                      !loading &&
                      !titles.length &&
                      view === "browse" &&
                      catalogPage.has_more &&
                      catalogPage.next_cursor && (
                        <p>
                          There are more stories to check. Load more to keep
                          looking.
                        </p>
                      )}
                    {!loading &&
                      !titles.length &&
                      !(
                        view === "browse" &&
                        catalogPage.has_more &&
                        catalogPage.next_cursor
                      ) && (
                        <section className="empty">
                          <h2>
                            {error || catalogMessage
                              ? "Stories are unavailable right now"
                              : search
                                ? "No matching stories"
                                : !taste.allow_unknown
                                  ? "No stories match your content choices"
                                  : "No stories found"}
                          </h2>
                          <p>
                            {error || catalogMessage
                              ? "Please try loading these stories again."
                              : search
                                ? "Try another title or adjust your content choices."
                                : !taste.allow_unknown
                                  ? "Your choices hide unrated stories. You can include them using content controls."
                                  : "Try another category or return to browse."}
                          </p>
                          {error || catalogMessage ? (
                            <button onClick={() => setReload((x) => x + 1)}>
                              Try again
                            </button>
                          ) : (
                            <>
                              {search && (
                                <button
                                  onClick={() => {
                                    setQuery("");
                                    setRoute({ search: "" });
                                  }}
                                >
                                  Clear search
                                </button>
                              )}
                              <button onClick={() => setControls(true)}>
                                Review content controls
                              </button>
                            </>
                          )}
                        </section>
                      )}
                    {hydrated &&
                      !loading &&
                      catalogOwner === catalogKey &&
                      cards(titles)}
                    {hydrated &&
                      !loading &&
                      catalogOwner === catalogKey &&
                      view === "browse" && (
                        <CatalogPagination
                          key={`${catalogKey}:${reload}`}
                          initialPage={catalogPage}
                          path={catalogPath}
                          onAppend={(items) => {
                            if (currentCatalog.current !== catalogKey) return;
                            setTitles((current) => {
                              const seen = new Set(current.map((t) => t.id));
                              return [
                                ...current,
                                ...items.filter((t) => {
                                  if (seen.has(t.id)) return false;
                                  seen.add(t.id);
                                  return true;
                                }),
                              ];
                            });
                          }}
                          onRestart={() => setReload((x) => x + 1)}
                        />
                      )}
                    {catalogMessage && view === "for-you" && (
                      <Alert
                        tone="notice"
                        actions={
                          <button onClick={() => setReload((x) => x + 1)}>
                            Try loading stories again
                          </button>
                        }
                      >
                        {catalogMessage}
                      </Alert>
                    )}
                  </section>
                )}
                {home && hydrated && (
                  <CatalogShelves
                    key={contentOwner}
                    taste={taste}
                    onSelect={setSelected}
                    onControls={() => setControls(true)}
                    onView={(id) => {
                      const nextShelf = shelfIds.find((value) => value === id);
                      if (nextShelf)
                        setRoute({
                          shelf: nextShelf,
                          view: "browse",
                          category: "all",
                          gems: false,
                          search: "",
                        });
                    }}
                  />
                )}
              </>
            )}
            <div hidden={page !== "Find a story"}>
              {savedPolicyReady ? (
                <DiscoveryPage
                  active={page === "Find a story"}
                  mode={mode}
                  onModeChange={(mode) => setRoute({ mode })}
                  key={discoveryOwner}
                  user={user}
                  setAuth={setAuth}
                  caps={caps}
                  setSelected={setSelected}
                />
              ) : preferenceError ? (
                <Alert
                  actions={
                    <button
                      onClick={() => {
                        setRoute({ page: "Explore", view: "browse" });
                        setControls(true);
                      }}
                    >
                      Review content controls
                    </button>
                  }
                >
                  Save your content choices before discovering more stories.
                </Alert>
              ) : page === "Find a story" ? (
                <p role="status">Loading your content choices…</p>
              ) : null}
            </div>
            {page === "My library" && (
              <LibraryPage
                entries={
                  savedPolicyReady && privateOwners.library === contentOwner
                    ? entries
                    : []
                }
                loading={mutating || loading}
                navigate={navigate}
                setSelected={setSelected}
              />
            )}
            {page === "Collections" && (
              <CollectionsPage
                collections={
                  savedPolicyReady && privateOwners.collections === contentOwner
                    ? collections
                    : []
                }
                setReload={setReload}
                loading={mutating || loading}
                cards={cards}
              />
            )}
            {page === "Your taste" && !hydrated && (
              <p role="status">
                {tasteError
                  ? "Preferences are unavailable. Retry before editing."
                  : "Loading your preferences…"}
              </p>
            )}
            {page === "Your taste" && hydrated && (
              <TastePage
                taste={taste}
                setTaste={setTaste}
                setNotice={setNotice}
                loading={mutating || loading}
              />
            )}
            {page === "Reading DNA" &&
              savedPolicyReady &&
              privateOwners.dna === contentOwner &&
              dna && <ReadingDNA dna={dna} />}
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
          <button onClick={() => setLegal("Terms")}>Terms</button>Obsessia ·
          Manga, manhwa and manhua.
          <span>Catalog: MangaUpdates</span>
        </footer>
      </main>
      {legal && (
        <Modal labelledBy="policy-title" onClose={() => setLegal(null)}>
          <button
            className="close"
            aria-label="Close policy"
            onClick={() => setLegal(null)}
          >
            ×
          </button>
          <h2 id="policy-title">{legal}</h2>
          <p>
            {legal === "Privacy"
              ? "Your account, saved reading, preferences, and discovery conversations are stored by this service. Images are sent for identification only when you submit them. Covers load from external providers, which receive normal browser requests. Never include sensitive personal information in discovery prompts."
              : "Obsessia helps you discover and organize reading. Catalog metadata and covers belong to their respective providers and rights holders; source links appear in title details. Recommendations are suggestions, not guarantees. Content ratings may be missing or incomplete."}
          </p>
        </Modal>
      )}
      {auth && (
        <AuthDialog
          register={register}
          setRegister={setRegister}
          setUser={acceptUser}
          setAuth={setAuth}
          loading={mutating}
        />
      )}
      {selected && savedPolicyReady && (
        <TitleDialog
          key={selected.id + contentOwner}
          taste={taste}
          setAuth={setAuth}
          selected={selected}
          setSelected={setSelected}
          user={user}
          setNotice={setNotice}
          setReload={setReload}
          loading={mutating || loading}
        />
      )}
    </>
  );
}
export default App;
