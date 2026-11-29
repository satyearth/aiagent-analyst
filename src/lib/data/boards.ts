import type { Dataset, SavedQuery } from "./catalog";
import { aggregate,query,recommend,where,type Filter } from "./analytics";
import { table } from "./engine";
import { compileSelect } from "./select";

import type { Board, Widget } from "./board-types";
export function newWidget(data:Dataset,position:number):Widget{
  return {id:crypto.randomUUID(),title:"",mapping:recommend(data),color:"#625acb",labels:false,queryId:"",drill:"",
    x:0,y:position,w:6,h:4};
}
export function retailBoard(data:Dataset,products:boolean):Board{
  const specs=products?[["bar","Product sales","Product","Revenue"],["donut","Units by region","Region","Units"],["table","Orders","Date","Revenue"]]:
    [["kpi","Total revenue","Region","Revenue"],["bar","Revenue by region","Region","Revenue"],["line","Daily revenue","Date","Revenue"]];
  return {id:crypto.randomUUID(),name:products?"Product mix":"Retail overview",filters:[],widgets:specs.map(([kind,title,dimension,measure],i)=>{
    const w=newWidget(data,i===2?4:0);return {...w,title,x:i===1?6:0,w:i===2?12:6,drill:dimension==="Region"?"Product":"",
      mapping:{...w.mapping,kind,dimension,measure,sort:kind==="line"?"dimension":"descending"}};
  })};
}
export async function querySchema(data:Dataset,saved:SavedQuery):Promise<Dataset>{
  const r=await query(data,"DESCRIBE ("+compileSelect(data,saved.sql)+")");
  return {...data,columns:r.rows.map(row=>({name:row[0]!,type:row[1]!}))};
}
export async function widgetResult(data:Dataset,w:Widget,filters:Filter[],saved?:SavedQuery){
  if(!w.queryId)return aggregate(data,w.mapping,filters);
  if(!saved)throw new Error("Select an available saved query.");
  const schema=await querySchema(data,saved);
  const input="(SELECT * FROM "+table(data.id)+where(data,filters)+") AS filtered_dataset";
  return aggregate(schema,w.mapping,[],"("+compileSelect(data,saved.sql,input)+") AS saved_result");
}
