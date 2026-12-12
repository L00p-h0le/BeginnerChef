import { formatUnits } from "viem";
import { FEATURES } from "../utils/contracts";
import { useProtocolData } from "../hooks/useProtocolData";
import { useChainTime } from "../hooks/useChainTime";
import { useScrollReveal } from "../hooks/useScrollReveal";
import { MOCK_PRICES_USD, formatToken, formatUsd } from "../utils/apr";
import { PoolCard, PoolCardSkeleton } from "./PoolCard";
import { StatCard } from "./StatCard";

/** How long the reserve lasts at the current rate (ignores rewards already owed). */
function runwayHint(reserve: bigint, rate: bigint): string {
  if (rate === 0n) return "Emissions are paused";
  const days = Number(reserve / rate) / 86_400;
  return `≈ ${days.toFixed(0)} days of emissions at the current rate`;
}

/** Compared with chain time, since that's what the contract stops emissions at. */
function formatEnd(endTime: bigint, nowSec: number): string {
  const left = Number(endTime) - nowSec;
  if (left <= 0) return "Ended";
  const days = Math.ceil(left / 86_400);
  return days > 1 ? `in ${days} days` : "today";
}

export function Dashboard() {
  const setRef = useScrollReveal();
  const data = useProtocolData();
  const now = useChainTime();
  const { isLoading, isError, user } = data;

  return (
    <div>
      {/* Header & Stats */}
      <div ref={setRef(0)} className="scroll-entry mb-10 flex flex-col gap-6">
        <div>
          <h1 className="scanline-title text-4xl sm:text-5xl md:text-6xl mb-3">Active Pools</h1>
          <p className="text-lg font-bold" style={{ color: "#000000" }}>
            Stake tokens to earn RWD rewards in real time.
          </p>
        </div>

        <div className="flex flex-wrap gap-4">
          <StatCard
            label="Total Value Locked"
            value={formatUsd(data.globalTvlUsd)}
            loading={isLoading}
            hint="Valued at assumed mock prices"
          />
          <StatCard
            label="Reward Rate"
            value={Number(formatUnits(data.rewardPerSecond, 18)).toString()}
            unit="RWD/sec"
            loading={isLoading}
          />
          <StatCard
            label="Reward Reserve"
            value={formatToken(data.rewardReserve, 0)}
            unit="RWD"
            loading={isLoading}
            hint={runwayHint(data.rewardReserve, data.rewardPerSecond)}
          />
          {FEATURES.emissionSchedule && data.endTime !== undefined && (
            <StatCard label="Emissions End" value={formatEnd(data.endTime, now)} loading={isLoading} />
          )}
          {user && (
            <>
              <StatCard label="My Staked" value={formatUsd(user.stakedUsd)} />
              <StatCard label="My Claimable" value={formatToken(user.pending, 2)} unit="RWD" accent />
            </>
          )}
        </div>

        {isError && (
          <p className="text-sm" style={{ color: "var(--color-error)" }}>
            Couldn't reach the Sepolia RPC. Data will refresh automatically when it's back.
          </p>
        )}
      </div>

      {/* Pools Grid: visible without a wallet (read-only mode) */}
      <section ref={setRef(1)} className="scroll-entry stagger-1">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {isLoading
            ? data.pools.map((p) => <PoolCardSkeleton key={p.pid} />)
            : data.pools.map((pool) => <PoolCard key={pool.pid} pool={pool} />)}
        </div>

        <p className="text-xs mt-6" style={{ color: "var(--color-text-muted)" }}>
          Testnet tokens have no market price. USD values and APRs use assumed prices:{" "}
          {Object.entries(MOCK_PRICES_USD)
            .map(([sym, price]) => `${sym} $${price.toLocaleString()}`)
            .join(" · ")}
          .
        </p>
      </section>
    </div>
  );
}
