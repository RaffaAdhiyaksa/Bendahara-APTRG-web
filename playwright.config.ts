import { defineConfig } from "@playwright/test";

// Menguji hasil build produksi terhadap Supabase lokal. Jalankan `npm run build` dan `npm run seed:lokal` dulu.
const ukuran = [["360", 360, 740], ["390", 390, 844], ["768", 768, 1024], ["1366", 1366, 768]] as const;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 4,
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", channel: process.env.PW_CHANNEL ?? "chrome", locale: "id-ID", timezoneId: "Asia/Jakarta", trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "node tests/e2e/nota-tiruan.mjs", url: "http://localhost:3199", reuseExistingServer: false },
    { command: "npx next start -p 3100", url: "http://localhost:3100/masuk", reuseExistingServer: false, timeout: 60_000, env: { NOTA_AI_MODEL: "tiruan/nota", NOTA_AI_URL: "http://localhost:3199/v1", AI_GATEWAY_API_KEY: "kunci-tiruan" } },
  ],
  projects: [
    { name: "siap", testMatch: /siap\.setup\.ts/ },
    ...ukuran.map(([name, width, height]) => ({ name, testMatch: /alur\.spec\.ts/, dependencies: ["siap"], use: { viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 700 } })),
    { name: "khusus", testMatch: /(khusus|pengelola|regresi|canggih)\.spec\.ts/, dependencies: ["siap"], use: { viewport: { width: 390, height: 844 } } },
  ],
});
