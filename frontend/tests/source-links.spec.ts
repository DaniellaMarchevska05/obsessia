import { test, expect } from "@playwright/test";
const blocked = [
  "https://mangaupdates.com/series/a",
  "https://WWW.MangaUpdates.COM/series/b",
  "https://api.mangaupdates.com/series/c",
  "https://sub.api.mangaupdates.com./series/d",
];
const allowed = [
  "https://publisher.example/book",
  "https://notmangaupdates.com/book",
  "https://mangaupdates.com.example/book",
];
test("MangaUpdates navigation is removed while labels, metadata, publisher links and covers remain", async ({
  page,
}) => {
  const title = {
    id: "link-fixture",
    title: "The Paper Comet",
    kind: "manga",
    content_rating: "unknown",
    genres: [],
    tropes: [],
    cover_url: "https://api.mangaupdates.com/cover-fixture.png",
    description: [
      ...blocked.map((url, i) => `[Catalog reference ${i}](${url})`),
      ...allowed.map((url, i) => `[Publisher reference ${i}](${url})`),
    ].join("\n\n"),
    sources: [
      {
        provider: "Manga Updates",
        url: allowed[0],
        attribution: "Original attribution preserved",
      },
      {
        provider: "Alternate catalog",
        url: blocked[2],
        attribution: "Original second attribution",
      },
      {
        provider: "Publisher",
        url: allowed[0],
        attribution: "Publisher credit",
      },
    ],
  };
  const original = JSON.stringify(title);
  await page.route("https://api.mangaupdates.com/cover-fixture.png", (r) =>
    r.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0LsAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/auth/me")
      return r.fulfill({ status: 401, json: { detail: "Anonymous" } });
    return r.fulfill({
      json: path.startsWith("/api/catalog/")
        ? title
        : { items: [title], warnings: [] },
    });
  });
  await page.goto("/");
  await expect(page.locator("footer")).toContainText("Catalog: MangaUpdates");
  await expect(page.locator("footer a")).toHaveCount(0);
  await page.locator(".titlecard").first().click();
  await page.locator(".synopsis summary").click();
  const dialog = page.getByRole("dialog");
  for (let i = 0; i < blocked.length; i++) {
    await expect(
      dialog.getByText(`Catalog reference ${i}`, { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: `Catalog reference ${i}`, exact: true }),
    ).toHaveCount(0);
  }
  for (let i = 0; i < allowed.length; i++)
    await expect(
      dialog.getByRole("link", {
        name: `Publisher reference ${i}`,
        exact: true,
      }),
    ).toHaveAttribute("href", allowed[i]);
  await expect(
    dialog.getByRole("link", { name: "Publisher", exact: true }),
  ).toHaveAttribute("href", allowed[0]);
  await expect(
    dialog.getByRole("link", { name: "Alternate catalog", exact: true }),
  ).toHaveCount(0);
  await expect(dialog.locator(".cover img")).toHaveAttribute(
    "src",
    title.cover_url,
  );
  const hrefs = await page
    .locator("a[href]")
    .evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href")!));
  expect(
    hrefs.filter((href) => {
      try {
        const host = new URL(href).hostname.toLowerCase().replace(/\.$/, "");
        return (
          host === "mangaupdates.com" || host.endsWith(".mangaupdates.com")
        );
      } catch {
        return false;
      }
    }),
  ).toEqual([]);
  const unchanged = await page.evaluate(
    async () => await (await fetch("/api/catalog/link-fixture")).json(),
  );
  expect(unchanged).toEqual(JSON.parse(original));
  for (const [width, height] of [
    [1440, 1000],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
      true,
    );
    const path = test.info().outputPath(`source-links-${width}.png`);
    await page.screenshot({ path });
    await test
      .info()
      .attach(`Source links ${width}`, { path, contentType: "image/png" });
  }
  await page.keyboard.press("Escape");
  const path = test.info().outputPath("plain-credit.png");
  await page.locator("footer").screenshot({ path });
  await test
    .info()
    .attach("Plain source credit", { path, contentType: "image/png" });
});
