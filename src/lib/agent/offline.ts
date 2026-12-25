type Column = { name: string; type?: string };
const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[_ -]+/g, " ");
const aggregates: Record<string, string> = {
  total: "sum",
  sum: "sum",
  avg: "avg",
  average: "avg",
  mean: "avg",
  median: "median",
  maximum: "max",
  minimum: "min",
  count: "count",
  max: "max",
  min: "min",
};
const NUMERIC_TYPE_RE =
  /^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UHUGEINT)|INT(?:1|2|4|8|16|32|64|128)?|FLOAT(?:4|8)?|DOUBLE|DECIMAL|NUMERIC|REAL)/i;
const NUMERIC_OPS = new Set(["sum", "avg", "median"]);
const NON_QUERY_KEYWORDS = new Set([
  "row",
  "rows",
  "record",
  "records",
  "duplicate",
  "duplicates",
  "quality",
  "dashboard",
  "report",
  "schema",
  "column",
  "columns",
  "field",
  "fields",
  "shape",
  "summary",
  "insight",
  "insights",
  "issue",
  "issues",
  "missing",
  "null",
  "nulls",
  "empty row",
  "empty rows",
  "outlier",
  "outliers",
  "data",
]);

function matchColumn(columns: Column[], name: string) {
  const target = normalize(name);
  return columns.filter((column) => normalize(column.name) === target);
}

function resolve(columns: Column[], name: string) {
  const matches = matchColumn(columns, name);
  if (matches.length !== 1)
    throw new Error("Choose an exact column for “" + name + "”. Use Show schema for available fields.");
  return matches[0];
}

function quote(name: string) {
  return '"' + name.replaceAll('"', '""') + '"';
}

function splitMeasureAndGroup(columns: Column[], body: string): { measure: string; group?: string } {
  if (matchColumn(columns, body).length === 1) return { measure: body };
  const sepRe = /\s+(?:grouped by|for each|by|per)\s+/gi;
  const candidates: { measure: string; group: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = sepRe.exec(body)) !== null) {
    const measure = body.slice(0, m.index).trim();
    const group = body.slice(m.index + m[0].length).trim();
    if (measure && group) candidates.push({ measure, group });
  }
  if (!candidates.length) return { measure: body };
  const exactBoth = candidates.find(
    (c) => matchColumn(columns, c.measure).length === 1 && matchColumn(columns, c.group).length === 1,
  );
  if (exactBoth) return exactBoth;
  const exactMeasure = candidates.find((c) => matchColumn(columns, c.measure).length === 1);
  if (exactMeasure) return exactMeasure;
  const exactGroup = candidates.find((c) => matchColumn(columns, c.group).length === 1);
  if (exactGroup) return exactGroup;
  return candidates[0];
}

export function offlineQuery(columns: Column[], question: string) {
  const text = question
    .trim()
    .replace(/[?.!]$/, "")
    .replace(/^(?:please )?(?:show(?: me)?|give me|what(?: is|'s)|calculate|make(?: me)?|create(?: a)?) (?:the )?/i, "");
  const header = text.match(
    /^(?:(?:a|an) )?(?:(bar|line|pie|area|donut|scatter) )?(?:(chart|plot|graph) (?:of )?)?(?:(total|sum|avg|average|mean|median|maximum|minimum|count|max|min) (?:of )?)?(.+)$/i,
  );
  if (!header) return;
  const [, chartKind, graphic, operation, remainder] = header;
  const { measure, group } = splitMeasureAndGroup(columns, remainder.trim());
  if (!operation && !group && !graphic) return;
  if (!operation && matchColumn(columns, measure).length === 0) return;

  const fn = aggregates[operation?.toLowerCase() ?? "sum"];
  const isCountRows = fn === "count" && /^(rows|records|\*)$/i.test(measure);
  let field: string;
  if (isCountRows) {
    field = "*";
  } else {
    const matches = matchColumn(columns, measure);
    if (matches.length === 0 && NON_QUERY_KEYWORDS.has(normalize(measure))) return;
    const col = resolve(columns, measure);
    if (NUMERIC_OPS.has(fn) && col.type && !NUMERIC_TYPE_RE.test(col.type)) {
      throw new Error(`Choose a numeric column for “${operation ?? "sum"}” (found ${col.type} for “${col.name}”).`);
    }
    field = quote(col.name);
  }

  let dimensionCol: Column | undefined;
  if (group) {
    const matches = matchColumn(columns, group);
    if (matches.length === 0 && NON_QUERY_KEYWORDS.has(normalize(group))) return;
    dimensionCol = resolve(columns, group);
  }

  const alias = dimensionCol && normalize(dimensionCol.name) === "value" ? "Aggregate Value" : "Value";
  const quotedAlias = quote(alias);
  const projection = `${fn}(${field}) AS ${quotedAlias}`;
  const sql = dimensionCol
    ? `SELECT ${quote(dimensionCol.name)}, ${projection} FROM dataset GROUP BY ${quote(dimensionCol.name)} ORDER BY ${quotedAlias} DESC, ${quote(dimensionCol.name)} LIMIT 500`
    : `SELECT ${projection} FROM dataset`;
  return {
    sql,
    chart: dimensionCol && graphic ? (chartKind?.toLowerCase() ?? "bar") : undefined,
    assumption: operation ? "" : "Assuming sum. ",
  };
}
