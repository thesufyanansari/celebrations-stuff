import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Dev only: forward /api/* to a locally running backend (npm run dev in
    // the backend package, default port 3000). Production is same-origin.
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
  preview: {
    port: 4173,
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
});
