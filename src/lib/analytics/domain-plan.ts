import { chartFinding } from "./findings";
import { monthChange } from "./sales-pivots";
import { parsedDate } from "@/lib/cleaning/cleaning";
import type { UnderstandResult } from "./semantic-analysis";
import { words } from "./semantic-analysis";
import { identifier, table, literal } from "@/lib/database/engine";
import { numeric, query } from "./analytics";
import type { Dataset } from "@/lib/storage/catalog";
import type { DashboardFilters, WorkbookAnalysis, WorkbookKpi } from "./workbook-analytics";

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

// Domain plans bind semantic roles, never tab positions or file names. A lookup
// can enrich a fact only after its approved key has passed a fresh uniqueness test.
type DomainPlan = Pick<WorkbookAnalysis,"primary"|"charts"|"kpis"|"definitions"|"insights"|"limitations"|"filterOptions"|"reportingPeriod"|"supporting"|"title">;
type Rows = (string|null)[][];
const labelOf = (d:Dataset)=>d.workbookTableName ?? d.sheet ?? d.name;
function field(d:Dataset,re:RegExp,measure=false) {
  const matches=d.columns.filter(c=>re.test(words(c.name).replace(/ (inr|usd|eur|gbp|aud|cad|jpy)$/,"")) && (!measure || numeric(c.type)));
  return matches.length===1 ? identifier(matches[0].name) : "";
}
const moneyCode=(col:string)=>col.match(/\b(INR|USD|EUR|GBP|CAD|AUD|JPY)\b/i)?.[1].toUpperCase();
const keySql=(key:string)=>`nullif(trim(cast(${key} as varchar)),'')`;
const fmt=(n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:4});

export async function planDomain(tables:Dataset[],filters:DashboardFilters|undefined,
  linked:(fact:Dataset, lookup:Dataset, key:string)=>Promise<boolean>,
  relation = table, inferredUnit:(id:string,col:string)=>string|undefined = ()=>undefined):Promise<DomainPlan|undefined> {
  function find(...patterns:RegExp[]){
    const matches=tables.filter(t=>patterns.every(re=>field(t,re)));
    return matches.length===1 ? matches[0] : undefined;
  }
  const employee=/^(employee|staff|worker) (id|code|number)$/;
  const student=/^(student|learner|pupil) (id|code|number)$/;
  const subject=/^(subject|course|module) (id|code)$/;
  const product=/^(product id|item id|sku)$/;
  const warehouse=/^(warehouse|location|depot) (id|code)$/;
  const date=/^(snapshot|as of|stock|inventory) date$/;
  const stock=/^(stock quantity|units on hand|stock|on hand|stock on hand)$/;
  const marks=/^(obtained marks|marks obtained|marks|score|points earned)$/;
  const flow=/^(transaction type|type|flow type|direction|entry type|cash flow)$/;
  const amount=/^(transaction amount|amount|value|entry amount|payment amount)$/;
  const status=/^(attendance status|attendance|presence status)$/;
  const att=find(employee,status), edu=find(student,subject,marks), inv=find(product,date,stock);
  const ledger=find(flow,amount,/^(transaction date|date|posting date|entry date|payment date)$/);
  const selected=att??edu??inv??ledger;
  if(!selected)return;
  const primary:Dataset=selected;
  const plan:DomainPlan={primary,kpis:[],charts:[],definitions:[],insights:[],limitations:[]};
  const run=async(sql:string)=>(await query(primary,sql)).rows;
  const one=async(sql:string)=>(await run(sql))[0];
  const metric=(title:string,v:unknown,note:string,src:Dataset=primary,unit?:string)=>{
    if(v==null || !Number.isFinite(Number(v)))return;
    const rawValue=Number(v);
    let value: string;
    if (unit && unit !== "%") {
      try {
        value = new Intl.NumberFormat("en-US",{style:"currency",currency:unit,minimumFractionDigits:0,maximumFractionDigits:2}).format(rawValue);
      } catch {
        value = `${unit} ${fmt(rawValue)}`;
      }
    } else {
      value = fmt(rawValue)+(unit??"");
    }
    plan.kpis.push({title,value,rawValue,note,sourceTable:labelOf(src),sourceVersion:src.step?.label??"Original",calculation:note});
  };
  function plot(section:string,title:string,dimension:string,measure:string,rows:Rows,kind:"bar"|"line"="bar",src:Dataset=primary) {
    if(!rows.length)return;
    const additive = !/mean|average|budget less/i.test(measure);
    const finding = chartFinding(rows, kind, measure, additive);
    plan.charts.push({section,title,note:measure,finding,result:{columns:[dimension,measure],rows},
      sourceTable:labelOf(src),sourceVersion:src.step?.label??"Original",
      mapping:{kind,dimension,measure,second:measure,aggregation:additive ? "sum" : "comparison",sort:"dimension"}});
  }
  async function scope(name:string,expr:string,from:string) {
    const values=(await run(`SELECT DISTINCT ${expr} FROM ${from} WHERE ${expr} IS NOT NULL ORDER BY 1 LIMIT 500`)).map(r=>r[0]!);
    plan.filterOptions={categoryColumn:name,categoryValues:values};
    const selected=filters?.categoryValue;
    if(selected && values.includes(selected)){
      plan.definitions.push({term:"Active filter",meaning:name+" · "+selected});
      return ` WHERE ${expr} = ${literal(selected)}`;
    }
    return "";
  }
  async function evidence(source:string){
    plan.supporting=await query(primary,`SELECT * FROM ${source} LIMIT 50`);
  }
  const source=relation(primary.id);
  if(att){
    plan.title="Workforce & attendance";
    const dep=/^(department|team|division) (id|code)$/;
    const staff=find(employee,/^(employment status|employee status)$/) ?? find(employee,/^(employee name|staff name)$/);
    const departments=find(dep,/^(department|team|division)( name)?$/);
    const pay=find(employee,/^(base pay|basic pay|gross pay|net pay|payroll amount)$/);
    const id=field(att,employee), day=field(att,/^(attendance date|work date|date)$/);
    const hours=field(att,/^(hours worked|work hours|hours)$/ ,true);
    const state=`lower(trim(${field(att,status)}))`;
    let predicate="";
    if(staff && await linked(att,staff,id)){
      const directory=relation(staff.id), staffId=field(staff,employee), depId=field(staff,dep);
      const activity=field(staff,/^(employment status|employee status|status)$/);
      let staffScope="";
      if(departments && depId && await linked(staff,departments,depId)){
        const name=field(departments,/^(department|team|division)( name)?$/);
        const from=`${directory} e LEFT JOIN ${relation(departments.id)} d ON ${keySql("e."+depId)}=${keySql("d."+field(departments,dep))}`;
        const group=`coalesce(d.${name},'Unmatched')`;
        const where=await scope("Department",group,from);
        if(where) staffScope=` WHERE ${staffId} IN (SELECT e.${staffId} FROM ${from}${where})`;
        plot("Workforce","Headcount by department","Department","Employees",await run(`SELECT ${group}, count(*) FROM ${from}${where} GROUP BY 1 ORDER BY 2 DESC,1`),"bar",staff);
      }
      const head=await one(`SELECT count(*),${activity?`count(*) FILTER(WHERE lower(trim(${activity}))='active')`:"NULL"} FROM ${directory}${staffScope}`);
      metric("Employees",head[0],"Distinct employee records",staff);
      metric("Active employees",head[1],"Current employment status",staff);
      if(staffScope) predicate=` WHERE ${id} IN (SELECT ${staffId} FROM ${directory}${staffScope})`;
      if(pay && await linked(pay,staff,field(pay,employee))){
        const base=field(pay,/^(base pay|basic pay|gross pay|net pay|payroll amount)$/,true);
        const bonus=/base|basic/i.test(base)? field(pay,/^(bonus|bonus pay)$/,true):"";
        const period=field(pay,/^(pay period|pay date|payroll date|month)$/);
        if(base && (!bonus || moneyCode(base)===moneyCode(bonus))){
          const value=base+(bonus?" + "+bonus:"");
          const payroll=relation(pay.id)+(staffScope?` WHERE ${field(pay,employee)} IN (SELECT ${staffId} FROM ${directory}${staffScope})`:"");
          const totals=await one(`SELECT count(*),CASE WHEN count(*)=count(${value}) THEN sum(${value}) END,${period?`min(${period}),max(${period})`:"NULL,NULL"} FROM ${payroll}`);
          const covered=totals[2]?String(totals[2])+(totals[3]!==totals[2]?" to "+totals[3]:""):"Recorded pay periods";
          metric("Total payroll",totals[1],(bonus?"Base pay + bonus · ":"Pay · ")+covered,pay,moneyCode(base));
          metric("Payroll records",totals[0],covered,pay);
          plan.definitions.push({term:"Payroll",meaning:"Pay records are totaled separately from attendance. Base salaries are never annualized."});
          if(bonus && totals[1]!=null)plot("Payroll","Payroll components","Component",moneyCode(base)??"Pay",await run(`SELECT 'Base pay',sum(${base}) FROM ${payroll} UNION ALL SELECT 'Bonus',sum(${bonus}) FROM ${payroll}`),"bar",pay);
        }
      }
    } else plan.limitations.push("Confirm the employee directory in Clean to include headcount and pay.");
    const from=source+predicate;
    const [all,present,absent,leave,total,start,end]=await one(`SELECT count(*),count(*) FILTER(WHERE ${state}='present'),count(*) FILTER(WHERE ${state}='absent'),count(*) FILTER(WHERE ${state}='leave'),${hours?`sum(${hours})`:"NULL"},${day?`min(${day}),max(${day})`:"NULL,NULL"} FROM ${from}`);
    if(start)plan.reportingPeriod="Attendance · "+start+" to "+end;
    metric("Present share",Number(all)?100*Number(present)/Number(all):null,"Present / all attendance records",att,"%");
    metric("Absence rate",Number(all)?100*Number(absent)/Number(all):null,"Absent / all attendance records",att,"%");
    metric("Hours worked",total,"Recorded hours");
    metric("Attendance records",all,"Employee observations");
    metric("Present",present,"Attendance records");metric("Absent",absent,"Attendance records");metric("Leave",leave,"Attendance records");
    const byStatus=await run(`SELECT ${state},count(*) FROM ${from} GROUP BY 1 ORDER BY 2 DESC`);
    plot("Attendance","Attendance breakdown","Status","Records",byStatus);
    if(day){
      const daily=await run(`SELECT ${day},count(*) FILTER(WHERE ${state}='absent') FROM ${from} GROUP BY 1 ORDER BY 1`);
      plot("Attendance","Absences by day","Date","Absences",daily,"line");
      const peak=[...daily].sort((a,b)=>Number(b[1])-Number(a[1]))[0];
      if(peak && Number(peak[1])>0)plan.insights.push(`${peak[0]} had ${peak[1]} absences, the highest daily count in this period. Review coverage on that date.`);
    }
    plan.insights.push(`${present} of ${all} attendance records show presence. Leave accounts for ${leave} records and is separate from absence.`);
    await evidence(from);
  }
  else if(edu){
    plan.title="Academic performance";
    const grade=field(edu,marks,true), sid=field(edu,subject), pupil=field(edu,student);
    if(!grade)return;
    const courses=find(subject,/^(subject|course|module) name$/);
    const linkedCourses=courses && await linked(edu,courses,sid);
    const subjectName=linkedCourses?`coalesce(c.${field(courses,/^(subject|course|module) name$/)},'Unmatched')`:"r."+sid;
    const threshold=linkedCourses?field(courses,/^(pass marks?|passing score|minimum pass marks?)$/,true):"";
    const max=linkedCourses?field(courses,/^(maximum marks|max marks|maximum score)$/,true):"";
    const from=source+" r"+(linkedCourses?` LEFT JOIN ${relation(courses.id)} c ON ${keySql("r."+sid)}=${keySql("c."+field(courses,subject))}`:"");
    const where=await scope("Subject",subjectName,from);
    const score="r."+grade;
    const valid = max ? `CASE WHEN c.${max}>0 AND ${score} BETWEEN 0 AND c.${max} THEN ${score} END` : score;
    const passMark = threshold
      ? `CASE WHEN c.${threshold}>=0${max ? " AND c."+threshold+"<=c."+max : ""} THEN c.${threshold} END`
      : "NULL";
    const percent = max ? `100.0*(${valid})/nullif(c.${max},0)` : "NULL::DOUBLE";
    const [records,students,subjects,missing,graded,total,mean,passed,failed,scales,meanPercent]=await one(`
      SELECT count(*),count(distinct r.${pupil}),count(distinct r.${sid}),count(*)-count(${score}),
        count(${valid}),sum(${valid}),avg(${valid}),
        count(*) FILTER(WHERE ${valid}>=${passMark}),count(*) FILTER(WHERE ${valid}<${passMark}),
        ${max ? "count(distinct c."+max+")" : "0"},avg(${percent}) FROM ${from}${where}`);
    const mixed = Number(scales)>1;
    const comparison = mixed ? percent : valid;
    const meanLabel = mixed ? "Mean score (%)" : "Mean score";
    const canGrade = threshold && Number(graded)>0 && Number(passed)+Number(failed)===Number(graded);
    metric("Students",students,"Distinct student IDs");
    metric(meanLabel,mixed ? meanPercent : mean,mixed ? "Each graded result has equal weight" : "Graded results only",edu,mixed ? "%" : undefined);
    metric("Graded results",graded,"Known scores within range");
    if(canGrade){
      metric("Subject pass rate",100*Number(passed)/Number(graded),"Passed results / graded results",edu,"%");
      metric("Passed results",passed,"At or above the subject pass mark");metric("Failed results",failed,"Below the subject pass mark");
    } else if(Number(graded)) {
      plan.limitations.push("Check each subject’s pass mark. A missing or out-of-range threshold prevents a reliable pass rate.");
    } else plan.limitations.push("No scores in this selection can be graded. Check the marks and subject limits.");
    metric("Missing marks",missing,"Excluded from grading");metric("Result records",records,"Subject results");
    metric("Subjects",subjects,"Distinct subject IDs");
    if (!mixed) metric("Total marks",total,"Graded scores");
    if(Number(records)>Number(graded)+Number(missing))plan.limitations.push("Scores outside subject bounds or without valid maximum marks are excluded.");
    const results=await run(`SELECT ${subjectName},round(avg(${comparison}),4),count(*)-count(${score}),count(${valid}) FROM ${from}${where} GROUP BY 1 ORDER BY 2 DESC NULLS LAST`);
    const ranked = results.filter(row => row[1] != null);
    plot("Performance","Average score by subject","Subject",meanLabel,ranked.map(r=>r.slice(0,2)));
    plot("Subjects","Graded results by subject","Subject","Graded results",results.map(r=>[r[0],r[3]]));
    const roster=find(student,/^(student name|learner name)$/) ?? find(student,/^(class section|class|section)$/);
    const section=roster&&field(roster,/^(class section|class|section)$/);
    if(roster && section && await linked(edu,roster,pupil)){
      const groups=await run(`SELECT coalesce(s.${section},'Unmatched'),round(avg(${comparison}),4) FROM ${from} LEFT JOIN ${relation(roster.id)} s ON ${keySql("r."+pupil)}=${keySql("s."+field(roster,student))}${where} GROUP BY 1 ORDER BY 2 DESC`);
      plot("Students","Average score by class","Class",meanLabel,groups.filter(row => row[1] != null));
    }
    if (mixed) {
      plan.insights.push("Subjects have different maximum marks. Compare the percentage earned on each result before comparing subjects.");
      plan.definitions.push({term:"Mean score (%)",meaning:"Divide each graded score by its own subject maximum, then average the percentages."});
    }
    const best = ranked[0], last = ranked.at(-1);
    if (best && last && Number(best[1])>Number(last[1])) {
      const unit = mixed ? "%" : " marks";
      plan.insights.push(`${best[0]} averaged ${best[1]}${unit} compared with ${last[1]}${unit} in ${last[0]}. Check assessment difficulty before interpreting the gap.`);
    }
    if (Number(missing)) plan.insights.push(`${missing} missing ${missing==="1" ? "score is" : "scores are"} excluded. Check for unrecorded results before comparing groups.`);
    if (canGrade) plan.definitions.push({term:"Grading",meaning:"Compare each recorded mark with its subject’s pass threshold. The pass rate counts graded subject results, not individual students."});
    await evidence(`(SELECT r.* FROM ${from}${where})`);
  }
  else if(inv){
    plan.title="Inventory position";
    const qty=field(inv,stock,true), snapshot=field(inv,date), key=field(inv,product), wh=field(inv,warehouse);
    if(!qty)return;
    const products=find(product,/^(unit cost|cost per unit)$/) ?? find(product,/^reorder level$/);
    const catalog=products && products!==inv && await linked(inv,products,key);
    const price=catalog&&field(products,/^(unit cost|cost per unit)$/,true);
    const level=catalog&&field(products,/^(reorder level|reorder point|minimum stock)$/,true);
    const where=wh?await scope("Warehouse",wh,source):"";
    const base=`(SELECT *,try_cast(${snapshot} as date) as __snapshot FROM ${source}${where})`;
    const [count,latest,dates,dateCount]=await one(`SELECT count(*),max(__snapshot),count(__snapshot),count(distinct __snapshot) FROM ${base}`);
    if(!latest || dates!==count)return;
    const current=`(SELECT * FROM ${base} WHERE __snapshot=DATE ${literal(latest)})`;
    const joined=current+" i"+(catalog?` LEFT JOIN ${relation(products.id)} p ON ${keySql("i."+key)}=${keySql("p."+field(products,product))}`:"");
    // Check the same normalized product/location grain on every date before comparing snapshots.
    const productKey = keySql("i." + key);
    const locationKey = wh ? keySql("i." + wh) : undefined;
    const grain = locationKey ? `row(${productKey},${locationKey})` : productKey;
    const validSnapshot = [
      `count(i.${qty})=count(*)`,
      `count(${productKey})=count(*)`,
      locationKey && `count(${locationKey})=count(*)`,
      `count(distinct ${grain})=count(*)`,
    ].filter(Boolean).join(" AND ");
    const [records,unique,units,zero,low,value,valid]=await one(`SELECT count(*),count(distinct ${productKey}),sum(i.${qty}),count(*) FILTER(WHERE i.${qty}=0),
      ${level?`CASE WHEN count(p.${level})=count(*) THEN count(*) FILTER(WHERE i.${qty}<p.${level}) END`:"NULL"},
      ${price?`CASE WHEN count(p.${price})=count(*) THEN sum(i.${qty}*p.${price}) END`:"NULL"},
      ${validSnapshot} FROM ${joined}`);
    plan.reportingPeriod="As of "+latest;
    if(valid!=="true"){
      plan.limitations.push("The latest snapshot has missing quantities, missing identifiers or repeated product locations. Resolve these before totaling stock.");
      return plan;
    }
    metric("Stock units",units,"Latest snapshot");metric("Products",unique,"Distinct products on "+latest);
    if(price)metric("Inventory cost",value,"Units × matched unit cost",inv,moneyCode(price));
    if(unique===records){
      metric("Out of stock",zero,"Products with zero units");
      metric("Below reorder level",low,"Strictly below the product threshold");
      if(low!=null)plan.insights.push(`${low} of ${unique} products are below their reorder level. Review the ${zero} zero-stock products first.`);
    }
    metric("Snapshot records",count,"Across all observed dates");
    const history=await run(`SELECT strftime(__snapshot,'%Y-%m-%d'),sum(i.${qty}) FROM ${base} i GROUP BY 1 HAVING ${validSnapshot} ORDER BY 1`);
    if (history.length !== Number(dateCount)) {
      plan.limitations.push("Stock trends are unavailable because earlier snapshots have missing quantities, missing identifiers or repeated product locations. Current stock uses the latest snapshot only.");
    } else if(history.length>1){
      plot("Inventory","Stock by snapshot","Snapshot date","Units on hand",history,"line");
      const change=Number(units)-Number(history.at(-2)![1]);
      plan.insights.push(`Stock changed by ${fmt(change)} units since ${history.at(-2)![0]}. Only the latest snapshot contributes to current stock.`);
    }
    if(wh){
      const depots=find(warehouse,/^(warehouse city|warehouse name|location name|city)$/);
      const verified=depots && await linked(inv,depots,wh);
      const groups=await run(`SELECT ${wh},sum(${qty}) FROM ${current} GROUP BY 1 ORDER BY 2 DESC`);
      plot("Warehouses","Latest stock by warehouse","Warehouse","Units",groups);
      if(verified)plan.definitions.push({term:"Warehouse codes",meaning:"Warehouse IDs checked against "+labelOf(depots)+"."});
    }
    const tickets=find(/^(ticket|case) id$/,/^(ticket status|status)$/);
    if(tickets){
      const state=field(tickets,/^(ticket status|status)$/);
      const rows=await run(`SELECT lower(trim(${state})),count(*) FROM ${relation(tickets.id)} GROUP BY 1 ORDER BY 2 DESC`);
      metric("Support tickets",tickets.rowCount,"Independent of stock filters",tickets);
      for(const [s,n] of rows)if(s==="open"||s==="closed")metric(s==="open"?"Open tickets":"Closed tickets",n,"All support records",tickets);
      plot("Support","Support tickets by status","Status","Tickets · independent of stock filters",rows,"bar",tickets);
      plan.limitations.push("Support tickets have no verified inventory key. Their totals are separate and cover all locations.");
    }
    plan.definitions.push({term:"Current inventory",meaning:"Quantities on the most recent snapshot date only. No stock is summed across dates."});
    await evidence(current);
  }
  else if(ledger){
    plan.title="Cash flow";
    const category=/^(category|expense category|account group|spending category|cost category)$/;
    const day=field(ledger,/^(transaction date|date|posting date|entry date|payment date)$/), cat=field(ledger,category), amt=field(ledger,amount,true);
    const label=`lower(trim(cast(${field(ledger,flow)} as varchar)))`;
    const kind=`CASE WHEN ${label} IN ('income','inflow') THEN 'income' WHEN ${label} IN ('expense','outflow','expenses') THEN 'expense' END`;
    if(!amt){
      plan.limitations.push("Check the amount column for missing numbers or conflicting currencies before totaling money.");
      await evidence(source);
      return plan;
    }
    async function unit(d:Dataset,col:string) {
      const code=field(d,/^currency( code)?$/),header=moneyCode(col) ?? inferredUnit(d.id,col);
      if(d.columns.filter(c=>/^currency( code)?$/.test(words(c.name))).length>1)return false;
      if(!code)return header;
      const value=`nullif(upper(trim(${code})),'')`;
      const [n,all,u]=await one(`SELECT count(distinct ${value}),count(${value})=count(*),min(${value}) FROM ${relation(d.id)}`);
      return Number(n)===1 && all==="true" && u && /^[A-Z]{3}$/.test(u) && (!header || header===u) ? u : false;
    }
    const transaction=field(ledger,/^(transaction|entry|payment) (id|number|code)$/);
    if(transaction){
      const key=keySql(transaction);
      const [repeats]=await one(`SELECT count(${key})-count(distinct ${key}) FROM ${source}`);
      if(Number(repeats)){
        plan.limitations.push(repeats+" repeated transaction identifiers. Review these entries before totaling cash flow.");
        await evidence(source);
        return plan;
      }
    }
    const currency=await unit(ledger,amt);
    const parsed=ledger.columns.some(c=>identifier(c.name)===day && /DATE|TIME/.test(c.type))?day:parsedDate(day);
    const month=`strftime(${parsed},'%Y-%m')`;
    const where=await scope("Month",month,source);
    const normalized=`(SELECT ${month} AS period,${cat?"nullif(lower(trim("+cat+")),'')":"NULL"} AS bucket,${kind} AS flow,${amt} AS amount FROM ${source}${where})`;
    const [n,valid,income,spent,start,end]=await one(`SELECT count(*),count(amount) FILTER(WHERE period IS NOT NULL AND flow IN ('income','expense') AND isfinite(amount)),
      sum(if(flow='income',amount,0)),sum(if(flow='expense',amount,0)),min(period),max(period) FROM ${normalized}`);
    if(currency===false || n!==valid){
      plan.limitations.push("Check amounts, currency, dates and income or expense labels before comparing cash flow.");
      return plan;
    }
    const [negatives,positives]=await one(`SELECT count(*) FILTER(WHERE flow='expense' AND amount<0),count(*) FILTER(WHERE flow='expense' AND amount>0) FROM ${normalized}`);
    if(Number(negatives) && !Number(positives)){
      plan.limitations.push("All expense amounts are negative. Confirm the sign convention before comparing expenses.");
      return plan;
    }
    if(Number(negatives))plan.limitations.push("Negative expenses reduce spending. Verify these adjustments against the original entries.");
    plan.reportingPeriod=start===end?String(start):start+" to "+end;
    const net=Number(income)-Number(spent);
    metric("Income",income,"Recorded inflows",ledger,currency);
    metric("Expenses",spent,"Expense entries only",ledger,currency);
    metric("Net cash flow",net,"Income less expenses",ledger,currency);
    if(Number(income)>0)metric("Savings rate",100*net/Number(income),"Net cash flow / income",ledger,"%");
    const months=await run(`SELECT period,sum(if(flow='income',amount,0)),sum(if(flow='expense',amount,0)) FROM ${normalized} GROUP BY 1 ORDER BY 1`);
    const [firstDay,lastDay,fullMonths]=await one(`SELECT min(${parsed}),max(${parsed}),last_day(max(${parsed}))=max(${parsed}) FROM ${source}${where}`);
    if(firstDay && lastDay){
      plan.reportingPeriod=firstDay===lastDay ? firstDay : firstDay+" to "+lastDay;
      for(const [index,measure] of ["income","expenses"].entries()){
        const change=monthChange(months.map(r=>[r[0],r[index+1]]),firstDay,lastDay,measure);
        if(change)plan.insights.push(change);
      }
      if(!firstDay.endsWith("-01") || fullMonths!=="true")
        plan.limitations.push("The first or last month may be partial. Budget figures cover full calendar months with recorded activity.");
    }
    plan.charts.push({section:"Cash flow",title:"Income and expenses by month",note:currency??"Recorded amounts",
      result:{columns:["Month","Income","Expenses"],rows:months},
      details:{columns:["Month","Expenses"],rows:months.map(r=>[r[0],r[2]])},
      mapping:{kind:months.length>1?"paired-line":"grouped",dimension:"Month",measure:"Income",second:"Expenses",aggregation:"sum",sort:"dimension"}});
    const expenses=cat?await run(`SELECT min(trim(${cat})),sum(${amt}) FROM ${source}${where || " WHERE true"} AND ${kind}='expense' GROUP BY lower(trim(${cat})) ORDER BY 2 DESC`):[];
    plot("Expenses","Where your money went","Category","Expenses",expenses);
    const method=field(ledger,/^(payment method|payment mode|payment channel)$/);
    if(method)plot("Expenses","Spending by payment method","Method","Expenses",await run(`SELECT coalesce(nullif(lower(trim(${method})),''),'Unknown'),sum(${amt}) FROM ${source}${where || " WHERE true"} AND ${kind}='expense' GROUP BY 1 ORDER BY 2 DESC`));
    if(months.length>1 && expenses.length>1 && expenses.length<=12){
      const grid=await run(`SELECT ${month},trim(${cat}),sum(${amt}) FROM ${source} WHERE ${kind}='expense' GROUP BY 1,2 ORDER BY 1,2`);
      plan.charts.push({title:"Monthly spending by category",section:"Expenses",note:"Recorded expense totals",
        result:{columns:["Month","Category","Expenses"],rows:grid},
        mapping:{kind:"heatmap",dimension:"Month",measure:"Expenses",second:"Category",aggregation:"sum",sort:"dimension"}});
    }
    if(expenses.length && Number(spent)>0 && !Number(negatives))plan.insights.push(`${expenses[0][0]??"Uncategorized"} accounted for ${(100*Number(expenses[0][1])/Number(spent)).toFixed(1)}% of spending (${fmt(Number(expenses[0][1]))} ${currency??""}).`);
    const budget=find(/^(expense budget|budget amount|budget|planned amount|planned spend)$/,category,/^(month|budget month|period|calendar month)$/);
    if(budget && cat){
      const value=field(budget,/^(expense budget|budget amount|budget|planned amount|planned spend)$/,true);
      const period=field(budget,/^(month|budget month|period|calendar month)$/);
      const bucket=field(budget,category);
      if(value && currency && currency===await unit(budget,value)){
        const b=`(SELECT CASE WHEN regexp_full_match(trim(cast(${period} as varchar)), '[0-9]{4}-[0-9]{2}') THEN strftime(try_cast(trim(cast(${period} as varchar))||'-01' as date),'%Y-%m') ELSE strftime(try_cast(${period} as date),'%Y-%m') END AS period,nullif(lower(trim(${bucket})),'') AS bucket,${value} AS planned FROM ${relation(budget.id)})`;
        const matched=`WITH actual AS (SELECT period,bucket,sum(amount) AS spent FROM ${normalized} WHERE flow='expense' GROUP BY 1,2),
          budget AS (SELECT period,bucket,min(planned) AS planned,count(*) AS entries FROM ${b} WHERE period IN (SELECT DISTINCT period FROM ${normalized}) OR period IS NULL GROUP BY 1,2)
          SELECT period,bucket,planned,coalesce(spent,0) AS spent,entries FROM budget FULL OUTER JOIN actual USING(period,bucket)`;
        const [count,budgeted,total]=await one(`SELECT count(*),count(planned) FILTER(WHERE entries=1 AND bucket IS NOT NULL AND period IS NOT NULL),sum(planned) FROM (${matched})`);
        if(count===budgeted && Number(count)>0){
          const diff=Number(total)-Number(spent);
          plan.title="Cash flow & expense budget";
          metric("Expense budget",total,"Matching months",budget,currency);
          metric("Budget remaining",diff,"Budget less actual expenses",budget,currency);
          const comparison=await run(`SELECT bucket,sum(planned),sum(spent) FROM (${matched}) GROUP BY 1 ORDER BY 3 DESC`);
          plan.charts.splice(2,0,{section:"Budget",title:"Spending compared with budget",note:currency,
            result:{columns:["Category","Budget","Expenses"],rows:comparison},
            mapping:{kind:"grouped",dimension:"Category",measure:"Budget",second:"Expenses",aggregation:"sum",sort:"dimension"}});
          const over=comparison.filter(r=>Number(r[2])>Number(r[1]));
          if(over.length)plan.insights.push("Over budget: "+over.map(r=>r[0]+" by "+fmt(Number(r[2])-Number(r[1]))+" "+currency).join(", ")+".");
          const gaps=await run(`SELECT bucket,sum(planned)-sum(spent) FROM (${matched}) GROUP BY 1 ORDER BY 2 DESC`);
          plot("Budget","Budget remaining by category","Category","Budget less expenses",gaps,"bar",budget);
          plan.definitions.push({term:"Budget comparison",meaning:"Sum expenses by calendar month and category before comparing with a single budget per group. Income is excluded."});
        }else plan.limitations.push("Missing or repeated monthly budget entries prevent a reliable variance.");
      }else plan.limitations.push("A compatible currency is required for the expense budget.");
    }
    if(!budget && tables.some(t=>field(t,/^(expense budget|budget amount|budget|planned amount|planned spend)$/)))plan.limitations.push("No single monthly budget could be matched. Check the category and month fields.");
    metric("Transactions",n,"Ledger entries");
    const gap=plan.kpis.find(k=>k.title==="Net cash flow")?.value.replace(/^-/,"") ?? fmt(Math.abs(net));
    plan.insights.unshift(net===0?"Income matched expenses.":(net<0?"Spending exceeded income by ":"Income exceeded expenses by ")+gap+".");
    await evidence(source+where);
  }
  return plan;
}
