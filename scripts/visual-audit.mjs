/** Local-only rendered acceptance capture. Requires frontend npm ci + Playwright Chromium.
 * Run against the fixture API for reproducibility; a live local catalog also works.
 * Creates disposable local accounts and reading records. Never runs against a hosted service.
 * Screenshots require human visual inspection; this script does not judge visual quality.
 */
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { chromium } = require("@playwright/test");
const baseURL = process.env.AUDIT_URL || "http://localhost:5174";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname)) {
  throw new Error(
    "Visual audit only accepts a local server. It creates disposable accounts.",
  );
}
const output = resolve(process.env.AUDIT_OUTPUT || ".runtime/visual-audit");
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = {
  baseURL,
  capturedAt: new Date().toISOString(),
  states: [],
  errors: [],
};
try {
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (error) =>
      report.errors.push({ width, runtime: error.message }),
    );
    const capture = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      const dialogOpen = (await page.getByRole("dialog").count()) > 0;
      if (!dialogOpen) {
        await page.waitForFunction(
          () => !document.querySelector(".shelf-loading, .skeletons"),
          undefined,
          { timeout: 45000 },
        );
        // Exercise lazy loading through ordinary scrolling before capturing a long page.
        const height = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        for (let y = 0; y < height; y += 700) {
          await page.evaluate((top) => window.scrollTo(0, top), y);
          await page.waitForTimeout(100);
        }
        await page.evaluate(async () => {
          const visibleImages = [...document.images].filter((image) => {
            const box = image.getBoundingClientRect();
            return box.left < innerWidth && box.right > 0;
          });
          await Promise.race([
            Promise.all(
              visibleImages.map((image) =>
                image.complete
                  ? Promise.resolve()
                  : new Promise((resolve) => {
                      image.addEventListener("load", resolve, { once: true });
                      image.addEventListener("error", resolve, { once: true });
                    }),
              ),
            ),
            new Promise((resolve) => setTimeout(resolve, 3000)),
          ]);
        });
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.waitForTimeout(250);
      const measurements = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        dialogWidth: document.querySelector("dialog")?.getBoundingClientRect()
          .width,
      }));
      const file = `${width}-${name}.png`;
      // Full-page capture of fixed dialogs can paint off-viewport backdrop/skip-link artifacts.
      await page.screenshot({
        path: resolve(output, file),
        fullPage: !dialogOpen,
      });
      report.states.push({ width, name, file, ...measurements });
      if (measurements.documentWidth > width)
        report.errors.push({
          width,
          name,
          error: "Document horizontal overflow",
        });
    };
    const visit = async (label, ready) => {
      await page.getByRole("button", { name: label, exact: true }).click();
      if (ready) await ready.waitFor();
    };
    const step = async (name, action) => {
      try {
        await action();
      } catch (error) {
        report.errors.push({ width, name, error: error.message });
        await page.screenshot({
          path: resolve(output, `${width}-FAILED-${name}.png`),
          fullPage: true,
        });
        await page.keyboard.press("Escape");
      }
    };
    const api = async (path, method = "GET", data) => {
      const response = await context.request.fetch(`/api${path}`, {
        method,
        data,
        headers: { Origin: new URL(baseURL).origin },
      });
      if (!response.ok())
        throw new Error(`${method} ${path}: ${response.status()}`);
      return response.json();
    };
    await page.goto("/");
    await step("restricted", async () => {
      await page
        .getByRole("button", { name: "Content controls", exact: true })
        .waitFor();
      await page.waitForTimeout(500);
      await capture("first-visit");
      await page
        .getByRole("button", { name: "Content controls", exact: true })
        .click();
      await capture("content-controls");
      await page
        .getByLabel("Include titles with unknown content ratings")
        .uncheck();
      await page
        .getByRole("button", { name: "Content controls", exact: true })
        .click();
      await capture("explore-restricted");
    });
    await step("authentication", async () => {
      await page
        .getByRole("button", { name: "Sign in", exact: true })
        .first()
        .click();
      await capture("sign-in");
      await page
        .getByRole("button", { name: "Create an account", exact: true })
        .click();
      await capture("sign-up");
      await page.getByLabel("Display name").fill("Visual audit reader");
      await page
        .getByLabel("Email", { exact: true })
        .fill(`audit-${Date.now()}-${width}@example.test`);
      await page
        .getByLabel("Password", { exact: true })
        .fill("local-visual-audit-2026");
      await page
        .getByRole("button", { name: "Create account", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    });
    for (const [label, slug, ready] of [
      [
        "My library",
        "library-empty",
        () =>
          page.getByRole("heading", {
            name: "Your first chapter starts here.",
          }),
      ],
      [
        "Collections",
        "collections-empty",
        () => page.getByLabel("Collection name", { exact: true }),
      ],
      ["Reading DNA", "dna-empty", () => page.locator(".dna")],
      [
        "Your taste",
        "taste",
        () => page.getByRole("button", { name: "Save my taste" }),
      ],
    ])
      await step(slug, async () => {
        await visit(label, ready());
        await capture(slug);
      });
    let title;
    await step("seed-local-reading", async () => {
      const taste = await api("/taste");
      await api("/taste", "PUT", {
        ...taste,
        allow_unknown: true,
        preferred_genres: ["Romance"],
        preferred_tropes: ["slow burn"],
        disliked_tropes: ["love triangle"],
      });
      const catalog = await api(
        "/catalog?allow_unknown=true&allow_adult=false&limit=24",
      );
      title = catalog.items.find((item) => item.cover_url) || catalog.items[0];
      if (!title)
        throw new Error(
          "No eligible catalog title. Populated screens cannot be reviewed.",
        );
      await api(`/library/${encodeURIComponent(title.id)}`, "PUT", {
        status: "reading",
        progress: 7,
        rating: 9,
        favorite: true,
      });
      const collection = await api("/collections", "POST", {
        name: "Quiet evenings",
        description: "Stories worth returning to.",
        color: "#b32735",
      });
      await api(
        `/collections/${collection.id}/titles/${encodeURIComponent(title.id)}`,
        "PUT",
      );
      await page.reload();
    });
    await step("explore", async () => {
      await page.locator(".titlecard").first().waitFor();
      // Wait for the shelf requests and their real cover images, without requiring idle analytics.
      await page.waitForTimeout(1200);
      await capture("explore-populated");
      await page.getByRole("button", { name: "BL", exact: true }).click();
      await page.waitForTimeout(800);
      await capture("explore-bl");
      await page.getByRole("button", { name: "For you", exact: true }).click();
      await page.waitForTimeout(800);
      await capture("recommendations");
    });
    for (const [label, slug, ready] of [
      [
        "My library",
        "library-populated",
        () => page.getByRole("button", { name: "Update reading" }).first(),
      ],
      [
        "Collections",
        "collections-populated",
        () => page.getByLabel("Rename collection"),
      ],
      ["Reading DNA", "dna-populated", () => page.locator("meter").first()],
    ])
      await step(slug, async () => {
        await visit(label, ready());
        await capture(slug);
      });
    await step("title-dialog", async () => {
      await visit(
        "My library",
        page.getByRole("button", { name: "Update reading" }).first(),
      );
      await page
        .getByRole("button", { name: "Update reading" })
        .first()
        .click();
      await page.getByLabel("Reading status").waitFor();
      await capture("title-dialog");
      await page.locator("dialog").evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await capture("title-dialog-bottom");
      await page.keyboard.press("Escape");
    });
    for (const [label, slug] of [
      ["Talk it through", "conversation"],
      ["Find a forgotten title", "title-finder"],
      ["From an image", "image-finder"],
    ]) {
      await step(slug, async () => {
        await visit(
          "Find a story",
          page.getByRole("button", { name: label, exact: true }),
        );
        await page.getByRole("button", { name: label, exact: true }).click();
        await capture(slug);
      });
    }
    for (const label of ["Privacy", "Terms"])
      await step(label, async () => {
        await page.getByRole("button", { name: label, exact: true }).click();
        await capture(label.toLowerCase());
        await page.keyboard.press("Escape");
      });
    await step("404", async () => {
      await page.goto("/missing-audit-page");
      await capture("404");
    });
    await context.close();
  }
} finally {
  await browser.close();
  await writeFile(
    resolve(output, "report.json"),
    JSON.stringify(report, null, 2),
  );
}
console.log(
  `Captured ${report.states.length} states; ${report.errors.length} errors. Evidence: ${output}`,
);
if (report.errors.length) process.exitCode = 1;
