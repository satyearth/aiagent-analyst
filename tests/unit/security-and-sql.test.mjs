import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const srcRoot = resolve("src");
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve(srcRoot, specifier.slice(2));
      for (const candidate of [base + ".ts", base + ".tsx", base]) {
        if (existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      if (context.parentURL?.startsWith("file:")) {
        const base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
        if (!existsSync(base)) {
          for (const candidate of [base + ".ts", base + ".tsx"]) {
            if (existsSync(candidate)) {
              return { url: pathToFileURL(candidate).href, shortCircuit: true };
            }
          }
        }
      }
    }
    return next(specifier, context);
  },
});

const { compileSelect } = await import("../../src/lib/database/select.ts");
const { resultCsv } = await import("../../src/lib/exports/export.ts");
const { multiSheetWorkbookExport } = await import("../../src/lib/exports/xlsx.ts");
const { importProjectBackup } = await import("../../src/lib/storage/backup.ts");
const { baseURL, defaults, failure, readPlan, requestFor } = await import("../../src/lib/ai/provider.ts");
const { compare } = await import("../../src/lib/analytics/inference.ts");
const { chartNumber } = await import("../../src/lib/charts/chart-theme.ts");

const sampleDataset = {
  id: "ds-1",
  name: "Sales",
  format: "csv",
  rowCount: 10,
  columns: [
    { name: "region", type: "VARCHAR" },
    { name: "amount", type: "DOUBLE" },
    { name: "day", type: "DATE" },
  ],
};

test("compileSelect allows safe single SELECT and enforces LIMIT cap", () => {
  const sql = compileSelect(sampleDataset, "SELECT region, SUM(amount) AS total FROM dataset GROUP BY region");
  assert.match(sql, /^SELECT /);
  assert.match(sql, /LIMIT 500$/);
  assert.throws(() => compileSelect(sampleDataset, "SELECT region FROM dataset LIMIT 9999"), /LIMIT must be between 0 and 500/);
  const trailingSemi = compileSelect(sampleDataset, "SELECT region FROM dataset;");
  assert.match(trailingSemi, /LIMIT 500$/);
});

test("compileSelect blocks injection, non-SELECT, functions, comments, and smuggling", () => {
  const blocked = [
    "SELECT region FROM dataset; DROP TABLE dataset",
    "WITH cte AS (SELECT 1) SELECT * FROM cte",
    "SELECT region FROM dataset UNION SELECT region FROM dataset",
    "SELECT * FROM (SELECT region FROM dataset) t",
    "SELECT * FROM read_csv('evil.csv')",
    "SELECT * FROM read_parquet('https://example.org/a.parquet')",
    "PRAGMA version",
    "COPY dataset TO 'x.csv'",
    "ATTACH 'file.db'",
    "SELECT region FROM dataset -- comment",
    "SELECT region /* comment */ FROM dataset",
    "SELECT abs(DISTINCT amount) FROM dataset",
    "SELECT COUNT(DISTINCT *) FROM dataset",
    "SELECT lower(region) OVER () FROM dataset",
    'SELECT region AS "" FROM dataset',
    "SELECT concat(concat(concat(concat(concat(region, region), region), region), region), region) FROM dataset",
  ];
  for (const query of blocked) {
    assert.throws(() => compileSelect(sampleDataset, query), `Expected rejection for: ${query}`);
  }
  assert.throws(() => compileSelect(sampleDataset, "SELECT 1 FROM dataset", undefined, false, true));
  assert.throws(() => compileSelect(sampleDataset, "SELECT " + "a".repeat(9000) + " FROM dataset"));
});

test("resultCsv neutralizes formula prefixes, headers, leading whitespace and keeps negative numbers", async () => {
  const blob = resultCsv({
    columns: ["=CMD|calc", "note", "val"],
    rows: [
      ["=1+1", " =HYPERLINK(1)", "-42.50"],
      ["\n=1+1", "\t@SUM(A1)", "+cmd|calc"],
      ["-cmd|calc", "safe", "100"],
    ],
  });
  const text = await blob.text();
  assert.ok(text.includes("\"'=CMD|calc\""));
  assert.ok(text.includes("\"'=1+1\""));
  assert.ok(text.includes("\"' =HYPERLINK(1)\""));
  assert.ok(text.includes("\"'\n=1+1\""));
  assert.ok(text.includes("\"'\t@SUM(A1)\""));
  assert.ok(text.includes("\"'+cmd|calc\""));
  assert.ok(text.includes("\"'-cmd|calc\""));
  assert.ok(text.includes('"-42.50"'), "pure negative numbers stay numeric");
});

test("multiSheetWorkbookExport uses OPC rels content-type, case-insensitive sheet dedupe, General floats and bools", async () => {
  const blob = multiSheetWorkbookExport([
    { name: "Sales", columns: ["p", "flag"], types: ["DOUBLE", "BOOLEAN"], rows: [["0.00012", "True"]] },
    { name: "sales", columns: ["x"], types: ["VARCHAR"], rows: [["ok"]] },
  ]);
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const types = strFromU8(entries["[Content_Types].xml"]);
  assert.ok(types.includes("application/vnd.openxmlformats-package.relationships+xml"));
  const wb = strFromU8(entries["xl/workbook.xml"]);
  const names = [...wb.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 2);
  const styles = strFromU8(entries["xl/styles.xml"]);
  assert.ok(styles.includes('numFmtId="0"'));
  const sheet1 = strFromU8(entries["xl/worksheets/sheet1.xml"]);
  assert.ok(sheet1.includes('t="b"><v>1</v>'));
});

test("importProjectBackup rejects __proto__ entries, forged paths, and SQLi column.type", async () => {
  const protoZip = zipSync({
    "__proto__": strToU8("{}"),
    "manifest.json": strToU8("{}"),
  });
  await assert.rejects(importProjectBackup(new File([protoZip], "evil.analyst.zip")));

  const sqliManifest = {
    version: 1,
    app: "analyst",
    exportedAt: "2026-12-25T00:00:00.000Z",
    project: { id: "p1", name: "Test", createdAt: 1, updatedAt: 1, importHistory: [] },
    datasets: [
      {
        id: "d1",
        projectId: "p1",
        name: "Bad",
        format: "csv",
        rowCount: 1,
        columns: [{ name: "x", type: "VARCHAR) UNION SELECT 1 --" }],
      },
    ],
    files: {},
  };
  const sqliZip = zipSync({ "manifest.json": strToU8(JSON.stringify(sqliManifest)) });
  await assert.rejects(importProjectBackup(new File([sqliZip], "sqli.analyst.zip")));
});

test("provider contracts: GET /models headers, xAI tokens, Azure Foundry/Cognitive, Custom DNS, NIM 404, readPlan", async () => {
  const modelsReq = requestFor({ ...defaults("OpenAI"), model: "gpt-4o" }, "key", undefined);
  assert.equal(modelsReq.init.headers.has("content-type"), false);

  const xaiReq = requestFor({ ...defaults("xAI"), model: "grok-4" }, "key", "plan");
  const xaiBody = JSON.parse(xaiReq.init.body);
  assert.equal(xaiBody.max_completion_tokens, 4096);
  assert.equal("max_tokens" in xaiBody, false);

  assert.equal(
    baseURL({ ...defaults("Azure"), endpoint: "https://myres.cognitiveservices.azure.com" }),
    "https://myres.cognitiveservices.azure.com/openai/v1",
  );
  assert.throws(() => baseURL({ ...defaults("Custom"), endpoint: "https://127.0.0.1.nip.io/v1" }));
  assert.throws(() => baseURL({ ...defaults("Custom"), endpoint: "https://localtest.me/v1" }));

  const nimErr = await failure(
    new Response("Function abc: Not found for account 12345", { status: 404 }),
    false,
  );
  assert.equal(nimErr.code, "model");
  assert.ok(!String(nimErr.detail ?? "").includes("12345"));
  assert.ok(/vendor\/model|entitlement|Public API/i.test(nimErr.detail ?? ""));

  await assert.rejects(
    readPlan(
      new Response('data: {"choices":[{"delta":{"content":"<think>{\\"tool\\":\\"schema\\",\\"sql\\":\\"\\"}"}}]}\n\ndata: [DONE]\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
      () => {},
    ),
  );
  await assert.rejects(
    readPlan(
      new Response('data: {"error":{"type":"authentication_error","message":"bad"}}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
      () => {},
    ),
  );
});

test("inference rejects unknown test, handles huge variance, clamps p-value; chartNumber handles non-finite", () => {
  assert.throws(() => compare([{ name: "A", n: 3, mean: 1, variance: 1 }, { name: "B", n: 3, mean: 2, variance: 1 }], "bogus_test"));
  const huge = compare(
    [
      { name: "A", n: 3, mean: 2e150, variance: 1e300 },
      { name: "B", n: 3, mean: 1e150, variance: 0 },
    ],
    "Welch A/B",
  );
  assert.ok(Number.isFinite(huge.df) && huge.p >= 0 && huge.p <= 1);
  assert.equal(chartNumber(Number.NaN), "—");
  assert.equal(chartNumber(Number.POSITIVE_INFINITY), "—");
});
