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
test("saved story aliases search without bypassing status filters and details explain ratings", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const data =
      path === "/api/auth/me"
        ? { user: { id: "copy", display_name: "Reader" } }
        : path === "/api/taste"
          ? taste
          : path === "/api/library"
            ? {
                items: [
                  {
                    title: story,
                    status: "reading",
                    progress: 2,
                    rating: null,
                    favorite: false,
                  },
                ],
              }
            : path.startsWith("/api/catalog/")
              ? story
              : { items: [] };
    return r.fulfill({ json: data });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "My library", exact: true }).click();
  const search = page.getByLabel("Search your library");
  for (const query of ["  mOoNlIt  ", "月の約束", "reader"]) {
    await search.fill(query);
    await expect(page.locator(".libraryrow")).toHaveCount(1);
  }
  await search.fill("Moonlit");
  await capture(page, "alias-search");
  await page.getByRole("button", { name: "completed (0)" }).click();
  await expect(page.locator(".libraryrow")).toHaveCount(0);
  await page.getByRole("button", { name: "All stories (1)" }).click();
  await page.getByRole("button", { name: "Update reading" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Also known as: Moonlit Promise · 月の約束"),
  ).toBeVisible();
  await expect(
    dialog.getByText("manga · Content rating not confirmed"),
  ).toBeVisible();
  await capture(page, "alternate-title-detail");
});
