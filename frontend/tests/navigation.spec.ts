import { test, expect, type Page } from "@playwright/test";
const taste = {
  preferred_genres: [],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_unknown: false,
  allow_adult: false,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
const title = {
  id: "route-story",
  title: "Synthetic navigation story",
  kind: "manga",
  content_rating: "safe",
  genres: [],
  tropes: [],
  cover_url: null,
  sources: [],
  description: "Test synopsis.",
};
async function setup(page: Page, signedIn = true) {
  const state = { signedIn, catalogs: [] as URL[] };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/login") state.signedIn = true;
    if (path === "/api/auth/logout") state.signedIn = false;
    if (path === "/api/auth/me" && !state.signedIn)
      return route.fulfill({ status: 401, json: {} });
    if (path === "/api/catalog" || path === "/api/recommendations")
      state.catalogs.push(new URL(route.request().url()));
    return route.fulfill({
      json:
        path === "/api/auth/me" || path === "/api/auth/login"
          ? {
              user: {
                id: "route-reader",
                display_name: "Reader",
                email: "reader@example.test",
              },
            }
          : path === "/api/taste"
            ? taste
            : path === "/api/dna"
              ? {
                  reading_count: 0,
                  axes: [],
                  top_genres: [],
                  top_tropes: [],
                  disliked_tropes: [],
                }
              : path === "/api/library"
                ? {
                    items: [
                      {
                        title,
                        status: "reading",
                        progress: 1,
                        favorite: false,
                        rating: null,
                      },
                    ],
                  }
                : path === "/api/catalog"
                  ? { items: [title], warnings: [] }
                  : { items: [] },
    });
  });
  return state;
}
async function nav(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: true })
    .click();
}
const pages = [
  ["Find a story", "discover"],
  ["My library", "library"],
  ["Collections", "collections"],
  ["Your taste", "taste"],
  ["Reading DNA", "dna"],
  ["Explore", null],
] as const;

test("all six pages and image mode survive actual reloads", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  for (const [name, slug] of pages) {
    await nav(page, name);
    if (slug === "discover")
      await page
        .getByRole("button", { name: "From an image", exact: true })
        .click();
    expect(new URL(page.url()).searchParams.get("page")).toBe(slug);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      name === "Explore" ? "Discover manga" : name,
    );
    await expect(
      page.getByRole("navigation").getByRole("button", { name, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    if (slug === "discover") {
      await expect(
        page.getByRole("button", { name: "From an image", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("button", { name: "Add an image", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Find a forgotten title", exact: true })
        .click();
      await page.reload();
      await expect(
        page.getByRole("button", {
          name: "Find a forgotten title",
          exact: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
    }
  }
});

test("deep-linked image discovery reloads without persisting selected bytes or private clues", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/?page=discover&mode=image#main");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Extra clues (optional)").fill("PRIVATE_IMAGE_CLUE");
  await page.locator("input[type=file]").setInputFiles({
    name: "PRIVATE_FILENAME.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0LsAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator(".image-preview img")).toBeVisible();
  expect(page.url()).not.toContain("PRIVATE");
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, history.state]),
    ),
  ).not.toContain("PRIVATE");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Extra clues (optional)")).toHaveValue("");
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("#main");
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const path = test.info().outputPath(`fixture-restored-image-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test.info().attach(`Restored image fixture ${width}`, {
      path,
      contentType: "image/png",
    });
  }
});

test("editorial shelf category view and committed search restore without keystroke history", async ({
  page,
}) => {
  const state = await setup(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: "View all Shoujo essentials" })
    .click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Shoujo essentials",
  );
  expect(state.catalogs.at(-1)!.searchParams.get("shelf")).toBe("shoujo");
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  await page.getByRole("button", { name: "Hidden gems", exact: true }).click();
  const before = await page.evaluate(() => history.length);
  const oldUrl = page.url();
  await page
    .getByRole("textbox", { name: "Search titles" })
    .fill("  moon garden  ");
  expect(page.url()).toBe(oldUrl);
  expect(await page.evaluate(() => history.length)).toBe(before);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Search titles" }),
  ).toHaveValue("moon garden");
  await expect(
    page.getByRole("button", { name: "Manga", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Hidden gems", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(new URL(page.url()).searchParams.has("shelf")).toBe(false);
  await page.goBack();
  await expect(
    page.getByRole("textbox", { name: "Search titles" }),
  ).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Manga", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await expect(
    page.getByRole("textbox", { name: "Search titles" }),
  ).toHaveValue("moon garden");
  await page.getByRole("button", { name: "For you", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "For you", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("Back Forward restores page and mode without extra entries or hidden image intake", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  const initial = await page.evaluate(() => history.length);
  await nav(page, "Find a story");
  await page
    .getByRole("button", { name: "From an image", exact: true })
    .click();
  await nav(page, "Explore");
  expect(await page.evaluate(() => history.length)).toBe(initial + 3);
  const prevented = await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["test"], "hidden.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "Talk it through" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await expect(
    page.getByRole("button", { name: "From an image", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Discover manga",
  );
  expect(await page.evaluate(() => history.length)).toBe(initial + 3);
});

test("malformed navigation canonicalizes safely without changing content permissions", async ({
  page,
}) => {
  const state = await setup(page);
  await page.goto(
    "/?page=bad&mode=bad&category=bad&view=bad&shelf=bad&gems=yes&allow_adult=true&allow_unknown=true&token=PRIVATE&q=" +
      "a".repeat(250) +
      "#main",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Discover manga",
  );
  await expect(
    page.getByRole("textbox", { name: "Search titles" }),
  ).toHaveValue("a".repeat(200));
  await expect(page.locator(".titlecard").first()).toBeVisible();
  expect([...new URL(page.url()).searchParams.keys()]).toEqual(["q"]);
  expect(new URL(page.url()).hash).toBe("#main");
  expect(
    state.catalogs.every(
      (url) =>
        url.searchParams.get("allow_adult") === "false" &&
        url.searchParams.get("allow_unknown") === "false",
    ),
  ).toBe(true);
  await page.goto("/?shelf=shoujo&category=manhwa&gems=1&q=conflict");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Shoujo essentials",
  );
  expect(new URL(page.url()).search).toBe("?shelf=shoujo");
});

test("protected deep links retain their target through sign-in and clear private access on sign-out", async ({
  page,
}) => {
  const state = await setup(page, false);
  for (const [name, slug] of pages.filter(([, slug]) =>
    ["library", "collections", "taste", "dna"].includes(slug || ""),
  )) {
    state.signedIn = false;
    await page.goto("/?page=" + slug);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await page
      .getByRole("button", { name: "Sign in or create account" })
      .click();
    await page.getByLabel("Email", { exact: true }).fill("reader@example.test");
    await page.getByLabel("Password", { exact: true }).fill("valid-password");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".account-name")).toHaveText("Reader");
    expect(new URL(page.url()).searchParams.get("page")).toBe(slug);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Sign in or create account" }),
    ).toBeVisible();
    await expect(page.locator(".libraryrow")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("page")).toBe(slug);
  }
});
