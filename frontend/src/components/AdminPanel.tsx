import { useState } from "react";
import { useConnection } from "wagmi";
import { isAddress, type Address } from "viem";
import { useProtocolData } from "../hooks/useProtocolData";
import { useTx } from "../hooks/useTx";
import { CHAIN, CHAIN_LABEL, REWARD_TOKEN_ADDRESS, chefContract } from "../utils/contracts";
import { ConnectButton } from "./ConnectButton";

const isUint = (v: string) => /^\d+$/.test(v.trim());

export function AdminPanel() {
  const { isConnected, chainId } = useConnection();
  const { isOwner, owner, pools, totalAllocPoint, isLoading } = useProtocolData();
  const { send, busy } = useTx();

  const [addAlloc, setAddAlloc] = useState("");
  const [addToken, setAddToken] = useState("");
  const [setPid, setSetPid] = useState("");
  const [setAlloc, setSetAlloc] = useState("");

  // Client-side checks. v1 of the contract does not enforce these on-chain (see SECURITY.md),
  // so the UI stops the owner from making those mistakes.
  const addTokenLower = addToken.trim().toLowerCase();
  const addError = !addToken
    ? null
    : !isAddress(addToken.trim())
      ? "Not a valid address"
      : addTokenLower === REWARD_TOKEN_ADDRESS.toLowerCase()
        ? "The reward token can't be a staking token"
        : pools.some((p) => p.address.toLowerCase() === addTokenLower)
          ? "A pool for this token already exists"
          : null;
  const setPidError = setPid && (!isUint(setPid) || Number(setPid) >= pools.length) ? `PID must be 0–${pools.length - 1}` : null;
  const setAllocZeroWarning =
    setPid && setAlloc === "0" && !setPidError && totalAllocPoint === pools[Number(setPid)]?.allocPoint
      ? "This sets total allocation to 0. The deployed v1 contract then reverts every deposit/withdraw (division by zero, fixed in the repo source). Don't do this on the live contract."
      : null;

  if (!isConnected || chainId !== CHAIN.id) {
    return (
      <div className="text-center py-16 glass-card flex flex-col items-center gap-4">
        <p className="text-lg" style={{ color: "var(--color-text-muted)" }}>
          Connect the owner wallet on {CHAIN_LABEL} to access the Admin Panel.
        </p>
        <ConnectButton />
      </div>
    );
  }

  if (isLoading) return <div className="skeleton h-64" />;

  if (!isOwner) {
    return (
      <div className="text-center py-16 glass-card">
        <p className="text-lg font-bold" style={{ color: "var(--color-error)" }}>
          Access denied
        </p>
        <p className="mt-2 text-sm" style={{ color: "var(--color-text-muted)" }}>
          Only the contract owner ({owner ? `${owner.slice(0, 6)}…${owner.slice(-4)}` : "…"}) can manage pools.
        </p>
      </div>
    );
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addError || !isUint(addAlloc)) return;
    const ok = await send(
      { ...chefContract, functionName: "add", args: [BigInt(addAlloc), addToken.trim() as Address] },
      { pending: "Adding pool…", success: "Pool added" },
    );
    if (ok) {
      setAddAlloc("");
      setAddToken("");
    }
  };

  const handleSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setPidError || !isUint(setPid) || !isUint(setAlloc)) return;
    const ok = await send(
      { ...chefContract, functionName: "set", args: [BigInt(setPid), BigInt(setAlloc)] },
      { pending: "Updating allocation…", success: `Pool ${setPid} updated` },
    );
    if (ok) {
      setSetPid("");
      setSetAlloc("");
    }
  };

  const label = "text-xs font-semibold uppercase tracking-wider";

  return (
    <div>
      <div className="mb-8">
        <h1 className="scanline-title text-4xl md:text-5xl mb-3">Admin Panel</h1>
        <p className="text-lg font-bold" style={{ color: "#000000" }}>
          Manage staking pools and reward allocations.
        </p>
      </div>

      {/* Current pools */}
      <div className="glass-card p-6 mb-8 overflow-x-auto">
        <h2 className="text-xl font-bold mb-4">Current pools</h2>
        <table className="w-full text-sm tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
          <thead>
            <tr style={{ color: "var(--color-text-muted)" }} className="text-left">
              <th className="py-1 pr-4">PID</th>
              <th className="py-1 pr-4">Token</th>
              <th className="py-1 pr-4 text-right">allocPoint</th>
              <th className="py-1 text-right">Share</th>
            </tr>
          </thead>
          <tbody>
            {pools.map((p) => (
              <tr key={p.pid} style={{ borderTop: "1px solid var(--color-surface-border)" }}>
                <td className="py-2 pr-4">{p.pid}</td>
                <td className="py-2 pr-4">{p.symbol}</td>
                <td className="py-2 pr-4 text-right">{p.allocPoint.toString()}</td>
                <td className="py-2 text-right">{p.sharePct.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Add Pool */}
        <form onSubmit={handleAdd} className="glass-card p-6 flex flex-col gap-4">
          <h2 className="text-xl font-bold">Add new pool</h2>
          <label className="flex flex-col gap-1">
            <span className={label} style={{ color: "var(--color-text-muted)" }}>Allocation points</span>
            <input inputMode="numeric" required value={addAlloc} onChange={(e) => setAddAlloc(e.target.value)} placeholder="e.g. 100" className="input-field" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label} style={{ color: "var(--color-text-muted)" }}>Staking token address</span>
            <input required value={addToken} onChange={(e) => setAddToken(e.target.value)} placeholder="0x…" className="input-field" />
            {addError && <span className="field-error">{addError}</span>}
          </label>
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Fee-on-transfer and rebasing tokens are unsupported (see SECURITY.md).
          </p>
          <button type="submit" disabled={busy || !!addError || !isUint(addAlloc)} className="neo-btn mt-2 px-5 py-3 text-sm font-semibold">
            Add pool
          </button>
        </form>

        {/* Set Pool */}
        <form onSubmit={handleSet} className="glass-card p-6 flex flex-col gap-4">
          <h2 className="text-xl font-bold">Update pool allocation</h2>
          <label className="flex flex-col gap-1">
            <span className={label} style={{ color: "var(--color-text-muted)" }}>Pool ID</span>
            <input inputMode="numeric" required value={setPid} onChange={(e) => setSetPid(e.target.value)} placeholder="e.g. 0" className="input-field" />
            {setPidError && <span className="field-error">{setPidError}</span>}
          </label>
          <label className="flex flex-col gap-1">
            <span className={label} style={{ color: "var(--color-text-muted)" }}>New allocation points</span>
            <input inputMode="numeric" required value={setAlloc} onChange={(e) => setSetAlloc(e.target.value)} placeholder="e.g. 50" className="input-field" />
            {setAllocZeroWarning && <span className="text-xs" style={{ color: "var(--color-warning)" }}>{setAllocZeroWarning}</span>}
          </label>
          <button type="submit" disabled={busy || !!setPidError || !isUint(setPid) || !isUint(setAlloc)} className="neo-btn mt-2 px-5 py-3 text-sm font-semibold">
            Set allocation
          </button>
        </form>
      </div>
    </div>
  );
}
