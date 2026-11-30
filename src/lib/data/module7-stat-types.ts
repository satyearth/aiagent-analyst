import type { Result } from "./analytics";

export const statMethods = {
  correlation: "Correlation and scatter",
  linear: "Simple linear regression",
  multiple: "Multiple linear regression",
  logistic: "Binary logistic regression",
  oneSample: "One-sample t-test",
  independent: "Independent t-test (equal variances)",
  welch: "Welch’s t-test (unequal variances)",
  paired: "Paired t-test",
  anova: "One-way ANOVA",
  chiSquare: "Chi-square test of independence",
  goodness: "Chi-square goodness of fit (equal proportions)",
  jarqueBera: "Jarque–Bera normality test",
  andersonDarling: "Anderson–Darling normality test",
  zScores: "Z-scores",
} as const;

export type StatMethod = keyof typeof statMethods;
export type StatCell = string | number | null;

export interface StatSettings {
  method: StatMethod;
  field: string;
  second: string;
  predictors: string[];
  matrix: string[];
  alpha: number;
  reference: number;
  alternative: "two-sided" | "less" | "greater";
  population: boolean;
  allowSample: boolean;
}

export interface StatInput {
  settings: StatSettings;
  columns: string[];
  rows: StatCell[][];
}

export interface StatOutput {
  result: Result;
  tables?: { title: string; result: Result }[];
  points?: { x: string; y: string; rows: [number, number][]; line?: [[number, number], [number, number]] };
  samples: number;
  assumptions: string;
  limitations: string;
  interpretation: string;
}
