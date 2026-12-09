import { test, expect, type Page } from "@playwright/test";
const title = (id: string) => ({
  id,
  title: `Story ${id}`,
  kind: "manga",
  content_rating: "unknown",
  genres: ["Drama"],
  tropes: [],
  cover_url: null,
  description: "Fixture",
  sources: [],
});
const first = Array.from({ length: 24 }, (_, i) => title(String(i)));
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
}
async function base(page: Page) {
  await page.route("**/api/**", (r) =>
    r.request().url().includes("/auth/me")
      ? r.fulfill({ status: 401, json: { detail: "Anonymous" } })
      : r.fulfill({
          json: { items: first, has_more: true, next_cursor: "page-2" },
        }),
  );
}
async function focused(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "View all Shoujo essentials" })
    .click();
  await expect(page.locator(".titlecard")).toHaveCount(24);
}

test("home shelves display all fetched titles in one horizontal row", async ({
  page,
}) => {
  await base(page);
  await page.goto("/");
  const shelf = page.getByRole("region", {
    name: "Shoujo essentials",
    exact: true,
  });
  await expect(shelf.locator(".titlecard")).toHaveCount(24);
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
    [320, 844],
  ]) {
    await page.setViewportSize({ width, height });
    // End can start native scrolling; resize can adjust it between protocol
    // calls. Reset the viewport, settle layout, then sample every card together.
    await page.evaluate(async () => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
      await document.fonts.ready;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
    // Resize may preserve a native keyboard scroll still settling from the
    // previous viewport. Start each independent geometry check at the boundary.
    await shelf
      .locator(".shelf-track")
      .evaluate((e) => e.scrollTo({ left: 0, behavior: "instant" }));
    const tops = await shelf
      .locator(".cover")
      .evaluateAll((covers) =>
        covers.map((cover) => cover.getBoundingClientRect().top),
      );
    expect(tops.at(-1)).toBe(tops[0]);
    expect(new Set(tops).size).toBe(1);
    if (width < 960 && width >= 390) {
      const tabs = await page
        .locator(".toolbar > .tabs button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const r = button.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom };
          }),
        );
      expect(new Set(tabs.map((tab) => tab.top)).size).toBe(1);
      const controls = (await page
        .getByRole("button", { name: "Content controls", exact: true })
        .boundingBox())!;
      expect(controls.y).toBeGreaterThanOrEqual(
        Math.max(...tabs.map((tab) => tab.bottom)),
      );
    }
    const track = shelf.getByRole("group", {
      name: "Shoujo essentials stories",
    });
    const previous = shelf.getByRole("button", {
      name: "Previous Shoujo essentials stories",
    });
    const next = shelf.getByRole("button", {
      name: "Next Shoujo essentials stories",
    });
    for (const control of [previous, next]) {
      await expect(control).toHaveText("");
      await expect(control.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    }
    const geometry = await shelf.evaluate((element) => {
      const rect = (selector: string) => {
        const r = element.querySelector(selector)!.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          width: r.width,
          height: r.height,
          center: r.top + r.height / 2,
        };
      };
      return {
        previous: rect(".shelf-arrow:first-child"),
        next: rect(".shelf-arrow:last-child"),
        track: rect(".shelf-track"),
        cover: rect(".cover"),
      };
    });
    expect(geometry.previous.right).toBeLessThanOrEqual(geometry.track.left);
    expect(geometry.next.left).toBeGreaterThanOrEqual(geometry.track.right);
    for (const control of [geometry.previous, geometry.next]) {
      expect(control.width).toBeGreaterThanOrEqual(44);
      expect(control.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(control.center - geometry.cover.center)).toBeLessThan(1);
    }
    await expect(previous).toBeDisabled();
    await expect(previous).toHaveCSS("cursor", "default");
    await shelf
      .getByRole("button", { name: "Next Shoujo essentials stories" })
      .click();
    await expect
      .poll(() => track.evaluate((e) => e.scrollLeft))
      .toBeGreaterThan(0);
    await expect(previous).toBeEnabled();
    await previous.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => track.evaluate((e) => e.scrollLeft)).toBe(0);
    await track.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => track.evaluate((e) => e.scrollLeft))
      .toBeGreaterThan(0);
    await track.evaluate((e) =>
      e.scrollTo({ left: e.scrollWidth, behavior: "instant" }),
    );
    expect(await track.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      shelf.getByRole("button", { name: "Next Shoujo essentials stories" }),
    ).toBeDisabled();
    await track.evaluate((e) => (e.scrollLeft = 0));
    const path = test.info().outputPath(`home-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Home ${width}`, { path, contentType: "image/png" });
  }
});
test("load more retains cards during failure and retry, deduplicates, and ends only at true end", async ({
  page,
}) => {
  await base(page);
  let attempts = 0;
  const delayed = gate();
  await page.route("**/api/catalog?**", async (r) => {
    const url = new URL(r.request().url());
    const cursor = url.searchParams.get("cursor");
    if (cursor === "page-2") {
      if (++attempts === 1) {
        await delayed.promise;
        return r.fulfill({ status: 503, json: { detail: "private failure" } });
      }
      return r.fulfill({
        json: {
          items: [
            title("23"),
            ...Array.from({ length: 24 }, (_, i) => title(String(i + 24))),
          ],
          has_more: true,
          next_cursor: "page-3",
        },
      });
    }
    if (cursor === "page-3")
      return r.fulfill({
        json: {
          items: [title("47"), title("48")],
          has_more: false,
          next_cursor: null,
        },
      });
    return r.fulfill({
      json: { items: first, has_more: true, next_cursor: "page-2" },
    });
  });
  await focused(page);
  const load = page.getByRole("button", { name: "Load more", exact: true });
  await load.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Loading more…" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Loading more…" })).toHaveCSS(
    "cursor",
    "default",
  );
  await expect(page.locator(".titlecard")).toHaveCount(24);
  delayed.release();
  await page.getByRole("button", { name: "Try loading more again" }).click();
  await expect(page.locator(".titlecard")).toHaveCount(48);
  await expect(load).toBeVisible();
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
    const path = test.info().outputPath(`loaded-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Loaded ${width}`, { path, contentType: "image/png" });
  }
  await load.click();
  await expect(page.locator(".titlecard")).toHaveCount(49);
  await expect(load).toHaveCount(0);
  await expect(
    page.getByText("You’ve reached the end of these results."),
  ).toBeVisible();
});
test("expired continuation keeps existing cards and offers a fresh start", async ({
  page,
}) => {
  await base(page);
  const queries: string[] = [];
  await page.route("**/api/catalog?**", (r) => {
    queries.push(r.request().url());
    return r.request().url().includes("cursor=")
      ? r.fulfill({ status: 410, json: { detail: "cursor internals" } })
      : r.fulfill({
          json: { items: first, has_more: true, next_cursor: "page-2" },
        });
  });
  await focused(page);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(page.locator(".titlecard")).toHaveCount(24);
  await expect(page.getByRole("alert").locator(":scope > p")).toHaveText(
    "These results have expired. Refresh to continue browsing.",
  );
  await expect(
    page.getByText("You’ve reached the end of these results."),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Refresh stories" }).click();
  await expect(page.locator(".titlecard")).toHaveCount(24);
  expect(new URL(queries.at(-1)!).searchParams.has("cursor")).toBe(false);
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toBeVisible();
});
for (const change of [
  "preferences",
  "category",
  "search",
  "session",
  "navigation",
])
  test(`late continuation cannot cross ${change} changes`, async ({ page }) => {
    await base(page);
    const delayed = gate();
    let started = false;
    await page.route("**/api/auth/login", (r) =>
      r.fulfill({ json: { user: { id: "B", display_name: "Reader B" } } }),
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
    await page.route("**/api/catalog?**", async (r) => {
      const url = new URL(r.request().url());
      if (url.searchParams.has("cursor")) {
        started = true;
        await delayed.promise;
        return r
          .fulfill({
            json: {
              items: [title("Denied late title")],
              has_more: false,
              next_cursor: null,
            },
          })
          .catch(() => {});
      }
      return r.fulfill({
        json: {
          items: url.searchParams.get("allow_unknown") === "false" ? [] : first,
          has_more: true,
          next_cursor: "page-2",
        },
      });
    });
    await focused(page);
    await page.getByRole("button", { name: "Load more", exact: true }).click();
    await expect.poll(() => started).toBe(true);
    if (change === "preferences") {
      await page
        .getByRole("button", { name: "Content controls", exact: true })
        .click();
      await page
        .getByLabel("Include titles with unknown content ratings")
        .uncheck();
    }
    if (change === "category")
      await page.getByRole("button", { name: "Manga", exact: true }).click();
    if (change === "search") {
      await page
        .getByLabel("Search titles", { exact: true })
        .fill("New search");
      await page.getByRole("button", { name: "Search", exact: true }).click();
    }
    if (change === "navigation") {
      await page
        .getByRole("button", { name: "Find a story", exact: true })
        .click();
      await page.getByRole("button", { name: "Explore", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Load more", exact: true }),
      ).toBeVisible();
    }
    if (change === "session") {
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.getByLabel("Email", { exact: true }).fill("b@example.test");
      await page
        .getByLabel("Password", { exact: true })
        .fill("password-long-enough");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    delayed.release();
    await page.waitForTimeout(100);
    await expect(
      page.getByText("Story Denied late title", { exact: true }),
    ).toHaveCount(0);
    if (change === "preferences" || change === "session")
      await expect(page.locator(".titlecard")).toHaveCount(0);
  });
test("legacy responses and recommendations do not imply catalog paging", async ({
  page,
}) => {
  await base(page);
  await page.route("**/api/catalog?**", (r) =>
    r.fulfill({ json: { items: first, has_more: true } }),
  );
  await focused(page);
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toHaveCount(0);
  await page.route("**/api/recommendations?**", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            title: title("Rec"),
            score: 1,
            reasons: [],
            cautions: [],
            signals: {},
          },
        ],
        has_more: true,
        next_cursor: "unsupported",
      },
    }),
  );
  await page.getByRole("button", { name: "For you", exact: true }).click();
  await expect(page.locator(".titlecard")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toHaveCount(0);
});

test("same-query refresh discards a pending continuation", async ({ page }) => {
  await base(page);
  const delayed = gate();
  let started = false;
  await page.route("**/api/catalog?**", async (r) => {
    if (r.request().url().includes("cursor=")) {
      started = true;
      await delayed.promise;
      return r
        .fulfill({
          json: {
            items: [title("obsolete batch")],
            has_more: false,
            next_cursor: null,
          },
        })
        .catch(() => {});
    }
    return r.fulfill({
      json: {
        items: first,
        has_more: true,
        next_cursor: "page-2",
        warnings: ["MangaUpdates reports a partial or limited response."],
      },
    });
  });
  await focused(page);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await page
    .getByRole("button", { name: "Refresh stories", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toBeVisible();
  delayed.release();
  await page.waitForTimeout(100);
  await expect(page.locator(".titlecard")).toHaveCount(24);
  await expect(
    page.getByText("Story obsolete batch", { exact: true }),
  ).toHaveCount(0);
});

test("real API editorial paging reaches all eighty fixture stories", async ({
  page,
}) => {
  test.skip(
    process.env.E2E_REAL_API !== "1",
    "Requires the paginated fixture backend",
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "View all Shoujo essentials" })
    .click();
  await expect(page.locator(".titlecard")).toHaveCount(24);
  for (const count of [48, 72, 80]) {
    await page.getByRole("button", { name: "Load more", exact: true }).click();
    await expect(page.locator(".titlecard")).toHaveCount(count);
    const names = await page.locator(".titlecard h3").allTextContents();
    expect(new Set(names).size).toBe(count);
  }
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("You’ve reached the end of these results."),
  ).toBeVisible();
});

test("empty filtered pages retain continuation and mismatch offers refresh", async ({
  page,
}) => {
  await base(page);
  let refresh = false;
  await page.route("**/api/catalog?**", (r) => {
    const cursor = new URL(r.request().url()).searchParams.get("cursor");
    if (cursor === "page-3")
      return r.fulfill({
        status: 422,
        json: { detail: "fingerprint mismatch" },
      });
    return r.fulfill({
      json: {
        items: refresh ? first : [],
        has_more: true,
        next_cursor: cursor ? "page-3" : "page-2",
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "View all Shoujo essentials" })
    .click();
  await expect(
    page.getByText(
      "There are more stories to check. Load more to keep looking.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No stories found", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(
    page.getByText("There are more stories to check. Keep browsing.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(page.getByRole("alert").locator(":scope > p")).toHaveText(
    "These results have changed. Refresh to continue browsing.",
  );
  refresh = true;
  await page.getByRole("button", { name: "Refresh stories" }).click();
  await expect(page.locator(".titlecard")).toHaveCount(24);
});

for (const more of [false, true])
  test(`partial continuation retains a reader notice and refreshes instead of retrying consumed results, more=${more}`, async ({
    page,
  }) => {
    await base(page);
    const queries: URL[] = [];
    await page.route("**/api/catalog?**", (r) => {
      const url = new URL(r.request().url());
      queries.push(url);
      const cursor = url.searchParams.get("cursor");
      return r.fulfill({
        json:
          cursor === "page-2"
            ? {
                items: [title("24")],
                has_more: more,
                next_cursor: more ? "page-3" : null,
                warnings: [
                  "A catalog provider is unavailable; results may be incomplete.",
                  "PRIVATE_WARNING_CANARY",
                ],
              }
            : cursor === "page-3"
              ? {
                  items: [title("25")],
                  has_more: false,
                  next_cursor: null,
                  warnings: [],
                }
              : { items: first, has_more: true, next_cursor: "page-2" },
      });
    });
    await focused(page);
    await page.getByRole("button", { name: "Load more", exact: true }).click();
    await expect(page.locator(".titlecard")).toHaveCount(25);
    await expect(
      page.getByText(
        "Some stories could not be loaded. You can browse these or try again.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator("main")).not.toContainText(
      "PRIVATE_WARNING_CANARY",
    );
    await expect(
      page.getByRole("button", { name: "Try loading more again", exact: true }),
    ).toHaveCount(0);
    if (more) {
      await page
        .getByRole("button", { name: "Load more", exact: true })
        .click();
      await expect(page.locator(".titlecard")).toHaveCount(26);
    }
    await expect(
      page.getByText("You’ve reached the end of these results."),
    ).toHaveCount(0);
    await expect(
      page.getByText(
        "Some stories could not be loaded. You can browse these or try again.",
        { exact: true },
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Refresh stories", exact: true })
      .click();
    await expect(page.locator(".titlecard")).toHaveCount(24);
    expect(queries.at(-1)!.searchParams.has("cursor")).toBe(false);
    expect(
      queries.filter((q) => q.searchParams.get("cursor") === "page-2"),
    ).toHaveLength(1);
    await expect(
      page.getByText("Some stories could not be loaded.", { exact: false }),
    ).toHaveCount(0);
  });

test("partial first page remains visible once after a clean final page", async ({
  page,
}) => {
  await base(page);
  await page.route("**/api/catalog?**", (r) =>
    r.fulfill({
      json: r.request().url().includes("cursor=")
        ? {
            items: [title("24")],
            has_more: false,
            next_cursor: null,
            warnings: [],
          }
        : {
            items: first,
            has_more: true,
            next_cursor: "page-2",
            warnings: [
              "A catalog provider is unavailable; results may be incomplete.",
            ],
          },
    }),
  );
  await focused(page);
  const notice = page.getByText(
    "Some stories could not be loaded. You can browse these or try again.",
    { exact: true },
  );
  await expect(notice).toHaveCount(1);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(page.locator(".titlecard")).toHaveCount(25);
  await expect(notice).toHaveCount(1);
  await expect(
    page.getByText("You’ve reached the end of these results."),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Refresh stories", exact: true }),
  ).toBeVisible();
});
