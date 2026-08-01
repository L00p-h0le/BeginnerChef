import { BrowserProvider } from "ethers";
import { TokenIcon } from "./TokenIcon";
import { usePool } from "../hooks/usePool";

interface PoolCardProps {
  provider: BrowserProvider | null;
  pid: number;
  address: string;
  symbol: string;
  totalAllocPoint: number;
}

export function PoolCard({ provider, pid, address, symbol, totalAllocPoint }: PoolCardProps) {
  const {
    stakeAmount,
    setStakeAmount,
    withdrawAmount,
    setWithdrawAmount,
    staked,
    pending,
    balance,
    poolShare,
    loading,
    needsApproval,
    handleApprove,
    handleStake,
    handleWithdraw,
    handleClaim,
    handleEmergencyWithdraw
  } = usePool({ provider, pid, address, totalAllocPoint, symbol });

  return (
    <div className="glass-card p-6 flex flex-col gap-5 relative">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-3">
          <TokenIcon symbol={symbol} className="w-10 h-10 shrink-0" />
          <div>
            <h3
              className="text-lg"
              style={{
                fontFamily: "var(--font-display)",
                color: "var(--color-text-primary)",
              }}
            >
              {symbol} Pool
            </h3>
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Earn RWD</p>
          </div>
        </div>
        <div className="flex gap-2">
          <span
            className="pill-badge"
            style={{
              background: "var(--color-accent-yellow)",
              color: "var(--color-accent-yellow-text)",
            }}
          >
            {poolShare}% Share
          </span>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3">
        <div
          className="p-4"
          style={{
            background: "var(--color-surface-high)",
            border: "1px solid var(--color-surface-border)",
            borderRadius: "8px",
          }}
        >
          <p
            className="text-xs font-medium uppercase tracking-wider mb-1"
            style={{ color: "var(--color-text-muted)" }}
          >
            Your Stake
          </p>
          <p
            className="text-xl font-bold tabular-nums"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            {Number(staked).toFixed(4)}{" "}
            <span
              className="text-sm font-normal"
              style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-body)" }}
            >
              {symbol}
            </span>
          </p>
        </div>
        <div
          className="p-4"
          style={{
            background: "var(--color-surface-high)",
            border: "1px solid var(--color-surface-border)",
            borderRadius: "8px",
          }}
        >
          <p
            className="text-xs font-medium uppercase tracking-wider mb-1"
            style={{ color: "var(--color-text-muted)" }}
          >
            Claimable
          </p>
          <p
            className="text-xl font-bold tabular-nums"
            style={{
              color: "var(--color-accent-green-text)",
              fontFamily: "var(--font-mono)",
            }}
          >
            {Number(pending).toFixed(4)}{" "}
            <span
              className="text-sm font-normal"
              style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-body)" }}
            >
              RWD
            </span>
          </p>
          <button
            onClick={handleClaim}
            disabled={loading || Number(pending) === 0}
            className="text-xs mt-2 font-medium transition-colors"
            style={{
              color: Number(pending) > 0 ? "var(--color-accent-green-text)" : "var(--color-text-muted)",
            }}
          >
            Claim Rewards
          </button>
        </div>
      </div>

      {/* Stake Input */}
      <div className="flex flex-col gap-2">
        <div className="flex justify-between items-center">
          <label
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-text-muted)" }}
          >
            Stake
          </label>
          <span
            className="text-xs tabular-nums"
            style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}
          >
            Balance: {Number(balance).toFixed(4)} {symbol}
          </span>
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 flex items-center">
            <input
              type="number"
              min="0"
              placeholder="Amount to stake"
              value={stakeAmount}
              onChange={(e) => {
                const val = e.target.value;
                if (Number(val) >= 0 || val === "") setStakeAmount(val);
              }}
              className="input-field w-full pr-14"
            />
            <button
              onClick={() => setStakeAmount(balance)}
              className="absolute right-3 text-xs font-semibold hover:opacity-80 transition-opacity"
              style={{
                color: "var(--color-text-muted)",
              }}
              title="Use max balance"
            >
              Max
            </button>
          </div>
          {needsApproval ? (
            <button
              onClick={handleApprove}
              disabled={loading}
              className="ghost-btn px-5 text-sm font-semibold whitespace-nowrap"
              style={{ borderRadius: "8px" }}
            >
              Approve
            </button>
          ) : (
            <button
              onClick={handleStake}
              disabled={loading || !stakeAmount || Number(stakeAmount) <= 0}
              className="neo-btn px-5 text-sm font-semibold whitespace-nowrap"
              style={{ borderRadius: "8px" }}
            >
              Stake
            </button>
          )}
        </div>
      </div>

      {/* Withdraw Input */}
      <div className="flex flex-col gap-2">
        <div className="flex justify-between items-center">
          <label
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-text-muted)" }}
          >
            Withdraw
          </label>
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 flex items-center">
            <input
              type="number"
              min="0"
              placeholder="Amount to withdraw"
              value={withdrawAmount}
              onChange={(e) => {
                const val = e.target.value;
                if (Number(val) >= 0 || val === "") setWithdrawAmount(val);
              }}
              className="input-field w-full pr-14"
            />
            <button
              onClick={() => setWithdrawAmount(staked)}
              className="absolute right-3 text-xs font-semibold hover:opacity-80 transition-opacity"
              style={{
                color: "var(--color-text-muted)",
              }}
              title="Withdraw all staked"
            >
              Max
            </button>
          </div>
          <button
            onClick={handleWithdraw}
            disabled={loading || !withdrawAmount || Number(withdrawAmount) <= 0}
            className="ghost-btn px-5 text-sm font-semibold whitespace-nowrap"
            style={{ borderRadius: "8px" }}
          >
            Withdraw
          </button>
        </div>
        {Number(staked) > 0 && (
          <button
            onClick={handleEmergencyWithdraw}
            disabled={loading}
            className="neo-btn w-full mt-3 py-2.5 text-sm font-semibold flex items-center justify-center gap-2"
            style={{ borderRadius: "8px" }}
            title="Use this if normal withdraw fails. You will forfeit your pending rewards."
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            Emergency Withdraw (Forfeit Rewards)
          </button>
        )}
      </div>

    </div>
  );
}
