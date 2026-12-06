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
test("recommendation reasons and content cautions stay useful without scoring diagnostics", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const data =
      path === "/api/auth/me"
        ? { user: { id: "copy", display_name: "Reader" } }
        : path === "/api/taste"
          ? taste
          : path === "/api/recommendations"
            ? {
                items: [
                  {
                    title: story,
                    score: 9.123,
                    signals: { rating_evidence: 4 },
                    reasons: [
                      "Matches your genres: Romance.",
                      "Shares themes with your favorites.",
                      "Already present in your reading or feedback history.",
                      "Provider reports 4 rating votes; lower counts receive a discovery boost.",
                    ],
                    cautions: [
                      "Content rating unknown; included by your explicit preference.",
                      "Popularity evidence unavailable.",
                      "Contains violence.",
                    ],
                  },
                ],
              }
            : path === "/api/dna"
              ? {
                  reading_count: 3,
                  summary: "weighted algorithm diagnostic",
                  axes: [{ name: "Romance", value: 0.75 }],
                  top_genres: ["Romance"],
                  top_tropes: [],
                  disliked_tropes: [],
                }
              : { items: [] };
    return r.fulfill({ json: data });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "For you", exact: true }).click();
  await page.getByText("Why this story?").click();
  await expect(page.getByText("Matches your genres: Romance.")).toBeVisible();
  await expect(
    page.getByText("Shares themes with your favorites."),
  ).toBeVisible();
  await expect(
    page.getByText("Content note: Contains violence."),
  ).toBeVisible();
  await expect(
    page.getByText("Content note: This story has no confirmed content rating."),
  ).toBeVisible();
  await expect(page.locator(".reason")).not.toContainText(
    /Ranking signal|9.123|Provider reports|Popularity evidence/,
  );
  await expect(
    page.getByText("This story is already in your library or feedback history."),
  ).toBeVisible();
  await expect(page.locator(".reason")).not.toContainText("From your reading history.");
  await capture(page, "recommendation");
  await page.getByRole("button", { name: "Reading DNA", exact: true }).click();
  await expect(page.getByRole("meter")).toHaveAttribute("value", "0.75");
  await expect(page.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    "75% preference share",
  );
  await expect(page.locator(".dna-bar label")).toHaveText("Romance");
  await expect(page.locator(".dna")).not.toContainText(
    "weighted algorithm diagnostic",
  );
  await capture(page, "reading-preferences");
  await page.getByRole("button", { name: "Your taste", exact: true }).click();
  await expect(page.getByLabel("Allow adult content")).not.toBeChecked();
  await expect(page.getByLabel("Allow unknown content ratings")).toBeChecked();
  await capture(page, "taste");
});
