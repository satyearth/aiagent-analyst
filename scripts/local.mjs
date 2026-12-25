import { spawn } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildId } from "./build-id.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const buildIdPath = path.join(rootDir, ".next", "BUILD_ID");
const duckdbDir = path.join(rootDir, "public", "duckdb");

const revision = buildId();
const built = await readFile(buildIdPath, "utf8").catch(() => "");
if (built.trim() !== revision) {
  console.error("Analyst is missing a current production build. Run npm ci and npm run build before npm run local.");
  process.exit(1);
}

await access(duckdbDir).catch(() => {
  console.warn("Warning: public/duckdb is missing. Run node scripts/prepare-assets.mjs before loading files.");
});

const port = createServer();
port.on("error", err => {
  if (err?.code === "EADDRINUSE") {
    console.error("Cannot use 127.0.0.1:3000. Stop the previous server with Ctrl+C before restarting Analyst.");
  } else if (err?.code === "EACCES") {
    console.error("Cannot bind 127.0.0.1:3000 (access denied or excluded port range, e.g. Hyper-V/WinNAT).");
  } else {
    console.error(`Cannot use 127.0.0.1:3000 (${err?.code ?? "error"}: ${err?.message ?? "unknown error"}).`);
  }
  process.exit(1);
});
await new Promise(resolve => port.listen(3000, "127.0.0.1", () => port.close(resolve)));
console.log(`Analyst build ${revision} · http://127.0.0.1:3000`);

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", "3000"], {
  cwd: rootDir,
  env: { ...process.env, ANALYST_LOCAL: "1" },
  stdio: "inherit",
});
let stopping = false;
let forceTimer;
server.once("error", err => {
  if (forceTimer) clearTimeout(forceTimer);
  console.error(`Failed to start Analyst server: ${err.message}`);
  process.exit(1);
});
server.once("exit", code => {
  if (forceTimer) clearTimeout(forceTimer);
  process.exit(stopping ? 0 : (code ?? 1));
});
function stop() {
  if (stopping) return;
  stopping = true;
  if (server.exitCode !== null || server.pid === undefined) return;
  server.kill("SIGTERM");
  forceTimer = setTimeout(() => {
    if (server.exitCode !== null || server.pid === undefined) return;
    if (process.platform === "win32") {
      spawn("taskkill", ["/T", "/F", "/PID", String(server.pid)], {
        stdio: "ignore",
        windowsHide: true,
      }).on("error", () => {
        server.kill("SIGKILL");
      });
    } else {
      server.kill("SIGKILL");
    }
  }, 5000);
  forceTimer.unref();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.once("SIGHUP", stop);
if (process.connected) process.once("disconnect", stop);
