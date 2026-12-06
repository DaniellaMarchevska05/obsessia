import { test, expect } from "@playwright/test";

test("a failed cover recovers when its URL changes, with an accessible fallback", async ({
  page,
}) => {
  await page.route("**/api/**", (r) =>
    r.request().url().endsWith("/auth/me")
      ? r.fulfill({ status: 401, json: {} })
      : r.fulfill({ json: { items: [], warnings: [] } }),
  );
  await page.route("**/missing-cover.svg", (r) =>
    r.fulfill({ status: 404, body: "" }),
  );
  await page.route("**/working-cover.svg", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="red"/></svg>',
    }),
  );
  await page.goto("/");
  await page.evaluate(async () => {
    const { Cover } = await import("/src/Cover.tsx");
    const { default: React } =
      await import("/node_modules/.vite/deps/react.js");
    const { default: ReactDOM } =
      await import("/node_modules/.vite/deps/react-dom_client.js");
    const host = document.createElement("section");
    host.id = "cover-regression";
    host.style.width = "140px";
    document.body.prepend(host);
    const root = ReactDOM.createRoot(host);
    (window as any).renderCover = (url: string | null) =>
      root.render(
        React.createElement(Cover, {
          title: {
            id: "fixture:cover",
            title: "Cover fixture",
            cover_url: url,
            kind: "manga",
            genres: [],
            tropes: [],
            sources: [],
            content_rating: "unknown",
            description: "",
          },
        }),
      );
    (window as any).renderCover("/missing-cover.svg");
  });
  const host = page.locator("#cover-regression");
  await expect(
    host.getByRole("img", { name: "Cover unavailable for Cover fixture" }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).renderCover("/working-cover.svg"));
  const image = host.getByRole("img", { name: "Cover of Cover fixture" });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(20);
  await expect(host.getByText("Cover unavailable")).toHaveCount(0);
  await page.evaluate(() => (window as any).renderCover(null));
  await expect(
    host.getByRole("img", { name: "Cover unavailable for Cover fixture" }),
  ).toBeVisible();
});
