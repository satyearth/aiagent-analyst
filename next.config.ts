import type { NextConfig } from "next";

const config: NextConfig = {
  webpack(config) {
    config.resolve.alias["@duckdb/duckdb-wasm$"] = require.resolve("@duckdb/duckdb-wasm/dist/duckdb-browser.mjs");
    return config;
  },
};
export default config;
