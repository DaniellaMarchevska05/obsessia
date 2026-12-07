import { test, expect } from "@playwright/test";
const story = {
  id: "copy-fixture",
  title: "A reader fixture",
  alternative_titles: ["Moonlit Promise", "月の約束"],
  kind: "manga",
  content_rating: "unknown",
  genres: ["Romance"],
  tropes: [],
  cover_url: null,
  description: "A test synopsis.",
  sources: [],
};
const taste = {
  preferred_genres: ["Romance"],
  preferred_tropes: [],
  disliked_tropes: [],
  preferred_settings: [],
  preferred_archetypes: [],
  dealbreakers: [],
  allow_adult: false,
  allow_unknown: true,
  spoiler_safe: true,
  novelty_weight: 0.25,
};
async function capture(page: import("@playwright/test").Page, name: string) {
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
    const path = test.info().outputPath(`${name}-${width}.png`);
    await page.screenshot({
      path,
      fullPage: !(await page.getByRole("dialog").count()),
    });
    await test
      .info()
      .attach(`${name}-${width}`, { path, contentType: "image/png" });
  }
}
test("image help separates text and artwork abilities and chat drops diagnostics", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const data =
      path === "/api/auth/me"
        ? { user: { id: "copy", display_name: "Reader" } }
        : path === "/api/taste"
          ? taste
          : path === "/api/capabilities"
            ? { ocr: true, vision: false }
            : path === "/api/discover"
              ? {
                  message: "Tell me another scene you remember.",
                  items: [],
                  warnings: [
                    "A retrieval branch was unavailable; other branches continued.",
                    "MCP credentials missing",
                    "Qdrant unavailable",
                    "SECRET diagnostic",
                  ],
                  thread_id: "copy-thread",
                }
              : { items: [] };
    return r.fulfill({ json: data });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Find a story", exact: true }).click();
  await page.getByRole("button", { name: "From an image" }).click();
  const capabilities = page.getByLabel("Image capabilities");
  await expect(capabilities).toContainText(
    "Reading text in images: We can try reading visible text to find a title.",
  );
  await expect(capabilities).toContainText(
    "Recognizing artwork: Not available right now.",
  );
  await expect(capabilities).not.toContainText(/OCR|server|config/);
  await capture(page, "image-help");
  await page.getByRole("button", { name: "Talk it through" }).click();
  await page.getByLabel("Your story clues").fill("I remember a moonlit garden");
  await page.getByRole("button", { name: "Find my next chapter" }).click();
  await expect(page.locator(".bubble.assistant")).toHaveText(
    "OBSESSIATell me another scene you remember.",
  );
  await expect(page.locator("main")).not.toContainText(/MCP|Qdrant|SECRET/);
  await expect(page.getByRole("status")).toHaveText(
    "Stories could not be loaded right now. Please try again.",
  );
  await capture(page, "discovery-answer");
});

test("no image analysis is explained without diagnostics or a claimed match", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const data =
      path === "/api/auth/me"
        ? { user: { id: "copy", display_name: "Reader" } }
        : path === "/api/taste"
          ? taste
          : path === "/api/capabilities"
            ? { ocr: false, vision: false }
            : path === "/api/identify-image"
              ? {
                  message: "I could not identify this image.",
                  items: [],
                  warnings: [
                    "No visual analysis was performed.",
                    "SECRET image service path",
                  ],
                  thread_id: null,
                }
              : { items: [] };
    return r.fulfill({ json: data });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Find a story", exact: true }).click();
  await page.getByRole("button", { name: "From an image" }).click();
  await expect(page.getByLabel("Image capabilities")).toContainText(
    "Reading text in images: Not available right now.",
  );
  await page.locator("input[type=file]").setInputFiles({
    name: "fixture.png",
    mimeType: "image/png",
    buffer: Buffer.from("test fixture"),
  });
  await page
    .getByRole("button", { name: "Identify image", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "We couldn’t identify this image. Try a clearer image or describe what you remember.",
  );
  await expect(page.locator(".bubble.assistant")).toContainText(
    "I could not identify this image.",
  );
  await expect(page.locator("main")).not.toContainText("SECRET");
});

test("malformed discovery stays safe while local image validation stays useful", async ({
  page,
}) => {
  let imageRequests = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/identify-image") imageRequests++;
    return route.fulfill({
      json:
        path === "/api/auth/me"
          ? { user: { id: "copy", display_name: "Reader" } }
          : path === "/api/taste"
            ? taste
            : path === "/api/discover"
              ? {
                  items: null,
                  message: "PRIVATE_MALFORMED_CANARY",
                  warnings: [],
                  thread_id: "bad",
                }
              : { items: [] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Find a story", exact: true }).click();
  await page.getByLabel("Your story clues").fill("A quiet adventure");
  await page.getByRole("button", { name: "Find my next chapter" }).click();
  await expect(page.getByRole("alert").locator(":scope > p")).toHaveText(
    "Something went wrong. Please try again.",
  );
  await expect(page.locator("main")).not.toContainText(
    /PRIVATE_MALFORMED_CANARY|TypeError|Cannot read|properties of null/,
  );
  await page.getByRole("button", { name: "From an image" }).click();
  const file = page.locator("input[type=file]");
  // Bypass native required checking to exercise the explicit local guard.
  await file.evaluate((element: HTMLInputElement) => {
    element.required = false;
  });
  await page
    .getByRole("button", { name: "Identify image", exact: true })
    .click();
  await expect(page.getByRole("alert").locator(":scope > p")).toHaveText(
    "Choose an image first.",
  );
  await file.setInputFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await page
    .getByRole("button", { name: "Identify image", exact: true })
    .click();
  await expect(page.getByRole("alert").locator(":scope > p")).toHaveText(
    "Choose an image smaller than 5 MB.",
  );
  expect(imageRequests).toBe(0);
});
