import { describe, expect, it } from "vitest";
import { parseEther } from "viem";
import { SECONDS_PER_YEAR, computeApr, formatApr, formatToken, formatUsd, toUsd } from "./apr";

const base = {
  rewardPerSecond: parseEther("1"),
  allocPoint: 1n,
  totalAllocPoint: 4n,
  poolStaked: parseEther("1000"),
  rewardPriceUsd: 1,
  stakedPriceUsd: 1,
};

describe("computeApr", () => {
  it("matches the formula: yearly rewards / TVL", () => {
    // pool gets 0.25 RWD/s → 0.25 × 31,536,000 = 7,884,000 RWD/yr on a $1,000 pool
    const yearly = 0.25 * SECONDS_PER_YEAR;
    expect(computeApr(base)).toBeCloseTo((yearly / 1000) * 100, 6);
  });

  it("scales with prices", () => {
    const cheap = computeApr(base)!;
    expect(computeApr({ ...base, rewardPriceUsd: 2 })).toBeCloseTo(cheap * 2, 6);
    expect(computeApr({ ...base, stakedPriceUsd: 4 })).toBeCloseTo(cheap / 4, 6);
  });

  it("is undefined (null) when nothing is staked, weights are zero or the price is unknown", () => {
    expect(computeApr({ ...base, poolStaked: 0n })).toBeNull();
    expect(computeApr({ ...base, totalAllocPoint: 0n })).toBeNull();
    expect(computeApr({ ...base, stakedPriceUsd: 0 })).toBeNull();
  });

  it("is 0 for a pool with no weight", () => {
    expect(computeApr({ ...base, allocPoint: 0n })).toBe(0);
  });
});

describe("formatApr", () => {
  it.each([
    [null, "—"],
    [5.123, "5.12%"],
    [12.34, "12.3%"],
    [4210.4, `${(4210).toLocaleString()}%`],
    [2_000_000, "> 1M%"],
  ])("%s → %s", (apr, out) => expect(formatApr(apr)).toBe(out));
});

describe("USD and token formatting", () => {
  it("converts 18-decimal amounts at a price", () => {
    expect(toUsd(parseEther("2.5"), 3000)).toBe(7500);
  });

  it("uses compact notation with one decimal from $1M", () => {
    expect(formatUsd(1_190_000, "en-US")).toBe("$1.2M");
    expect(formatUsd(12_345.67, "en-US")).toBe("$12,346");
    expect(formatUsd(12.5, "en-US")).toBe("$12.50");
  });

  it("trims token amounts to the requested digits", () => {
    expect(formatToken(parseEther("1.23456789"))).toBe((1.2346).toLocaleString(undefined, { maximumFractionDigits: 4 }));
  });
});
