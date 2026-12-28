import { test, expect } from "@playwright/test";
const shelves = [
  ["shoujo", "Shoujo essentials"],
  ["bl", "Popular BL"],
  ["historical-romance", "Historical romance favorites"],
  ["josei-romance", "Josei romance"],
  ["fantasy-adventure", "Fantasy & adventure"],
];
const title = (id: string) => ({
  id,
  title: id,
  kind: "manga",
  content_rating: "unknown",
  genres: [],
  tropes: [],
  cover_url: null,
  description: "",
  sources: [],
});
test("five bounded editorial shelves and focused View all preserve API ranking and navigation", async ({
  page,
}, info) => {
  const queries: URL[] = [];
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (url.pathname === "/api/catalog") {
      queries.push(url);
      return r.fulfill({
        json: {
          items: Array.from({ length: 10 }, (_, i) =>
            title(`${url.searchParams.get("shelf") || "browse"} ${i}`),
          ),
          warnings: [],
        },
      });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto("/");
  for (const [, name] of shelves)
    await expect(
      page.getByRole("region", { name }).locator(".titlecard"),
    ).toHaveCount(10);
  expect(queries).toHaveLength(5);
  expect(queries.map((q) => q.searchParams.get("shelf")).sort()).toEqual(
    shelves.map((s) => s[0]).sort(),
  );
  for (const q of queries) {
    expect(q.searchParams.get("limit")).toBe("24");
    expect(q.searchParams.get("allow_unknown")).toBe("true");
    expect(q.searchParams.get("allow_adult")).toBe("false");
    expect(q.searchParams.has("category")).toBe(false);
    expect(q.searchParams.has("query")).toBe(false);
    expect(q.searchParams.has("hidden_gems")).toBe(false);
  }
  // Shared page-heading insets add 20px mobile / 28px desktop over the
  // former Explore-only compression, while preserving the compact controls.
  expect((await page.locator(".cover").first().boundingBox())!.y).toBeLessThan(
    info.project.name === "mobile" ? 384 : 312,
  );
  await page.screenshot({
    path: `test-results/editorial-${info.project.name}.png`,
    fullPage: true,
  });
  for (const [id, name] of shelves) {
    await page
      .getByRole("button", { name: `View all ${name}`, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(page.locator(".titlecard")).toHaveCount(10);
    expect(queries.at(-1)!.searchParams.get("shelf")).toBe(id);
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(
      1,
    );
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
    const back = (await page
      .getByRole("button", { name: "Back to browse" })
      .boundingBox())!;
    const search = (await page
      .getByLabel("Search titles", { exact: true })
      .boundingBox())!;
    expect(search.y - back.y - back.height).toBeGreaterThanOrEqual(8);
    if (id === "shoujo") {
      const original = page.viewportSize()!;
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        const path = test.info().outputPath(`focused-shelf-${width}.png`);
        await page.screenshot({ path, fullPage: true });
        await test
          .info()
          .attach(`Focused shelf ${width}`, { path, contentType: "image/png" });
      }
      await page.setViewportSize(original);
    }
    await page.getByRole("button", { name: "Back to browse" }).click();
    await expect(
      page
        .getByRole("region", { name: "Shoujo essentials" })
        .locator(".titlecard"),
    ).toHaveCount(10);
  }
  await page.getByRole("button", { name: "View all Popular BL" }).click();
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  await expect
    .poll(() => queries.at(-1)!.searchParams.get("category"))
    .toBe("manga");
  expect(queries.at(-1)!.searchParams.has("shelf")).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("shelf failures retry independently and content opt-out removes all denied shelf artwork", async ({
  page,
}) => {
  let bl = 0;
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (url.pathname === "/api/catalog") {
      if (url.searchParams.get("shelf") === "bl" && ++bl === 1)
        return r.fulfill({
          status: 503,
          json: { detail: "Provider unavailable" },
        });
      return r.fulfill({
        json: {
          items:
            url.searchParams.get("allow_unknown") === "true"
              ? [title(url.searchParams.get("shelf")!)]
              : [],
          warnings: [],
        },
      });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Shoujo essentials" }).locator(".cover"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Retry Popular BL" }).click();
  await expect(
    page.getByRole("region", { name: "Popular BL" }).locator(".cover"),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await expect(page.locator(".cover")).toHaveCount(0);
  for (const [, name] of shelves)
    await expect(page.getByRole("region", { name })).toContainText(
      "No stories on this shelf yet",
    );
});

test("title credits omit MangaUpdates links and preserve other sources with plain footer credit", async ({
  page,
}) => {
  const item = {
    ...title("Source fixture"),
    sources: [
      {
        provider: "mangaupdates",
        url: "https://www.mangaupdates.com/series/fixture",
        attribution: "Data provided by MangaUpdates",
      },
      {
        provider: "Other provider",
        url: "https://example.test/title",
        attribution: "Other attribution",
      },
    ],
  };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    return r.fulfill({
      json: path.startsWith("/api/catalog/")
        ? item
        : { items: [item], warnings: [] },
    });
  });
  await page.goto("/");
  await expect(page.locator("footer")).toContainText("Catalog: MangaUpdates");
  await expect(
    page.locator("footer").getByRole("link", { name: "MangaUpdates" }),
  ).toHaveCount(0);
  await page.locator(".titlecard").first().click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("link", { name: "MangaUpdates", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("link", { name: "Other provider", exact: true }),
  ).toHaveAttribute("href", item.sources[1].url);
  await expect(dialog).not.toContainText("Data provided by");
});

test("search trims whitespace and clearing a shelf search restores browse without resetting filters", async ({
  page,
}) => {
  const queries: URL[] = [];
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (url.pathname === "/api/catalog") queries.push(url);
    return r.fulfill({
      json: { items: [title("Search fixture")], warnings: [] },
    });
  });
  await page.goto("/");
  const search = page.getByLabel("Search titles", { exact: true });
  const submit = page.getByRole("button", { name: "Search", exact: true });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(
      page.getByRole("region", { name: "Shoujo essentials" }),
    ).toBeVisible();
    await search.fill("   ");
    await submit.click();
    await expect(search).toHaveValue("");
    await expect(
      page.getByRole("region", { name: "Shoujo essentials" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "View all Popular BL" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Popular BL",
    );
    await search.fill("  moon  ");
    await submit.click();
    await expect
      .poll(() => queries.at(-1)?.searchParams.get("query"))
      .toBe("moon");
    expect(queries.at(-1)!.searchParams.has("shelf")).toBe(false);
    await expect(page.locator(".titlecard")).toHaveCount(1);
    const resultsPath = test.info().outputPath(`search-results-${width}.png`);
    await page.screenshot({ path: resultsPath, fullPage: true });
    await test.info().attach(`Search results ${width}`, {
      path: resultsPath,
      contentType: "image/png",
    });
    await search.fill("");
    await submit.click();
    await expect(
      page
        .getByRole("region", { name: "Shoujo essentials" })
        .locator(".titlecard"),
    ).toHaveCount(1);
    const path = test.info().outputPath(`cleared-search-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Cleared search ${width}`, { path, contentType: "image/png" });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  await page.getByRole("button", { name: "Hidden gems", exact: true }).click();
  await search.fill("   ");
  await submit.click();
  await expect(search).toHaveValue("");
  await expect
    .poll(() => queries.at(-1)?.searchParams.get("hidden_gems"))
    .toBe("true");
  expect(queries.at(-1)!.searchParams.get("category")).toBe("manga");
  expect(queries.at(-1)!.searchParams.get("query")).toBe("");
});

test("mounted shelves reload for content flags but not unrelated taste changes", async ({
  page,
}) => {
  const queries: URL[] = [];
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me")
      return route.fulfill({ status: 401, json: {} });
    if (url.pathname === "/api/catalog") queries.push(url);
    return route.fulfill({ json: { items: [], warnings: [] } });
  });
  await page.goto("/missing-page");
  await page.evaluate(async () => {
    const { CatalogShelves } = await import("/src/CatalogShelves.tsx");
    const { default: React } =
      await import("/node_modules/.vite/deps/react.js");
    const { default: ReactDOM } =
      await import("/node_modules/.vite/deps/react-dom_client.js");
    const host = document.createElement("section");
    host.id = "shelf-regression";
    document.body.prepend(host);
    const root = ReactDOM.createRoot(host);
    (window as any).renderShelves = (
      allow_unknown: boolean,
      allow_adult: boolean,
      spoiler_safe = true,
    ) =>
      root.render(
        React.createElement(CatalogShelves, {
          taste: { allow_unknown, allow_adult, spoiler_safe },
          onSelect: () => {},
          onView: () => {},
          onControls: () => {},
        }),
      );
    (window as any).renderShelves(true, false);
  });
  const empty = page.locator("#shelf-regression .shelf-empty");
  await expect(empty).toHaveCount(5);
  expect(queries).toHaveLength(5);
  for (const [unknown, adult] of [[false, false], [false, true], [true, true]]) {
    const previous = queries.length;
    await page.evaluate(
      ([unknown, adult]) => (window as any).renderShelves(unknown, adult),
      [unknown, adult],
    );
    await expect.poll(() => queries.length).toBe(previous + 5);
    await expect(empty).toHaveCount(5);
    for (const query of queries.slice(previous)) {
      expect(query.searchParams.get("allow_unknown")).toBe(String(unknown));
      expect(query.searchParams.get("allow_adult")).toBe(String(adult));
    }
  }
  await page.evaluate(() => (window as any).renderShelves(true, true, false));
  // Allow the prop update and its effects to commit without a timing sleep.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(queries).toHaveLength(20);
});
