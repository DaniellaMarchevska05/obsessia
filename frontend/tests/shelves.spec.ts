import { test, expect } from "@playwright/test";
const title = (id: string) => ({
  id,
  title: id,
  kind: "manga",
  content_rating: "safe",
  genres: [],
  tropes: [],
  cover_url: null,
  description: "",
  sources: [],
});
test("home shelves are bounded, focused views stop shelf fetching, and covers start near navigation", async ({
  page,
}, info) => {
  const queries: URL[] = [];
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (url.pathname === "/api/catalog") {
      queries.push(url);
      return r.fulfill({
        json: {
          items: [
            ...Array.from({ length: 7 }, (_, i) =>
              title(`${url.searchParams.get("category")} ${i}`),
            ),
            ...(url.searchParams.get("hidden_gems") === "true"
              ? [title("Distinct gem")]
              : []),
          ],
          warnings: [],
        },
      });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Boys’ love" }).locator(".titlecard"),
  ).toHaveCount(7);
  expect(queries).toHaveLength(3);
  await expect(
    page
      .getByRole("region", { name: "Hidden gems" })
      .getByRole("heading", { name: "Distinct gem" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Hidden gems" }).locator(".titlecard"),
  ).toHaveCount(1);
  expect(
    queries.every(
      (q) =>
        q.searchParams.get("limit") === "24" &&
        q.searchParams.get("allow_unknown") === "true" &&
        q.searchParams.get("allow_adult") === "false",
    ),
  ).toBe(true);
  // Mobile keeps two navigation rows and 44px search/filter targets; 360px
  // bounds their deliberate vertical budget. Desktop retains its 280px bound.
  const box = await page.locator(".cover").first().boundingBox();
  expect(box!.y).toBeLessThan(info.project.name === "mobile" ? 360 : 280);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/redesign-${info.project.name}.png`,
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "View all Boys’ love", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Boys’ love", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Hidden gems" })).toHaveCount(
    0,
  );
  expect(queries).toHaveLength(4);
});
test("shelf errors retry independently and permission changes replace shelf results", async ({
  page,
}) => {
  let bl = 0;
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (url.pathname === "/api/catalog") {
      if (url.searchParams.get("category") === "bl" && ++bl === 1)
        return r.fulfill({
          status: 503,
          json: { detail: "Provider unavailable" },
        });
      return r.fulfill({
        json: {
          items:
            url.searchParams.get("allow_unknown") === "true"
              ? [title("Opted in fixture")]
              : url.searchParams.get("category") === "all" &&
                  url.searchParams.get("hidden_gems") !== "true"
                ? [title("Safe recent fixture")]
                : [],
          warnings: [],
        },
      });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Retry Boys’ love" }).click();
  await expect(
    page.getByRole("region", { name: "Boys’ love" }).locator(".titlecard"),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Content controls", exact: true })
    .click();
  await page.getByLabel("Include titles with unknown content ratings").check();
  await expect(
    page.getByRole("region", { name: "Boys’ love" }).locator(".titlecard"),
  ).toHaveCount(1);
  await page
    .getByLabel("Include titles with unknown content ratings")
    .uncheck();
  await expect(
    page.getByRole("region", { name: "Boys’ love" }).locator(".titlecard"),
  ).toHaveCount(0);
});

test("recent shelf prioritizes supplied covers without changing the full catalog order", async ({
  page,
}) => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    ...title(`Fixture ${i}`),
    cover_url: i === 7 ? "/fixture-cover.png" : null,
  }));
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    return r.fulfill({
      json: {
        items: url.pathname === "/api/catalog" ? items : [],
        warnings: [],
      },
    });
  });
  await page.goto("/");
  await expect(page.locator(".titlecard h3").first()).toHaveText("Fixture 7");
  await expect(
    page.getByRole("region", { name: "Hidden gems" }).locator(".titlecard h3"),
  ).toHaveText(["Fixture 6"]);
  await page.getByRole("button", { name: "View all Recent additions" }).click();
  await expect(page.locator(".titlecard h3").first()).toHaveText("Fixture 0");
  await expect(page.locator(".titlecard")).toHaveCount(8);
});

test("restricted empty home offers one content choice without fetching extra shelves", async ({
  page,
}) => {
  let catalogs = 0;
  await page.route("**/api/**", (r) => {
    if (r.request().url().includes("/auth/me"))
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    if (r.request().url().includes("/catalog?")) catalogs++;
    return r.fulfill({ json: { items: [], warnings: [] } });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Choose what appears in your catalog" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review content controls" }),
  ).toHaveCount(1);
  expect(catalogs).toBe(1);
  await expect(page.getByRole("region", { name: "Boys’ love" })).toHaveCount(0);
});
