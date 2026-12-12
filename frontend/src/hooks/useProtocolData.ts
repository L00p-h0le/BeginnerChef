import { useMemo } from "react";
import { useConnection, useReadContract, useReadContracts } from "wagmi";
import type { Address } from "viem";
import { CHEF_ADDRESS, FEATURES, POOLS, REWARD_TOKEN_ADDRESS, chefContract, tokenContract, type PoolConfig } from "../utils/contracts";
import { MOCK_PRICES_USD, computeApr, toUsd } from "../utils/apr";

/** Refresh every 5 s. react-query pauses interval refetches while the tab is hidden. */
const REFRESH_MS = 5_000;

export interface UserPoolData {
  staked: bigint;
  pending: bigint;
  walletBalance: bigint;
  allowance: bigint;
  /** Locks (v2.1+). On older deployments: shares = staked, tier 0, never locked. */
  shares: bigint;
  lockTier: number;
  lockEnd: bigint;
}

export interface PoolData extends PoolConfig {
  allocPoint: bigint;
  totalStaked: bigint;
  /** Reward denominator: Σ stake × boost. Equals totalStaked when there are no locks. */
  totalShares: bigint;
  sharePct: number; // allocPoint / totalAllocPoint × 100
  tvlUsd: number;
  apr: number | null; // for an unboosted (1.0×) staker
  user: UserPoolData | null;
}

/**
 * All on-chain state the UI needs, in three batched multicalls:
 *   1. global   — totalAllocPoint, rewardPerSecond, owner          (always)
 *   2. per pool — poolInfo, staking-token balance held by the chef (always)
 *   3. per user — userInfo, pendingRewards, wallet balance, allowance, RWD balance (only when connected)
 *
 * Reads go through the public RPC, so (1) and (2) work without a wallet: that is read-only mode.
 * Several components call this hook; react-query de-duplicates identical queries, so it's still
 * one network request per refresh.
 */
export function useProtocolData() {
  const { address } = useConnection();

  const globalQuery = useReadContracts({
    contracts: [
      { ...chefContract, functionName: "totalAllocPoint" },
      { ...chefContract, functionName: "rewardPerSecond" },
      { ...chefContract, functionName: "owner" },
      { ...tokenContract(REWARD_TOKEN_ADDRESS), functionName: "balanceOf", args: [CHEF_ADDRESS] },
    ],
    allowFailure: false,
    query: { refetchInterval: REFRESH_MS },
  });

  // v2+ only: emissions stop at endTime. Separate query so v1 deployments never call it.
  const endTimeQuery = useReadContract({
    ...chefContract,
    functionName: "endTime",
    query: { enabled: FEATURES.emissionSchedule, refetchInterval: 60_000 },
  });

  const poolQuery = useReadContracts({
    contracts: POOLS.flatMap((p) => [
      { ...chefContract, functionName: "poolInfo", args: [BigInt(p.pid)] } as const,
      { ...tokenContract(p.address), functionName: "balanceOf", args: [CHEF_ADDRESS] } as const,
    ]),
    allowFailure: false,
    query: { refetchInterval: REFRESH_MS },
  });

  const user = address as Address | undefined;
  const userQuery = useReadContracts({
    contracts: user
      ? [
          { ...tokenContract(REWARD_TOKEN_ADDRESS), functionName: "balanceOf", args: [user] } as const,
          ...POOLS.flatMap((p) => [
            { ...chefContract, functionName: "userInfo", args: [BigInt(p.pid), user] } as const,
            { ...chefContract, functionName: "pendingRewards", args: [BigInt(p.pid), user] } as const,
            { ...tokenContract(p.address), functionName: "balanceOf", args: [user] } as const,
            { ...tokenContract(p.address), functionName: "allowance", args: [user, CHEF_ADDRESS] } as const,
          ]),
        ]
      : [],
    allowFailure: false,
    query: { enabled: !!user, refetchInterval: REFRESH_MS },
  });

  return useMemo(() => {
    const [totalAllocPoint, rewardPerSecond, owner, rewardReserve] = globalQuery.data ?? [0n, 0n, undefined, 0n];
    const poolRaw = poolQuery.data as readonly unknown[] | undefined;
    const userRaw = user ? (userQuery.data as readonly unknown[] | undefined) : undefined;

    const pools: PoolData[] = POOLS.map((p, i) => {
      // poolInfo: v1 [stakedToken, allocpoint, lastRewardTime, accRewardPerToken]
      //           v2 [stakedToken, allocPoint, lastRewardTime, accRewardPerShare, totalStaked]
      //         v2.1 [..., totalStaked, totalShares]
      const info = poolRaw?.[i * 2] as readonly [Address, bigint, bigint, bigint, bigint?, bigint?] | undefined;
      const allocPoint = info?.[1] ?? 0n;
      const tokenBalance = (poolRaw?.[i * 2 + 1] as bigint | undefined) ?? 0n;
      // v2 tracks stakes itself, so tokens donated straight to the contract don't inflate TVL/APR.
      const totalStaked = FEATURES.totalStaked ? (info?.[4] ?? 0n) : tokenBalance;
      const totalShares = FEATURES.locks ? (info?.[5] ?? 0n) : totalStaked;
      const price = MOCK_PRICES_USD[p.symbol] ?? 0;

      let userData: UserPoolData | null = null;
      if (userRaw) {
        const base = 1 + i * 4; // index 0 is the RWD balance
        // userInfo: v1 [staked, debt]; v2 [+unpaid]; v2.1 [+shares, lockTier, lockEnd]
        const userInfo = userRaw[base] as readonly bigint[];
        userData = {
          staked: userInfo[0],
          pending: userRaw[base + 1] as bigint,
          walletBalance: userRaw[base + 2] as bigint,
          allowance: userRaw[base + 3] as bigint,
          shares: FEATURES.locks ? userInfo[3] : userInfo[0],
          lockTier: FEATURES.locks ? Number(userInfo[4]) : 0,
          lockEnd: FEATURES.locks ? userInfo[5] : 0n,
        };
      }

      return {
        ...p,
        allocPoint,
        totalStaked,
        totalShares,
        sharePct: totalAllocPoint > 0n ? (Number(allocPoint) / Number(totalAllocPoint)) * 100 : 0,
        tvlUsd: toUsd(totalStaked, price),
        apr: computeApr({
          rewardPerSecond,
          allocPoint,
          totalAllocPoint,
          // Per share, not per token: boosted stakers hold more shares than tokens.
          poolStaked: totalShares,
          rewardPriceUsd: MOCK_PRICES_USD.RWD,
          stakedPriceUsd: price,
        }),
        user: userData,
      };
    });

    const userTotals = userRaw
      ? {
          rwdBalance: userRaw[0] as bigint,
          stakedUsd: pools.reduce((s, p) => s + toUsd(p.user!.staked, MOCK_PRICES_USD[p.symbol] ?? 0), 0),
          pending: pools.reduce((s, p) => s + p.user!.pending, 0n),
        }
      : null;

    return {
      isLoading: globalQuery.isLoading || poolQuery.isLoading,
      isError: globalQuery.isError || poolQuery.isError,
      totalAllocPoint,
      rewardPerSecond,
      owner: owner as Address | undefined,
      rewardReserve,
      endTime: endTimeQuery.data as bigint | undefined,
      isOwner: !!user && !!owner && owner.toLowerCase() === user.toLowerCase(),
      pools,
      globalTvlUsd: pools.reduce((s, p) => s + p.tvlUsd, 0),
      user: userTotals,
    };
  }, [globalQuery.data, globalQuery.isLoading, globalQuery.isError, poolQuery.data, poolQuery.isLoading, poolQuery.isError, userQuery.data, user, endTimeQuery.data]);
}
