interface StatCardProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  loading?: boolean;
  accent?: boolean;
  hint?: string;
}

export function StatCard({ label, value, unit, loading, accent, hint }: StatCardProps) {
  return (
    <div className="stat-card px-4 py-4 sm:px-6 sm:py-5 border border-[#EAEAEA] rounded-lg min-w-[150px] flex-1 sm:flex-none" title={hint}>
      <p
        className="text-xs font-semibold uppercase tracking-wider mb-1"
        style={{ color: "var(--color-text-muted)", letterSpacing: "0.05em" }}
      >
        {label}
      </p>
      {loading ? (
        <div className="skeleton h-8 w-24" />
      ) : (
        // the unit is an unbreakable inline-block: on phones it moves to its own line instead of overflowing
        <p
          className="text-xl sm:text-2xl font-bold tabular-nums"
          style={{ fontFamily: "var(--font-mono)", color: accent ? "var(--color-accent-green-text)" : undefined }}
        >
          {value}
          {unit && (
            <span
              className="text-sm font-normal ml-1 inline-block whitespace-nowrap"
              style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-body)" }}
            >
              {unit}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
