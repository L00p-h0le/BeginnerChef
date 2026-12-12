/**
 * Playwright's app server for the e2e suite:
 *   1. waits for Anvil (started by Playwright as the first webServer),
 *   2. deploys a fresh BeginnerChef with Deploy.s.sol (chain id 31337 → Anvil's dev key, no secrets),
 *   3. syncs the ABI + addresses into the frontend,
 *   4. starts Vite with the e2e-only mock wallet enabled.
 * A fresh deployment per run means tests never depend on leftover chain state.
 */
import { execSync, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const contracts = join(frontend, "..", "contracts");
const RPC = process.env.E2E_RPC_URL ?? "http://127.0.0.1:8547";
const PORT = process.env.E2E_APP_PORT ?? "4719";

async function waitForRpc() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      const { result } = await res.json();
      if (result !== "0x7a69") throw new Error(`${RPC} is chain ${result}, expected Anvil 31337`);
      return;
    } catch (err) {
      if (String(err).includes("expected Anvil")) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`Anvil not reachable at ${RPC}`);
}

await waitForRpc();
execSync(`forge script script/Deploy.s.sol --rpc-url ${RPC} --broadcast`, { cwd: contracts, stdio: "inherit" });
execSync("node scripts/sync-deployment.mjs 31337", { cwd: frontend, stdio: "inherit" });

// One command string (not args + shell:true, which Node deprecates); shell needed for npx on Windows.
const vite = spawn(`npx vite --mode anvil --port ${Number(PORT)} --strictPort`, {
  cwd: frontend,
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    VITE_ANVIL_RPC_URL: RPC,
    VITE_E2E_ACCOUNT: process.env.E2E_ACCOUNT ?? "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", // Anvil account #1
    VITE_SUBGRAPH_URL: "", // always exercise the RPC log path in e2e
  },
});
const stop = () => vite.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
vite.on("exit", (code) => process.exit(code ?? 0));
