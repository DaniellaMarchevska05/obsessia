import { Alert } from "./Alert";
import { useRequests, useOperation } from "./requests";
import type { Dispatch, SetStateAction } from "react";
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
  const request = useRequests();
  const { run, error, busy, retry, clearError, canRetry } = useOperation();
  return (
    <form
      className="taste"
      onChange={clearError}
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const cleaned = { ...taste };
          for (const key of [
            "preferred_genres",
            "preferred_tropes",
            "disliked_tropes",
            "preferred_settings",
            "preferred_archetypes",
            "dealbreakers",
          ] as const) {
            cleaned[key] = [
              ...new Set(taste[key].map((term) => term.trim()).filter(Boolean)),
            ];
          }
          await request("/taste", "PUT", cleaned);
          setTaste(cleaned);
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
          <input
            aria-describedby={`hint-${k}`}
            value={taste[k].join(",")}
            onChange={(e) =>
              setTaste({ ...taste, [k]: e.target.value.split(",") })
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
                checked={taste[k]}
                onChange={(e) => setTaste({ ...taste, [k]: e.target.checked })}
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
            value={taste.novelty_weight}
            onChange={(e) =>
              setTaste({
                ...taste,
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
