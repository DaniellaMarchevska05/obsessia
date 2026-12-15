import { Alert } from "./Alert";
import { useRequests, useOperation } from "./requests";
import { useState, type Dispatch, type SetStateAction } from "react";
import { type Taste } from "./api";
export function TastePage({
  taste,
  setTaste,
  setNotice,
  loading,
}: {
  taste: Taste;
  setTaste: Dispatch<SetStateAction<Taste>>;
  setNotice: Dispatch<SetStateAction<string>>;
  loading: boolean;
}) {
  // Keep unsaved edits separate from the effective content choices used elsewhere.
  const [draft, setDraft] = useState(taste);
  const request = useRequests();
  const { run, error, busy, retry, clearError, canRetry } = useOperation();
  return (
    <form
      className="taste"
      onChange={clearError}
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const cleaned = { ...draft };
          for (const key of [
            "preferred_genres",
            "preferred_tropes",
            "disliked_tropes",
            "preferred_settings",
            "preferred_archetypes",
            "dealbreakers",
          ] as const) {
            cleaned[key] = [
              ...new Set(draft[key].map((term) => term.trim()).filter(Boolean)),
            ];
          }
          await request("/taste", "PUT", cleaned);
          setTaste(cleaned);
          setDraft((current) => (current === draft ? cleaned : current));
          setNotice("Your preferences are saved.");
        });
      }}
    >
      {(
        [
          "preferred_genres",
          "preferred_tropes",
          "disliked_tropes",
          "preferred_settings",
          "preferred_archetypes",
          "dealbreakers",
        ] as const
      ).map((k) => (
        <label key={k}>
          <span id={`label-${k}`}>
            {
              {
                preferred_genres: "Preferred genres",
                preferred_tropes: "Preferred tropes",
                disliked_tropes: "Disliked tropes",
                preferred_settings: "Preferred settings",
                preferred_archetypes: "Preferred character types",
                dealbreakers: "Dealbreakers",
              }[k]
            }
          </span>
          <input
            aria-labelledby={`label-${k}`}
            aria-describedby={`hint-${k}`}
            value={draft[k].join(",")}
            onChange={(e) =>
              setDraft({ ...draft, [k]: e.target.value.split(",") })
            }
          />
          <small id={`hint-${k}`}>Separate choices with commas.</small>
        </label>
      ))}
      <fieldset>
        <legend>Content and discovery</legend>
        {(["allow_adult", "allow_unknown", "spoiler_safe"] as const).map(
          (k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={draft[k]}
                onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })}
              />
              {
                {
                  allow_adult: "Allow adult content",
                  allow_unknown: "Allow unknown content ratings",
                  spoiler_safe: "Avoid spoilers in recommendations",
                }[k]
              }
            </label>
          ),
        )}
        <label>
          Explore familiar or new stories
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={draft.novelty_weight}
            onChange={(e) =>
              setDraft({
                ...draft,
                novelty_weight: Number(e.target.value),
              })
            }
          />
        </label>
        <p>
          BL is separate from adult content. Choose what you want to include.
        </p>
      </fieldset>
      {error && (
        <Alert
          actions={
            canRetry ? (
              <button type="button" onClick={retry}>
                Retry save
              </button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      )}
      <button className="primary" disabled={loading || busy}>
        Save my taste
      </button>
    </form>
  );
}
