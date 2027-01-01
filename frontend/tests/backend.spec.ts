import { test, expect } from "@playwright/test";
test("real account, preferences, collection and reading lifecycle", async ({
  page,
}) => {
  test.skip(
    process.env.E2E_REAL_API !== "1",
    "Run npm run test:e2e with the fixture backend on port 8001",
  );
  await page.goto("/");
  await expect(page.locator(".titlecard").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Sign in", exact: false })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await page
    .getByLabel("Username")
    .fill(`UI reader ${Date.now()} ${test.info().project.name}`);
  await page
    .getByLabel("Email", { exact: true })
    .fill(`reader-${Date.now()}-${test.info().project.name}@example.test`);
  await page
    .getByLabel("Password", { exact: true })
    .fill("reading-room-test-2026");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Your taste", exact: false }).click();
  await page.getByLabel("Preferred genres", { exact: false }).fill("romance");
  await page.getByLabel("allow unknown").check();
  await page.getByRole("button", { name: "Save my taste" }).click();
  await expect(page.getByRole("status")).toContainText("saved");
  await page.getByRole("button", { name: "Collections", exact: false }).click();
  await page
    .getByLabel("Collection name", { exact: true })
    .fill("Quiet evenings");
  await page
    .getByLabel("Collection description", { exact: true })
    .fill("Stories worth keeping");
  await page.getByRole("button", { name: "Create shelf" }).click();
  await expect(page.getByLabel("Rename collection")).toHaveValue(
    "Quiet evenings",
  );
  await expect(
    page.locator(".collection").getByText(
      "Open a title and add it to this collection to start your shelf.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByLabel("Rename collection").fill("Long evenings");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Rename collection")).toHaveValue(
    "Long evenings",
  );
  await page.getByRole("button", { name: "Explore", exact: false }).click();
  await expect(page.locator(".titlecard").first()).toBeVisible();
  await page.locator(".titlecard").first().click();
  await page.getByLabel("Reading status").selectOption("reading");
  await page.getByLabel("Chapters read", { exact: true }).fill("4");
  await page.getByLabel("Rating / 10").fill("8");
  await page.getByLabel("Favorite", { exact: true }).check();
  await page.getByRole("button", { name: "Save reading" }).click();
  await page.getByRole("button", { name: "My library", exact: false }).click();
  await expect(
    page.getByText("reading · 4 chapters read · 8/10 · Favorite"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Update reading" }).click();
  await page
    .getByLabel("Add to collection")
    .selectOption({ label: "Long evenings" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Collections", exact: false }).click();
  await expect(page.locator(".titlecard")).toHaveCount(1);
  await expect(
    page.getByText(
      "Open a title and add it to this collection to start your shelf.",
    ),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Delete shelf" }).click();
  await expect(page.getByText("A shelf for every feeling.")).toBeVisible();
  await page.getByRole("button", { name: "Reading DNA", exact: false }).click();
  await expect(
    page.getByRole("heading", { name: "Stories in your reading history" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
