import { formatUnits } from "viem";

/**
 * Mock USD prices. These are testnet tokens with no market, so APR/TVL in dollars needs
 * assumed prices. They are roughly realistic so the numbers look sensible, and they are
 * shown in the UI as "assumed prices".
 */
export const MOCK_PRICES_USD: Record<string, number> = {
  mETH: 3000,
  mUSDC: 1,
  mBTC: 60000,
  mSOL: 150,
  RWD: 0.5,
};

export const SECONDS_PER_YEAR = 31_536_000; // 365 days

export interface AprInput {
  rewardPerSecond: bigint; // global emission, 18 decimals
  allocPoint: bigint; // this pool's weight
  totalAllocPoint: bigint; // sum of all weights
  poolStaked: bigint; // tokens staked in this pool, 18 decimals
  rewardPriceUsd: number;
  stakedPriceUsd: number;
}

/**
 * APR (simple, not compounded) in percent:
 *
 *   yearly rewards to pool ($) = rewardPerSecond × (alloc / totalAlloc) × secondsPerYear × rewardPrice
 *   pool TVL ($)               = poolStaked × stakedPrice
 *   APR                        = yearly rewards / TVL × 100
 *
 * Returns null when it is undefined (nothing staked, or emissions switched off).
 * Bigint math is done first (exact), and conversion to float happens only at the end.
 */
export function computeApr(i: AprInput): number | null {
  if (i.poolStaked === 0n || i.totalAllocPoint === 0n || i.stakedPriceUsd <= 0) return null;

  const poolRewardPerSecond = (i.rewardPerSecond * i.allocPoint) / i.totalAllocPoint;
  const yearlyRewards = Number(formatUnits(poolRewardPerSecond * BigInt(SECONDS_PER_YEAR), 18));
  const tvlUsd = Number(formatUnits(i.poolStaked, 18)) * i.stakedPriceUsd;

  return ((yearlyRewards * i.rewardPriceUsd) / tvlUsd) * 100;
}

/** "12.3%", "4,210%", or "> 1M%" — testnet pools with tiny TVL produce absurd APRs. */
export function formatApr(apr: number | null): string {
  if (apr === null) return "—";
  if (apr >= 1_000_000) return "> 1M%";
  if (apr >= 1000) return `${Math.round(apr).toLocaleString()}%`;
  return `${apr.toFixed(apr < 10 ? 2 : 1)}%`;
}

export function toUsd(amount: bigint, priceUsd: number): number {
  return Number(formatUnits(amount, 18)) * priceUsd;
}

/** `locale` defaults to the viewer's (undefined); tests pin one. */
export function formatUsd(value: number, locale?: string): string {
  return value.toLocaleString(locale, {
    style: "currency",
    currency: "USD",
    notation: value >= 1_000_000 ? "compact" : "standard",
    // compact: "$1.2M" rather than "$1M"; standard: whole dollars above $1,000
    maximumFractionDigits: value >= 1_000_000 ? 1 : value >= 1000 ? 0 : 2,
  });
}

/** Token amount (18 decimals) → short display string. */
export function formatToken(amount: bigint, digits = 4): string {
  const n = Number(formatUnits(amount, 18));
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}
