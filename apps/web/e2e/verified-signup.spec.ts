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

async function verificationLink(request: APIRequestContext, email: string) {
  if (!inbox)
    throw new Error("The smoke stack must provide the Mailpit inbox URL.");

  let messageId: string | undefined;
  const search = new URL("/api/v1/search", inbox);
  search.searchParams.set("query", `to:"${email}"`);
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
  const link = mailboxMessage
    .parse(await message.json())
    .Text.split(/\r?\n/)
    .find((line) => line.startsWith("https://"));
  if (!link) throw new Error("The verification email had no HTTPS link.");
  return link;
}

async function startSignup(
  page: Page,
  request: APIRequestContext,
  email: string,
) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(
    page.getByText(
      "If this address can receive a verification link, we’ll send one.",
    ),
  ).toBeVisible();
  return verificationLink(request, email);
}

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
