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
async function panel(
  page: Page,
  name = "synthetic-panel.png",
  mimeType = "image/png",
) {
  const base64 = await page.evaluate((mimeType) => {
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
    return canvas.toDataURL(mimeType).split(",")[1];
  }, mimeType);
  return { name, mimeType, buffer: Buffer.from(base64, "base64") };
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
  const input = page.locator("input[type=file]");
  await input.evaluate((element) => {
    element.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        element.setAttribute("data-picker-activated", "true");
      },
      { once: true },
    );
  });
  await add.focus();
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input).toHaveAttribute("data-picker-activated", "true");
  await input.setInputFiles(file);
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
  const evidence = test.info().outputPath("keyboard-remove-focused-picker.png");
  await page.screenshot({ path: evidence, fullPage: true });
  await test.info().attach("Keyboard remove restores picker", {
    path: evidence,
    contentType: "image/png",
  });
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

test("real browser keyboard clipboard accepts a screenshot from body and clues without changing text paste", async ({
  page,
}) => {
  await setup(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const file = await panel(page);
  const writeImage = () =>
    page.evaluate(
      async (bytes) => {
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/png": new Blob([new Uint8Array(bytes)], {
              type: "image/png",
            }),
          }),
        ]);
      },
      [...file.buffer],
    );
  await writeImage();
  await page
    .getByRole("heading", { name: "Find a story", exact: true })
    .click();
  await page.keyboard.press("ControlOrMeta+V");
  await expect(
    page.getByRole("img", { name: "Selected image preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove image" }).click();
  const clues = page.getByLabel("Extra clues (optional)");
  await clues.fill("Remembered scene: ");
  await writeImage();
  await clues.focus();
  await page.keyboard.press("ControlOrMeta+V");
  await expect(
    page.getByRole("img", { name: "Selected image preview" }),
  ).toBeVisible();
  await expect(clues).toBeFocused();
  await expect(clues).toHaveValue("Remembered scene: ");
  await page.evaluate(() => navigator.clipboard.writeText("a train at dusk"));
  await page.keyboard.press("ControlOrMeta+V");
  await expect(clues).toHaveValue("Remembered scene: a train at dusk");
  for (const [width, height] of [
    [1440, 1000],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const path = test.info().outputPath(`fixture-real-clipboard-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Fixture clipboard ${width}`, { path, contentType: "image/png" });
  }
  await page.getByRole("button", { name: "Remove image" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Explore", exact: true })
    .click();
  await writeImage();
  await page
    .getByRole("heading", { name: "Discover manga", exact: true })
    .click();
  await page.keyboard.press("ControlOrMeta+V");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Find a story", exact: true })
    .click();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
});

test("items-only clipboard and empty MIME drops use real bytes, while URL drops never fetch", async ({
  page,
}) => {
  const state = await setup(page);
  const file = await panel(page, "no-extension");
  for (const eventType of ["paste", "drop"]) {
    const prevented = await page.evaluate(
      ({ bytes, eventType }) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(bytes)], "no-extension", { type: "" }),
        );
        Object.defineProperty(transfer, "files", { value: [] }); // Browser items-only fallback.
        const event =
          eventType === "paste"
            ? new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: transfer,
              })
            : new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer: transfer,
              });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      },
      { bytes: [...file.buffer], eventType },
    );
    expect(prevented).toBe(true);
    await expect(page.locator(".image-preview img")).toBeVisible();
    await page.getByRole("button", { name: "Find title", exact: true }).click();
    await expect
      .poll(() => state.writes.length)
      .toBe(eventType === "paste" ? 1 : 2);
    expect(state.writes.at(-1)!.toString()).toContain(
      "Content-Type: image/png",
    );
    expect(state.writes.at(-1)!.includes(file.buffer)).toBe(true);
    await expect(
      page.getByRole("button", { name: "Find title", exact: true }),
    ).toBeEnabled();
  }
  for (const mimeType of ["image/jpeg", "image/webp"]) {
    const encoded = await panel(page, "clipboard-without-extension", mimeType);
    await drop(page, { ...encoded, mimeType: "" });
    await expect
      .poll(() =>
        page
          .locator(".image-preview img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(240);
  }
  const selectedSource = await page
    .locator(".image-preview img")
    .getAttribute("src");
  const textDrop = await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      "text/html",
      '<a href="https://example.test">A remembered scene</a>',
    );
    data.setData("text/uri-list", "https://example.test");
    const event = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: data,
    });
    document.querySelector("textarea")!.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(textDrop).toBe(false);
  await expect(page.locator(".image-preview img")).toHaveAttribute(
    "src",
    selectedSource!,
  );
  let remoteRequests = 0;
  await page.route("https://remote-image.example/**", (route) => {
    remoteRequests++;
    return route.abort();
  });
  const result = await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.setData("text/uri-list", "https://remote-image.example/panel.png");
    transfer.setData(
      "text/html",
      '<img src="https://remote-image.example/panel.png">',
    );
    const event = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    });
    document.querySelector(".image-dropzone")!.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(result).toBe(true);
  await expect(page.getByRole("alert")).toHaveText(
    "Copy the image itself or choose a saved file.",
  );
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  expect(remoteRequests).toBe(0);
  await drop(page, {
    name: "fake.png",
    mimeType: "",
    buffer: Buffer.from("not image bytes"),
  });
  await expect(page.getByRole("alert")).toHaveText(
    "Choose a PNG, JPEG or WebP image.",
  );
  expect(state.writes).toHaveLength(2);
});

test("oversized paste is rejected before reads and image handlers ignore dialogs other forms and other modes", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    const original = Blob.prototype.slice;
    Blob.prototype.slice = function (...args) {
      if (this.size > 5 * 1024 * 1024)
        throw Error("Oversized file must not be read");
      return original.apply(this, args);
    };
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large", { type: "" }),
    );
    document.body.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  });
  await expect(page.getByRole("alert")).toHaveText(
    "Choose an image smaller than 5 MB.",
  );
  const file = await panel(page);
  const paste = (target: string) =>
    page.evaluate(
      ({ bytes, target }) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(bytes)], "panel.png", { type: "image/png" }),
        );
        const event = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: transfer,
        });
        document.querySelector(target)!.dispatchEvent(event);
        return event.defaultPrevented;
      },
      { bytes: [...file.buffer], target },
    );
  await page.getByRole("button", { name: "Privacy", exact: true }).click();
  expect(await paste("dialog")).toBe(false);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.id = "unrelated-fixture-form";
    document.body.append(form);
  });
  expect(await paste("#unrelated-fixture-form")).toBe(false);
  await page.getByRole("button", { name: "Talk it through" }).click();
  expect(await paste("textarea")).toBe(false);
  await page
    .getByRole("button", { name: "From an image", exact: true })
    .click();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
});

test("delayed MIME extraction cannot restore removed replaced or unmounted files", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    const original = Blob.prototype.arrayBuffer;
    (window as any).releaseImageReads = [];
    Blob.prototype.arrayBuffer = async function () {
      if (this.size === 12)
        await new Promise<void>((resolve) =>
          (window as any).releaseImageReads.push(resolve),
        );
      return original.call(this);
    };
  });
  const file = await panel(page);
  const start = () => drop(page, { ...file, mimeType: "" });
  const release = () =>
    page.evaluate(() =>
      (window as any).releaseImageReads
        .splice(0)
        .forEach((resolve: () => void) => resolve()),
    );
  await start();
  await expect(page.getByRole("status")).toHaveText("Checking image…");
  const removeAfterValidation = page.getByRole("button", {
    name: "Remove image",
  });
  await removeAfterValidation.focus();
  await release();
  await expect(page.locator(".image-preview img")).toBeVisible();
  await expect(removeAfterValidation).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeFocused();
  await start();
  await expect(page.getByRole("status")).toHaveText("Checking image…");
  await page.getByRole("button", { name: "Remove image" }).click();
  await release();
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  await start();
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.locator(".image-preview img")).toBeVisible();
  const source = await page.locator(".image-preview img").getAttribute("src");
  await release();
  await expect(page.locator(".image-preview img")).toHaveAttribute(
    "src",
    source!,
  );
  await start();
  await page.getByRole("button", { name: "Talk it through" }).click();
  await release();
  await page
    .getByRole("button", { name: "From an image", exact: true })
    .click();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
  await start();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Explore", exact: true })
    .click();
  await release();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Find a story", exact: true })
    .click();
  await expect(page.locator(".image-preview img")).toHaveCount(0);
});

test("image no-match preserves bytes and clues for resubmission while conversation resets stay private", async ({
  page,
}) => {
  const state = await setup(page);
  const file = await panel(page);
  const clues = "A red scarf at a rainy station";
  await page.locator("input[type=file]").setInputFiles(file);
  await page.getByLabel("Extra clues (optional)").fill(clues);
  await page.getByRole("button", { name: "Find title", exact: true }).click();
  await expect(
    page.getByText("No matching story found in this test."),
  ).toBeVisible();
  await expect(page.getByLabel("Extra clues (optional)")).toHaveValue(clues);

  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(
      page.getByRole("img", { name: "Selected image preview" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const path = test.info().outputPath(`fixture-image-no-match-${width}.png`);
    await page.screenshot({ path, fullPage: true });
    await test
      .info()
      .attach(`Fixture image no-match ${width}`, {
        path,
        contentType: "image/png",
      });
  }

  await page.getByRole("button", { name: "Find title", exact: true }).click();
  await expect(
    page.getByText("No matching story found in this test."),
  ).toHaveCount(2);
  expect(state.writes).toHaveLength(2);
  for (const body of state.writes) {
    expect(body.includes(file.buffer)).toBe(true);
    expect(body.toString()).toContain('name="query"\r\n\r\n' + clues);
  }
  await expect(page.getByLabel("Extra clues (optional)")).toHaveValue(clues);

  await page.getByRole("button", { name: "New conversation" }).click();
  await expect(page.getByLabel("Extra clues (optional)")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(clues, { exact: true })).toHaveCount(0);

  await page.route("**/api/discover", (route) =>
    route.fulfill({
      json: {
        message: "Text discovery test response.",
        items: [],
        warnings: [],
        thread_id: "fixture-thread",
      },
    }),
  );
  for (const [mode, submit] of [
    ["Talk it through", "Find my next chapter"],
    ["Find a forgotten title", "Find this title"],
  ]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.getByLabel("Your story clues").fill(clues);
    await page.getByRole("button", { name: submit, exact: true }).click();
    await expect(page.getByText("Text discovery test response.")).toBeVisible();
    await expect(page.getByLabel("Your story clues")).toHaveValue("");
  }
  await page
    .getByRole("button", { name: "From an image", exact: true })
    .click();
  await expect(page.getByLabel("Extra clues (optional)")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Add an image", exact: true }),
  ).toBeVisible();
});
