import { test, expect, type Page } from "@playwright/test";
const title = {
  id: "feedback-story",
  title: "Letters After Rain",
  kind: "manga",
  genres: ["Romance"],
  tropes: [],
  content_rating: "unknown",
  cover_url: null,
  description: "An original synthetic synopsis for feedback review.",
  sources: [],
};
const taste = {
  preferred_genres: [],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_unknown: true,
  allow_adult: false,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
async function setup(page: Page) {
  const state = { fail: "", writes: [] as { path: string; data: any }[] };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname,
      method = r.request().method();
    if (method !== "GET")
      state.writes.push({ path, data: r.request().postDataJSON() });
    if (state.fail === `${method} ${path}`)
      return r.fulfill({
        status: 503,
        json: { detail: "PRIVATE_FEEDBACK_CANARY" },
      });
    const data =
      path === "/api/auth/me"
        ? {
            user: {
              id: "reader",
              display_name: "Robin",
              email: "reader@example.test",
            },
          }
        : path === "/api/taste"
          ? taste
          : path === "/api/catalog"
            ? {
                items: [title],
                warnings: [],
                has_more: false,
                next_cursor: null,
              }
            : path.startsWith("/api/catalog/")
              ? title
              : path === "/api/library"
                ? {
                    items: [
                      {
                        title,
                        status: "reading",
                        progress: 7,
                        rating: 9,
                        favorite: true,
                      },
                    ],
                  }
                : path === "/api/collections"
                  ? {
                      items: [
                        {
                          id: "quiet",
                          name: "Quiet evenings",
                          description: "Stories to return to.",
                          color: "#b32735",
                          titles: [title],
                        },
                      ],
                    }
                  : { items: [] };
    return r.fulfill({ json: data });
  });
  await page.goto("/");
  await expect(page.locator(".titlecard").first()).toBeVisible();
  return state;
}
async function nav(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: true })
    .click();
}
async function feedbackCapture(page: Page, name: string) {
  const alert = page.getByRole("alert").first();
  await expect(alert).toBeVisible();
  await expect(page.getByText("PRIVATE_FEEDBACK_CANARY")).toHaveCount(0);
  await expect(alert.locator("p button")).toHaveCount(0);
  const box = await alert.evaluate((e) => {
    const message = e.querySelector("p")!.getBoundingClientRect(),
      actions = e.querySelector(".feedback-actions")!.getBoundingClientRect();
    return {
      gap: actions.top - message.bottom,
      left: actions.left - message.left,
    };
  });
  expect(box.gap).toBe(8);
  expect(box.left).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  if (name.endsWith("taste-error") || name.endsWith("discovery-error")) {
    const geometry = await alert.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const action = element.nextElementSibling!.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
        gap: action.top - box.bottom,
        height: innerHeight,
      };
    });
    expect(geometry.top).toBeGreaterThanOrEqual(0);
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.height);
    expect(geometry.gap).toBe(name.endsWith("taste-error") ? 24 : 16);
  }
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: "image/png" });
}

test("shared feedback separates recovery actions across pages and dialogs", async ({
  page,
}) => {
  test.setTimeout(120000);
  const state = await setup(page);
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    state.fail = "GET /api/catalog";
    // Each viewport starts at home; reload now intentionally preserves the last route.
    await page.goto("/");
    await feedbackCapture(page, `${width}-shelf-error`);
    await page
      .getByRole("button", { name: "View all Shoujo essentials" })
      .click();
    await feedbackCapture(page, `${width}-catalog-error`);
    state.fail = "";
    await nav(page, "Collections");
    await expect(page.getByLabel("Rename collection")).toBeVisible();
    state.fail = "POST /api/collections";
    await page
      .getByLabel("Collection name", { exact: true })
      .fill("Rainy afternoons");
    await page.getByRole("button", { name: "Create shelf" }).click();
    await feedbackCapture(page, `${width}-collections-error`);
    state.fail = "";
    await nav(page, "Your taste");
    await expect(
      page.getByRole("button", { name: "Save my taste" }),
    ).toBeEnabled();
    state.fail = "PUT /api/taste";
    await page.getByRole("button", { name: "Save my taste" }).click();
    await feedbackCapture(page, `${width}-taste-error`);
    state.fail = "";
    await nav(page, "My library");
    await expect(
      page.getByRole("button", { name: "Update reading" }),
    ).toBeVisible();
    state.fail = "GET /api/catalog/feedback-story";
    await page.getByRole("button", { name: "Update reading" }).click();
    await feedbackCapture(page, `${width}-details-error`);
    await page.keyboard.press("Escape");
    state.fail = "";
    await page.getByRole("button", { name: "Update reading" }).click();
    await expect(page.getByLabel("Chapters read", { exact: true })).toBeVisible();
    state.fail = "PUT /api/library/feedback-story";
    await page.getByRole("button", { name: "Save reading" }).click();
    await feedbackCapture(page, `${width}-reading-error`);
    await page.keyboard.press("Escape");
    state.fail = "";
    await nav(page, "Find a story");
    await page.getByLabel("Your story clues").fill("A thoughtful romance");
    state.fail = "POST /api/discover";
    await page.getByRole("button", { name: "Find my next chapter" }).click();
    await feedbackCapture(page, `${width}-discovery-error`);
    state.fail = "";
  }
});

test("editing failed taste collection or reading forms discards retries and resubmits current fields", async ({
  page,
}) => {
  const state = await setup(page);
  await nav(page, "Your taste");
  state.fail = "PUT /api/taste";
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(page.getByRole("button", { name: "Retry save" })).toBeVisible();
  await page.getByLabel("Preferred genres").fill("Fantasy");
  await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  expect(state.writes.filter((w) => w.path === "/api/taste")).toHaveLength(1);
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.writes.at(-1)?.data.preferred_genres).toEqual(["Fantasy"]);
  state.fail = "";
  await nav(page, "Collections");
  state.fail = "PATCH /api/collections/quiet";
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Rename collection").fill("");
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toHaveCount(0);
  const count = state.writes.length;
  await page.getByRole("button", { name: "Save changes" }).click();
  expect(state.writes).toHaveLength(count);
  await page.getByLabel("Rename collection").fill("New name");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.writes.at(-1)?.data.name).toBe("New name");
  state.fail = "";
  await nav(page, "My library");
  await page.getByRole("button", { name: "Update reading" }).click();
  await expect(page.getByLabel("Chapters read", { exact: true })).toBeVisible();
  state.fail = "PUT /api/library/feedback-story";
  await page.getByRole("button", { name: "Save reading" }).click();
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Chapters read", { exact: true }).fill("-1");
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toHaveCount(0);
  const before = state.writes.length;
  await page.getByRole("button", { name: "Save reading" }).click();
  expect(state.writes).toHaveLength(before);
  await page.getByLabel("Chapters read", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Save reading" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.writes.at(-1)?.data.progress).toBe(12);
});

test("editing a pending taste save keeps late failure visible without a discarded retry", async ({
  page,
}) => {
  const state = await setup(page);
  await nav(page, "Your taste");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  await page.route("**/api/taste", async (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: taste });
    calls++;
    await pending;
    return route.fulfill({ status: 503, json: { detail: "PRIVATE_CANARY" } });
  });
  await page.getByLabel("Preferred genres").fill("Romance");
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(
    page.getByRole("button", { name: "Save my taste" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save my taste" })).toHaveCSS(
    "cursor",
    "default",
  );
  await page.getByLabel("Preferred genres").fill("Fantasy");
  release();
  await expect(page.getByRole("alert")).toContainText("Something went wrong.");
  await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save my taste" }),
  ).toBeEnabled();
  expect(calls).toBe(1);
  await page.route("**/api/taste", (route) => {
    expect(route.request().postDataJSON().preferred_genres).toEqual([
      "Fantasy",
    ]);
    return route.fulfill({ json: taste });
  });
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
