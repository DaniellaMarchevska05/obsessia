import type { Title } from "./api";
import { Cover } from "./Cover";
export type Recommendation = {
  title: Title;
  score: number;
  reasons: string[];
  cautions: string[];
  signals: Record<string, number>;
};
function readerReason(reason: string): string | null {
  if (reason === "Not present in the history supplied for this request.")
    return "Something new to your reading history.";
  if (reason === "Already present in your reading or feedback history.")
    return "This story is already in your library or feedback history.";
  if (
    /rating votes|popularity|ranking|algorithm|discovery boost|provider|score|signal|embedding|configuration/i.test(
      reason,
    )
  )
    return null;
  return reason;
}
function readerCaution(caution: string): string | null {
  if (
    /popularity|algorithm|ranking|embedding|provider|configuration/i.test(
      caution,
    )
  )
    return null;
  if (/content rating unknown|rating metadata is limited/i.test(caution))
    return "This story has no confirmed content rating.";
  return caution;
}
export function StoryGrid({
  titles,
  recommendations,
  onSelect,
}: {
  titles: Title[];
  recommendations: Recommendation[];
  onSelect: (title: Title) => void;
}) {
  return (
    <div className="grid">
      {titles.map((title) => {
        const recommendation = recommendations.find(
          (r) => r.title.id === title.id,
        );
        const reasons =
          recommendation?.reasons.map(readerReason).filter(Boolean) || [];
        const cautions =
          recommendation?.cautions.map(readerCaution).filter(Boolean) || [];
        return (
          <article key={title.id}>
            <button className="titlecard" onClick={() => onSelect(title)}>
              <Cover title={title} />
              <small>{title.kind}</small>
              <h3>{title.title}</h3>
              <p>{title.genres.slice(0, 3).join(" / ")}</p>
            </button>
            {(reasons.length > 0 || cautions.length > 0) && (
              <details className="reason">
                <summary>Why this story?</summary>
                {reasons.map((reason, i) => (
                  <p key={i}>{reason}</p>
                ))}
                {cautions.map((caution, i) => (
                  <p key={i}>Content note: {caution}</p>
                ))}
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}
