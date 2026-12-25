import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri v2: fixed dev port, don't clear Rust errors from terminal.
export default defineConfig({
  // Đường dẫn tương đối để cùng một bản build chạy được trong Tauri
  // và trên GitHub Pages (https://duyhien94k.github.io/R-Trans/).
  base: "./",
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1421,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
