import test from "node:test";
import assert from "node:assert/strict";
import { chartFinding } from "../../src/lib/analytics/findings.ts";
import { worksheetCache } from "../../src/lib/cleaning/worksheet-cache.ts";
import { understandDataset } from "../../src/lib/analytics/semantic-analysis.ts";

test("only additive nonnegative breakdowns receive contribution percentages", () => {
  const rows = [["East","75"],["West","25"]];
  assert.match(chartFinding(rows, "bar", "visits", true), /East accounted for 75%/);
  assert.doesNotMatch(chartFinding(rows, "bar", "mean", false), /%/);
  assert.doesNotMatch(chartFinding([["A","5"],["B","-1"]], "bar", "change", true), /%/);
  assert.equal(chartFinding([["A","5"],["B",null]], "bar", "total", true), undefined);
});

test("trends compare adjacent observations without dividing by zero", () => {
  const rows = ["0","0","0","10","11"].map((v,i) => ["Day " + i,v]);
  const finding = chartFinding(rows, "line", "Output", true);
  assert.match(finding, /rose by 10 from Day 2 to Day 3/);
  assert.match(finding, /median absolute change/);
  assert.doesNotMatch(finding, /%|Infinity/);
});

test("checks reuse pending work, retry failures and invalidate replacement sheets", async () => {
  let calls = 0;
  const scan = worksheetCache(async () => {
    if (++calls === 1) throw Error("interrupted");
    return calls;
  });
  const sheet = { id: "same", storageKey: "a" };
  await assert.rejects(scan(sheet));
  const pending = scan(sheet);
  assert.equal(scan({ ...sheet }), pending);
  assert.equal(await pending, 2);
  assert.equal(await scan({ ...sheet, storageKey: "b" }), 3);
});

test("marketing events are additive and rates and cumulative values remain separate", () => {
  const names = ["Clicks","Impressions","Conversions","Cumulative sales","Average sales","Cost per click","Response time (minutes)","Headcount"];
  const result = understandDataset({rowCount:20,columns:names.map(name => ({name,type:"DOUBLE"}))});
  assert.deepEqual(result.additiveFields.map(f => f.name), names.slice(0,3));
  assert.notEqual(result.fields[6].subtype, "date");
});
