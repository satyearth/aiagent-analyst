"use client";

import {useState} from "react";
import {identifier} from "@/lib/data/engine";
import {numeric,temporal} from "@/lib/data/analytics";
import {studioFunctions,type StudioResult} from "@/lib/data/studio-sql";
import type {Dataset,Project} from "@/lib/data/catalog";
import {validateModel} from "@/lib/data/modeling";

const sample="(VALUES ('East', 4), ('West', 3), ('East', 7)) AS sales(region, amount)";
const examples=[
  {id:"filter",level:"Beginner",name:"Filter and sort transactions",hint:"WHERE keeps matching rows. ORDER BY controls their order.",sql:`SELECT amount FROM ${sample} WHERE region='East' ORDER BY amount DESC`,expected:[["7"],["4"]]},
  {id:"group",level:"Intermediate",name:"Grouped totals and HAVING",hint:"Group by region, then filter aggregated totals with HAVING.",sql:`SELECT region, SUM(amount) AS total FROM ${sample} GROUP BY region HAVING SUM(amount)>5 ORDER BY total DESC`,expected:[["East","11"]]},
  {id:"join",level:"Intermediate",name:"Join a lookup table",hint:"LEFT JOIN retains the rows from the left source, even without a matching key.",sql:"WITH l AS (SELECT 1 AS id), r AS (SELECT 2 AS id) SELECT l.id, r.id FROM l LEFT JOIN r ON l.id=r.id",expected:[["1",null]]},
  {id:"rank",level:"Advanced",name:"Rank aggregates in a CTE",hint:"Give the grouped calculation a name first, then rank the groups with a window.",sql:`WITH totals AS (SELECT region,SUM(amount) total FROM ${sample} GROUP BY region) SELECT region,DENSE_RANK() OVER(ORDER BY total DESC) AS r FROM totals ORDER BY r`,expected:[["East","1"],["West","2"]]},
  {id:"dates",level:"Advanced",name:"Dates and missing values",hint:"Use a typed date literal, DATE_DIFF, and COALESCE for missing values.",sql:"SELECT DATE_DIFF('day', DATE '2024-02-28', DATE '2024-03-01'), COALESCE(NULL, 0)",expected:[["2","0"]]},
  {id:"subquery",level:"Intermediate",name:"Filter a subquery",hint:"Use a derived table to name an intermediate total.",sql:"SELECT value FROM (SELECT 3+5 AS value) AS totals WHERE value>4",expected:[["8"]]},
] as const;
type Example=typeof examples[number];
const domains={
  Sales:["Top N","Map a product or region and a recorded amount."],
  Finance:["Period comparison","Confirm comparable currency, sign convention and reporting period."],
  HR:["Segmentation","Map the entity and a numeric measure. Define which population the rows represent."],
  Marketing:["Contribution","Confirm that the measure can be added across campaigns."],
  "E-commerce":["Revenue and profit","Map recorded revenue and attributable cost at the same grain."],
  Education:["Ranking","Map a subject or cohort and a measure that can be meaningfully summed."],
  Healthcare:["Monthly trend","Use a permitted operational measure at a consistent level of aggregation."],
  Inventory:["Top N","Map a product and a stock measure at a consistent snapshot date."],
  "Supply Chain":["Moving average","Map a comparable measure and a date. The window uses the latest three observed months."],
  "Customer Analytics":["Retention","Map a stable customer identifier and activity date. Incomplete final periods can lower the comparison."],
} as const;
type Domain=keyof typeof domains;
const patterns=["Top N","Monthly trend","Revenue and profit","Contribution","Ranking","Running total","Moving average","Period comparison","Duplicates","Missing values","Segmentation","Retention","Related tables"];

export function StudioLearning({data,tables,project,open,execute,checked,complete,busy}:{data:Dataset;tables:Map<string,Dataset>;project?:Project;open:(sql:string)=>void;execute:(sql?:string)=>Promise<StudioResult[]|undefined>;checked:string[];complete:(id:string)=>void;busy:boolean}){
  const [search,setSearch]=useState(""),[exercise,setExercise]=useState<Example>(),[message,setMessage]=useState("");
  const functions=studioFunctions.filter(fn=>/^[a-z]/.test(fn)&&fn.includes(search.toLowerCase()));
  async function check(){
    if(!exercise)return;
    setMessage("");
    const outcomes=await execute();
    if(!outcomes?.length||outcomes[0].plan){setMessage("Run a valid answer to check the exercise.");return;}
    const actual=outcomes[0];
    if(!actual.truncated&&JSON.stringify(actual.rows)===JSON.stringify(exercise.expected)){
      complete(exercise.id);setMessage("Your result matches the expected rows.");
    }else setMessage("The rows or their order differ from the expected result.");
  }
  return <details><summary>SQL learning and function reference</summary>
    <fieldset><legend>Find examples and supported functions</legend><label>Search SQL learning<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <p>{checked.length} of {examples.length} exercises verified.</p>
      {examples.filter(e=>(e.name+" "+e.level).toLowerCase().includes(search.toLowerCase())).map(e=><button key={e.id} onClick={()=>{setExercise(e);setMessage("");}}>{e.level} · {e.name}</button>)}
    </fieldset>
    {exercise&&<fieldset disabled={busy}><legend>{exercise.name}</legend><p>{exercise.hint}</p><p>Expected rows · <code>{JSON.stringify(exercise.expected)}</code></p>
      <button onClick={()=>open(exercise.sql)}>Open worked example</button><button onClick={()=>void check()}>Verify editor answer</button>{message&&<p role="status">{message}</p>}
    </fieldset>}
    <details><summary>Supported SQL functions ({functions.length})</summary>
      <p>Complete the function call with its arguments in the editor. Validated syntax and runtime binding errors are reported separately.</p>
      <div className="ws-prompt-chips">{functions.map(fn=><code key={fn}>{fn}</code>)}</div>
    </details>
    <details><summary>Common SQL errors</summary><dl><dt>Parser error</dt><dd>Check punctuation, quotes and the order of clauses.</dd><dt>Unknown project relation</dt><dd>Choose a table in Schema Explorer or define a CTE in the statement.</dd><dt>Binder error</dt><dd>Check the field alias, function argument type or GROUP BY list.</dd></dl></details>
    <StudioTemplates data={data} tables={tables} project={project} open={open}/>
  </details>;
}
function StudioTemplates({data,tables,project,open}:{data:Dataset;tables:Map<string,Dataset>;project?:Project;open:(sql:string)=>void}){
  const [domain,setDomain]=useState<Domain>("Sales"),[pattern,setPattern]=useState(patterns[0]),[lookup,setLookup]=useState("");
  const [dimension,setDimension]=useState(data.columns[0]?.name??""),[value,setValue]=useState(""),[second,setSecond]=useState(""),[date,setDate]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const available=data.columns.filter(c=>numeric(c.type)).map(c=>c.name),dates=data.columns.filter(c=>temporal(c.type)).map(c=>c.name);
  const category=identifier(dimension),measure=identifier(value),cost=identifier(second),timeline=identifier(date);
  const grouped=`SELECT ${category} AS group_name,SUM(${measure}) AS value FROM dataset GROUP BY 1`;
  const monthly=`SELECT date_trunc('month',${timeline}) AS month,SUM(${measure}) AS amount FROM dataset WHERE ${timeline} IS NOT NULL GROUP BY 1`;
  const metric=available.includes(value),time=dates.includes(date);
  const model=project?.model,related=tables.get(lookup);
  const edges=model?.relationships.filter(edge=>edge.active&&((edge.fromDatasetId===data.id&&edge.toDatasetId===related?.id)||(edge.toDatasetId===data.id&&edge.fromDatasetId===related?.id)))??[];
  let sql="";
  switch(pattern){
    case "Top N":if(metric)sql=grouped+" ORDER BY value DESC LIMIT 10";break;
    case "Monthly trend":if(metric&&time)sql=monthly+" ORDER BY month";break;
    case "Revenue and profit":if(metric&&available.includes(second)&&second!==value)sql=`SELECT SUM(${measure}) AS revenue,SUM(${measure}-${cost}) AS profit FROM dataset WHERE ${measure} IS NOT NULL AND ${cost} IS NOT NULL`;break;
    case "Contribution":if(metric)sql=`WITH totals AS (${grouped}) SELECT *,100*value/NULLIF(SUM(value) OVER(),0) AS percent FROM totals ORDER BY value DESC`;break;
    case "Ranking":if(metric)sql=`WITH totals AS (${grouped}) SELECT *,DENSE_RANK() OVER(ORDER BY value DESC) AS ranking FROM totals ORDER BY ranking`;break;
    case "Running total":if(metric&&time)sql=`WITH months AS (${monthly}) SELECT *,SUM(amount) OVER(ORDER BY month ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total FROM months ORDER BY month`;break;
    case "Moving average":if(metric&&time)sql=`WITH months AS (${monthly}) SELECT *,AVG(amount) OVER(ORDER BY month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) AS moving_avg FROM months ORDER BY month`;break;
    case "Period comparison":if(metric&&time)sql=`WITH months AS (${monthly}) SELECT a.month,a.amount,b.amount AS previous_amount,a.amount-b.amount AS change FROM months a LEFT JOIN months b ON b.month=a.month-INTERVAL '1 month' ORDER BY a.month`;break;
    case "Duplicates":sql=`SELECT ${category},COUNT(*) AS occurrences FROM dataset GROUP BY 1 HAVING COUNT(*)>1 ORDER BY occurrences DESC`;break;
    case "Missing values":sql=`SELECT COUNT(*) AS rows,COUNT(*)-COUNT(${category}) AS missing FROM dataset`;break;
    case "Segmentation":if(metric)sql=`WITH totals AS (${grouped}) SELECT *,NTILE(4) OVER(ORDER BY value DESC,group_name) AS quartile_segment FROM totals`;break;
    case "Related tables":{
      if(!model||edges.length!==1||validateModel(model,[...new Map([...tables.values()].map(d=>[d.id,d])).values()]).length)break;
      const [edge]=edges,forward=edge.fromDatasetId===data.id;
      const a=forward?edge.fromColumns:edge.toColumns,b=forward?edge.toColumns:edge.fromColumns;
      sql="SELECT a.*, b.* FROM dataset a LEFT JOIN "+identifier(lookup)+" b ON "+a.map((field,i)=>"a."+identifier(field)+" = b."+identifier(b[i])).join(" AND ")+" LIMIT 25";
      break;
    }
    case "Retention":if(time)sql=`WITH active AS (SELECT DISTINCT ${category} entity,date_trunc('month',${timeline}) AS month FROM dataset WHERE ${timeline} IS NOT NULL AND ${category} IS NOT NULL) SELECT a.month,COUNT(*) AS active,COUNT(b.entity) AS active_next_month FROM active a LEFT JOIN active b ON a.entity=b.entity AND b.month=a.month+INTERVAL '1 month' GROUP BY a.month ORDER BY a.month`;break;
  }
  function changed(update:()=>void){update();setConfirmed(false);}
  return <details><summary>Business query templates</summary>
    <fieldset><legend>Confirm field meaning for the selected domain</legend>
      <label>Domain<select aria-label="Template domain" value={domain} onChange={e=>changed(()=>{const d=e.target.value as Domain;setDomain(d);setPattern(domains[d][0]);})}>{Object.keys(domains).map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Template<select aria-label="Query template" value={pattern} onChange={e=>changed(()=>setPattern(e.target.value))}>{patterns.map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Group or entity field<select value={dimension} onChange={e=>changed(()=>setDimension(e.target.value))}>{data.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
      <label>Measure field<select aria-label="Measure field" value={value} onChange={e=>changed(()=>setValue(e.target.value))}><option value="">Unmapped</option>{available.map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Cost field<select value={second} onChange={e=>changed(()=>setSecond(e.target.value))}><option value="">Unmapped</option>{available.map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Date field<select value={date} onChange={e=>changed(()=>setDate(e.target.value))}><option value="">Unmapped</option>{dates.map(item=><option key={item}>{item}</option>)}</select></label>
      <p>{domains[domain][1]}</p>
      {pattern==="Related tables"&&<label>Related dataset<select value={lookup} onChange={e=>changed(()=>setLookup(e.target.value))}><option value="">Choose</option>{[...tables].filter(([,d])=>d.id!==data.id).map(([alias])=><option key={alias}>{alias}</option>)}</select></label>}
      {!sql?<p>{pattern==="Related tables"?"Choose a dataset with one validated active relationship to this dataset.":"Map the fields required for this calculation."}</p>:<pre className="ws-studio-plan">{sql}</pre>}
      {sql&&<label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirm field meaning, units and row grain</label>}
      <button disabled={!sql||!confirmed} onClick={()=>open(sql)}>Open template in editor</button>
    </fieldset>
  </details>;
}
