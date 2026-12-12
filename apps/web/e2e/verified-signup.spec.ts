import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { z } from "zod";

const inbox = process.env.TANDAAN_MAILPIT_ORIGIN;
const mailboxMessages = z.object({
  messages: z.array(z.object({ ID: z.string() })).nullable(),
});
const mailboxMessage = z.object({ Text: z.string() });

async function waitForMail(
  request: APIRequestContext,
  email: string,
  subject: string,
) {
  if (!inbox)
    throw new Error("The smoke stack must provide the Mailpit inbox URL.");

  let messageId: string | undefined;
  const search = new URL("/api/v1/search", inbox);
  search.searchParams.set("query", `to:"${email}" subject:"${subject}"`);
  await expect
    .poll(async () => {
      const result = await request.get(search.href);
      expect(result.ok()).toBe(true);
      messageId = mailboxMessages.parse(await result.json()).messages?.[0]?.ID;
      return Boolean(messageId);
    })
    .toBe(true);

  const message = await request.get(`${inbox}/api/v1/message/${messageId}`);
  expect(message.ok()).toBe(true);
  return mailboxMessage.parse(await message.json()).Text;
}

function emailLink(message: string) {
  const link = message
    .split(/\r?\n/)
    .find((line) => line.startsWith("https://"));
  if (!link) throw new Error("The email had no HTTPS link.");
  return link;
}

async function startSignup(
  page: Page,
  request: APIRequestContext,
  email: string,
  path = "/",
) {
  await page.goto(path);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(
    page.getByText(
      "If this address can receive a verification link, we’ll send one.",
    ),
  ).toBeVisible();
  return emailLink(
    await waitForMail(request, email, "Verify your Tandaan email address"),
  );
}

async function createAccount(
  page: Page,
  request: APIRequestContext,
  email: string,
  password: string,
  path = "/",
) {
  await page.goto(await startSignup(page, request, email, path));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test.describe("time-zone setup with a browser suggestion", () => {
  test.use({ timezoneId: "Asia/Manila" });

  test("confirms the suggested zone and restores the browser’s appearance", async ({
    page,
    request,
  }) => {
    await createAccount(
      page,
      request,
      "suggested-zone@example.com",
      "Follow the river past the hillside",
    );

    await expect(page.getByLabel("Time zone", { exact: true })).toHaveValue(
      "Asia/Manila",
    );
    await page.getByRole("button", { name: "Save time zone" }).click();
    await expect(
      page.getByRole("heading", { name: "Time tracking" }),
    ).toBeVisible();
    await expect(page.getByText("Asia/Manila", { exact: true })).toBeVisible();

    await page.emulateMedia({ colorScheme: "dark" });
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-theme", "dark");
    const settings = page.getByRole("button", { name: "Account settings" });
    const dialog = page.getByRole("dialog", { name: "Account settings" });
    const appearance = dialog.getByLabel("Appearance");
    await settings.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(appearance).toHaveValue("system");
    await appearance.selectOption("light");
    await expect(root).toHaveAttribute("data-theme", "light");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(settings).toBeFocused();

    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Time tracking" }),
    ).toBeVisible();
    await expect(page.getByText("Asia/Manila", { exact: true })).toBeVisible();
    await expect(root).toHaveAttribute("data-theme", "light");
    await settings.click();
    await expect(appearance).toHaveValue("light");
    await appearance.selectOption("system");
    await expect(root).toHaveAttribute("data-theme", "dark");
    await dialog.getByRole("button", { name: "Sign out" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status")).toHaveText("You’re signed out.");
  });
});

test("checks the session after an explicit zone choice loses its save response", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      return Object.defineProperty(resolvedOptions.call(this), "timeZone", {
        value: undefined,
      });
    };
  });
  await createAccount(
    page,
    request,
    "explicit-zone@example.com",
    "A silver bus stops by the river",
  );
  const zone = page.getByLabel("Time zone", { exact: true });
  const save = page.getByRole("button", { name: "Save time zone" });
  await expect(zone).toBeEmpty();

  await zone.fill("Mars/Olympus");
  await save.click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Choose a named IANA time zone.",
  );
  await expect(zone).toHaveValue("Mars/Olympus");

  await page.route("**/api/account/time-zone", async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  });
  await zone.fill("Pacific/Auckland");
  const reconciliation = page.waitForResponse("**/api/session");
  await save.click();
  expect((await reconciliation).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Time tracking" }),
  ).toBeVisible();
  await expect(
    page.getByText("Pacific/Auckland", { exact: true }),
  ).toBeVisible();
});

test("reconciles a lost sign-out response across tabs and keeps another device signed in", async ({
  page,
  request,
  context,
  browser,
}) => {
  const email = "SignOut.Browser+Test@example.com";
  const password = "Watch a red kite above the hillside";
  await createAccount(page, request, email, password);

  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await expect(otherTab.getByText(email, { exact: true })).toBeVisible();
  const device = await browser.newContext();
  try {
    const otherDevice = await device.newPage();
    await otherDevice.goto("/sign-in");
    await otherDevice.getByLabel("Email address").fill(email);
    await otherDevice.getByLabel("Password", { exact: true }).fill(password);
    await otherDevice.getByRole("button", { name: "Sign in" }).click();
    await expect(otherDevice.getByText(email, { exact: true })).toBeVisible();

    await page.route("**/api/auth/sign-out", async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(204);
      await route.abort();
    });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByText("You’re signed out.")).toBeVisible();
    await expect(otherTab.getByText("You’re signed out.")).toBeVisible();
    await expect(otherTab.getByText(email, { exact: true })).toHaveCount(0);
    await otherDevice.reload();
    await expect(otherDevice.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await device.close();
  }
});

test("signs back in and resumes unfinished setup", async ({
  page,
  request,
  browser,
}) => {
  const email = "Resume.Browser+Test@example.com";
  const password = "Open the garden gate after sunrise";
  await createAccount(page, request, email, password);

  const device = await browser.newContext();
  try {
    const returning = await device.newPage();
    await returning.goto("/");
    await returning.getByRole("link", { name: "Sign in" }).click();
    await expect(returning).toHaveURL(/\/sign-in$/);
    await returning
      .getByRole("textbox", { name: "Email address" })
      .fill(email.toLowerCase());
    const passwordInput = returning.getByLabel("Password", { exact: true });
    await expect(passwordInput).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    await passwordInput.fill("Close the garden gate after sunset");
    await returning.getByRole("button", { name: "Sign in" }).click();
    await expect(returning.getByRole("main").getByRole("alert")).toHaveText(
      "Email address or password is incorrect.",
    );
    await returning.route("**/api/auth/sign-in", async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.fulfill({ response, json: {} });
    });
    await passwordInput.fill(password);
    await returning.getByRole("button", { name: "Sign in" }).click();
    await expect(
      returning.getByRole("heading", { name: "Set up your time zone" }),
    ).toBeVisible();
    await expect(returning.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await device.close();
  }
});

for (const loseResponse of [false, true]) {
  test(`recovers through the verified inbox ${loseResponse ? "after losing the response" : "and confirms the reset"}`, async ({
    page,
    request,
    context,
    browser,
  }) => {
    const email = `recover-browser-${loseResponse}@example.com`;
    const password = "Watch the lanterns float across the lake";
    const newPassword = "Watch the morning mist lift from the reeds";
    await createAccount(page, request, email, password);

    const postgres = process.env.TANDAAN_SMOKE_POSTGRES_CONTAINER;
    if (!postgres)
      throw new Error("The recovery test needs the smoke database.");
    // Age the signup request past the shared cooldown in the disposable database.
    const addressDigest = createHash("sha256").update(email).digest("hex");
    const aged = execFileSync(
      "docker",
      [
        "exec",
        postgres,
        "psql",
        "--no-psqlrc",
        "--username",
        "tandaan",
        "--dbname",
        "tandaan",
        "--command",
        `UPDATE accounts.email_request
         SET requested_at = clock_timestamp() - interval '1 minute'
         WHERE scope = 1 AND subject = decode('${addressDigest}', 'hex')`,
      ],
      { encoding: "utf8" },
    );
    expect(aged.trim()).toBe("UPDATE 1");

    const recoverer = await browser.newContext();
    try {
      const recovery = await recoverer.newPage();
      await recovery.goto("/");
      await recovery
        .getByRole("link", { name: "Sign in", exact: true })
        .click();
      await recovery.getByRole("link", { name: "Forgot password?" }).click();
      await expect(recovery).toHaveURL(/\/forgot-password$/);
      await recovery
        .getByRole("textbox", { name: "Email address", exact: true })
        .fill(email.toUpperCase());
      await recovery.getByRole("button", { name: "Send reset link" }).click();
      await expect(
        recovery.getByText(
          "If this address has a verified Account, we’ll send a reset link.",
        ),
      ).toBeVisible();
      const link = emailLink(
        await waitForMail(request, email, "Reset your Tandaan password"),
      );
      expect(new URL(link).pathname).toBe("/reset-password");
      expect(new URL(link).search).toBe("");
      expect(new URL(link).hash.length).toBe(44);

      const opened = await recovery.goto(link);
      expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
      await expect(recovery).toHaveURL(/\/reset-password$/);
      await recovery.goto(link);
      await expect(recovery).toHaveURL(/\/reset-password$/);

      const resettingTab = await context.newPage();
      const otherTab = await context.newPage();
      await otherTab.goto("/");
      await expect(otherTab.getByText(email, { exact: true })).toBeVisible();
      await resettingTab.goto(link);
      if (loseResponse) {
        await resettingTab.route(
          "**/api/auth/password-reset/complete",
          async (route) => {
            const response = await route.fetch();
            expect(response.status()).toBe(204);
            await route.abort();
          },
        );
      }
      const passwordInput = resettingTab.getByLabel("New password", {
        exact: true,
      });
      await expect(passwordInput).toHaveAttribute(
        "autocomplete",
        "new-password",
      );
      await passwordInput.fill(newPassword);
      const session = resettingTab.waitForResponse(
        async (response) =>
          response.url().endsWith("/api/session") &&
          response.ok() &&
          (await response.json()).state === "signedOut",
      );
      await resettingTab
        .getByRole("button", { name: "Reset password" })
        .click();
      expect(await (await session).json()).toEqual({ state: "signedOut" });
      await expect(
        resettingTab.getByText(
          loseResponse
            ? "Try signing in with the password you just chose."
            : "Password reset. Sign in with your new password.",
        ),
      ).toBeVisible();
      await expect(
        resettingTab.getByRole("link", { name: "Request a fresh link" }),
      ).toHaveAttribute("href", "/forgot-password");
      await expect(otherTab.getByText("You’re signed out.")).toBeVisible();
      await expect(page.getByText("You’re signed out.")).toBeVisible();
      expect(
        await waitForMail(request, email, "Your Tandaan password was reset"),
      ).toContain("Your Tandaan password was reset.");

      await resettingTab
        .getByRole("link", { name: "Sign in", exact: true })
        .click();
      await expect(resettingTab).toHaveURL(/\/sign-in$/);
      await resettingTab
        .getByRole("textbox", { name: "Email address", exact: true })
        .fill(email);
      await resettingTab
        .getByLabel("Password", { exact: true })
        .fill(newPassword);
      await resettingTab.getByRole("button", { name: "Sign in" }).click();
      await expect(
        resettingTab.getByText(email, { exact: true }),
      ).toBeVisible();
    } finally {
      await recoverer.close();
    }
  });
}

test("discards the previous Account’s pending action on a switch", async ({
  page,
  request,
  context,
}) => {
  const previous = "previous-browser-account@example.com";
  await createAccount(
    page,
    request,
    previous,
    "Look for smooth stones by the pier",
  );
  const otherTab = await context.newPage();

  let finishPreviousRequest = () => {};
  const previousResponse = new Promise<void>((resolve) => {
    finishPreviousRequest = resolve;
  });
  let markHandled = () => {};
  const routeHandled = new Promise<void>((resolve) => {
    markHandled = resolve;
  });
  await page.route("**/api/auth/sign-out", async (route) => {
    await previousResponse;
    await route.fulfill({ status: 503 }).catch(() => {});
    markHandled();
  });
  const signOutRequest = page.waitForRequest("**/api/auth/sign-out");
  await page.getByRole("button", { name: "Sign out" }).click();
  await signOutRequest;

  const current = "current-browser-account@example.com";
  try {
    await createAccount(
      otherTab,
      request,
      current,
      "Find a blue shell under the dock",
      "/signup",
    );
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await expect(page.getByText(previous, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  } finally {
    finishPreviousRequest();
  }
  await routeHandled;
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("hides private content on focus after the browser session expires", async ({
  page,
  request,
  context,
}) => {
  const email = "expiry-browser-account@example.com";
  await createAccount(
    page,
    request,
    email,
    "Hear the first ferry crossing the bay",
  );

  const postgres = process.env.TANDAAN_SMOKE_POSTGRES_CONTAINER;
  const sessionCookie = (await context.cookies()).find(
    ({ name }) => name === "__Host-tandaan-session",
  );
  if (!postgres || !sessionCookie) {
    throw new Error(
      "The expiry test needs the smoke database and a session cookie.",
    );
  }
  // Advance this session's idle deadline in the disposable smoke database.
  const digest = createHash("sha256").update(sessionCookie.value).digest("hex");
  const expired = execFileSync(
    "docker",
    [
      "exec",
      postgres,
      "psql",
      "--no-psqlrc",
      "--username",
      "tandaan",
      "--dbname",
      "tandaan",
      "--command",
      `UPDATE accounts.browser_session
     SET idle_until = clock_timestamp() - interval '1 second'
     WHERE digest = decode('${digest}', 'hex') AND account_id IS NOT NULL`,
    ],
    { encoding: "utf8" },
  );
  expect(expired.trim()).toBe("UPDATE 1");

  const session = page.waitForResponse("**/api/session");
  await page.evaluate(() => window.dispatchEvent(new FocusEvent("focus")));
  expect(await (await session).json()).toEqual({ state: "signedOut" });
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await expect(page.getByText("You’re signed out.")).toBeVisible();
});

test("chooses a password from the email link and opens setup over HTTPS", async ({
  page,
  request,
  context,
}) => {
  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await expect(otherTab.getByText("You’re signed out.")).toBeVisible();
  const email = "signup.Browser+Test@example.com";
  const link = await startSignup(page, request, email);
  const anonymous = (await context.cookies()).find(
    ({ name }) => name === "__Host-tandaan-session",
  );
  expect(anonymous).toBeDefined();
  expect(new URL(link).origin).toBe(new URL(page.url()).origin);
  expect(new URL(link).search).toBe("");
  expect(new URL(link).hash.length).toBe(44);

  const opened = await page.goto(link);
  expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(
    page.getByRole("heading", { name: "Choose a password" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.goto("/");
  await page.goto(link);
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toHaveAttribute("autocomplete", "new-password");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const passphrase = "Tall clouds gather above the quiet lake";
  await page.evaluate(
    (value) => navigator.clipboard.writeText(value),
    passphrase,
  );
  await password.focus();
  await page.keyboard.press("ControlOrMeta+V");
  await expect(password).toHaveValue(passphrase);

  const completion = page.waitForResponse((response) =>
    response.url().endsWith("/api/auth/verification/complete"),
  );
  await page.getByRole("button", { name: "Create Account" }).click();
  expect((await completion).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Set up your time zone" }),
  ).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(otherTab.getByText(email)).toBeVisible();

  const cookie = (await context.cookies()).find(
    ({ name }) => name === "__Host-tandaan-session",
  );
  expect(cookie).toMatchObject({
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    domain: "localhost",
  });
  expect(cookie?.value === anonymous?.value).toBe(false);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Set up your time zone" }),
  ).toBeVisible();

  let finishCheck = () => {};
  const checkBlocked = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  await page.route("**/api/session", async (route) => {
    await checkBlocked;
    await route.fulfill({ status: 503, json: {} });
  });
  const focusCheck = page.waitForRequest("**/api/session");
  await page.evaluate(() => {
    window.dispatchEvent(new FocusEvent("focus"));
  });
  await focusCheck;
  try {
    await expect(page.getByText(email, { exact: true })).toBeHidden();
  } finally {
    finishCheck();
  }
  await expect(
    page.getByRole("button", { name: "Check session again" }),
  ).toBeVisible();
  await page.unroute("**/api/session");
  await page.evaluate(() => {
    window.history.pushState(null, "", "/?visit=2");
  });
  const backCheck = page.waitForResponse("**/api/session");
  await page.goBack();
  expect((await backCheck).status()).toBe(200);
  await expect(page.getByText(email, { exact: true })).toBeVisible();

  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    );
  });
  await expect(page.getByText(email, { exact: true })).toBeHidden();
  const restoreCheck = page.waitForResponse("**/api/session");
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  expect((await restoreCheck).status()).toBe(200);
  await expect(page.getByText(email, { exact: true })).toBeVisible();

  const rejected = await page.evaluate(async () => {
    const response = await fetch("/api/auth/verification/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "csrf@example.com" }),
    });
    return { status: response.status, problem: (await response.json()).type };
  });
  expect(rejected).toEqual({
    status: 403,
    problem: "/api/problems/csrf-rejected",
  });
});

test("reads the session when the verification response cannot be parsed", async ({
  page,
  request,
}) => {
  const email = "uncertain.Browser+Test@example.com";
  const link = await startSignup(page, request, email);
  await page.goto(link);
  await page
    .getByLabel("Password", { exact: true })
    .fill("Build a paper canoe on the balcony");

  await page.route("**/api/auth/verification/complete", async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.fulfill({ response, json: {} });
  });
  const session = page.waitForResponse((response) =>
    response.url().endsWith("/api/session"),
  );
  await page.getByRole("button", { name: "Create Account" }).click();
  expect((await session).status()).toBe(200);
  await expect(
    page.getByText("Couldn’t confirm whether your Account was created."),
  ).toBeVisible();
  await expect(
    page.getByText(`Currently signed in as ${email}.`),
  ).toBeVisible();
  await page.getByRole("link", { name: "Continue to time-zone setup" }).click();
  await expect(
    page.getByRole("heading", { name: "Set up your time zone" }),
  ).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test("keeps a new verification link active when an earlier submission finishes", async ({
  page,
}) => {
  const oldToken = "A".repeat(43);
  const newToken = "B".repeat(43);
  let releaseFirst = () => {};
  const firstResponse = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.route("**/api/auth/verification/complete", async (route) => {
    if (route.request().postDataJSON().token === oldToken) {
      await firstResponse;
      await route.fulfill({
        status: 422,
        json: {
          type: "/api/problems/invalid-link",
          title: "Invalid link",
          status: 422,
        },
      });
    } else {
      await route.fulfill({
        status: 422,
        json: {
          type: "/api/problems/validation-failed",
          title: "Validation failed",
          status: 422,
          errors: [
            {
              pointer: "/password",
              code: "password-blocked",
              detail: "Choose another password.",
            },
          ],
        },
      });
    }
  });
  await page.goto(`/verify-email#${oldToken}`);
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("Build a paper canoe on the balcony");
  const firstRequest = page.waitForRequest("**/api/auth/verification/complete");
  await page.getByRole("button", { name: "Create Account" }).click();
  await firstRequest;

  const oldResponse = page.waitForResponse("**/api/auth/verification/complete");
  try {
    await page.evaluate((token) => {
      window.location.hash = token;
    }, newToken);
    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(password).toBeEmpty();
  } finally {
    releaseFirst();
  }
  expect((await oldResponse).status()).toBe(422);
  await expect(
    page.getByRole("button", { name: "Create Account" }),
  ).toBeEnabled();
  await password.fill("Bright stars rest over the orchard");
  const secondRequest = page.waitForRequest(
    "**/api/auth/verification/complete",
  );
  await page.getByRole("button", { name: "Create Account" }).click();
  expect((await secondRequest).postDataJSON().token).toBe(newToken);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Choose another password.",
  );
});

test("reports the browser’s current Account when another tab signs in during an uncertain verification", async ({
  page,
  context,
  request,
}) => {
  const otherTab = await context.newPage();
  const firstLink = await startSignup(page, request, "unconfirmed@example.com");
  await page.goto(firstLink);
  await page
    .getByLabel("Password", { exact: true })
    .fill("Build a paper canoe on the balcony");

  let disconnect = () => {};
  const disconnected = new Promise<void>((resolve) => {
    disconnect = resolve;
  });
  await page.route("**/api/auth/verification/complete", async (route) => {
    await disconnected;
    await route.abort();
  });
  const firstCompletion = page.waitForRequest(
    "**/api/auth/verification/complete",
  );
  await page.getByRole("button", { name: "Create Account" }).click();
  await firstCompletion;

  const otherEmail = "verified-in-other-tab@example.com";
  try {
    const otherLink = await startSignup(otherTab, request, otherEmail);
    await otherTab.goto(otherLink);
    await otherTab
      .getByLabel("Password", { exact: true })
      .fill("Bright stars rest over the orchard");
    await otherTab.getByRole("button", { name: "Create Account" }).click();
    await expect(otherTab.getByText(otherEmail)).toBeVisible();
  } finally {
    disconnect();
  }

  await expect(
    page.getByText("Couldn’t confirm whether your Account was created."),
  ).toBeVisible();
  await expect(
    page.getByText(`Currently signed in as ${otherEmail}.`),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(
    page.getByRole("link", { name: "Request a fresh link" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Continue to time-zone setup" }).click();
  await expect(page.getByText(otherEmail, { exact: true })).toBeVisible();
});

test("sees the running Timer in a second tab and stops it over HTTPS", async ({
  page,
  request,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(
    page,
    request,
    "shared-timer@example.com",
    "Watch the morning mist lift from the reeds",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  await page.getByRole("button", { name: "Save time zone" }).click();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeEnabled();
  await page.reload();
  await activateTimerWithKeyboard(page, "Start", "Stop");

  const secondTab = await context.newPage();
  await secondTab.setViewportSize({ width: 390, height: 844 });
  await secondTab.goto("/");
  await secondTab.reload();
  await expect(secondTab.getByText("Running", { exact: true })).toBeVisible();

  const stopped = secondTab.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/timers\/[^/]+\/stop$/.test(response.url()),
  );
  await activateTimerWithKeyboard(secondTab, "Stop", "Start");
  const response = await stopped;
  expect(new URL(response.url()).protocol).toBe("https:");
  expect(response.status()).toBe(200);
  expect((await response.json()).timeEntryId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(secondTab.getByText("Time Entry saved.")).toBeVisible();
  await expect(secondTab.getByText("Stopped", { exact: true })).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new FocusEvent("focus")));
  await expect(start).toBeEnabled();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
});

async function activateTimerWithKeyboard(
  page: Page,
  action: "Start" | "Stop",
  nextAction: "Start" | "Stop",
) {
  const resumeCsrf = Promise.withResolvers<void>();
  await page.route(
    "**/api/csrf",
    async (route) => {
      await resumeCsrf.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const button = page.getByRole("button", { name: action, exact: true });
  await expect(button).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Account settings" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  try {
    await expect(page.getByText("Checking your session…")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Time tracking" }),
    ).toBeHidden();
  } finally {
    resumeCsrf.resolve();
  }
  await expect(
    page.getByRole("button", { name: nextAction, exact: true }),
  ).toBeFocused();
}

test("replays uncertain Timer actions and keeps the save confirmation if refresh fails", async ({
  page,
  request,
  context,
}) => {
  await createAccount(
    page,
    request,
    "retry-shared-timer@example.com",
    "Follow the river past the hillside",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  await page.getByRole("button", { name: "Save time zone" }).click();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeEnabled();

  await context.setOffline(true);
  await expect(start).toBeDisabled();
  await context.setOffline(false);
  await expect(start).toBeEnabled();

  await page.route(
    "**/api/timers/start",
    async (route) => {
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  const firstStart = page.waitForRequest("**/api/timers/start");
  await start.click();
  const originalStart = (await firstStart).postDataJSON();
  const retryStart = page.getByRole("button", { name: "Retry Start" });
  await expect(retryStart).toBeEnabled();
  const repeatedStart = page.waitForRequest("**/api/timers/start");
  await retryStart.click();
  expect((await repeatedStart).postDataJSON()).toEqual(originalStart);
  await expect(page.getByText("Running", { exact: true })).toBeVisible();

  const stopPath = "**/api/timers/*/stop";
  await page.route(
    stopPath,
    async (route) => {
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  const firstStop = page.waitForRequest(stopPath);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const originalStop = (await firstStop).url();
  const retryStop = page.getByRole("button", { name: "Retry Stop" });
  await expect(retryStop).toBeEnabled();
  await page.route("**/api/timers/current", (route) => route.abort());

  const repeatedStop = page.waitForRequest(stopPath);
  await retryStop.click();
  expect((await repeatedStop).url()).toBe(originalStop);
  await expect(page.getByText("Time Entry saved.")).toBeVisible();
  const retryRefresh = page.getByRole("button", { name: "Retry refresh" });
  await expect(retryRefresh).toBeVisible();

  await page.unroute("**/api/timers/current");
  await retryRefresh.click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.getByText("Time Entry saved.")).toBeVisible();
});

test("browses History beside the Timer and retries a failed refresh after Stop", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(
    page,
    request,
    "history-browser@example.com",
    "Find a blue shell under the dock",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  const historyPath = (url: URL) => url.pathname === "/api/history";
  const opened = page.waitForResponse((response) =>
    historyPath(new URL(response.url())),
  );
  await page.getByRole("button", { name: "Save time zone" }).click();
  const { through: today } = z
    .object({ through: z.iso.date() })
    .parse(await (await opened).json());

  const timer = page.getByRole("region", { name: "Timer" });
  const history = page.getByRole("region", { name: "History" });
  const date = history.getByLabel("History date");
  await expect(date).toHaveValue(today);
  await expect(history.getByText("00:00:00")).toBeVisible();
  await expect(
    history.getByText("No Time Entries for this day."),
  ).toBeVisible();
  const narrowTimer = await timer.boundingBox();
  const narrowHistory = await history.boundingBox();
  expect(narrowTimer).not.toBeNull();
  expect(narrowHistory).not.toBeNull();
  expect(narrowHistory?.y ?? 0).toBeGreaterThan(
    (narrowTimer?.y ?? 0) + (narrowTimer?.height ?? 0),
  );

  await page.setViewportSize({ width: 1280, height: 900 });
  const wideTimer = await timer.boundingBox();
  const wideHistory = await history.boundingBox();
  expect(wideTimer?.y).toBe(wideHistory?.y);
  expect(wideHistory?.x ?? 0).toBeGreaterThan(
    (wideTimer?.x ?? 0) + (wideTimer?.width ?? 0),
  );

  const older = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return historyPath(url) && url.searchParams.get("through") === "2000-01-07";
  });
  await date.fill("2000-01-07");
  expect((await older).status()).toBe(200);
  await expect(
    history.getByText("No Time Entries for this day."),
  ).toBeVisible();
  await history.getByRole("button", { name: "Previous day" }).click();
  await expect(date).toHaveValue("2000-01-06");
  await history.getByRole("button", { name: "Next day" }).click();
  await expect(date).toHaveValue("2000-01-07");

  await timer.getByRole("button", { name: "Start", exact: true }).click();
  const stop = timer.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeEnabled();
  await expect(history.getByText("00:00:00")).toBeVisible();
  await page.route(historyPath, (route) => route.abort(), { times: 1 });
  await stop.click();

  const confirmation = timer.getByText("Time Entry saved.");
  await expect(confirmation).toBeVisible();
  await expect(date).toHaveValue(today);
  await expect(history.getByRole("alert")).toHaveText("Couldn’t load history.");
  const retry = history.getByRole("button", { name: "Retry refresh" });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(history.getByRole("heading", { name: "History" })).toBeFocused();
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(confirmation).toBeVisible();
});

test("adds missed time with the keyboard and retries the same submission after a lost response", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(
    page,
    request,
    "missed-time-browser@example.com",
    "Gather the ripe pears by the porch",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  await page.getByRole("button", { name: "Save time zone" }).click();

  const history = page.getByRole("region", { name: "History" });
  const date = history.getByLabel("History date");
  await expect(date).not.toBeEmpty();
  await date.fill("2020-04-09");
  await expect(
    history.getByText("No Time Entries for this day."),
  ).toBeVisible();

  const open = history.getByRole("button", { name: "Add missed time" });
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add missed time" });
  const start = dialog.getByLabel("Start", { exact: true });
  const end = dialog.getByLabel("End", { exact: true });
  await expect(start).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");

  await start.fill("2020-04-08T23:30:01");
  await end.fill("2020-04-09T00:10:02");
  await dialog.getByLabel("Description (optional)").fill("Overnight work");

  const addPath = "**/api/time-entries";
  await page.route(
    addPath,
    async (route) => {
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );

  const first = page.waitForRequest(addPath);
  await dialog.getByRole("button", { name: "Save Time Entry" }).click();
  const original = (await first).postDataJSON();
  await expect(dialog.getByRole("alert")).toContainText("Couldn’t confirm");
  await expect(start).toHaveValue("2020-04-08T23:30:01");
  const historyPath = (url: URL) => url.pathname === "/api/history";
  await page.route(historyPath, (route) => route.abort(), { times: 1 });

  const replay = page.waitForRequest(addPath);
  await dialog.getByRole("button", { name: "Retry Add" }).click();
  expect((await replay).postDataJSON()).toEqual(original);
  await expect(open).toBeFocused();
  await expect(history.getByText("Time Entry saved.")).toBeVisible();
  await expect(history.getByRole("alert")).toHaveText("Couldn’t load history.");
  await expect(date).toHaveValue("2020-04-09");
  await history.getByRole("button", { name: "Retry refresh" }).click();
  await expect(history.getByRole("heading", { name: "History" })).toBeFocused();
  await expect(history.getByText("Overnight work")).toBeVisible();
  await expect(history.getByText("00:10:02", { exact: true })).toHaveCount(2);
  await history.getByRole("button", { name: "Previous day" }).click();
  await expect(history.getByText("00:29:59", { exact: true })).toHaveCount(2);
  await expect(history.getByRole("listitem")).toHaveCount(1);
});

test("keeps missed-time inputs through local-time validation and a saved-zone change", async ({
  page,
  request,
}) => {
  await createAccount(
    page,
    request,
    "missed-time-zone-browser@example.com",
    "Count the lanterns along the river",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("America/New_York");
  await page.getByRole("button", { name: "Save time zone" }).click();

  await page.getByRole("button", { name: "Add missed time" }).click();
  const dialog = page.getByRole("dialog", { name: "Add missed time" });
  const start = dialog.getByLabel("Start", { exact: true });
  const end = dialog.getByLabel("End", { exact: true });
  const description = dialog.getByLabel("Description (optional)");
  const save = dialog.getByRole("button", { name: "Save Time Entry" });
  await start.fill("2021-03-14T02:30:01");
  await end.fill("2021-11-07T01:20:07");
  await description.fill("Clock changes");
  await save.click();

  await expect(start).toBeFocused();
  await expect(start).toHaveAccessibleDescription(
    "This time was skipped in the saved time zone.",
  );
  await expect(start).toHaveValue("2021-03-14T02:30:01");
  const endOccurrence = dialog.getByLabel("End occurrence");
  await expect(endOccurrence.getByRole("option")).toHaveText([
    "Choose an occurrence",
    "First occurrence (UTC-04:00)",
    "Second occurrence (UTC-05:00)",
  ]);
  await start.fill("2021-11-07T01:10:03");
  await endOccurrence.selectOption("-05:00");
  await save.click();
  const startOccurrence = dialog.getByLabel("Start occurrence");
  await expect(startOccurrence).toBeFocused();
  await startOccurrence.selectOption("-05:00");

  const changed = await page.evaluate(async () => {
    const { token } = await (await fetch("/api/csrf")).json();
    const response = await fetch("/api/account/time-zone", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
      body: JSON.stringify({ timeZone: "Asia/Manila" }),
    });
    return response.status;
  });
  expect(changed).toBe(200);

  await save.click();
  await expect(
    dialog.getByText("Review your draft in the saved time zone, Asia/Manila."),
  ).toBeVisible();
  await expect(start).toHaveValue("2021-11-07T01:10:03");
  await expect(end).toHaveValue("2021-11-07T01:20:07");
  await expect(description).toHaveValue("Clock changes");
  await expect(startOccurrence).toHaveCount(0);
  await expect(endOccurrence).toHaveCount(0);

  const submitted = page.waitForRequest("**/api/time-entries");
  await save.click();
  expect((await submitted).postDataJSON()).toMatchObject({
    timeZone: "Asia/Manila",
    start: { localDateTime: "2021-11-07T01:10:03" },
    end: { localDateTime: "2021-11-07T01:20:07" },
  });
  const history = page.getByRole("region", { name: "History" });
  await expect(history.getByText("Time Entry saved.")).toBeVisible();
  await history.getByLabel("History date").fill("2021-11-07");
  await expect(history.getByText("Clock changes")).toBeVisible();
  await expect(history.getByText("00:10:04", { exact: true })).toHaveCount(2);
});

test("confirms deletion of a whole Overnight Time Entry from History", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(
    page,
    request,
    "delete-entry-browser@example.com",
    "Watch the moonrise from the orchard",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  await page.getByRole("button", { name: "Save time zone" }).click();

  const history = page.getByRole("region", { name: "History" });
  const date = history.getByLabel("History date");
  await expect(date).not.toBeEmpty();
  await date.fill("2020-04-09");
  await history.getByRole("button", { name: "Add missed time" }).click();
  const add = page.getByRole("dialog", { name: "Add missed time" });
  await add.getByLabel("Start", { exact: true }).fill("2020-04-08T23:30:00");
  await add.getByLabel("End", { exact: true }).fill("2020-04-09T00:10:00");
  await add.getByLabel("Description (optional)").fill("Night shift");
  await add.getByRole("button", { name: "Save Time Entry" }).click();
  await expect(history.getByText("00:10:00", { exact: true })).toHaveCount(2);
  await history.getByRole("button", { name: "Previous day" }).click();
  await expect(history.getByText("00:30:00", { exact: true })).toHaveCount(2);

  const trigger = history.getByRole("button", { name: "Delete Night shift" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("dialog", { name: "Delete Time Entry?" });
  await expect(
    confirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await expect(confirmation).toContainText("Night shift");
  await expect(confirmation).toContainText("9 Apr 2020");
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(
    confirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    confirmation.getByRole("button", { name: "Delete" }),
  ).toBeFocused();
  const deleted = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      /\/api\/time-entries\/[^/]+$/.test(response.url()),
  );
  await page.keyboard.press("Enter");
  const response = await deleted;
  expect(response.status()).toBe(204);
  expect(response.request().headers()["if-match"]).toMatch(/^".+"$/);
  await expect(confirmation).toBeHidden();
  await expect(history.getByRole("heading", { name: "History" })).toBeFocused();
  await expect(history.getByText("Time Entry deleted.")).toBeVisible();
  await expect(date).toHaveValue("2020-04-08");
  await expect(history.getByText("00:00:00", { exact: true })).toBeVisible();
  await expect(history.getByRole("listitem")).toHaveCount(0);
  await history.getByRole("button", { name: "Next day" }).click();
  await expect(date).toHaveValue("2020-04-09");
  await expect(history.getByText("00:00:00", { exact: true })).toBeVisible();
  await expect(history.getByRole("listitem")).toHaveCount(0);
});

test("edits an overnight Time Entry from History and updates both Daily Totals", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createAccount(
    page,
    request,
    "edit-entry-browser@example.com",
    "Study the stars from the hillside",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Asia/Manila");
  await page.getByRole("button", { name: "Save time zone" }).click();

  const history = page.getByRole("region", { name: "History" });
  const date = history.getByLabel("History date");
  await expect(date).not.toBeEmpty();
  await date.fill("2020-04-09");
  await history.getByRole("button", { name: "Add missed time" }).click();
  const add = page.getByRole("dialog", { name: "Add missed time" });
  await add.getByLabel("Start", { exact: true }).fill("2020-04-08T23:30:00");
  await add.getByLabel("End", { exact: true }).fill("2020-04-09T00:10:00");
  await add.getByLabel("Description (optional)").fill("Night shift");
  await add.getByRole("button", { name: "Save Time Entry" }).click();
  await expect(history.getByText("00:10:00", { exact: true })).toHaveCount(2);

  const trigger = history.getByRole("button", { name: "Edit Night shift" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit Time Entry" });
  await expect(edit.getByLabel("Start", { exact: true })).toBeFocused();
  await expect(edit.getByLabel("Start", { exact: true })).toHaveValue(
    "2020-04-08T23:30",
  );
  await page.keyboard.press("Escape");
  await expect(edit).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await edit.getByLabel("Start", { exact: true }).fill("2020-04-08T23:20:00");
  await edit.getByLabel("End", { exact: true }).fill("2020-04-09T00:25:00");
  await edit.getByLabel("Description (optional)").clear();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      /\/api\/time-entries\/[^/]+$/.test(response.url()),
  );
  await edit.getByRole("button", { name: "Save Time Entry" }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  const previousTag = response.request().headers()["if-match"];
  expect(previousTag).toMatch(/^".+"$/);
  expect(response.headers().etag).not.toBe(previousTag);
  await expect(edit).toBeHidden();
  await expect(date).toHaveValue("2020-04-09");
  const refreshedTrigger = history.getByRole("button", {
    name: "Edit Time Entry",
  });
  await expect(refreshedTrigger).toBeFocused();
  await expect(history.getByText("00:25:00", { exact: true })).toHaveCount(2);

  await page.keyboard.press("Enter");
  await edit.getByLabel("Description (optional)").fill("After midnight");
  const refresh = Promise.withResolvers<void>();
  await page.route(
    "**/api/history?*",
    async (route) => {
      await refresh.promise;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await edit.getByRole("button", { name: "Save Time Entry" }).click();
    await expect(edit).toBeHidden();
    await expect(
      history.getByRole("heading", { name: "History" }),
    ).toBeFocused();
    await date.focus();
  } finally {
    refresh.resolve();
  }
  await expect(
    history.getByRole("button", { name: "Edit After midnight" }),
  ).toBeVisible();
  await expect(date).toBeFocused();
  await history.getByRole("button", { name: "Previous day" }).click();
  await expect(date).toHaveValue("2020-04-08");
  await expect(history.getByText("00:40:00", { exact: true })).toHaveCount(2);
});

test("restarts History and preserves an open edit after a time zone settings save", async ({
  context,
  page,
  request,
}) => {
  await createAccount(
    page,
    request,
    "saved-zone-browser@example.com",
    "Watch the stars above the pine trees",
  );
  await page.getByLabel("Time zone", { exact: true }).fill("Etc/UTC");
  await page.getByRole("button", { name: "Save time zone" }).click();

  const history = page.getByRole("region", { name: "History" });
  const date = history.getByLabel("History date");
  await expect(date).not.toBeEmpty();
  await date.fill("2021-11-07");
  await history.getByRole("button", { name: "Add missed time" }).click();
  const add = page.getByRole("dialog", { name: "Add missed time" });
  await add.getByLabel("Start", { exact: true }).fill("2021-11-07T03:30");
  await add.getByLabel("End", { exact: true }).fill("2021-11-07T07:30");
  await add.getByLabel("Description (optional)").fill("Night watch");
  await add.getByRole("button", { name: "Save Time Entry" }).click();
  await expect(history.getByText("04:00:00", { exact: true })).toHaveCount(2);

  const settings = await context.newPage();
  await settings.goto("/");
  const settingsHistory = settings.getByRole("region", { name: "History" });
  const settingsDate = settingsHistory.getByLabel("History date");
  await expect(settingsDate).not.toBeEmpty();
  await settingsDate.fill("2021-11-07");
  await expect(settingsHistory.getByText("Night watch")).toBeVisible();

  await history.getByRole("button", { name: "Edit Night watch" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Time Entry" });
  const start = edit.getByLabel("Start", { exact: true });
  const description = edit.getByLabel("Description (optional)");
  await start.fill("2021-11-07T03:45");
  await description.fill("Review the night watch");

  await settings.getByRole("button", { name: "Account settings" }).click();
  const zone = settings.getByLabel("Time zone", { exact: true });
  await expect(zone).toHaveValue("Etc/UTC");
  await zone.fill("Mars/Olympus");
  const save = settings.getByRole("button", { name: "Save time zone" });
  await save.click();
  await expect(
    settings.getByText("Choose a named IANA time zone."),
  ).toBeVisible();
  const settingsDialog = settings.getByRole("dialog", {
    name: "Account settings",
  });
  const closeSettings = settingsDialog.getByRole("button", {
    name: "Close account settings",
  });
  await closeSettings.click();
  await expect(settingsDate).toHaveValue("2021-11-07");
  await settings.getByRole("button", { name: "Account settings" }).click();
  await expect(zone).toHaveValue("Mars/Olympus");

  await settings.route("**/api/account/time-zone", async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  });
  await zone.fill("America/New_York");
  const restarted = settings.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/history" &&
      url.searchParams.get("timeZone") === "America/New_York" &&
      !url.searchParams.has("through")
    );
  });
  await save.click();
  await expect(
    settings.getByText("Time zone saved.", { exact: true }),
  ).toBeVisible();
  await closeSettings.click();
  const newPage = await (await restarted).json();
  await expect(settingsDate).toHaveValue(newPage.through);
  await expect(settingsHistory.getByText("Night watch")).toHaveCount(0);
  await settingsDate.fill("2021-11-07");
  await expect(
    settingsHistory.getByText("03:30:00", { exact: true }),
  ).toHaveCount(2);
  await settingsHistory.getByRole("button", { name: "Previous day" }).click();
  await expect(
    settingsHistory.getByText("00:30:00", { exact: true }),
  ).toHaveCount(2);

  await expect(
    edit.getByText(
      "Review your draft in the saved time zone, America/New_York.",
    ),
  ).toBeVisible();
  await expect(start).toHaveValue("2021-11-07T03:45");
  await expect(edit.getByLabel("End", { exact: true })).toHaveValue(
    "2021-11-07T02:30",
  );
  await expect(description).toHaveValue("Review the night watch");
  await start.fill("2021-11-06T23:45");
  await edit.getByRole("button", { name: "Save Time Entry" }).click();
  await expect(edit).toBeHidden();
  await date.fill("2021-11-06");
  await expect(history.getByText("Review the night watch")).toBeVisible();
  await expect(history.getByText("00:15:00", { exact: true })).toHaveCount(2);
});
