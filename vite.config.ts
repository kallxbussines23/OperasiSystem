import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  plugins: [react()],
  appType: "spa",
  // Vercel serves from the domain root; GitHub Pages sets VITE_BASE_PATH.
  base: process.env.VITE_BASE_PATH || "/",
  build: {
    target: "es2022",
    sourcemap: true
  }
}));
