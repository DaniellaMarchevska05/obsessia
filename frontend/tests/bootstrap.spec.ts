import { test, expect } from "@playwright/test";
const taste = {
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
};
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
}
for (const login of [false, true])
  test(`saved restrictions wait for current owner hydration, login=${login}`, async ({
    page,
  }) => {
    const auth = gate(),
      prefs = gate();
    const queries: string[] = [];
    await page.route("**/api/**", async (r) => {
      const path = new URL(r.request().url()).pathname;
      if (path === "/api/auth/me") {
        await auth.promise;
        if (login)
          return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
        return r.fulfill({
          json: { user: { id: "saved", display_name: "Saved reader" } },
        });
      }
      if (path === "/api/auth/login")
        return r.fulfill({
          json: { user: { id: "saved", display_name: "Saved reader" } },
        });
      if (path === "/api/taste") {
        await prefs.promise;
        return r.fulfill({ json: taste });
      }
      if (path === "/api/catalog") {
        queries.push(r.request().url());
        return r.fulfill({
          json: {
            items: r.request().url().includes("allow_unknown=true")
              ? [
                  {
                    id: "unknown-fixture",
                    title: "Unrated fixture",
                    kind: "manga",
                    content_rating: "unknown",
                    genres: [],
                    tropes: [],
                    cover_url: null,
                    sources: [],
                  },
                ]
              : [],
            warnings: [],
          },
        });
      }
      return r.fulfill({ json: {} });
    });
    await page.goto("/");
    await page.waitForTimeout(100);
    expect(queries).toHaveLength(0);
    auth.release();
    if (login) {
      await expect(page.locator(".cover").first()).toBeVisible();
      expect(queries[0]).toContain("allow_unknown=true");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page
        .getByLabel("Email", { exact: true })
        .fill("saved@example.test");
      await page
        .getByLabel("Password", { exact: true })
        .fill("password-long-enough");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      queries.length = 0;
    }
    await page.waitForTimeout(100);
    expect(queries).toHaveLength(0);
    await expect(page.locator(".cover")).toHaveCount(0);
    prefs.release();
    await expect.poll(() => queries.length).toBe(5);
    expect(queries[0]).toContain("allow_unknown=false");
    expect(queries[0]).toContain("allow_adult=false");
  });
test("session bootstrap error stays closed and retries before anonymous discovery", async ({
  page,
}) => {
  let auth = 0,
    catalog = 0;
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/auth/me")
      return r.fulfill(
        ++auth === 1
          ? { status: 500, json: { detail: "Unavailable" } }
          : { status: 401, json: { detail: "Anonymous" } },
      );
    if (path === "/api/catalog") catalog++;
    return r.fulfill({ json: { items: [], warnings: [] } });
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Retry session" }),
  ).toBeVisible();
  expect(catalog).toBe(0);
  await page.getByRole("button", { name: "Retry session" }).click();
  await expect.poll(() => catalog).toBe(5);
});

for (const state of ["pending", "failed", "logout"] as const)
  test(`login establishes readiness after ${state} session check`, async ({
    page,
  }) => {
    const delayed = gate();
    const queries: string[] = [];
    await page.route("**/api/**", async (r) => {
      const path = new URL(r.request().url()).pathname;
      if (path === "/api/auth/me") {
        if (state === "pending") {
          await delayed.promise;
          return r
            .fulfill({ status: 401, json: { detail: "Anonymous" } })
            .catch(() => {});
        }
        if (state === "failed")
          return r.fulfill({ status: 500, json: { detail: "Unavailable" } });
        return r.fulfill({
          json: { user: { id: "A", display_name: "Reader A" } },
        });
      }
      if (path === "/api/auth/logout")
        return r.fulfill({
          status: 503,
          json: { detail: "Logout unavailable" },
        });
      if (path === "/api/auth/login")
        return r.fulfill({
          json: { user: { id: "B", display_name: "Reader B" } },
        });
      if (path === "/api/taste") return r.fulfill({ json: taste });
      if (path === "/api/catalog") queries.push(r.request().url());
      return r.fulfill({ json: { items: [], warnings: [] } });
    });
    await page.goto("/");
    if (state === "logout") {
      await expect.poll(() => queries.length).toBe(5);
      queries.length = 0;
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Retry sign out" }),
      ).toBeVisible();
    } else if (state === "failed")
      await expect(
        page.getByRole("button", { name: "Retry session" }),
      ).toBeVisible();
    await page.waitForTimeout(100);
    expect(queries).toHaveLength(0);
    await expect(page.locator(".cover")).toHaveCount(0);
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
    await expect.poll(() => queries.length).toBe(5);
    expect(queries[0]).toContain("allow_unknown=false");
    delayed.release();
    await page.waitForTimeout(100);
    await expect(page.locator(".account-name")).toHaveText("Reader B");
    expect(queries.every((q) => q.includes("allow_unknown=false"))).toBe(true);
    await expect(
      page.getByRole("button", { name: "Retry session" }),
    ).toHaveCount(0);
  });
