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
    assert.equal(new URL(discovery.url).pathname.endsWith("/models"), true);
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
    const json = requestFor({ ...config, stream: false }, key, "test");
    assert.equal(JSON.parse(json.init.body).stream, false);
    const message = { tool_calls: [{ function: { name: "analyze", arguments: JSON.stringify(plan) } }] };
    const body = anthropic ? { content: [{ type: "tool_use", name: "analyze", input: plan }] } : { choices: [{ message }] };
    assert.deepEqual(await readPlan(Response.json(body), () => {}), plan);
    const content = JSON.stringify(plan);
    const text = anthropic ? { content: [{ type: "text", text: content }] } : { choices: [{ message: { content } }] };
    assert.deepEqual(await readPlan(new Response(JSON.stringify(text, null, 2)), () => {}), plan);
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
  assert.throws(() => compare([{...a, n: NaN}], "One-sample t"));
  assert.throws(() => compare([a], "One-sample Z", 3, Infinity));
  assert.throws(() => compare([a,b], "One-sample t"));
  assert.deepEqual(independence([...table.slice(1), ["a","x","3"], ["a","x","7"]]), independence(table));
  assert.throws(() => independence([...table, ["b","x","-1"]]));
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
    () =>
      compare(
        Array.from({ length: 101 }, () => varied),
        "ANOVA",
      ),
    /1–100 groups/,
  );
  assert.throws(() => compare([varied], "One-sample Z", 0, -1), /positive population/);
  assert.throws(
    () =>
      independence([
        ["a", "x", "3"],
        ["a", "y", "3"],
        ["b", "x", "3"],
        ["b", "y", "3"],
      ]),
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
  await assert.rejects(
    readPlan(new Response(huge), () => {}),
    /too large|exceeds/,
  );
});

import { classify, deadline, explain, modelIds, needsKey, ProviderError } from "../../src/lib/ai/provider.ts";
test("NVIDIA NIM requests use the documented endpoints and bearer key", () => {
  const config = { ...defaults("NVIDIA NIM"), model: "org/chat" };
  const listing = requestFor(config, " key-value\n");
  assert.equal(listing.url, "https://integrate.api.nvidia.com/v1/models");
  assert.equal(listing.init.headers.get("authorization"), "Bearer key-value");
  const chat = requestFor(config, "key-value", "test");
  assert.equal(chat.url, "https://integrate.api.nvidia.com/v1/chat/completions");
  const body = JSON.parse(chat.init.body);
  assert.equal(body.model, "org/chat");
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, 4096);
  assert.equal(needsKey("NVIDIA NIM", true), false);
  assert.equal(needsKey("NVIDIA NIM", false), true);
  const openai = JSON.parse(requestFor({ ...defaults("OpenAI"), model: "m" }, "k", "test").init.body);
  assert.equal(openai.max_completion_tokens, 4096);
  assert.equal("max_tokens" in openai, false);
});

test("provider failures are classified without exposing the response", () => {
  // Bodies marked live were returned to unauthenticated or invalid-key requests on 24 December 2026.
  for (const [status, body, expected] of [
    [401, '{"status":401,"title":"Unauthorized"}', "auth"],
    [404, "404 page not found", "model"], // live: NVIDIA NIM
    [410, '{"title":"Gone","detail":"The model has reached its end of life"}', "model"], // live: NVIDIA NIM
    [400, '{"error":"Incorrect API key provided."}', "auth"], // live: xAI
    [400, '{"error":{"message":"Please pass a valid API key"}}', "auth"], // live: Gemini
    [403, '{"detail":"Not authenticated"}', "auth"], // live: Cerebras
    [403, "{}", "permission"],
    [400, '{"error":{"message":"Model Not Exist"}}', "model"],
    [400, '{"error":{"message":"max_tokens is not valid for this model"}}', "request"],
    [422, "{}", "request"],
    [402, "{}", "quota"],
    [429, '{"error":{"code":"insufficient_quota"}}', "quota"],
    [429, "{}", "rate"],
    [503, "{}", "unavailable"],
    [504, "{}", "timeout"],
  ])
    assert.equal(classify(status, body), expected, status + " " + body);
  assert.equal(classify(404, "", true), "listing");
  const config = { ...defaults("NVIDIA NIM"), model: "org/missing" };
  assert.match(explain(config, new ProviderError("model", 404)), /org\/missing.*HTTP 404/);
  assert.match(explain(config, new ProviderError("timeout")), /60 seconds/);
});

test("model lists accept each provider shape and omit non-chat models", () => {
  assert.deepEqual(modelIds({ data: [{ id: "b" }, { id: "a" }, { id: "a" }, { id: "org/embed-1" }, {}] }), [
    "a",
    "b",
  ]);
  assert.deepEqual(
    modelIds([
      { id: "chat", type: "chat" },
      { id: "picture", type: "image" },
    ]),
    ["chat"],
  );
  assert.deepEqual(modelIds({ data: [{ id: "models/gemini-example" }] }), ["gemini-example"]);
  assert.deepEqual(modelIds({ data: [{ id: "ocr", capabilities: { completion_chat: false } }] }), []);
  assert.throws(() => modelIds({ error: {} }), { code: "listing" });
});

test("NIM discovery excludes listed completion-only and routing models without probing chat", () => {
  const data = ["bigcode/starcoder2-15b", "nvidia/nemotron-3.5-decision-8b",
    "perplexity-ai/pplx-decider-v1.3", "org/new-chat"].map(id => ({id}));
  assert.deepEqual(modelIds({data}, "NVIDIA NIM"), ["org/new-chat"]);
  assert.deepEqual(modelIds([{id:"media",architecture:{output_modalities:["image"]}}, {id:"old", active:false}]), []);
  assert.equal(classify(403, '{"detail":"Authorization failed"}'), "auth");
  assert.equal(classify(403, "not authorized to access this resource"), "permission");
});

test("Together keeps pre-upgrade vault bindings; Azure accepts resource and Foundry endpoints", () => {
  assert.equal(baseURL(defaults("Together")), "https://api.together.ai/v1");
  assert.equal(baseURL({...defaults("Together"), endpoint:"https://api.together.xyz/v1"}), "https://api.together.xyz/v1");
  assert.equal(baseURL({...defaults("Azure"), endpoint:"https://demo.services.ai.azure.com/"}), "https://demo.services.ai.azure.com/openai/v1");
});

test("SSE end marker finishes a plan even on an open connection", async () => {
  const plan = {tool:"schema", sql:""};
  const event = {choices:[{delta:{content:JSON.stringify(plan)}}]};
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`));
    },
  }));
  assert.deepEqual(await readPlan(response, () => {}), plan);
});

test("plans tolerate reasoning text and report stream errors", async () => {
  const sse = (...events) => new Response(events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""));
  const delta = (value) => ({ choices: [{ delta: value }] });
  const plan = '{"tool":"schema","sql":""}';
  const read = (...events) => readPlan(sse(...events), () => {});
  const expected = { tool: "schema", sql: "" };
  assert.deepEqual(await read(delta({ reasoning_content: "{" }), delta({ content: plan })), expected);
  assert.deepEqual(await read(delta({ content: "<think>{x}</think>\n" + plan })), expected);
  assert.deepEqual(
    await read(delta({ content: "Checking" }), delta({ tool_calls: [{ function: { arguments: plan } }] })),
    expected,
  );
  await assert.rejects(read({ error: { code: 429 } }), { code: "rate" });
  await assert.rejects(read(delta({ content: "" })));
});

test("the timeout measures silence, and cancellation keeps its own reason", async () => {
  const limit = deadline(0.2, new AbortController().signal);
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    limit.touch();
  }
  assert.equal(limit.signal.aborted, false);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(limit.signal.reason.code, "timeout");
  limit.stop();
  const cancel = new AbortController();
  const other = deadline(5, cancel.signal);
  cancel.abort();
  assert.equal(other.signal.reason.name, "AbortError");
  other.stop();
});
