import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// base "./" so the built site works from any folder, including a GitHub Pages project page.
// In `npm run dev`, /api and /ws go to the game server (`npm run server`, port 8080).
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    rollupOptions: {
      input: { table: resolve(import.meta.dirname, "index.html"), calculator: resolve(import.meta.dirname, "calculator.html") },
    },
  },
  server: {
    proxy: { "/api": "http://localhost:8080", "/ws": { target: "ws://localhost:8080", ws: true } },
  },
});
