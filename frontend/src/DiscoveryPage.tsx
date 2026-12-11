import { discoveryModes, type DiscoveryMode } from "./navigation";
import { ImageUpload } from "./ImageUpload";
import { Alert } from "./Alert";
import { catalogNotice } from "./readerNotices";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { User, Title } from "./api";
import { StoryGrid, type Recommendation } from "./StoryGrid";
import { useRequests, useOperation } from "./requests";
type Props = {
  mode: DiscoveryMode;
  onModeChange: (mode: DiscoveryMode) => void;
  active: boolean;
  user: User | null;
  setAuth: Dispatch<SetStateAction<boolean>>;
  caps: any;
  setSelected: Dispatch<SetStateAction<Title | null>>;
};
export function DiscoveryPage(props: Props) {
  const { mode, onModeChange } = props;
  const [conversation, setConversation] = useState(0);
  return (
    <>
      <div className="discovery-controls">
        <div className="tabs">
          {discoveryModes.map((m) => (
            <button
              aria-pressed={mode === m}
              key={m}
              onClick={() => {
                onModeChange(m);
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
      </div>
      <DiscoverySession key={mode + conversation} {...props} mode={mode} />
    </>
  );
}
function DiscoverySession({
  active,
  user,
  setAuth,
  setSelected,
  mode,
}: Props & { mode: string }) {
  const api = useRequests(),
    { run, busy, error, retry, clearError, canRetry } = useOperation();
  const picker = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const [image, setImage] = useState<File | null>(null);
  const [imageError, setImageError] = useState("");
  const [imagePreparing, setImagePreparing] = useState(false);
  const [query, setQuery] = useState(""),
    [availabilityNotice, setAvailabilityNotice] = useState<string | null>(null),
    [thread, setThread] = useState<string>(),
    [messages, setMessages] = useState<{ role: string; text: string }[]>([]),
    [titles, setTitles] = useState<Title[]>([]),
    [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  return (
    <>
      <section className="conversation">
        {messages.length ? (
          messages.map((m, i) => (
            <p className={"bubble " + m.role} key={i}>
              <small>{m.role === "you" ? "YOU" : "OBSESSIA"}</small>
              {m.text}
            </p>
          ))
        ) : mode !== "image" ? (
          <>
            <h2>
              {mode === "title_finder"
                ? "Find a title you remember"
                : "What would you like to read?"}
            </h2>
            <p id="discovery-hint">
              {mode === "title_finder"
                ? "Describe a scene, character, setting, or any words you remember. Partial clues are welcome."
                : "Tell us what matters: mood, setting, relationships, and what you’d rather avoid."}
            </p>
          </>
        ) : null}
        {!user ? (
          <button className="primary" onClick={() => setAuth(true)}>
            Sign in to discover
          </button>
        ) : (
          <form
            className={mode === "image" ? "image-discovery-form" : undefined}
            onChange={clearError}
            onSubmit={(e) => {
              e.preventDefault();
              if (pending.current || busy || imagePreparing) return;
              if (mode === "image" && !image) {
                setImageError(
                  (current) => current || "Add an image to find its title.",
                );
                picker.current?.focus();
                return;
              }
              pending.current = true;
              void run(async () => {
                let result;
                if (mode === "image") {
                  const data = new FormData();
                  data.append("image", image!);
                  data.append("query", query);
                  result = await api("/identify-image", "POST", data);
                } else
                  result = await api("/discover", "POST", {
                    query,
                    mode,
                    thread_id: thread,
                  });
                setAvailabilityNotice(
                  catalogNotice(result.warnings, result.items.length > 0),
                );
                setMessages((m) => [
                  ...m,
                  { role: "you", text: query || "Image submitted" },
                  { role: "assistant", text: result.message },
                ]);
                setThread(result.thread_id);
                setTitles(result.items.map((r: any) => r.title));
                setRecommendations(result.items);
                if (mode !== "image") setQuery("");
              }).finally(() => {
                pending.current = false;
              });
            }}
          >
            {mode === "image" && (
              <ImageUpload
                active={active}
                file={image}
                error={imageError}
                busy={busy}
                pickerRef={picker}
                onPreparingChange={setImagePreparing}
                onChange={(file, message) => {
                  if (pending.current || busy) return;
                  clearError();
                  setImage(file);
                  setImageError(message);
                }}
              />
            )}
            <label>
              {mode === "image" ? "Extra clues (optional)" : "Your story clues"}
              <textarea
                required={mode !== "image"}
                rows={mode === "image" ? 2 : undefined}
                disabled={mode === "image" && busy}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  mode === "title_finder"
                    ? "A scene, character name, or remembered phrase…"
                    : mode === "image"
                      ? "A name or scene you remember…"
                      : "What are you looking for?"
                }
              />
            </label>
            {error && (
              <Alert
                actions={
                  canRetry ? (
                    <button type="button" onClick={retry}>
                      Retry discovery
                    </button>
                  ) : undefined
                }
              >
                {error}
              </Alert>
            )}
            <button disabled={busy || imagePreparing} className="primary">
              {busy
                ? "Searching…"
                : mode === "title_finder"
                  ? "Find this title"
                  : mode === "image"
                    ? "Find title"
                    : "Find my next chapter"}
            </button>
          </form>
        )}
      </section>
      {(availabilityNotice || messages.length > 0) && (
        <section className="discovery-results" aria-label="Discovery results">
          {availabilityNotice && (
            <Alert tone="notice">{availabilityNotice}</Alert>
          )}
          {messages.length > 0 && (
            <StoryGrid
              titles={titles}
              recommendations={recommendations}
              onSelect={setSelected}
            />
          )}
        </section>
      )}
    </>
  );
}
