export type DNA = {
  reading_count: number;
  summary: string;
  axes: { name: string; value: number }[];
  top_genres: string[];
  top_tropes: string[];
  disliked_tropes: string[];
};
export function ReadingDNA({ dna }: { dna: DNA }) {
  return (
    <section className="dna">
      <span className="ornament">{dna.reading_count}</span>
      <h2>Stories in your reading history</h2>
      <p>{dna.summary}</p>
      {dna.axes.length > 0 && (
        <figure>
          <figcaption>Genre presence in your library</figcaption>
          <p>
            Share of saved titles tagged with each genre. A title can have
            several genres.
          </p>
          {dna.axes.map((axis) => (
            <div className="dna-bar" key={axis.name}>
              <label htmlFor={"dna-" + axis.name}>
                {axis.name}
                <span>
                  {Math.round(axis.value * dna.reading_count)} of{" "}
                  {dna.reading_count} titles · {Math.round(axis.value * 100)}%
                </span>
              </label>
              <meter id={"dna-" + axis.name} value={axis.value} min={0} max={1}>
                {Math.round(axis.value * 100)}%
              </meter>
            </div>
          ))}
        </figure>
      )}
      <h3>Genres you return to</h3>
      <p>
        {dna.top_genres.join(" · ") ||
          "Your reading history will shape this space."}
      </p>
      <h3>Favorite story threads</h3>
      <p>{dna.top_tropes.join(" · ") || "Add preferences to begin."}</p>
      <h3>Threads you avoid</h3>
      <p>{dna.disliked_tropes.join(" · ") || "No disliked tropes yet."}</p>
    </section>
  );
}
