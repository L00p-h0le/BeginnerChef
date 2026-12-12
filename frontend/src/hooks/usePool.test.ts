// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseEther } from "viem";
import type { PoolData } from "./useProtocolData";

const NOW = 1_700_000_000;

// ---- mocks: no wallet, no RPC. We only test the hook's decisions. ----
const send = vi.fn<(call: unknown, msgs?: unknown) => Promise<boolean>>(async () => true);
const features = { harvest: true, emissionSchedule: true, totalStaked: true, locks: true, permit: true };

vi.mock("wagmi", () => ({ useConnection: () => ({ address: "0x00000000000000000000000000000000000000a1" }) }));
// Chain time: the latest block's timestamp (see useChainTime)
vi.mock("./useChainTime", () => ({ useChainTime: () => NOW }));
vi.mock("wagmi/actions", () => ({ readContracts: vi.fn(), signTypedData: vi.fn() }));
vi.mock("../config/wagmi", () => ({ config: {} }));
vi.mock("./useTx", () => ({ useTx: () => ({ send, busy: false }), errorMessage: (e: unknown) => String(e) }));
vi.mock("../utils/contracts", () => ({
  CHAIN: { id: 31337 },
  CHEF_ADDRESS: "0x00000000000000000000000000000000000000c0",
  FEATURES: features,
  chefContract: { address: "0x00000000000000000000000000000000000000c0", abi: [] },
  tokenContract: (address: string) => ({ address, abi: [] }),
}));

const { usePool, parseAmount } = await import("./usePool");

function pool(user: Partial<NonNullable<PoolData["user"]>> = {}): PoolData {
  return {
    pid: 0,
    symbol: "mETH",
    address: "0x00000000000000000000000000000000000000e0",
    allocPoint: 100n,
    totalStaked: parseEther("100"),
    totalShares: parseEther("100"),
    sharePct: 100,
    tvlUsd: 0,
    apr: 10,
    user: {
      staked: parseEther("10"),
      pending: 0n,
      walletBalance: parseEther("50"),
      allowance: 0n,
      shares: parseEther("10"),
      lockTier: 0,
      lockEnd: 0n,
      ...user,
    },
  } as PoolData;
}

const lastCall = () => send.mock.calls.at(-1)![0] as { functionName: string; args: unknown[] };

beforeEach(() => {
  send.mockClear();
  Object.assign(features, { locks: true, permit: true, harvest: true });
});

describe("parseAmount", () => {
  it("parses positive decimals and rejects everything else", () => {
    expect(parseAmount("1.5")).toBe(parseEther("1.5"));
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
});

describe("usePool", () => {
  it("validates amounts against wallet balance and stake", () => {
    const { result } = renderHook(() => usePool(pool()));
    act(() => result.current.setStakeAmount("51"));
    act(() => result.current.setWithdrawAmount("11"));
    expect(result.current.stakeError).toBe("Exceeds wallet balance");
    expect(result.current.withdrawError).toBe("Exceeds staked amount");
    expect(result.current.canStake).toBe(false);
  });

  it("uses a permit instead of approve for a plain deposit", () => {
    const { result } = renderHook(() => usePool(pool()));
    act(() => result.current.setStakeAmount("1"));
    expect(result.current.usesPermit).toBe(true);
    expect(result.current.needsApproval).toBe(false);
  });

  it("needs approve for a locked deposit (there is no depositLocked permit variant)", async () => {
    const { result } = renderHook(() => usePool(pool({ allowance: parseEther("100") })));
    act(() => {
      result.current.setStakeAmount("1");
      result.current.setTier(2);
    });
    expect(result.current.needsApproval).toBe(false); // allowance covers it
    await act(() => result.current.stake());
    expect(lastCall().functionName).toBe("depositLocked");
    expect(lastCall().args).toEqual([0n, parseEther("1"), 2n]);

    const noAllowance = renderHook(() => usePool(pool()));
    act(() => {
      noAllowance.result.current.setStakeAmount("1");
      noAllowance.result.current.setTier(1);
    });
    expect(noAllowance.result.current.needsApproval).toBe(true);
  });

  it("blocks withdrawals and tier downgrades while locked", () => {
    const { result } = renderHook(() => usePool(pool({ lockTier: 2, lockEnd: BigInt(NOW + 3 * 86_400) })));
    expect(result.current.isLocked).toBe(true);
    expect(result.current.minTier).toBe(2);

    act(() => result.current.setTier(0)); // a downgrade request is clamped up to the current tier
    expect(result.current.tier).toBe(2);

    act(() => result.current.setWithdrawAmount("1"));
    expect(result.current.withdrawError).toBe("Locked for 3d 0h");
    expect(result.current.canWithdraw).toBe(false);
  });

  it("can lock an existing stake without depositing", async () => {
    const { result } = renderHook(() => usePool(pool()));
    expect(result.current.canLockOnly).toBe(false); // flexible selected
    act(() => result.current.setTier(1));
    expect(result.current.canLockOnly).toBe(true);
    await act(() => result.current.lockOnly());
    expect(lastCall()).toMatchObject({ functionName: "depositLocked", args: [0n, 0n, 1n] });
  });

  it("treats an expired lock as unlocked", () => {
    const { result } = renderHook(() => usePool(pool({ lockTier: 1, lockEnd: BigInt(NOW - 1) })));
    expect(result.current.isLocked).toBe(false);
    act(() => result.current.setWithdrawAmount("1"));
    expect(result.current.canWithdraw).toBe(true);
  });

  it("claims with harvest() on v2 and withdraw(pid, 0) on v1", async () => {
    const { result } = renderHook(() => usePool(pool()));
    await act(() => result.current.claim());
    expect(lastCall()).toMatchObject({ functionName: "harvest", args: [0n] });

    features.harvest = false;
    const v1 = renderHook(() => usePool(pool()));
    await act(() => v1.result.current.claim());
    expect(lastCall()).toMatchObject({ functionName: "withdraw", args: [0n, 0n] });
  });

  it("ignores locks entirely on deployments without them", () => {
    features.locks = false;
    const { result } = renderHook(() => usePool(pool()));
    act(() => {
      result.current.setStakeAmount("1");
      result.current.setTier(2);
    });
    expect(result.current.usesPermit).toBe(true); // plain deposit path
    expect(result.current.canLockOnly).toBe(false);
  });
});
