import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", (r) =>
    r.request().url().endsWith("/auth/me")
      ? r.fulfill({ status: 401, json: {} })
      : r.fulfill({ json: { items: [], warnings: [] } }),
  );
  await page.goto("/");
});

test("server diagnostics stay out of reader errors and retries can recover", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/check", (r) =>
    ++calls === 1
      ? r.fulfill({
          status: 503,
          json: {
            detail: "INTERNAL_NOTES configure MU_MCP_COMMAND stack trace",
          },
        })
      : r.fulfill({ json: { ok: true } }),
  );
  const failure = await page.evaluate(async () => {
    const { api, ApiError } = await import("/src/api.ts");
    try {
      await api("/check");
    } catch (e: any) {
      return {
        status: e.status,
        message: e.message,
        typed: e instanceof ApiError,
      };
    }
  });
  expect(failure).toEqual({
    status: 503,
    message: "Something went wrong. Please try again.",
    typed: true,
  });
  expect(
    await page.evaluate(async () =>
      (await import("/src/api.ts")).api("/check"),
    ),
  ).toEqual({ ok: true });
});

test("malformed successful responses fail honestly and transport errors explain recovery", async ({
  page,
}) => {
  await page.route("**/api/bad-json", (r) =>
    r.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<html>Internal proxy notes</html>",
    }),
  );
  await page.route("**/api/disconnected", (r) => r.abort("failed"));
  for (const [path, status, message] of [
    ["/bad-json", 502, "We couldn't load this response. Please try again."],
    [
      "/disconnected",
      0,
      "Could not connect. Check your connection and try again.",
    ],
  ] as const) {
    const result = await page.evaluate(async (path) => {
      try {
        await (await import("/src/api.ts")).api(path);
      } catch (e: any) {
        return { status: e.status, message: e.message };
      }
    }, path);
    expect(result).toEqual({ status, message });
  }
});

test("validation and throttling keep useful instructions without echoing internal details", async ({
  page,
}) => {
  for (const [status, message] of [
    [422, "Check your details and try again."],
    [429, "You're going a little fast. Wait a moment and try again."],
    [401, "Email or password is incorrect."],
  ] as const) {
    await page.route("**/api/auth/login", (r) =>
      r.fulfill({ status, json: { detail: "INTERNAL_NOTES database schema" } }),
    );
    const result = await page.evaluate(async () => {
      try {
        await (await import("/src/api.ts")).api("/auth/login", "POST", {});
      } catch (e: any) {
        return { status: e.status, message: e.message };
      }
    });
    expect(result).toEqual({ status, message });
  }
});

test("conflict codes are allowlisted only for their exact account endpoints and 409", async ({
  page,
}) => {
  for (const [path, status, detail, code, message] of [
    [
      "/auth/register",
      409,
      { code: "username_taken" },
      "username_taken",
      "Username is already taken. Choose another.",
    ],
    [
      "/auth/register",
      409,
      { code: "email_taken" },
      "email_taken",
      "This email address is already registered. Sign in or use a different email.",
    ],
    [
      "/auth/register",
      409,
      { code: "PRIVATE_CODE" },
      undefined,
      "Account creation is unavailable right now. Please try again.",
    ],
    [
      "/auth/register",
      409,
      "PRIVATE_DETAIL",
      undefined,
      "Account creation is unavailable right now. Please try again.",
    ],
    [
      "/auth/login",
      409,
      { code: "email_taken" },
      undefined,
      "This item has changed. Refresh and try again.",
    ],
    [
      "/auth/login",
      401,
      { code: "username_taken" },
      undefined,
      "Email or password is incorrect.",
    ],
    [
      "/auth/register",
      503,
      { code: "email_taken" },
      undefined,
      "Something went wrong. Please try again.",
    ],
    [
      "/auth/username",
      409,
      { code: "username_taken" },
      "username_taken",
      "Username is already taken. Choose another.",
    ],
    [
      "/auth/username",
      409,
      { code: "email_taken" },
      undefined,
      "We couldn’t save your username. Please try again.",
    ],
    [
      "/auth/username",
      409,
      { code: "username_already_set" },
      undefined,
      "We couldn’t save your username. Please try again.",
    ],
  ] as const) {
    await page.route("**/api" + path, (route) =>
      route.fulfill({ status, json: { detail, message: "PRIVATE_MESSAGE" } }),
    );
    const result = await page.evaluate(async (path) => {
      try {
        await (await import("/src/api.ts")).api(path, "POST", {});
      } catch (error: any) {
        return { code: error.code, message: error.message };
      }
    }, path);
    expect(result).toEqual({ code, message });
  }
});
