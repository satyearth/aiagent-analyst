import type { NextConfig } from "next";

import { dependencies } from "./package.json";
import { buildId } from "./scripts/build-id.mjs";

const revision = buildId();
const config: NextConfig = {
  generateBuildId: async () => revision,
  deploymentId: revision,
  env: {
    NEXT_PUBLIC_DUCKDB_VERSION: dependencies["@duckdb/duckdb-wasm"],
    NEXT_PUBLIC_ANALYST_BUILD: revision,
  },
  serverExternalPackages: ["@napi-rs/keyring"],
  async headers() {
    const dev = process.env.NODE_ENV === "development";
    const scriptSrc = dev
      ? "'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
      : "'self' 'unsafe-inline' 'wasm-unsafe-eval'";
    const connectSrc = dev
      ? "'self' https: ws: wss: http://127.0.0.1:11434 http://localhost:11434 http://127.0.0.1:1234 http://localhost:1234"
      : "'self' https: http://127.0.0.1:11434 http://localhost:11434 http://127.0.0.1:1234 http://localhost:1234";
    return [{
      source: "/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            `script-src ${scriptSrc}`,
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "font-src 'self'",
            "worker-src 'self' blob:",
            "frame-src blob:",
            `connect-src ${connectSrc}`,
            "form-action 'self'",
            "frame-ancestors 'none'",
            "object-src 'none'",
            "base-uri 'self'",
          ].join("; "),
        },
      ],
    }];
  },
  webpack(config, { isServer }) {
    if (!isServer) {
      config.resolve.alias["@duckdb/duckdb-wasm$"] = require.resolve("@duckdb/duckdb-wasm/dist/duckdb-browser.mjs");
    }
    return config;
  },
};
export default config;
