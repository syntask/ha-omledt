import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./specs",
  timeout: 60000,
  use: {
    baseURL: process.env.HA_URL || "http://localhost:8123",
    headless: true,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});