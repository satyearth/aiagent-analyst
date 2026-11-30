import assert from "node:assert/strict";

const fixture = [
  "Customer,Order_ID,Occurred,Item,Event,Amount,Target,X,Y",
  "C1,O1,2026-01-01T08:00:00,A,View,10,8,0,0",
  "C1,O1,2026-01-01T09:00:00,B,Cart,20,12,0,1",
  "C1,O2,2026-02-03T09:00:00,A,Buy,30,25,1,0",
  "C2,O3,2026-01-02T08:00:00,B,View,10,10,10,10",
  "C2,O3,2026-01-02T09:00:00,C,Cart,5,0,10,11",
  "C3,O4,2026-02-03T08:00:00,A,View,1000,200,11,10",
  ",,2026-02-03T10:00:00,,,,,5,",
].join("\n");

export async function verifyAnalyticalTechniques(page,base,commit){
  await page.goto(base+"/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({name:"techniques.csv",mimeType:"text/csv",buffer:Buffer.from(fixture)});
  await commit();
  await page.goto(base+"/workspace/analytics");
  await page.getByRole("button",{name:"Explore",exact:true}).click();
  await page.getByRole("button",{name:"Advanced techniques",exact:true}).click();
  const ui=page.getByRole("region",{name:"Advanced analytical techniques"});
  const selectors={
    grouped:{Group:"Item",Measure:"Amount"},
    customer:{"Customer or entity ID":"Customer","Activity date":"Occurred"},
    basket:{"Transaction ID":"Order_ID",Item:"Item"},
    outlier:{Measure:"Amount","Record identifier":"Order_ID"},
  };
  async function run(method,fields,settings){
    await ui.getByLabel("Technique",{exact:true}).selectOption(method);
    for(const [label,col] of Object.entries(fields))await ui.getByLabel(label,{exact:true}).selectOption(col);
    await settings?.();
    await ui.getByRole("button",{name:"Run technique",exact:true}).click();
    const outcome=ui.getByRole("region",{name:"Technique results"});
    await outcome.or(ui.getByRole("alert")).first().waitFor();
    if(await ui.getByRole("alert").count())throw new Error(method+" "+await ui.getByRole("alert").innerText());
    return outcome.locator("tbody tr").evaluateAll(rows=>rows.map(row=>Array.from(row.cells,cell=>cell.textContent)));
  }
  const pareto=await run("Pareto",selectors.grouped);
  assert.equal(pareto[0][0],"A");
  assert.equal(Number(pareto[0][1]),1040);
  assert.equal(Number(pareto.at(-1)[4]),100);
  const abc=await run("ABC",selectors.grouped);
  assert.equal(abc[0][5],"A");
  assert.equal(abc.at(-1)[5],"C");
  const contribution=await run("Contribution",selectors.grouped);
  assert.ok(Math.abs(Number(contribution[0][3])-100*1040/1075)<1e-9);
  assert.deepEqual((await run("Ranking",selectors.grouped)).map(r=>Number(r[2])),[1,2,3]);
  const variance=await run("Variance",{Group:"Item",Actual:"Amount",Target:"Target"});
  assert.equal(Number(variance.find(r=>r[0]==="A")[3]),807);
  assert.equal(variance.find(r=>r[0]==="C")[4],"NULL");
  const pivot=await run("Multi-dimensional pivot",{Group:"Customer","Column dimension":"Item",Measure:"Amount"});
  assert.ok(pivot.some(r=>r[0]==="C1"&&Number(r[1])===40&&Number(r[2])===20));
  const rfm=await run("RFM",{...selectors.customer,"Transaction ID":"Order_ID",Measure:"Amount"});
  assert.ok(rfm.some(r=>r[0]==="C1"&&Number(r[2])===2&&Number(r[3])===60));
  const cohorts=await run("Cohort",selectors.customer);
  assert.ok(cohorts.some(r=>r[0]==="2026-01-01"&&r[1]==="1"&&r[2]==="2"&&r[3]==="1"));
  const retention=await run("Retention",selectors.customer);
  assert.equal(Number(retention.find(r=>r[0]==="2026-01-01"&&r[1]==="1")[4]),50);
  const funnel=await run("Funnel",{"Customer or entity ID":"Customer","Event stage":"Event","Event timestamp":"Occurred"},
    ()=>ui.getByLabel("Funnel steps").fill("View\nCart\nBuy"));
  assert.deepEqual(funnel.map(r=>Number(r[1])),[3,2,1]);
  const basket=await run("Market basket",selectors.basket);
  assert.ok(basket.some(r=>r[0]==="A + B"&&Number(r[1])===1&&Number(r[2])===25));
  const rules=await run("Association rules",selectors.basket);
  assert.ok(rules.some(r=>r[0]==="C"&&r[1]==="B"&&Number(r[3])===25&&Number(r[4])===100&&Number(r[5])===2));
  const segment=await run("Customer segmentation",{"Customer or entity ID":"Customer",Measure:"Amount"});
  assert.deepEqual(segment.map(r=>r[2]),["High","Medium","Medium"]);
  const clusterOptions=async()=>{
    await ui.getByLabel("Cluster features").selectOption(["X","Y"]);
    await ui.getByLabel("Cluster count").fill("2");
  };
  const first=await run("K-means",{},clusterOptions);
  assert.deepEqual(first.map(r=>Number(r[1])),[3,3]);
  assert.deepEqual(await run("K-means",{},clusterOptions),first);
  assert.ok((await run("Anomaly",selectors.outlier)).some(r=>r[0]==="O4"&&Number(r[1])===1000));
  assert.ok((await run("Anomaly",selectors.outlier,async()=>{
    await ui.getByLabel("Detection method").selectOption("zscore");
    await ui.getByLabel("Detection threshold").fill("1.5");
  })).some(r=>r[0]==="O4"&&Number(r[1])===1000));
  console.log("15 advanced techniques including deterministic clustering, transaction sequence, zero denominators and association rules passed");
}
