import type { UnderstandResult } from "./semantic-analysis";
import { words } from "./semantic-analysis";
import { identifier, table } from "@/lib/database/engine";
import { numeric, query } from "./analytics";
import type { Dataset } from "@/lib/storage/catalog";
import type { WorkbookKpi } from "./workbook-analytics";

// Prefer stable entity keys to counting rows (transactions, repeated visits,
// multiple marks per student, etc.). Never infer identity from a name.
const entities: Record<string,string> = {
  Sales:"order", Retail:"receipt", Finance:"transaction", Accounting:"journal",
  HR:"employee", Education:"student", Marketing:"campaign", "E-commerce":"order",
  Inventory:"product", "Supply Chain":"supplier", Healthcare:"patient",
  "Customer Management":"customer", "Personal Finance":"transaction", Banking:"account",
  "Real Estate":"property", "Project Management":"task", Manufacturing:"batch",
  Restaurant:"receipt", Hotel:"booking", Agriculture:"farm", Logistics:"shipment",
  "Social Media":"post", Survey:"respondent", Insurance:"policy", Investment:"holding",
  Sports:"player", Freelancing:"invoice", NGO:"donor", "Event Management":"attendee",
};

export async function domainMetrics(data:Dataset, semantic:UnderstandResult, where:string) {
  const fields = semantic.fields;
  const plans: {title:string; sql:string; note:string; percent:boolean}[] = [];
  const entity = entities[semantic.domain];
  const id = entity && fields.find(f => [entity+" id",entity+" number",entity+" code"].includes(words(f.name)));
  if (id) plans.push({title: "Distinct " + id.name + "s",sql:`count(distinct nullif(trim(cast(${identifier(id.name)} as varchar)),''))`,note:"Different nonblank identifiers",percent:false});
  const number = (pattern:RegExp) => fields.find(f=>numeric(f.type) && f.subtype!=="identifier" && pattern.test(words(f.name)));
  const ratios: [RegExp,RegExp,string][] = [
    [/^clicks$/,/^impressions$/,"Click-through rate"],
    [/^(obtained marks|marks obtained)$/,/^(maximum|max) marks$/,"Score percentage"],
    [/^actual$/,/^(target|budget)$/,"Target achievement"],
    [/^gross profit$/,/^net sales$/,"Gross margin"],
    [/^defective units$/,/^units produced$/,"Defect rate"],
    [/^occupied room nights$/,/^available room nights$/,"Occupancy"],
    [/^conversions$/,/^visits$/,"Conversion rate"],
  ];
  for (const [a,b,title] of ratios) {
    const n=number(a),d=number(b);
    if (!n || !d || n.currency!==d.currency || semantic.currencyFields.length) continue;
    const x=identifier(n.name),y=identifier(d.name);
    const valid=`count(${x})=count(*) AND count(${y})=count(*) AND min(${y})>0`;
    plans.push({title,sql:`CASE WHEN ${valid} THEN 100.0*sum(${x})/nullif(sum(${y}),0) END`,note:`Total ${n.name} / total ${d.name}`,percent:true});
    if (title==="Target achievement") plans.push({title:"Variance",sql:`CASE WHEN ${valid} THEN sum(${x}-${y}) END`,note:`${n.name} minus ${d.name}`,percent:false});
  }
  const dates=fields.filter(f=>/DATE|TIMESTAMP/.test(f.type));
  const start=dates.find(f=>/^start date$/.test(words(f.name))),end=dates.find(f=>/^end date$/.test(words(f.name)));
  if (start && end) {
    const delta=`date_diff('day', ${identifier(start.name)}, ${identifier(end.name)})`;
    plans.push({title:"Average days",sql:`avg(${delta}) FILTER (WHERE ${delta}>=0)`,note:"Completed intervals with end on or after start",percent:false});
  }
  const stock=number(/^(stock|on hand|stock quantity)$/),reorder=number(/^reorder level$/);
  if(stock && reorder && !fields.some(f=>f.role==="Date and time")) {
    plans.push({title:"Below reorder level",sql:`count(*) FILTER (WHERE ${identifier(stock.name)} < ${identifier(reorder.name)})`,note:"Snapshot records below their threshold",percent:false});
  }
  if (!plans.length) return [];
  const res=await query(data,`SELECT ${plans.map(p=>p.sql).join(",")} FROM ${table(data.id)}${where}`);
  const metrics:WorkbookKpi[]=[];
  plans.forEach((p,i)=>{
    const v=res.rows[0]?.[i];
    if (v==null || !Number.isFinite(Number(v))) return;
    metrics.push({title:p.title,value:Number(v).toLocaleString(undefined,{maximumFractionDigits:2})+(p.percent?"%":""),rawValue:Number(v),note:p.note,calculation:p.note,sourceTable:data.workbookTableName??data.name,sourceVersion:data.step?.label??"Original"});
  });
  return metrics;
}
