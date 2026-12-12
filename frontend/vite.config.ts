/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  build: {
    // The largest chunk is three.js (~555 KB), lazy-loaded only on the landing page.
    chunkSizeWarningLimit: 600,
  },
  test: {
    // Unit tests only; the Playwright end-to-end suite lives in e2e/ and runs against Anvil.
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node", // DOM tests opt in with a `// @vitest-environment jsdom` comment
  },
});