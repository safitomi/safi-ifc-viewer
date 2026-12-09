import { defineConfig } from "vite";

// Relative base so the build works on GitHub Pages (/<repo>/) and any other static host.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
  },
});
