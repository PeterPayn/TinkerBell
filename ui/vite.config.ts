import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// One HTML page per window.
export default defineConfig({
  plugins: [svelte()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: { bar: "bar.html", main: "main.html", welcome: "welcome.html", popup: "popup.html", unlock: "unlock.html" } },
  },
});
