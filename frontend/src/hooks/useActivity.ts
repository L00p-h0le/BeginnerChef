import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import type { AbiEvent, Address, PublicClient } from "viem";
import { CHAIN, CHEF_ADDRESS, CHEF_DEPLOY_BLOCK, chefContract } from "../utils/contracts";

export type ActivityType = "Deposit" | "Withdraw" | "EmergencyWithdraw" | "Claim" | "Lock";

export interface ActivityEvent {
  type: ActivityType;
  user: Address;
  pid: number;
  amount: bigint; // staked/withdrawn tokens, or RWD for a Claim
  rewardPaid: bigint; // RWD paid in the same transaction (v2 Harvest event)
  lockTier?: number; // set when the transaction (re)locked the position
  blockNumber: bigint;
  txHash: `0x${string}`;
  logIndex: number;
  timestamp?: number; // exact block time, when known
  approxTimestamp: number; // exact, or interpolated from block number (used for charting)
}

export interface ActivityResult {
  events: ActivityEvent[];
  source: "subgraph" | "rpc";
  /** Chain time the data is current to (latest block time). Not the wall clock: local chains can be warped. */
  asOf: number;
}

// Events come from the deployment's real ABI: v1 has no Harvest event, v2 does, v2.1 adds Locked.
const EVENT_NAMES = ["Deposit", "Withdraw", "EmergencyWithdraw", "Harvest", "Locked"];
const EVENTS = (chefContract.abi as readonly { type: string; name?: string }[]).filter(
  (item): item is AbiEvent => item.type === "event" && EVENT_NAMES.includes(item.name ?? ""),
);

/** Public RPCs cap eth_getLogs ranges (publicnode: 50k blocks), so long ranges are split up. */
const CHUNK = 50_000n;
const CONCURRENCY = 5;
const MAX_TIMESTAMPS = 30;

export interface RawLog {
  eventName: string;
  args: { user: Address; pid: bigint; amount?: bigint; paid?: bigint; tier?: bigint };
  blockNumber: bigint;
  transactionHash: `0x${string}`;
  logIndex: number;
  timestamp?: number; // the subgraph knows it; raw logs don't
}

async function fetchAllLogs(client: PublicClient, from: bigint, to: bigint): Promise<RawLog[]> {
  const ranges: [bigint, bigint][] = [];
  for (let start = from; start <= to; start += CHUNK) {
    ranges.push([start, start + CHUNK - 1n > to ? to : start + CHUNK - 1n]);
  }
  const results: RawLog[] = [];
  // Simple concurrency limiter: CONCURRENCY ranges at a time.
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    const batch = ranges.slice(i, i + CONCURRENCY).map(([fromBlock, toBlock]) =>
      // One getLogs per range for every event type. Filtering by user happens client-side,
      // which also enables the protocol-wide "All activity" view.
      client.getLogs({ address: CHEF_ADDRESS, events: EVENTS, fromBlock, toBlock, strict: true }),
    );
    for (const logs of await Promise.all(batch)) results.push(...(logs as unknown as RawLog[]));
  }
  return results;
}

/**
 * Collapses raw logs into one row per action:
 *  - v2 emits Harvest alongside every Deposit/Withdraw that pays rewards → attach it as `rewardPaid`.
 *  - A Harvest with no principal movement (harvest(), or deposit/withdraw of 0) → a "Claim" row.
 *  - v1 has no Harvest event; its claims are withdraw(pid, 0) → also shown as "Claim".
 */
export function toActivity(logs: RawLog[]): Omit<ActivityEvent, "approxTimestamp">[] {
  const groups = new Map<string, RawLog[]>();
  for (const log of logs) {
    const key = `${log.transactionHash}-${log.args.user}-${log.args.pid}`;
    groups.set(key, [...(groups.get(key) ?? []), log]);
  }

  const out: Omit<ActivityEvent, "approxTimestamp">[] = [];
  for (const group of groups.values()) {
    const harvest = group.find((l) => l.eventName === "Harvest");
    const lock = group.find((l) => l.eventName === "Locked");
    const paid = harvest?.args.paid ?? 0n;
    const lockTier = lock ? Number(lock.args.tier ?? 0n) : undefined;
    const principal = group.filter(
      (l) => l.eventName !== "Harvest" && l.eventName !== "Locked" && (l.args.amount ?? 0n) > 0n,
    );
    const base = (l: RawLog) => ({
      user: l.args.user,
      pid: Number(l.args.pid),
      blockNumber: l.blockNumber,
      txHash: l.transactionHash,
      logIndex: l.logIndex,
      timestamp: l.timestamp,
      lockTier,
    });

    if (principal.length > 0) {
      for (const l of principal) {
        out.push({ ...base(l), type: l.eventName as ActivityType, amount: l.args.amount!, rewardPaid: paid });
      }
    } else if (lock) {
      // depositLocked(pid, 0, tier): locked an existing stake without adding tokens.
      out.push({ ...base(lock), type: "Lock", amount: 0n, rewardPaid: paid });
    } else {
      // Pure claim: v2 Harvest, or v1 zero-amount withdraw.
      const l = harvest ?? group[0];
      out.push({ ...base(l), type: "Claim", amount: paid, rewardPaid: paid });
    }
  }
  return out.sort((a, b) => (a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : Number(b.blockNumber - a.blockNumber)));
}

/**
 * Subgraph source (VITE_SUBGRAPH_URL). Its Action entities are the same events as the raw logs,
 * already indexed and timestamped, so they map straight onto RawLog and reuse toActivity().
 */
const SUBGRAPH_URL = import.meta.env.VITE_SUBGRAPH_URL as string | undefined;
const PAGE = 1000;

interface SubgraphAction {
  id: string;
  type: string;
  user: { id: Address };
  pool: { pid: number };
  amount: string;
  lockTier: number | null;
  timestamp: string;
  blockNumber: string;
  txHash: `0x${string}`;
  logIndex: string;
}

export function subgraphActionToLog(a: SubgraphAction): RawLog | null {
  const common = {
    blockNumber: BigInt(a.blockNumber),
    transactionHash: a.txHash,
    logIndex: Number(a.logIndex),
    timestamp: Number(a.timestamp),
  };
  const args = { user: a.user.id, pid: BigInt(a.pool.pid) };
  switch (a.type) {
    case "Deposit":
    case "Withdraw":
    case "EmergencyWithdraw":
      return { ...common, eventName: a.type, args: { ...args, amount: BigInt(a.amount) } };
    case "Harvest":
      return { ...common, eventName: "Harvest", args: { ...args, paid: BigInt(a.amount) } };
    case "Locked":
      return { ...common, eventName: "Locked", args: { ...args, tier: BigInt(a.lockTier ?? 0) } };
    default:
      return null; // Kicked: not a user action
  }
}

async function fetchFromSubgraph(url: string): Promise<RawLog[]> {
  const logs: RawLog[] = [];
  // Cursor pagination on id (skip-based paging gets slow past a few thousand rows).
  for (let lastId = "0x"; ; ) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: `query($last: Bytes!) {
          actions(first: ${PAGE}, orderBy: id, where: { id_gt: $last }) {
            id type amount lockTier timestamp blockNumber txHash logIndex
            user { id } pool { pid }
          }
        }`,
        variables: { last: lastId },
      }),
    });
    const json = (await res.json()) as { data?: { actions: SubgraphAction[] }; errors?: { message: string }[] };
    if (!res.ok || json.errors || !json.data) throw new Error(json.errors?.[0]?.message ?? `Subgraph HTTP ${res.status}`);
    for (const a of json.data.actions) {
      const log = subgraphActionToLog(a);
      if (log) logs.push(log);
    }
    if (json.data.actions.length < PAGE) return logs;
    lastId = json.data.actions[json.data.actions.length - 1].id;
  }
}

/**
 * Logs only carry block numbers. Between two blocks with known times, block time is close to linear
 * (Sepolia: one slot every 12 s), so interpolation places every event well enough for a daily chart.
 */
export function interpolateTimestamp(block: bigint, a: { n: bigint; t: number }, b: { n: bigint; t: number }): number {
  if (b.n === a.n) return a.t;
  return Math.round(a.t + (Number(block - a.n) / Number(b.n - a.n)) * (b.t - a.t));
}

async function fetchFromRpc(client: PublicClient): Promise<ActivityResult> {
  const latest = await client.getBlock();
  const events = toActivity(await fetchAllLogs(client, CHEF_DEPLOY_BLOCK, latest.number));

  // Exact timestamps for the most recent blocks (shown in the list), plus the deploy block as an anchor.
  const blocks = [...new Set(events.map((e) => e.blockNumber))].slice(0, MAX_TIMESTAMPS);
  const stamps = new Map<bigint, number>([[latest.number, Number(latest.timestamp)]]);
  await Promise.all(
    [...blocks, CHEF_DEPLOY_BLOCK].map(async (n) => {
      const b = await client.getBlock({ blockNumber: n }).catch(() => null);
      if (b) stamps.set(n, Number(b.timestamp));
    }),
  );
  const first = { n: CHEF_DEPLOY_BLOCK, t: stamps.get(CHEF_DEPLOY_BLOCK) ?? Number(latest.timestamp) };
  const last = { n: latest.number, t: Number(latest.timestamp) };

  return {
    source: "rpc",
    asOf: last.t,
    events: events.map((e) => {
      const timestamp = stamps.get(e.blockNumber);
      return { ...e, timestamp, approxTimestamp: timestamp ?? interpolateTimestamp(e.blockNumber, first, last) };
    }),
  };
}

/**
 * Every staking action since deployment, newest first. Uses the subgraph when VITE_SUBGRAPH_URL is
 * set (one query, exact timestamps) and falls back to scanning logs over RPC if it's unset or down.
 */
export function useActivity() {
  const client = usePublicClient({ chainId: CHAIN.id });

  return useQuery({
    queryKey: ["chef-activity", CHAIN.id, CHEF_ADDRESS, SUBGRAPH_URL ?? "rpc"],
    enabled: !!client,
    staleTime: 60_000,
    queryFn: async (): Promise<ActivityResult> => {
      if (SUBGRAPH_URL) {
        try {
          const events = toActivity(await fetchFromSubgraph(SUBGRAPH_URL)).map((e) => ({
            ...e,
            approxTimestamp: e.timestamp ?? 0,
          }));
          // The subgraph lags the chain head by a few seconds at most, so wall-clock time is close enough.
          return { events, source: "subgraph", asOf: Math.floor(Date.now() / 1000) };
        } catch (err) {
          console.warn("Subgraph unavailable, falling back to RPC log scan:", err);
        }
      }
      return fetchFromRpc(client!);
    },
  });
}
