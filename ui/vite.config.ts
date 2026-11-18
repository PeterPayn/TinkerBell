import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// One HTML page per window. Add main.html here in the main window chunk.
export default defineConfig({
  plugins: [svelte()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: { bar: "bar.html" } },
  },
});
