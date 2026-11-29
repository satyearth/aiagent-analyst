import assert from "node:assert/strict";

export async function verifyOperations(page,base,commit){
  const button=name=>page.getByRole("button",{name,exact:true});
  const upload=async(name,csv)=>{
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(csv)});
    await commit();return page.getByLabel("Current dataset").inputValue();
  };
  const other=await upload("lookup.csv","dept,location\nA,East\nB,West\nD,North\n");
  await upload("employees.csv","seq,employee,dept,salary,details,joined\n1,Alice,A,100,USD-10,30/01/2024\n2,Alicia,A,,USD-20,31/01/2024\n3,Bob,B,300,USD-30,01/02/2024\n4,Dora,C,500,USD-40,02/02/2024\n");
  await page.goto(base+"/workspace/transform-data");
  const baseStep={action:"Calculate",field:"salary",second:"seq",name:"Result",value:"1",keys:[],sources:[],join:"Left"};
  async function run(change){
    const steps=(Array.isArray(change)?change:[change]).map(s=>({...baseStep,...s}));
    await page.getByLabel("Import recipe").setInputFiles({name:"recipe.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(steps))});
    await button("Preview pipeline").click();
    const table=page.locator("main .ws-grid-scroll table"),error=page.locator("main [role=alert]");
    await table.or(error).first().waitFor();
    if(await error.count())throw Error(steps.map(s=>s.action+":"+s.cleaning?.op).join(",")+" "+await error.innerText());
    const rows=await table.locator("tbody tr").evaluateAll(tr=>tr.map(r=>Array.from(r.cells,c=>c.textContent)));
    const cols=await table.locator("th").allTextContents();
    return {rows,cols};
  }
  const clean=(op,column="salary",extras={})=>({action:"Clean",cleaning:{op,column,value:"",replacement:"",...extras}});
  for(const [op,value] of [["Fill missing (mean)",300],["Fill missing (median)",300],["Fill missing (mode)",100],["Forward fill",100],["Backward fill",300]]){
    const {rows,cols}=await run(clean(op,"salary",{orderBy:"seq"}));assert.equal(Number(rows.find(r=>r[0]==="2")[cols.indexOf("salary")]),value,op);
  }
  for(const [op,col,params,expected] of [
    ["Conditional replacement","dept",{orderBy:"seq",value:"1",replacement:"West"},"West"],
    ["Remove unwanted characters","details",{value:"USD-"},"10"],
    ["Regex replace","details",{value:"^USD-",replacement:"$"},"$10"],
    ["Standardize categories","dept",{},"a"],["Standardize date","joined",{value:"%d/%m/%Y"},"2024-01-30"],
    ["Mask column","employee",{},"***"],["Partial mask","employee",{},"*lice"],
  ]){
    const {rows,cols}=await run(clean(op,col,params));assert.equal(rows[0][cols.indexOf(col)],expected,op);
  }
  {const {rows,cols}=await run(clean("Pseudonymize","employee",{value:"fixture"}));assert.match(rows[0][cols.indexOf("employee")],/^[a-f\d]{64}$/);}
  for(const method of ["keep first","keep last","keep selected","remove selected","merge"]){
    const {rows}=await run(clean("Fuzzy duplicate merge","employee",{selectedRow:2,threshold:.8,duplicateAction:method}));
    assert.equal(rows.length,3);assert.ok(rows.some(r=>r[1]===(["keep first","remove selected"].includes(method)?"Alice":"Alicia")));
  }
  {const {rows}=await run({action:"Calculate",value:'CASE WHEN salary IS NULL THEN 0 ELSE DENSE_RANK() OVER (PARTITION BY dept ORDER BY seq) END'});assert.deepEqual(rows.map(r=>r.at(-1)).sort(),["0","1","1","1"]);}
  {const {rows}=await run({action:"Group by",keys:["dept"],value:"SUM(salary)"});assert.equal(rows.length,3);}
  {const {rows,cols}=await run({action:"Pivot",field:"dept",second:"salary",keys:["seq"]});assert.equal(rows.length,4);assert.deepEqual(cols,["seq","A","B","C"]);}
  {const {rows}=await run({action:"Unpivot",keys:["seq","salary"]});assert.equal(rows.length,7);}
  {const {rows}=await run({action:"Transpose"});assert.equal(rows.length,6);}
  {const {rows,cols}=await run([{action:"Split",field:"details",value:"-"},{action:"Cast",field:"Result_2",value:"BIGINT"},{action:"Bin",field:"Result_2",name:"Bucket",value:"20"}]);assert.equal(rows[3][cols.indexOf("Bucket")],"40.0");}
  for(const [join,count] of [["Inner",3],["Left",4],["Lookup",4],["Right",4],["Full",5],["Left anti",1],["Right anti",1]]){
    const {rows}=await run({action:"Join",field:"dept",second:"dept",join,sources:[other]});assert.equal(rows.length,count,join);
  }
  {const {rows,cols}=await run({action:"Append",sources:[other],mapping:{[other]:{location:"employee"}},provenance:true});assert.equal(rows.length,7);assert.ok(cols.includes("source_sheet"));}
  await upload("finance-locale.csv",'seq,fee,rate,amount\n1,"€1.234,50","12,5%",5\n2,"€2.000,00","25,0%",5\n3,"€3.000,00","5,0%",5\n4,"€4.000,00","0,0%",500\n');
  await page.goto(base+"/workspace/transform-data");
  {const {rows}=await run([clean("Normalize currency","fee",{locale:"decimal-comma"}),clean("Normalize percentage","rate",{locale:"decimal-comma"})]);assert.equal(Number(rows[0][1]),1234.5);assert.equal(Number(rows[0][2]),.125);}
  {const {rows}=await run(clean("Replace outliers","amount",{method:"zscore",threshold:1,replacement:"7"}));assert.equal(Number(rows[3][3]),7);}
  {const {rows}=await run(clean("Remove outliers (IQR)","amount",{method:"iqr",threshold:1.5}));assert.equal(rows.length,3);}
  console.log("Cleaning policies, ordered fills, masking, formula windows, reshaping, mapped append and seven join modes passed");
}
