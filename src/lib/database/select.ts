import type { Dataset } from "@/lib/storage/catalog";
import { identifier,literal,table } from "@/lib/database/engine";

const functions = new Set("count sum avg min max median stddev_samp quantile_cont corr abs round lower upper length date_trunc coalesce if nullif date_diff year month day concat substr trim floor ceil sqrt rank dense_rank row_number lag lead".split(" "));
const distinctFunctions = new Set("count sum avg min max median stddev_samp quantile_cont".split(" "));
const windowFunctions = new Set("rank dense_rank row_number lag lead count sum avg min max".split(" "));
const tokenPattern = /\s+|'(?:''|[^'])*'|"(?:""|[^"])*"|[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?|<=|>=|<>|!=|[=<>+*/(),;%-]/gy;
export function compileSelect(data:Dataset,source:string,relation=table(data.id),expressionOnly=false, generated=false) {
  if(source.length>8192)throw new Error("Use at most 8192 SQL characters.");
  const tokens:string[]=[];tokenPattern.lastIndex=0;
  while(tokenPattern.lastIndex<source.length){
    const token=tokenPattern.exec(source)?.[0];
    if(!token)throw new Error("Unsupported SQL token. Use SELECT with the dataset table.");
    if(token.trim())tokens.push(token);
  }
  if(tokens.length>512)throw new Error("Simplify the query to at most 512 tokens.");
  let i=0,concatCalls=0;const aliases:string[]=[];
  const peek=()=>tokens[i]?.toLowerCase();
  function take(word:string){if(peek()!==word)return false;i++;return true;}
  function need(word:string){if(!take(word))throw new Error("Expected "+word.toUpperCase()+" near "+(tokens[i]??"end of query")+".");}
  function name(){
    const t=tokens[i++];
    if(t?.startsWith('"'))return t.slice(1,-1).replaceAll('""','"');
    if(!t||!/^[a-z_]\w*$/i.test(t))throw new Error("Expected a field name. Quote names containing spaces.");
    return t;
  }
  function list(item:()=>string){const items=[item()];while(take(","))items.push(item());return items.join(", ");}
  const precedence:Record<string,number>={or:1,and:2,"=":3,"<>":3,"!=":3,"<":3,">":3,"<=":3,">=":3,like:3,is:3,"+":4,"-":4,"*":5,"/":5,"%":5};
  function expr(min=0,depth=0):string {
    if(depth>16)throw new Error("Use fewer nested expressions.");
    let left:string;
    const t=tokens[i];
    if(take("(")){left="("+expr(0,depth+1)+")";need(")");}
    else if(take("-"))left="(-"+expr(6,depth+1)+")";
    else if(t?.startsWith("'")){i++;left=literal(t.slice(1,-1).replaceAll("''","'"));}
    else if(t && /^\d/.test(t)){i++;left=t;}
    else if(take("case")) {
      need("when"); left="CASE";
      do { left+=" WHEN "+expr(0,depth+1); need("then"); left+=" THEN "+expr(0,depth+1); } while(take("when"));
      if(take("else")) left+=" ELSE "+expr(0,depth+1);
      need("end"); left+=" END";
    }
    else if(take("null"))left="NULL";
    else if(t && functions.has(peek()) && tokens[i+1]==="("){
      const fn=t.toLowerCase();
      if(fn==="concat" && ++concatCalls>4)throw new Error("Use at most 4 CONCAT calls per query.");
      i+=2;
      const distinct=take("distinct");
      if(distinct && !distinctFunctions.has(fn))throw new Error("DISTINCT is only supported with aggregate functions.");
      const args=fn==="count" && take("*")?"*":peek()===")"?"":list(()=>expr(0,depth+1));
      if(distinct && args==="*")throw new Error("COUNT(DISTINCT *) is not supported. Specify a column.");
      need(")");left=fn+"("+(distinct?"DISTINCT ":"")+args+")";
      if (take("over")) {
        if(!windowFunctions.has(fn))throw new Error(fn.toUpperCase()+" cannot be used with OVER (...).");
        need("(");
        let frame = "";
        if (take("partition")) { need("by"); frame = "PARTITION BY " + list(() => expr(0,depth+1)); }
        need("order"); need("by");
        frame += " ORDER BY " + list(() => expr(0,depth+1) + (take("desc") ? " DESC" : take("asc") ? " ASC" : ""));
        if (take("rows")) {
          need("between");
          const preceding = take("unbounded") ? "UNBOUNDED" : tokens[i++];
          if (preceding !== "UNBOUNDED" && !/^\d{1,6}$/.test(preceding ?? "")) throw new Error("Invalid window size.");
          need("preceding"); need("and"); need("current"); need("row");
          frame += " ROWS BETWEEN " + preceding + " PRECEDING AND CURRENT ROW";
        }
        need(")"); left += " OVER (" + frame + ")";
      }
    }else{
      const n=name();const known=[...data.columns.map(c=>c.name),...aliases].find(c=>c.toLowerCase()===n.toLowerCase());
      if(known===undefined)throw new Error("Unknown field or unsupported function: "+n);
      left=identifier(known);
    }
    while(Object.hasOwn(precedence,peek()) && precedence[peek()]>=min){
      const op=peek();i++;
      if(op==="is"){const neg=take("not");need("null");left="("+left+" IS "+(neg?"NOT ":"")+"NULL)";}
      else left="("+left+" "+op+" "+expr(precedence[op]+1,depth+1)+")";
    }
    return left;
  }
  if(expressionOnly){ const formula=expr(); if(i!==tokens.length)throw new Error("Unexpected tokens after formula."); return formula; }
  need("select");const distinct=take("distinct");
  let columns=0;
  const projection=list(()=>{
    const start=i;
    let e:string;
    if(take("*")){columns+=data.columns.length;e="*";}else{columns++;e=expr();}
    if(generated && tokens.slice(start,i).some(token=>/^['0-9]/.test(token))) {
      throw new Error("Generated projections must use source fields and aggregates. Enter formulas manually.");
    }
    if(take("as")){const n=name();if(!n.trim())throw new Error("Alias cannot be empty.");aliases.push(n);e+=" AS "+identifier(n);}
    return e;
  });
  if(columns>32)throw new Error("Select at most 32 columns explicitly.");
  need("from");need("dataset");
  let sql="SELECT "+(distinct?"DISTINCT ":"")+projection+" FROM "+relation;
  if(take("where"))sql+=" WHERE "+expr();
  if(take("group")){need("by");sql+=" GROUP BY "+list(()=>expr());}
  if(take("having"))sql+=" HAVING "+expr();
  if(take("order")){need("by");sql+=" ORDER BY "+list(()=>expr()+(take("desc")?" DESC":take("asc")?" ASC":""));}
  let limit=500;
  if(take("limit")){const n=tokens[i++];if(!/^\d+$/.test(n)||Number(n)>500)throw new Error("LIMIT must be between 0 and 500.");limit=Number(n);}
  take(";");if(i!==tokens.length)throw new Error("Only one SELECT from dataset is supported. Check the remaining clauses.");
  return sql+" LIMIT "+limit;
}
