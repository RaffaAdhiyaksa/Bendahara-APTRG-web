import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "x-content-type-options", value: "nosniff" },
      { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
      { key: "permissions-policy", value: "camera=(self), microphone=(), geolocation=()" },
      { key: "strict-transport-security", value: "max-age=31536000" },
      { key: "x-robots-tag", value: "noindex, nofollow" },
    ],
  }],
};
export default config;
