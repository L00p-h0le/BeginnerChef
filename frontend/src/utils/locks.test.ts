import { describe, expect, it } from "vitest";
import { LOCK_TIERS, MAX_BOOST_BPS, boostedApr, formatBoost, formatDuration, lockRemaining } from "./locks";

describe("lock tiers", () => {
  it("mirror the contract constants", () => {
    // Same values as BeginnerChef.lockTier() (checked on-chain by test_LockTiers_View).
    expect(LOCK_TIERS.map((t) => [t.days, t.boostBps])).toEqual([
      [0, 10_000],
      [30, 12_500],
      [90, 15_000],
    ]);
    expect(MAX_BOOST_BPS).toBe(15_000);
  });

  it("formats boosts", () => {
    expect(formatBoost(10_000)).toBe("1.0×");
    expect(formatBoost(12_500)).toBe("1.25×");
    expect(formatBoost(15_000)).toBe("1.5×");
  });

  it("scales APR by the boost and keeps null as null", () => {
    expect(boostedApr(10, 15_000)).toBe(15);
    expect(boostedApr(null, 15_000)).toBeNull();
  });

  it("counts down remaining lock time, never below zero", () => {
    expect(lockRemaining(1_000n, 400)).toBe(600);
    expect(lockRemaining(1_000n, 2_000)).toBe(0);
    expect(lockRemaining(0n, 2_000)).toBe(0);
  });

  it("formats durations", () => {
    expect(formatDuration(90_061)).toBe("1d 1h");
    expect(formatDuration(3_000)).toBe("50m");
    expect(formatDuration(7_260)).toBe("2h 1m");
    expect(formatDuration(5)).toBe("1m");
  });
});
