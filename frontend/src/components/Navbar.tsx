import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useConnection } from "wagmi";
import { useProtocolData } from "../hooks/useProtocolData";
import { formatToken } from "../utils/apr";
import { CHAIN, CHAIN_LABEL } from "../utils/contracts";
import { ConnectButton } from "./ConnectButton";
import GooeyNav from "./GooeyNav";

const BASE_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/history", label: "History" },
  { href: "/faucet", label: "Faucet" },
];

// Scrolled less than TOP_ZONE px, the bar always shows. A pointer within REVEAL_ZONE px of the top reveals it.
const TOP_ZONE = 80;
const REVEAL_ZONE = 96;

const DESKTOP_QUERY = "(min-width: 768px)";
const subscribeDesktop = (onChange: () => void) => {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};
const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

/**
 * Hides the bar while scrolling down. It comes back when the pointer moves to the top of the screen,
 * when scrolling up (the only way back on touch screens), near the top of the page, or when keyboard
 * focus enters it.
 */
function useAutoHide(header: React.RefObject<HTMLElement | null>) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const el = header.current;
    const focusInside = () => !!el?.contains(document.activeElement);
    let lastY = window.scrollY;
    let pointerAtTop = false;
    let frame = 0;

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        if (y < TOP_ZONE) setHidden(false);
        else if (y > lastY + 4 && !pointerAtTop && !focusInside()) setHidden(true);
        else if (y < lastY - 4) setHidden(false);
        lastY = y;
      });
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const atTop = e.clientY < REVEAL_ZONE;
      if (atTop) setHidden(false);
      // Revealed by hovering: tuck it away again once the pointer leaves (unless near the top of the page).
      else if (pointerAtTop && window.scrollY >= TOP_ZONE && !focusInside()) setHidden(true);
      pointerAtTop = atTop;
    };
    const onFocusIn = () => setHidden(false);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    el?.addEventListener("focusin", onFocusIn);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      el?.removeEventListener("focusin", onFocusIn);
    };
  }, [header]);

  return hidden;
}

export function Navbar() {
  const { isConnected, chainId } = useConnection();
  const { user, isOwner } = useProtocolData();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const header = useRef<HTMLElement>(null);
  const hidden = useAutoHide(header);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, () => true);

  // The admin link only appears for the contract owner (the page itself also checks).
  const items = isOwner ? [...BASE_ITEMS, { href: "/admin", label: "Admin" }] : BASE_ITEMS;
  const active = items.findIndex((i) => pathname.startsWith(i.href)); // -1 (no pill) on the landing page
  const onRightChain = !isConnected || chainId === CHAIN.id;
  const isLanding = pathname === "/";

  // GooeyNav renders real links, so ctrl/middle-click still opens a new tab; plain clicks go through
  // the router instead of reloading the page.
  const plainClick = useRef(false);
  const routeLinkClicks = (e: MouseEvent) => {
    const link = (e.target as Element).closest("a[href]");
    plainClick.current = !!link && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
    if (plainClick.current) e.preventDefault();
  };

  const pages = (
    <nav aria-label="Main" onClickCapture={routeLinkClicks} className="nav-pill p-1">
      <GooeyNav
        items={items}
        activeIndex={active}
        onChange={(_, item) => {
          if (plainClick.current && item.href) navigate(item.href);
        }}
        theme="light"
        color="#3a1fff"
        size={desktop ? "md" : "sm"}
        frame={false}
        particleCount={12}
        spread={40}
        style={{ "--gn-ink": "var(--color-ink)", "--gn-muted": "var(--color-text-muted)" } as CSSProperties}
      />
    </nav>
  );

  return (
    // Floating pills: logo · pages · network & wallet. Over the landing hero the bar is fixed (the hero
    // sits underneath it); elsewhere it sticks to the top of the page.
    <header
      ref={header}
      data-hidden={hidden || undefined}
      className={`site-nav ${isLanding ? "fixed" : "sticky"} top-0 inset-x-0 z-50 px-4 pt-4 pointer-events-none`}
    >
      <div className="relative flex items-center justify-between gap-3">
        <NavLink to="/" className="nav-pill px-5 py-2.5 flex items-center shrink-0">
          <span
            className="text-lg font-bold tracking-tight"
            style={{ fontFamily: "var(--font-body)", color: "var(--color-text-primary)" }}
          >
            Beginner<span style={{ color: "var(--color-accent)" }}>Chef</span>
          </span>
        </NavLink>

        {desktop && <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">{pages}</div>}

        {/* Network, balance, wallet */}
        <div className="nav-pill flex items-center gap-2 sm:gap-3 p-1.5">
          {onRightChain && (
            <span className="nav-chip hidden lg:inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5">
              <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: "var(--color-warning)" }} />
              {CHAIN_LABEL}
            </span>
          )}

          {user && onRightChain && (
            <span
              className="nav-chip text-xs font-bold px-3 py-1.5 hidden sm:inline-block"
              style={{
                color: "var(--color-accent-green-text)",
                background: "var(--color-accent-green)",
                fontFamily: "var(--font-mono)",
              }}
            >
              {formatToken(user.rwdBalance, 2)} RWD
            </span>
          )}

          <ConnectButton />
        </div>
      </div>

      {!desktop && <div className="mt-2 flex justify-center">{pages}</div>}
    </header>
  );
}
