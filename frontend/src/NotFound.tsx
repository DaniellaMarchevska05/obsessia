export function NotFound() {
  return (
    <main className="notfound">
      <a className="brand" href="/">
        obsessia
      </a>
      <section className="empty">
        <span className="ornament">404</span>
        <h1>This chapter is missing.</h1>
        <p>The page you’re looking for isn’t in this reading room.</p>
        <a href="/">Return to your reading room ↗</a>
      </section>
    </main>
  );
}
