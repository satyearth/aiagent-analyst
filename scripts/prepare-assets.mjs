import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const resolve = createRequire(import.meta.url).resolve;
const output = new URL("../public/duckdb/", import.meta.url);
await mkdir(output, { recursive: true });
for (const name of ["duckdb-mvp.wasm", "duckdb-browser-mvp.worker.js"]) {
  const src = resolve("@duckdb/duckdb-wasm/dist/" + name);
  const dest = new URL(name, output);
  const [srcStat, destStat] = await Promise.all([stat(src), stat(dest).catch(() => null)]);
  if (
    destStat &&
    destStat.size === srcStat.size &&
    (Math.abs(destStat.mtimeMs - srcStat.mtimeMs) < 1 ||
      (await readFile(src)).equals(await readFile(dest)))
  ) {
    continue;
  }
  const tmp = new URL(name + ".tmp-" + process.pid, output);
  try {
    await copyFile(src, tmp);
    await rename(tmp, dest);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

// These signed extensions match the engine distributed in the pinned npm package.
const suffix = "v1.5.4/wasm_mvp/";
await mkdir(new URL(suffix, output), { recursive: true });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
for (const [name, expected] of Object.entries({
  json: "15a89d3fd0fa3449c0d8981e6cb1ca6be8df4bcaf0dfdd6660c17bcc3bdf0af8",
  parquet: "b64c255a7f7d06cc234535b2f0ecab345fda91bffff5509d3179004bc13aa19a",
})) {
  const relPath = suffix + name + ".duckdb_extension.wasm";
  const target = new URL(relPath, output);
  const cached = await readFile(target).catch(() => null);
  if (cached && digest(cached) === expected) continue;
  const response = await fetch("https://extensions.duckdb.org/" + relPath, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("Could not download DuckDB extension " + name);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== expected) throw new Error("DuckDB extension checksum mismatch for " + name);
  const tmp = new URL(relPath + ".tmp-" + process.pid, output);
  try {
    await writeFile(tmp, bytes);
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}
