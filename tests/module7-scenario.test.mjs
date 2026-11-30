import assert from "node:assert/strict";
import { test } from "node:test";
import { seekGoal, sensitivityBounds, validateScenario } from "../src/lib/data/module7-scenario-math.ts";

const variable = { id: "x", name: "units", min: 0, max: 12, worst: 2, base: 4, best: 10 };
const settings = { name: "Test", formula: "units * 3 - 2", variables: [variable], target: 2, selected: variable.id };

test("scenario assumptions and bounds are validated", () => {
  assert.equal(validateScenario(settings), variable);
  assert.throws(() => validateScenario({ ...settings, variables: [variable, { ...variable, name: "UNITS" }] }), /unique/);
  assert.throws(() => validateScenario({ ...settings, variables: [{ ...variable, base: 13 }] }), /bounds/);
  assert.throws(() => validateScenario({ ...settings, variables: [{ ...variable, max: Infinity }] }), /finite/);
  assert.throws(() => validateScenario({ ...settings, selected: "missing" }), /Select an assumption/);
});

test("goal seek converges on a non-grid target and break-even", async () => {
  const evaluate = async x => x * 3 - 2;
  const points = await Promise.all(sensitivityBounds(0, 12, 128).map(async input => ({ input, output: await evaluate(input) })));
  const goal = await seekGoal(points, settings.target, variable.base, evaluate);
  assert.ok(Math.abs(goal.input - 4 / 3) < 1e-7);
  const breakEven = await seekGoal(points, 0, variable.base, evaluate);
  assert.ok(Math.abs(breakEven.input - 2 / 3) < 1e-7);
  assert.equal(await seekGoal(points, 100, variable.base, evaluate), undefined);
});

test("crossing a step discontinuity does not report a false solution", async () => {
  const step = async x => x >= 3.14 ? 20 : 0;
  const points = [{ input: 0, output: 0 }, { input: 12, output: 20 }];
  assert.equal(await seekGoal(points, 10, 3, step), undefined);
});

test("goal seek honors cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  const points = [{ input: 0, output: 0 }, { input: 12, output: 12 }];
  await assert.rejects(seekGoal(points, 5, 4, async input => input, controller.signal), { name: "AbortError" });
});
