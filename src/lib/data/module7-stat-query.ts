import { numeric, where, type Filter } from "./analytics";
import type { Dataset } from "./catalog";
import { database, ensureTable, identifier, table } from "./engine";
import type { StatSettings, StatCell } from "./module7-stat-types";

export const maximumStatRows = 12000;

export function categoryType(type: string) {
  return /^(VARCHAR|BOOLEAN|ENUM|U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT))/.test(type);
}

export async function loadStatRows(data: Dataset, filters: Filter[], settings: StatSettings, signal: AbortSignal) {
  const { method, field, second } = settings;
  const numericFields = new Set<string>();
  const categorical = new Set<string>();
  if (method === "chiSquare" || method === "goodness") {
    categorical.add(field);
    if (method === "chiSquare") categorical.add(second);
  } else {
    numericFields.add(field);
    if (method === "independent" || method === "welch" || method === "anova") categorical.add(second);
    if (method === "paired" || method === "linear" || method === "correlation") numericFields.add(second);
    const extras = method === "multiple" || method === "logistic" ? settings.predictors.slice(0, 8)
      : method === "correlation" ? settings.matrix.slice(0, 4) : [];
    extras.forEach(key => numericFields.add(key));
  }
  const names = [...numericFields, ...categorical];
  if (names.length !== new Set(names).size) throw Error("Choose distinct numeric and categorical fields.");
  const projection = names.map((key, i) => {
    const source = data.columns.find(column => column.name === key);
    if (!source) throw Error("Choose a field in this dataset.");
    const col = identifier(key);
    let value: string;
    if (numericFields.has(key)) {
      const binary = method === "logistic" && key === field && source.type === "BOOLEAN";
      if (!binary && !numeric(source.type)) throw Error("Choose compatible numeric fields.");
      value = binary ? `CAST(CAST(${col} AS INTEGER) AS DOUBLE)` : `CASE WHEN isfinite(CAST(${col} AS DOUBLE)) THEN CAST(${col} AS DOUBLE) END`;
    } else {
      if (!categoryType(source.type)) throw Error("Choose text, Boolean, enum or integer-coded categories.");
      value = `CASE WHEN length(trim(CAST(${col} AS VARCHAR))) BETWEEN 1 AND 512 THEN CAST(${col} AS VARCHAR) END`;
    }
    return value + " AS c" + i;
  });
  const source = `SELECT ${projection.join(", ")} FROM ${table(data.id)}${where(data, filters)}`;
  const columnsReady = names.map((_, i) => "c" + i + " IS NOT NULL");
  const eligible = `SELECT * FROM (${source}) AS projected WHERE ${columnsReady.join(method === "correlation" ? " OR " : " AND ")}`;
  const limit = method === "andersonDarling" ? 4000 : maximumStatRows;
  await ensureTable(data);
  signal.throwIfAborted();
  const conn = await (await database()).connect();
  const cancel = () => { void conn.cancelSent().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    async function collect(sql: string) {
      signal.throwIfAborted();
      const stream = await conn.send(sql, true);
      await stream.open();
      const rows: StatCell[][] = [];
      for await (const batch of stream) {
        signal.throwIfAborted();
        const vectors = batch.schema.fields.map((_, i) => batch.getChildAt(i)!);
        for (let i = 0; i < batch.numRows; i++) rows.push(vectors.map(v => v.get(i) as StatCell));
      }
      signal.throwIfAborted();
      return rows;
    }
    const count = await collect(`SELECT CAST(count(*) AS DOUBLE) FROM (${eligible}) AS eligible`);
    const matched = Number(count[0][0]);
    if (matched === 0) throw Error("No usable observations match the current filters and fields.");
    const sampled = matched > limit;
    if (sampled && !settings.allowSample) {
      throw Error(`${matched.toLocaleString()} usable rows exceed this method's ${limit.toLocaleString()}-row cap. Narrow the filters or allow reproducible sampling.`);
    }
    const selection = sampled ? ` USING SAMPLE reservoir(${limit} ROWS) REPEATABLE (42)` : ` LIMIT ${limit}`;
    const rows = await collect(`SELECT * FROM (${eligible}) AS eligible${selection}`);
    return { rows, columns: names, sampled, matched };
  } finally {
    signal.removeEventListener("abort", cancel);
    await conn.close();
  }
}
