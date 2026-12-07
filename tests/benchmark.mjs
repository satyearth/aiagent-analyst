import { readFile } from "node:fs/promises";

export function buildSyntheticCsv(rows) {
  const lines = new Array(rows + 1);
  lines[0] = "id,region,product,sales,order_date";
  const regions = ["North", "South", "East", "West"];
  const products = ["Ledger", "Planner", "Tracker", "Monitor"];
  for (let i = 1; i <= rows; i++) {
    lines[i] = `${i},${regions[i % 4]},${products[i % 4]},${((i * 37) % 500) + 10},2026-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, "0")}`;
  }
  return Buffer.from(lines.join("\n") + "\n");
}

export async function runBenchmarks(page, base, module7=false) {
  const sizes = [10_000, 100_000, 1_000_000];
  const results = [];

  for (const rows of sizes) {
    const t0 = performance.now();
    const csvBuffer = buildSyntheticCsv(rows);
    const genMs = Math.round(performance.now() - t0);

    try {
      await page.goto(base + "/workspace/import-data");
      const tImportStart = performance.now();
      await page.locator("input[type=file]").setInputFiles({
        name: `bench-${rows}.csv`,
        mimeType: "text/csv",
        buffer: csvBuffer,
      });
      await page.getByRole("button", { name: "Import dataset", exact: true }).or(page.locator("main [role=alert]")).first().waitFor({ timeout: 120000 });
      if (await page.locator("main [role=alert]").count()) {
        throw new Error(await page.locator("main [role=alert]").textContent());
      }
      const inspectMs = Math.round(performance.now() - tImportStart);

      const tCommitStart = performance.now();
      await page.getByRole("button", { name: "Import dataset", exact: true }).click();
      await page.waitForURL("**/data-preview", { timeout: 120000 });
      await page.locator("tbody td").first().waitFor({ timeout: 120000 });
      const commitAndPreviewMs = Math.round(performance.now() - tCommitStart);

      const tSortStart = performance.now();
      await page.getByRole("button", { name: /sales/i }).click();
      await page.locator("tbody td").first().waitFor({ timeout: 60000 });
      const sortMs = Math.round(performance.now() - tSortStart);

      const tAnalyticsStart = performance.now();
      await page.goto(base + "/workspace/analytics");
      await page.locator(".ws-statistics dd").first().waitFor({ timeout: 120000 });
      const analyticsMs = Math.round(performance.now() - tAnalyticsStart);
      let groupedMs, timelineMs;
      if(module7){
        await page.getByRole("button",{name:"Explore",exact:true}).click();
        await page.getByLabel("Group 1",{exact:true}).selectOption("region");
        const start=performance.now();await page.getByRole("button",{name:"Run exploration",exact:true}).click();
        await page.getByRole("cell",{name:"Grand total",exact:true}).waitFor();groupedMs=Math.round(performance.now()-start);
        await page.getByRole("button",{name:"Time Series",exact:true}).click();
        const startTime=performance.now();await page.getByRole("button",{name:"Calculate time series",exact:true}).click();
        await page.getByRole("columnheader",{name:"Period growth (%)",exact:true}).waitFor();timelineMs=Math.round(performance.now()-startTime);
      }

      await page.goto(base + "/workspace/data-preview");
      await page.locator("tbody td").first().waitFor({ timeout: 60000 });
      await page.getByLabel("Export format").selectOption("parquet");
      const tExportStart = performance.now();
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 120000 }),
        page.getByRole("button", { name: "Download data", exact: true }).click(),
      ]);
      const exportBytes = (await readFile(await dl.path())).byteLength;
      const exportParquetMs = Math.round(performance.now() - tExportStart);

      const row = { rows, csvMB: +(csvBuffer.byteLength / (1024 * 1024)).toFixed(2), genMs, inspectMs, commitAndPreviewMs, sortMs, analyticsMs, groupedMs, timelineMs, exportParquetMs, exportBytes };
      results.push(row);
      console.log("BENCHMARK:", JSON.stringify(row));
    } catch (err) {
      const fail = { rows, error: err instanceof Error ? err.message : String(err) };
      results.push(fail);
      console.log("BENCHMARK_LIMIT:", JSON.stringify(fail));
    }
  }
  return results;
}

export async function runStudioBenchmarks(page, base, commit) {
  const result=[];
  for(const size of [10_000,100_000,1_000_000]){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"studio-"+size+".csv",mimeType:"text/csv",buffer:buildSyntheticCsv(size)});
    await commit();
    await page.goto(base+"/workspace/sql-editor");
    await page.getByLabel("SQL query",{exact:true}).fill("SELECT region, COUNT(*) AS observations, SUM(sales) AS total FROM dataset GROUP BY region ORDER BY region");
    const started=performance.now();
    await page.getByRole("button",{name:"Run query",exact:true}).click();
    const target=page.getByRole("cell",{name:String(size/4),exact:true}).first(),error=page.locator("main [role=alert]").first();
    await target.or(error).first().waitFor();
    if(await error.isVisible())throw new Error(await error.innerText());
    const uiMs=Math.round(performance.now()-started);
    const metric=await page.getByText(/4 rows returned/).textContent();
    const item={rows:size,uiMs,queryMs:Number(/([\d.]+) ms/.exec(metric)?.[1])};
    if(!Number.isFinite(item.queryMs))throw new Error("Query timing was unavailable.");
    result.push(item);
    console.log("STUDIO_BENCHMARK",JSON.stringify(item));
    if(size===1_000_000){
      await page.getByLabel("SQL query",{exact:true}).fill("SELECT ROW_NUMBER() OVER (ORDER BY sales, id) AS ordered_row FROM dataset ORDER BY ordered_row DESC");
      await page.getByRole("button",{name:"Run query",exact:true}).click();
      await page.getByRole("button",{name:"Cancel query",exact:true}).click();
      await page.getByText("Query cancelled.",{exact:true}).first().waitFor();
      await page.getByLabel("SQL query",{exact:true}).fill("SELECT COUNT(*) FROM dataset");
      await page.getByRole("button",{name:"Run query",exact:true}).click();
      await page.getByRole("cell",{name:String(size),exact:true}).waitFor();
      console.log("SQL Studio cancellation and connection recovery passed");
    }
  }
  return result;
}

export async function runVisualizationBenchmarks(page,base,commit){
  for(const rows of [10000,100000,1000000]){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"viz-benchmark-"+rows+".csv",mimeType:"text/csv",buffer:buildSyntheticCsv(rows)});
    await commit();
    const start=performance.now();
    await page.goto(base+"/workspace/data-visualization");
    const canvas=page.getByRole("region",{name:"Chart canvas",exact:true});
    const status=canvas.getByText(/4 rows · .* ms local query/);
    await status.waitFor({timeout:25000});
    const queryMs=Number(/([\d.]+) ms/.exec(await status.innerText())?.[1]);
    const rowsVisible=performance.now();
    await canvas.getByRole("img",{name:/Bar visualization/}).locator("svg").first().waitFor();
    const rendered=performance.now();
    await page.getByRole("button",{name:"Chart data",exact:true}).click();
    await canvas.getByRole("cell",{name:"North",exact:true}).waitFor();
    const interactionMs=Math.round(performance.now()-rendered);
    console.log("VIZ_BENCHMARK",JSON.stringify({rows,queryMs,svgAfterRowsMs:Math.round(rendered-rowsVisible),firstChartMs:Math.round(rendered-start),interactionMs}));
  }
}

export async function runDashboardBenchmarks(page,base,commit){
  for(const rows of [10000,100000,1000000]){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"dash-benchmark-"+rows+".csv",mimeType:"text/csv",buffer:buildSyntheticCsv(rows)});
    await commit();
    const start=performance.now();
    await page.goto(base+"/workspace/dashboard-builder");
    await page.getByRole("button",{name:"Apply template",exact:true}).click();
    await page.locator(".ws-kpi").first().waitFor({timeout:40000});
    await page.locator(".ws-widget svg").first().waitFor({timeout:40000});
    const loadMs=Math.round(performance.now()-start);
    const fStart=performance.now();
    await page.getByLabel("Filter field",{exact:true}).selectOption("region");
    await page.getByLabel("Equals",{exact:true}).fill("North");
    await page.getByRole("button",{name:"Apply filter",exact:true}).click();
    await page.waitForFunction(()=>Number(document.querySelector(".ws-kpi")?.textContent||"0")>0);
    const filterMs=Math.round(performance.now()-fStart);
    console.log("DASHBOARD_BENCHMARK",JSON.stringify({rows,loadMs,filterMs}));
  }
}

export async function runReportBenchmarks(page,base,commit){
  for(const rows of [10000,100000,1000000]){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"report-bench-"+rows+".csv",mimeType:"text/csv",buffer:buildSyntheticCsv(rows)});
    await commit();
    const start=performance.now();
    await page.goto(base+"/workspace/reports");
    await page.getByRole("button",{name:"Templates & Auto",exact:true}).click();
    await page.getByRole("button",{name:"Auto Executive Summary",exact:true}).click();
    await page.getByText(/Preview ready:/).waitFor({timeout:45000});
    await page.getByRole("button",{name:"Apply generated report",exact:true}).click();
    await page.locator(".ws-report svg").first().waitFor({timeout:45000});
    const genMs=Math.round(performance.now()-start);
    const pdfStart=performance.now();
    const [pdfDl]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Download PDF",exact:true}).click()]);
    await pdfDl.path();
    const pdfMs=Math.round(performance.now()-pdfStart);
    console.log("REPORT_BENCHMARK",JSON.stringify({rows,genMs,pdfMs}));
  }
}

export async function runExcelFirstBenchmarks(page, base) {
  const sizes = [10_000, 100_000, 1_000_000];
  const results = [];
  for (const rows of sizes) {
    const t0 = performance.now();
    const csvBuffer = buildSyntheticCsv(rows);
    const genMs = Math.round(performance.now() - t0);
    await page.goto(base + "/upload");
    const tUpload = performance.now();
    await page.getByLabel("Choose Excel or CSV files").setInputFiles({
      name: `excel-first-${rows}.csv`,
      mimeType: "text/csv",
      buffer: csvBuffer,
    });
    await page.getByRole("button", { name: "Continue to clean", exact: true }).waitFor({ timeout: 120000 });
    const inspectMs = Math.round(performance.now() - tUpload);
    await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
    await page.waitForURL("**/clean", { timeout: 120000 });
    await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
    await page.waitForURL("**/preview", { timeout: 120000 });
    const tPreview = performance.now();
    await page.locator(".ss-table tbody td").first().waitFor({ timeout: 120000 });
    const previewMs = Math.round(performance.now() - tPreview);
    await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
    await page.waitForURL("**/dashboard", { timeout: 120000 });
    const tDash = performance.now();
    await page.locator(".bn-metrics .bn-metric").first().waitFor({ timeout: 120000 });
    await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")), { timeout: 120000 });
    const dashMs = Math.round(performance.now() - tDash);
    const row = { rows, csvMB: +(csvBuffer.byteLength / (1024 * 1024)).toFixed(2), genMs, inspectMs, previewMs, dashMs };
    results.push(row);
    console.log("EXCEL_FIRST_BENCHMARK:", JSON.stringify(row));
  }
  return results;
}
