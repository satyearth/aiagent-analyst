import test from "node:test";
import assert from "node:assert/strict";
import { selectVerifiedFacts, validateAiAdvice } from "../../src/lib/intelligence/schema.ts";

test("no verified facts or out-of-range references suppress model text",()=>{
  assert.equal(selectVerifiedFacts('{"indices":[0]}',[]),undefined);
  assert.equal(selectVerifiedFacts('{"indices":[8]}',Array(9).fill("fact")),undefined);
  assert.equal(selectVerifiedFacts('{"indices":[0,0]}',["first"]),"first");
});

test("validateAiAdvice enforces real schema, column types, and blocks fabricated identifiers/ops", () => {
  const cols = [
    { name: "Order ID", type: "VARCHAR" },
    { name: "Revenue", type: "DOUBLE" },
    { name: "Region", type: "VARCHAR" },
  ];

  const payload = JSON.stringify({
    workbookContext: "Regional retail orders",
    ambiguousColumns: [
      { column: "Region", meaning: "Sales territory" },
      { column: "FakeCol", meaning: "Hallucinated field" },
    ],
    cleaningRecommendations: [
      { column: "Region", operation: "Trim whitespace", reason: "Extra spaces" },
      { column: "NonExistent", operation: "Remove duplicates", reason: "Drop" },
    ],
    suggestedKpis: [
      { title: "Total Revenue", column: "Revenue", aggregation: "sum" },
      { title: "Sum Order ID", column: "Order ID", aggregation: "sum" },
      { title: "Missing Col", column: "Profit", aggregation: "sum" },
    ],
    suggestedCharts: [
      { title: "Revenue by Region", kind: "bar", dimension: "Region", measure: "Revenue" },
      { title: "Bad chart", kind: "bar", dimension: "FakeDim", measure: "Revenue" },
    ],
    analyticalQuestions: ["Which region leads in total revenue?"],
    narrativeSummary: "Summarizes regional sales.",
  });

  const valid = validateAiAdvice("```json\n" + payload + "\n```", cols);
  assert.ok(valid);
  assert.equal(valid.ambiguousColumns.length, 1);
  assert.equal(valid.ambiguousColumns[0].column, "Region");
  assert.equal(valid.cleaningRecommendations.length, 1);
  assert.equal(valid.suggestedKpis.length, 1);
  assert.equal(valid.suggestedKpis[0].title, "Total Revenue");
  assert.equal(valid.suggestedCharts.length, 1);
});

test("model may select only supplied facts",()=>{
  const facts=["Observed 5 records","West led"];
  assert.equal(selectVerifiedFacts('{"indices":[1,0]}',facts),"West led Observed 5 records");
  for(const text of ['{"indices":[2]}','{"indices":[0],"claim":"wrong"}',"Revenue 123"]) assert.equal(selectVerifiedFacts(text,facts),undefined);
});

test("validateAiAdvice rejects malformed JSON or unsafe operations cleanly", () => {
  const cols = [{ name: "Amount", type: "DOUBLE" }];
  assert.equal(validateAiAdvice("DELETE FROM dataset;", cols), null);
  assert.equal(validateAiAdvice('{"workbookContext":"x","cleaningRecommendations":[{"column":"Amount","operation":"DROP TABLE","reason":"x"}]}', cols), null);
});
