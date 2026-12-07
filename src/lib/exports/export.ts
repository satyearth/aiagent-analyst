import type {Dataset} from "@/lib/storage/catalog";
import {database,ensureTable,identifier,literal,table,previewSource,type PageOptions} from "@/lib/database/engine";
import {compileSelect} from "@/lib/database/select";

async function csvSafeQuery(conn: Awaited<ReturnType<Awaited<ReturnType<typeof database>>["connect"]>>, sql: string) {
  const desc = await conn.query(`DESCRIBE (${sql})`);
  const cols = desc.toArray().map(r => ({ name: String(r.column_name), type: String(r.column_type) }));
  const projection = cols.map(c => {
    const col = identifier(c.name);
    if (/VARCHAR|TEXT|STRING/i.test(c.type)) {
      return `CASE WHEN ${col} IS NOT NULL AND regexp_matches(${col}, '^[=+\\-@\\t\\r]') THEN '''' || ${col} ELSE ${col} END AS ${col}`;
    }
    return col;
  }).join(", ");
  return `SELECT ${projection} FROM (${sql}) AS csv_safe`;
}

export async function exportRows(data:Dataset,format:string,signal:AbortSignal,progress:(s:string)=>void,options?:PageOptions,statement?:string){
 await ensureTable(data);signal.throwIfAborted();
 const sql=statement?compileSelect(data,statement):options?"SELECT *"+previewSource(data,options).ordered:"SELECT * FROM "+table(data.id);
 return exportTrustedQuery(sql,format,signal,progress);
}

// Callers must supply compiled SQL over registered local relations.
export async function exportTrustedQuery(sql:string,format:string,signal:AbortSignal,progress:(s:string)=>void){
 const db=await database(),conn=await db.connect();
 const path="export-"+crypto.randomUUID()+"."+format;
 const cancel=()=>{void conn.cancelSent().catch(()=>{});};signal.addEventListener("abort",cancel);
 try{
   if(format==="xlsx")return await (await import("@/lib/exports/xlsx")).workbookExport(conn,sql,signal,progress);
   const formats:Record<string,string>={csv:"FORMAT CSV, HEADER true",tsv:"FORMAT CSV, HEADER true, DELIMITER E'\\t'",json:"FORMAT JSON, ARRAY true",parquet:"FORMAT PARQUET"};
   if(!Object.hasOwn(formats,format))throw new Error("Unsupported export format.");
   const querySql = format === "csv" || format === "tsv" ? await csvSafeQuery(conn, sql) : sql;
   const stream=await conn.send(`COPY (${querySql}) TO ${literal(path)} (${formats[format]})`,true);
   for await(const batch of stream){signal.throwIfAborted();if(batch.numRows)progress("Finalizing download…");}
   signal.throwIfAborted();const bytes=await db.copyFileToBuffer(path);
   return new Blob([new Uint8Array(bytes)],{type:format==="json"?"application/json":format==="csv"?"text/csv":"application/octet-stream"});
 }finally{signal.removeEventListener("abort",cancel);try{if(format!=="xlsx")await db.dropFile(path);}finally{await conn.close();}}
}
export function resultCsv(result: import("@/lib/analytics/analytics").Result) {
  const cell = (value: string | null) => {
    const content = value ?? "";
    const safe = /^[=+\-@\t\r]/.test(content) && !/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(content) ? "'" + content : content;
    return '"' + safe.replaceAll('"','""') + '"';
  };
  return new Blob([[result.columns,...result.rows].map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n"],{type:"text/csv;charset=utf-8"});
}
