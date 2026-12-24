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
    return [{source:"/:path*",headers:[
      {key:"Referrer-Policy",value:"no-referrer"},
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"X-Frame-Options",value:"DENY"},
      {key:"Content-Security-Policy",value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
    ]}];
  },
  webpack(config) {
    config.resolve.alias["@duckdb/duckdb-wasm$"] = require.resolve("@duckdb/duckdb-wasm/dist/duckdb-browser.mjs");
    return config;
  },
};
export default config;
