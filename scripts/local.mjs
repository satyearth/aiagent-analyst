import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", "3000"], {
  env: { ...process.env, ANALYST_LOCAL: "1" }, stdio: "inherit",
});
server.on("exit", code => { process.exitCode = code ?? 1; });
// Windows consoles do not deliver SIGTERM to grandchildren; SIGINT covers Ctrl+C,
// and closing the console terminates the whole process tree directly.
for (const event of ["SIGINT", "SIGTERM"]) {
  process.on(event, () => {
    server.once("exit", code => process.exit(code ?? 1));
    server.kill(event);
    setTimeout(() => server.kill("SIGKILL"), 5000).unref();
  });
}
