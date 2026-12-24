// Drives the local API bridge with a mocked NVIDIA NIM and the real OS credential store.
// Needs a production build, a free port 3000 and an unlocked credential store.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { defaults, readPlan } from "../../src/lib/ai/provider.ts";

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
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3000"],
    { env, windowsHide: true },
  );
  server.stdout.on("data", (chunk) => (logs += chunk));
  server.stderr.on("data", (chunk) => (logs += chunk));
  for (let i = 0; i < 120 && !logs.includes("Ready"); i++) {
    if (server.exitCode !== null) break;
    await delay(250);
  }
  assert.ok(logs.includes("Ready"), "Server did not start: " + logs);
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode) return;
  const exited = once(server, "exit");
  server.kill();
  await exited;
  logs = logs.replaceAll("Ready", "");
}
const saved = async () => JSON.parse((await call("status")).text).saved;
const test = async (patch, extra) => call("plan", patch, { prompt: "test", ...extra });

try {
  await start();
  assert.equal(await saved(), false);
  assert.equal((await test()).failure, "no_key");
  assert.deepEqual(
    JSON.parse((await call("models")).text).data.map((model) => model.id),
    ["org/chat-b", "org/chat-a", "org/embed-1"],
  );
  assert.equal((await test({}, { key: "wrong" })).failure, "auth");
  assert.equal((await call("save", {}, { key: secret })).status, 200);
  assert.equal(await saved(), true);

  await stop();
  await start();
  assert.equal(await saved(), true);
  const connected = await test();
  assert.equal(connected.status, 200);
  assert.deepEqual(await readPlan(new Response(connected.text), () => {}), { tool: "schema", sql: "" });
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
