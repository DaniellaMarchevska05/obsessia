import { defineConfig } from "@playwright/test";
const port = Number(process.env.E2E_PORT || 5174);
export default defineConfig({
  testDir: "./tests",
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    env: { VITE_PROXY_TARGET: "http://127.0.0.1:8001" },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
});
