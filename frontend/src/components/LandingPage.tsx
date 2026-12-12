import { lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { formatUnits } from "viem";
import { useProtocolData } from "../hooks/useProtocolData";
import { useScrollReveal } from "../hooks/useScrollReveal";
import { formatApr, formatUsd } from "../utils/apr";

// three.js is ~600 KB: load it in its own chunk, only for the landing page, after first paint.
const TokenShader = lazy(() => import("./TokenShader").then((m) => ({ default: m.TokenShader })));

export function LandingPage() {
  const setRef = useScrollReveal();
  const navigate = useNavigate();
  const { globalTvlUsd, rewardPerSecond, pools, isLoading } = useProtocolData();
  const bestApr = pools.reduce<number | null>((m, p) => (p.apr !== null && (m === null || p.apr > m) ? p.apr : m), null);

  const stats = [
    { label: "Total value locked", value: formatUsd(globalTvlUsd) },
    { label: "Emission", value: `${Number(formatUnits(rewardPerSecond, 18))} RWD/s` },
    { label: "Pools", value: String(pools.length) },
    { label: "Top APR", value: formatApr(bestApr) },
  ];

  return (
    <div className="overflow-x-hidden w-full max-w-full">
      {/* ── Hero: Full VH ── */}
      <section
        ref={setRef(0)}
        className="scroll-entry min-h-[calc(100vh-6rem)] flex items-center"
        style={{ padding: "0 clamp(1.5rem, 4vw, 3rem)" }}
      >
        <div className="w-full">
          <div className="grid grid-cols-1 md:grid-cols-2">
            <div className="py-10 md:py-16 md:pr-16 flex flex-col justify-center relative z-10">
              <h1
                className="scanline-title mb-6 relative"
                style={{
                  fontSize: "clamp(3rem, 9vw, 6.5rem)",
                  whiteSpace: "nowrap",
                  zIndex: 50,
                  width: "200%", // the gradient is clipped to the text, so the box must cover the overflowing title
                  backgroundImage:
                    "repeating-linear-gradient(0deg, #0f766e, #0f766e 3px, var(--color-bg) 3px, var(--color-bg) 4.5px)",
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
              >
                MASTER DEFI
                <br />
                FARMING
              </h1>
              <p className="text-lg mb-10" style={{ color: "var(--color-text-muted)", maxWidth: "600px" }}>
                A MasterChef-style multi-pool staking protocol on Sepolia. Stake test tokens, earn RWD every second,
                withdraw any time. Built and tested end-to-end with Foundry.
              </p>

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => navigate("/dashboard")}
                  className="neo-btn px-8 py-3.5 text-sm font-semibold"
                  style={{ borderRadius: "6px" }}
                >
                  Launch App
                </button>
                <a
                  href="https://github.com/L00p-h0le/BeginnerChef"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ghost-btn px-6 py-3.5 text-sm font-semibold"
                  style={{ borderRadius: "6px" }}
                >
                  View source ↗
                </a>
              </div>

              {/* Live protocol stats, read without a wallet */}
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-12 max-w-[640px]">
                {stats.map((s) => (
                  <div key={s.label}>
                    <dt className="text-xs uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
                      {s.label}
                    </dt>
                    <dd className="text-lg font-bold tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
                      {isLoading ? <span className="skeleton inline-block h-6 w-20 align-middle" /> : s.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Right: 3D Token Shader */}
            <div
              className="hidden md:flex items-center justify-center relative"
              style={{ width: "100%", height: "550px", transform: "translateY(-40px)" }}
            >
              <Suspense fallback={null}>
                <TokenShader />
              </Suspense>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
