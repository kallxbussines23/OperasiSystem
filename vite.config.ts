import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");

  return {
    plugins: [react()],
    appType: "spa",
    // Vercel serves from the domain root; GitHub Pages sets VITE_BASE_PATH.
    base: env.VITE_BASE_PATH || "/",
    build: {
      target: "es2022",
      sourcemap: true
    }
  };
});
