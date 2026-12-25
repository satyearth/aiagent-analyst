import { query } from "./analytics";
import type { Dataset } from "@/lib/storage/catalog";
import { identifier } from "@/lib/database/engine";
import type { WorkbookChartCard } from "./workbook-analytics";

export function monthChange(rows: (string | null)[][], start: string, end: string, measure="sales") {
  const sDay = start.slice(0, 10);
  const eDay = end.slice(0, 10);
  const periods = rows.filter(([key]) => {
    if (!key) return false;
    const first = new Date(key + "-01T00:00:00Z");
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    return sDay <= key + "-01" && eDay >= last.toISOString().slice(0, 10);
  });
  for (let i = periods.length - 1; i > 0; i--) {
    const [month, current] = periods[i];
    const [prior, base] = periods[i - 1];
    const next = new Date(prior + "-01T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth() + 1);
    if (next.toISOString().startsWith(month!) && Number(base) > 0) {
      return `${month} ${measure} changed by ${((Number(current) / Number(base) - 1) * 100).toFixed(1)}% from ${prior} (observed date range).`;
    }
  }
}

export async function salesPivots(data: Dataset, dimensions: string[], where: string,
  amount: string, units: string, price: string, measure: string, label: string,
  total: number, money: (n: number) => string, source: string) {
  const charts: WorkbookChartCard[] = [];
  const insights: string[] = [];
  // Project only useful dimensions. Rank inside DuckDB so large cardinalities
  // never cross the worker boundary. Include the last group for comparisons.
  const pairs = [[/category/i, /product name|^item$/i], [/region/i, /state/i], [/state/i, /city/i]];
  const groups = dimensions.map((name, i) => ({ name, expr: `d${i}` }));
  for (const [parent, child] of pairs) {
    const a = dimensions.findIndex(d => parent.test(d));
    const b = dimensions.findIndex(d => child.test(d));
    if (a >= 0 && b >= 0) groups.push({name: dimensions[a] + " / " + dimensions[b], expr: `d${a} || ' / ' || d${b}`});
  }
  if (groups.length) {
    const res = await query(data, `WITH base AS MATERIALIZED (
      SELECT ${amount} AS v, ${units} AS u, ${dimensions.map((d,i) => `nullif(trim(CAST(${identifier(d)} AS VARCHAR)), '') AS d${i}`).join(", ")}
      FROM ${source}${where}
    ), totals AS (
      ${groups.map(({expr},i) => `SELECT ${i} AS idx, ${expr} AS grp, sum(v) AS value_sum, sum(u) AS qty, count(*) AS n
       FROM base WHERE ${expr} IS NOT NULL AND v IS NOT NULL GROUP BY 2`).join(" UNION ALL ")}
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY idx ORDER BY value_sum DESC, grp) AS pos,
      count(*) OVER (PARTITION BY idx) AS size, min(value_sum) OVER (PARTITION BY idx) AS low,
      sum(value_sum) OVER (PARTITION BY idx) AS grouped_total FROM totals
    ) SELECT * FROM ranked WHERE pos <= 10 OR pos = size ORDER BY idx, pos`);
    for (const [i, group] of groups.entries()) {
      const rows = res.rows.filter(r => Number(r[0]) === i);
      if (rows.length < 2) continue;
      const first = rows[0], last = rows[rows.length - 1];
      const share = total > 0 && Number(first[7]) >= 0 && Number(first[8]) <= total + 0.000001
        ? ` (${(100 * Number(first[2]) / total).toFixed(1)}% of sales)` : "";
      const finding = Number(first[2]) === Number(last[2])
        ? `All ${first[6]} groups recorded ${money(Number(first[2]))} each.`
        : `${first[1]} contributed ${money(Number(first[2]))}${share} from ${first[4]} records.`
          + (share && rows.length > 3 ? ` The top two groups account for ${(100 * (Number(first[2]) + Number(rows[1][2])) / total).toFixed(1)}%.` : "");
      if (i < dimensions.length && insights.length < 3) insights.push(`${group.name} — ${finding}`);
      const top = rows.slice(0, 10);
      let cumulative = 0;
      charts.push({
        title: `${label} by ${group.name.toLowerCase()}`,
        note: `${top.length} of ${first[6]} groups · excludes blank labels`, finding,
        result: {columns: [group.name, label], rows: top.map(r => [r[1],r[2]])},
        mapping: {kind:"bar", dimension: group.name, measure, second:measure, aggregation:"sum",sort:"descending"},
        details: { columns:[group.name, label, "Units", "Records", "Cumulative share"], rows: top.map(r => {
          cumulative += Number(r[2]);
          return [r[1], money(Number(r[2])), r[3], r[4], share ? (cumulative*100/total).toFixed(1)+"%" : "—"];
        }) },
      });
    }
  }
  // Equal-width bins, including the maximum in the last interval.
  const distribution = await query(data, `WITH valueset AS (
    SELECT unnest([0,1]) AS idx, unnest([${price},${amount}]) AS v FROM ${source}${where}
  ), bounds AS (
    SELECT *, min(v) OVER (PARTITION BY idx) AS lo, max(v) OVER (PARTITION BY idx) AS hi FROM valueset WHERE v IS NOT NULL AND isfinite(v)
  ) SELECT idx, least(7,floor(8*(v-lo)/(hi-lo))) AS bin, min(v), max(v),count(*) FROM bounds WHERE hi > lo GROUP BY 1,2 ORDER BY 1,2`);
  for (const [i,title] of ["Unit price",label].entries()) {
    const bins = distribution.rows.filter(r => Number(r[0]) === i);
    if (bins.length < 2) continue;
    charts.push({title: title + " distribution",note:"Records by observed range · up to eight equal-width bands",
      mapping:{kind:"bar",dimension:title,measure,second:measure,aggregation:"count",sort:"dimension"},
      result:{columns:[title,"Records"],rows:bins.map(r=>[r[2]===r[3]?money(Number(r[2])):money(Number(r[2]))+"–"+money(Number(r[3])),r[4]])}});
  }
  return {charts,insights};
}
