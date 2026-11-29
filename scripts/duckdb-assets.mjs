import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const resolve = createRequire(import.meta.url).resolve;
const output = new URL("../public/duckdb/", import.meta.url);
await mkdir(output, { recursive: true });
for (const name of ["duckdb-mvp.wasm", "duckdb-browser-mvp.worker.js"]) {
  await copyFile(resolve("@duckdb/duckdb-wasm/dist/" + name), new URL(name, output));
}

// These signed extensions match the engine distributed in the pinned npm package.
const suffix = "v1.5.4/wasm_mvp/";
await mkdir(new URL(suffix, output), { recursive: true });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
for (const [name, expected] of Object.entries({
  json: "15a89d3fd0fa3449c0d8981e6cb1ca6be8df4bcaf0dfdd6660c17bcc3bdf0af8",
  parquet: "b64c255a7f7d06cc234535b2f0ecab345fda91bffff5509d3179004bc13aa19a",
})) {
  const path = suffix + name + ".duckdb_extension.wasm";
  const target = new URL(path, output);
  const cached = await readFile(target).catch(() => null);
  if (cached && digest(cached) === expected) continue;
  const response = await fetch("https://extensions.duckdb.org/" + path);
  if (!response.ok) throw new Error("Could not download DuckDB extension " + name);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== expected) throw new Error("DuckDB extension checksum mismatch for " + name);
  await writeFile(target, bytes);
}

const pdfOut = new URL("../public/pdf/", import.meta.url);
await mkdir(pdfOut, { recursive: true });
await copyFile(resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs"), new URL("pdf.worker.min.mjs", pdfOut));
