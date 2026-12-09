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
const user = {
  id: "reader",
  display_name: "Current reader",
  email: "current@example.test",
};
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
}
async function base(page: Page) {
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    return path === "/api/auth/me"
      ? r.fulfill({ status: 401, json: {} })
      : r.fulfill({
          json: path === "/api/taste" ? taste : { items: [], warnings: [] },
        });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function fill(page: Page, email = "reader@example.test") {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("a-valid-password");
}
async function capture(page: Page, name: string) {
  const dialog = page.getByRole("dialog");
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator("#auth-password-label")).toBeVisible();
  const passwordLabel = await page
    .getByLabel("Password", { exact: true })
    .evaluate((input) => {
      const label = input.closest("label")!;
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (node.textContent?.trim() !== "Password") continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        const field = input.getBoundingClientRect();
        return {
          text: node.textContent.trim(),
          width: text.width,
          height: text.height,
          gap: field.top - text.bottom,
        };
      }
      return null;
    });
  expect(passwordLabel?.text).toBe("Password");
  expect(passwordLabel!.width).toBeGreaterThan(40);
  expect(passwordLabel!.height).toBeGreaterThan(0);
  expect(passwordLabel!.gap).toBeGreaterThanOrEqual(0);
  expect(passwordLabel!.gap).toBeLessThanOrEqual(12);
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: "image/png" });
}

test("auth states have compact accessible feedback at desktop tablet mobile and short heights", async ({
  page,
}) => {
  test.setTimeout(120000);
  await base(page);
  let status = 401,
    waiting: ReturnType<typeof gate> | null = null;
  await page.route(/\/api\/auth\/(login|register)$/, async (r) => {
    const pending = waiting;
    if (pending) await pending.promise;
    if (status === 0) return r.abort("failed");
    return r.fulfill({
      status,
      json: {
        detail:
          status === 409
            ? { code: "email_taken", message: "PRIVATE_SERVER_CANARY" }
            : "PRIVATE_SERVER_CANARY",
      },
    });
  });
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
    [320, 568],
    [390, 400],
  ]) {
    await page.setViewportSize({ width, height });
    // Each viewport starts with fresh form state and no retained failed payload.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    if (await page.getByRole("button", { name: "Sign in instead" }).count())
      await page.getByRole("button", { name: "Sign in instead" }).click();
    const prefix = `${width}x${height}`;
    const dialog = page.getByRole("dialog"),
      submit = dialog.locator(".primary");
    await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "20px");
    await expect(dialog.getByRole("heading")).toHaveCSS("line-height", "28px");
    expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(400);
    await capture(page, `${prefix}-default`);
    await page.getByLabel("Email", { exact: true }).focus();
    await expect(page.getByLabel("Email", { exact: true })).toHaveCSS(
      "outline-offset",
      "1px",
    );
    await capture(page, `${prefix}-focus`);
    await submit.click();
    await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
    await expect(
      page.getByLabel("Email", { exact: true }),
    ).toHaveAccessibleDescription("Enter your email address.");
    await capture(page, `${prefix}-validation`);
    await fill(page);
    for (const [code, message] of [
      [401, "Email or password is incorrect."],
      [429, "Too many attempts."],
      [0, "Could not connect."],
      [503, "Sign in is unavailable right now."],
    ] as const) {
      status = code;
      await submit.click();
      await expect(dialog.getByRole("alert")).toContainText(message);
      await expect(dialog.getByRole("alert").getByRole("button")).toHaveCount(
        0,
      );
      await expect(page.getByText("PRIVATE_SERVER_CANARY")).toHaveCount(0);
      await capture(page, `${prefix}-${code || "network"}`);
    }
    waiting = gate();
    await submit.click();
    await expect(submit).toHaveText("Signing in…");
    await expect(page.locator(".auth-form")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(dialog.locator(':scope > [role="status"]')).toHaveText(
      "Signing in…",
    );
    await expect(submit).toHaveCSS("cursor", "default");
    await capture(page, `${prefix}-loading`);
    waiting.release();
    waiting = null;
    await expect(submit).toHaveText("Sign in");
    await page
      .getByRole("button", { name: "Create an account", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await capture(page, `${prefix}-registration`);
    await page.getByLabel("Username").fill("Robin");
    await fill(page);
    status = 409;
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText(
      "This email address is already registered. Sign in or use a different email.",
    );
    await capture(page, `${prefix}-409`);
    waiting = gate();
    await submit.click();
    await expect(submit).toHaveText("Creating account…");
    await expect(dialog.locator(':scope > [role="status"]')).toHaveText(
      "Creating account…",
    );
    await capture(page, `${prefix}-registration-loading`);
    waiting.release();
    waiting = null;
    await expect(submit).toHaveText("Create account");
    await page.getByRole("button", { name: "Close sign in" }).focus();
    await page.keyboard.press("Shift+Tab");
    await expect(
      page.getByRole("button", { name: "Sign in instead" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Close sign in" }),
    ).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeFocused();
});

test("auth validation uses native constraints with associated inline errors and focuses only on submission", async ({
  page,
}) => {
  await base(page);
  let writes = 0;
  await page.route("**/api/auth/login", (r) => {
    writes++;
    return r.fulfill({ status: 401, json: {} });
  });
  const email = page.getByLabel("Email", { exact: true }),
    password = page.getByLabel("Password", { exact: true });
  await expect(email).toHaveAttribute("maxlength", "254");
  await expect(password).toHaveAttribute("minlength", "10");
  await expect(password).toHaveAttribute("maxlength", "128");
  await expect(email).toHaveAttribute("autocomplete", "email");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await email.fill("not-an-email");
  await password.fill("short");
  await page.getByRole("dialog").locator(".primary").click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription(
    "Enter an email address like name@example.com.",
  );
  await expect(password).toHaveAccessibleDescription(
    "Use at least 10 characters.",
  );
  expect(writes).toBe(0);
  await password.fill("a-long-enough-password");
  await expect(password).toBeFocused();
  await expect(password).not.toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill("valid@example.test");
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(writes).toBe(1);
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await expect(page.getByLabel("Username")).toHaveAttribute("maxlength", "100");
  await expect(password).toHaveAttribute("autocomplete", "new-password");
});

test("auth edits and mode changes discard failed payloads and primary submits current fields", async ({
  page,
}) => {
  await base(page);
  const calls: { path: string; data: any }[] = [];
  await page.route(/\/api\/auth\/(login|register)$/, (r) => {
    calls.push({
      path: new URL(r.request().url()).pathname,
      data: r.request().postDataJSON(),
    });
    return r.fulfill({ status: 401, json: { detail: "SECRET" } });
  });
  await fill(page, "old@example.test");
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("current@example.test");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(calls.map((c) => c.data.email)).toEqual([
    "old@example.test",
    "current@example.test",
  ]);
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Retry/ })).toHaveCount(0);
  await page.getByLabel("Username").fill("Robin");
  await fill(page, "new@example.test");
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    path: "/api/auth/register",
    data: { email: "new@example.test", display_name: "Robin" },
  });
  expect(calls).toHaveLength(3);
});

test("pending auth rejects duplicates and late dismissed login cannot replace a new registration", async ({
  page,
}) => {
  await base(page);
  const delayed = gate();
  let logins = 0;
  await page.route("**/api/auth/login", async (r) => {
    logins++;
    await delayed.promise;
    await r.fulfill({
      json: { user: { ...user, id: "old", display_name: "Old reader" } },
    });
  });
  await page.route("**/api/auth/register", (r) =>
    r.fulfill({ json: { user } }),
  );
  await fill(page);
  await page.getByRole("dialog").locator(".primary").click();
  await expect(
    page.getByRole("button", { name: "Create an account", exact: true }),
  ).toBeDisabled();
  await page.locator("form.auth-form").evaluate((form) => {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(logins).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await page.getByLabel("Username").fill("Current reader");
  await fill(page);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  delayed.release();
  await expect(page.locator(".account-name")).toHaveText("Current reader");
  await expect(page.getByText("Old reader")).toHaveCount(0);
});

test("session invalidation releases busy auth without accepting an obsolete response", async ({
  page,
}) => {
  await base(page);
  const delayed = gate();
  await page.route("**/api/auth/login", async (r) => {
    await delayed.promise;
    await r.fulfill({ json: { user } });
  });
  await fill(page);
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.locator(".auth-form")).toHaveAttribute("aria-busy", "true");
  await page.evaluate(async () => {
    (await import("/src/api.ts")).invalidateSession();
  });
  await expect(page.getByRole("dialog").locator(".primary")).toBeEnabled();
  delayed.release();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".account-name")).toHaveCount(0);
});

test("registration validates nonblank usernames and distinguishes only allowlisted conflicts", async ({
  page,
}) => {
  await base(page);
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  let writes = 0;
  let code = "username_taken";
  await page.route("**/api/auth/register", (route) => {
    writes++;
    expect(route.request().postDataJSON().display_name).toBe(
      "月の読者 Ｒｏｂｉｎ",
    );
    return route.fulfill({
      status: 409,
      json: { detail: { code, message: "PRIVATE_CONFLICT_CANARY" } },
    });
  });
  const username = page.getByLabel("Username", { exact: true });
  await expect(username).toHaveAttribute("autocomplete", "username");
  await fill(page);
  await username.fill(" 　");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(username).toBeFocused();
  await expect(username).toHaveAttribute("aria-invalid", "true");
  await expect(username).toHaveAccessibleDescription("Enter a username.");
  expect(writes).toBe(0);
  await username.fill("月の読者 Ｒｏｂｉｎ");
  for (const [nextCode, message] of [
    ["username_taken", "Username is already taken. Choose another."],
    [
      "email_taken",
      "This email address is already registered. Sign in or use a different email.",
    ],
    [
      "unexpected",
      "Account creation is unavailable right now. Please try again.",
    ],
  ]) {
    code = nextCode;
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(page.getByRole("dialog")).not.toContainText(
      "PRIVATE_CONFLICT_CANARY",
    );
  }
  expect(writes).toBe(3);
});

test("shared legacy name requires explicit claim with collision recovery and keyboard containment", async ({
  page,
}) => {
  let claimed = false;
  let collision = true;
  let accountReads = 0;
  let logouts = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: { user: { ...user, needs_username: true } },
      });
    if (path === "/api/auth/logout") {
      logouts++;
      return route.fulfill({ json: {} });
    }
    if (path === "/api/auth/username") {
      expect(route.request().postDataJSON()).toEqual({
        display_name: "月の読者",
      });
      if (collision)
        return route.fulfill({
          status: 409,
          json: {
            detail: { code: "username_taken", message: "PRIVATE_CLAIM_CANARY" },
          },
        });
      claimed = true;
      return route.fulfill({
        json: {
          user: { ...user, display_name: "月の読者", needs_username: false },
        },
      });
    }
    if (path === "/api/taste" || path === "/api/catalog") accountReads++;
    return route.fulfill({
      json: path === "/api/taste" ? taste : { items: [] },
    });
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Choose a username" });
  await expect(dialog).toBeVisible();
  const username = page.getByLabel("Username", { exact: true });
  await expect(username).toHaveValue(user.display_name);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(logouts).toBe(0);
  expect(accountReads).toBe(0);
  await username.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(username).toBeFocused();
  await username.fill("月の読者");
  await dialog.getByRole("button", { name: "Save username" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Username is already taken. Choose another.",
  );
  await expect(dialog).not.toContainText("PRIVATE_CLAIM_CANARY");
  for (const [width, height] of [
    [1440, 1000],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const path = test.info().outputPath(`username-claim-${width}.png`);
    await page.screenshot({ path });
    await test
      .info()
      .attach(`username-claim-${width}`, { path, contentType: "image/png" });
  }
  collision = false;
  await dialog.getByRole("button", { name: "Save username" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".account-name")).toHaveText("月の読者");
  expect(claimed).toBe(true);
});

test("signing out during username claim prevents its late response replacing another account", async ({
  page,
}) => {
  const delayed = gate();
  let started = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: { user: { ...user, needs_username: true } },
      });
    if (path === "/api/auth/username") {
      started = true;
      await delayed.promise;
      return route.fulfill({
        json: {
          user: {
            ...user,
            display_name: "Obsolete name",
            needs_username: false,
          },
        },
      });
    }
    if (path === "/api/auth/login")
      return route.fulfill({
        json: { user: { ...user, id: "reader-b", display_name: "Reader B" } },
      });
    return route.fulfill({
      json: path === "/api/taste" ? taste : { items: [] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Save username" }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await fill(page);
  await page.getByRole("dialog").locator(".primary").click();
  await expect(page.locator(".account-name")).toHaveText("Reader B");
  delayed.release();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".account-name")).toHaveText("Reader B");
});

test("username claim fails closed on malformed success and exposes failed sign-out recovery", async ({
  page,
}) => {
  let responseUser: any = { ...user, display_name: "New name" };
  let failLogout = true;
  let catalogReads = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: { user: { ...user, needs_username: true } },
      });
    if (path === "/api/auth/username")
      return route.fulfill({ json: { user: responseUser } });
    if (path === "/api/auth/logout")
      return route.fulfill({ status: failLogout ? 503 : 200, json: {} });
    if (path === "/api/catalog") catalogReads++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Choose a username" });
  await dialog.getByRole("button", { name: "Save username" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "We couldn’t save your username. Please try again.",
  );
  responseUser = { ...user, id: "another-reader", needs_username: false };
  await dialog.getByRole("button", { name: "Save username" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "We couldn’t save your username. Please try again.",
  );
  expect(catalogReads).toBe(0);
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Something went wrong. Please try again.",
  );
  await expect(
    dialog.getByRole("button", { name: "Retry sign out" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(catalogReads).toBe(0);
  failLogout = false;
  await dialog.getByRole("button", { name: "Retry sign out" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
});
