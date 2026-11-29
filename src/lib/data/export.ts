import type {Dataset} from "./catalog";
import {database,ensureTable,literal,table,previewSource,type PageOptions} from "./engine";
import {compileSelect} from "./select";

export async function exportRows(data:Dataset,format:string,signal:AbortSignal,progress:(s:string)=>void,options?:PageOptions,statement?:string){
 await ensureTable(data);signal.throwIfAborted();
 const sql=statement?compileSelect(data,statement):options?"SELECT *"+previewSource(data,options).ordered:"SELECT * FROM "+table(data.id);
 const db=await database(),conn=await db.connect();
 const path="export-"+crypto.randomUUID()+"."+format;
 const cancel=()=>{void conn.cancelSent().catch(()=>{});};signal.addEventListener("abort",cancel);
 try{
   if(format==="xlsx")return await (await import("./xlsx")).workbookExport(conn,sql,signal,progress);
   const formats:Record<string,string>={csv:"FORMAT CSV, HEADER true",json:"FORMAT JSON, ARRAY true",parquet:"FORMAT PARQUET"};
   if(!Object.hasOwn(formats,format))throw new Error("Unsupported export format.");
   const stream=await conn.send(`COPY (${sql}) TO ${literal(path)} (${formats[format]})`,true);
   for await(const batch of stream){signal.throwIfAborted();if(batch.numRows)progress("Finalizing download…");}
   signal.throwIfAborted();const bytes=await db.copyFileToBuffer(path);
   return new Blob([new Uint8Array(bytes)],{type:format==="json"?"application/json":format==="csv"?"text/csv":"application/octet-stream"});
 }finally{signal.removeEventListener("abort",cancel);try{if(format!=="xlsx")await db.dropFile(path);}finally{await conn.close();}}
}
