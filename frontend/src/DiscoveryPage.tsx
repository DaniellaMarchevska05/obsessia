import { useState, type Dispatch, type SetStateAction } from "react";
import type { User, Title } from "./api";
import { StoryGrid, type Recommendation } from "./StoryGrid";
import { useRequests, useOperation } from "./requests";
type Props = {
  user: User | null;
  setAuth: Dispatch<SetStateAction<boolean>>;
  caps: any;
  setSelected: Dispatch<SetStateAction<Title | null>>;
};
export function DiscoveryPage(props: Props) {
  const [mode, setMode] = useState("conversation"),
    [conversation, setConversation] = useState(0);
  return (
    <>
      <div className="tabs">
        {["conversation", "title_finder", "image"].map((m) => (
          <button
            aria-pressed={mode === m}
            key={m}
            onClick={() => {
              setMode(m);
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
      <button onClick={() => setConversation((x) => x + 1)}>
        New conversation
      </button>
      <DiscoverySession key={mode + conversation} {...props} mode={mode} />
    </>
  );
}
function DiscoverySession({
  user,
  setAuth,
  caps,
  setSelected,
  mode,
}: Props & { mode: string }) {
  const api = useRequests(),
    { run, busy, error, retry } = useOperation();
  const [query, setQuery] = useState(""),
    [thread, setThread] = useState<string>(),
    [messages, setMessages] = useState<{ role: string; text: string }[]>([]),
    [titles, setTitles] = useState<Title[]>([]),
    [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  return (
    <>
      {error && (
        <p role="alert">
          {error}
          <button onClick={retry}>Retry discovery</button>
        </p>
      )}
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
              {mode === "title_finder"
                ? "Find a title you remember"
                : mode === "image"
                  ? "Identify a story from an image"
                  : "What would you like to read?"}
            </h2>
            <p id="discovery-hint">
              {mode === "title_finder"
                ? "Describe a scene, character, setting, or any words you remember. Partial clues are welcome."
                : mode === "image"
                  ? "Upload a cover or panel with readable text or visual clues. Add any context you remember; a match is not guaranteed."
                  : "Tell us what matters: mood, setting, relationships, and what you’d rather avoid."}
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
                    form.elements.namedItem("image") as HTMLInputElement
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
                <div className="capabilities" aria-label="Image capabilities">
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
                    Neither method guarantees a match. Results explain which
                    evidence was found.
                  </p>
                </div>
                <label>
                  Image (maximum 5 MB)
                  <input
                    name="image"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-describedby="image-formats"
                    required
                  />
                  <small id="image-formats">
                    PNG, JPEG or WebP, up to 5 MB.
                  </small>
                </label>
              </>
            )}
            <label>
              Your story clues
              <textarea
                required={mode !== "image"}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  mode === "title_finder"
                    ? "A scene, character name, or remembered phrase…"
                    : mode === "image"
                      ? "Optional context about this image…"
                      : "What are you looking for?"
                }
              />
            </label>
            <button disabled={busy} className="primary">
              {busy
                ? "Searching…"
                : mode === "title_finder"
                  ? "Find this title"
                  : mode === "image"
                    ? "Identify image"
                    : "Find my next chapter"}
            </button>
          </form>
        )}
      </section>
      {messages.length > 0 && (
        <StoryGrid
          titles={titles}
          recommendations={recommendations}
          onSelect={setSelected}
        />
      )}
    </>
  );
}
