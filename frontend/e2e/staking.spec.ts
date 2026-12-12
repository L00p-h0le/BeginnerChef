import { expect, test, type Page } from "@playwright/test";

const RPC = "http://127.0.0.1:8547";

/** Talk to Anvil directly: the test controls time, the app only sees the result. */
async function rpc(method: string, params: unknown[] = []) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result;
}

async function timeTravel(seconds: number) {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine");
}

const DAY = 86_400;

/** Connect the e2e mock wallet (Anvil account #1) and wait until the app shows its address. */
async function connect(page: Page) {
  await page.getByRole("button", { name: "Connect Wallet" }).first().click();
  await expect(page.getByRole("button", { name: /0x7099/i })).toBeVisible();
}

async function mint(page: Page, symbol: string) {
  await page.getByRole("link", { name: "Faucet", exact: true }).click();
  await page.getByRole("button", { name: `Mint 1000 ${symbol}` }).click();
  await expect(page.getByText(`Minted 1000 ${symbol}`)).toBeVisible();
}

const poolCard = (page: Page, symbol: string) => page.locator(".glass-card", { hasText: `${symbol} Pool` });

test("mint → stake with a 90-day lock → earn → claim → locked → unlock → withdraw", async ({ page }) => {
  await page.goto("/dashboard");
  await connect(page);
  await mint(page, "mETH");
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();

  const card = poolCard(page, "mETH");
  await expect(card.getByText(/Wallet: 1,000/)).toBeVisible();

  // Pick the 90-day tier: no permit for locked deposits, so approve first.
  await card.getByRole("radio", { name: /90 days/ }).click();
  await card.getByPlaceholder("0.0").first().fill("100");
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("mETH approved")).toBeVisible();
  await card.getByRole("button", { name: "Stake & lock" }).click();
  await expect(page.getByText("Staked 100 mETH")).toBeVisible();

  await expect(card.getByText(/Boost 1\.5× · locked (89d|90d)/)).toBeVisible();

  // Rewards accrue with time.
  await timeTravel(DAY);
  const claim = card.getByRole("button", { name: "Claim rewards" });
  await expect(claim).toBeEnabled();
  await claim.click();
  await expect(page.getByText("Rewards claimed")).toBeVisible();

  // Locked: the form refuses before the contract would.
  const withdrawInput = card.getByPlaceholder("0.0").nth(1);
  await withdrawInput.fill("10");
  await expect(card.getByText(/Locked for \d+d/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Withdraw", exact: true })).toBeDisabled();

  // After the lock, the boost is flagged to drop and withdrawals open up.
  await timeTravel(90 * DAY);
  await expect(card.getByText(/lock ended/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Withdraw", exact: true })).toBeEnabled();
  await card.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText("Withdrew 10 mETH")).toBeVisible();
  // Withdrawing settled the expired lock: back to 1×.
  await expect(card.getByText(/Boost 1× · flexible|Boost 1\.0× · flexible/)).toBeVisible();

  // And it shows up in History (read from contract events over RPC).
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.getByText("Withdrew mETH")).toBeVisible();
  await expect(page.getByText("Staked mETH")).toBeVisible();
  await expect(page.getByText("Total value locked")).toBeVisible();
});

test("flexible stake uses an EIP-2612 permit instead of an approve transaction", async ({ page }) => {
  await page.goto("/dashboard");
  await connect(page);
  await mint(page, "mUSDC");
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();

  const card = poolCard(page, "mUSDC");
  await card.getByPlaceholder("0.0").first().fill("250");
  await expect(card.getByText(/sign a permit/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await card.getByRole("button", { name: "Stake", exact: true }).click();
  await expect(page.getByText("Staked 250 mUSDC")).toBeVisible();
  await expect(card.getByText(/Your Stake/)).toBeVisible();
  await expect(card.getByText(/^250/).first()).toBeVisible();
});
