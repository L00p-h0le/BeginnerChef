import { NavLink, useLocation } from "react-router-dom";
import { useConnection } from "wagmi";
import { useProtocolData } from "../hooks/useProtocolData";
import { formatToken } from "../utils/apr";
import { CHAIN, CHAIN_LABEL } from "../utils/contracts";
import { ConnectButton } from "./ConnectButton";

const BASE_ITEMS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/history", label: "History" },
  { to: "/faucet", label: "Faucet" },
];

export function Navbar() {
  const { isConnected, chainId } = useConnection();
  const { user, isOwner } = useProtocolData();

  // The admin link only appears for the contract owner (the page itself also checks).
  const items = isOwner ? [...BASE_ITEMS, { to: "/admin", label: "Admin" }] : BASE_ITEMS;
  const onRightChain = !isConnected || chainId === CHAIN.id;
  const isLanding = useLocation().pathname === "/";

  return (
    <>
      {/* Three floating pills: logo · pages · network & wallet. Over the landing hero the bar is fixed
          (the hero sits underneath it); elsewhere it sticks to the top of the page. */}
      <header
        className={`${isLanding ? "fixed" : "sticky"} top-0 inset-x-0 z-50 px-4 pt-4 flex items-center justify-between gap-3 pointer-events-none`}
      >
        <NavLink to="/" className="nav-pill px-4 sm:px-5 py-2.5 flex items-center shrink-0">
          <span
            className="text-lg font-bold tracking-tight"
            style={{ fontFamily: "var(--font-body)", color: "var(--color-text-primary)" }}
          >
            Beginner<span style={{ color: "var(--color-accent)" }}>Chef</span>
          </span>
        </NavLink>

        {/* Pages */}
        <nav
          aria-label="Main"
          className="nav-pill hidden md:flex items-center gap-1 p-1.5 absolute left-1/2 -translate-x-1/2 top-4"
        >
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* Network, balance, wallet */}
        <div className="nav-pill flex items-center gap-2 sm:gap-3 p-1.5 pl-1.5 sm:pl-2">
          {onRightChain && (
            <span
              className="text-xs font-medium px-3 py-1.5 hidden lg:inline-flex items-center gap-1.5"
              style={{
                color: "var(--color-text-muted)",
                background: "var(--color-surface-high)",
                border: "1px solid var(--color-surface-border)",
                borderRadius: "6px",
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: "var(--color-warning)" }} />
              {CHAIN_LABEL}
            </span>
          )}

          {user && onRightChain && (
            <span
              className="text-xs font-bold px-3 py-1.5 hidden sm:inline-block"
              style={{
                color: "var(--color-accent-green-text)",
                background: "var(--color-accent-green)",
                borderRadius: "6px",
                fontFamily: "var(--font-mono)",
              }}
            >
              {formatToken(user.rwdBalance, 2)} RWD
            </span>
          )}

          <ConnectButton />
        </div>
      </header>

      {/* ── Mobile Nav ── */}
      <nav
        aria-label="Main (mobile)"
        className={`md:hidden flex gap-1 overflow-x-auto ${
          isLanding ? "absolute top-[4.75rem] inset-x-4 z-40" : "mx-4 mt-3 pb-1"
        }`}
      >
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `nav-link text-xs whitespace-nowrap ${isLanding ? "nav-pill" : ""} ${isActive ? "active" : ""}`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
