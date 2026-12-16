// The landing hero's coin: a three.js disc in the token's colours with a metal rim and a white mark. Drag to orbit; otherwise it auto-rotates, tumbles and bobs. The loop pauses offscreen and in
// hidden tabs, and holds still (still draggable) under prefers-reduced-motion.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type HeroToken = "ETH" | "SOL" | "BTC" | "USDC";

// Token marks as white SVGs, drawn onto the face.
const MARK_SVGS: Record<HeroToken, string> = {
  ETH:
    `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 256 417"><path fill="%23FFFFFF" opacity="0.9" d="M127.961 0l-2.795 9.5v275.668l2.795 2.79 127.962-75.638z"/><path fill="%23FFFFFF" opacity="0.6" d="M127.962 0L0 212.32l127.962 75.639V154.158z"/><path fill="%23FFFFFF" opacity="0.8" d="M127.961 312.187l-1.575 1.92v98.199l1.575 4.601 128.038-180.32z"/><path fill="%23FFFFFF" opacity="0.5" d="M127.962 416.905V312.186L0 236.586z"/><path fill="%23FFFFFF" opacity="0.75" d="M127.961 288.158l127.962-75.837-127.962-58.163z"/><path fill="%23FFFFFF" opacity="0.4" d="M0 212.321l127.962 75.837V154.158z"/></svg>`,
  SOL:
    `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><path fill="%23FFFFFF" d="M120 380h310l-40 45H80zM80 233.5h310l40 45H120zM120 87h310l-40 45H80z"/></svg>`,
  BTC:
    `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64"><path fill="%23FFFFFF" d="M46.1 27.4c.6-4.3-2.6-6.6-7.1-8.1l1.5-5.8-3.5-.9-1.4 5.7c-.9-.2-1.9-.4-2.8-.6l1.4-5.7-3.5-.9-1.5 5.8c-.8-.2-1.5-.3-2.3-.5l-4.9-1.2-.9 3.8s2.6.6 2.6.6c1.4.4 1.7 1.3 1.6 2.1l-1.6 6.5c.1 0 .2.1.3.1l-.3-.1-2.3 9.1c-.2.5-.7 1.2-1.8.9 0 0-2.6-.6-2.6-.6l-1.8 4.2 4.6 1.2c.9.2 1.7.5 2.6.7l-1.5 6.1 3.5.9 1.5-5.9c1 .3 1.9.5 2.8.7l-1.5 5.9 3.5.9 1.5-6.1c6 1.1 10.5.7 12.4-4.8 1.5-4.4-.1-7-3.3-8.6 2.3-.6 4.1-2.2 4.5-5.6zm-8.1 11.9c-1.1 4.4-8.5 2-10.9 1.4l1.9-7.8c2.4.6 10.2 1.8 9 6.4zm1.1-12c-1 4-7.2 2-9.2 1.5l1.8-7.1c2 .5 8.5 1.5 7.4 5.6z"/></svg>`,
  USDC:
    `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="1.5 1.5 13 13"><path fill="%23ffffff" d="M10.01105 9.062c0 -1.062 -0.64 -1.426 -1.92 -1.578 -0.914 -0.1215 -1.0965 -0.364 -1.0965 -0.789 0 -0.425 0.305 -0.698 0.914 -0.698 0.5485 0 0.8535 0.182 1.0055 0.6375 0.0158 0.04405 0.04475 0.0822 0.08295 0.10925 0.03815 0.0271 0.0837 0.04185 0.13055 0.04225h0.4875c0.02815 0.00075 0.05615 -0.0042 0.08235 -0.0146 0.02615 -0.0104 0.04995 -0.02605 0.0699 -0.0459 0.01995 -0.01985 0.0357 -0.0436 0.0462 -0.0697 0.01055 -0.02615 0.01565 -0.05415 0.01505 -0.0823v-0.03c-0.0596 -0.32955 -0.22635 -0.6302 -0.47435 -0.85525 -0.248 -0.22505 -0.5634 -0.36185 -0.89715 -0.38925V4.571005c0 -0.1215 -0.0915 -0.2125 -0.2435 -0.243h-0.4575c-0.1215 0 -0.213 0.091 -0.2435 0.243V5.269c-0.9145 0.121 -1.493 0.728 -1.493 1.487 0 1.001 0.609 1.3955 1.889 1.5475 0.8535 0.1515 1.1275 0.334 1.1275 0.8195 0 0.485 -0.4265 0.819 -1.0055 0.819 -0.7925 0 -1.0665 -0.3335 -1.158 -0.789 -0.03 -0.121 -0.122 -0.182 -0.2135 -0.182h-0.518c-0.02815 -0.0007 -0.0561 0.00435 -0.0822 0.0148 -0.02615 0.0104 -0.04985 0.02605 -0.0698 0.0459 -0.0199 0.01985 -0.03555 0.04355 -0.04605 0.06965 -0.0105 0.0261 -0.0156 0.05405 -0.01495 0.08215v0.03c0.1215 0.759 0.6095 1.305 1.615 1.457v0.7285c0 0.121 0.0915 0.2125 0.2435 0.2425h0.4575c0.1215 0 0.213 -0.091 0.2435 -0.2425V10.67c0.9145 -0.1515 1.5235 -0.789 1.5235 -1.6085v0.0005Z"></path><path fill="%23ffffff" d="M6.446 12.2485c-2.37698 -0.85 -3.59598 -3.49 -2.71198 -5.8265 0.457 -1.275 1.46248 -2.2455 2.71198 -2.701 0.122 -0.0605 0.1825 -0.1515 0.1825 -0.3035v-0.425c0 -0.121 -0.0605 -0.212 -0.1825 -0.2425 -0.0305 0 -0.0915 0 -0.122 0.03 -0.68575 0.21416 -1.3224 0.561865 -1.87327 1.023085 -0.550855 0.461225 -1.00503 1.026855 -1.336385 1.664315 -0.331355 0.6375 -0.53334 1.3342 -0.59432 2.05005 -0.06098 0.71585 0.020245 1.4367 0.238995 2.12105 0.548 1.7 1.8585 3.005 3.56498 3.551 0.122 0.0605 0.244 0 0.274 -0.1215 0.0305 -0.03 0.0305 -0.061 0.0305 -0.1215v-0.425c0 -0.091 -0.091 -0.212 -0.1825 -0.273Zm3.23 -9.468c-0.122 -0.061 -0.244 0 -0.274 0.121 -0.0305 0.0305 -0.0305 0.061 -0.0305 0.1215v0.425c0 0.1215 0.091 0.2425 0.1825 0.3035 2.377 0.85 3.596 3.49 2.712 5.8265 -0.457 1.275 -1.4625 2.2455 -2.712 2.701 -0.122 0.0605 -0.1825 0.1515 -0.1825 0.3035v0.425c0 0.121 0.0605 0.212 0.1825 0.2425 0.0305 0 0.0915 0 0.122 -0.03 0.6858 -0.21415 1.32245 -0.56185 1.8733 -1.0231 0.55085 -0.4612 1.00505 -1.02685 1.3364 -1.6643 0.33135 -0.6375 0.53335 -1.3342 0.5943 -2.05005 0.061 -0.71585 -0.02025 -1.4367 -0.239 -2.12105 -0.548 -1.73 -1.889 -3.035 -3.565 -3.581Z"></path></svg>`,
};

// Each token's face (solid colour or gradient), ring and metal rim.
interface CoinStyle {
  face: string | [string, string];
  ring: string;
  edge: number;
  metalness: number;
  roughness: number;
}
const STYLES: Record<HeroToken, CoinStyle> = {
  ETH: { face: "#1E222D", ring: "rgba(255, 255, 255, 0.15)", edge: 0x2a2e3d, metalness: 0.85, roughness: 0.2 }, // gunmetal
  SOL: { face: ["#9945FF", "#14F195"], ring: "rgba(255, 255, 255, 0.25)", edge: 0x211338, metalness: 0.75, roughness: 0.25 }, // anodised violet
  BTC: { face: "#F7931A", ring: "rgba(255, 255, 255, 0.3)", edge: 0xd4af37, metalness: 0.9, roughness: 0.18 }, // polished gold
  USDC: { face: "#2775CA", ring: "rgba(255, 255, 255, 0.25)", edge: 0xc0c7d0, metalness: 0.95, roughness: 0.15 }, // platinum
};

const BASE_CAMERA_Z = 7.5;
/** Pull the camera back on portrait canvases so the coin's full width stays in frame. */
const cameraZFor = (aspect: number) => BASE_CAMERA_Z * Math.max(1, 0.85 / aspect);

const MARK_ROTATION = Math.PI / 2;

/** The face: token colour, a soft white ring, the white mark centred. */
function drawFace(ctx: CanvasRenderingContext2D, mark: HTMLImageElement, style: CoinStyle) {
  const S = 1024;
  if (Array.isArray(style.face)) {
    const g = ctx.createLinearGradient(0, S, S, 0);
    g.addColorStop(0, style.face[0]);
    g.addColorStop(1, style.face[1]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = style.face;
  }
  ctx.fillRect(0, 0, S, S);
  ctx.lineWidth = 14;
  ctx.strokeStyle = style.ring;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 450, 0, Math.PI * 2);
  ctx.stroke();
  // The cylinder's cap texture sits a quarter-turn off; counter-rotate so the mark is upright face-on.
  const size = 420;
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(MARK_ROTATION);
  ctx.drawImage(mark, -size / 2, -size / 2, size, size);
  ctx.restore();
}

// Start just short of face-on (rotation.x = π/2 at t ≈ 7.1 s) so the first frame shows the mark.
const START_TIME = 6.6;

interface ThreeCoinProps {
  token: HeroToken;
}

export default function ThreeCoin({ token }: ThreeCoinProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const showRef = useRef<(t: HeroToken) => void>(() => {});

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, container.clientWidth / container.clientHeight, 0.1, 100);
    camera.position.set(0, 0, cameraZFor(camera.aspect));

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the hero stays a plain black backdrop behind the copy
    }
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.dampingFactor = 0.05;
    controls.autoRotateSpeed = 1.2;

    scene.add(new THREE.AmbientLight(0xffffff, 1.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(5, 8, 5);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xf4f1ea, 1.0);
    fillLight.position.set(-5, -2, -2);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xffffff, 1.6);
    rimLight.position.set(0, 5, -5);
    scene.add(rimLight);

    const faceCanvas = document.createElement("canvas");
    faceCanvas.width = faceCanvas.height = 1024;
    const faceCtx = faceCanvas.getContext("2d")!;
    const faceTexture = new THREE.CanvasTexture(faceCanvas);
    faceTexture.colorSpace = THREE.SRGBColorSpace;
    faceTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const geometry = new THREE.CylinderGeometry(1.7, 1.7, 0.22, 128, 1);
    // Metal rim; its colour and finish follow the token (set in showRef below).
    const edgeMaterial = new THREE.MeshPhysicalMaterial({ clearcoat: 0.3, clearcoatRoughness: 0.1 });
    const faceMaterial = new THREE.MeshStandardMaterial({ map: faceTexture, roughness: 0.25, metalness: 0.1 });
    const tokenMesh = new THREE.Mesh(geometry, [edgeMaterial, faceMaterial, faceMaterial]);
    const tokenGroup = new THREE.Group();
    tokenGroup.add(tokenMesh);
    scene.add(tokenGroup);

    let current: HeroToken | null = null;
    showRef.current = (t) => {
      current = t;
      const img = new Image();
      img.onload = () => {
        if (current !== t) return; // a newer token was picked meanwhile
        const style = STYLES[t];
        drawFace(faceCtx, img, style);
        faceTexture.needsUpdate = true;
        edgeMaterial.color.setHex(style.edge);
        edgeMaterial.metalness = style.metalness;
        edgeMaterial.roughness = style.roughness;
        if (!frame) renderFrame();
      };
      img.src = MARK_SVGS[t];
    };

    // Render loop: runs only while the coin is on screen, the tab is visible and motion is allowed.
    let frame = 0;
    let elapsed = START_TIME;
    let last = 0;
    let onScreen = true;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    function renderFrame() {
      tokenMesh.rotation.x = elapsed * 0.22;
      tokenMesh.rotation.z = Math.sin(elapsed * 0.5) * 0.1;
      tokenGroup.position.y = Math.sin(elapsed * 0.9) * 0.06 + 0.3;
      controls.update();
      renderer.render(scene, camera);
    }
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      elapsed += Math.min((now - last) / 1000, 0.1); // clamp so a long stall doesn't jump
      last = now;
      renderFrame();
    };
    const sync = () => {
      const still = reduceMotion.matches;
      controls.autoRotate = !still;
      controls.enableDamping = !still; // damping needs a running loop
      const run = onScreen && !document.hidden && !still;
      if (run && !frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      if (!frame) renderFrame();
    };
    // With the loop stopped (reduced motion), dragging still re-renders.
    controls.addEventListener("change", () => {
      if (!frame) renderer.render(scene, camera);
    });

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    intersectionObserver.observe(container);
    document.addEventListener("visibilitychange", sync);
    reduceMotion.addEventListener("change", sync);
    sync();

    const resizeObserver = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = container;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.position.setLength(cameraZFor(camera.aspect));
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (!frame) renderFrame();
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", sync);
      reduceMotion.removeEventListener("change", sync);
      controls.dispose();
      geometry.dispose();
      edgeMaterial.dispose();
      faceMaterial.dispose();
      faceTexture.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
      showRef.current = () => {};
    };
  }, []);

  useEffect(() => {
    showRef.current(token);
  }, [token]);

  return <div ref={mountRef} className="w-full h-full" style={{ position: "relative", cursor: "grab" }} />;
}
