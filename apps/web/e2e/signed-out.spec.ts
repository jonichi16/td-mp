import { expect, test } from "@playwright/test";

test.describe("the server-rendered shell", () => {
  test.use({ javaScriptEnabled: false });

  test("stays neutral until the browser checks the session", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Tandaan" })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Checking your session…");
  });
});

test("loads the signed-out session from the HTTPS origin", async ({ page }) => {
  const session = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/session",
  );
  await page.goto("/");

  const response = await session;
  expect(new URL(page.url()).protocol).toBe("https:");
  expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toEqual({ state: "signedOut" });
  await expect(page.getByRole("status")).toHaveText("You’re signed out.");
});
