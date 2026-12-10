import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me")
      return route.fulfill({
        status: 401,
        json: { detail: "Sign in required" },
      });
    if (url.pathname === "/api/catalog")
      return route.fulfill({
        json: { items: [], warnings: [], sources: [], has_more: false },
      });
    return route.fulfill({ json: { vision: false } });
  });
  await page.goto("/");
});
test("unknown content is an explicit choice independent of BL", async ({
  page,
}) => {
  await expect(
    page.getByText("Unrated included", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .first()
    .click();
  const request = page.waitForRequest((r) =>
    r.url().includes("allow_unknown=false"),
  );
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  expect((await request).url()).toContain("allow_adult=false");
  await page.getByRole("button", { name: "BL", exact: true }).click();
  await expect(page.getByLabel("Include adult content")).toBeVisible();
  await expect(page.getByLabel("Include adult content")).not.toBeChecked();
  const evidence = test
    .info()
    .outputPath("content-controls-after-category.png");
  await page.screenshot({ path: evidence, fullPage: true });
  await test
    .info()
    .attach("Content controls after category", {
      path: evidence,
      contentType: "image/png",
    });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("private reading room requires auth and dialog supports escape", async ({
  page,
}) => {
  await page.getByRole("button", { name: "My library" }).click();
  await expect(page.getByText("Sign in to your library")).toBeVisible();
  await page.getByRole("button", { name: "Sign in or create account" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("provider failures have a retry state", async ({ page }) => {
  await page.route("**/api/catalog?**", (r) =>
    r.fulfill({
      status: 503,
      json: { detail: "Catalog provider is unavailable" },
    }),
  );
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Something went wrong. Please try again.",
  );
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("recommendations preserve grounded reasons and cautions", async ({
  page,
}) => {
  await page.route("**/api/recommendations?**", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            title: {
              id: "fixture:1",
              title: "Test fixture title",
              kind: "manga",
              content_rating: "safe",
              genres: ["Drama"],
              tropes: [],
              cover_url: null,
              description: "Fixture only",
              sources: [],
            },
            score: 1.5,
            reasons: ["Matches your saved genre preference"],
            cautions: ["Rating metadata is limited"],
            signals: { genre: 1 },
          },
        ],
        warnings: [],
        strategy: "test",
      },
    }),
  );
  await page.getByRole("button", { name: "For you", exact: true }).click();
  await page.getByText("Why this story?").click();
  await expect(
    page.getByText("Matches your saved genre preference"),
  ).toBeVisible();
  await expect(
    page.getByText("Content note: This story has no confirmed content rating."),
  ).toBeVisible();
  await expect(page.getByText("Ranking signal:", { exact: false })).toHaveCount(
    0,
  );
});

test("image upload remains available without exposing technical capability copy", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (r) =>
    r.fulfill({
      json: {
        user: {
          id: "fixture-user",
          email: "fixture@example.test",
          display_name: "Fixture reader",
        },
      },
    }),
  );
  await page.route("**/api/capabilities", (r) =>
    r.fulfill({ json: { ocr: true, vision: false } }),
  );
  await page.route("**/api/taste", (r) =>
    r.fulfill({
      json: {
        preferred_genres: [],
        preferred_tropes: [],
        disliked_tropes: [],
        preferred_settings: [],
        preferred_archetypes: [],
        dealbreakers: [],
        allow_adult: false,
        allow_unknown: false,
        spoiler_safe: true,
        novelty_weight: 0.25,
      },
    }),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await page.getByRole("button", { name: "From an image" }).click();
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Extra clues (optional)")).toBeVisible();
  await expect(page.getByLabel("Image capabilities")).toHaveCount(0);
});

test("account sign out is accessible in the topbar and clears private access", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (r) =>
    r.fulfill({
      json: {
        user: {
          id: "fixture-user",
          email: "fixture@example.test",
          display_name: "Fixture reader",
        },
      },
    }),
  );
  await page.route("**/api/taste", (r) =>
    r.fulfill({
      json: {
        preferred_genres: [],
        preferred_tropes: [],
        disliked_tropes: [],
        preferred_settings: [],
        preferred_archetypes: [],
        dealbreakers: [],
        allow_adult: false,
        allow_unknown: false,
        spoiler_safe: true,
        novelty_weight: 0.25,
      },
    }),
  );
  await page.route("**/api/auth/logout", (r) =>
    r.fulfill({ json: { ok: true } }),
  );
  await page.reload();
  const signout = page
    .locator(".topbar")
    .getByRole("button", { name: "Sign out", exact: true });
  await expect(signout).toBeVisible();
  await expect(signout).toBeEnabled();
  await signout.click();
  await expect(
    page.locator(".topbar").getByRole("button", { name: "Sign in" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "My library", exact: false }).click();
  await expect(page.getByText("Sign in to your library")).toBeVisible();
});
