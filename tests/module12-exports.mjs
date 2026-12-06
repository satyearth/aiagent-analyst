import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { reportFixture } from "./module12-core.mjs";

export async function verifyModule12Exports(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "export-suite.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(reportFixture),
  });
  await commit();

  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });

  // 1. Scoped Dataset Exports (TSV, custom column selection + row slice + filename)
  await page.goto(base + "/workspace/reports");
  await field("Export format").selectOption("tsv");
  await page.getByText(/Export options/).click();
  await field("Export filename").fill("north-east-subset");
  await field("Export start row").fill("1");
  await field("Export end row").fill("2");
  await page.getByLabel("units", { exact: true }).uncheck();
  const [tsvDl] = await Promise.all([page.waitForEvent("download"), button("Download data").click()]);
  assert.equal(tsvDl.suggestedFilename(), "north-east-subset.tsv");
  const tsvText = (await readFile(await tsvDl.path())).toString("utf8");
  assert.match(tsvText, /^region\tsales\ttarget/m);
  assert.doesNotMatch(tsvText, /West|South|units/);

  // 2. Build Multi-Page Report for PDF, Multi-Sheet XLSX, PNG, Chart SVG & Portable JSON
  await field("Report title").fill("Board Briefing");
  for (const s of ["Executive summary", "KPI", "Recommended chart", "Data quality & cleaning audit"]) {
    await field("Section source").selectOption(s);
    await button("Add section").click();
    await page.waitForFunction(() => !document.body.textContent?.includes("Preparing section…"));
  }
  await button("Save report").click();
  await page.getByText("Report saved locally.").waitFor();

  // Chart SVG export from section
  await page.locator(".ws-report-sections > section").nth(2).locator("details summary").click();
  const [svgDl] = await Promise.all([page.waitForEvent("download"), button("SVG").click()]);
  const svgContent = (await readFile(await svgDl.path())).toString("utf8");
  assert.match(svgContent, /<svg/);

  // Configure PDF page setup, high quality & download PDF
  await page.getByText(/Page setup, branding, advanced exports/).click();
  await field("Page size").selectOption("letter");
  await field("Page orientation").selectOption("landscape");
  await field("PDF quality").selectOption("high");
  const [pdfDl] = await Promise.all([page.waitForEvent("download"), button("Download PDF").click()]);
  const pdfBytes = await readFile(await pdfDl.path());
  assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdfBytes.byteLength > 2000);

  // Multi-Sheet Excel (.xlsx) with frozen header & auto-filter verification
  const [xlsxDl] = await Promise.all([page.waitForEvent("download"), button("Export Multi-Sheet Excel (.xlsx)").click()]);
  const xlsxZip = unzipSync(new Uint8Array(await readFile(await xlsxDl.path())));
  assert.ok(xlsxZip["xl/worksheets/sheet1.xml"]);
  assert.ok(xlsxZip["xl/worksheets/sheet2.xml"]);
  assert.ok(xlsxZip["xl/styles.xml"]);
  const sheet2Xml = strFromU8(xlsxZip["xl/worksheets/sheet2.xml"]);
  assert.match(sheet2Xml, /state="frozen"/);
  assert.match(sheet2Xml, /<autoFilter/);

  // Report PNG export
  const [pngDl] = await Promise.all([page.waitForEvent("download"), button("Export Report PNG").click()]);
  assert.equal((await readFile(await pngDl.path())).subarray(1, 4).toString(), "PNG");

  // Portable Report JSON with embedded data -> reject malicious JSON -> re-import valid JSON cleanly
  await page.getByLabel(/Include embedded data snapshot/).check();
  const [jsonDl] = await Promise.all([page.waitForEvent("download"), button("Export Portable Report JSON").click()]);
  const reportJsonBytes = await readFile(await jsonDl.path());

  await field("Import report JSON").setInputFiles({
    name: "bad.report.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, app: "cleanlytics-report", evil: true })),
  });
  await page.getByText(/failed strict schema validation/i).waitFor();

  await field("Import report JSON").setInputFiles({
    name: "valid.cleanlytics-report.json",
    mimeType: "application/json",
    buffer: reportJsonBytes,
  });
  await button("Confirm import report").click();
  await page.getByText(/Imported portable report "Board Briefing"/).waitFor();

  // 3. Full Project ZIP Backup/Restore & Project Isolation across Report Builder
  await page.goto(base + "/workspace/projects");
  const [zipDl] = await Promise.all([page.waitForEvent("download"), button("Export backup (.zip)").click()]);
  const zipBytes = await readFile(await zipDl.path());

  await button("Create project").click();
  await page.getByRole("dialog").getByLabel("Project name").fill("Isolated Report Workspace");
  await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
  await field("Current project").selectOption({ label: "Isolated Report Workspace" });
  await page.goto(base + "/workspace/reports");
  await page.getByRole("link", { name: "Import a dataset to create reports" }).waitFor();

  await page.goto(base + "/workspace/projects");
  await field("Restore backup").setInputFiles({
    name: zipDl.suggestedFilename(),
    mimeType: "application/zip",
    buffer: zipBytes,
  });
  await page.getByRole("heading", { name: "My workspace", exact: true }).waitFor();
  await page.goto(base + "/workspace/reports");
  await page.getByRole("heading", { name: "Board Briefing" }).waitFor();

  console.log("Module 12 scoped exports, PDF, multi-sheet XLSX, SVG/PNG, portable JSON security & full project backup/restore passed");
}
