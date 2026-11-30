import { field, numeric, query, temporal, where, type Filter, type Result } from "./analytics";
import type { Dataset } from "./catalog";
import { identifier, literal, table } from "./engine";

const dimensions = {
  date: ["Date","Order_Date","Entry_Date","Launch_Date","Visit_Date","Ship_Date","Activity_Date"],
  order: ["Order_ID","Transaction_ID"], product: ["Product","Product_ID","SKU","Item"], region: ["Region","Location"],
  account: ["Account","Account_Category"], department: ["Department"], employee: ["Employee_ID"],
  campaign: ["Campaign_ID","Campaign","Channel"], customer: ["Customer_ID","Patient_ID","User_ID"],
  subject: ["Subject"], visit: ["Visit_ID"], service: ["Visit_Type","Service"], supplier: ["Supplier"],
  shipment: ["Shipment_ID"], segment: ["Segment"], category: ["Category"],
};
const measures = {
  revenue: ["Revenue","Sales_Amount","Order_Total"], cost: ["Cost","Cost_USD","Operational_Cost","Total_Cost"],
  income: ["Income","Income_Amount"], expense: ["Expenses","Expense","Expense_Amount"],
  amount: ["Amount","Ledger_Amount"], budget: ["Budget","Budget_Amount"], cashIn: ["Cash_Inflow","Cash_In"],
  cashOut: ["Cash_Outflow","Cash_Out"], salary: ["Salary_USD","Salary"], tenure: ["Tenure_Years","Tenure_Months","Tenure"],
  performance: ["Performance_Score"], spend: ["Spend_USD","Ad_Spend","Spend"], clicks: ["Clicks"],
  conversions: ["Conversions"], acquired: ["New_Customers","Acquisitions"], marks: ["Final_Score","Marks","Score"],
  attendance: ["Attendance_Pct","Attendance"], wait: ["Wait_Minutes","Wait_Time"], billed: ["Billed_USD","Billed"],
  capacity: ["Available_Slots","Capacity"], served: ["Used_Slots","Slots_Used"], stock: ["Stock_On_Hand","Stock"],
  unitCost: ["Unit_Cost"], cogs: ["Cost_Of_Goods_Sold","COGS"], averageInventory: ["Average_Inventory_Value"],
  sold: ["Units_Sold","Units"], transit: ["Transit_Days","Lead_Time_Days"], delay: ["Delay_Hours","Delay"],
  freight: ["Freight_USD","Freight"], ordered: ["Ordered_Units","Units_Ordered"], fulfilled: ["Fulfilled_Units","Units_Fulfilled"],
  recurring: ["MRR_USD","Monthly_Recurring_Revenue"], items: ["Items","Quantity"],
};
const flags = { attrited: ["Attrited","Left_Company"], returned: ["Returned","Is_Returned"], churned: ["Churned","Is_Churned"] };
type Role = keyof typeof dimensions | keyof typeof measures | keyof typeof flags;
type ColumnMap = Partial<Record<Role, string>>;
type Metric = {
  name: string;
  requires: Role[];
  definition: string;
  formula: string;
  ratio?: boolean;
  grouped?: Role;
};
const metric = (name: string, requires: Role[], definition: string, formula: string, options: Pick<Metric,"ratio"|"grouped"> = {}): Metric =>
  ({name, requires, definition, formula, ...options});
const sum = (name:string, role:Role, definition = "Sum of mapped values") => metric(name,[role],definition,`sum("${role}")`);
const avg = (name:string, role:Role, definition = "Mean of present values") => metric(name,[role],definition,`avg("${role}")`);
const distinct = (name:string, role:Role) => metric(name,[role],"Distinct nonblank mapped IDs",`count(DISTINCT "${role}")`);
const rate = (name:string, roles:Role[], definition:string, formula:string) => metric(name,roles,definition,formula,{ratio:true});
const group = (name:string, role:Role, value:Role, definition = "Sum by mapped group") =>
  metric(name,[role,value],definition,`sum("${value}")`,{grouped:role});
const flagRate = (name:string, role:Role) => rate(name,[role],"Confirmed true records divided by records with a confirmed status",
  `avg(CAST("${role}" AS INTEGER))`);

export const businessTemplates = {
  "Sales and Retail": [
    sum("Revenue","revenue"), metric("Gross profit",["revenue","cost"],"Revenue less matched cost",`sum("revenue"-"cost")`),
    rate("Gross margin",["revenue","cost"],"Gross profit divided by revenue on rows with matched cost",
      `sum("revenue"-"cost")/nullif(sum("revenue") FILTER (WHERE "cost" IS NOT NULL),0)`),
    distinct("Order count","order"), group("Top products","product","revenue"), group("Regional performance","region","revenue"),
  ],
  Finance: [
    sum("Ledger amount","amount"), sum("Income","income"), sum("Expenses","expense","Expenses recorded as positive values"),
    metric("Net profit",["income","expense"],"Income less expenses. Null input rows are excluded from each total",`sum("income")-sum("expense")`),
    rate("Net margin",["income","expense"],"Net profit divided by income",`(sum("income")-sum("expense"))/nullif(sum("income"),0)`),
    metric("Budget variance",["amount","budget"],"Actual less budget for matched rows in the same units",`sum("amount"-"budget")`),
    metric("Cash flow",["cashIn","cashOut"],"Cash inflows less cash outflows. Both directions use positive amounts",`sum("cashIn")-sum("cashOut")`),
  ],
  "Human Resources": [
    distinct("Headcount","employee"), avg("Average salary","salary"), avg("Average tenure","tenure","Mean tenure in source units"),
    flagRate("Attrition rate","attrited"), metric("Department performance",["department","performance"],
      "Mean of recorded performance scores in each department",`avg("performance")`,{grouped:"department"}),
  ],
  Marketing: [
    distinct("Campaign count","campaign"), sum("Campaign spend","spend"), sum("Recorded conversions","conversions"),
    group("Campaign performance","campaign","conversions","Attributed conversions by selected campaign or channel"),
    rate("Conversion rate",["conversions","clicks"],"Total conversions divided by clicks for the same rows and period",
      `sum("conversions") FILTER (WHERE "clicks" IS NOT NULL)/nullif(sum("clicks") FILTER (WHERE "conversions" IS NOT NULL),0)`),
    rate("Marketing ROI",["revenue","spend","cost"],"Attributed revenue less matched campaign spend and other costs, divided by campaign spend",
      `sum("revenue"-"spend"-"cost")/nullif(sum("spend") FILTER (WHERE "revenue" IS NOT NULL AND "cost" IS NOT NULL),0)`),
    metric("ROAS",["revenue","spend"],"Attributed revenue divided by matched advertising spend",
      `sum("revenue") FILTER (WHERE "spend" IS NOT NULL)/nullif(sum("spend") FILTER (WHERE "revenue" IS NOT NULL),0)`),
    metric("Customer acquisition cost",["spend","acquired"],"Matched spend divided by newly acquired customers",
      `sum("spend") FILTER (WHERE "acquired" IS NOT NULL)/nullif(sum("acquired") FILTER (WHERE "spend" IS NOT NULL),0)`),
  ],
  "E-commerce": [
    distinct("Order count","order"), sum("Order revenue","revenue"),
    metric("Average order value",["revenue","order"],"Sum of line revenue or one recorded total per order, divided by distinct orders with valid revenue",
      `sum("revenue") FILTER (WHERE "order" IS NOT NULL)/nullif(count(DISTINCT "order") FILTER (WHERE "revenue" IS NOT NULL),0)`),
    metric("Average basket size",["items","order"],"Sum of item quantities divided by distinct orders with recorded quantity",
      `sum("items") FILTER (WHERE "order" IS NOT NULL)/nullif(count(DISTINCT "order") FILTER (WHERE "items" IS NOT NULL),0)`),
    rate("Return rate",["returned","order"],"Orders with a recorded return divided by orders with a known return status",
      `count(DISTINCT "order") FILTER (WHERE "returned")/nullif(count(DISTINCT "order") FILTER (WHERE "returned" IS NOT NULL),0)`),
    rate("Repeat purchase rate",["order","customer"],"Share of customers with at least two distinct orders in the filtered period",
      `(SELECT avg(CAST(orders > 1 AS INTEGER)) FROM (SELECT count(DISTINCT "order") orders FROM current_rows WHERE "customer" IS NOT NULL AND "order" IS NOT NULL GROUP BY "customer"))`),
    rate("Customer retention",["customer","date"],"Share of customers in the prior period who also appear in the current period","__retention"),
  ],
  Education: [
    avg("Average marks","marks"), avg("Average attendance","attendance","Mean attendance in source units"),
    rate("Pass rate",["marks"],"Share of nonmissing marks at or above the confirmed pass threshold",`avg(CAST("marks" >= __pass AS INTEGER))`),
    metric("Subject performance",["subject","marks"],"Mean marks by subject",`avg("marks")`,{grouped:"subject"}),
  ],
  Healthcare: [
    distinct("Visit volume","visit"), distinct("Patients seen","customer"), avg("Mean wait time","wait","Mean of recorded nonmissing wait times"),
    sum("Operational costs","cost"), sum("Billed amount","billed"),
    rate("Service utilization",["served","capacity"],"Used service slots divided by available slots at the same grain",
      `sum("served") FILTER (WHERE "capacity" IS NOT NULL)/nullif(sum("capacity") FILTER (WHERE "served" IS NOT NULL),0)`),
    metric("Service volume",["service","visit"],"Distinct visits by selected service",`count(DISTINCT "visit")`,{grouped:"service"}),
  ],
  Inventory: [
    sum("Stock on hand","stock"), metric("Inventory value",["stock","unitCost"],"Stock on hand times unit cost",`sum("stock"*"unitCost")`),
    metric("Inventory turnover",["cogs","averageInventory"],"Period cost of goods sold divided by average inventory value in the same units and period",
      `sum("cogs")/nullif(sum("averageInventory"),0)`),
    metric("Slow-moving product",["product","sold"],"Units sold in the filtered period, smallest totals first",`sum("sold")`,{grouped:"product"}),
    metric("Inventory ABC",["product","stock","unitCost"],"Cumulative share of stock value by product. A through 80%, B through 95%, then C",
      `sum("stock"*"unitCost")`,{grouped:"product"}),
  ],
  "Supply Chain": [
    distinct("Shipment count","shipment"), avg("Lead time","transit","Average elapsed time in source units"), sum("Freight cost","freight"),
    rate("On-time delivery rate",["shipment","delay"],"Distinct completed shipments without a positive recorded delay divided by shipments with delay data",
      `(count(DISTINCT "shipment") FILTER (WHERE "delay" IS NOT NULL)-count(DISTINCT "shipment") FILTER (WHERE "delay" > 0))/nullif(count(DISTINCT "shipment") FILTER (WHERE "delay" IS NOT NULL),0)`),
    rate("Fulfillment rate",["ordered","fulfilled"],"Matched fulfilled units divided by ordered units",
      `sum("fulfilled") FILTER (WHERE "ordered" IS NOT NULL)/nullif(sum("ordered") FILTER (WHERE "fulfilled" IS NOT NULL),0)`),
    metric("Supplier performance",["supplier","transit"],"Average transit time by supplier",`avg("transit")`,{grouped:"supplier"}),
  ],
  "Customer Analytics": [
    distinct("Customer count","customer"), sum("Monthly recurring revenue","recurring"),
    flagRate("Churn rate","churned"), flagRate("Observed retention rate","churned"),
    metric("Segment value",["segment","recurring"],"Sum of recorded MRR per segment",`sum("recurring")`,{grouped:"segment"}),
    metric("Estimated lifetime revenue",["recurring","customer"],"Monthly revenue per customer multiplied by the assumed lifetime in months. Assumes constant revenue and excludes costs",
      `sum("recurring") FILTER (WHERE "customer" IS NOT NULL)/nullif(count(DISTINCT "customer") FILTER (WHERE "recurring" IS NOT NULL),0)*__life`),
    rate("Customer retention",["customer","date"],"Share of customers in the prior period who also appear in the current period","__retention"),
    metric("Customer RFM",["customer","date","order","revenue"],"Days since most recent purchase, distinct order frequency and monetary amount",
      `sum("revenue")`,{grouped:"customer"}),
  ],
};
type Template = keyof typeof businessTemplates;
type Dates = { currentFrom:string; currentUntil:string; previousFrom:string; previousUntil:string };
export type BusinessConfig = {
  template: Template;
  mapping: ColumnMap;
  trueValue: string;
  falseValue: string;
  passThreshold: number;
  lifetimeMonths: number;
  dates: Dates;
};
export type SavedBusinessAnalysis = { name: string; config: BusinessConfig; filters: Filter[] };
const aliases = {...dimensions,...measures,...flags};
export function roleLabel(role:Role) {
  return role.replace(/[A-Z]/g, c => " "+c.toLowerCase()).replace(/^./, c=>c.toUpperCase());
}
export function compatibleFields(data:Dataset, role:Role) {
  return data.columns.filter(c => role in measures ? numeric(c.type) : role === "date" ? temporal(c.type) :
    role in flags ? /^(BOOLEAN|VARCHAR|TINYINT|INTEGER|BIGINT)/.test(c.type) : !/^(STRUCT|MAP|LIST|UNION)|\[\]/.test(c.type));
}
export function suggestedBusinessConfig(data:Dataset, template:Template):BusinessConfig {
  const match = (s:string) => s.toLowerCase().replace(/[^a-z0-9]/g,"");
  const mapping:ColumnMap = {};
  for (const role of businessRoles(template)) {
    const candidates = compatibleFields(data,role);
    for (const alias of aliases[role]) {
      const candidate = candidates.find(c=>match(c.name)===match(alias));
      if (candidate) {mapping[role]=candidate.name;break;}
    }
  }
  return {template,mapping,trueValue:"true",falseValue:"false",passThreshold:50,lifetimeMonths:12,
    dates:{currentFrom:"",currentUntil:"",previousFrom:"",previousUntil:""}};
}
export function businessRoles(template:Template) {
  return Array.from(new Set<Role>([...businessTemplates[template].flatMap(m=>m.requires),"date"]));
}
export function metricAvailability(data:Dataset, config:BusinessConfig) {
  return businessTemplates[config.template].map(metric=>{
    const absent=metric.requires.filter(role=>!compatibleFields(data,role).some(c=>c.name===config.mapping[role]));
    const period=metric.formula==="__retention" && !Object.values(config.dates).every(Boolean);
    return {metric, reason:absent.length ? `Map ${absent.map(roleLabel).join(", ")}` : period ? "Choose both comparison periods" : ""};
  });
}
const eligible = (col:string) => `CASE WHEN isfinite(${col}::DOUBLE) THEN ${col}::DOUBLE END`;
const safe = (col:string) => `CASE WHEN isfinite(${col}) THEN ${col} END`;
function periodPredicates(config:BusinessConfig) {
  const d=config.dates;
  if (!Object.values(d).some(Boolean)) return {current:"",previous:""};
  if (!config.mapping.date || !Object.values(d).every(v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))) ||
      d.currentFrom > d.currentUntil || d.previousFrom > d.previousUntil || d.previousUntil >= d.currentFrom) {
    throw new Error("Choose a mapped date and two valid, ordered, non-overlapping periods.");
  }
  const duration=(start:string,end:string)=>(Date.parse(end)-Date.parse(start))/86400000;
  if(duration(d.currentFrom,d.currentUntil)!==duration(d.previousFrom,d.previousUntil)) {
    throw new Error("Comparison periods must span the same number of days.");
  }
  const between=(start:string,end:string)=>` WHERE "date" BETWEEN DATE ${literal(start)} AND DATE ${literal(end)}`;
  return {current:between(d.currentFrom,d.currentUntil),previous:between(d.previousFrom,d.previousUntil)};
}
export async function runBusinessTemplate(data:Dataset, filters:Filter[], config:BusinessConfig, signal?:AbortSignal) {
  if (!Object.hasOwn(businessTemplates,config.template)) throw new Error("Choose a business template.");
  if (!Number.isFinite(config.passThreshold) || !Number.isFinite(config.lifetimeMonths) || config.lifetimeMonths <= 0) {
    throw new Error("Enter a finite pass threshold and a positive lifetime.");
  }
  const positive=config.trueValue.trim().toLowerCase(), negative=config.falseValue.trim().toLowerCase();
  if (!positive || !negative || positive===negative) throw new Error("Enter different labels for true and false statuses.");
  const periods=periodPredicates(config);
  const selected=metricAvailability(data,config).filter(m=>!m.reason).map(m=>m.metric);
  if (!selected.length) throw new Error("Map at least one complete metric.");
  const projections=businessRoles(config.template).flatMap(role=>{
    const name=config.mapping[role];
    if(!name || !compatibleFields(data,role).some(c=>c.name===name))return [];
    const f=field(data,name);
    const expression=role in measures?eligible(f):role==="date"?`CAST(${f} AS DATE)`:role in flags
      ?`CASE lower(trim(CAST(${f} AS VARCHAR))) WHEN ${literal(positive)} THEN TRUE WHEN ${literal(negative)} THEN FALSE END`
      :`nullif(trim(CAST(${f} AS VARCHAR)),'')`;
    return [expression+" AS "+identifier(role)];
  });
  const scopedFilters=periods.current?filters.filter(f=>f.field!==config.mapping.date || f.mode==="equals"):filters;
  const source=`WITH base AS (SELECT ${projections.join(", ")} FROM ${table(data.id)}${where(data,scopedFilters)}),
    current_rows AS (SELECT * FROM base${periods.current}), prior_rows AS (SELECT * FROM base${periods.previous})`;
  async function execute(sql:string) {
    signal?.throwIfAborted();
    const result=await query(data,sql);
    signal?.throwIfAborted();
    return result;
  }
  function formula(m:Metric, relation:string) {
    if(m.formula==="__retention")return `(SELECT count(DISTINCT prior."customer") FILTER (WHERE seen."customer" IS NOT NULL)::DOUBLE
      /nullif(count(DISTINCT prior."customer"),0) FROM prior_rows prior
      LEFT JOIN (SELECT DISTINCT "customer" FROM current_rows WHERE "customer" IS NOT NULL) seen USING ("customer"))`;
    const expression=m.formula.replaceAll("__pass",String(config.passThreshold)).replaceAll("__life",String(config.lifetimeMonths)).replaceAll("current_rows",relation);
    return m.name==="Observed retention rate" ? `1-(${expression})` : expression;
  }
  function grouped(m:Metric) {
    const key=identifier(m.grouped!);
    const order=m.name==="Slow-moving product"?"ASC":"DESC";
    const shared=`SELECT ${key} AS "Group", ${safe(formula(m,"current_rows"))} AS "Value"
      FROM current_rows WHERE ${key} IS NOT NULL GROUP BY ${key}`;
    if(m.name==="Inventory ABC") return execute(`${source}, g AS (${shared}),
      shares AS (SELECT *, 100*sum("Value") OVER (ORDER BY "Value" DESC,"Group" ROWS UNBOUNDED PRECEDING)/nullif(sum("Value") OVER (),0) AS cumulative
      FROM g WHERE "Value" IS NOT NULL AND "Value">=0)
      SELECT "Group","Value",cumulative AS "Cumulative %",CASE WHEN cumulative<=80 THEN 'A' WHEN cumulative<=95 THEN 'B' WHEN cumulative>95 THEN 'C' END AS "ABC"
      FROM shares ORDER BY "Value" DESC,"Group" LIMIT 30`);
    if(m.name==="Customer RFM") return execute(`${source} SELECT ${key} AS "Customer",
      date_diff('day',max("date"),(SELECT max("date") FROM current_rows)) AS "Recency days",
      count(DISTINCT "order") AS "Order frequency",${safe(formula(m,"current_rows"))} AS "Monetary value"
      FROM current_rows WHERE ${key} IS NOT NULL AND "date" IS NOT NULL AND "order" IS NOT NULL
      GROUP BY ${key} ORDER BY "Monetary value" DESC NULLS LAST,"Customer" LIMIT 30`);
    if(!periods.current) return execute(`${source} ${shared} ORDER BY "Value" ${order} NULLS LAST,"Group" LIMIT 30`);
    return execute(`${source}, c AS (${shared}), p AS (
      SELECT ${key} AS "Group",${safe(formula(m,"prior_rows"))} AS previous FROM prior_rows WHERE ${key} IS NOT NULL GROUP BY ${key})
      SELECT "Group","Value",previous AS "Previous","Value"-previous AS "Difference",
        ${safe('100*("Value"-previous)/nullif(abs(previous),0)')} AS "Change %"
      FROM c FULL JOIN p USING ("Group") ORDER BY "Value" ${order} NULLS LAST,"Group" LIMIT 30`);
  }
  const scalars=selected.filter(m=>!m.grouped);
  const sums=scalars.map(m=>{
    const current=safe(`(${formula(m,"current_rows")})${m.ratio?"*100":""}`);
    const prior=periods.current&&m.formula!=="__retention"?safe(`(${formula(m,"prior_rows")})${m.ratio?"*100":""}`):"NULL::DOUBLE";
    const currentFrom=m.formula==="__retention"?"":" FROM current_rows LIMIT 1";
    return `SELECT ${literal(m.name+(m.ratio?" (%)":""))} AS metric_name,
      (SELECT ${current}${currentFrom}) AS current_value,
      (SELECT ${prior} FROM prior_rows LIMIT 1) AS previous_value`;
  });
  const totals:Result = scalars.length ? await execute(`${source}, metrics AS (${sums.join(" UNION ALL ")})
    SELECT metric_name AS "Metric",current_value AS "Current"${periods.current?`,previous_value AS "Previous",
      current_value-previous_value AS "Difference",${safe("100*(current_value-previous_value)/nullif(abs(previous_value),0)")} AS "Change %"`:""} FROM metrics`)
    : {columns:["Metric","Current"],rows:[]};
  const groups:{name:string;result:Result}[]=[];
  for (const m of selected.filter(m=>m.grouped)) groups.push({name:m.name,result:await grouped(m)});
  if(config.template==="Human Resources" && config.mapping.salary && compatibleFields(data,"salary").some(c=>c.name===config.mapping.salary)) {
    const result=await execute(`${source}, bounds AS (SELECT min("salary") AS lo,max("salary") AS hi FROM current_rows)
      SELECT CASE WHEN hi=lo THEN lo ELSE lo+least(11,floor(("salary"-lo)/nullif(hi-lo,0)*12))*(hi-lo)/12 END AS "Bin start",
      count(*) AS "Employees" FROM current_rows CROSS JOIN bounds WHERE "salary" IS NOT NULL GROUP BY 1 ORDER BY 1`);
    groups.push({name:"Salary distribution",result});
  }
  return {totals,groups,comparison:Boolean(periods.current)};
}
