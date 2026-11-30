"use client";

import {scanScript,type Parameter,type Parameters} from "@/lib/data/studio-sql";

export function StudioParameters({source,parameters,change,disabled}:{source:string;parameters:Parameters;change:(values:Parameters)=>void;disabled:boolean}){
  let names:string[];
  try{names=[...new Set(scanScript(source).flatMap(s=>s.parameters))];}catch{return null;}
  if(!names.length)return null;
  function edit(key:string,current:Parameter,patch:Partial<Parameter>){change({...parameters,[key]:{...current,...patch}});}
  return <details open><summary>Query parameters ({names.length})</summary>
    <fieldset disabled={disabled}><legend>Values bound by DuckDB</legend>
      {names.map(name=>{
        const value=parameters[name]??{kind:"text" as const,value:""};
        return <div className="ws-studio-parameter" key={name}>
          <strong><code>{"$"+name}</code></strong>
          <label>Type<select aria-label={name+" parameter type"} value={value.kind} onChange={e=>edit(name,value,{kind:e.target.value as Parameter["kind"]})}>
            {["text","number","boolean","date","timestamp","null"].map(kind=><option key={kind}>{kind}</option>)}
          </select></label>
          {value.kind!=="null"&&<>
            <label>Value<input aria-label={name+" parameter value"} type={value.kind==="date"?"date":value.kind==="number"?"number":"text"}
              value={value.value} onChange={e=>edit(name,value,{value:e.target.value})}/></label>
            <label>Default<input aria-label={name+" parameter default"} value={value.defaultValue??""} onChange={e=>edit(name,value,{defaultValue:e.target.value})}/></label>
            <label><input type="checkbox" checked={!!value.required} onChange={e=>edit(name,value,{required:e.target.checked})}/>Required</label>
          </>}
          <label>Description<input aria-label={name+" parameter description"} value={value.description??""} onChange={e=>edit(name,value,{description:e.target.value})}/></label>
        </div>;
      })}
    </fieldset>
  </details>;
}
