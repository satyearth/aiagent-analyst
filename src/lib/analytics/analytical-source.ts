import { parsedNumber } from "@/lib/cleaning/cleaning";
import { identifier, table } from "@/lib/database/engine";
import type { Dataset } from "@/lib/storage/catalog";
import { query } from "./analytics";
import { currencyInName, words } from "./semantic-analysis";

const measure = /^(?:(?:transaction|entry|payment|budget|planned|sales?|expense|payroll|discount) amount|amount|value|expense budget|budget|planned spend|quantity|units sold|qty|unit price|price per unit|unit cost|discount|net sales|gross sales|revenue|stock quantity|units on hand|reorder level|hours worked|obtained marks|marks obtained|score|base pay|bonus)$/;

// Read-only projections. Never change the imported table, schema or export.
export async function analyticalSource(data: Dataset) {
  const source = table(data.id);
  const units = new Map<string,string>();
  const replacements = new Map<string,string>();
  const conflicts = new Set<string>();
  for (const c of data.columns) {
    const col = identifier(c.name);
    if (!/VARCHAR|STRING|TEXT/.test(c.type) || !measure.test(words(c.name).replace(/ (inr|usd|eur|gbp|cad|aud|jpy)$/,""))) continue;
    const parsed = parsedNumber(col);
    const markers = new Set<string>();
    const header = currencyInName(c.name);
    if (header) markers.add(header);
    const result = await query(data, `SELECT regexp_extract(upper(${col}), 'INR|USD|GBP|EUR|CAD|AUD|JPY|[$₹€£]'),
      count(nullif(trim(${col}), '')), count(${parsed}) FROM ${source} GROUP BY 1`);
    let valid = 0, invalid = 0;
    for (const [marker,n,ok] of result.rows) {
      const code = marker && currencyInName(marker);
      if (code) markers.add(code);
      valid += Number(ok);
      invalid += Number(n)-Number(ok);
    }
    if (markers.size>1 || invalid) {
      conflicts.add(c.name);
      continue;
    }
    if (!valid) continue;
    if (markers.size) units.set(c.name,[...markers][0]);
    replacements.set(c.name,parsed+" AS "+col);
  }
  const columns = data.columns.map(c=>replacements.has(c.name)?{...c,type:"DOUBLE"}:c);
  const sql = replacements.size ? `(SELECT * REPLACE (${[...replacements.values()].join(",")}) FROM ${source})` : source;
  return { dataset: replacements.size ? {...data,columns} : data, sql, units, conflicts, replacements };
}
