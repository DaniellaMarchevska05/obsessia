import { test, expect, type Page } from "@playwright/test";
const taste = {
  preferred_genres: [],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_adult: true,
  allow_unknown: true,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
const title = (id: string) => ({
  id,
  title: id,
  description: "Fresh synopsis",
  kind: "manga",
  content_rating: "safe",
  genres: [],
  tropes: [],
  cover_url: null,
  sources: [],
});
const result = (message = "Answer", id = "Discovery fixture") => ({
  message,
  items: [
    { title: title(id), score: 1, reasons: [], cautions: [], signals: {} },
  ],
  warnings: [],
  thread_id: "old-thread",
});
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
}
async function setup(page: Page, beforeVisit?: () => Promise<void>) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data =
      path === "/api/auth/me"
        ? {
            user: {
              id: "A",
              display_name: "Reader A",
              email: "a@example.test",
            },
          }
        : path === "/api/auth/login"
          ? {
              user: {
                id: "B",
                display_name: "Reader B",
                email: "b@example.test",
              },
            }
          : path === "/api/taste"
            ? taste
            : path === "/api/catalog"
              ? { items: [title("Browse fixture")], warnings: [] }
              : path.startsWith("/api/catalog/")
                ? title(decodeURIComponent(path.split("/").pop()!))
                : path === "/api/discover"
                  ? result()
                  : { items: [] };
    await route.fulfill({ json: data });
  });
  await beforeVisit?.();
  await page.goto("/");
  await expect(page.locator(".account-name")).toHaveText("Reader A");
}
async function find(page: Page, query = "private query") {
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await page.getByLabel("Your story clues").fill(query);
  await page.getByRole("button", { name: "Find my next chapter" }).click();
}
test("late discovery cannot restore account A content after logout and account B login", async ({
  page,
}) => {
  await setup(page);
  const delayed = gate();
  let started = false;
  await page.route("**/api/discover", async (r) => {
    started = true;
    await delayed.promise;
    await r.fulfill({ json: result("PRIVATE ANSWER") }).catch(() => {});
  });
  await find(page, "PRIVATE QUERY");
  await expect.poll(() => started).toBe(true);
  await page.getByRole("button", { name: "Explore", exact: false }).click();
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(
    page.locator(".topbar").getByRole("button", { name: "Sign in" }),
  ).toBeVisible();
  delayed.release();
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await expect(
    page.locator(".bubble").filter({ hasText: "PRIVATE QUERY" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".bubble").filter({ hasText: "PRIVATE ANSWER" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in to discover" }).click();
  await page.getByLabel("Email", { exact: true }).fill("b@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password-123");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page.locator(".account-name")).toHaveText("Reader B");
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await expect(
    page.locator(".bubble").filter({ hasText: "PRIVATE ANSWER" }),
  ).toHaveCount(0);
});
test("content opt-outs serialize complete drafts while the first response is delayed", async ({
  page,
}) => {
  await setup(page);
  const first = gate();
  const writes: any[] = [];
  await page.route("**/api/taste", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: taste });
    const body = r.request().postDataJSON();
    writes.push(body);
    if (writes.length === 1) await first.promise;
    await r.fulfill({ json: body });
  });
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page.getByLabel("Include adult content").uncheck();
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await expect.poll(() => writes.length).toBe(1);
  first.release();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ allow_adult: false, allow_unknown: false });
  await expect(page.getByLabel("Include adult content")).not.toBeChecked();
  await expect(
    page.getByLabel("Include titles with unknown content ratings"),
  ).not.toBeChecked();
});
test("switching mode cancels obsolete results and same-mode selection preserves the thread", async ({
  page,
}) => {
  await setup(page);
  const delayed = gate();
  const bodies: any[] = [];
  await page.route("**/api/discover", async (r) => {
    bodies.push(r.request().postDataJSON());
    if (bodies.length === 1) await delayed.promise;
    await r.fulfill({ json: result() }).catch(() => {});
  });
  await find(page);
  await expect.poll(() => bodies.length).toBe(1);
  await page.getByRole("button", { name: "Find a forgotten title" }).click();
  delayed.release();
  await page.getByLabel("Your story clues").fill("new mode");
  await page.getByRole("button", { name: "Find this title" }).click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1].thread_id).toBeUndefined();
  await expect(
    page.locator(".bubble.assistant").filter({ hasText: "Answer" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Find a forgotten title" }).click();
  await page.getByLabel("Your story clues").fill("continue");
  await page.getByRole("button", { name: "Find this title" }).click();
  await expect.poll(() => bodies.length).toBe(3);
  expect(bodies[2].thread_id).toBe("old-thread");
});
test("browse and discovery keep independent candidates and input drafts", async ({
  page,
}) => {
  await setup(page);
  await find(page);
  await expect(
    page.getByRole("heading", { name: "Discovery fixture", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Your story clues").fill("discovery draft");
  await page.getByRole("button", { name: "Explore", exact: false }).click();
  await expect(
    page.getByRole("heading", { name: "Browse fixture", exact: true }).first(),
  ).toBeVisible();
  await page.getByLabel("Search titles").fill("browse draft");
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await expect(
    page.getByRole("heading", { name: "Discovery fixture", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Your story clues")).toHaveValue(
    "discovery draft",
  );
  await expect(
    page.getByRole("heading", { name: "Browse fixture", exact: true }).first(),
  ).not.toBeVisible();
});
test("detail verifies ID and waits for saved state before allowing edits", async ({
  page,
}) => {
  await setup(page);
  const delayed = gate();
  await page.route("**/api/library", async (r) => {
    await delayed.promise;
    await r.fulfill({
      json: {
        items: [
          {
            title: title("Browse fixture"),
            status: "reading",
            progress: 20,
            rating: 8,
            favorite: true,
          },
        ],
      },
    });
  });
  await page.locator(".titlecard").first().click();
  await expect(
    page.getByText("Loading title and saved reading…"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save reading" })).toHaveCount(
    0,
  );
  delayed.release();
  await expect(page.getByLabel("Chapters read", { exact: true })).toHaveValue("20");
  await page.getByLabel("Chapters read", { exact: true }).fill("7");
  await page.locator("summary").filter({ hasText: "Synopsis" }).click();
  await expect(page.getByText("Fresh synopsis")).toBeVisible();
  await expect(page.getByLabel("Chapters read", { exact: true })).toHaveValue("7");
  await page.keyboard.press("Escape");
  await page.route("**/api/catalog/Browse%20fixture?**", (r) =>
    r.fulfill({ json: title("wrong ID") }),
  );
  await page.locator(".titlecard").first().click();
  await expect(page.getByRole("alert")).toContainText(
    "We could not load this story. Please try again.",
  );
  await expect(page.getByRole("button", { name: "Save reading" })).toHaveCount(
    0,
  );
});
test("expired auth clears private UI and discovery retry repeats the failed operation", async ({
  page,
}) => {
  await setup(page);
  let calls = 0;
  await page.route("**/api/discover", (r) => {
    calls++;
    return calls === 1
      ? r.fulfill({ status: 503, json: { detail: "Try again" } })
      : calls === 2
        ? r.fulfill({ json: result() })
        : r.fulfill({ status: 401, json: { detail: "Session expired" } });
  });
  await find(page);
  await page.getByRole("button", { name: "Retry discovery" }).click();
  await expect(
    page.locator(".bubble.assistant").filter({ hasText: "Answer" }),
  ).toBeVisible();
  expect(calls).toBe(2);
  await page.getByLabel("Your story clues").fill("again");
  await page.getByRole("button", { name: "Find my next chapter" }).click();
  await expect(
    page.locator(".topbar").getByRole("button", { name: "Sign in" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Find a story", exact: false })
    .click();
  await expect(
    page.getByRole("button", { name: "Sign in to discover" }),
  ).toBeVisible();
  await expect(
    page.locator(".bubble.assistant").filter({ hasText: "Answer" }),
  ).toHaveCount(0);
});
test("native modal blocks background pointers, contains keyboard focus and restores trigger", async ({
  page,
}) => {
  await setup(page);
  const trigger = page.locator(".titlecard").first();
  await trigger.click();
  await expect(page.locator("dialog:modal")).toHaveCount(1);
  await expect(page.getByLabel("Chapters read", { exact: true })).toBeVisible();
  const point = await page
    .locator(".topbar")
    .getByRole("button", { name: "Sign out" })
    .boundingBox();
  await page.mouse.click(point!.x + 5, point!.y + 5);
  await expect(page.locator("dialog:modal")).toHaveCount(1);
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => !!document.activeElement?.closest("dialog")),
  ).toBe(true);
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(() => !!document.activeElement?.closest("dialog")),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page.locator(".account-name")).toHaveText("Reader A");
});

test("closed detail A cannot replace detail B and restricted detail offers no save", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/catalog?**", (r) =>
    r.fulfill({ json: { items: [title("A"), title("B")], warnings: [] } }),
  );
  await page.reload();
  const delayed = gate();
  let started = false;
  await page.route("**/api/catalog/A?**", async (r) => {
    started = true;
    await delayed.promise;
    await r.fulfill({ json: title("A") }).catch(() => {});
  });
  await page.getByRole("heading", { name: "A", exact: true }).first().click();
  await expect.poll(() => started).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "B", exact: true }).first().click();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: "B", exact: true }),
  ).toBeVisible();
  delayed.release();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: "B", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.route("**/api/catalog/B?**", (r) =>
    r.fulfill({
      status: 404,
      json: { detail: "Unavailable under current content preferences" },
    }),
  );
  await page.getByRole("heading", { name: "B", exact: true }).first().click();
  await expect(page.getByRole("alert")).toContainText(
    "This item isn't available.",
  );
  await expect(page.getByRole("button", { name: "Save reading" })).toHaveCount(
    0,
  );
});
test("failed content save retries the latest complete preference draft", async ({
  page,
}) => {
  await setup(page);
  let writes = 0;
  let saved: any;
  await page.route("**/api/taste", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: taste });
    writes++;
    saved = r.request().postDataJSON();
    return writes === 1
      ? r.fulfill({ status: 503, json: { detail: "Save unavailable" } })
      : r.fulfill({ json: saved });
  });
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page.getByLabel("Include adult content").uncheck();
  await page.getByRole("button", { name: "Retry content controls" }).click();
  await expect.poll(() => writes).toBe(2);
  expect(saved.allow_adult).toBe(false);
  await expect(
    page.getByRole("button", { name: "Retry content controls" }),
  ).toHaveCount(0);
});

test("failed reading mutation retries its original payload inside the active modal", async ({
  page,
}) => {
  await setup(page);
  let writes = 0;
  const payloads: any[] = [];
  await page.route("**/api/library/Browse%20fixture", (r) => {
    writes++;
    payloads.push(r.request().postDataJSON());
    return writes === 1
      ? r.fulfill({ status: 503, json: { detail: "Save failed" } })
      : r.fulfill({ json: payloads[1] });
  });
  await page.locator(".titlecard").first().click();
  await page.getByLabel("Chapters read", { exact: true }).fill("7");
  await page.getByRole("button", { name: "Save reading" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toBe(2);
  expect(payloads[1]).toEqual(payloads[0]);
  expect(payloads[1].progress).toBe(7);
});

test("failed initial taste load retries that request and enables controls only after hydration", async ({
  page,
}) => {
  let reads = 0;
  const delayed = gate();
  // Install the failure before any document can request its initial preferences.
  await setup(page, async () => {
    await page.route("**/api/taste", async (r) => {
      reads++;
      if (reads === 1)
        return r.fulfill({
          status: 503,
          json: { detail: "Preferences unavailable" },
        });
      await delayed.promise;
      await r.fulfill({ json: taste });
    });
  });
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await expect(page.getByLabel("Include adult content")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Retry preferences" }),
  ).toBeVisible();
  expect(reads).toBe(1);
  await page.getByRole("button", { name: "Retry preferences" }).click();
  await expect.poll(() => reads).toBe(2);
  await expect(page.getByLabel("Include adult content")).toBeDisabled();
  delayed.release();
  await expect(page.getByLabel("Include adult content")).toBeEnabled();
  await expect(page.getByLabel("Include adult content")).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Retry preferences" }),
  ).toHaveCount(0);
});
test("failed logout retry is removed when account B logs in and cannot log B out", async ({
  page,
}) => {
  await setup(page);
  let logouts = 0;
  await page.route("**/api/auth/logout", (r) => {
    logouts++;
    return r.fulfill({ status: 503, json: { detail: "Logout unavailable" } });
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry sign out" }),
  ).toBeVisible();
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Sign in" })
    .click();
  await page.getByLabel("Email", { exact: true }).fill("b@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password-123");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page.locator(".account-name")).toHaveText("Reader B");
  await expect(
    page.getByRole("button", { name: "Retry sign out" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Something went wrong. Please try again.", { exact: false }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "My library", exact: false }).click();
  await expect(page.locator(".account-name")).toHaveText("Reader B");
  expect(logouts).toBe(1);
});
test("logout failure can still be retried within its own session generation", async ({
  page,
}) => {
  await setup(page);
  let logouts = 0;
  const delayed = gate();
  await page.route("**/api/auth/logout", async (r) => {
    logouts++;
    if (logouts === 1)
      return r.fulfill({ status: 503, json: { detail: "Logout unavailable" } });
    await delayed.promise;
    await r.fulfill({ json: { ok: true } });
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Sign out" })
    .click();
  await page.getByRole("button", { name: "Retry sign out" }).click();
  await expect.poll(() => logouts).toBe(2);
  delayed.release();
  await expect(page.getByText("You are signed out.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry sign out" }),
  ).toHaveCount(0);
});
