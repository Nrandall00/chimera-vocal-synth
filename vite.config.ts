import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },

  server: {
    host: "127.0.0.1",
    port: 5317,
    strictPort: true,
    allowedHosts: ["127.0.0.1", "localhost"],

    proxy: {
      "/ollama": {
        target: "http://127.0.0.1:11434",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ollama/, ""),
      },
    },
  },

  preview: {
    host: "127.0.0.1",
    port: 5318,
    strictPort: true,
    allowedHosts: ["127.0.0.1", "localhost"],
  },
});