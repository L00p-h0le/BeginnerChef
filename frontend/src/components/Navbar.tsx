import { NavLink } from "react-router-dom";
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

  return (
    <>
      {/* ── Desktop Navbar ── */}
      <nav
        className="navbar mx-4 mt-4 px-4 sm:px-6 py-3.5 flex justify-between items-center sticky top-4 z-50 relative"
        style={{
          background: "#ffffff",
          border: "1px solid #e5e5e5",
          borderRadius: "12px",
          boxShadow: "0 2px 8px rgba(0, 0, 0, 0.04)",
        }}
      >
        <NavLink to="/" className="flex items-center shrink-0">
          <span
            className="text-lg font-bold tracking-tight"
            style={{ fontFamily: "var(--font-body)", color: "var(--color-text-primary)" }}
          >
            Beginner<span style={{ color: "var(--color-text-muted)" }}>Chef</span>
          </span>
        </NavLink>

        {/* Center Nav Items */}
        <div className="hidden md:flex items-center gap-1 absolute left-1/2 -translate-x-1/2">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              {item.label}
            </NavLink>
          ))}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-2 sm:gap-3">
          {onRightChain && (
            <span
              className="text-xs font-medium px-3 py-1.5 hidden lg:inline-flex items-center gap-1.5"
              style={{
                color: "var(--color-text-muted)",
                background: "var(--color-surface)",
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
      </nav>

      {/* ── Mobile Nav ── */}
      <div className="md:hidden flex gap-1 mx-4 mt-3 overflow-x-auto pb-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => `nav-link text-xs whitespace-nowrap ${isActive ? "active" : ""}`}
          >
            {item.label}
          </NavLink>
        ))}
      </div>
    </>
  );
}
