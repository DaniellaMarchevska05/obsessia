import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      "/api":
        process.env.VITE_PROXY_TARGET ||
        loadEnv(mode, ".", "").VITE_PROXY_TARGET ||
        "http://127.0.0.1:8010",
    },
  },
}));
