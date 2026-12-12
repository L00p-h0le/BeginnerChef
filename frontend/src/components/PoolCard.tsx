import { useState } from "react";
import { Link } from "react-router-dom";
import { useConnection } from "wagmi";
import type { PoolData } from "../hooks/useProtocolData";
import { usePool } from "../hooks/usePool";
import { formatApr, formatToken, formatUsd } from "../utils/apr";
import { CHAIN, FEATURES } from "../utils/contracts";
import { LOCK_TIERS, MAX_BOOST_BPS, boostedApr, formatBoost, formatDuration } from "../utils/locks";
import { ConnectButton } from "./ConnectButton";
import { TokenIcon } from "./TokenIcon";

const statBox = {
  background: "var(--color-surface-high)",
  border: "1px solid var(--color-surface-border)",
  borderRadius: "8px",
} as const;

function Stat({ label, children, accent }: { label: string; children: React.ReactNode; accent?: boolean }) {
  return (
    <div className="p-3 sm:p-4" style={statBox}>
      <p className="text-xs font-medium uppercase tracking-wider mb-1" style={{ color: "var(--color-text-muted)" }}>
        {label}
      </p>
      <p
        className="text-base sm:text-lg font-bold tabular-nums truncate"
        style={{ fontFamily: "var(--font-mono)", color: accent ? "var(--color-accent-green-text)" : undefined }}
      >
        {children}
      </p>
    </div>
  );
}

function AmountInput(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onMax: () => void;
  hint: string;
  error: string | null;
  placeholder: string;
}) {
  return (
    <div className="flex flex-col gap-1 flex-1">
      <div className="flex justify-between items-center">
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
          {props.label}
        </label>
        <span className="text-xs tabular-nums" style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}>
          {props.hint}
        </span>
      </div>
      <div className="relative flex items-center">
        <input
          type="text"
          inputMode="decimal"
          placeholder={props.placeholder}
          value={props.value}
          onChange={(e) => {
            const v = e.target.value.replace(",", ".");
            if (/^\d*\.?\d{0,18}$/.test(v)) props.onChange(v); // digits, one dot, ≤18 decimals
          }}
          className="input-field w-full pr-14"
          aria-invalid={!!props.error}
        />
        <button
          type="button"
          onClick={props.onMax}
          className="absolute right-3 text-xs font-semibold hover:opacity-80"
          style={{ color: "var(--color-text-muted)" }}
        >
          Max
        </button>
      </div>
      {props.error && <span className="field-error">{props.error}</span>}
    </div>
  );
}

/** Flexible / 30 d / 90 d segmented control. Tiers below the current lock are disabled (no downgrades). */
function LockSelector(props: { tier: number; minTier: number; onChange: (t: number) => void; baseApr: number | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
        Lock for a boost
      </span>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Lock period">
        {LOCK_TIERS.map((t) => {
          const active = props.tier === t.tier;
          const disabled = t.tier < props.minTier;
          return (
            <button
              key={t.tier}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => props.onChange(t.tier)}
              className="flex flex-col items-center py-2 px-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
              title={disabled ? "You can't shorten an active lock" : undefined}
              style={{
                borderRadius: "8px",
                border: `1px solid ${active ? "var(--color-accent-green-text)" : "var(--color-surface-border)"}`,
                background: active ? "var(--color-accent-green)" : "var(--color-surface-high)",
                color: active ? "var(--color-accent-green-text)" : "var(--color-text-primary)",
              }}
            >
              <span className="font-semibold">{t.label}</span>
              <span className="tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
                {formatBoost(t.boostBps)} · {formatApr(boostedApr(props.baseApr, t.boostBps))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PoolCard({ pool }: { pool: PoolData }) {
  const { isConnected, chainId } = useConnection();
  const p = usePool(pool);
  const [confirmEmergency, setConfirmEmergency] = useState(false);
  const user = pool.user;
  const canTransact = isConnected && chainId === CHAIN.id && user;

  return (
    <div className="glass-card p-5 sm:p-6 flex flex-col gap-5 relative">
      {/* Header */}
      <div className="flex justify-between items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <TokenIcon symbol={pool.symbol} className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-lg" style={{ fontFamily: "var(--font-display)", color: "var(--color-text-primary)" }}>
              {pool.symbol} Pool
            </h3>
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Earn RWD · {pool.sharePct.toFixed(0)}% of emissions
            </p>
          </div>
        </div>
        <span
          className="pill-badge shrink-0"
          style={{ background: "var(--color-accent-green)", color: "var(--color-accent-green-text)" }}
          title={
            FEATURES.locks
              ? `Simple annual rate at assumed prices: ${formatApr(pool.apr)} flexible, up to ${formatApr(boostedApr(pool.apr, MAX_BOOST_BPS))} with a 90-day lock`
              : "Simple annual rate at assumed prices"
          }
        >
          APR {formatApr(pool.apr)}
          {FEATURES.locks && pool.apr !== null && <> – {formatApr(boostedApr(pool.apr, MAX_BOOST_BPS))}</>}
        </span>
      </div>

      {/* Public stats */}
      <div className="grid grid-cols-2 gap-3">
        <Stat label="TVL">{formatUsd(pool.tvlUsd)}</Stat>
        <Stat label="Total Staked">
          {formatToken(pool.totalStaked, 2)} <span className="text-xs font-normal">{pool.symbol}</span>
        </Stat>
        {user && (
          <>
            <Stat label="Your Stake">
              {formatToken(user.staked)} <span className="text-xs font-normal">{pool.symbol}</span>
            </Stat>
            <div className="p-3 sm:p-4" style={statBox}>
              <p className="text-xs font-medium uppercase tracking-wider mb-1" style={{ color: "var(--color-text-muted)" }}>
                Claimable
              </p>
              <p
                className="text-base sm:text-lg font-bold tabular-nums truncate"
                style={{ fontFamily: "var(--font-mono)", color: "var(--color-accent-green-text)" }}
              >
                {formatToken(user.pending)} <span className="text-xs font-normal">RWD</span>
              </p>
              <button
                onClick={p.claim}
                disabled={!canTransact || p.busy || user.pending === 0n}
                className="text-xs mt-1 font-semibold underline-offset-2 hover:underline disabled:no-underline disabled:opacity-50"
                style={{ color: "var(--color-accent-green-text)" }}
              >
                Claim rewards
              </button>
            </div>
          </>
        )}
      </div>

      {FEATURES.locks && user && user.staked > 0n && (
        <p className="text-xs -mt-2 tabular-nums" style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}>
          Boost {formatBoost(Number((user.shares * 10_000n) / user.staked))}
          {p.isLocked
            ? ` · locked ${formatDuration(p.lockSecondsLeft)} more`
            : user.lockTier > 0
              ? " · lock ended: drops to 1× on your next action"
              : " · flexible"}
        </p>
      )}

      {!canTransact ? (
        <div className="flex flex-col items-center gap-3 py-3">
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {isConnected ? "Switch network to stake in this pool." : "Connect a wallet to stake in this pool."}
          </p>
          <ConnectButton />
        </div>
      ) : (
        <>
          {FEATURES.locks && <LockSelector tier={p.tier} minTier={p.minTier} onChange={p.setTier} baseApr={pool.apr} />}

          {/* Stake */}
          <div className="flex gap-2 items-end">
            <AmountInput
              label="Stake"
              value={p.stakeAmount}
              onChange={p.setStakeAmount}
              onMax={p.setMaxStake}
              hint={`Wallet: ${formatToken(user.walletBalance)}`}
              error={p.stakeError}
              placeholder="0.0"
            />
            {p.needsApproval ? (
              <button
                onClick={p.approve}
                disabled={p.busy || !p.canStake}
                className="ghost-btn px-5 py-2.5 text-sm font-semibold whitespace-nowrap self-end"
                style={{ borderRadius: "8px", marginBottom: p.stakeError ? "1.25rem" : 0 }}
              >
                Approve
              </button>
            ) : (
              <button
                onClick={p.stake}
                disabled={p.busy || !p.canStake}
                className="neo-btn px-5 py-2.5 text-sm font-semibold whitespace-nowrap self-end"
                style={{ borderRadius: "8px", marginBottom: p.stakeError ? "1.25rem" : 0 }}
              >
                {p.tier > 0 ? "Stake & lock" : "Stake"}
              </button>
            )}
          </div>
          {p.canLockOnly && (
            <button
              onClick={p.lockOnly}
              disabled={p.busy}
              className="ghost-btn py-2 text-sm font-semibold -mt-2"
              style={{ borderRadius: "8px" }}
            >
              Lock current stake for {LOCK_TIERS[p.tier].label} ({formatBoost(LOCK_TIERS[p.tier].boostBps)})
            </button>
          )}
          {FEATURES.locks && p.tier > 0 && p.canStake && (
            <p className="text-xs -mt-3" style={{ color: "var(--color-text-muted)" }}>
              Your whole position in this pool locks for {LOCK_TIERS[p.tier].label} from now. Claiming stays open; emergency
              withdraw works but forfeits rewards.
            </p>
          )}
          {p.usesPermit && p.canStake && (
            <p className="text-xs -mt-3" style={{ color: "var(--color-text-muted)" }}>
              You'll sign a permit (free) instead of sending a separate approval transaction.
            </p>
          )}
          {user.walletBalance === 0n && (
            <p className="text-xs -mt-3" style={{ color: "var(--color-text-muted)" }}>
              No {pool.symbol} in your wallet: get some from the <Link to="/faucet" className="underline">faucet</Link>.
            </p>
          )}

          {/* Withdraw */}
          <div className="flex gap-2 items-end">
            <AmountInput
              label="Withdraw"
              value={p.withdrawAmount}
              onChange={p.setWithdrawAmount}
              onMax={p.setMaxWithdraw}
              hint={`Staked: ${formatToken(user.staked)}`}
              error={p.withdrawError}
              placeholder="0.0"
            />
            <button
              onClick={p.withdraw}
              disabled={p.busy || !p.canWithdraw}
              className="ghost-btn px-5 py-2.5 text-sm font-semibold whitespace-nowrap self-end"
              style={{ borderRadius: "8px", marginBottom: p.withdrawError ? "1.25rem" : 0 }}
            >
              Withdraw
            </button>
          </div>

          {/* Emergency withdraw: two-step confirm instead of window.confirm */}
          {user.staked > 0n && (
            <div className="flex flex-col gap-2">
              {confirmEmergency ? (
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      await p.emergencyWithdraw();
                      setConfirmEmergency(false);
                    }}
                    disabled={p.busy}
                    className="flex-1 py-2.5 text-sm font-semibold"
                    style={{ borderRadius: "8px", background: "var(--color-error)", color: "#fff" }}
                  >
                    Forfeit {formatToken(user.pending, 2)} RWD and withdraw
                  </button>
                  <button onClick={() => setConfirmEmergency(false)} className="ghost-btn px-4 text-sm" style={{ borderRadius: "8px" }}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmEmergency(true)}
                  disabled={p.busy}
                  className="text-xs self-start hover:underline"
                  style={{ color: "var(--color-error)" }}
                  title="Returns your principal only. Use if normal withdraw fails."
                >
                  Emergency withdraw (forfeits rewards)…
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PoolCardSkeleton() {
  return (
    <div className="glass-card p-6 flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <div className="skeleton w-10 h-10" />
        <div className="flex flex-col gap-2">
          <div className="skeleton h-5 w-28" />
          <div className="skeleton h-3 w-40" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="skeleton h-20" />
        <div className="skeleton h-20" />
      </div>
      <div className="skeleton h-10" />
    </div>
  );
}
