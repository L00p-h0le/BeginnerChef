import { describe, expect, it } from "vitest";
import { parseEther } from "viem";
import type { ActivityEvent } from "../hooks/useActivity";
import { buildTvlSeries } from "./tvl";

const pools = [
  { pid: 0, symbol: "A" },
  { pid: 1, symbol: "B" },
];
const prices = { A: 2, B: 10 };

let n = 0;
function ev(type: ActivityEvent["type"], pid: number, amount: string, t: number): ActivityEvent {
  n++;
  return {
    type,
    pid,
    amount: parseEther(amount),
    user: "0x0000000000000000000000000000000000000001",
    rewardPaid: 0n,
    blockNumber: BigInt(n),
    txHash: "0x01",
    logIndex: n,
    approxTimestamp: t,
  };
}

describe("buildTvlSeries", () => {
  it("replays deposits and withdrawals in time order, whatever the input order", () => {
    const events = [ev("Withdraw", 0, "4", 300), ev("Deposit", 1, "1", 200), ev("Deposit", 0, "10", 100)];
    const points = buildTvlSeries(events, pools, prices, 400);

    expect(points.map((p) => p.t)).toEqual([100, 200, 300, 400]);
    expect(points.map((p) => p.byPool)).toEqual([
      [20, 0],
      [20, 10],
      [12, 10],
      [12, 10],
    ]);
    expect(points[3].total).toBe(22);
  });

  it("treats emergency withdrawals as withdrawals and ignores claims and locks", () => {
    const events = [
      ev("Deposit", 0, "5", 10),
      ev("Claim", 0, "999", 20),
      ev("Lock", 0, "0", 30),
      ev("EmergencyWithdraw", 0, "5", 40),
    ];
    const points = buildTvlSeries(events, pools, prices, 50);
    expect(points.map((p) => p.total)).toEqual([10, 0, 0]);
  });

  it("collapses events in the same second into one point", () => {
    const events = [ev("Deposit", 0, "1", 10), ev("Deposit", 1, "1", 10)];
    const points = buildTvlSeries(events, pools, prices, 20);
    expect(points).toHaveLength(2);
    expect(points[0].byPool).toEqual([2, 10]);
  });

  it("ends at `now`, or at the last event if the clock is behind it", () => {
    const events = [ev("Deposit", 0, "1", 100)];
    expect(buildTvlSeries(events, pools, prices, 50).at(-1)!.t).toBe(100);
    expect(buildTvlSeries([], pools, prices, 50)).toEqual([]);
  });
});
