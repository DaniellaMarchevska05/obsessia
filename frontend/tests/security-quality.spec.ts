import { test, expect, type Page } from "@playwright/test";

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
const title = {
  id: "unrated-fixture",
  title: "Rain over the Station",
  kind: "manga",
  description: "An original test story.",
  genres: ["Drama"],
  tropes: [],
  content_rating: "unknown",
  cover_url: null,
  sources: [],
};
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function setup(page: Page) {
  const state = {
    taste: { ...taste },
    holdReads: null as ReturnType<typeof gate> | null,
    holdSave: null as ReturnType<typeof gate> | null,
    writes: [] as (typeof taste)[],
    failSave: false,
    policyReads: [] as string[],
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: { user: { id: "quality", display_name: "Test reader" } },
      });
    if (path === "/api/taste") {
      if (route.request().method() === "PUT") {
        const payload = route.request().postDataJSON();
        state.writes.push(payload);
        await state.holdSave?.promise;
        if (state.failSave) return route.fulfill({ status: 503, json: {} });
        state.taste = payload;
      }
      return route.fulfill({ json: state.taste });
    }
    if (path === "/api/discover")
      return route.fulfill({
        json: {
          message: "A possible story for this test.",
          items: [{ title, reasons: [], cautions: [], signals: {}, score: 1 }],
          warnings: [],
          thread_id: "quality-thread",
        },
      });
    if (
      [
        "/api/library",
        "/api/collections",
        "/api/dna",
        "/api/recommendations",
      ].includes(path)
    ) {
      state.policyReads.push(path);
      await state.holdReads?.promise;
      const visible =
        state.taste.allow_unknown &&
        ![...state.taste.disliked_tropes, ...state.taste.dealbreakers].includes(
          "Drama",
        );
      if (path === "/api/dna")
        return route.fulfill({
          json: {
            reading_count: visible ? 1 : 0,
            axes: visible ? [{ name: "Drama", value: 1 }] : [],
            top_genres: visible ? ["Drama"] : [],
            top_tropes: [],
            disliked_tropes: [],
          },
        });
      if (path === "/api/recommendations")
        return route.fulfill({
          json: {
            items: visible
              ? [{ title, reasons: [], cautions: [], signals: {}, score: 1 }]
              : [],
            warnings: [],
          },
        });
      return route.fulfill({
        json: {
          items: !visible
            ? []
            : path === "/api/library"
              ? [
                  {
                    title,
                    status: "reading",
                    progress: 3,
                    rating: null,
                    favorite: false,
                  },
                ]
              : [
                  {
                    id: "shelf",
                    name: "Rainy evenings",
                    description: "",
                    color: "#b32735",
                    title_ids: [title.id],
                    titles: [title],
                  },
                ],
        },
      });
    }
    return route.fulfill({ json: { items: [], warnings: [] } });
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Content controls", exact: true }),
  ).toContainText("Unrated included");
  return state;
}
async function nav(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: true })
    .click();
}

test("tightening content choices discards cached discovery and private artwork before delayed reloads", async ({
  page,
}) => {
  const state = await setup(page);
  await nav(page, "Find a story");
  await page.getByLabel("Your story clues").fill("A rainy evening");
  await page.getByRole("button", { name: "Find my next chapter" }).click();
  await expect(page.getByRole("heading", { name: title.title })).toBeVisible();
  for (const name of ["My library", "Collections"]) {
    await nav(page, name);
    await expect(
      page.getByRole("heading", { name: title.title, exact: true }),
    ).toBeVisible();
  }
  await nav(page, "Explore");
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await expect.poll(() => state.writes.length).toBe(1);
  state.holdReads = gate();
  await nav(page, "Find a story");
  await expect(page.getByRole("heading", { name: title.title })).toHaveCount(0);
  for (const name of ["My library", "Collections"]) {
    await nav(page, name);
    await expect(
      page.getByRole("heading", { name: title.title, exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".cover")).toHaveCount(0);
  }
  state.holdReads.release();
});

test("successful delayed taste save preserves edits made while saving", async ({
  page,
}) => {
  const state = await setup(page);
  await nav(page, "Your taste");
  const field = page.getByLabel("Preferred genres");
  await field.fill("Drama");
  state.holdSave = gate();
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await field.fill("Fantasy");
  await page.getByLabel("Allow unknown content ratings").uncheck();
  state.holdSave.release();
  await expect(page.getByText("Your preferences are saved.")).toBeVisible();
  await expect(field).toHaveValue("Fantasy");
  await expect(
    page.getByLabel("Allow unknown content ratings"),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].preferred_genres).toEqual(["Fantasy"]);
  expect(state.writes[1].allow_unknown).toBe(false);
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
    const path = test.info().outputPath(`taste-preserved-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Taste preserved ${width}`, { path, contentType: "image/png" });
  }
});

test("malformed preference responses fail closed and can be retried", async ({
  page,
}) => {
  await setup(page);
  await expect(page.locator(".shelf-empty")).toHaveCount(5);
  let reads = 0;
  let catalogReads = 0;
  await page.route("**/api/taste", (route) => {
    reads++;
    return route.fulfill({
      json: reads === 1 ? { ...taste, allow_unknown: "false" } : taste,
    });
  });
  await page.route("**/api/catalog?**", (route) => {
    catalogReads++;
    return route.fulfill({ json: { items: [], warnings: [] } });
  });
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Retry preferences" }),
  ).toBeVisible();
  expect(catalogReads).toBe(0);
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await expect(page.getByLabel("Include adult content")).toBeDisabled();
  await page.getByRole("button", { name: "Retry preferences" }).click();
  await expect(page.getByLabel("Include adult content")).toBeEnabled();
  await expect.poll(() => catalogReads).toBe(5);
});

test("malformed saved lists show safe recovery instead of crashing rendering", async ({
  page,
}) => {
  await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let reads = 0;
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: { items: ++reads === 1 ? [null] : [] },
    }),
  );
  await nav(page, "My library");
  await expect(page.getByRole("alert")).toContainText(
    "We couldn't load this response. Please try again.",
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Your first chapter starts here." }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("failed content save blocks discovery until current choices are saved", async ({
  page,
}) => {
  const state = await setup(page);
  await page.route("**/api/taste", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: state.taste }),
  );
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await expect(
    page.getByRole("button", { name: "Retry content controls" }),
  ).toBeVisible();
  await nav(page, "Find a story");
  await expect(
    page.getByRole("button", { name: "Find my next chapter" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Review content controls" }).click();
  await expect(
    page.getByRole("button", { name: "Retry content controls" }),
  ).toBeVisible();
  await page.unroute("**/api/taste");
  await page.getByRole("button", { name: "Retry content controls" }).click();
  await expect(
    page.getByRole("button", { name: "Retry content controls" }),
  ).toHaveCount(0);
  await nav(page, "Find a story");
  await expect(
    page.getByRole("button", { name: "Find my next chapter" }),
  ).toBeEnabled();
});

for (const label of ["Disliked tropes", "Dealbreakers"]) {
  test(`saved ${label} invalidate cached private results while unsaved drafts do not`, async ({
    page,
  }) => {
    const state = await setup(page);
    await nav(page, "Find a story");
    await page
      .getByLabel("Your story clues")
      .fill("A story for a rainy evening");
    await page.getByRole("button", { name: "Find my next chapter" }).click();
    await expect(
      page.getByRole("heading", { name: title.title }),
    ).toBeVisible();
    for (const name of ["My library", "Collections"]) {
      await nav(page, name);
      await expect(
        page.getByRole("heading", { name: title.title }),
      ).toBeVisible();
    }
    await nav(page, "Your taste");
    await page.getByLabel(label, { exact: true }).fill("Drama");
    await nav(page, "Find a story");
    await expect(
      page.getByRole("heading", { name: title.title }),
    ).toBeVisible();
    await nav(page, "Your taste");
    await page.getByLabel(label, { exact: true }).fill("Drama");
    await page.getByRole("button", { name: "Save my taste" }).click();
    await expect(page.getByText("Your preferences are saved.")).toBeVisible();
    state.holdReads = gate();
    await nav(page, "Find a story");
    await expect(page.getByRole("heading", { name: title.title })).toHaveCount(
      0,
    );
    for (const name of ["My library", "Collections"]) {
      await nav(page, name);
      await expect(
        page.getByRole("heading", { name: title.title }),
      ).toHaveCount(0);
      await expect(page.locator(".cover")).toHaveCount(0);
    }
    state.holdReads.release();
  });
}

test("saving spoiler preference clears earlier discovery explanations", async ({
  page,
}) => {
  await setup(page);
  await nav(page, "Find a story");
  await page.getByLabel("Your story clues").fill("A story for a rainy evening");
  await page.getByRole("button", { name: "Find my next chapter" }).click();
  await expect(page.getByText("A possible story for this test.")).toBeVisible();
  await nav(page, "Your taste");
  await page.getByLabel("Avoid spoilers in recommendations").uncheck();
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(page.getByText("Your preferences are saved.")).toBeVisible();
  await nav(page, "Find a story");
  await expect(page.getByText("A possible story for this test.")).toHaveCount(
    0,
  );
});

for (const [view, endpoint] of [
  ["My library", "/api/library"],
  ["Collections", "/api/collections"],
  ["Reading DNA", "/api/dna"],
  ["For you", "/api/recommendations"],
]) {
  test(`pending and failed content saves gate ${view} reads and rendering until confirmed recovery`, async ({
    page,
  }) => {
    const state = await setup(page);
    const open = async () => {
      await nav(page, view === "For you" ? "Explore" : view);
      if (view === "For you")
        await page
          .getByRole("button", { name: "For you", exact: true })
          .click();
    };
    await open();
    await expect
      .poll(() => state.policyReads.filter((path) => path === endpoint).length)
      .toBe(1);
    if (view === "Reading DNA")
      await expect(page.locator(".dna")).toContainText("Drama");
    else
      await expect(
        page.getByRole("heading", { name: title.title }),
      ).toBeVisible();

    await nav(page, "Explore");
    await page.getByRole("button", { name: "Browse", exact: true }).click();
    // Start another read under the old persisted policy and hold its response.
    state.holdReads = gate();
    await open();
    await expect
      .poll(() => state.policyReads.filter((path) => path === endpoint).length)
      .toBe(2);
    await nav(page, "Explore");
    await page.getByRole("button", { name: "Browse", exact: true }).click();
    state.holdSave = gate();
    state.failSave = true;
    await page
      .getByRole("button", { name: "Content controls", exact: true })
      .click();
    await page
      .getByLabel("Include titles with unknown content ratings")
      .uncheck();
    await expect.poll(() => state.writes.length).toBe(1);
    state.holdReads.release();
    state.holdReads = null;
    const readsBeforeSave = state.policyReads.filter(
      (path) => path === endpoint,
    ).length;
    await open();
    await expect(page.getByRole("status")).toHaveText(
      "Saving your content choices…",
    );
    await expect(page.locator(".cover, .dna, .empty")).toHaveCount(0);
    expect(state.policyReads.filter((path) => path === endpoint)).toHaveLength(
      readsBeforeSave,
    );
    state.holdSave.release();
    await expect(page.getByRole("alert")).toContainText(
      "Save your content choices before loading these stories.",
    );
    expect(state.taste.allow_unknown).toBe(true);
    await expect(page.locator(".cover, .dna, .empty")).toHaveCount(0);
    expect(state.policyReads.filter((path) => path === endpoint)).toHaveLength(
      readsBeforeSave,
    );

    if (view === "My library") {
      for (const [width, height] of [
        [1440, 1000],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        const path = test
          .info()
          .outputPath(`policy-save-recovery-${width}.png`);
        await page.screenshot({ path, fullPage: true });
        await test.info().attach(`Policy save recovery ${width}`, {
          path,
          contentType: "image/png",
        });
      }
    }

    await page
      .getByRole("button", { name: "Review content controls", exact: true })
      .click();
    state.failSave = false;
    state.holdSave = gate();
    await page.getByRole("button", { name: "Retry content controls" }).click();
    await expect.poll(() => state.writes.length).toBe(2);
    await open();
    await expect(page.getByRole("status")).toHaveText(
      "Saving your content choices…",
    );
    expect(state.policyReads.filter((path) => path === endpoint)).toHaveLength(
      readsBeforeSave,
    );
    state.holdSave.release();
    await expect
      .poll(() => state.policyReads.filter((path) => path === endpoint).length)
      .toBe(readsBeforeSave + 1);
    await expect(page.getByText("Saving your content choices…")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".cover")).toHaveCount(0);
    expect(state.taste.allow_unknown).toBe(false);
    if (view === "Reading DNA")
      await expect(page.locator(".dna")).not.toContainText("Drama");
    else await expect(page.locator(".empty")).toBeVisible();
  });
}
