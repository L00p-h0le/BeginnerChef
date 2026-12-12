// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { TvlChart } from "./TvlChart";

beforeAll(() => {
  // jsdom has no layout engine
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});
afterEach(cleanup);

const points = [
  { t: 1_700_000_000, byPool: [100, 0], total: 100 },
  { t: 1_700_086_400, byPool: [100, 50], total: 150 },
  { t: 1_700_172_800, byPool: [100, 50], total: 150 },
];

describe("TvlChart", () => {
  it("labels the chart with the current total, and has a legend entry per series", () => {
    render(<TvlChart points={points} labels={["mETH", "mUSDC"]} estimated={false} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(/TVL over time, now \$150/);
    const legend = screen.getByLabelText("Legend");
    expect(legend.textContent).toContain("mETH");
    expect(legend.textContent).toContain("mUSDC");
  });

  it("provides a data table with one row per point (identity never relies on color)", () => {
    const { container } = render(<TvlChart points={points} labels={["mETH", "mUSDC"]} estimated />);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(screen.getByText(/estimated from block numbers/)).toBeTruthy();
  });

  it("shows a tooltip with every series when focused, and moves with the arrow keys", () => {
    render(<TvlChart points={points} labels={["mETH", "mUSDC"]} estimated={false} />);
    const svg = screen.getByRole("img");
    fireEvent.focus(svg);
    const tooltip = () => screen.getByRole("status").textContent!;
    expect(tooltip()).toMatch(/mETH.*\$100.*mUSDC.*\$50|mUSDC.*\$50.*mETH.*\$100/);
    expect(tooltip()).toMatch(/Total\$150/);
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    expect(tooltip()).toMatch(/Total\$100/);
    fireEvent.blur(svg);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the crosshair at the pointer and reads the step that covers it", () => {
    const { container } = render(<TvlChart points={points} labels={["mETH", "mUSDC"]} estimated={false} />);
    const svg = screen.getByRole("img");
    // jsdom: the wrapper sits at x = 0 and the chart is 640 px wide (left margin 56, right 64 → plot 520 px).
    // 75% across the plot = 1.5 days in: inside the second step (value 150), not at its start.
    fireEvent.pointerMove(svg, { clientX: 56 + 520 * 0.75 });
    expect(screen.getByRole("status").textContent).toMatch(/Total\$150/);
    const crosshair = container.querySelector("svg > line:last-of-type")!;
    expect(Number(crosshair.getAttribute("x1"))).toBeCloseTo(56 + 520 * 0.75, 0);
  });
});
