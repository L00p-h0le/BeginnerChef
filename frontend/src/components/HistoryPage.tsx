import { useMemo, useState } from "react";
import { useConnection } from "wagmi";
import { useActivity, type ActivityType } from "../hooks/useActivity";
import { MOCK_PRICES_USD, formatToken } from "../utils/apr";
import { POOLS, getPoolSymbol, txUrl } from "../utils/contracts";
import { LOCK_TIERS } from "../utils/locks";
import { buildTvlSeries } from "../utils/tvl";
import { TvlChart } from "./TvlChart";

const STYLES: Record<ActivityType, { label: string; icon: string; bg: string; color: string; sign: string }> = {
  Deposit: { label: "Staked", icon: "↓", bg: "var(--color-accent-green)", color: "var(--color-accent-green-text)", sign: "+" },
  Withdraw: { label: "Withdrew", icon: "↑", bg: "var(--color-accent-yellow)", color: "var(--color-accent-yellow-text)", sign: "−" },
  EmergencyWithdraw: { label: "Emergency withdrew", icon: "!", bg: "var(--color-accent-red)", color: "var(--color-accent-red-text)", sign: "−" },
  Claim: { label: "Claimed rewards", icon: "★", bg: "var(--color-accent-blue)", color: "var(--color-accent-blue-text)", sign: "+" },
  Lock: { label: "Locked stake", icon: "🔒", bg: "var(--color-accent-blue)", color: "var(--color-accent-blue-text)", sign: "" },
};

const lockLabel = (tier?: number) => (tier !== undefined ? LOCK_TIERS[tier]?.label : undefined);

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;

const formatTime = (ts?: number) =>
  ts
    ? new Date(ts * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";

export function HistoryPage() {
  const { address } = useConnection();
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const { data, isLoading, isFetching, isError, refetch } = useActivity();

  const effectiveScope = address ? scope : "all";
  const all = data?.events;
  const events = (all ?? []).filter((e) => effectiveScope === "all" || e.user.toLowerCase() === address?.toLowerCase());
  const tvl = useMemo(
    () => (data ? buildTvlSeries(data.events, POOLS, MOCK_PRICES_USD, data.asOf) : []),
    [data],
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="scanline-title text-4xl sm:text-5xl md:text-6xl mb-3">History</h1>
          <p className="text-lg font-bold" style={{ color: "#000000" }}>
            {data?.source === "subgraph"
              ? "On-chain staking activity, indexed by The Graph."
              : "On-chain staking activity, read straight from contract events."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {address && (
            <div className="flex p-1 gap-1" style={{ background: "var(--color-surface)", border: "1px solid var(--color-surface-border)", borderRadius: "8px" }}>
              {(["mine", "all"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setScope(s)}
                  className={`nav-link text-xs ${scope === s ? "active" : ""}`}
                  aria-pressed={scope === s}
                >
                  {s === "mine" ? "My activity" : "All activity"}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => refetch()} disabled={isFetching} className="ghost-btn px-4 py-2 text-sm" style={{ borderRadius: "8px" }}>
            {isFetching ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {tvl.length > 1 && (
        <TvlChart points={tvl} labels={POOLS.map((p) => p.symbol)} estimated={!!all?.some((e) => e.timestamp === undefined)} />
      )}

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Scanning contract events since deployment…
          </p>
          {[...Array(5)].map((_, i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
      ) : isError ? (
        <div className="glass-card text-center py-12">
          <p style={{ color: "var(--color-error)" }}>Couldn't load events from the RPC.</p>
          <button onClick={() => refetch()} className="ghost-btn px-4 py-2 text-sm mt-4" style={{ borderRadius: "8px" }}>
            Retry
          </button>
        </div>
      ) : events.length === 0 ? (
        <div className="glass-card text-center py-16">
          <p className="text-lg mb-1" style={{ color: "var(--color-text-muted)" }}>
            No activity yet
          </p>
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {effectiveScope === "mine" ? "Stake or withdraw to see your transactions here." : "Nobody has staked yet."}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((ev) => {
            const isClaim = ev.type === "Claim";
            const isLock = ev.type === "Lock";
            const s = STYLES[ev.type];
            const symbol = getPoolSymbol(ev.pid);
            return (
              <li
                key={`${ev.txHash}-${ev.logIndex}`}
                className="flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-4"
                style={{ background: "var(--color-surface)", borderRadius: "8px", border: "1px solid var(--color-surface-border)" }}
              >
                <div
                  className="w-9 h-9 flex items-center justify-center text-base font-bold shrink-0"
                  style={{ background: s.bg, color: s.color, borderRadius: "8px" }}
                  aria-hidden
                >
                  {s.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-sm">
                      {s.label} {isClaim ? `from ${symbol} pool` : isLock ? `in ${symbol} pool` : symbol}
                    </span>
                    {lockLabel(ev.lockTier) && ev.lockTier! > 0 && (
                      <span className="text-xs" style={{ color: "var(--color-accent-blue-text)" }}>
                        🔒 {lockLabel(ev.lockTier)}
                      </span>
                    )}
                    <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                      {formatTime(ev.timestamp)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-xs" style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}>
                    {effectiveScope === "all" && <span>{short(ev.user)}</span>}
                    {txUrl(ev.txHash) ? (
                      <a href={txUrl(ev.txHash)!} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        {short(ev.txHash)} ↗
                      </a>
                    ) : (
                      <span>{short(ev.txHash)}</span>
                    )}
                  </div>
                </div>
                <div className="font-semibold text-sm tabular-nums text-right shrink-0" style={{ color: s.color, fontFamily: "var(--font-mono)" }}>
                  <div>
                    {isLock
                      ? ""
                      : isClaim
                      ? ev.amount > 0n
                        ? `+${formatToken(ev.amount, 2)} RWD`
                        : "RWD" /* v1 logs don't record the amount claimed */
                      : `${s.sign}${formatToken(ev.amount, 2)} ${symbol}`}
                  </div>
                  {!isClaim && ev.rewardPaid > 0n && (
                    <div className="text-xs font-normal" style={{ color: "var(--color-accent-blue-text)" }}>
                      +{formatToken(ev.rewardPaid, 2)} RWD
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
