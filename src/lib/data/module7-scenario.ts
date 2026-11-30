import type { Dataset } from "./catalog";
import { database, identifier } from "./engine";
import { compileSelect } from "./select";
import { seekGoal, sensitivityBounds, validateScenario, type GoalPoint, type ScenarioSettings } from "./module7-scenario-math";

const blocked = /\b(?:sum|count|avg|min|max|median|stddev_samp|quantile_cont|corr|rank|dense_rank|row_number|lag|lead)\s*\(|\bover\s*\(/i;

export async function evaluateScenario(data: Dataset, settings: ScenarioSettings, signal: AbortSignal) {
  const selected = validateScenario(settings);
  const { variables, formula, target } = settings;
  const columns = variables.map(item => ({ name: item.name, type: "DOUBLE" }));
  const expression = compileSelect({ ...data, columns }, formula, undefined, true);
  const operators = expression.replace(/"(?:""|[^"])*"|'(?:''|[^'])*'/g, "");
  if (blocked.test(operators)) throw new Error("Scenario formulas use scalar variables, arithmetic and conditional functions.");

  signal.throwIfAborted();
  const connection = await (await database()).connect();
  const cancel = () => { void connection.cancelSent().catch(() => {}); };
  signal.addEventListener("abort", cancel);
  const names = columns.map(column => identifier(column.name)).join(", ");
  const evaluate = async (assumptions: number[][]) => {
    signal.throwIfAborted();
    const values = assumptions.map((row, i) => "(" + [i, ...row.map(value => "CAST(" + String(value) + " AS DOUBLE)")].join(", ") + ")").join(", ");
    const sql = "SELECT CASE WHEN isfinite(value) THEN value END AS value FROM (SELECT __scenario_index, TRY_CAST((" +
      expression + ") AS DOUBLE) AS value FROM (VALUES " + values + ") assumed(__scenario_index, " + names + ")) ordered ORDER BY __scenario_index";
    const result = await connection.query(sql);
    signal.throwIfAborted();
    return Array.from({ length: result.numRows }, (_, index) => result.getChildAt(0)!.get(index) as number | null);
  };
  const row = (value: number) => variables.map(item => item.id === selected.id ? value : item.base);
  try {
    const grid = sensitivityBounds(selected.min, selected.max, 128);
    const values = await evaluate([
      ...(["worst", "base", "best"] as const).map(key => variables.map(variable => variable[key])),
      ...grid.map(row),
    ]);
    const scenarios = values.slice(0, 3);
    const points: GoalPoint[] = grid.map((value, index) => ({ input: value, output: values[index + 3] }));
    const evaluatePoint = async (input: number) => (await evaluate([row(input)]))[0];
    const goal = await seekGoal(points, target, selected.base, evaluatePoint, signal);
    const breakEven = target === 0 ? goal : await seekGoal(points, 0, selected.base, evaluatePoint, signal);
    return { scenarios, points, goal, breakEven };
  } finally {
    signal.removeEventListener("abort", cancel);
    await connection.close();
  }
}
