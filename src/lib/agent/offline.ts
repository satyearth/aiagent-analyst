type Column = { name: string; type: string };
const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[_ -]+/g, " ");
const aggregates: Record<string, string> = {
  total: "sum",
  sum: "sum",
  average: "avg",
  mean: "avg",
  median: "median",
  maximum: "max",
  minimum: "min",
  count: "count",
  max: "max",
  min: "min",
};

function resolve(columns: Column[], name: string) {
  const matches = columns.filter((column) => normalize(column.name) === normalize(name));
  if (matches.length !== 1)
    throw new Error("Choose an exact column for “" + name + "”. Use Show schema for available fields.");
  return '"' + matches[0].name.replaceAll('"', '""') + '"';
}

export function offlineQuery(columns: Column[], question: string) {
  const text = question
    .trim()
    .replace(/[?.!]$/, "")
    .replace(/^(?:please )?(?:show(?: me)?|give me|what(?: is|'s)|calculate) (?:the )?/i, "");
  const match = text.match(
    /^(?:(chart|plot|graph) (?:of )?)?(?:(total|sum|average|mean|median|maximum|minimum|count|max|min) (?:of )?)?(.+?)(?: (?:by|per|for each|grouped by) (.+))?$/i,
  );
  if (!match) return;
  const [, graphic, operation, measure, group] = match;
  if (!operation && !group && !graphic) return;
  if (!operation && !columns.some((c) => normalize(c.name) === normalize(measure))) return;
  const fn = aggregates[operation?.toLowerCase() ?? "sum"];
  const field = fn === "count" && /^(rows|records|\*)$/i.test(measure) ? "*" : resolve(columns, measure);
  const dimension = group ? resolve(columns, group) : undefined;
  const projection = fn + "(" + field + ') AS "Value"';
  const sql = dimension
    ? "SELECT " +
      dimension +
      ", " +
      projection +
      " FROM dataset GROUP BY " +
      dimension +
      ' ORDER BY "Value" DESC, ' +
      dimension +
      " LIMIT 500"
    : "SELECT " + projection + " FROM dataset";
  return {
    sql,
    chart: dimension && graphic ? "bar" : undefined,
    assumption: operation ? "" : "Assuming sum. ",
  };
}
