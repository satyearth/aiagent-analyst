"use client";

import {useMemo,useState} from "react";
import type {Dataset,Project} from "@/lib/data/catalog";
import {validateModel} from "@/lib/data/modeling";
import {identifier,literal} from "@/lib/data/engine";

const joinModes=["INNER","LEFT","RIGHT","FULL","SEMI","ANTI","CROSS"];
const filters=["=","<>",">","<",">=","<=","LIKE"];
interface Rule {column:string;op:string;value:string;parameter:boolean;group:number}
const blankRule=(group:number):Rule=>({column:"",op:"=",value:"",parameter:false,group});
export function StudioBuilder({tables,project,open,save,execute,busy,canOpen}:{tables:Map<string,Dataset>;project?:Project;open:(sql:string)=>void;save:(sql:string)=>void;execute:(sql:string)=>void;busy:boolean;canOpen:boolean}){
  const [base,setBase]=useState("dataset"),[right,setRight]=useState(""),[join,setJoin]=useState("INNER");
  const [keys,setKeys]=useState([{l:"",r:""}]),[selected,setSelected]=useState<string[]>([]);
  const [aliases,setAliases]=useState<Record<string,string>>({}),[distinct,setDistinct]=useState(false);
  const [metric,setMetric]=useState(""),[aggregate,setAggregate]=useState("count"),[group,setGroup]=useState("");
  const [expression,setExpression]=useState(""),[having,setHaving]=useState(""),[order,setOrder]=useState(""),[descending,setDescending]=useState(false);
  const [additional,setAdditional]=useState<{table:string;mode:string;left:string;right:string}[]>([]);
  const [rules,setRules]=useState<Rule[]>([]),[limit,setLimit]=useState(25),[offset,setOffset]=useState(0);
  const left=tables.get(base), lookup=tables.get(right);
  const related=project?.model?.relationships.filter(r=>r.active&&((r.fromDatasetId===left?.id&&r.toDatasetId===lookup?.id)||(r.toDatasetId===left?.id&&r.fromDatasetId===lookup?.id)))??[];
  const columns=useMemo(()=>[...(left?.columns??[]).map(c=>({key:"a."+c.name,label:"a · "+c.name})),
    ...(!["SEMI","ANTI"].includes(join)?(lookup?.columns??[]).map(c=>({key:"b."+c.name,label:"b · "+c.name})):[]),...additional.flatMap((item,i)=>{const tag=String.fromCharCode(99+i);return (tables.get(item.table)?.columns??[]).map(c=>({key:tag+"."+c.name,label:tag+" · "+c.name}));})],[left,lookup,join,additional,tables]);
  const column=(key:string)=>{
    const field=columns.find(c=>c.key===key);if(!field)throw new Error("Choose a valid column.");
    return key[0]+"."+identifier(key.slice(2));
  };
  let sql="",error="";
  try{
    if(!left)throw new Error("Choose a project table.");
    if(!Number.isInteger(limit)||limit<1||limit>500||!Number.isInteger(offset)||offset<0||offset>100000)throw new Error("Use LIMIT 1–500 and OFFSET 0–100,000.");
    const list=selected.map(key=>column(key)+(aliases[key]?.trim()?" AS "+identifier(aliases[key].trim()):""));
    if(group&&!selected.includes(group))list.push(column(group));
    if(metric){const fn=aggregate;if(!["count","sum","avg","min","max","count distinct"].includes(fn))throw new Error("Choose an aggregate.");
      list.push((fn==="count distinct"?"count(DISTINCT ":fn+"(")+column(metric)+") AS value");}
    if(expression.trim())list.push("("+expression.trim()+") AS calculated");
    const terms:string[]=[];
    for(const id of [0,1]){
      const items=rules.filter(r=>r.group===id&&r.column).map(r=>{
        if(!filters.includes(r.op))throw new Error("Invalid operator.");
        if(r.parameter&&!/^[A-Za-z_]\w*$/.test(r.value))throw new Error("Parameter names must start with a letter or underscore.");
        return column(r.column)+" "+r.op+" "+(r.parameter?"$"+r.value:literal(r.value));
      });if(items.length)terms.push("("+items.join(" AND ")+")");
    }
    let make=`SELECT ${distinct?"DISTINCT ":""}${list.length?list.join(", "):"a.*"}\nFROM ${identifier(base)} AS a`;
    if(lookup){
      if(join!=="CROSS"&&keys.some(k=>!left.columns.some(c=>c.name===k.l)||!lookup.columns.some(c=>c.name===k.r)))throw new Error("Map each join key.");
      make+=`\n${join} JOIN ${identifier(right)} AS b`;
      if(join!=="CROSS")make+=" ON "+keys.map(k=>"a."+identifier(k.l)+" = b."+identifier(k.r)).join(" AND ");
    }
    additional.forEach((item,i)=>{
      const joined=tables.get(item.table);
      if(!joined||!left.columns.some(c=>c.name===item.left)||!joined.columns.some(c=>c.name===item.right)||!["INNER","LEFT","RIGHT","FULL"].includes(item.mode))throw new Error("Map the table and keys for every additional join.");
      const tag=String.fromCharCode(99+i);
      make+="\n"+item.mode+" JOIN "+identifier(item.table)+" AS "+tag+" ON a."+identifier(item.left)+" = "+tag+"."+identifier(item.right);
    });
    if(terms.length)make+="\nWHERE "+terms.join(" OR ");
    if(group)make+="\nGROUP BY "+column(group);
    if(having.trim())make+="\nHAVING "+having.trim();
    if(order)make+="\nORDER BY "+column(order)+(descending?" DESC":" ASC");
    sql=make+"\nLIMIT "+limit+(offset?" OFFSET "+offset:"");
  }catch(e){error=e instanceof Error?e.message:String(e);}
  const tableOptions=[...tables.keys()].map(t=><option key={t}>{t}</option>);
  const options=columns.map(c=><option key={c.key} value={c.key}>{c.label}</option>);
  const model=project?.model;
  const relationshipValid=related.length===1&&!!model&&!validateModel(model,[...new Map([...tables.values()].map(d=>[d.id,d])).values()]).length;
  function useRelationship(){
    if(!relationshipValid)return;
    const [edge]=related,forward=edge.fromDatasetId===left?.id;
    const a=forward?edge.fromColumns:edge.toColumns,b=forward?edge.toColumns:edge.fromColumns;
    setKeys(a.map((l,i)=>({l,r:b[i]})));
  }
  function updateJoin(index:number,patch:Partial<(typeof additional)[number]>){setAdditional(additional.map((item,i)=>i===index?{...item,...patch}:item));}
  function selectBase(v:string){setBase(v);setAdditional([]);setSelected([]);setGroup("");setMetric("");setOrder("");setKeys([{l:"",r:""}]);setRules([]);}
  return <details><summary>Visual query builder</summary>
    <p>Build a query from project fields. Use the SQL editor to vary the generated query. Visual settings stay separate from manually edited SQL.</p>
    <fieldset disabled={busy}><legend>Tables and output</legend>
      <label>Base table<select aria-label="Builder base table" value={base} onChange={e=>selectBase(e.target.value)}>{tableOptions}</select></label>
      <label>Join table<select aria-label="Builder join table" value={right} onChange={e=>{setRight(e.target.value);setKeys([{l:"",r:""}]);}}><option value="">No join</option>{tableOptions}</select></label>
      {lookup&&<><label>Join type<select aria-label="Builder join type" value={join} onChange={e=>setJoin(e.target.value)}>{joinModes.map(j=><option key={j}>{j}</option>)}</select></label>
        <p>{join==="CROSS"?"A Cartesian join requires small inputs.":"Repeated join keys can multiply rows. Verify relationships in Data Model."}</p>
        {related.length>1&&<p>Several model relationships match. Select the intended keys manually.</p>}
        {relationshipValid&&join!=="CROSS"&&<button onClick={useRelationship}>Use validated relationship keys</button>}
        {join!=="CROSS"&&keys.map((k,i)=><div key={i} className="ws-bar-group">
          <label>Left key {i+1}<select aria-label={"Left key "+(i+1)} value={k.l} onChange={e=>setKeys(keys.map((k,j)=>i===j?{...k,l:e.target.value}:k))}><option value="">Choose</option>{left?.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
          <label>Right key {i+1}<select aria-label={"Right key "+(i+1)} value={k.r} onChange={e=>setKeys(keys.map((k,j)=>i===j?{...k,r:e.target.value}:k))}><option value="">Choose</option>{lookup.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
        </div>)}
        {join!=="CROSS"&&keys.length<4&&<button onClick={()=>setKeys([...keys,{l:"",r:""}])}>Add join key</button>}
        {keys.length>1&&<button onClick={()=>setKeys(keys.slice(0,-1))}>Remove last key</button>}
      </>}
      {additional.map((item,i)=><fieldset key={i}><legend>Additional join {i+1} (base keys)</legend>
        <label>Table<select value={item.table} onChange={e=>updateJoin(i,{table:e.target.value,right:""})}><option value="">Choose</option>{tableOptions}</select></label>
        <label>Type<select value={item.mode} onChange={e=>updateJoin(i,{mode:e.target.value})}>{["INNER","LEFT","RIGHT","FULL"].map(mode=><option key={mode}>{mode}</option>)}</select></label>
        <label>Base key<select value={item.left} onChange={e=>updateJoin(i,{left:e.target.value})}><option value="">Choose</option>{left?.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
        <label>Joined key<select value={item.right} onChange={e=>updateJoin(i,{right:e.target.value})}><option value="">Choose</option>{tables.get(item.table)?.columns.map(c=><option key={c.name}>{c.name}</option>)}</select></label>
      </fieldset>)}
      {additional.length>0&&<button onClick={()=>{const tag=String.fromCharCode(98+additional.length)+".";setSelected(selected.filter(c=>!c.startsWith(tag)));setAdditional(additional.slice(0,-1));}}>Remove last joined table</button>}
      <button disabled={additional.length>=4} onClick={()=>setAdditional([...additional,{table:"",mode:"LEFT",left:"",right:""}])}>Join another table</button>
      <label>Columns<select aria-label="Builder columns" multiple value={selected} onChange={e=>setSelected(Array.from(e.target.selectedOptions,o=>o.value))}>{options}</select></label>
      {selected.map(c=><label key={c}>Alias for {c}<input value={aliases[c]??""} onChange={e=>setAliases({...aliases,[c]:e.target.value})}/></label>)}
      <label>Group by<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">None</option>{options}</select></label>
      <label>Aggregate field<select value={metric} onChange={e=>setMetric(e.target.value)}><option value="">None</option>{options}</select></label>
      <label>Aggregate<select value={aggregate} onChange={e=>setAggregate(e.target.value)}>{["count","sum","avg","min","max","count distinct"].map(fn=><option key={fn}>{fn}</option>)}</select></label>
      <label>Calculated expression<input value={expression} onChange={e=>setExpression(e.target.value)}/></label>
      <label>HAVING expression<input value={having} onChange={e=>setHaving(e.target.value)}/></label>
      <label>Sort field<select value={order} onChange={e=>setOrder(e.target.value)}><option value="">None</option>{options}</select></label>
      <label><input type="checkbox" checked={descending} onChange={e=>setDescending(e.target.checked)}/>Descending</label>
      <label><input type="checkbox" checked={distinct} onChange={e=>setDistinct(e.target.checked)}/>Distinct rows</label>
      <label>Limit<input type="number" min="1" max="500" value={limit} onChange={e=>setLimit(Number(e.target.value))}/></label>
      <label>Offset<input type="number" min="0" max="100000" value={offset} onChange={e=>setOffset(Number(e.target.value))}/></label>
    </fieldset>
    <fieldset disabled={busy}><legend>Filter groups</legend><p>Conditions in each group use AND. Groups combine with OR.</p>
      {[0,1].map(g=><fieldset key={g}><legend>Group {g+1}</legend>
        {rules.map((r,i)=>r.group===g&&<div key={i} className="ws-bar-group">
          <label>Field<select value={r.column} onChange={e=>setRules(rules.map((x,j)=>i===j?{...x,column:e.target.value}:x))}><option value="">Choose</option>{options}</select></label>
          <label>Operator<select value={r.op} onChange={e=>setRules(rules.map((x,j)=>i===j?{...x,op:e.target.value}:x))}>{filters.map(op=><option key={op}>{op}</option>)}</select></label>
          <label>{r.parameter?"Parameter name":"Value"}<input value={r.value} onChange={e=>setRules(rules.map((x,j)=>i===j?{...x,value:e.target.value}:x))}/></label>
          <label><input type="checkbox" checked={r.parameter} onChange={e=>setRules(rules.map((x,j)=>i===j?{...x,parameter:e.target.checked}:x))}/>Bind parameter</label>
          <button onClick={()=>setRules(rules.filter((_,j)=>i!==j))}>Remove filter</button>
        </div>)}
        <button disabled={rules.length===12} onClick={()=>setRules([...rules,blankRule(g)])}>Add filter</button>
      </fieldset>)}
    </fieldset>
    {error?<p>{error}</p>:<pre className="ws-studio-plan">{sql}</pre>}
    <fieldset disabled={busy||!sql}><legend>Generated SQL</legend>
      <button disabled={!canOpen} onClick={()=>open(sql)}>Open generated SQL in editor</button>
      <button onClick={()=>execute(sql)}>Run generated query</button>
      <button onClick={()=>save(sql)}>Save generated query</button>
    </fieldset>
  </details>;
}
