import { test, expect, type Page } from "@playwright/test";

const taste = {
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
};
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}
async function setup(page: Page) {
  const state = {
    writes: [] as Buffer[],
    waiting: null as ReturnType<typeof gate> | null,
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/identify-image") {
      state.writes.push(route.request().postDataBuffer()!);
      await state.waiting?.promise;
      return route.fulfill({
        json: {
          message: "No matching story found in this test.",
          route: "image_unidentified",
          items: [],
          warnings: [],
        },
      });
    }
    return route.fulfill({
      json:
        path === "/api/auth/me"
          ? { user: { id: "image-test", display_name: "Test reader" } }
          : path === "/api/taste"
            ? taste
            : { items: [] },
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Find a story", exact: true })
    .click();
  await page
    .getByRole("button", { name: "From an image", exact: true })
    .click();
  return state;
}
async function panel(page: Page, name = "synthetic-panel.png") {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 320;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#f5f6f8";
    context.fillRect(0, 0, 240, 320);
    context.strokeStyle = "#202733";
    context.lineWidth = 3;
    context.strokeRect(16, 16, 208, 288);
    context.beginPath();
    context.moveTo(32, 230);
    context.lineTo(115, 100);
    context.lineTo(210, 230);
    context.stroke();
    context.fillStyle = "#202733";
    context.font = "16px sans-serif";
    context.fillText("TEST PANEL", 65, 275);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}
async function drop(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const data = await page.evaluateHandle(
    ({ bytes, name, type }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
      return transfer;
    },
    { bytes: [...file.buffer], name: file.name, type: file.mimeType },
  );
  await page
    .locator(".image-dropzone")
    .dispatchEvent("dragover", { dataTransfer: data });
  await page
    .locator(".image-dropzone")
    .dispatchEvent("drop", { dataTransfer: data });
  await data.dispose();
}

test("keyboard picker submits chosen bytes and clues while pending controls reject replacement", async ({
  page,
}) => {
  const state = await setup(page);
  const file = await panel(page, "a-very-long-image-name-".repeat(12) + ".png");
  const add = page.getByRole("button", { name: "Add an image", exact: true });
  await add.focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(file);
  await expect(
    page.getByRole("img", { name: "Selected image preview" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Replace image" }),
  ).toBeFocused();
  await expect(page.locator("main")).not.toContainText(file.name);
  await page
    .getByLabel("Extra clues (optional)")
    .fill("A red scarf & a rainy station");
  state.waiting = gate();
  await page.getByRole("button", { name: "Find title", exact: true }).click();
  await expect(page.getByRole("button", { name: "Searching…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Searching…" })).toHaveCSS(
    "cursor",
    "default",
  );
  await expect(
    page.getByRole("button", { name: "Replace image" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Remove image" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Extra clues (optional)")).toBeDisabled();
  const source = await page.locator(".image-preview img").getAttribute("src");
  await drop(page, await panel(page, "ignored.png"));
  await expect(page.locator(".image-preview img")).toHaveAttribute(
    "src",
    source!,
  );
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0].includes(file.buffer)).toBe(true);
  expect(state.writes[0].toString()).toContain(
    'name="query"\r\n\r\nA red scarf & a rainy station',
  );
  state.waiting.release();
  await expect(page.locator(".bubble.assistant")).toContainText(
    "No matching story found in this test.",
  );
});

test("dropped files validate immediately and invalid replacement cannot submit the previous image", async ({
  page,
}) => {
  const state = await setup(page);
  await page.getByRole("button", { name: "Find title", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Add an image to find its title.",
  );
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeFocused();
  await drop(page, await panel(page));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("img", { name: "Selected image preview" }),
  ).toBeVisible();
  await drop(page, {
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.getByRole("alert")).toHaveText(
    "Choose a PNG, JPEG or WebP image.",
  );
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  await page.getByRole("button", { name: "Find title", exact: true }).click();
  expect(state.writes).toHaveLength(0);
  await page.locator("input[type=file]").setInputFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(page.getByRole("alert")).toHaveText(
    "Choose an image smaller than 5 MB.",
  );
  await page.getByRole("button", { name: "Find title", exact: true }).click();
  expect(state.writes).toHaveLength(0);
});

test("replacement and removal revoke previews and keep keyboard focus on the picker", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    (window as any).imageUrls = { created: [], revoked: [] };
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      (window as any).imageUrls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      (window as any).imageUrls.revoked.push(url);
      revoke(url);
    };
  });
  await setup(page);
  await page.locator("input[type=file]").setInputFiles(await panel(page));
  await expect(page.locator(".image-preview img")).toBeVisible();
  const old = await page.locator(".image-preview img").getAttribute("src");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace image" }).click();
  await (await chooser).setFiles(await panel(page, "replacement.png"));
  await expect
    .poll(() => page.evaluate(() => (window as any).imageUrls.revoked))
    .toContain(old);
  const remove = page.getByRole("button", { name: "Remove image" });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles(await panel(page));
  await expect(page.locator(".image-preview img")).toBeVisible();
  await page.getByRole("button", { name: "Talk it through" }).click();
  expect(
    await page.evaluate(() => {
      const urls = (window as any).imageUrls;
      return urls.created.every((url: string) => urls.revoked.includes(url));
    }),
  ).toBe(true);
});

test("fixture upload states stay compact at desktop tablet and mobile sizes", async ({
  page,
}) => {
  const state = await setup(page);
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "New conversation" }).click();
    const capture = async (name: string) => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.evaluate(() => document.fonts.ready);
      const path = test.info().outputPath(`fixture-${name}-${width}.png`);
      await page.screenshot({ path, fullPage: true });
      await test
        .info()
        .attach(`Fixture ${name} ${width}`, { path, contentType: "image/png" });
    };
    await capture("empty");
    await page.locator("input[type=file]").setInputFiles(await panel(page));
    await expect(page.locator(".image-preview img")).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".image-preview img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(240);
    await capture("selected");
    await page.locator("input[type=file]").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("invalid fixture"),
    });
    await expect(page.getByRole("alert")).toBeVisible();
    await capture("error");
    await page.locator("input[type=file]").setInputFiles(await panel(page));
    state.waiting = gate();
    await page.getByRole("button", { name: "Find title", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Searching…" }),
    ).toBeDisabled();
    await capture("loading");
    state.waiting.release();
    await expect(
      page.getByRole("button", { name: "Find title", exact: true }),
    ).toBeEnabled();
  }
});
