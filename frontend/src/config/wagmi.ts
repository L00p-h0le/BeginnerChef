import { createConfig, fallback, http, type CreateConnectorFn } from "wagmi";
import { foundry, sepolia } from "wagmi/chains";
import { injected, mock } from "wagmi/connectors";
import { defineChain, type Address } from "viem";

const ANVIL_RPC_URL = import.meta.env.VITE_ANVIL_RPC_URL || "http://127.0.0.1:8545";

/**
 * Local Anvil chain with the RPC URL we actually use. viem's `foundry` hard-codes :8545, and some
 * code paths read the chain's own URL rather than our transport (wallets adding the network, and
 * wagmi's mock connector), so the URL has to live on the chain object too.
 */
export const anvil = defineChain({ ...foundry, rpcUrls: { default: { http: [ANVIL_RPC_URL] } } });

/**
 * End-to-end tests only: a "wallet" that forwards transactions to Anvil, which signs them with its
 * unlocked dev account. Exists only in builds made with VITE_E2E_ACCOUNT, so it never ships.
 */
const e2eAccount = import.meta.env.VITE_E2E_ACCOUNT as Address | undefined;
const connectors: CreateConnectorFn[] = [injected()];
if (e2eAccount) connectors.push(mock({ accounts: [e2eAccount], features: { reconnect: true } }));

/**
 * Single source of truth for chains, wallets and RPC transport.
 *
 * - `injected()` + EIP-6963 discovery (on by default) means every browser wallet the user
 *   has installed (MetaMask, Rabby, Coinbase extension, ...) shows up automatically.
 * - Reads go through public RPCs, so the app works WITHOUT a wallet (read-only mode).
 *   `fallback` tries each transport in order and moves on if one fails or rate-limits.
 *   Set VITE_SEPOLIA_RPC_URL (Alchemy/Infura/etc.) to put a private endpoint first.
 *   publicnode comes before viem's default (thirdweb) because it allows 50k-block eth_getLogs
 *   ranges (thirdweb caps them at about 1k), which the History page relies on.
 * - `batch.multicall` makes viem group concurrent reads into one Multicall3 call.
 */
export const config = createConfig({
  // foundry = local Anvil (31337), used for development and the e2e test (VITE_CHAIN_ID=31337).
  chains: [sepolia, anvil],
  connectors,
  transports: {
    [sepolia.id]: fallback([
      ...(import.meta.env.VITE_SEPOLIA_RPC_URL ? [http(import.meta.env.VITE_SEPOLIA_RPC_URL)] : []),
      http("https://ethereum-sepolia-rpc.publicnode.com"),
      http(), // chain default
    ]),
    [anvil.id]: http(ANVIL_RPC_URL),
  },
  batch: { multicall: true },
});

// Registers the config type globally so every wagmi hook knows our chains/ABIs.
declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
