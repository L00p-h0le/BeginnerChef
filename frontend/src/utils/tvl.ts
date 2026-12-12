import { formatUnits } from "viem";
import type { ActivityEvent } from "../hooks/useActivity";

export interface TvlPoint {
  t: number; // unix seconds; the value holds from t until the next point (step chart)
  byPool: number[]; // USD per pool, indexed like `pools`
  total: number;
}

/**
 * Replays every principal movement in time order to reconstruct each pool's staked balance, valued
 * at the (mock) USD prices. Claims and locks don't move principal, so they don't change TVL.
 * Balances are kept as bigint (exact) and converted to USD only for plotting.
 */
export function buildTvlSeries(
  events: readonly ActivityEvent[],
  pools: readonly { pid: number; symbol: string }[],
  pricesUsd: Record<string, number>,
  nowSec: number,
): TvlPoint[] {
  const index = new Map(pools.map((p, i) => [p.pid, i]));
  const balances = pools.map(() => 0n);
  const sorted = [...events]
    .filter((e) => e.type === "Deposit" || e.type === "Withdraw" || e.type === "EmergencyWithdraw")
    .sort((a, b) =>
      a.approxTimestamp !== b.approxTimestamp
        ? a.approxTimestamp - b.approxTimestamp
        : a.blockNumber !== b.blockNumber
          ? Number(a.blockNumber - b.blockNumber)
          : a.logIndex - b.logIndex,
    );

  const snapshot = (t: number): TvlPoint => {
    const byPool = balances.map((b, i) => Number(formatUnits(b, 18)) * (pricesUsd[pools[i].symbol] ?? 0));
    return { t, byPool, total: byPool.reduce((s, v) => s + v, 0) };
  };

  const points: TvlPoint[] = [];
  for (const e of sorted) {
    const i = index.get(e.pid);
    if (i === undefined) continue;
    balances[i] += e.type === "Deposit" ? e.amount : -e.amount;
    if (balances[i] < 0n) balances[i] = 0n; // defensive: a partial log set can't go negative
    const point = snapshot(e.approxTimestamp);
    // Several events at the same second collapse into one point holding the final state.
    if (points.length && points[points.length - 1].t === point.t) points[points.length - 1] = point;
    else points.push(point);
  }
  if (points.length) points.push({ ...snapshot(Math.max(nowSec, points[points.length - 1].t)) });
  return points;
}
