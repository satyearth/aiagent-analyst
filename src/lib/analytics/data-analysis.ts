import { aggregate, finite, numeric, query, type Mapping, type Result } from "@/lib/analytics/analytics";
import { buildSignalsFromSample, understandDataset, words } from "@/lib/analytics/semantic-analysis";
import type { Dataset } from "@/lib/storage/catalog";
import type { Step } from "@/lib/cleaning/cleaning-options";
import { ensureTable, identifier, page, table } from "@/lib/database/engine";
import { parsedDate, parsedNumber } from "@/lib/cleaning/cleaning";
import { buildRecommendations, computeDeepProfile, type ProfilingIssue } from "@/lib/cleaning/profiling";

interface Metric {
  title: string;
  value: string;
  note: string;
  mapping?: Mapping;
}

interface Plot {
  title: string;
  note: string;
  result: Result;
  mapping: Mapping;
  finding?: string;
}

export interface QualityFixChoice {
  id: string;
  label: string;
  consequence: string;
  recommended?: boolean;
  requiresDecision?: boolean;
  step: Step;
}

export interface BeginnerQualityItem {
  issue: ProfilingIssue;
  category: "safe" | "format" | "decision" | "notice";
  title: string;
  explanation: string;
  choices: QualityFixChoice[];
}

export const rowPage = { search: "", filters: [], sorting: [], offset: 0, limit: 12 };

function plainDescription(issue: ProfilingIssue): string {
  switch (issue.kind) {
    case "duplicates":
      return "These records match in every field. Confirm that repeated records are unintended before removing them.";
    case "fuzzy_duplicates":
      return "Records look nearly identical with slight capitalization or spacing differences. Review examples before merging so distinct entries are kept.";
    case "missing":
      return `${issue.affectedCount.toLocaleString()} blank entries appear in ${issue.column}. Blank values are excluded from averages and flagged in results unless you choose otherwise.`;
    case "whitespace":
      return `Extra leading or trailing spaces in ${issue.column} can split identical labels or break table matches.`;
    case "inconsistent_categories":
      return `Values in ${issue.column} vary in capitalization or spacing (for example, "sales" vs "Sales"). Standardizing keeps group totals accurate.`;
    case "inconsistent_type":
      return `${issue.column} mixes formats or stores formatted numbers/dates as text.`;
    case "outliers":
      return `Some numbers in ${issue.column} sit far above or below typical values. Review them carefully—they may be real extremes or entry typos.`;
    case "empty_column":
      return `${issue.column} has no values in any row.`;
    case "pii":
      return `${issue.column} appears to contain personal details. Data stays strictly on this device.`;
  }
}

export async function checkQuality(data: Dataset) {
  await ensureTable(data);
  const [profile, sample] = await Promise.all([
    computeDeepProfile(data),
    page(data, { search: "", filters: [], sorting: [], offset: 0, limit: 400 }).catch(() => ({ rows: [] as (string | null)[][] })),
  ]);
  const signals = sample.rows.length
    ? buildSignalsFromSample(data.columns, sample.rows)
    : undefined;
  const semantic = understandDataset(data, undefined, signals);
  const idOrText = new Set(
    semantic.fields
      .filter(f => ["identifier", "person_name", "generic", "date"].includes(f.subtype))
      .map(f => f.name),
  );
  const numericFields = semantic.fields.filter(f => numeric(f.type) && f.aggregatable);

  const rawIssues = buildRecommendations(profile, data).filter(
    issue => issue.kind !== "outliers" || !idOrText.has(issue.column),
  );

  // Detect 100% blank rows, formula errors (#N/A, #VALUE!, etc.), and invisible/repeated spacing
  let blankRows = 0;
  try {
    const emptyCond = data.columns
      .map(c => `(${identifier(c.name)} IS NULL OR trim(CAST(${identifier(c.name)} AS VARCHAR)) = '')`)
      .join(" AND ");
    if (emptyCond) {
      const res = await query(data, `SELECT count(*) FROM ${table(data.id)} WHERE ${emptyCond}`);
      blankRows = Number(res.rows[0]?.[0] ?? 0);
    }
  } catch { blankRows = 0; }

  const extraIssues: ProfilingIssue[] = [];
  const coveredColumns = new Set(rawIssues.filter(i => i.kind === "inconsistent_type").map(i => i.column));

  if (blankRows > 0 && data.columns[0]) {
    extraIssues.push({
      id: "blank-rows",
      column: data.columns[0].name,
      kind: "missing",
      severity: "low",
      title: `${blankRows.toLocaleString()} completely blank ${blankRows === 1 ? "row" : "rows"}`,
      description: "Rows where every single column is empty.",
      affectedCount: blankRows,
      suggestedOp: "Drop blank rows",
      whereSql: data.columns.map(c => `(${identifier(c.name)} IS NULL OR trim(CAST(${identifier(c.name)} AS VARCHAR)) = '')`).join(" AND "),
    });
  }

  const formulaErrCols = new Set<string>();
  const formulaErrCounts = new Map<string, number>();
  const hiddenCharCols = new Map<string, number>();
  for (const col of data.columns.slice(0, 30)) {
    if (!/VARCHAR|TEXT|STRING/i.test(col.type)) continue;
    const cid = identifier(col.name);
    try {
      const r = await query(
        data,
        `SELECT count(*) FILTER (WHERE regexp_matches(upper(trim(${cid})), '^#(N/A|REF!|VALUE!|NAME\\?|DIV/0!|NUM!|NULL!|SPILL!|CALC!)$')), count(*) FILTER (WHERE regexp_matches(${cid}, '[\\x00-\\x1F\\x7F\\u200B-\\u200D\\uFEFF]') OR ${cid} <> regexp_replace(${cid}, '\\s+', ' ', 'g')) FROM ${table(data.id)}`,
      );
      const ferr = Number(r.rows[0]?.[0] ?? 0);
      const hidden = Number(r.rows[0]?.[1] ?? 0);
      if (ferr > 0) {
        formulaErrCols.add(col.name);
        formulaErrCounts.set(col.name, ferr);
      }
      if (hidden > 0 && !rawIssues.some(i => i.kind === "whitespace" && i.column === col.name)) {
        hiddenCharCols.set(col.name, hidden);
      }
    } catch { /* skip */ }
  }

  for (const colName of formulaErrCols) {
    const ferr = formulaErrCounts.get(colName) ?? 1;
    const cid = identifier(colName);
    extraIssues.push({
      id: `formula-err-${colName}`,
      column: colName,
      kind: "inconsistent_type",
      severity: "medium",
      title: `Spreadsheet formula errors in ${colName}`,
      affectedCount: ferr,
      suggestedOp: "Clear formula errors",
      description: `${colName} contains spreadsheet formula error text such as #N/A or #VALUE!.`,
      whereSql: `regexp_matches(upper(trim(CAST(${cid} AS VARCHAR))), '^#(N/A|REF!|VALUE!|NAME\\?|DIV/0!|NUM!|NULL!|SPILL!|CALC!)$')`,
    });
  }

  for (const [colName, hiddenCount] of hiddenCharCols.entries()) {
    const cid = identifier(colName);
    extraIssues.push({
      id: `hidden-ws-${colName}`,
      column: colName,
      kind: "whitespace",
      severity: "low",
      title: `Extra spacing or invisible characters in ${colName}`,
      affectedCount: hiddenCount,
      suggestedOp: "Strip invisible characters",
      description: `${colName} contains repeated spaces or invisible characters that can break matching.`,
      whereSql: `regexp_matches(${cid}, '[\\x00-\\x1F\\x7F\\u200B-\\u200D\\uFEFF]') OR ${cid} <> regexp_replace(${cid}, '\\s+', ' ', 'g')`,
    });
  }

  for (const field of semantic.fields) {
    const sig = signals?.[field.name];
    if (!sig || coveredColumns.has(field.name)) continue;
    if (!numeric(field.type) && sig.nonNullCount >= 2 && sig.percentLikeCount / sig.nonNullCount >= 0.7) {
      extraIssues.push({
        id: `beginner-pct-${field.name}`,
        column: field.name,
        kind: "inconsistent_type",
        severity: "low",
        title: `Percentages stored as text in ${field.name}`,
        affectedCount: sig.percentLikeCount,
        suggestedOp: "Normalize percentage",
        description: `${field.name} contains percentage strings (for example, 12.5%).`,
        whereSql: `${identifier(field.name)} IS NOT NULL`,
      });
    } else if (!numeric(field.type) && sig.nonNullCount >= 2 && sig.currencyLikeCount / sig.nonNullCount >= 0.6) {
      extraIssues.push({
        id: `beginner-curr-${field.name}`,
        kind: "inconsistent_type",
        severity: "medium",
        column: field.name,
        title: `Formatted currency in ${field.name}`,
        affectedCount: sig.currencyLikeCount,
        suggestedOp: "Normalize currency",
        description: `${field.name} contains currency symbols or commas stored as text.`,
        whereSql: `${identifier(field.name)} IS NOT NULL`,
      });
    } else if (!numeric(field.type) && sig.nonNullCount >= 2 && sig.numericCount / sig.nonNullCount >= 0.7 && field.subtype !== "identifier") {
      extraIssues.push({
        id: `beginner-num-${field.name}`,
        kind: "inconsistent_type",
        severity: "medium",
        column: field.name,
        title: `Numbers stored as text in ${field.name}`,
        affectedCount: sig.numericCount,
        suggestedOp: "Normalize number",
        description: `${field.name} contains numbers stored as text (with commas or spacing).`,
        whereSql: `${identifier(field.name)} IS NOT NULL`,
      });
    } else if (field.subtype === "date" && !/DATE|TIME/i.test(field.type) && sig.nonNullCount >= 2 && sig.dateLikeCount >= 2) {
      extraIssues.push({
        id: `beginner-date-${field.name}`,
        kind: "inconsistent_type",
        severity: "low",
        column: field.name,
        title: `Dates stored as text in ${field.name}`,
        affectedCount: sig.nonNullCount,
        suggestedOp: "Standardize date",
        description: `${field.name} stores dates as plain text.`,
        whereSql: `${identifier(field.name)} IS NOT NULL`,
      });
    }
  }

  const issues = [...rawIssues, ...extraIssues];
  // A sample can nominate a conversion. Only the complete column can authorize it.
  const validated = new Set<string>();
  for (const issue of issues) {
    if (issue.kind !== "inconsistent_type" || issue.suggestedOp === "Clear formula errors") continue;
    const field = semantic.fields.find(f => f.name === issue.column);
    if (!field || field.subtype === "identifier" || !/VARCHAR|TEXT|STRING/i.test(field.type)) continue;
    const col = identifier(field.name);
    const date = field.subtype === "date";
    const pct = issue.suggestedOp === "Normalize percentage" || Boolean(signals?.[field.name]?.percentLikeCount);
    const parsed = date ? parsedDate(col) : parsedNumber(col, pct);
    const text = `trim(CAST(${col} AS VARCHAR))`;
    const symbol = `regexp_extract(upper(${text}), 'INR|USD|GBP|EUR|CAD|AUD|JPY|[$₹€£]')`;
    const code = `CASE ${symbol} WHEN '₹' THEN 'INR' WHEN '$' THEN 'USD' WHEN '€' THEN 'EUR' WHEN '£' THEN 'GBP' ELSE ${symbol} END`;
    const [counts] = (await query(data, `SELECT count(*),count(${parsed}),
      count(DISTINCT nullif(${code},'')),max(${code}),count(*) FILTER (WHERE regexp_matches(${text}, '^0[0-9]+$'))
      FROM ${table(data.id)} WHERE ${text} <> ''`)).rows;
    if (!Number(counts[0]) || counts[0] !== counts[1] || Number(counts[2]) > 1 ||
      (counts[3] && counts[3] !== field.currency) || (!date && Number(counts[4]))) continue;
    validated.add(issue.id);
  }

  const transactionKey = data.columns.find(c=>/^(order|transaction|invoice)[ _](id|number|no)$/i.test(c.name));
  let verifiedCopies = false;
  if (transactionKey && profile.duplicates) {
    const key = identifier(transactionKey.name);
    const result = await query(data, `SELECT count(distinct nullif(trim(cast(${key} AS VARCHAR)),'')) FROM ${table(data.id)}`);
    verifiedCopies = Number(result.rows[0][0]) === data.rowCount - profile.duplicates;
  }

  // Compare unusual prices and quantities with other observations of the same
  // product. This is context for review, never authorization to rewrite a value.
  const peers = new Map<string,string>();
  const product = data.columns.find(c=>/^(product id|item id|sku|product code)$/.test(words(c.name)));
  if (product) {
    const key = identifier(product.name);
    for (const issue of issues.filter(i=>i.kind==="outliers" && /\b(price|cost|quantity|qty|units)\b/.test(words(i.column)))) {
      const value = identifier(issue.column);
      const comparison = await query(data, `SELECT count(*) FROM (
        SELECT count(*) OVER (PARTITION BY ${key}, ${value}) AS peers
        FROM ${table(data.id)}
        WHERE nullif(trim(cast(${key} as varchar)), '') IS NOT NULL AND ${issue.whereSql}
      ) WHERE peers > 1`);
      const repeated = Number(comparison.rows[0][0]);
      if (repeated) peers.set(issue.id, `${repeated} of ${issue.affectedCount} unusual values also occur in other records for the same product. `);
    }
  }

  const items: BeginnerQualityItem[] = issues.map(issue => {
    const sig = signals?.[issue.column];
    const field = semantic.fields.find(f => f.name === issue.column);
    const colInfo = data.columns.find(c => c.name === issue.column);

    switch (issue.kind) {
      case "duplicates":
        return {
          issue,
          category: "decision",
          title: "Identical records",
          explanation: plainDescription(issue),
          choices: [{
            id: `${issue.id}:dedup`,
            label: "Remove extra copies",
            recommended: verifiedCopies,
            consequence: "Keeps one copy of each identical row and saves a reversible cleaned version.",
            requiresDecision: true,
            step: { column: issue.column, op: "Remove duplicates", value: "", replacement: "" },
          }],
        };

      case "whitespace":
        return {
          issue,
          category: "safe",
          title: `Extra spaces or hidden characters in ${issue.column}`,
          explanation: plainDescription(issue),
          choices: [{
            id: `${issue.id}:trim`,
            label: "Clean extra spaces and invisible characters",
            consequence: "Lossless cleanup: removes leading/trailing spaces and hidden characters without altering words.",
            recommended: true,
            step: {
              column: issue.column,
              op: issue.suggestedOp === "Strip invisible characters" ? "Strip invisible characters" : "Trim whitespace",
              value: "",
              replacement: "",
            },
          }],
        };

      case "inconsistent_categories":
        return {
          issue,
          category: "decision",
          title: `Inconsistent text casing or variants in ${issue.column}`,
          explanation: plainDescription(issue),
          choices: [{
            id: `${issue.id}:titlecase`,
            label: "Standardize capitalization (Title Case)",
            consequence: "Combines variants like \"sales\" and \"Sales\" so totals and charts group them together.",
            requiresDecision: true,
            step: { column: issue.column, op: "Title case", value: "", replacement: "" },
          }],
        };

      case "inconsistent_type": {
        if (issue.suggestedOp === "Clear formula errors") {
          return {
            issue,
            category: "decision",
            title: `Spreadsheet formula errors in ${issue.column}`,
            explanation: issue.description,
            choices: [{
              id: `${issue.id}:clearferr`,
              label: `Replace formula error text (#N/A, #VALUE!, etc.) in ${issue.column} with blank cells`,
              consequence: "Turns error tokens into empty cells so summaries work accurately.",
              requiresDecision: true,
              step: { column: issue.column, op: "Clear formula errors", value: "", replacement: "" },
            }],
          };
        }
        if (!validated.has(issue.id)) {
          return { issue, category:"notice", title:`Review formats in ${issue.column}`,
            explanation:"Some values are ambiguous or incompatible. Kept the original column to avoid losing data.", choices:[] };
        }
        const isCurrency = Boolean(sig && (sig.currencyLikeCount > 0 || ["Salary", "Revenue", "Cost", "Profit", "Price"].includes(field?.role ?? "")));
        const isPercent = issue.suggestedOp === "Normalize percentage" || Boolean(sig && sig.percentLikeCount > 0 && sig.percentLikeCount / Math.max(1, sig.nonNullCount) >= 0.7);
        const isDateText = field?.subtype === "date" && !/DATE|TIME/i.test(colInfo?.type ?? "");
        const ambiguousDates = !validated.has(issue.id);
        const choices: QualityFixChoice[] = [];
        if (isPercent) {
          choices.push({
            id: `${issue.id}:percent`,
            label: `Convert ${issue.column} percentages to numbers`,
            consequence: "Converts strings like 12.5% into decimal numbers cleanly.",
            recommended: true,
            step: { column: issue.column, op: "Normalize percentage", value: "", replacement: "" },
          });
        } else if (isCurrency && !isDateText) {
          choices.push({
            id: `${issue.id}:currency`,
            label: `Convert ${issue.column} currency text to numbers`,
            consequence: "All nonblank values passed the same currency and number checks.",
            recommended: true,
            step: { column: issue.column, op: "Normalize currency", value: "", replacement: "" },
          });
        } else if (!isDateText && sig && sig.numericCount >= 2) {
          choices.push({
            id: `${issue.id}:number`,
            label: `Convert ${issue.column} text to numbers`,
            consequence: "Lossless format fix: strips commas/spaces and converts clean numbers.",
            recommended: true,
            step: { column: issue.column, op: "Normalize number", value: "", replacement: "" },
          });
        } else if (isDateText && sig?.nonNullCount) {
          choices.push({
            id: `${issue.id}:date`,
            label: `Convert ${issue.column} text dates to calendar dates`,
            consequence: ambiguousDates
              ? "Some dates use slash formats like 01/02/2025 where month and day could swap. Review examples before applying."
              : "Parses ISO and named-month dates into consistent calendar dates.",
            ...(ambiguousDates ? { requiresDecision: true } : { recommended: true }),
            step: { column: issue.column, op: "Standardize date", value: "auto", replacement: "" },
          });
        }
        return {
          issue,
          category: choices.some(c => c.recommended) ? "format" : choices.length ? "decision" : "notice",
          title: `Mixed or text formats in ${issue.column}`,
          explanation: field?.clarification ?? plainDescription(issue),
          choices,
        };
      }

      case "empty_column":
        return {
          issue,
          category: "decision",
          title: `Empty column · ${issue.column}`,
          explanation: plainDescription(issue),
          choices: data.columns.length > 1 ? [{
            id: `${issue.id}:dropcol`,
            label: `Remove empty column (${issue.column})`,
            consequence: "Removes this completely blank column from the cleaned copy (original keeps it).",
            requiresDecision: true,
            step: { column: issue.column, op: "Remove column", value: "", replacement: "" },
          }] : [],
        };

      case "missing": {
        if (issue.id === "blank-rows") {
          return {
            issue,
            category: "decision",
            title: `Completely empty rows`,
            explanation: `${issue.affectedCount.toLocaleString()} completely blank rows were found.`,
            choices: [{
              id: "blank-rows:drop",
              label: "Remove completely blank rows",
              consequence: "Deletes only rows where every cell is empty.",
              requiresDecision: true,
              step: { column: issue.column, op: "Drop blank rows", value: "", replacement: "" },
            }],
          };
        }
        const isNumCol = Boolean(colInfo && numeric(colInfo.type));
        const isNumericAgg = numericFields.some(f => f.name === issue.column);
        const choices: QualityFixChoice[] = [
          {
            id: `${issue.id}:dropmissing`,
            label: `Remove rows missing ${issue.column}`,
            consequence: `Deletes ${issue.affectedCount.toLocaleString()} incomplete rows. Reduces record counts and may omit valid data in other columns.`,
            requiresDecision: true,
            step: { column: issue.column, op: "Drop missing rows", value: "", replacement: "" },
          },
        ];
        if (!isNumCol) {
          choices.push({
            id: `${issue.id}:fillunknown`,
            label: `Label blank entries as "Unknown"`,
            consequence: "Replaces blank text with \"Unknown\" so records appear explicitly in category breakdowns.",
            requiresDecision: true,
            step: { column: issue.column, op: "Fill missing values", value: "", replacement: "Unknown" },
          });
        } else if (isNumericAgg) {
          choices.push({
            id: `${issue.id}:fillmedian`,
            label: `Fill blank numbers using the middle (typical) value`,
            consequence: "Replaces blank values with the column's middle value. Can flatten variation—leave unselected if you prefer keeping blanks out of averages.",
            requiresDecision: true,
            step: { column: issue.column, op: "Fill missing (median)", value: "", replacement: "" },
          });
        }
        return {
          issue,
          category: "decision",
          title: `Missing values in ${issue.column}`,
          explanation: plainDescription(issue) + " Keep these rows. A blank field does not invalidate the rest of the record.",
          choices,
        };
      }

      case "outliers":
        return {
          issue,
          category: "notice",
          title: `Unusual high or low values in ${issue.column}`,
          explanation: (peers.get(issue.id) ?? plainDescription(issue)+" ") + "Keep these values unless you can confirm a source error.",
          choices: [{
            id: `${issue.id}:capoutliers`,
            label: `Cap ${issue.column} at statistical bounds`,
            consequence: "Changes source values in the working copy and can invalidate transaction totals.",
            requiresDecision: true,
            step: { column: issue.column, op: "Cap outliers (IQR)", value: "", replacement: "" },
          }],
        };

      case "fuzzy_duplicates":
        return {
          issue,
          category: "decision",
          title: "Possible near-duplicate records",
          explanation: plainDescription(issue),
          choices: [],
        };

      case "pii":
        return {
          issue,
          category: "notice",
          title: `Possible personal information in ${issue.column}`,
          explanation: plainDescription(issue),
          choices: [],
        };
    }
  });

  const genericHeaders = semantic.fields.filter(f => f.genericName).map(f => f.name);
  return { profile, issues, items, blankRows, genericHeaders, signals };
}

export async function analyzeBeginner(data: Dataset, domain?: string) {
  await ensureTable(data);
  const sample = await page(data, { search: "", filters: [], sorting: [], offset: 0, limit: 400 }).catch(() => ({ rows: [] as (string | null)[][] }));
  const signals = sample.rows.length ? buildSignalsFromSample(data.columns, sample.rows) : undefined;
  const semantic = understandDataset(data, { domain }, signals);
  const interpretation = domain ?? semantic.domain;
  const preferCosts = ["Accounting", "Finance", "Personal Finance", "Manufacturing", "Restaurant"].includes(interpretation);
  const fields = semantic.fields;
  const first = fields[0]?.name ?? data.columns[0].name;

  const mapping = (kind: string, dimension = first, measure = first, aggregation = "count", sort = "descending"): Mapping => (
    { kind, dimension, measure, aggregation, second: first, sort }
  );

  const metrics: Metric[] = [
    {
      title: "Records",
      value: String(data.rowCount),
      note: data.workbookRange ? `Range ${data.workbookRange}` : "Rows in the selected version",
      mapping: mapping("kpi"),
    },
    {
      title: "Fields",
      value: String(data.columns.length),
      note: semantic.fields.some(f => f.genericName) ? "Includes automatic placeholder column names" : "Columns in this dataset",
    },
  ];
  const plots: Plot[] = [];
  const notes: string[] = [];
  const definitions: { term: string; meaning: string }[] = [
    { term: "Records", meaning: "Total data rows after removing blank spacers and bottom summary rows." },
  ];

  if (data.workbookSummaryNote) notes.push(data.workbookSummaryNote);
  for (const field of semantic.fields) {
    if (field.clarification) notes.push(field.clarification);
  }

  const priority = preferCosts ? ["Cost", "Profit", "Revenue", "Quantity"] : ["Revenue", "Profit", "Quantity", "Cost"];
  const additive = [...semantic.additiveFields].sort((a, b) => priority.indexOf(a.role) - priority.indexOf(b.role));
  let primarySum: typeof additive[number] | undefined;

  // 1. Additive metrics (Revenue, Cost, Profit, Quantity — never IDs, Unit Price, Salary, or column_*)
  for (const field of additive) {
    if (metrics.length >= 4) break;
    const amount = semantic.currencySensitive(field.role);
    if (amount && semantic.currencyFields.length) {
      notes.push(`${field.name} was not totaled because the table includes a currency column (${semantic.currencyFields.map(c => c.name).join(", ")}). Filter by currency first.`);
      continue;
    }
    const sig = signals?.[field.name];
    if (sig && sig.currenciesFound.length > 1) {
      notes.push(`${field.name} mixes multiple currencies (${sig.currenciesFound.join(", ")}), so no combined total was calculated.`);
      continue;
    }
    const column = identifier(field.name);
    const coverage = await query(data, `SELECT count(${finite(column)}) AS valid FROM ${table(data.id)}`);
    const valid = Number(coverage.rows[0]?.[0] ?? 0);
    if (!valid) continue;
    const definition = mapping("kpi", first, field.name, "sum");
    const sum = await aggregate(data, definition, []);
    const value = sum.rows[0]?.[0];
    if (value == null || !Number.isFinite(Number(value))) continue;
    primarySum ??= field;
    const omitted = data.rowCount - valid;
    const noteText = valid.toLocaleString() + " numeric values"
      + (field.currency ? ` · ${field.currency}` : amount ? " · Currency unspecified" : "")
      + (omitted > 0 ? ` · ${omitted} blank excluded` : "");
    metrics.push({
      title: "Total " + field.name,
      value,
      note: noteText,
      mapping: definition,
    });
    definitions.push({ term: `Total ${field.name}`, meaning: `Sum of ${valid.toLocaleString()} valid numeric values in ${field.name}.` });
  }

  // 2. HR / Compensation & useful named non-additive metrics (e.g. Average Salary, distinct Departments)
  const compensationField = fields.find(f => f.subtype === "compensation" && numeric(f.type));
  const avgMetricFields = fields.filter(
    f => numeric(f.type) && f.aggregatable && !f.additive && !f.genericName && f.subtype !== "unit_price",
  );
  for (const avgField of avgMetricFields) {
    if (metrics.length >= 4) break;
    const column = identifier(avgField.name);
    const coverage = await query(data, `SELECT count(${finite(column)}) AS valid FROM ${table(data.id)}`);
    const valid = Number(coverage.rows[0]?.[0] ?? 0);
    if (!valid) continue;
    const definition = mapping("kpi", first, avgField.name, "avg");
    const result = await aggregate(data, definition, []);
    const value = result.rows[0]?.[0];
    if (value == null || !Number.isFinite(Number(value))) continue;
    const omitted = data.rowCount - valid;
    const prefix = avgField.subtype === "compensation" ? "Average " : "Mean ";
    const noteText = `Average across ${valid.toLocaleString()} valid entries` + (omitted > 0 ? ` (${omitted} blank omitted)` : "");
    metrics.push({
      title: prefix + avgField.name,
      value,
      note: noteText,
      mapping: definition,
    });
    definitions.push({ term: prefix + avgField.name, meaning: `Arithmetic mean across ${valid.toLocaleString()} numeric values in ${avgField.name}.` });
  }

  async function plot(title: string, note: string, definition: Mapping) {
    const result = await aggregate(data, definition, []);
    const valid = result.rows.filter(row => row[1] != null && Number.isFinite(Number(row[1])));
    if (!valid.length) return;
    const top = valid[0];
    const bottom = valid.at(-1)!;
    const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    let finding: string | undefined;
    if (definition.kind === "bar" && definition.aggregation !== "count" && top[0] && bottom[0] && valid.length > 1 && Number(top[1]) > Number(bottom[1])) {
      finding = `${top[0]} led with ${fmt.format(Number(top[1]))}, compared with ${fmt.format(Number(bottom[1]))} for ${bottom[0]}.`;
    }
    if (definition.kind === "line" && valid.length > 1) {
      finding = `Starts at ${fmt.format(Number(top[1]))} and ends at ${fmt.format(Number(bottom[1]))}.`;
    }
    plots.push({ title, note, result, mapping: definition, finding });
  }

  // Helpful Category distinct count KPI when table focuses on entities/employees without additive financial totals
  const chartableCategories = fields.filter(
    f => f.chartable && f.subtype === "category" && !numeric(f.type) && f.role !== "Date and time"
      && !/\b(name|notes|comment|description|contact|email)\b/.test(words(f.name)),
  );
  const validCategories: { field: typeof chartableCategories[number]; distinct: number }[] = [];
  for (const cat of chartableCategories) {
    const counts = await query(data, `SELECT count(DISTINCT ${identifier(cat.name)}) FROM ${table(data.id)} WHERE ${identifier(cat.name)} IS NOT NULL`);
    const distinct = Number(counts.rows[0]?.[0] ?? 0);
    if (distinct >= 2 && distinct <= 24 && !(distinct > 6 && distinct >= data.rowCount * 0.85)) {
      validCategories.push({ field: cat, distinct });
    }
  }

  if (metrics.length < 4 && !primarySum && validCategories.length > 0 && validCategories[0].distinct <= 20) {
    const topCat = validCategories[0];
    const kpiTitle = topCat.field.name.endsWith("s") ? topCat.field.name : `${topCat.field.name}s`;
    metrics.push({
      title: kpiTitle,
      value: String(topCat.distinct),
      note: `Distinct groups in ${topCat.field.name}`,
    });
  }

  // Check if there's any meaningful signal for charts
  const dates = fields.filter(field => field.role === "Date and time");
  const date = dates.length === 1 ? dates[0] : undefined;
  if (dates.length > 1) notes.push("This table has several date columns. Check which one represents the event you want to compare before drawing a trend.");

  const hasSignal = data.rowCount >= 2 && (Boolean(primarySum) || Boolean(compensationField) || avgMetricFields.length > 0 || validCategories.length > 0 || Boolean(date));
  if (!hasSignal) {
    notes.push("There is not enough data for a chart. Check the column headings and values in the workbook preview.");
    return { metrics, plots, notes: [...new Set(notes)], definitions, semantic, interpretation, sufficientSignal: false };
  }

  // Primary comparison measure: additive Revenue/Profit/Quantity if present, otherwise average Salary/metric
  const barMeasure = primarySum
    ? { field: primarySum, agg: "sum" as const, prefix: "" }
    : compensationField
      ? { field: compensationField, agg: "avg" as const, prefix: "Average " }
      : undefined;

  // Date trend (for native DATE/TIMESTAMP columns, preserving exact Orders test behavior)
  if (date && /DATE|TIME/i.test(date.type)) {
    const coverage = await query(data, `SELECT min(${identifier(date.name)}),max(${identifier(date.name)}),count(DISTINCT ${identifier(date.name)}),count(*) FILTER (WHERE ${identifier(date.name)} IS NULL) FROM ${table(data.id)}`);
    const [start, end, dateCount, missingDates] = coverage.rows[0] ?? [];
    if (start && end && Number(dateCount) >= 2 && Number(dateCount) <= 120 && Number(missingDates) === 0) {
      await plot(
        `${primarySum ? primarySum.name : (interpretation === "HR" ? "Joining count" : "Records")} over time`,
        `${start} to ${end}`,
        mapping("line", date.name, primarySum?.name, primarySum ? "sum" : "count", "dimension"),
      );
    } else if (Number(missingDates) > 0 && Number(dateCount) >= 2) {
      notes.push(`${Number(missingDates).toLocaleString()} records are missing dates in ${date.name}; check those rows in the workbook before comparing periods.`);
    }
  } else if (date && !/DATE|TIME/i.test(date.type)) {
    notes.push(`${date.name} appears to hold text dates. Review the dates in Smart Cleaning before comparing periods.`);
  }

  // Category charts:
  // If compensation (e.g. Salary + Department), show BOTH headcount/records by Department AND Average Salary by Department!
  // If additive metric (e.g. Revenue USD + Product), show Total Revenue USD by Product!
  for (const { field: cat } of validCategories) {
    if (plots.length >= 3) break;
    if (barMeasure) {
      const label = `${barMeasure.prefix}${barMeasure.field.name} by ${cat.name}`;
      await plot(
        label,
        barMeasure.agg === "avg" ? `Average ${barMeasure.field.name} across non-empty entries` : "Grouped total",
        mapping("bar", cat.name, barMeasure.field.name, barMeasure.agg),
      );
      if (compensationField && plots.length < 3) {
        const entityLabel = interpretation === "HR" ? "Employees" : "Records";
        await plot(
          `${entityLabel} by ${cat.name}`,
          `Count of records per ${cat.name}`,
          mapping("bar", cat.name, first, "count"),
        );
      }
    } else {
      const entityLabel = interpretation === "HR" ? "Employees" : "Records";
      await plot(`${entityLabel} by ${cat.name}`, "Grouped count", mapping("bar", cat.name, first, "count"));
    }
  }

  // Binned distribution (histogram, never distinct-salary bar frequency) when helpful and no clutter
  const distTarget = compensationField ?? avgMetricFields.find(f => f.subtype !== "unit_price");
  if (distTarget && data.rowCount >= 5 && plots.length < 3) {
    await plot(
      `Distribution of ${distTarget.name}`,
      `Range distribution of ${distTarget.name} values`,
      mapping("histogram", first, distTarget.name),
    );
  }

  return { metrics, plots, notes: [...new Set(notes)], definitions, semantic, interpretation, sufficientSignal: true };
}

export type BeginnerAnalysis = Awaited<ReturnType<typeof analyzeBeginner>>;

export async function inspectConnectionSafety(
  left: Dataset,
  leftCol: string,
  right: Dataset,
  rightCol: string,
): Promise<{
  leftRows: number;
  rightRows: number;
  leftDistinct: number;
  rightDistinct: number;
  matchedLeft: number;
  unmatchedLeft: number;
  rightDuplicates: number;
  leftDuplicates: number;
  manyToManyRisk: boolean;
  summary: string;
}> {
  await Promise.all([ensureTable(left), ensureTable(right)]);
  const lc = `trim(CAST(l.${identifier(leftCol)} AS VARCHAR))`;
  const rc = `trim(CAST(r.${identifier(rightCol)} AS VARCHAR))`;
  const [lStat, rStat, matchStat] = await Promise.all([
    query(left, `SELECT count(*), count(DISTINCT ${lc}) FILTER (WHERE ${lc} <> '') FROM ${table(left.id)} l`),
    query(right, `SELECT count(*), count(DISTINCT ${rc}) FILTER (WHERE ${rc} <> '') FROM ${table(right.id)} r`),
    query(left, `SELECT count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ${table(right.id)} r WHERE ${lc} <> '' AND ${lc} = ${rc})) FROM ${table(left.id)} l`),
  ]);
  const leftRows = Number(lStat.rows[0]?.[0] ?? 0);
  const leftDistinct = Number(lStat.rows[0]?.[1] ?? 0);
  const rightRows = Number(rStat.rows[0]?.[0] ?? 0);
  const rightDistinct = Number(rStat.rows[0]?.[1] ?? 0);
  const matchedLeft = Number(matchStat.rows[0]?.[0] ?? 0);
  const unmatchedLeft = Math.max(0, leftRows - matchedLeft);
  const leftDuplicates = Math.max(0, leftRows - leftDistinct);
  const rightDuplicates = Math.max(0, rightRows - rightDistinct);
  const manyToManyRisk = leftDuplicates > 0 && rightDuplicates > 0;

  let summary = `${matchedLeft.toLocaleString()} of ${leftRows.toLocaleString()} records in ${left.sheet || left.name} match ${right.sheet || right.name}.`;
  if (manyToManyRisk) {
    summary += " Caution: both tables contain repeating values in this column, so combining them could duplicate rows and inflate totals.";
  } else if (rightDuplicates > 0) {
    summary += ` Note: ${rightDuplicates.toLocaleString()} duplicate key values exist in ${right.sheet || right.name}.`;
  } else if (unmatchedLeft > 0) {
    summary += ` ${unmatchedLeft.toLocaleString()} records do not have a matching entry.`;
  }

  return {
    leftRows, rightRows, leftDistinct, rightDistinct, matchedLeft, unmatchedLeft,
    rightDuplicates, leftDuplicates, manyToManyRisk, summary,
  };
}
