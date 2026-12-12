import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import { interpolateTimestamp, subgraphActionToLog, toActivity, type RawLog } from "./useActivity";

const alice = "0x00000000000000000000000000000000000000a1" as Address;
const bob = "0x00000000000000000000000000000000000000b0" as Address;

function log(eventName: string, tx: string, args: Partial<RawLog["args"]>, logIndex = 0, blockNumber = 1n): RawLog {
  return {
    eventName,
    args: { user: alice, pid: 0n, ...args },
    blockNumber,
    transactionHash: tx as `0x${string}`,
    logIndex,
  };
}

describe("toActivity", () => {
  it("attaches the reward paid in the same tx to the deposit row", () => {
    const rows = toActivity([log("Harvest", "0x1", { paid: 7n }, 0), log("Deposit", "0x1", { amount: 100n }, 1)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "Deposit", amount: 100n, rewardPaid: 7n });
  });

  it("turns a harvest with no principal movement into a Claim row", () => {
    // harvest(), or deposit(pid, 0) which emits Deposit(0) + Harvest
    const rows = toActivity([log("Deposit", "0x2", { amount: 0n }), log("Harvest", "0x2", { paid: 5n }, 1)]);
    expect(rows).toEqual([expect.objectContaining({ type: "Claim", amount: 5n })]);
  });

  it("shows v1 claims (withdraw of 0, no Harvest event) as Claim with unknown amount", () => {
    const rows = toActivity([log("Withdraw", "0x3", { amount: 0n })]);
    expect(rows).toEqual([expect.objectContaining({ type: "Claim", amount: 0n })]);
  });

  it("shows locking an existing stake as a Lock row, and tags locked deposits with their tier", () => {
    const lockOnly = toActivity([log("Locked", "0x4", { tier: 2n }), log("Deposit", "0x4", { amount: 0n }, 1)]);
    expect(lockOnly).toEqual([expect.objectContaining({ type: "Lock", lockTier: 2 })]);

    const lockedDeposit = toActivity([log("Locked", "0x5", { tier: 1n }), log("Deposit", "0x5", { amount: 9n }, 1)]);
    expect(lockedDeposit).toEqual([expect.objectContaining({ type: "Deposit", amount: 9n, lockTier: 1 })]);
  });

  it("keeps different users and pools in one tx apart, and sorts newest first", () => {
    const rows = toActivity([
      log("Deposit", "0x6", { amount: 1n }, 0, 5n),
      log("Deposit", "0x6", { amount: 2n, user: bob }, 1, 5n),
      log("Deposit", "0x7", { amount: 3n, pid: 1n }, 0, 9n),
    ]);
    expect(rows.map((r) => r.amount)).toEqual([3n, 2n, 1n]);
  });
});

describe("subgraphActionToLog", () => {
  const action = {
    id: "0xabc",
    user: { id: alice },
    pool: { pid: 2 },
    amount: "1000",
    lockTier: null,
    timestamp: "1700000000",
    blockNumber: "42",
    txHash: "0xdead" as `0x${string}`,
    logIndex: "3",
  };

  it("maps principal events to `amount` and Harvest to `paid`", () => {
    expect(subgraphActionToLog({ ...action, type: "Deposit" })).toMatchObject({
      eventName: "Deposit",
      args: { user: alice, pid: 2n, amount: 1000n },
      blockNumber: 42n,
      logIndex: 3,
      timestamp: 1_700_000_000,
    });
    expect(subgraphActionToLog({ ...action, type: "Harvest" })!.args.paid).toBe(1000n);
    expect(subgraphActionToLog({ ...action, type: "Locked", lockTier: 1 })!.args.tier).toBe(1n);
  });

  it("drops Kicked, which isn't something the user did", () => {
    expect(subgraphActionToLog({ ...action, type: "Kicked" })).toBeNull();
  });
});

describe("interpolateTimestamp", () => {
  it("places a block linearly between two known blocks", () => {
    const a = { n: 100n, t: 1_000 };
    const b = { n: 200n, t: 2_200 };
    expect(interpolateTimestamp(150n, a, b)).toBe(1_600);
    expect(interpolateTimestamp(100n, a, b)).toBe(1_000);
    expect(interpolateTimestamp(5n, a, a)).toBe(1_000);
  });
});
