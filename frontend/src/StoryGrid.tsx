import type { Title } from "./api";
import { Cover } from "./Cover";
export type Recommendation = {
  title: Title;
  score: number;
  reasons: string[];
  cautions: string[];
  signals: Record<string, number>;
};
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
        return (
          <article key={title.id}>
            <button className="titlecard" onClick={() => onSelect(title)}>
              <Cover title={title} />
              <small>
                {title.kind} · {title.content_rating}
              </small>
              <h3>{title.title}</h3>
              <p>{title.genres.slice(0, 3).join(" / ")}</p>
            </button>
            {recommendation && (
              <details className="reason">
                <summary>Why this story?</summary>
                {recommendation.reasons.map((r, i) => (
                  <p key={i}>{r}</p>
                ))}
                {recommendation.cautions.map((c, i) => (
                  <p key={i}>Content note: {c}</p>
                ))}
                <small>
                  Ranking signal: {recommendation.score.toFixed(2)}. A sorting
                  signal, not an enjoyment probability.
                </small>
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}
