import { useEffect, useRef, useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { toast } from "sonner";
import { CHAIN, CHAIN_LABEL, addressUrl } from "../utils/contracts";
import { errorMessage } from "../hooks/useTx";

const shorten = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Wallet button with three states:
 *   disconnected → "Connect Wallet" (opens a picker when more than one wallet is installed)
 *   wrong chain  → "Switch to Sepolia"
 *   connected    → shortened address with a small menu (Etherscan, disconnect)
 * wagmi follows account and network changes made in the wallet, so nothing here listens to
 * `accountsChanged` / `chainChanged` manually.
 */
export function ConnectButton({ className = "" }: { className?: string }) {
  const { address, isConnected, chainId } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close the menu on outside click
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  // EIP-6963 lists each installed wallet by name; hide the generic "Injected" entry when we have them.
  const wallets = connectors.length > 1 ? connectors.filter((c) => c.id !== "injected") : connectors;

  const connectWith = (connector: (typeof connectors)[number]) => {
    setOpen(false);
    connect.mutate(
      { connector, chainId: CHAIN.id },
      {
        onError: (err) => {
          const msg = errorMessage(err);
          if (/provider not found/i.test(msg)) {
            toast.error("No browser wallet found", {
              action: { label: "Get MetaMask", onClick: () => window.open("https://metamask.io/download/", "_blank") },
            });
          } else {
            toast.error(msg);
          }
        },
      },
    );
  };

  if (!isConnected || !address) {
    return (
      <div className="relative" ref={ref}>
        <button
          onClick={() => (wallets.length > 1 ? setOpen((o) => !o) : connectWith(wallets[0]))}
          disabled={connect.isPending}
          className={`neo-btn px-5 py-2 text-sm font-semibold ${className}`}
          style={{ borderRadius: "6px" }}
        >
          {connect.isPending ? "Connecting…" : "Connect Wallet"}
        </button>
        {open && (
          <div className="dropdown-menu">
            {wallets.map((c) => (
              <button key={c.uid} onClick={() => connectWith(c)} className="dropdown-item">
                {c.icon && <img src={c.icon} alt="" className="w-5 h-5" />}
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (chainId !== CHAIN.id) {
    return (
      <button
        onClick={() => switchChain.mutate({ chainId: CHAIN.id }, { onError: (e) => toast.error(errorMessage(e)) })}
        className={`px-4 py-2 text-sm font-semibold ${className}`}
        style={{ borderRadius: "6px", color: "var(--color-error)", background: "var(--color-error-bg)", border: "1px solid var(--color-error)" }}
      >
        Switch to {CHAIN_LABEL}
      </button>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="px-3.5 py-1.5 text-xs"
        style={{
          background: "var(--color-surface)",
          border: "1px solid var(--color-surface-border)",
          borderRadius: "6px",
          color: "var(--color-text-primary)",
          fontFamily: "var(--font-mono)",
        }}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {shorten(address)} ▾
      </button>
      {open && (
        <div className="dropdown-menu" role="menu">
          {addressUrl(address) && (
            <a href={addressUrl(address)!} target="_blank" rel="noopener noreferrer" className="dropdown-item">
              View on explorer ↗
            </a>
          )}
          <button
            onClick={() => {
              navigator.clipboard.writeText(address);
              toast.success("Address copied");
              setOpen(false);
            }}
            className="dropdown-item"
          >
            Copy address
          </button>
          <button
            onClick={() => {
              disconnect.mutate();
              setOpen(false);
            }}
            className="dropdown-item"
            style={{ color: "var(--color-error)" }}
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
