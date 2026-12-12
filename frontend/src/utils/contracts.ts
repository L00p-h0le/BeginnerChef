import type { Abi, Address } from "viem";
import { sepolia } from "wagmi/chains";
import { anvil } from "../config/wagmi";
import { beginnerChefAbi } from "../abi/beginnerChef";
import { beginnerChefV1Abi } from "../abi/beginnerChefV1";
import { mockErc20Abi } from "../abi/mockErc20";

/**
 * Which chain and deployment the app talks to.
 *
 * Deployments live in src/config/deployments/<chainId>.json and are written by
 * `npm run sync:sepolia` / `npm run sync:anvil` from Foundry's broadcast output, so a redeploy
 * never means editing addresses by hand. VITE_CHAIN_ID picks the chain (default: Sepolia).
 */
interface Deployment {
  chainId: number;
  /** "v1" = the contract live on Sepolia before the v2 redeploy; "latest" = this repo's contract. */
  abi: "v1" | "latest";
  chef: Address;
  rewardToken: Address;
  deployBlock: number;
  pools: { pid: number; address: Address; symbol: string }[];
}

const deployments = import.meta.glob<Deployment>("../config/deployments/*.json", { eager: true, import: "default" });

const chainId = Number(import.meta.env.VITE_CHAIN_ID || sepolia.id);
export const CHAIN = chainId === anvil.id ? anvil : sepolia;
export const CHAIN_LABEL = CHAIN.id === anvil.id ? "Anvil (local)" : CHAIN.name;

const deployment = Object.values(deployments).find((d) => d.chainId === CHAIN.id);
if (!deployment) {
  throw new Error(`No deployment for chain ${CHAIN.id}. Deploy the contracts, then run "npm run sync:anvil" or "npm run sync:sepolia".`);
}

export const CHEF_ADDRESS = deployment.chef;
export const REWARD_TOKEN_ADDRESS = deployment.rewardToken;
/** Block the chef was deployed in: no events exist before it, so log queries start here. */
export const CHEF_DEPLOY_BLOCK = BigInt(deployment.deployBlock);

export interface PoolConfig {
  pid: number;
  address: Address;
  symbol: string;
}
export const POOLS: readonly PoolConfig[] = deployment.pools;
export const getPoolSymbol = (pid: number) => POOLS.find((p) => p.pid === pid)?.symbol ?? `PID-${pid}`;

// ---- ABI & capabilities ----

const runtimeChefAbi: Abi = deployment.abi === "v1" ? beginnerChefV1Abi : beginnerChefAbi;
const hasFunction = (name: string) => runtimeChefAbi.some((item) => item.type === "function" && item.name === name);

/**
 * What the deployed contract supports. The UI checks these instead of version numbers, so the same
 * code works against the live v1 contract and the redeployed one.
 */
export const FEATURES = {
  harvest: hasFunction("harvest"), // v1 claims with withdraw(pid, 0)
  emissionSchedule: hasFunction("endTime"),
  totalStaked: deployment.abi !== "v1", // v1 poolInfo has no totalStaked field
  locks: hasFunction("lockTiers"),
  permit: hasFunction("depositWithPermit"), // gasless approval via EIP-2612 signature
};

/**
 * Typed with the latest ABI (so new functions type-check) but uses the deployment's real ABI at
 * runtime. Reads/writes that only exist in newer versions must be gated with FEATURES.
 */
export const chefContract = {
  address: CHEF_ADDRESS,
  abi: runtimeChefAbi as typeof beginnerChefAbi,
  chainId: CHAIN.id,
} as const;
export const tokenContract = (address: Address) => ({ address, abi: mockErc20Abi, chainId: CHAIN.id }) as const;

// ---- Explorer links (none on a local chain) ----

const explorer = CHAIN.blockExplorers?.default.url;
export const txUrl = (hash: string) => (explorer ? `${explorer}/tx/${hash}` : null);
export const addressUrl = (addr: string) => (explorer ? `${explorer}/address/${addr}` : null);
