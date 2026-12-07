import { test, expect, type Page } from "@playwright/test";
const longUrl = "https://example.test/" + "long-path-".repeat(40);
const description = `A **bold opening** with *quiet emphasis*.

A second paragraph with [Publisher](https://example.test/publisher) and [Archive](http://example.test/archive).

##### Notes

- A first clue
- A second clue

1. First edition
2. Later edition

[${longUrl}](${longUrl})

[Script](javascript:alert%281%29) [Data](data:text/html;base64,PHNjcmlwdD4=) [Relative](/private) [Protocol relative](//example.test/private)

![Image description](https://image-canary.test/embedded.png)

<script>window.synopsisExecuted = true</script>

<img src="https://image-canary.test/raw.png" onerror="window.synopsisExecuted=true">

<iframe src="https://image-canary.test/frame"></iframe>`;
async function open(page: Page, text = description) {
  const title = {
    id: "synopsis-fixture",
    title: "The Lantern Archive",
    kind: "manga",
    content_rating: "unknown",
    genres: ["Mystery"],
    tropes: [],
    cover_url: null,
    description: text,
    sources: [
      {
        provider: "MangaUpdates",
        url: "https://example.test/source",
        attribution: "Source fixture",
      },
    ],
  };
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
  await page.locator(".titlecard").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
test("safe Markdown formatting stays spoiler-closed, full width and free of image or HTML execution", async ({
  page,
}) => {
  const canaries: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("image-canary.test")) canaries.push(r.url());
  });
  await open(page);
  const synopsis = page.locator(".synopsis");
  const body = page.locator(".synopsis-content");
  await expect(synopsis).not.toHaveAttribute("open", "");
  await expect(body).not.toBeVisible();
  await synopsis.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(body.locator("strong")).toHaveText("bold opening");
  await expect(body.locator("em")).toHaveText("quiet emphasis");
  await expect(body.getByRole("heading", { name: "Notes" })).toBeVisible();
  await expect(body.getByRole("heading", { name: "Notes" })).toHaveCSS(
    "font-size",
    "14px",
  );
  await expect(body.getByRole("heading", { name: "Notes" })).toHaveCSS(
    "font-weight",
    "600",
  );
  await expect(body.locator("ul li")).toHaveCount(2);
  await expect(body.locator("ol li")).toHaveCount(2);
  const links = body.getByRole("link");
  await expect(links).toHaveCount(3);
  for (const a of await links.all()) {
    expect(await a.getAttribute("href")).toMatch(/^https?:\/\//);
    await expect(a).toHaveAttribute("rel", "noopener noreferrer");
    await expect(a).toHaveAttribute("target", "_blank");
  }
  await expect(body.locator("img,script,iframe")).toHaveCount(0);
  await expect(body.getByText("Image description")).toBeVisible();
  expect(canaries).toEqual([]);
  expect(await page.evaluate(() => "synopsisExecuted" in window)).toBe(false);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("link", { name: "MangaUpdates", exact: true }),
  ).toHaveAttribute("href", "https://example.test/source");
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const dialog = page.getByRole("dialog");
    const bounds = await dialog.evaluate((e) => ({
      width: e.clientWidth,
      scroll: e.scrollWidth,
    }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const cover = (await dialog.locator(".cover").boundingBox())!;
    const content = (await body.boundingBox())!;
    expect(content.x).toBe(cover.x);
    expect(content.width).toBeGreaterThan(cover.width * 2);
    const path = test.info().outputPath(`synthetic-${width}.png`);
    await page.screenshot({ path });
    await test
      .info()
      .attach(`Synopsis ${width}`, { path, contentType: "image/png" });
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("empty synopsis has an honest fallback", async ({ page }) => {
  await open(page, "   ");
  await page.locator(".synopsis summary").click();
  await expect(page.locator(".synopsis-content")).toHaveText(
    "No synopsis available.",
  );
});
