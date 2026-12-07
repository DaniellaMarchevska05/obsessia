import { test, expect, type Page } from "@playwright/test";

const title = {
  id: "layout-fixture",
  title: "A deliberately long title " + "unbroken".repeat(12),
  kind: "manga",
  genres: ["Drama"],
  tropes: [],
  content_rating: "safe",
  description: "Layout fixture only.",
  cover_url: null,
  sources: [],
};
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
async function setup(page: Page, signedIn = true) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" && !signedIn)
      return route.fulfill({ status: 401, json: { detail: "Anonymous" } });
    const data =
      path === "/api/auth/me"
        ? {
            user: {
              id: "layout",
              display_name: "Layout reader",
              email: "layout@example.test",
            },
          }
        : path === "/api/taste"
          ? taste
          : path === "/api/library"
            ? {
                items: [
                  {
                    title,
                    status: "reading",
                    progress: 12,
                    rating: 8,
                    favorite: true,
                  },
                ],
              }
            : path === "/api/collections"
              ? {
                  items: [
                    {
                      id: "collection",
                      name: "A long collection name",
                      description: "Description ".repeat(20),
                      color: "#b32735",
                      titles: [title],
                    },
                  ],
                }
              : path === "/api/dna"
                ? {
                    reading_count: 1,
                    summary: "Fixture summary",
                    axes: [{ name: "Long genre ".repeat(10), value: 0.75 }],
                    top_genres: ["Drama"],
                    top_tropes: [],
                    disliked_tropes: [],
                  }
                : path.startsWith("/api/catalog/")
                  ? title
                  : path === "/api/catalog"
                    ? { items: [title], warnings: [] }
                    : { items: [], ocr: false, vision: false };
    return route.fulfill({ json: data });
  });
  await page.goto("/");
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
}
async function capture(page: Page, name: string) {
  const path = test.info().outputPath(`${name.replaceAll(" ", "-")}.png`);
  await page.screenshot({ path, fullPage: true });
  await test.info().attach(name, { path, contentType: "image/png" });
}

test("navigation remains clickable through desktop tablet mobile resize and long content", async ({
  page,
}) => {
  await setup(page);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const name of [
      "My library",
      "Collections",
      "Your taste",
      "Reading DNA",
      "Find a story",
      "Explore",
    ]) {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("button", { name, exact: true })
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        name === "Explore" ? "Discover manga" : name,
      );
      if (name === "Collections") {
        const remove = page.getByRole("button", {
          name: `Remove from shelf: ${title.title}`,
          exact: true,
        });
        await expect(remove).toHaveText("Remove from shelf");
        await expect(remove).toHaveAccessibleName(
          `Remove from shelf: ${title.title}`,
        );
      }
      await noOverflow(page);
      await capture(page, `${width}-${name}`);
    }
  }
  await page.getByRole("button", { name: "Your taste", exact: true }).click();
  const input = page.getByLabel("Preferred genres");
  await expect(input).toHaveAccessibleDescription(
    "Separate choices with commas.",
  );
  expect(await input.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
    "16px",
  );
  expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("ControlOrMeta+Home");
  await page.locator(".skip").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("auth geometry and keyboard remain usable at desktop tablet and mobile widths", async ({
  page,
}) => {
  await setup(page, false);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog");
    for (const register of [false, true]) {
      if (register)
        await page
          .getByRole("button", { name: "Create an account", exact: true })
          .click();
      const box = (await dialog.boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(400);
      const field = (await page
        .getByLabel("Email", { exact: true })
        .boundingBox())!;
      const primary = (await dialog.locator(".primary").boundingBox())!;
      expect(field.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(field.x - primary.x)).toBeLessThan(1);
      expect(Math.abs(field.width - primary.width)).toBeLessThan(1);
      expect(Math.round(field.x - box.x)).toBe(25); // 24px padding + 1px border
      const mode = (await dialog.locator(".auth-switch").boundingBox())!;
      expect(mode.y - primary.y - primary.height).toBe(8);
      if (register)
        await expect(
          page.getByLabel("Password", { exact: true }),
        ).toHaveAccessibleDescription("Use at least 10 characters.");
      await noOverflow(page);
      await capture(page, `${width}-${register ? "register" : "login"}`);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeFocused();
    // Reset the mode for the next viewport without creating an account.
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Sign in instead" }).click();
    await page.keyboard.press("Escape");
  }
});

test("320px with doubled text keeps heading tabs and account controls separate", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 844 });
  // Simulate text-only enlargement, retaining physical layout widths and gaps.
  await page.evaluate(() => {
    const nodes = [...document.querySelectorAll<HTMLElement>("body *")];
    const sizes = nodes.map((node) => ({
      node,
      size: parseFloat(getComputedStyle(node).fontSize),
      line: parseFloat(getComputedStyle(node).lineHeight),
    }));
    for (const { node, size, line } of sizes) {
      node.style.fontSize = `${size * 2}px`;
      if (Number.isFinite(line)) node.style.lineHeight = `${line * 2}px`;
    }
  });
  const heading = (await page
    .getByRole("heading", { name: "Discover manga", exact: true })
    .boundingBox())!;
  const brand = (await page.locator(".brand").boundingBox())!;
  const account = (await page
    .getByRole("button", { name: "Sign out", exact: true })
    .boundingBox())!;
  function separated(a: typeof heading, b: typeof heading) {
    return (
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y
    );
  }
  expect(separated(brand, account)).toBe(true);
  for (const name of ["Browse", "For you"]) {
    const tab = page.getByRole("button", { name, exact: true });
    expect(separated(heading, (await tab.boundingBox())!)).toBe(true);
    await tab.click();
  }
  await noOverflow(page);
  await capture(page, "320-text200-explore");
});
