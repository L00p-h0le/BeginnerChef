import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end: a real browser against a real (local) chain. Playwright starts Anvil, then
 * e2e/start-app.mjs deploys the contracts and serves the app with a mock wallet that forwards
 * transactions to Anvil's unlocked dev account. Locally, an Anvil already on the port is reused.
 *
 *   npm run test:e2e
 */
const RPC_PORT = 8547; // not 8545, so a dev's own Anvil on the default port is never touched
const APP_PORT = 4719; // uncommon, so it does not collide with dev servers on 5173+

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 }, // the UI polls the chain every 5 s
  fullyParallel: false, // one chain, shared state
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `anvil --port ${RPC_PORT} --silent`,
      port: RPC_PORT,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "node e2e/start-app.mjs",
      env: { E2E_RPC_URL: `http://127.0.0.1:${RPC_PORT}`, E2E_APP_PORT: String(APP_PORT) },
      url: `http://localhost:${APP_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
