import { useState } from "react";
import { useConnection } from "wagmi";
import { parseUnits, type Address } from "viem";
import { useProtocolData } from "../hooks/useProtocolData";
import { useTx } from "../hooks/useTx";
import { formatToken } from "../utils/apr";
import { CHAIN, CHAIN_LABEL, REWARD_TOKEN_ADDRESS, tokenContract } from "../utils/contracts";
import { ConnectButton } from "./ConnectButton";
import { TokenIcon } from "./TokenIcon";

const MINT_AMOUNT = "1000";

export function FaucetPage() {
  const { address, isConnected, chainId } = useConnection();
  const { pools, user } = useProtocolData();
  const { send } = useTx();
  const [minting, setMinting] = useState<Address | null>(null);

  const tokens = [
    ...pools.map((p) => ({ address: p.address, symbol: p.symbol, label: `${p.symbol} Token`, balance: p.user?.walletBalance })),
    { address: REWARD_TOKEN_ADDRESS, symbol: "RWD", label: "Reward Token", balance: user?.rwdBalance },
  ];
  const ready = isConnected && address && chainId === CHAIN.id;

  const mint = async (token: Address, symbol: string) => {
    if (!address) return;
    setMinting(token);
    // The mock tokens expose an unrestricted mint(): fine for a testnet faucet, never for real tokens.
    await send(
      { ...tokenContract(token), functionName: "mint", args: [address, parseUnits(MINT_AMOUNT, 18)] },
      { pending: `Minting ${MINT_AMOUNT} ${symbol}…`, success: `Minted ${MINT_AMOUNT} ${symbol}` },
    );
    setMinting(null);
  };

  return (
    <div>
      <div className="mb-8">
        <h1 className="scanline-title text-4xl sm:text-5xl md:text-6xl mb-3">Faucet</h1>
        <p className="text-lg font-bold" style={{ color: "#000000" }}>
          Mint free test tokens to try staking on {CHAIN_LABEL}.
        </p>
        <p className="text-sm mt-2" style={{ color: "var(--color-text-muted)" }}>
          You'll also need a little Sepolia ETH for gas. Any public Sepolia faucet works.
        </p>
      </div>

      {!ready ? (
        <div
          className="text-center py-16 flex flex-col items-center gap-4"
          style={{ borderRadius: "12px", border: "1px dashed var(--color-surface-border)", background: "var(--color-surface)" }}
        >
          <p style={{ color: "var(--color-text-muted)", fontSize: "1.125rem" }}>
            {isConnected ? `Switch to ${CHAIN_LABEL} to mint test tokens.` : "Connect your wallet to mint test tokens."}
          </p>
          <ConnectButton />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {tokens.map((t) => (
            <div key={t.address} className="glass-card flex flex-col gap-4 p-6">
              <div className="flex items-center gap-3">
                <TokenIcon symbol={t.symbol} className="w-10 h-10 shrink-0" />
                <div>
                  <h3 className="font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    {t.label}
                  </h3>
                  <p className="text-xs tabular-nums" style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}>
                    Balance: {t.balance !== undefined ? formatToken(t.balance, 2) : "…"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => mint(t.address, t.symbol)}
                disabled={minting !== null}
                className="neo-btn px-4 py-2.5 text-sm font-semibold w-full"
                style={{ borderRadius: "8px", opacity: minting === t.address ? 0.7 : undefined }}
              >
                {minting === t.address ? "Minting…" : `Mint ${MINT_AMOUNT} ${t.symbol}`}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
