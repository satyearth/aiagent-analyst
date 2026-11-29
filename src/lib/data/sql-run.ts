import type { Dataset } from "./catalog";
import { database,ensureTable } from "./engine";
import { compileSelect } from "./select";
import type { Result } from "./analytics";

export async function execute(data:Dataset,source:string,signal:AbortSignal): Promise<Result> {
  const sql=compileSelect(data,source);
  await ensureTable(data);signal.throwIfAborted();
  const conn=await (await database()).connect();
  const cancel=()=>{void conn.cancelSent().catch(()=>{});};
  signal.addEventListener("abort",cancel);
  try {
    signal.throwIfAborted();
    const stream=await conn.send(`SELECT left(COLUMNS(*)::VARCHAR,2048) FROM (${sql}) AS result`,true);
    await stream.open();
    const columns=stream.schema.fields.map(f=>f.name);
    const rows:Result["rows"]=[];
    for await(const batch of stream){
      signal.throwIfAborted();
      const vectors=batch.schema.fields.map((_,j)=>batch.getChildAt(j)!);
      for(let i=0;i<batch.numRows;i++)rows.push(vectors.map(v=>v.get(i) as string|null));
    }
    signal.throwIfAborted();
    return {columns,rows};
  }finally{signal.removeEventListener("abort",cancel);await conn.close();}
}
