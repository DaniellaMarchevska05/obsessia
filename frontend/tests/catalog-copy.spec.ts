import { test, expect } from "@playwright/test";
const story = {
  id: "copy-fixture",
  title: "A reader fixture",
  alternative_titles: ["Moonlit Promise", "月の約束"],
  kind: "manga",
  content_rating: "unknown",
  genres: ["Romance"],
  tropes: [],
  cover_url: null,
  description: "A test synopsis.",
  sources: [],
};
const taste = {
  preferred_genres: ["Romance"],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_adult: false,
  allow_unknown: true,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
async function capture(page: import("@playwright/test").Page, name: string) {
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const path = test.info().outputPath(`${name}-${width}.png`);
    await page.screenshot({
      path,
      fullPage: !(await page.getByRole("dialog").count()),
    });
    await test
      .info()
      .attach(`${name}-${width}`, { path, contentType: "image/png" });
  }
}
test("catalog diagnostics become only known reader notices and can recover", async ({
  page,
}) => {
  let partial = true;
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    return r.fulfill({
      json: {
        items: [story],
        warnings: partial
          ? [
              "MangaUpdates reports a partial or limited response.",
              "SECRET MCP stack trace",
              "Catalog retrieval is bounded; additional provider pages may exist.",
            ]
          : [],
      },
    });
  });
  await page.goto("/");
  const shelf = page.getByRole("region", { name: "Shoujo essentials" });
  await expect(shelf).toContainText("Some stories could not be loaded.");
  await expect(page.getByText("SECRET MCP stack trace")).toHaveCount(0);
  await expect(page.locator(".catalog-notes")).toHaveCount(0);
  await capture(page, "partial-catalog");
  partial = false;
  await shelf
    .getByRole("button", { name: "Try loading Shoujo essentials again" })
    .click();
  await expect(shelf.getByRole("status")).toHaveCount(0);
  await page
    .getByRole("button", { name: "View all Shoujo essentials" })
    .click();
  await expect(page.locator(".titlecard")).toHaveCount(1);
  await expect(page.getByText("Catalog notes", { exact: false })).toHaveCount(
    0,
  );
});
test("recognized empty outage gives a useful retry without raw notes", async ({
  page,
}) => {
  await page.route("**/api/**", (r) =>
    r.request().url().includes("/auth/me")
      ? r.fulfill({ status: 401, json: { detail: "Anonymous" } })
      : r.fulfill({
          json: {
            items: [],
            warnings: [
              "Catalog unavailable: configure a MangaUpdates MCP server.",
              "arbitrary debug message",
            ],
          },
        }),
  );
  await page.goto("/");
  const shelf = page.getByRole("region", { name: "Shoujo essentials" });
  await expect(shelf).toContainText("Stories could not be loaded right now.");
  await expect(
    shelf.getByRole("button", { name: "Try loading Shoujo essentials again" }),
  ).toBeVisible();
  await expect(page.getByText("arbitrary debug message")).toHaveCount(0);
  await expect(shelf.locator(".shelf-empty")).toHaveCount(0);
  await expect(
    shelf.getByRole("button", { name: "Review content controls" }),
  ).toHaveCount(0);
});

test("empty search, restricted catalog and unavailable catalog have distinct recovery", async ({
  page,
}) => {
  let unavailable = false;
  await page.route("**/api/**", (r) =>
    r.request().url().includes("/auth/me")
      ? r.fulfill({ status: 401, json: { detail: "Anonymous" } })
      : r.fulfill({
          json: {
            items: [],
            warnings: unavailable
              ? [
                  "A catalog provider is unavailable; results may be incomplete.",
                ]
              : [],
          },
        }),
  );
  await page.goto("/");
  await page.getByLabel("Search titles", { exact: true }).fill("No such title");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No matching stories" }),
  ).toBeVisible();
  await capture(page, "empty-search");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(
    page.getByRole("region", { name: "Shoujo essentials" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "No stories match your content choices",
    }),
  ).toBeVisible();
  await capture(page, "restricted-catalog");
  unavailable = true;
  await page.getByRole("button", { name: "Manhwa", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Stories are unavailable right now" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Choose what appears in your catalog"),
  ).toHaveCount(0);
});
