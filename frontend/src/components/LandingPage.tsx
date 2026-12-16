import { lazy, Suspense, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatUnits } from "viem";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { useProtocolData } from "../hooks/useProtocolData";
import { formatApr, formatUsd } from "../utils/apr";

gsap.registerPlugin(ScrollTrigger, useGSAP);

import type { HeroToken } from "./hero/ThreeCoin";

const REPO_URL = "https://github.com/L00p-h0le/BeginnerChef";
const MOTION_OK = "(prefers-reduced-motion: no-preference)";
// Must match the `.feature-page` sticky media query in index.css: only there do pages stack.
const STACKED = "(min-width: 768px) and (min-height: 640px)";

// Deployed split (allocPoint 100/75/50/25), shown until on-chain data arrives.
const FALLBACK_POOLS = [
  { symbol: "mETH", sharePct: 40, apr: null },
  { symbol: "mUSDC", sharePct: 30, apr: null },
  { symbol: "mBTC", sharePct: 20, apr: null },
  { symbol: "mSOL", sharePct: 10, apr: null },
];

const LOCK_TIERS = [
  { label: "Flexible", boost: 1, text: "1.0×" },
  { label: "30 days", boost: 1.25, text: "1.25×" },
  { label: "90 days", boost: 1.5, text: "1.5×" },
];

const TEST_STATS = [
  { value: 50, suffix: "", label: "unit & fuzz tests" },
  { value: 5, suffix: "", label: "invariants, ~9k calls each" },
  { value: 100, suffix: "%", label: "line & branch coverage" },
  { value: 35, suffix: "", label: "Slither results triaged" },
];

// Illustrative rows in the History page's style (the real page reads the subgraph or chain logs).
const SAMPLE_ACTIVITY = [
  { action: "Staked", detail: "100 mETH", tag: "90d · 1.5×" },
  { action: "Claimed", detail: "12.48 RWD", tag: "harvest" },
  { action: "Staked", detail: "2,500 mUSDC", tag: "flexible" },
  { action: "Withdrew", detail: "10 mBTC", tag: "lock ended" },
];

const mono = { fontFamily: "var(--font-mono)" } as const;

const HERO_BG = "#000000";

// three.js is the biggest dependency on the site, so the coin loads in its own chunk after the copy.
const ThreeCoin = lazy(() => import("./hero/ThreeCoin"));

// Hero coin switcher (order shown left to right).
const HERO_TOKENS: { id: HeroToken; name: string }[] = [
  { id: "ETH", name: "Ethereum" },
  { id: "SOL", name: "Solana" },
  { id: "BTC", name: "Bitcoin" },
  { id: "USDC", name: "USD Coin" },
];

export function LandingPage() {
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const coinLayer = useRef<HTMLDivElement>(null);
  const [token, setToken] = useState<HeroToken>("ETH");

  // Swap the coin behind a short fade (instant with reduced motion).
  const showToken = (next: HeroToken) => {
    if (next === token) return;
    const layer = coinLayer.current;
    if (!layer || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setToken(next);
      return;
    }
    gsap.killTweensOf(layer);
    gsap.to(layer, {
      autoAlpha: 0,
      duration: 0.12,
      ease: "power1.in",
      onComplete: () => {
        setToken(next);
        gsap.to(layer, { autoAlpha: 1, duration: 0.25, ease: "power1.out" });
      },
    });
  };
  const { globalTvlUsd, rewardPerSecond, pools, isLoading } = useProtocolData();
  const bestApr = pools.reduce<number | null>((m, p) => (p.apr !== null && (m === null || p.apr > m) ? p.apr : m), null);
  const emission = Number(formatUnits(rewardPerSecond, 18));
  const poolRows: { symbol: string; sharePct: number; apr: number | null }[] = pools.length ? pools : FALLBACK_POOLS;

  const liveStats = [
    { label: "TVL", value: formatUsd(globalTvlUsd) },
    { label: "Emission", value: `${emission} RWD/s` },
    { label: "Top APR", value: formatApr(bestApr) },
  ];

  const pages = [
    {
      title: "Weighted multi-pool emissions",
      body: "One RWD stream, split across every pool by allocation points. Rewards accrue each second with MasterChef reward-debt accounting, so nothing loops over stakers.",
      stat: `${poolRows.length} pools · ${emission || 0.2} RWD/s`,
      visual: (
        <div className="w-full">
          <dl className="grid grid-cols-3 gap-4 mb-10">
            {liveStats.map((s) => (
              <div key={s.label}>
                <dt className="text-xs uppercase tracking-wider mb-1" style={{ color: "var(--color-text-muted)" }}>
                  {s.label}
                </dt>
                <dd className="text-xl sm:text-2xl font-semibold tabular-nums" style={mono}>
                  {isLoading ? <span className="skeleton inline-block h-7 w-20 align-middle" /> : s.value}
                </dd>
              </div>
            ))}
          </dl>
          <ul className="flex flex-col gap-5">
            {poolRows.map((p) => (
              <li key={p.symbol}>
                <div className="flex justify-between text-sm mb-2">
                  <span className="font-semibold">{p.symbol}</span>
                  <span className="tabular-nums" style={{ ...mono, color: "var(--color-text-muted)" }}>
                    {p.sharePct.toFixed(0)}% · APR {formatApr(p.apr)}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full overflow-hidden" style={{ background: "var(--color-surface-hover)" }}>
                  <div
                    data-bar-x
                    className="h-full rounded-full"
                    style={{ width: `${p.sharePct}%`, background: "var(--color-accent)" }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    {
      title: "Lock for a boost",
      body: "Commit a stake for 30 or 90 days and it earns on boosted shares. Locks can only be extended, and once one expires anyone can kick it back to 1×.",
      stat: "30d → 1.25× · 90d → 1.5×",
      visual: (
        <div className="w-full flex items-end gap-4 sm:gap-6 h-[260px] sm:h-[340px]" aria-hidden="true">
          {LOCK_TIERS.map((t, i) => (
            <div key={t.label} className="flex-1 flex flex-col justify-end h-full">
              <span
                className="text-2xl sm:text-3xl font-semibold mb-3 tabular-nums"
                style={{ color: i === 2 ? "var(--color-accent)" : "var(--color-ink)" }}
              >
                {t.text}
              </span>
              <div
                data-bar-y
                className="w-full rounded-t-2xl"
                style={{
                  height: `${(t.boost / 1.5) * 72}%`,
                  background: i === 2 ? "var(--color-accent)" : i === 1 ? "var(--color-accent-soft)" : "transparent",
                  border: i === 2 ? "none" : `1.5px solid ${i === 1 ? "var(--color-accent)" : "var(--color-ink)"}`,
                  borderBottom: "none",
                }}
              />
              <span className="mt-3 text-sm" style={{ ...mono, color: "var(--color-text-muted)" }}>
                {t.label}
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      title: "Tested like it holds real money",
      body: "Unit, fuzz and handler-based invariant tests in Foundry check that rewards are conserved and stakes always add up. Every Slither finding is triaged in SECURITY.md.",
      stat: "forge test · forge coverage · slither",
      visual: (
        <dl className="w-full grid grid-cols-2 gap-x-6 gap-y-10">
          {TEST_STATS.map((s) => (
            <div key={s.label} className="pt-4 flex flex-col-reverse" style={{ borderTop: "1px solid var(--color-ink)" }}>
              <dt className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                {s.label}
              </dt>
              <dd className="font-semibold tabular-nums leading-none mb-2" style={{ fontSize: "clamp(2.75rem, 6vw, 5rem)" }}>
                <span data-count={s.value}>{s.value}</span>
                {s.suffix}
              </dd>
            </div>
          ))}
        </dl>
      ),
    },
    {
      title: "Readable without a wallet",
      body: "Pools, APRs and TVL load straight from the chain the moment the page opens. History comes from a Graph subgraph, with an on-chain log fallback when it isn't deployed.",
      stat: "wagmi · viem · The Graph",
      visual: (
        <div className="w-full">
          <p className="text-xs uppercase tracking-wider mb-4" style={{ ...mono, color: "var(--color-text-muted)" }}>
            Activity feed · example
          </p>
          <ul
            className="rounded-2xl overflow-hidden"
            style={{ background: "var(--color-surface)", border: "1px solid var(--color-surface-border)" }}
          >
            {SAMPLE_ACTIVITY.map((a, i) => (
              <li
                key={i}
                data-row
                className="flex items-center justify-between gap-4 px-5 py-4 text-sm"
                style={{ borderTop: i ? "1px solid var(--color-surface-border)" : "none" }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: a.action === "Withdrew" ? "var(--color-ink)" : "var(--color-accent)" }}
                  />
                  <span className="font-semibold">{a.action}</span>
                  <span className="tabular-nums truncate" style={mono}>
                    {a.detail}
                  </span>
                </span>
                <span className="text-xs shrink-0" style={{ ...mono, color: "var(--color-text-muted)" }}>
                  {a.tag}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ),
    },
  ];

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        // Hero copy rises in on load, then drifts up and fades as the hero scrolls away.
        gsap.from("[data-hero-item]", { y: 32, autoAlpha: 0, duration: 1, ease: "power3.out", stagger: 0.1, delay: 0.15 });
        gsap.to("[data-hero-copy]", {
          y: -100,
          autoAlpha: 0,
          ease: "none",
          scrollTrigger: { trigger: "[data-hero]", start: "top top", end: "bottom top", scrub: true },
        });

        gsap.utils.toArray<HTMLElement>("[data-page]").forEach((page) => {
          // Each page's content rises in as it arrives, then its visual animates.
          const tl = gsap.timeline({ scrollTrigger: { trigger: page, start: "top 70%" } });
          tl.from(page.querySelectorAll("[data-reveal]"), {
            y: 48,
            autoAlpha: 0,
            duration: 0.9,
            ease: "power3.out",
            stagger: 0.08,
          });
          const barsX = page.querySelectorAll("[data-bar-x]");
          const barsY = page.querySelectorAll("[data-bar-y]");
          const rows = page.querySelectorAll("[data-row]");
          if (barsX.length)
            tl.from(barsX, { scaleX: 0, transformOrigin: "left center", duration: 0.9, ease: "power3.out", stagger: 0.08 }, "-=0.5");
          if (barsY.length)
            tl.from(barsY, { scaleY: 0, transformOrigin: "bottom center", duration: 0.9, ease: "power3.out", stagger: 0.12 }, "-=0.5");
          if (rows.length) tl.from(rows, { x: 24, autoAlpha: 0, duration: 0.6, ease: "power2.out", stagger: 0.08 }, "-=0.5");
          page.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
            const counter = { v: 0 };
            tl.to(
              counter,
              {
                v: Number(el.dataset.count),
                duration: 1.2,
                ease: "power2.out",
                onUpdate: () => {
                  el.textContent = String(Math.round(counter.v));
                },
              },
              "<",
            );
          });

        });
      });

      // Stacked pages: while the next page slides over one, that one recedes.
      mm.add(`${MOTION_OK} and ${STACKED}`, () => {
        const pageEls = gsap.utils.toArray<HTMLElement>("[data-page]");
        pageEls.slice(0, -1).forEach((page, i) => {
          gsap.to(page.querySelector("[data-page-inner]"), {
            scale: 0.94,
            autoAlpha: 0.35,
            ease: "none",
            scrollTrigger: { trigger: pageEls[i + 1], start: "top bottom", end: "top top", scrub: true },
          });
        });
      });

      // Progress rail (not motion: it only marks where you are, so it also runs with reduced motion).
      mm.add("(min-width: 768px)", () => {
        const dots = gsap.utils.toArray<HTMLElement>("[data-dot]");
        gsap.utils.toArray<HTMLElement>("[data-page]").forEach((page, i) => {
          ScrollTrigger.create({
            trigger: page,
            start: "top center",
            end: "bottom center",
            onToggle: (self) => {
              if (self.isActive) dots.forEach((d, j) => d.toggleAttribute("data-active", j === i));
            },
          });
        });
        // The rail is only shown while the feature pages are on screen.
        gsap.set("[data-rail]", { autoAlpha: 0 });
        ScrollTrigger.create({
          trigger: "[data-features]",
          start: "top center",
          end: "bottom center",
          onToggle: (self) => gsap.to("[data-rail]", { autoAlpha: self.isActive ? 1 : 0, duration: 0.2 }),
        });
      });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="w-full">
      {/* ── Hero: the coin fills the screen, a modest headline sits bottom-left ── */}
      <section
        data-hero
        className="relative h-[100svh] min-h-[600px] w-full overflow-hidden"
        style={{ background: HERO_BG }}
      >
        <div ref={coinLayer} className="absolute inset-0">
          <Suspense fallback={null}>
            <ThreeCoin token={token} />
          </Suspense>
        </div>
        <div
          className="absolute inset-0 pointer-events-none"
          aria-hidden="true"
          style={{ background: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.25) 30%, transparent 50%)" }}
        />

        {/* pointer-events-none lets drags pass through to the coin; the CTAs opt back in. */}
        <div
          data-hero-copy
          className="absolute left-6 right-6 bottom-28 sm:left-10 sm:bottom-12 max-w-xl pointer-events-none"
        >
          <h1
            data-hero-item
            className="text-white font-semibold tracking-tight mb-4"
            style={{ fontFamily: "var(--font-body)", fontSize: "clamp(2.25rem, 4.4vw, 4rem)", lineHeight: 1.05 }}
          >
            Stake once.
            <br />
            Earn every second.
          </h1>
          <p data-hero-item className="text-base sm:text-[1.0625rem] mb-7 max-w-md" style={{ color: "rgba(255,255,255,0.7)" }}>
            A MasterChef-style staking farm on Sepolia. Lock up to 90 days for a 1.5× reward boost.
          </p>
          <div data-hero-item className="flex flex-wrap gap-3 pointer-events-auto">
            <button onClick={() => navigate("/dashboard")} className="hero-btn-primary px-5 py-3 text-sm font-semibold">
              Launch App
              <span aria-hidden="true">›</span>
            </button>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hero-btn-ghost px-5 py-3 text-sm font-semibold"
            >
              View source
            </a>
          </div>
        </div>

        {/* Coin switcher */}
        <div
          role="radiogroup"
          aria-label="Token shown in the hero"
          className="token-switch absolute right-6 bottom-6 sm:right-8 sm:bottom-8 flex gap-1 p-1"
        >
          {HERO_TOKENS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={token === t.id}
              aria-label={`Show ${t.name}`}
              onClick={() => showToken(t.id)}
              className="token-switch-btn px-3.5 sm:px-4 py-1.5 text-xs"
            >
              {t.id}
            </button>
          ))}
        </div>
      </section>

      {/* ── Features: one page each; on wide screens each page slides over the last ── */}
      <section data-features aria-label="Features" className="relative">
        <ol
          data-rail
          aria-hidden="true"
          className="hidden md:flex fixed right-6 top-1/2 -translate-y-1/2 z-40 flex-col gap-3"
        >
          {pages.map((_, i) => (
            <li key={i} data-dot className="feature-dot" />
          ))}
        </ol>

        {pages.map((p, i) => (
          <article key={p.title} data-page className="feature-page w-full overflow-hidden">
            <div
              data-page-inner
              className="h-full max-w-[1200px] mx-auto px-6 sm:px-12 py-20 md:py-0 grid grid-cols-1 md:grid-cols-2 gap-12 md:gap-20 items-center"
            >
              <div>
                <p data-reveal className="text-sm mb-6 tabular-nums" style={{ ...mono, color: "var(--color-accent)" }}>
                  {String(i + 1).padStart(2, "0")} / {String(pages.length).padStart(2, "0")}
                </p>
                <h2
                  data-reveal
                  className="font-semibold tracking-tight mb-6"
                  style={{ fontSize: "clamp(2.25rem, 4.5vw, 4rem)", lineHeight: 1.04 }}
                >
                  {p.title}
                </h2>
                <p data-reveal className="text-base sm:text-lg mb-8 max-w-lg" style={{ color: "var(--color-text-secondary)" }}>
                  {p.body}
                </p>
                <p data-reveal className="text-xs uppercase tracking-wider" style={{ ...mono, color: "var(--color-text-muted)" }}>
                  {p.stat}
                </p>
              </div>
              <div data-reveal className="w-full">
                {p.visual}
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
