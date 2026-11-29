import type {Dataset} from "./catalog";
import {numeric,temporal,recommend,type Mapping,type Result} from "./analytics";
import {identifier} from "./engine";
import {execute} from "./sql-run";
import {profile} from "./cleaning";

export interface Message {id:string;question:string;mode:string;answer:string;sql?:string;result?:Result;mapping?:Mapping;cleaning?:boolean}
export async function answer(data:Dataset,question:string,signal:AbortSignal,modelSql?:string):Promise<Message> {
  const q=question.toLowerCase();
  const mentioned=data.columns.filter(c=>q.includes(c.name.toLowerCase())).sort((a,b)=>q.indexOf(a.name.toLowerCase())-q.indexOf(b.name.toLowerCase()));
  const nums=data.columns.filter(c=>numeric(c.type));
  const measures=mentioned.filter(c=>numeric(c.type));
  const first=measures[0]??nums[0], col=first&&identifier(first.name);
  const message:Message={id:crypto.randomUUID(),question,mode:modelSql===undefined?"Rule-based":"Local AI",answer:""};
  const mapping=recommend(data);
  if(modelSql===undefined && /clean|quality|missing|anomal|outlier/.test(q)){
    const r=await profile(data);signal.throwIfAborted();
    message.answer=`Found ${r.duplicates} duplicate rows. Potential outliers use the 1.5 × IQR rule. Review flagged columns before changing values.`;
    message.result={columns:["Column","Missing","Whitespace","Potential outliers"],rows:r.columns.map(c=>[c.name,String(c.absent),String(c.whitespace),String(c.outliers)])};
    message.cleaning=true;return message;
  }
  let sql=modelSql;
  if(sql===undefined){
    const dim=mentioned.find(c=>!numeric(c.type))??data.columns.find(c=>temporal(c.type)&&/trend|time/.test(q))??data.columns.find(c=>c.type==="VARCHAR");
    const fn=/average|mean/.test(q)?"avg":/median/.test(q)?"median":/minimum|lowest/.test(q)?"min":/maximum|highest/.test(q)?"max":"sum";
    const topMatch=q.match(/\b(?:top|bottom|highest|lowest)\s+(\d+)\b/);
    const limit=topMatch?Math.min(100,Math.max(1,Number(topMatch[1]))):100;
    const desc=/\b(?:top|highest|largest|most)\b/.test(q);
    if(/correlat/.test(q)){
      const other=measures[1]??nums.find(c=>c!==first);
      if(!other||!first)throw new Error("Correlation needs two numeric columns.");
      sql=`SELECT corr(${col}, ${identifier(other.name)}) AS correlation FROM dataset`;
    }else if(/(?:unique|distinct)/.test(q)&&(mentioned[0]??dim??first)){
      const target=mentioned[0]??dim??first!;
      sql=`SELECT count(DISTINCT ${identifier(target.name)}) AS distinct_count FROM dataset`;
    }else if((/chart|widget|trend|group|\bby\b|over time/.test(q)||topMatch)&&dim){
      const d=identifier(dim.name),agg=col?fn+"("+col+")":"count(*)";
      const orderBy=topMatch?`metric ${desc?"DESC":"ASC"}`:d;
      sql=`SELECT ${d}, ${agg} AS metric FROM dataset GROUP BY ${d} ORDER BY ${orderBy} LIMIT ${limit}`;
      message.mapping={...mapping,kind:temporal(dim.type)?"line":"bar",dimension:dim.name,measure:first?.name??dim.name,aggregation:col?fn:"count",sort:topMatch?(desc?"descending":"ascending"):"dimension"};
    }else if(/summary|summari|overview/.test(q)){
      sql="SELECT count(*) AS rows"+(col?`, min(${col}) AS minimum, avg(${col}) AS mean, max(${col}) AS maximum`:"")+" FROM dataset";
    }else if(/how many rows|row count|count rows/.test(q))sql="SELECT count(*) AS rows FROM dataset";
    else if(col && /total|sum|average|mean|median|minimum|maximum|highest|lowest/.test(q))sql=`SELECT ${fn}(${col}) AS metric FROM dataset`;
    else throw new Error("Try a row count, unique count, average, top N, grouped chart, trend, correlation or cleaning question. Use SQL Editor for custom conditions.");
  }
  message.sql=sql;
  message.result=await execute(data,sql,signal);
  message.answer=message.result.rows.length===1?message.result.columns.map((c,i)=>c+" = "+(message.result!.rows[0][i]??"NULL")).join(" · "):message.result.rows.length+" result rows.";
  return message;
}
