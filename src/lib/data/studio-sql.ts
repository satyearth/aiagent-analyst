import type {Dataset} from "./catalog";
import {database,ensureTable,identifier,literal,table} from "./engine";
import type {Result} from "./analytics";

export const studioFunctions = (
  "count count_star count_if sum avg min max median mode first last any_value arg_min arg_max bool_and bool_or " +
  "stddev stddev_pop stddev_samp variance var_samp var_pop corr covar_pop covar_samp quantile_cont quantile_disc " +
  "abs round floor ceil sqrt pow power ln log log10 exp sign mod greatest least isfinite " +
  "lower upper length char_length trim ltrim rtrim substr substring replace concat concat_ws regexp_matches regexp_extract " +
  "regexp_replace contains starts_with ends_with left right split_part string_split string_agg " +
  "date_trunc date_part extract date_diff datediff date_add date_sub strftime strptime try_strptime " +
  "year month day quarter week current_date current_timestamp now to_timestamp make_date " +
  "coalesce nullif if ifnull cast try_cast " +
  "row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value " +
  "list list_value list_extract list_contains list_position list_sort list_distinct list_count array_length " +
  "struct_pack struct_extract map_extract json_extract json_extract_string json_type json_keys json_array_length to_json " +
  "grouping grouping_id + - * / // % ^ || -> ->> ~~ !~~ ~~* !~~* ~~ ~~~ array_extract"
).trim().split(/\s+/);
const functions=new Set(studioFunctions);
const queryTypes=new Set(["SELECT_NODE","SET_OPERATION_NODE","RECURSIVE_CTE_NODE","CTE_NODE"]);
const tableTypes=new Set(["BASE_TABLE","EMPTY","JOIN","SUBQUERY","EXPRESSION_LIST","TABLE_FUNCTION","PIVOT"]);
const expressionlessFunctions=new Set(["current_date","current_timestamp"]);
const maxText=24_000;
export const studioPreview=500;
type Node=Record<string,unknown>;
const asNode=(v:unknown):Node|undefined=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Node:undefined;

export class StudioSyntax extends Error {
  constructor(message:string,public readonly offset=0){super(message);this.name="SQL validation";}
}

export interface Parameter {value:string; kind:"text"|"number"|"boolean"|"date"|"timestamp"|"null"; description?:string; defaultValue?:string; required?:boolean}
export type Parameters=Record<string,Parameter>;

interface Scanned { original:string; sql:string; start:number; parameters:string[] }
export function scanScript(source:string):Scanned[]{
  if(source.length>maxText)throw new StudioSyntax("Use at most 24,000 SQL characters.");
  const statements:Scanned[]=[];
  let text="",depth=0,start=0,parameters:string[]=[];
  let substantial=false;
  const tokens=/--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\$[A-Za-z_]\w*|[();]|\s+|./gy;
  function emit(end:number){
    if(substantial)statements.push({original:source.slice(start,end).trim(),sql:text.trim(),start,parameters});
    start=end+1;text="";parameters=[];substantial=false;
  }
  while(tokens.lastIndex<source.length){
    const cursor=tokens.lastIndex;
    const token=tokens.exec(source)?.[0];
    if(!token)throw new StudioSyntax("Invalid SQL character.",cursor);
    if(token.startsWith("--")||token.startsWith("/*")){text+=" ";continue;}
    if(token==="'" || token==='"' || token==="$" || token==="?" || token==="/" && source[cursor+1]==="*")throw new StudioSyntax("Use closed quotes and named parameters such as $region. Nested block comments and dollar quotes are unsupported.",cursor);
    if(token==="(" && ++depth>24)throw new StudioSyntax("Use at most 24 levels of nesting.",cursor);
    if(token===")" && --depth<0)throw new StudioSyntax("Unmatched closing parenthesis.",cursor);
    if(token===";" && !depth){emit(cursor);continue;}
    if(token.startsWith("$")){
      const name=token.slice(1);
      if(!parameters.includes(name))parameters.push(name);
      text+="$"+(parameters.indexOf(name)+1);
    }else{text+=token;}
    if(token.trim())substantial=true;
  }
  if(depth)throw new StudioSyntax("Unmatched opening parenthesis.",source.length);
  emit(source.length);
  if(statements.length>12)throw new StudioSyntax("Run at most 12 statements per script.");
  return statements;
}

export function catalogNames(data:Dataset, datasets:Dataset[]) {
  const project=data.projectId??"local-workspace";
  const names=new Map<string,Dataset>([["dataset",data]]);
  for(const entry of datasets.filter(d=>(d.projectId??"local-workspace")===project)){
    const stem=entry.name.replace(/\.(csv|tsv|txt|jsonl?|ndjson|xlsx|parquet|xml|ods|pdf)$/i,"").trim()||"table";
    let name=stem,index=2;
    while(names.has(name.toLowerCase()))name=stem+" ("+index+++ ")";
    names.set(name.toLowerCase(),entry);
  }
  return names;
}

function relationNames(expression:unknown, names=new Set<string>()) {
  if(Array.isArray(expression))for(const item of expression)relationNames(item,names);
  const node=asNode(expression);
  if(node){
    const columns=node.column_names;
    if(node.type==="COLUMN_REF"&&Array.isArray(columns)&&columns.length>1)names.add(String(columns[columns.length-2]).toLowerCase());
    for(const child of Object.values(node))relationNames(child,names);
  }
  return names;
}
function relationAliases(value:unknown):string[]{
  const relation=asNode(value);
  if(!relation)return [];
  if(relation.alias)return [String(relation.alias).toLowerCase()];
  if(relation.type==="JOIN")return [...relationAliases(relation.left),...relationAliases(relation.right)];
  return relation.table_name?[String(relation.table_name).toLowerCase()]:[];
}
function hasJoinKey(expression:unknown,leftAliases:string[],rightAliases:string[]):boolean {
  const node=asNode(expression);
  if(!node)return false;
  if(node.type==="CONJUNCTION_AND"&&Array.isArray(node.children))return node.children.some(child=>hasJoinKey(child,leftAliases,rightAliases));
  if(node.type!=="COMPARE_EQUAL")return false;
  const left=relationNames(node.left),right=relationNames(node.right);
  if(left.size!==1||right.size!==1)return false;
  const [a]=left,[b]=right;
  return leftAliases.includes(a)&&rightAliases.includes(b)||leftAliases.includes(b)&&rightAliases.includes(a);
}

function validateTree(root:Node, names:Map<string,Dataset>, dependencies:Set<Dataset>, recursion?:string){
  let count=0,cross=0,joinCount=0,complex=false;
  const inputs:Dataset[]=[];
  const rewrites:{position:number;name:string;sql:string}[]=[];
  function walk(value:unknown, ctes:ReadonlySet<string>, level:number){
    if(Array.isArray(value)){for(const child of value)walk(child,ctes,level+1);return;}
    const node=asNode(value);
    if(!node)return;
    if(++count>4800||level>90)throw new StudioSyntax("Simplify this SQL expression or use fewer joins.");
    const type=String(node.type??"");
    const location=typeof node.query_location==="number"&&node.query_location<maxText?node.query_location:0;
    let scope=ctes;
    if(queryTypes.has(type)){
      if(node.into_table||node.into||node.locking_clause)throw new StudioSyntax("SELECT INTO and locking clauses are unavailable.",location);
      if(type==="RECURSIVE_CTE_NODE"){
        if(!recursion||String(node.ctename??node.cte_name).toLowerCase()!==recursion)throw new StudioSyntax("Use the bounded recursive sequence pattern documented in SQL Studio.",location);
        scope=new Set([...scope,recursion]);
      }
      const cteMap=asNode(node.cte_map)?.map;
      if(Array.isArray(cteMap)&&cteMap.length){
        complex=true;
        const entries=new Set(ctes);
        for(const entry of cteMap){
          const name=String(asNode(entry)?.key??"").toLowerCase();
          if(!name||name.startsWith("data_")||name.startsWith("sqlite_")||name.startsWith("duckdb_"))
            throw new StudioSyntax("Choose a non-reserved CTE name.",location);
          walk(asNode(entry)?.value,entries,level+1);
          entries.add(name);
        }
        scope=entries;
      }
      if(node.from_table){
        const relation=asNode(node.from_table);
        if(!relation||!tableTypes.has(String(relation.type)))throw new StudioSyntax("Unsupported source relation.",location);
      }
    }
    if(type==="BASE_TABLE"){
      if(node.schema_name||node.catalog_name)throw new StudioSyntax("Choose a table from the current project schema.",location);
      const name=String(node.table_name).toLowerCase();
      if(!scope.has(name)){
        const data=names.get(name);
        if(!data)throw new StudioSyntax("Unknown project table: "+String(node.table_name),location);
        const original=String(node.table_name);
        rewrites.push({position:location,name:original,sql:"main."+table(data.id)+(node.alias?"":" AS "+identifier(original))});
        if(!node.alias)node.alias=original;
        node.table_name="data_"+data.id;
        node.schema_name="main";
        dependencies.add(data);inputs.push(data);
      }
    }
    if(type==="TABLE_FUNCTION")throw new StudioSyntax("Table functions and external readers are unavailable.",location);
    if(typeof node.function_name==="string"){
      const name=node.function_name.toLowerCase();
      if(node.catalog||node.schema||(!functions.has(name)&&!expressionlessFunctions.has(name)))throw new StudioSyntax("Function unavailable: "+name,location);
    }
    if(type==="JOIN"){
      joinCount++;
      if(String(node.ref_type).toUpperCase()==="CROSS"||String(node.join_type).toUpperCase()==="CROSS"||!hasJoinKey(node.condition,relationAliases(node.left),relationAliases(node.right))&&!(Array.isArray(node.using_columns)&&node.using_columns.length))cross++;
    }
    if(type==="LIMIT_MODIFIER"&&node.limit){
      const limit=asNode(asNode(node.limit)?.value);
      if(!limit||limit.is_null||typeof limit.value!=="number"||!Number.isSafeInteger(limit.value)||limit.value<0||limit.value>studioPreview)
        throw new StudioSyntax("Use a whole-number LIMIT between 0 and 500.",location);
    }
    if(type==="LIMIT_MODIFIER"&&node.offset){
      const offset=asNode(asNode(node.offset)?.value);
      if(!offset||offset.is_null||typeof offset.value!=="number"||!Number.isSafeInteger(offset.value)||offset.value<0||offset.value>100_000)
        throw new StudioSyntax("Use a whole-number OFFSET between 0 and 100,000.",location);
    }
    if(type==="PIVOT"||type==="SET_OPERATION_NODE"||type==="SUBQUERY")complex=true;
    if(type==="INVALID"||type==="SHOW_REF")throw new StudioSyntax("Unsupported SQL structure.",location);
    if((type==="JOIN"||type==="PIVOT")&&["left","right","source"].some(key=>node[key]&& !tableTypes.has(String(asNode(node[key])?.type))))
      throw new StudioSyntax("Unsupported joined relation.",location);
    for(const [key,child] of Object.entries(node))if(key!=="cte_map")walk(child,scope,level+1);
  }
  if(!queryTypes.has(String(root.type)))throw new StudioSyntax("Only read-only SELECT, set queries and CTEs are supported.");
  walk(root,new Set(),0);
  if(joinCount>8)throw new StudioSyntax("Use at most eight joins in one statement.");
  if(cross && (complex||inputs.length<2||inputs.reduce((n,d)=>n*Math.max(1,d.rowCount),1)>100_000))
    throw new StudioSyntax("Joins without an explicit key need small project inputs and at most 100,000 input combinations.");
  return {cross,joinCount,rewrites};
}

type Connection=Awaited<ReturnType<Awaited<ReturnType<typeof database>>["connect"]>>;
export interface StudioView {
  id:string; name:string; sql:string; columns?:string[]; dependencies:{id:string;version?:string}[];
}

function viewSource(source:string, views:StudioView[], scope:Map<string,Dataset>) {
  const used = new Set<number>();
  const mentions = (text:string, name:string) => {
    const words = text.match(/"(?:""|[^"])*"|[\p{L}_][\p{L}\p{N}_$]*/gu) ?? [];
    return words.some(word => (word.startsWith('"') ? word.slice(1,-1).replaceAll('""','"') : word).toLowerCase() === name.toLowerCase());
  };
  for(let i=views.length-1;i>=0;i--){
    const view=views[i];
    if(mentions(source,view.name)||[...used].some(index=>mentions(views[index].sql,view.name)))used.add(i);
  }
  if(!used.size)return source;
  const names=new Set<string>();
  const entries=views.flatMap((view,i)=>{
    if(!used.has(i))return [];
    const key=view.name.toLowerCase();
    if(!view.name.trim()||key.startsWith("data_")||key.startsWith("duckdb_")||key.startsWith("sqlite_")||scope.has(key)||names.has(key))
      throw new StudioSyntax("A saved view name conflicts with this project schema.");
    names.add(key);
    const statements=scanScript(view.sql);
    if(statements.length!==1||statements[0].parameters.length)throw new StudioSyntax("A view needs one non-parameterized SELECT.");
    return [identifier(view.name)+" AS ("+statements[0].sql+")"];
  });
  const expanded="WITH "+entries.join(", ")+" SELECT * FROM ("+source+") AS studio_view_query";
  if(expanded.length>maxText)throw new StudioSyntax("The query and referenced view definitions exceed 24,000 characters.");
  return expanded;
}

export interface ValidatedQuery {
  sql:string; source:string; parameters:string[]; dependencies:Dataset[]; diagnostics:string[]; views:StudioView[]; bound?:(string|number|boolean|null)[];
}

export async function validateScript(conn:Connection, scope:Map<string,Dataset>, source:string, signal?:AbortSignal, views:StudioView[]=[]):Promise<ValidatedQuery[]> {
  const statements=scanScript(source);
  try{await conn.query("LOAD json");}catch{throw new StudioSyntax("The local SQL parser extension could not load.");}
  if(!statements.length)throw new StudioSyntax("Enter a SELECT query.");
  return Promise.all(statements.map(async ({original,sql,start,parameters})=>{
    signal?.throwIfAborted();
    const expanded=viewSource(sql,views,scope);
    // Strictly bound the only admitted recursive form to a single increasing integer sequence.
    const sequence=/^WITH\s+RECURSIVE\s+([a-z][a-z0-9_]*)\s*\(\s*([a-z][a-z0-9_]*)\s*\)\s+AS\s*\(\s*SELECT\s+1\s+UNION\s+ALL\s+SELECT\s+\2\s*\+\s*1\s+FROM\s+\1\s+WHERE\s+\2\s*<\s*(\d{1,4})\s*\)\s+SELECT\s+\*\s+FROM\s+\1(?:\s+ORDER\s+BY\s+\2)?\s*$/i.exec(expanded);
    const recursion=sequence&&Number(sequence[3])>=1&&Number(sequence[3])<=1000?sequence[1].toLowerCase():undefined;
    const parsed=await conn.query(`SELECT CAST(json_serialize_sql(${literal(expanded)}) AS VARCHAR)`).catch(e=>{throw new StudioSyntax("SQL parsing could not start: "+String(e),start);});
    const ast=JSON.parse(String(parsed.getChildAt(0)!.get(0))) as Node;
    if(ast.error)throw new StudioSyntax(String(ast.error_message??"Unsupported statement."),start+Number(ast.position??0));
    const statements=Array.isArray(ast.statements)?ast.statements:[];
    const root=statements.length===1?asNode(asNode(statements[0])?.node):undefined;
    if(!root)throw new StudioSyntax("Each statement must be a single SELECT query.", start);
    const dependencies=new Set<Dataset>();
    const {cross,joinCount,rewrites}=validateTree(root,scope,dependencies,recursion);
    signal?.throwIfAborted();
    let compiled:string;
    try{
      const encoded=await conn.query(`SELECT json_deserialize_sql(${literal(JSON.stringify(ast))}::JSON)`);
      compiled=String(encoded.getChildAt(0)!.get(0));
    }catch{
      const bytes=new TextEncoder().encode(expanded);
      compiled=expanded;
      for(const {position,name,sql:replacement} of rewrites.sort((a,b)=>b.position-a.position)){
        const offset=new TextDecoder().decode(bytes.subarray(0,position)).length;
        const token=/^(?:"(?:""|[^"])*"|[\p{L}_][\p{L}\p{N}_$]*)/u.exec(expanded.slice(offset))?.[0];
        const decoded=token?.startsWith('"')?token.slice(1,-1).replaceAll('""','"'):token;
        if(decoded?.toLowerCase()!==name.toLowerCase()||!token)throw new StudioSyntax("This relation cannot be safely qualified.",start+offset);
        compiled=compiled.slice(0,offset)+replacement+compiled.slice(offset+token.length);
      }
    }
    const diagnostics=[];
    if(cross)diagnostics.push("Cartesian join validated against the input row budget.");
    if(joinCount)diagnostics.push("Joins can multiply rows when keys repeat. Check key uniqueness in Data Model.");
    if(/order\s+by/i.test(original))diagnostics.push("Sorting a large input may be expensive. Filter before sorting when appropriate.");
    if(/\bselect\s+\*/i.test(original))diagnostics.push("A field list can reduce result width and transfer cost.");
    return {sql:compiled,source:original,parameters,dependencies:[...dependencies],diagnostics,views} satisfies ValidatedQuery;
  }));
}

function parameterValue(name:string, settings:Parameters) {
  const p=settings[name];
  if(!p)throw new Error("Set the value type for $"+name+".");
  const value=p.value||p.defaultValue||"";
  if(p.kind==="null")return null;
  if(!value&&p.required)throw new Error("Enter a value for $"+name+".");
  if(p.kind==="number"){
    if(!value.trim()||!Number.isFinite(Number(value)))throw new Error("$"+name+" must be a finite number.");
    return Number(value);
  }
  if(p.kind==="boolean"){
    if(!/^(true|false)$/i.test(value))throw new Error("$"+name+" must be true or false.");
    return value.toLowerCase()==="true";
  }
  if(p.kind==="date" && !/^\d{4}-\d{2}-\d{2}$/.test(value) || p.kind==="timestamp" && !Number.isFinite(Date.parse(value)))
    throw new Error("Enter a valid "+p.kind+" for $"+name+".");
  return value;
}

export interface StudioResult extends Result {
  elapsed:number; types:string[]; truncated:boolean; cellsTruncated?:boolean; query:ValidatedQuery; plan?:string;
}

export async function runStudio(data:Dataset,datasets:Dataset[],source:string,parameters:Parameters,signal:AbortSignal,
  mode:"query"|"explain"|"analyze"="query",multiple=false,views:StudioView[]=[]):Promise<StudioResult[]>{
  const conn=await (await database()).connect();
  const cancel=()=>{void conn.cancelSent().catch(()=>{});};
  signal.addEventListener("abort",cancel);
  try{
    signal.throwIfAborted();
    const queries=await validateScript(conn,catalogNames(data,datasets),source,signal,views);
    if(queries.length!==1&&!multiple)throw new StudioSyntax("Use Run all to execute more than one statement.");
    const results:StudioResult[]=[];
    for(const query of queries){
      await Promise.all(query.dependencies.map(ensureTable));signal.throwIfAborted();
      const values=query.parameters.map(key=>parameterValue(key,parameters));
      query.bound=values;
      const start=performance.now();
      if(mode!=="query"){
        if(mode==="analyze"&&values.length)throw new Error("Analyze a query without parameters.");
        const sql=(mode==="analyze"?"EXPLAIN ANALYZE ":"EXPLAIN ")+query.sql;
        const statement=values.length?await conn.prepare(sql):undefined;
        try{
          const reader=statement?await statement.send(...values):await conn.send(sql,true);
          const parts:string[]=[];
          for await(const batch of reader){signal.throwIfAborted();for(const row of batch)parts.push(String(row.explain_value));}
          const plan=parts.join("\n");
          results.push({columns:["Plan"],rows:[],types:["text"],elapsed:performance.now()-start,truncated:false,query,plan});
        }finally{await statement?.close();}
        continue;
      }
      const description=values.length?undefined:await conn.query("DESCRIBE ("+query.sql+")");
      const types=description?.toArray().map(row=>String(row.column_type));
      const resultSql=`SELECT left(COLUMNS(*)::VARCHAR,2049) FROM (${query.sql}) AS studio_result LIMIT ${studioPreview+1}`;
      const statement=values.length?await conn.prepare(resultSql):undefined;
      try{
        const reader=statement?await statement.send(...values):await conn.send(resultSql,true);
        await reader.open();
        const columns=reader.schema.fields.map(f=>f.name);
        if(columns.length>64)throw new Error("Select at most 64 output columns.");
        const rows:Result["rows"]=[];
        let chars=0,cellsTruncated=false,overBudget=false;
        for await(const batch of reader){
          signal.throwIfAborted();
          const vectors=batch.schema.fields.map((_,i)=>batch.getChildAt(i)!);
          for(let i=0;i<batch.numRows;i++){
            const row=vectors.map(v=>{const value=v.get(i) as string|null;if(value&&value.length>2048){cellsTruncated=true;return value.slice(0,2048);}return value;});
            chars+=row.reduce((sum,value)=>sum+(value?.length??0),0);
            if(chars>2_000_000){overBudget=true;break;}
            rows.push(row);
          }
          if(overBudget)break;
        }
        const elapsed=performance.now()-start;
        results.push({columns,rows:rows.slice(0,studioPreview),types:types??columns.map(()=>"Preview text"),elapsed,truncated:overBudget||rows.length>studioPreview,cellsTruncated,query});
      }finally{await statement?.close();}
    }
    signal.throwIfAborted();
    return results;
  }finally{signal.removeEventListener("abort",cancel);await conn.close();}
}
export async function exportStudio(query:ValidatedQuery,data:Dataset,datasets:Dataset[],format:string,signal:AbortSignal,progress:(message:string)=>void){
  const conn=await (await database()).connect();
  const cancel=()=>{void conn.cancelSent().catch(()=>{});};
  signal.addEventListener("abort",cancel);
  const captured=identifier("data_studio_"+crypto.randomUUID());
  let materialized=false;
  try{
    const [current]=await validateScript(conn,catalogNames(data,datasets),query.source,signal,query.views);
    const values=query.bound??[];
    if(current.parameters.length!==values.length)throw new Error("Run the query with valid bound values before exporting.");
    if(current.dependencies.length!==query.dependencies.length||current.dependencies.some(d=>!query.dependencies.some(previous=>previous.id===d.id&&previous.storageKey===d.storageKey)))
      throw new Error("An input version changed. Run the query again before exporting.");
    await Promise.all(current.dependencies.map(ensureTable));signal.throwIfAborted();
    const cap=values.length?20000:100000;
    const select=`SELECT * FROM (${current.sql}) AS export_input LIMIT ${cap+1}`;
    const countSql="SELECT count(*), coalesce(sum(octet_length(encode(to_json(counted)::VARCHAR))),0) FROM ("+select+") AS counted";
    const countStatement=values.length?await conn.prepare(countSql):undefined;
    try{
      const rows=countStatement?await countStatement.send(...values):await conn.send(countSql,true);
      for await(const batch of rows){
        if(Number(batch.getChildAt(0)?.get(0))>cap)throw new Error("The query exceeds the "+cap.toLocaleString()+"-row export limit. Narrow the query before exporting.");
        if(Number(batch.getChildAt(1)?.get(0))>32*1024*1024)throw new Error("The query exceeds the 32 MiB export size estimate. Narrow the result before exporting.");
      }
    }finally{await countStatement?.close();}
    let exportSql=current.sql;
    if(values.length){
      const capture=await conn.prepare(select);
      try{
        const result=await capture.query(...values);
        signal.throwIfAborted();
        if(result.numRows>cap||result.numCols>64)throw new Error("The bound export exceeds the row or column budget.");
        await conn.insertArrowTable(result,{name:captured.slice(1,-1),create:true});
        materialized=true;
        exportSql="SELECT * FROM "+captured;
      }finally{await capture.close();}
    }
    signal.throwIfAborted();
    return await (await import("./export")).exportTrustedQuery(exportSql,format,signal,progress);
  }finally{
    signal.removeEventListener("abort",cancel);
    try{if(materialized)await conn.query("DROP TABLE IF EXISTS "+captured);}
    finally{await conn.close();}
  }
}
