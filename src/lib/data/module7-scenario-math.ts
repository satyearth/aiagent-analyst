export interface ScenarioVariable {
  id: string;
  name: string;
  min: number;
  max: number;
  base: number;
  best: number;
  worst: number;
}
export interface ScenarioSettings {
  name: string;
  formula: string;
  variables: ScenarioVariable[];
  selected: string;
  target: number;
}

export function validateScenario(settings: ScenarioSettings) {
  if (!settings.formula.trim() || settings.formula.length > 512) throw new Error("Enter a formula of 1–512 characters.");
  if (settings.variables.length < 1 || settings.variables.length > 12) throw new Error("Use 1–12 scenario variables.");
  const names = new Set<string>();
  for (const variable of settings.variables) {
    const label = variable.name.toLowerCase();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(variable.name)) throw new Error("Variable names start with a letter and can contain letters, digits and underscores.");
    if (names.has(label)) throw new Error("Variable names must be unique.");
    if (![variable.min, variable.max, variable.base, variable.best, variable.worst].every(Number.isFinite)) {
      throw new Error("Every variable requires finite scenario values and bounds.");
    }
    if (variable.min >= variable.max || !Number.isFinite(variable.max - variable.min)) {
      throw new Error("Each slider needs ascending finite bounds.");
    }
    if ([variable.base, variable.best, variable.worst].some(value => value < variable.min || value > variable.max)) {
      throw new Error("Each scenario value must be within its variable’s bounds.");
    }
    names.add(label);
  }
  if (!Number.isFinite(settings.target)) throw new Error("Enter a finite target.");
  const variable = settings.variables.find(item => item.id === settings.selected);
  if (!variable) throw new Error("Select an assumption for sensitivity and goal seek.");
  return variable;
}

export function sensitivityBounds(min: number, max: number, steps: number) {
  return Array.from({ length: steps + 1 }, (_, index) => index === steps ? max : min + (max - min) * (index / steps));
}

export interface GoalPoint { input: number; output: number | null }

export async function seekGoal(
  points: GoalPoint[],
  target: number,
  base: number,
  evaluate: (input: number) => Promise<number | null>,
  signal?: AbortSignal,
) {
  const tolerance = 1e-8 * Math.max(1, Math.abs(target));
  const exact = points.filter(point => point.output !== null && Math.abs(point.output - target) <= tolerance)
    .sort((a, b) => Math.abs(a.input - base) - Math.abs(b.input - base))[0];
  if (exact) return exact;
  const brackets: { left: number; right: number; leftError: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const low = points[i - 1], high = points[i];
    if (low.output === null || high.output === null) continue;
    if (Math.sign(low.output - target) !== Math.sign(high.output - target)) {
      brackets.push({ left: low.input, right: high.input, leftError: low.output - target });
    }
  }
  const distance = (interval: { left: number; right: number }) => Math.abs((interval.left + interval.right) / 2 - base);
  brackets.sort((a, b) => distance(a) - distance(b));
  for (const candidate of brackets.slice(0, 4)) {
    let { left, right, leftError } = candidate;
    for (let step = 0; step < 48; step++) {
      signal?.throwIfAborted();
      const input = left + (right - left) / 2;
      if (input === left || input === right) break;
      const output = await evaluate(input);
      if (output === null) break;
      const error = output - target;
      if (Math.abs(error) <= tolerance) return { input, output };
      if (Math.sign(error) === Math.sign(leftError)) { left = input; leftError = error; }
      else right = input;
    }
  }
  return undefined;
}
