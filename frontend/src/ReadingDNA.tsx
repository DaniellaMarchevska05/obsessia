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
      <div className="dna-intro">
        <span className="ornament">{dna.reading_count}</span>
        <h2>Stories in your reading history</h2>
        {!dna.reading_count && (
          <p>
            Add stories to your library to discover your reading preferences.
          </p>
        )}
      </div>
      {dna.axes.length > 0 && (
        <figure>
          <figcaption>Your genre preferences</figcaption>
          <p>Shaped by the stories you rate and favorite.</p>
          {dna.axes.map((axis) => (
            <div className="dna-bar" key={axis.name}>
              <label htmlFor={"dna-" + axis.name}>{axis.name}</label>
              <meter
                id={"dna-" + axis.name}
                value={axis.value}
                min={0}
                max={1}
                aria-valuetext={`${Math.round(axis.value * 100)}% preference share`}
              >
                {Math.round(axis.value * 100)}%
              </meter>
            </div>
          ))}
        </figure>
      )}
      <div className="dna-group">
        <h3>Genres you return to</h3>
        <p>
          {dna.top_genres.join(" · ") ||
            "Your reading history will shape this space."}
        </p>
      </div>
      <div className="dna-group">
        <h3>Favorite story threads</h3>
        <p>{dna.top_tropes.join(" · ") || "Add preferences to begin."}</p>
      </div>
      <div className="dna-group">
        <h3>Threads you avoid</h3>
        <p>{dna.disliked_tropes.join(" · ") || "No disliked tropes yet."}</p>
      </div>
    </section>
  );
}
