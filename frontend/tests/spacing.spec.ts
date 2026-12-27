import { test, expect } from "@playwright/test";

// Deliberately ordinary-length synthetic content: stress fixtures live in layout.spec.
const stories = [
  "The Paper Comet",
  "Letters After Rain",
  "A Map of Small Wonders",
].map((title, i) => ({
  id: `rhythm-${i}`,
  title,
  kind: "manga",
  genres: ["Romance", "Fantasy"],
  tropes: [],
  content_rating: "unknown",
  cover_url: null,
  description:
    "Two old friends meet again in a quiet seaside town.\n\n**A new beginning** brings a difficult choice.\n\n### Notes\nAn original synthetic synopsis for layout review.",
  sources: [{ provider: "Publisher", url: "https://publisher.example/book" }],
}));
const taste = {
  preferred_genres: ["Romance"],
  preferred_tropes: ["slow burn"],
  disliked_tropes: ["love triangle"],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_unknown: true,
  allow_adult: false,
  spoiler_safe: true,
  novelty_weight: 0.25,
};

test("ordinary reading states keep a coherent rhythm across responsive sizes", async ({
  page,
}) => {
  test.setTimeout(120000);
  let signedIn = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/login") signedIn = true;
    if (path === "/api/auth/logout") signedIn = false;
    if (path === "/api/auth/me" && !signedIn)
      return route.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (path === "/api/discover") {
      const partial = route.request().postDataJSON().query.includes("partial");
      return route.fulfill({
        json: {
          thread_id: "rhythm-thread",
          message: "Here are a few stories with the mood you described.",
          items: stories.map((title) => ({
            title,
            score: 0,
            signals: {},
            reasons: ["Matches your interest in Romance."],
            cautions: [],
          })),
          warnings: partial
            ? ["A retrieval branch was unavailable; other branches continued."]
            : [],
        },
      });
    }
    const body = path.startsWith("/api/auth/")
      ? {
          user: {
            id: "rhythm-reader",
            email: "rhythm@example.test",
            display_name: "Robin",
          },
        }
      : path === "/api/taste"
        ? taste
        : path === "/api/library"
          ? {
              items: stories.slice(0, 2).map((title) => ({
                title,
                status: "reading",
                progress: 7,
                rating: 9,
                favorite: true,
              })),
            }
          : path === "/api/collections"
            ? {
                items: [
                  {
                    id: "quiet",
                    name: "Quiet evenings",
                    description: "Stories worth returning to.",
                    color: "#b32735",
                    titles: stories.slice(0, 2),
                  },
                ],
              }
            : path === "/api/dna"
              ? {
                  reading_count: 2,
                  axes: [
                    { name: "Romance", value: 0.65 },
                    { name: "Fantasy", value: 0.35 },
                  ],
                  top_genres: ["Romance", "Fantasy"],
                  top_tropes: ["slow burn"],
                  disliked_tropes: ["love triangle"],
                  summary: "",
                }
              : path === "/api/capabilities"
                ? { ocr: true, vision: false }
                : path.startsWith("/api/catalog/")
                  ? stories.find((t) => path.endsWith(t.id))
                  : { items: stories, warnings: [] };
    return route.fulfill({ json: body });
  });
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
    [320, 844],
  ]) {
    await page.setViewportSize({ width, height });
    signedIn = false;
    await page.goto("/");
    await expect(page.locator(".shelf .titlecard").first()).toBeVisible();
    const capture = async (name: string) => {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      });
      // Hints must be visibly separate from controls, not inline baseline spacing.
      const hints = await page.locator("label > small").evaluateAll((nodes) =>
        nodes.map((node) => {
          const field = node.previousElementSibling!;
          return (
            node.getBoundingClientRect().top -
            field.getBoundingClientRect().bottom
          );
        }),
      );
      for (const gap of hints) expect(gap).toBe(8);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const dialog = page.getByRole("dialog");
      if (await dialog.count())
        expect(
          await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth),
        ).toBe(true);
      const path = test.info().outputPath(`${width}-${name}.png`);
      await page.screenshot({ path, fullPage: !(await dialog.count()) });
      await test
        .info()
        .attach(`${width} ${name}`, { path, contentType: "image/png" });
    };
    const nav = async (name: string) => {
      await page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        name === "Explore" ? "Discover manga" : name,
      );
    };
    await capture("home");
    await page
      .getByRole("button", { name: "Content controls", exact: true })
      .click();
    if (width >= 768) {
      const checkboxTops = await page
        .locator(".controls label")
        .evaluateAll((labels) =>
          labels.map((label) => label.getBoundingClientRect().top),
        );
      expect(new Set(checkboxTops).size).toBe(1);
    }
    await capture("content-controls");
    await page
      .getByRole("button", { name: "Content controls", exact: true })
      .click();
    await page
      .getByRole("button", { name: "View all Shoujo essentials" })
      .click();
    await expect(page.locator(".titlecard")).toHaveCount(3);
    await capture("focused-shelf");
    await page.getByPlaceholder("Search by title…").fill("Paper");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.locator(".titlecard")).toHaveCount(3);
    await capture("search");
    await page.locator(".titlecard").first().click();
    await expect(page.locator(".synopsis")).toBeVisible();
    await capture("title-anonymous");
    await page.locator(".synopsis summary").click();
    await capture("synopsis-anonymous");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await capture("sign-in");
    await page
      .getByRole("button", { name: "Create an account", exact: true })
      .click();
    await capture("sign-up");
    await page.getByRole("button", { name: "Sign in instead" }).click();
    await page.getByLabel("Email", { exact: true }).fill("rhythm@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-password");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await nav("My library");
    await expect(page.locator(".libraryrow")).toHaveCount(2);
    await capture("library");
    await page.getByRole("button", { name: "Update reading" }).first().click();
    await expect(
      page.getByLabel("Reading status", { exact: true }),
    ).toBeVisible();
    await capture("title-editor");
    await page
      .locator("dialog")
      .evaluate((e) => (e.scrollTop = e.scrollHeight));
    await capture("title-editor-bottom");
    const editorGap = await page.locator("dialog").evaluate((element) => {
      const form = element.querySelector(".entryform")!.getBoundingClientRect();
      const collection = element
        .querySelector(".title-collection")!
        .getBoundingClientRect();
      return collection.top - form.bottom;
    });
    expect(editorGap).toBe(16);
    await page.keyboard.press("Escape");
    await nav("Collections");
    await expect(page.getByLabel("Rename collection")).toHaveValue(
      "Quiet evenings",
    );
    await capture("collections");
    await page.getByLabel("Rename collection").fill("Stories to revisit");
    await capture("collection-edit");
    await page.locator(".titlecard").first().click();
    await expect(page.getByLabel("Reading status")).toBeVisible();
    await page.locator(".synopsis summary").click();
    await capture("synopsis-authenticated");
    await page.keyboard.press("Escape");
    await nav("Your taste");
    await expect(page.getByLabel("Preferred genres")).toHaveValue("Romance");
    await capture("taste");
    await nav("Reading DNA");
    await expect(page.locator("meter")).toHaveCount(2);
    await capture("dna");
    await nav("Find a story");
    for (const [label, name] of [
      ["Talk it through", "conversation"],
      ["Find a forgotten title", "title-finder"],
      ["From an image", "image-finder"],
    ]) {
      await page.getByRole("button", { name: label, exact: true }).click();
      const separation = await page
        .locator(".discovery-controls")
        .evaluate((element) => {
          const tabs = element.querySelector(".tabs")!.getBoundingClientRect();
          const action = element
            .querySelector(":scope > button")!
            .getBoundingClientRect();
          return Math.max(action.left - tabs.right, action.top - tabs.bottom);
        });
      expect(separation).toBeGreaterThanOrEqual(8);
      await capture(name);
      if (name === "conversation") {
        for (const partial of [false, true]) {
          await page
            .getByLabel("Your story clues")
            .fill(partial ? "partial romance search" : "A thoughtful romance");
          await page
            .getByRole("button", { name: "Find my next chapter" })
            .click();
          await expect(
            page.locator(".discovery-results .titlecard"),
          ).toHaveCount(3);
          await expect(
            page.getByRole("button", { name: "Find my next chapter" }),
          ).toBeEnabled();
          if (partial)
            await expect(
              page.locator(".discovery-results [role=status]"),
            ).toBeVisible();
          const gaps = await page
            .locator(".discovery-results")
            .evaluate((element) => {
              const previous =
                element.previousElementSibling!.getBoundingClientRect();
              const grid = element
                .querySelector(".grid")!
                .getBoundingClientRect();
              const notice = element
                .querySelector("[role=status]")
                ?.getBoundingClientRect();
              return {
                form: element.getBoundingClientRect().top - previous.bottom,
                notice: notice ? grid.top - notice.bottom : null,
              };
            });
          expect(gaps.form).toBe(24);
          if (partial) expect(gaps.notice).toBe(16);
          await capture(partial ? "discovery-partial" : "discovery-results");
        }
      }
    }
    for (const label of ["Privacy", "Terms"]) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await capture(label.toLowerCase());
      await page.keyboard.press("Escape");
    }
    await page.goto("/missing-rhythm-page");
    await capture("404");
  }
});
