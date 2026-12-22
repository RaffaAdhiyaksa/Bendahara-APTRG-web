import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve("src"), "server-only": path.resolve("tests/stubs/kosong.ts") };
export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node", setupFiles: ["tests/stubs/env.ts"] } },
      { resolve: { alias }, test: { name: "db", include: ["tests/db/**/*.test.ts"], environment: "node", globalSetup: ["tests/db/siapkan.ts"], testTimeout: 15_000, fileParallelism: false } },
      { resolve: { alias }, test: { name: "supabase", include: ["tests/supabase/**/*.test.ts"], environment: "node", setupFiles: ["tests/stubs/env-lokal.ts"], testTimeout: 60_000 } },
    ],
  },
});
