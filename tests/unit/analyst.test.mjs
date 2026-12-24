import test from "node:test";
import assert from "node:assert/strict";
import { baseURL, defaults, names, planSchema, requestFor, readPlan } from "../../src/lib/ai/provider.ts";
import { jsonRows } from "../../src/lib/parsing/json.ts";

for (const provider of names) {
  test(provider + " · synthetic plan contract", async () => {
    const config = defaults(provider);
    const plan = { tool: "schema", sql: "" };
    if (provider === "WebLLM") {
      assert.equal(baseURL(config), "");
      assert.deepEqual(planSchema.parse(plan), plan);
      return;
    }
    if (provider === "Azure") config.endpoint = "https://example.openai.azure.com";
    if (provider === "Custom") config.endpoint = "https://example.com/v1";
    config.tools = true;
    config.model = "example";
    const key = crypto.randomUUID();
    const discovery = requestFor(config, key);
    assert.ok(discovery.url.endsWith("/models"));
    const { url, init } = requestFor(config, key, "test");
    assert.ok(!url.includes(key) && !init.body.includes(key));
    const anthropic = provider === "Anthropic";
    assert.ok(init.headers.has(anthropic ? "x-api-key" : provider === "Azure" ? "api-key" : "Authorization"));
    assert.equal(JSON.parse(init.body).tools.length, 1);
    const chunks = ["{", '"tool":"schema",', '"sql":""}'].map((part) => {
      const event = anthropic
        ? { delta: { partial_json: part } }
        : { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: part } }] } }] };
      return "data: " + JSON.stringify(event) + "\r\n";
    });
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(chunks.join(""))) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    assert.deepEqual(await readPlan(new Response(stream), () => {}), plan);
  });
}
test("reject unknown tools and invalid destinations", () => {
  assert.throws(() => planSchema.parse({ tool: "write", sql: "" }));
  assert.throws(() => baseURL({ ...defaults("Azure"), endpoint: "https://example.org" }));
  assert.throws(() => baseURL({ ...defaults("Custom"), endpoint: "http://localhost" }));
});
test("JSON and JSON Lines align sparse keys and nested objects", async () => {
  const rows = [{ a: 1 }, { b: [2], a: 3 }];
  const expected = [
    ["a", "b"],
    ["1", null],
    ["3", "[2]"],
  ];
  assert.deepEqual(await jsonRows(new Blob([JSON.stringify(rows)]), "json"), expected);
  assert.deepEqual(
    await jsonRows(new Blob([rows.map((row) => JSON.stringify(row)).join("\n")]), "jsonl"),
    expected,
  );
  await assert.rejects(jsonRows(new Blob(["[1]"]), "json"));
});

import { forecast } from "../../src/lib/analytics/forecast.ts";
test("rolling forecast compares training-only predictions", () => {
  const result = forecast([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(result.trials, 3);
  assert.equal(result.best.mae, 1);
  assert.equal(result.best.rmse, 1);
  assert.deepEqual(result.predictions, [9, 9, 9]);
  const months = Array.from({ length: 24 }, (_, i) => i % 12);
  assert.deepEqual(forecast(months).predictions, [0, 1, 2]);
  assert.throws(() => forecast([1, NaN]));
});

import { compare, independence } from "../../src/lib/analytics/inference.ts";
test("independent inference reference values", () => {
  const a = { name: "A", mean: 3, n: 5, variance: 2.5 };
  const b = { ...a, name: "B", mean: 5 };
  const paired = compare([a, b], "Welch A/B");
  assert.equal(paired.t, -2);
  assert.ok(Math.abs(paired.p - 0.08051624) < 1e-6);
  assert.equal(compare([a, b], "ANOVA").F, 4);
  assert.ok(Math.abs(compare([a], "One-sample Z", 3, 1).p - 1) < 1e-8);
  const table = [
    ["a", "x", "10"],
    ["a", "y", "20"],
    ["b", "x", "20"],
    ["b", "y", "10"],
  ];
  assert.ok(Math.abs(independence(table).chiSquared - 20 / 3) < 1e-9);
  assert.throws(() => compare([a], "Welch A/B"));
});

import { offlineQuery } from "../../src/lib/agent/offline.ts";
test("offline planning preserves identifiers and rejects ambiguous columns", () => {
  const fields = [{ name: "Sales Amount" }, { name: "Region" }];
  assert.equal(
    offlineQuery(fields, "Show total sales amount by region?").sql,
    'SELECT "Region", sum("Sales Amount") AS "Value" FROM dataset GROUP BY "Region" ORDER BY "Value" DESC, "Region" LIMIT 500',
  );
  assert.throws(() => offlineQuery([...fields, { name: "sales_amount" }], "total sales amount"));
  assert.equal(
    offlineQuery(fields, "sum of sales amount").sql,
    'SELECT sum("Sales Amount") AS "Value" FROM dataset',
  );
});

test("reject malformed plans, oversized streams and parallel tool calls", async () => {
  const events = [
    { choices: [{ delta: { content: "not JSON" } }] },
    { choices: [{ delta: { content: "x".repeat(16385) } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [{ function: { arguments: JSON.stringify({ tool: "summary", sql: "" }) } }, {}],
          },
        },
      ],
    },
    { error: { message: "interrupted" } },
  ];
  for (const event of events) {
    await assert.rejects(readPlan(new Response("data: " + JSON.stringify(event)), () => {}));
  }
});

test("endpoints bound to presets and study plans retain their field order", () => {
  assert.equal(
    baseURL({ ...defaults("OpenAI"), endpoint: "https://example.com" }),
    "https://api.openai.com/v1",
  );
  const request = { tool: "study", sql: "", method: "Linear regression", fields: ["cost", "units"] };
  assert.deepEqual(planSchema.parse(request), request);
  assert.throws(() => planSchema.parse({ ...request, answer: "unverified" }));
});

test("JSON protects identifiers, limits and unsafe integers", async () => {
  const textFields = new Set();
  const rows = await jsonRows(new Blob(['[{"id":"0001","date":"2025-01-02"}]']), "json", textFields);
  assert.equal(rows[1][0], "0001");
  assert.deepEqual(Array.from(textFields), ["id"]);
  await assert.rejects(jsonRows(new Blob(['[{"id":9007199254740993}]']), "json"));
  await assert.rejects(jsonRows({ size: 32 * 1024 * 1024 + 1 }, "json"), /32 MiB/);
  await assert.rejects(jsonRows(new Blob(['[{"id":1,"ID":2}]']), "json"));
});

test("edge cases reject invalid or insufficient inputs", () => {
  const constant = { name: "A", mean: 5, n: 8, variance: 0 };
  const varied = { name: "B", mean: 7, n: 8, variance: 1 };
  assert.throws(() => compare([constant], "One-sample t"), /standard error must be positive/);
  assert.throws(() => compare([constant, constant], "ANOVA"), /within-group variation/);
  assert.throws(() => compare([], "One-sample t"), /1–100 groups/);
  assert.throws(
    () => compare(Array.from({ length: 101 }, () => varied), "ANOVA"),
    /1–100 groups/,
  );
  assert.throws(() => compare([varied], "One-sample Z", 0, -1), /positive population/);
  assert.throws(
    () => independence([["a", "x", "3"], ["a", "y", "3"], ["b", "x", "3"], ["b", "y", "3"]]),
    /below five/,
  );
  assert.throws(() => independence([["a", "x", "10"]]), /2 or more levels/);
  assert.throws(() => forecast([1, 2, 3, 4, 5, 6, 7, 8]), /at least nine/);
  assert.throws(() => forecast([1, 2, 3, 4, 5, 6, 7, 8, 9], 13), /1–12/);
  assert.throws(() => forecast([1, 2, 3, 4, 5, 6, 7, 8, 9], 0), /1–12/);
});

import { upstream } from "../../src/lib/ai/provider.ts";
test("provider retry policy honours transient statuses and cancellation", async () => {
  const original = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
      init?.signal?.throwIfAborted();
      calls += 1;
      return new Response("{}", { status: calls === 1 ? 429 : 200 });
    };
    const config = { ...defaults("OpenAI"), model: "example" };
    const response = await upstream(config, crypto.randomUUID(), new AbortController().signal, "x");
    assert.equal(response.status, 200);
    assert.equal(calls, 2);

    calls = 0;
    globalThis.fetch = async (_url, init) => {
      init?.signal?.throwIfAborted();
      calls += 1;
      return new Response("{}", { status: 500 });
    };
    const failed = await upstream(config, crypto.randomUUID(), new AbortController().signal, "x");
    assert.equal(failed.status, 500);
    assert.equal(calls, 1);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(upstream(config, crypto.randomUUID(), controller.signal, "x"));
  } finally {
    globalThis.fetch = original;
  }
});

test("streaming plans survive fragmentation and reject oversized single events", async () => {
  const plan = JSON.stringify({ tool: "sql", sql: "SELECT 1 AS one FROM dataset LIMIT 1" });
  const event = "data: " + JSON.stringify({ choices: [{ delta: { content: plan } }] }) + "\r\n";
  const bytes = new TextEncoder().encode(event);
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
      controller.close();
    },
  });
  const parsed = await readPlan(new Response(stream), () => {});
  assert.equal(parsed.sql, "SELECT 1 AS one FROM dataset LIMIT 1");
  const huge = "data: " + JSON.stringify({ choices: [{ delta: { content: "x".repeat(70000) } }] });
  await assert.rejects(readPlan(new Response(huge), () => {}), /too large|exceeds/);
});
