/**
 * Copies the chef ABI from the Foundry build and the deployed address + block from the broadcast
 * file into this subgraph, so it never indexes a stale ABI or the wrong contract.
 *
 *   node scripts/sync-abi.mjs              ABI only
 *   node scripts/sync-abi.mjs 11155111     ABI + networks.json["sepolia"]   (after a Sepolia redeploy)
 *   node scripts/sync-abi.mjs 31337        ABI + networks.json["localhost"]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contracts = join(root, "..", "contracts");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

const artifact = readJson(join(contracts, "out/BeginnerChef.sol/BeginnerChef.json"));
writeFileSync(join(root, "abis/BeginnerChef.json"), JSON.stringify(artifact.abi, null, 2) + "\n");
console.log("ABI synced");

const chainId = process.argv[2];
if (chainId) {
  const NETWORK = { 11155111: "sepolia", 31337: "localhost" }[chainId];
  if (!NETWORK) throw new Error(`Unknown chain id ${chainId}`);

  const run = readJson(join(contracts, `broadcast/Deploy.s.sol/${chainId}/run-latest.json`));
  const tx = run.transactions.find((t) => t.transactionType === "CREATE" && t.contractName === "BeginnerChef");
  if (!tx) throw new Error(`BeginnerChef not found in broadcast for chain ${chainId}`);
  const receipt = run.receipts.find((r) => r.contractAddress?.toLowerCase() === tx.contractAddress.toLowerCase());

  const networksPath = join(root, "networks.json");
  const networks = existsSync(networksPath) ? readJson(networksPath) : {};
  networks[NETWORK] = {
    BeginnerChef: { address: tx.contractAddress, startBlock: Number(BigInt(receipt.blockNumber)) },
  };
  writeFileSync(networksPath, JSON.stringify(networks, null, 2) + "\n");
  console.log(`networks.json[${NETWORK}] = ${tx.contractAddress} from block ${networks[NETWORK].BeginnerChef.startBlock}`);
}
