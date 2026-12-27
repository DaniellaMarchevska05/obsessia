import { test, expect } from "@playwright/test";
const story = {
  id: "copy-fixture",
  title: "A reader fixture",
  alternative_titles: [
    "Moonlit Promise",
    "月の約束",
    "約束の森で月を待つ少女",
    "La promesse sous la lune",
    "Das Versprechen im Mondlicht",
    "La promesa entre los árboles",
    "달빛 아래의 약속",
    "月光下的约定",
    "Місячна обіцянка",
    "A promessa ao luar",
    "Il giardino delle promesse",
    "Księżycowa obietnica",
    "Slib za měsíčního svitu",
    "A holdfény ígérete",
    "Löftet under månen",
    "Løftet i måneskinnet",
    "Lupaus kuutamossa",
    "De belofte bij maanlicht",
    "Ay Işığındaki Söz",
    "Janji di Bawah Bulan",
    "Lời hứa dưới ánh trăng",
    "คำสัญญาใต้แสงจันทร์",
    "Pangako sa Ilalim ng Buwan",
    "وعد تحت ضوء القمر",
    "הבטחה לאור הירח",
    "चाँदनी में किया वादा",
    "The Promise of the Girl Who Waited in the Garden Beyond the Sleeping City",
    "Letters from the Moonlit Garden — An Alternative Edition",
    "月の約束 ～眠れる街の向こう側～",
    "MoonlitPromiseWithoutSpacesForWrapping",
  ],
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
    if (name === "alternate-title-expanded") {
      const list = page.locator(".other-titles ul");
      const columns = await list
        .locator("li")
        .evaluateAll(
          (items) =>
            new Set(
              items.map((item) =>
                Math.round(item.getBoundingClientRect().left),
              ),
            ).size,
        );
      expect(columns).toBe(width >= 640 ? 2 : 1);
      expect(
        await list.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    }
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
  const aliases = dialog.locator(".other-titles");
  await expect(aliases.locator("summary")).toHaveText("Other titles");
  await expect(aliases).not.toHaveAttribute("open");
  await expect(aliases.locator("li").first()).not.toBeVisible();
  await expect(
    dialog.getByText("manga · Content rating not confirmed"),
  ).toBeVisible();
  await capture(page, "alternate-title-collapsed");
  await aliases.locator("summary").click();
  await expect(aliases).toHaveAttribute("open", "");
  await expect(aliases.locator("li")).toHaveText(story.alternative_titles);
  await expect(aliases.locator("li").first()).toBeVisible();
  await capture(page, "alternate-title-expanded");
});
