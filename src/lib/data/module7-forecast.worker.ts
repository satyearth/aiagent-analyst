import { forecast, type ForecastOptions } from "./module7-forecast-math";

self.onmessage = (event: MessageEvent<{ values: number[]; options: ForecastOptions }>) => {
  try {
    self.postMessage({ result: forecast(event.data.values, event.data.options) });
  } catch (error) {
    self.postMessage({ error: (error as Error).message });
  }
};
