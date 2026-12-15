import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";

// CI builds before browser tests. Serve those exact assets through interception;
// the real browser enforces the header copied from the deployed nginx config.
test("production CSP allows local image preview without permitting injected scripts", async ({
  page,
}) => {
  const dist = resolve("dist");
  const config = await readFile(resolve("../infra/nginx.conf"), "utf8");
  const csp = config.match(
    /add_header Content-Security-Policy "([^"]+)" always;/,
  )?.[1];
  expect(csp, "nginx must declare its production CSP").toBeTruthy();
  const violations: { directive: string; uri: string }[] = [];
  await page.exposeFunction(
    "recordCspViolation",
    (directive: string, uri: string) => {
      violations.push({ directive, uri });
    },
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as any).recordCspViolation(
        event.effectiveDirective,
        event.blockedURI,
      );
    }),
  );
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) {
      const data =
        url.pathname === "/api/auth/me"
          ? { user: { id: "csp-fixture", display_name: "Test reader" } }
          : url.pathname === "/api/taste"
            ? {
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
              }
            : { items: [], warnings: [] };
      return route.fulfill({ json: data });
    }
    if (url.hostname !== "localhost") return route.abort();
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    // Only the built document, assets and favicon are needed by this test.
    if (!(
      file === "index.html" ||
      file.startsWith("assets/") ||
      file === "favicon.svg"
    ))
      return route.fulfill({ status: 404, body: "" });
    const body = await readFile(resolve(dist, file));
    return route.fulfill({
      body,
      contentType: (
        {
          ".html": "text/html",
          ".js": "application/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml",
        } as Record<string, string>
      )[extname(file)],
      headers: { "Content-Security-Policy": csp! },
    });
  });
  await page.goto("/?page=discover&mode=image");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 160;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#b32735";
    context.fillRect(0, 0, 120, 160);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "generated-csp-fixture.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  const preview = page.getByRole("img", { name: "Selected image preview" });
  await expect(preview).toBeVisible();
  await expect
    .poll(() =>
      preview.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(120);
  expect(violations.filter((value) => value.directive === "img-src")).toEqual(
    [],
  );
  // Confirm the header is actively enforced, rather than only testing its text.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.cspCanaryExecuted = true";
    document.body.append(script);
  });
  await expect
    .poll(() =>
      violations.some((value) => value.directive === "script-src-elem"),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => (window as any).cspCanaryExecuted),
  ).toBeUndefined();
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const path = test.info().outputPath(`production-preview-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test.info().attach(`Production preview ${width}`, {
      path,
      contentType: "image/png",
    });
  }
});
