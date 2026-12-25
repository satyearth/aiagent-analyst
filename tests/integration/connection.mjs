// Drives the local API bridge with a mocked NVIDIA NIM and the real OS credential store.
// Needs a production build, a free port 3000 and an unlocked credential store.
import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildId } from "../../scripts/build-id.mjs";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { defaults, modelIds, readPlan } from "../../src/lib/ai/provider.ts";

const localScript = fileURLToPath(new URL("../../scripts/local.mjs", import.meta.url));

const secret = "synthetic-" + crypto.randomUUID();
const env = {
  ...process.env,
  ANALYST_LOCAL: "1",
  ANALYST_CREDENTIAL_SERVICE: "AnalystTest-" + crypto.randomUUID(),
  MOCK_PROVIDER_KEY: secret,
  NODE_OPTIONS: "--import=" + new URL("./provider-mock.mjs", import.meta.url).href,
};
let server;
let logs = "";

function call(action, patch = {}, extra = {}, origin = "http://127.0.0.1:3000") {
  const config = { ...defaults("NVIDIA NIM"), model: "org/chat-a", timeout: 5, ...patch };
  const body = JSON.stringify({ config, action, ...extra });
  return new Promise((resolve, reject) => {
    const request = http.request(
      "http://127.0.0.1:3000/api/analyst",
      {
        method: "POST",
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "X-Analyst": "local",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      async (response) => {
        let text = "";
        for await (const chunk of response) text += chunk;
        assert.ok(!text.includes(secret) && !JSON.stringify(response.headers).includes(secret));
        resolve({
          status: response.statusCode,
          text,
          failure: response.headers["x-analyst-failure"],
          upstream: response.headers["x-analyst-status"],
        });
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}

async function start() {
  server = fork(localScript, [], { env, silent: true, windowsHide: true });
  server.stdout.on("data", (chunk) => (logs += chunk));
  server.stderr.on("data", (chunk) => (logs += chunk));
  for (let i = 0; i < 120 && !logs.includes("Ready"); i++) {
    if (server.exitCode !== null) break;
    await delay(250);
  }
  assert.ok(logs.includes("Ready"), `Local server did not start.\n${logs}`);
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode) return;
  const exited = once(server, "exit");
  if (process.platform === "win32") server.disconnect();
  else server.kill("SIGINT");
  const timer = delay(10_000).then(() => "timeout");
  const outcome = await Promise.race([exited.then(([code]) => code), timer]);
  if (outcome === "timeout") {
    if (process.platform === "win32" && server.pid) {
      spawnSync("taskkill", ["/T", "/F", "/PID", String(server.pid)], { stdio: "ignore", windowsHide: true });
    } else {
      server.kill("SIGKILL");
    }
    throw new Error(`Local server did not exit within 10s.\n${logs}`);
  }
  assert.equal(outcome, 0);
  logs = logs.replaceAll("Ready", "");
}
const saved = async () => JSON.parse((await call("status")).text).saved;
const test = async (patch, extra) => call("plan", patch, { prompt: "test", ...extra });

try {
  await start();
  const duplicate = spawnSync(process.execPath, [localScript], { encoding: "utf8", timeout: 10000 });
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /Stop the previous server/);
  for (const route of ["", "settings", "files", "sources", "upload", "preview", "clean", "cleaned", "dashboard", "report", "workspace"]) {
    const response = await fetch(`http://127.0.0.1:3000/${route}`);
    assert.equal(response.status, 200, route);
    assert.ok((await response.text()).includes(`data-dpl-id="${buildId()}"`), route + " build ID");
  }
  console.log("PASS launcher, occupied port and current build across 11 routes");
  assert.equal(await saved(), false);
  assert.equal((await test()).failure, "no_key");
  assert.deepEqual(
    modelIds(JSON.parse((await call("models")).text), "NVIDIA NIM"),
    ["org/chat-a", "org/chat-b"],
    "embedding and unserved models are not offered",
  );
  const rejected = await test({}, { key: "wrong" });
  assert.deepEqual([rejected.failure, rejected.upstream], ["auth", "403"]);
  assert.equal((await call("save", {}, {key: "wrong"})).status, 200);
  assert.equal((await test()).failure, "auth");
  assert.equal((await call("save", {}, { key: secret })).status, 200);
  assert.equal(await saved(), true);

  await stop();
  await start();
  assert.equal(await saved(), true);
  const connected = await test();
  assert.equal(connected.status, 200);
  assert.deepEqual(await readPlan(new Response(connected.text), () => {}), { tool: "schema", sql: "" });
  const json = await test({stream: false});
  assert.deepEqual(await readPlan(new Response(json.text), () => {}), { tool: "schema", sql: "" });
  assert.equal((await call("models")).status, 200);
  console.log("PASS credential reused after server restart");

  for (const [model, failure, upstream] of [
    ["org/missing", "model", "404"],
    ["org/forbidden", "permission", "403"],
    ["org/limited", "rate", "429"],
    ["org/down", "unavailable", "500"],
    ["org/offline", "network", undefined],
    ["org/slow", "timeout", undefined],
  ]) {
    const result = await test({ model });
    assert.equal(result.failure, failure, model);
    assert.equal(result.upstream, upstream, model);
  }
  assert.equal((await call("status", {}, {}, "https://example.org")).failure, "local");
  console.log("PASS connection failures are distinguished");

  assert.equal((await call("delete")).status, 200);
  assert.equal(await saved(), false);
  assert.equal((await test()).failure, "no_key");
  assert.ok(!logs.includes(secret), "Credential appeared in server logs");
  console.log("PASS credential deleted and absent from logs (mocked NVIDIA NIM, real OS store)");
} finally {
  if (server?.exitCode === null) await call("delete").catch(() => {});
  await stop();
}
