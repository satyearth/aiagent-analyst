import { runStat } from "./module7-stat-math";
import type { StatInput } from "./module7-stat-types";

self.onmessage = (event: MessageEvent<StatInput>) => {
  try {
    self.postMessage({ output: runStat(event.data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "The statistical calculation failed." });
  }
};
