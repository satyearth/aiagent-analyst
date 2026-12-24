import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { buildId } from "./build-id.mjs";

const revision = buildId();
const built = await readFile(".next/BUILD_ID", "utf8").catch(() => "");
if (built.trim() !== revision) {
  console.error("Analyst is missing a current production build. Run npm ci and npm run build before npm run local.");
  process.exit(1);
}

const port = createServer();
port.on("error", () => {
  console.error("Cannot use 127.0.0.1:3000. Stop the previous server with Ctrl+C before restarting Analyst.");
  process.exit(1);
});
await new Promise(resolve => port.listen(3000, "127.0.0.1", () => port.close(resolve)));
console.log(`Analyst build ${revision} · http://localhost:3000`);

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", "3000"], {
  env: { ...process.env, ANALYST_LOCAL: "1" }, stdio: "inherit",
});
let stopping = false;
server.once("exit", code => process.exit(stopping ? 0 : code ?? 1));
function stop() {
  if (stopping) return;
  stopping = true;
  server.kill("SIGTERM");
  setTimeout(() => server.kill("SIGKILL"), 5000).unref();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
if (process.connected) process.once("disconnect", stop);
