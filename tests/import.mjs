import { verifyRestart } from "./restart.mjs";
import { verifyCleaning } from "./cleaning.mjs";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const port = process.env.TEST_PORT || "3175";
const base = process.env.TEST_URL || "http://127.0.0.1:"+port;
const server = process.env.TEST_URL ? undefined : spawn(process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port], { stdio: "inherit", windowsHide: true });
process.on("exit", () => server?.kill());
for (let i = 0; i < 60; i++) {
  if (await fetch(base).then(r => r.ok).catch(() => false)) break;
  await delay(250);
}
const executablePath = process.env.BROWSER_EXECUTABLE || undefined;
const channel = executablePath || process.env.BROWSER_CHANNEL === "chromium" ? undefined : (process.env.BROWSER_CHANNEL || "msedge");
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true });
try {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const external = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(base).origin) return route.continue();
    if(process.argv.includes("--model") && route.request().method()==="GET" && /(^|\.)(huggingface\.co|hf\.co|xethub\.hf\.co|githubusercontent\.com|github\.io)$/.test(url.hostname))return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", error => console.error(error.message));
  page.on("console", message => { if (message.type() === "error") console.error(message.text()); });
  page.setDefaultTimeout(15000);
  const open = () => page.goto(base + "/workspace/import-data");
  async function commit() {
    await page.getByRole("button", { name: "Import dataset", exact: true }).or(page.locator("main [role=alert]")).first().waitFor();
    if (await page.locator("main [role=alert]").count()) throw new Error(await page.locator("main [role=alert]").textContent());
    await page.getByRole("button", { name: "Import dataset", exact: true }).click();
    await page.waitForURL("**/data-preview");
    await page.locator("tbody td").first().waitFor();
  }
  if (process.argv.includes("--beginner-domains")) {
    await (await import("./beginner.mjs")).verifyBeginnerDomains(page, base);
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--dataset-isolation")) {
    const mod = await import("./dataset-isolation.mjs");
    await mod.verifyDatasetIsolation(page, base);
    await mod.verifyIsolationRestart(chromium, base, { ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true });
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--real-workbook")) {
    await (await import("./real-workbook.mjs")).verifyRealWorkbook(page, base);
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--bench-excel")) {
    await (await import("./benchmark.mjs")).runExcelFirstBenchmarks(page, base);
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--intelligent-workbook")) {
    await (await import("./intelligent-workbook.mjs")).verifyIntelligentWorkbook(page, base);
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--beginner")) {
    await (await import("./beginner.mjs")).verifyBeginner(page, base);
    assert.deepEqual(external, []);
  } else if (process.argv.includes("--workspace-ux")) {
    await (await import("./workspace-ux.mjs")).verifyWorkspaceUX(page, base, commit);
    assert.deepEqual(external, []);
  } else if(process.argv.includes("--model")){
    await open();await page.getByRole("button",{name:"Load sample dataset"}).click();await commit();
    await page.goto(base+"/workspace/smart-assistant");await page.getByText("Optional WebGPU model").click();
    const load=page.getByRole("button",{name:"Download or load cached model"});
    await load.click();await page.getByRole("heading",{name:/Local AI mode/}).or(page.locator("main [role=alert]")).first().waitFor({timeout:360000});
    if(await page.locator("main [role=alert]").count())throw new Error(await page.locator("main [role=alert]").innerText());
    await page.getByLabel("Dataset question").fill("Count rows using SELECT COUNT(*) AS rows FROM dataset");
    await page.getByRole("button",{name:"Ask",exact:true}).click();
    await page.locator(".ws-answer,main [role=alert]").first().waitFor({timeout:90000});
    if(await page.locator("main [role=alert]").count())throw new Error(await page.locator("main [role=alert]").innerText());
    assert.match(await page.locator(".ws-answer").innerText(),/32/);console.log("Real local WebLLM returned the correct sample row count");
  } else if (process.argv.includes("--module12-core")) {
    await (await import("./module12-core.mjs")).verifyModule12Core(page,base,commit);
  } else if (process.argv.includes("--module12-templates")) {
    await (await import("./module12-templates.mjs")).verifyModule12Templates(page,base,commit);
  } else if (process.argv.includes("--module12-exports")) {
    await (await import("./module12-exports.mjs")).verifyModule12Exports(page,base,commit);
  } else if (process.argv.includes("--bench12")) {
    await (await import("./benchmark.mjs")).runReportBenchmarks(page,base,commit);
  } else if (process.argv.includes("--module11-core")) {
    await (await import("./module11-core.mjs")).verifyModule11Core(page,base,commit);
  } else if (process.argv.includes("--module11-analytics")) {
    await (await import("./module11-analytics.mjs")).verifyModule11Analytics(page,base,commit);
  } else if (process.argv.includes("--module11-safety")) {
    await (await import("./module11-safety.mjs")).verifyModule11Safety(chromium,base,{ ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true });
  } else if (process.argv.includes("--module10-core")) {
    await (await import("./module10-core.mjs")).verifyModule10Core(page,base,commit);
  } else if (process.argv.includes("--module10-advanced")) {
    await (await import("./module10-advanced.mjs")).verifyModule10Advanced(page,base,commit);
  } else if (process.argv.includes("--bench10")) {
    await (await import("./benchmark.mjs")).runDashboardBenchmarks(page,base,commit);
  } else if (process.argv.includes("--module9-calculations")) {
    await (await import("./module9-calculations.mjs")).verifyVizCalculations(page,base,commit);
  } else if (process.argv.includes("--bench9")) {
    await (await import("./benchmark.mjs")).runVisualizationBenchmarks(page,base,commit);
  } else if (process.argv.includes("--module9-sources")) {
    await (await import("./module9-sources.mjs")).verifyVizSources(page,base,commit);
  } else if (process.argv.includes("--module9-recovery")) {
    await (await import("./module9-recovery.mjs")).verifyVizRecovery(chromium,base,{ ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true });
  } else if (process.argv.includes("--module9-charts")) {
    await (await import("./module9-charts.mjs")).verifyVizCharts(page,base,commit);
  } else if (process.argv.includes("--module9-core")) {
    await (await import("./module9-core.mjs")).verifyVizCore(page,base,commit);
  } else if (process.argv.includes("--module8-worker")) {
    await (await import("./module8-worker.mjs")).verifyStudioWorkerRecovery(page,base,commit);
  } else if (process.argv.includes("--module8-advanced")) {
    await (await import("./module8-advanced.mjs")).verifyStudioAdvanced(chromium, base, { ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true });
  } else if (process.argv.includes("--bench8")) {
    await (await import("./benchmark.mjs")).runStudioBenchmarks(page,base,commit);
  } else if (process.argv.includes("--module8-workbench")) {
    await (await import("./module8-workbench.mjs")).verifyStudioWorkbench(page,base,commit);
  } else if (process.argv.includes("--module8-studio")) {
    await (await import("./module8-studio.mjs")).verifyStudio(page,base,commit);
  } else if (process.argv.includes("--module7-advanced")) {
    await (await import("./module7-forecast-browser.mjs")).verifyModule7ForecastAndScenarios(page,base,commit);
  } else if (process.argv.includes("--module7-techniques")) {
    await (await import("./module7-techniques.mjs")).verifyAnalyticalTechniques(page,base,commit);
  } else if (process.argv.includes("--module7-technique-persistence")) {
    await (await import("./module7-technique-persistence.mjs")).verifyTechniquePersistence(
      chromium, base, { ...(executablePath ? { executablePath } : {}), ...(channel ? { channel } : {}), headless: true },
    );
  } else if (process.argv.includes("--module7-model")) {
    await (await import("./module7-model.mjs")).verifyModule7Model(page,base,commit);
  } else if (process.argv.includes("--module7-statistics")) {
    await (await import("./module7-stat-browser.mjs")).verifyModule7Statistics(page,base,commit);
  } else if (process.argv.includes("--module7-business")) {
    await (await import("./module7-business.mjs")).verifyBusinessTemplates(page,base,commit);
  } else if (process.argv.includes("--module7-core")) {
    await (await import("./module7-core.mjs")).verifyAnalyticsCore(page,base,commit).catch(async e=>{console.error((await page.locator("main").innerText()).slice(-3500));throw e;});
  } else if (process.argv.includes("--import-all")) {
    await (await import("./import-full.mjs")).verifyAllImports(page,base,commit);
  } else if (process.argv.includes("--phase1-operations")) {
    await (await import("./phase1-operations.mjs")).verifyOperations(page,base,commit);
  } else if (process.argv.includes("--phase1-workflow")) {
    await (await import("./phase1-workflow.mjs")).verifyPhase1Workflow(page,base,commit).catch(async e=>{console.error(await page.locator("main").innerText());throw e;});
  } else if (process.argv.includes("--phase1-preview")) {
    await (await import("./phase1-preview.mjs")).verifyPhase1Preview(page,base,commit);
  } else if (process.argv.includes("--phase1-profiling")) {
    await (await import("./phase1-profiling.mjs")).verifyPhase1Profiling(page,base,commit);
  } else if (process.argv.includes("--upgrade")) {
    await (await import("./upgrade.mjs")).verifyUpgrade(page,base,commit);
  } else if (process.argv.includes("--delivery")) {
    await (await import("./delivery.mjs")).verifyDelivery(page,base,commit);
  } else if (process.argv.includes("--security")) {
    await (await import("./security.mjs")).verifySecurityAndSettings(page,base,commit);
  } else if (process.argv.includes("--bench7")) {
    const benchmark = await (await import("./benchmark.mjs")).runBenchmarks(page,base,true);
    assert.equal(benchmark.filter(r=>r.error).length,0,"Module 7 benchmark failures");
  } else if (process.argv.includes("--bench")) {
    await (await import("./benchmark.mjs")).runBenchmarks(page,base);
  } else if (process.argv.includes("--bi")) {
    await (await import("./bi.mjs")).verifyBI(page,base,commit).catch(async e=>{ console.error(await page.locator("main").innerText()); throw e; });
  } else {
  await verifyCleaning(page,base).catch(async error => { console.error(await page.locator("main").innerText()); throw error; });
  await verifyRestart(chromium,base);
  await open();
  await page.getByRole("button", {name:"Load sample dataset"}).click();
  await commit();
  assert.equal(await page.locator("tbody tr").count(), 25);
  await page.getByRole("button", {name:"Next",exact:true}).click();
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 7);
  await page.getByRole("searchbox").fill("West");
  await page.getByLabel("Filter Product").fill("Planner");
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 3);
  await page.getByRole("button", {name:/Units/}).click();
  await page.locator("tbody td").first().waitFor();
  assert.deepEqual(await page.locator("tbody tr td:nth-child(4)").allTextContents(), ["2","14","26"]);
  await page.getByRole("button", {name:/Units/}).click();
  await page.waitForFunction(() => document.querySelector("tbody tr td:nth-child(4)")?.textContent === "26");
  console.log("CSV sample, search, column filtering, numeric sorting and pagination passed");

  for (const format of ["json", "xlsx", "parquet"]) {
    await open();
    const buffer = format === "json" ? Buffer.from('[{"region":"South","sales":7}]') :
      await readFile(new URL("./fixtures/sales." + format, import.meta.url));
    await page.locator('input[type=file]').setInputFiles({ name:"sales."+format, mimeType:"application/octet-stream", buffer });
    if (format === "xlsx") {
      await page.getByLabel("Worksheet").selectOption("Returns");
    }
    await commit();
    assert.deepEqual(await page.locator("tbody td").allTextContents(), format === "parquet" ? ["North","42"] : ["South","7"]);
    await page.reload();
    await page.locator("tbody td").first().waitFor();
    assert.equal(await page.getByLabel("Current dataset").locator("option:checked").textContent(),"sales."+format);
    console.log(format + " import and reload passed");
  }
  await page.getByLabel("Current dataset").selectOption({ label:"Sample retail sales.csv" });
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 25);
  await open();
  await page.getByRole("button",{name:"Choose file",exact:true}).waitFor();
  const datasetCount = await page.getByLabel("Current dataset").locator("option").count();
  for (const [name, text] of [["bad.csv",'a,b\n"unclosed,2'], ["bad.json","[{"], ["bad.parquet","broken"], ["bad.xlsx","broken"], ["empty.csv",""], ["bad.txt","x"]]) {
    await page.locator('input[type=file]').setInputFiles({ name, mimeType:"application/octet-stream", buffer:Buffer.from(text) });
    await page.locator("main [role=alert]").waitFor();
    assert.equal(await page.getByRole("button", {name:"Import dataset",exact:true}).count(),0);
    assert.equal(await page.getByLabel("Current dataset").locator("option").count(),datasetCount);
    console.log(name + " rejected");
  }
  // Force the IndexedDB blob fallback and import through the dropzone.
  await page.addInitScript(() => Object.defineProperty(navigator.storage, "getDirectory", { value: undefined }));
  await open();
  const csv = '"Store ""name""",c0\r\n"O\'Brien, West",12\r\nEast,2\r\n';
  await page.locator(".ws-drop").evaluate((zone, content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], "quoted.csv"));
    zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, csv);
  await commit();
  await page.reload();
  await page.getByLabel('Filter Store "name"').fill("O'Brien");
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
  assert.equal(await page.locator("tbody td").first().textContent(), "O'Brien, West");
  const stored = await page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open("cleanlytics-data");
      request.onsuccess = () => resolve(request.result);
    });
    const id = document.querySelector('[aria-label="Current dataset"]').value;
    const blob = await new Promise(resolve => {
      const request = db.transaction("originals").objectStore("originals").get(id);
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return blob.text();
  });
  assert.equal(stored, csv);
  console.log("Drag-and-drop, quoted names, IndexedDB fallback and original bytes passed");
  await page.goto(base + "/workspace/projects");
  const action = name => page.getByRole("button",{name,exact:true}).click();
  await action("Create project");
  await page.getByRole("dialog").getByLabel("Project name").fill("Empty");
  await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
  await page.getByText("This project is empty.",{exact:false}).waitFor();
  await action("My workspace");
  await action("Duplicate");
  await page.getByRole("heading",{name:"My workspace (copy)"}).waitFor();
  await action("Rename");
  await page.getByRole("dialog").getByLabel("Project name").fill("Copy");
  await page.getByRole("dialog").getByRole("button", { name: "Rename project", exact: true }).click();
  await page.getByRole("heading",{name:"Copy",exact:true}).waitFor();
  await page.reload();
  await page.getByRole("heading",{name:"Copy",exact:true}).waitFor();
  await action("Delete project");
  await page.getByRole("dialog").getByRole("button", { name: "Delete project", exact: true }).click();
  await action("My workspace");
  await page.goto(base+"/workspace/data-preview");
  await page.getByRole("cell",{name:"O'Brien, West"}).waitFor();
  console.log("Project CRUD, duplication, isolation and restore passed");
  await page.setViewportSize({width:375,height:780});
  await page.getByLabel("Current project").selectOption({label:"Empty"});
  await page.getByRole("link",{name:"Import dataset",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Current dataset").isDisabled(),true);
  await page.getByRole("button",{name:"Dark theme"}).click();
  await page.getByLabel("Current project").selectOption({label:"My workspace"});
  await page.getByRole("cell",{name:"O'Brien, West"}).waitFor();
  await page.goto(base+"/workspace/cleaning-studio");
  await page.getByText(/Quality score/).first().waitFor();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"),"true");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  console.log("Mobile project switching, empty state and dark Cleaning Studio passed");
  }
  assert.deepEqual(external, []);
} finally { await browser.close(); server?.kill(); }
