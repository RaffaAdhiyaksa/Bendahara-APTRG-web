import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next, ...ts,
  // Setelah masuk, keluar, dan selesai mengajukan, halaman sengaja dimuat penuh supaya data lama tidak tersisa di memori.
  { rules: { "@next/next/no-location-assign-relative-destination": "off" } },
  { ignores: [".next/**", "playwright-report/**", "test-results/**", "next-env.d.ts"] },
];
export default config;
