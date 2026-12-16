import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CHEF_ADDRESS, addressUrl } from "../utils/contracts";

// The mesh is a self-contained WebGL2 renderer: keep it out of the main chunk and load it near the end of the page.
const ElasticMesh = lazy(() => import("./ElasticMesh"));

const REPO_URL = "https://github.com/L00p-h0le/BeginnerChef";

const BEIGE = "#f3f0e7";
const BLUE = "#3a1fff";

// ElasticMesh fits an image into 78% of its width and 74% of its height (see `rasterize` in ElasticMesh.tsx).
// Widening the mesh box by 1/0.78 makes the wordmark itself span the full screen.
const MESH_FIT_X = 0.78;
const MESH_FIT_Y = 0.74;
// Box height (relative to width-bound text height) so width, not height, is the binding constraint.
const HEIGHT_SLACK = 1.12;

interface Wordmark {
  url: string;
  aspect: number; // width / height of the cropped wordmark
}

/**
 * Draws the two-tone logo ("Beginner" beige, "Chef" blue) on a transparent canvas, cropped to the ink.
 * ElasticMesh inflates an image's opaque pixels and, with `imageColors`, keeps their colours.
 */
async function makeWordmark(): Promise<Wordmark | null> {
  const family = "Switzer, system-ui, sans-serif";
  const size = 400;
  const font = `700 ${size}px ${family}`;
  await document.fonts?.load(font).catch(() => null);

  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return null;
  measure.font = font;
  const whole = measure.measureText("BeginnerChef");
  const firstAdvance = measure.measureText("Beginner").width;
  const pad = Math.round(size * 0.04);
  const width = Math.ceil(whole.actualBoundingBoxLeft + whole.actualBoundingBoxRight) + pad * 2;
  const height = Math.ceil(whole.actualBoundingBoxAscent + whole.actualBoundingBoxDescent) + pad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.font = font;
  ctx.textBaseline = "alphabetic";
  const x = pad + whole.actualBoundingBoxLeft;
  const y = pad + whole.actualBoundingBoxAscent;
  ctx.fillStyle = BEIGE;
  ctx.fillText("Beginner", x, y);
  ctx.fillStyle = BLUE;
  ctx.fillText("Chef", x + firstAdvance, y);
  return { url: canvas.toDataURL("image/png"), aspect: width / height };
}

const supportsWebGL2 = () => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
};

const YEAR = new Date().getFullYear();

const monoLabel = { fontFamily: "var(--font-mono)", color: "rgba(243,240,231,0.55)" } as const;

export function Footer() {
  const meshBox = useRef<HTMLDivElement>(null);
  const [wordmark, setWordmark] = useState<Wordmark | null>(null);
  // null = not near the viewport yet; then whether this browser can run the mesh.
  const [webgl, setWebgl] = useState<boolean | null>(null);

  // Build the wordmark and create the WebGL context only as the footer approaches,
  // so neither competes with the hero's three.js scene on first load.
  useEffect(() => {
    const el = meshBox.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        setWebgl(supportsWebGL2());
        makeWordmark().then((w) => {
          if (!cancelled) setWordmark(w);
        });
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, []);

  const aspect = wordmark?.aspect ?? 5.4;
  const chefUrl = addressUrl(CHEF_ADDRESS);

  const columns = [
    {
      label: "Pages",
      links: [
        { label: "Dashboard", to: "/dashboard" },
        { label: "History", to: "/history" },
        { label: "Faucet", to: "/faucet" },
      ],
    },
    {
      label: "Source",
      links: [
        { label: "GitHub ↗", href: REPO_URL },
        { label: "Security ↗", href: `${REPO_URL}/blob/main/SECURITY.md` },
      ],
    },
    {
      label: "Project",
      links: [
        chefUrl ? { label: "Contract ↗", href: chefUrl } : { label: "Sepolia testnet" },
        { label: "MIT license ↗", href: `${REPO_URL}/blob/main/LICENSE` },
      ],
    },
  ];

  return (
    <footer className="w-full overflow-hidden" style={{ background: "var(--color-ink)", color: BEIGE }}>
      <div className="px-6 sm:px-10 pt-20">
        <div style={{ borderTop: "1px solid rgba(243,240,231,0.14)" }} />
        <div className="pt-10 pb-8 grid grid-cols-2 md:grid-cols-4 gap-y-10 gap-x-6 items-end">
          {columns.map((col) => (
            <div key={col.label}>
              <p className="text-xs uppercase tracking-[0.15em] mb-4" style={monoLabel}>
                {col.label}
              </p>
              <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                {col.links.map((l) => (
                  <li key={l.label}>
                    {"to" in l && l.to ? (
                      <Link to={l.to} className="footer-link">
                        {l.label}
                      </Link>
                    ) : "href" in l && l.href ? (
                      <a href={l.href} target="_blank" rel="noopener noreferrer" className="footer-link">
                        {l.label}
                      </a>
                    ) : (
                      <span style={{ color: "rgba(243,240,231,0.85)" }}>{l.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-sm md:text-right" style={{ ...monoLabel, color: "rgba(243,240,231,0.85)" }}>
            © {YEAR} BeginnerChef
          </p>
        </div>
      </div>

      {/* The giant squishable wordmark, edge to edge: drag it, poke it. */}
      <div
        ref={meshBox}
        className="relative w-full overflow-hidden"
        style={{ aspectRatio: `${(aspect * MESH_FIT_Y) / HEIGHT_SLACK}` }}
      >
        {wordmark && webgl ? (
          <div className="absolute inset-y-0" style={{ left: `${-50 * (1 / MESH_FIT_X - 1)}%`, width: `${100 / MESH_FIT_X}%` }}>
            <Suspense fallback={<WordmarkImage wordmark={wordmark} />}>
              <ElasticMesh src={wordmark.url} imageColors material="balloon" theme="dark" inflate={1} stiffness={0.5} wobble={0.6} />
            </Suspense>
          </div>
        ) : (
          wordmark && <WordmarkImage wordmark={wordmark} />
        )}
      </div>
    </footer>
  );
}

/** Flat wordmark: shown while the mesh loads, and instead of it when WebGL2 is unavailable. */
function WordmarkImage({ wordmark }: { wordmark: Wordmark }) {
  return (
    <div className="absolute inset-0 flex items-center">
      <img src={wordmark.url} alt="BeginnerChef" className="w-full h-auto select-none" draggable={false} />
    </div>
  );
}
