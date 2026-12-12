import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TvlPoint } from "../utils/tvl";
import { formatUsd } from "../utils/apr";

/**
 * Stacked step-area of TVL per pool. TVL only changes at deposits/withdrawals, so a step shape is the
 * honest one: a sloped line would invent values between events.
 *
 * Colors: categorical slots 1–4 of the reference palette, in fixed pool order (color follows the
 * pool, never its rank). Validated with the dataviz validator on #FFFFFF: adjacent CVD ΔE ≥ 11.8,
 * normal-vision ΔE ≥ 23.8. Three slots are under 3:1 contrast on white, so identity never relies on
 * color alone: there is a legend, labels at the right edge, a tooltip, and a data table.
 */
const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600"];

const HEIGHT = 240;
const M = { top: 12, right: 64, bottom: 28, left: 56 };

const fmtDate = (t: number, withTime = false) =>
  new Date(t * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });

/** 0, 1, 2, 2.5, 5 × 10^k ticks covering [0, max]. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export function TvlChart({ points, labels, estimated }: { points: TvlPoint[]; labels: string[]; estimated: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  // k = index of the step under the pointer; t = the hovered time. In a step chart a value holds for
  // a whole interval, so the crosshair stays at the pointer instead of jumping to the step's start.
  const [hover, setHoverState] = useState<{ k: number; t: number } | null>(null);
  const setHover = (k: number | null, t?: number) => setHoverState(k === null ? null : { k, t: t ?? points[k].t });

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const t0 = points[0].t;
    const t1 = Math.max(points[points.length - 1].t, t0 + 1);
    const ticks = niceTicks(Math.max(...points.map((p) => p.total)));
    const yMax = ticks[ticks.length - 1] || 1;
    const plotW = width - M.left - M.right;
    const plotH = HEIGHT - M.top - M.bottom;
    const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * plotW;
    const y = (v: number) => M.top + plotH - (v / yMax) * plotH;

    // Cumulative stack: band i spans [Σ_{j<i}, Σ_{j≤i}].
    const stacks = points.map((p) => {
      let acc = 0;
      return p.byPool.map((v) => [acc, (acc += v)] as const);
    });
    const areas = labels.map((_, i) => {
      const top: string[] = [];
      const bottom: string[] = [];
      points.forEach((p, k) => {
        const xNext = k + 1 < points.length ? x(points[k + 1].t) : x(p.t);
        top.push(`${x(p.t)},${y(stacks[k][i][1])}`, `${xNext},${y(stacks[k][i][1])}`);
        bottom.unshift(`${xNext},${y(stacks[k][i][0])}`, `${x(p.t)},${y(stacks[k][i][0])}`);
      });
      return `M${top.join("L")}L${bottom.join("L")}Z`;
    });

    // End labels: centered on each band's last value, nudged apart so they never overlap.
    const last = stacks[stacks.length - 1];
    const endLabels = labels
      .map((label, i) => ({ label, i, y: y((last[i][0] + last[i][1]) / 2), visible: last[i][1] - last[i][0] > 0 }))
      .filter((l) => l.visible)
      .sort((a, b) => b.y - a.y);
    for (let k = 1; k < endLabels.length; k++) {
      endLabels[k].y = Math.min(endLabels[k].y, endLabels[k - 1].y - 14);
    }

    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => t0 + f * (t1 - t0));
    return { x, y, ticks, areas, endLabels, xTicks, plotW, plotH, t0, t1 };
  }, [points, labels, width]);

  const hoverAt = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left - M.left) / geo.plotW));
    const t = geo.t0 + frac * (geo.t1 - geo.t0);
    let k = 0;
    while (k + 1 < points.length && points[k + 1].t <= t) k++;
    setHover(k, t);
  };
  const step = (dir: -1 | 1) => {
    const k = hover ? hover.k + dir : dir < 0 ? points.length - 1 : 0;
    setHover(Math.min(points.length - 1, Math.max(0, k)));
  };

  const hp = hover ? points[hover.k] : null;
  const hx = hover ? geo.x(hover.t) : 0;

  return (
    <div className="glass-card p-5 sm:p-6 mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="text-lg font-semibold">Total value locked</h2>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          USD at assumed prices{estimated ? " · older times estimated from block numbers" : ""}
        </span>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-xs" aria-label="Legend">
        {labels.map((l, i) => (
          <li key={l} className="flex items-center gap-1.5" style={{ color: "var(--color-text-secondary)" }}>
            <span className="inline-block w-2.5 h-2.5" style={{ background: SERIES_COLORS[i], borderRadius: 2 }} aria-hidden />
            {l}
          </li>
        ))}
      </ul>

      <div ref={wrap} className="relative select-none">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`TVL over time, now ${formatUsd(points[points.length - 1].total)}`}
          tabIndex={0}
          onPointerMove={(e) => hoverAt(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(points.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") step(-1);
            if (e.key === "ArrowRight") step(1);
          }}
          style={{ display: "block", outline: "none" }}
        >
          {/* recessive grid + y labels */}
          {geo.ticks.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={M.left + geo.plotW} y1={geo.y(v)} y2={geo.y(v)} stroke="var(--color-surface-border)" />
              <text x={M.left - 8} y={geo.y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--color-text-muted)">
                {v === 0 ? "$0" : formatUsd(v).replace(/\.00$/, "")}
              </text>
            </g>
          ))}
          {geo.xTicks.map((t, i) => (
            <text
              key={i}
              x={geo.x(t)}
              y={HEIGHT - 8}
              textAnchor={i === 0 ? "start" : i === geo.xTicks.length - 1 ? "end" : "middle"}
              fontSize={11}
              fill="var(--color-text-muted)"
            >
              {fmtDate(t)}
            </text>
          ))}

          {/* bands; the 2px surface-colored stroke is the gap between stacked fills */}
          {geo.areas.map((d, i) => (
            <path key={i} d={d} fill={SERIES_COLORS[i]} stroke="var(--color-surface)" strokeWidth={2} strokeLinejoin="round" />
          ))}

          {geo.endLabels.map((l) => (
            <text key={l.label} x={M.left + geo.plotW + 8} y={l.y} dy="0.32em" fontSize={11} fill="var(--color-text-secondary)">
              {l.label}
            </text>
          ))}

          {hp && <line x1={hx} x2={hx} y1={M.top} y2={M.top + geo.plotH} stroke="var(--color-text-primary)" strokeWidth={1} />}
        </svg>

        {hp && (
          <div
            role="status" // announced to screen readers as keyboard users step through the points
            className="absolute pointer-events-none text-xs px-3 py-2 shadow-sm"
            style={{
              top: M.top,
              left: hx > width / 2 ? undefined : hx + 12,
              right: hx > width / 2 ? width - hx + 12 : undefined,
              background: "var(--color-surface)",
              border: "1px solid var(--color-surface-border)",
              borderRadius: 8,
              minWidth: 150,
            }}
          >
            <div className="mb-1" style={{ color: "var(--color-text-muted)" }}>
              {fmtDate(hover!.t, true)}
            </div>
            {[...labels.keys()].reverse().map((i) => (
              <div key={i} className="flex items-center justify-between gap-3 tabular-nums">
                <span className="flex items-center gap-1.5" style={{ color: "var(--color-text-secondary)" }}>
                  <span className="inline-block w-2 h-2" style={{ background: SERIES_COLORS[i], borderRadius: 2 }} />
                  {labels[i]}
                </span>
                <strong style={{ color: "var(--color-text-primary)" }}>{formatUsd(hp.byPool[i])}</strong>
              </div>
            ))}
            <div className="flex justify-between gap-3 mt-1 pt-1 tabular-nums" style={{ borderTop: "1px solid var(--color-surface-border)" }}>
              <span style={{ color: "var(--color-text-secondary)" }}>Total</span>
              <strong>{formatUsd(hp.total)}</strong>
            </div>
          </div>
        )}
      </div>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer" style={{ color: "var(--color-text-muted)" }}>
          Show data table
        </summary>
        <div className="overflow-x-auto mt-2 max-h-64 overflow-y-auto">
          <table className="w-full tabular-nums text-right">
            <thead>
              <tr style={{ color: "var(--color-text-muted)" }}>
                <th className="text-left font-medium py-1">Time</th>
                {labels.map((l) => (
                  <th key={l} className="font-medium px-2">
                    {l}
                  </th>
                ))}
                <th className="font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p, k) => (
                <tr key={k} style={{ borderTop: "1px solid var(--color-surface-border)" }}>
                  <td className="text-left py-1">{fmtDate(p.t, true)}</td>
                  {p.byPool.map((v, i) => (
                    <td key={i} className="px-2">
                      {formatUsd(v)}
                    </td>
                  ))}
                  <td>{formatUsd(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
