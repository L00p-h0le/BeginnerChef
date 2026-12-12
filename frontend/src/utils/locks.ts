/**
 * Lock tiers. Mirrors BeginnerChef.lockTier(), which returns pure constants, so there is nothing
 * to read on-chain: hard-coding them saves an RPC call. A unit test keeps the two in step
 * (contracts/test/BeginnerChef.t.sol: test_LockTiers_View).
 */
export const BPS = 10_000;

export const LOCK_TIERS = [
  { tier: 0, label: "Flexible", days: 0, boostBps: 10_000 },
  { tier: 1, label: "30 days", days: 30, boostBps: 12_500 },
  { tier: 2, label: "90 days", days: 90, boostBps: 15_000 },
] as const;

export const MAX_BOOST_BPS = LOCK_TIERS[LOCK_TIERS.length - 1].boostBps;

/** 12_500 → "1.25×" */
export function formatBoost(bps: number): string {
  return `${(bps / BPS).toFixed(2).replace(/0$/, "")}×`;
}

/** APR for a staker with the given boost: rewards are proportional to shares = stake × boost. */
export function boostedApr(baseApr: number | null, bps: number): number | null {
  return baseApr === null ? null : (baseApr * bps) / BPS;
}

/** Seconds left on a lock at `nowSec` (0 if unlocked or expired). */
export function lockRemaining(lockEnd: bigint, nowSec: number): number {
  return Math.max(0, Number(lockEnd) - nowSec);
}

/** 90061 → "1d 1h"; 3000 → "50m" */
export function formatDuration(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(m, 1)}m`;
}
