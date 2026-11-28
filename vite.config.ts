import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  plugins: [react()],
  appType: "spa",
  base: command === "build" ? "/OperasiSystem/" : "/",
  build: {
    target: "es2022",
    sourcemap: true
  }
}));
