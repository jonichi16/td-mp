import { defineConfig } from "@playwright/test";

const baseURL = process.env.TANDAAN_PUBLIC_ORIGIN;
if (!baseURL) {
  throw new Error("Run the browser smoke test with pnpm verify.");
}

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    browserName: "chromium",
    // The smoke stack has a CA unique to this run. The launcher checks its chain
    // before opening Chromium.
    ignoreHTTPSErrors: true,
  },
});
