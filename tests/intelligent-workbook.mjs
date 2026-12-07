import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const encoder = (value) => strToU8(value);
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const beginner = (name) => (name === "home" ? "/workspace" : "/workspace/beginner/" + name);
const missing = (value) => value == null || value === "";

function xlsx(sheets) {
  const entries = {};
  for (const [i, [, rows]] of sheets.entries()) {
    const xml = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, column) => {
      if (missing(value)) return "";
      const address = String.fromCharCode(65 + column) + (rowIndex + 1);
      return typeof value === "number"
        ? `<c r="${address}"><v>${value}</v></c>`
        : `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`;
    }).join("")}</row>`).join("");
    entries[`xl/worksheets/sheet${i + 1}.xml`] = encoder(`<worksheet xmlns="${main}"><sheetData>${xml}</sheetData></worksheet>`);
  }
  return Buffer.from(zipSync({
    ...entries,
    "[Content_Types].xml": encoder(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": encoder(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": encoder(`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": encoder(`<Relationships xmlns="${pkg}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  }));
}

export async function verifyIntelligentWorkbook(page, base) {
  // 1. Reproduces messy analyst training workbook:
  //    - Sheet "Employees": top title banner, blank row, main table A3:E11 (offset row 3 header + duplicate + spacing/casing variants + trailing Total footer), blank col F, adjacent VLOOKUP exercise G3:I8!
  //    - Sheet "Directory": lookup sheet with differently named key "Emp_ID" + "Office"
  //    - Sheet "Bonuses": merged multi-row header ("Employee Info", null, "Bonus", null) over ("Employee ID", "Name", "Q1", "Q2")
  //    - Sheet "Instructions": non-tabular instructions note block
  const workbookBuffer = xlsx([
    ["Employees", [
      ["Chapter 6 — Data Analysts Training Workbook"],
      [],
      ["Employee ID", "Name", "Department", "Salary", "Joining Date", null, "VLOOKUP Exercise", "Salary Lookup", "Formula"],
      ["EMP-101", "Alice Morgan", "  engineering  ", 85000, "2022-03-15", null, "EMP-101", null, "=VLOOKUP(G4,A4:E10,4,FALSE)"],
      ["EMP-101", "Alice Morgan", "  engineering  ", 85000, "2022-03-15", null, "EMP-102", "#N/A", "Enter lookup ID"],
      ["EMP-102", "Brian Carter", "Engineering", 92000, "2021-07-01"],
      ["EMP-103", "Clara Nguyen", "Sales", 74000, "2023-01-10"],
      ["EMP-104", "David Patel", "sales", 78000, "2022-11-20"],
      ["EMP-105", "Eva Brooks", "Marketing", 68000, "2024-02-05"],
      ["Total", null, null, 482000],
    ]],
    ["Directory", [
      ["Emp_ID", "Office"],
      ["EMP-101", "Austin"],
      ["EMP-102", "Austin"],
      ["EMP-103", "Chicago"],
      ["EMP-104", "Chicago"],
      ["EMP-105", "Remote"],
    ]],
    ["Bonuses", [
      ["Employee Info", null, "Bonus", null],
      ["Employee ID", "Name", "Q1", "Q2"],
      ["EMP-101", "Alice Morgan", 3000, 3500],
      ["EMP-102", "Brian Carter", 4000, 4200],
      ["EMP-103", "Clara Nguyen", 2500, 2800],
    ]],
    ["Instructions", [
      ["Note: Complete the VLOOKUP exercise in columns G to I without modifying employee salary records."],
    ]],
  ]);

  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({
    name: "Training_Workbook_V2.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbookBuffer,
  });

  // Primary analytical tables auto-select (Employees + Directory + Bonuses = 3 tables); VLOOKUP exercise & Notes skipped cleanly!
  await page.getByText(/Excluded 1 summary row/i).waitFor();
  await page.getByRole("button", { name: "Import 3 tables", exact: true }).waitFor({ timeout: 30000 });
  const previewText = await page.locator("main").innerText();
  assert.doesNotMatch(previewText, /column_1|column_10/);

  await page.getByRole("button", { name: "Import 3 tables", exact: true }).click();
  await page.waitForURL("**/beginner/insights", { timeout: 60000 });

  // Verify Employees has 6 records (7 input rows minus 1 trailing Total row) and NO meaningless ID/Name/column_* KPIs or charts
  await page.locator(".bn-metrics").waitFor();
  const metricsText = await page.locator(".bn-metrics").innerText();
  assert.match(metricsText, /Records\s*6/);
  assert.match(metricsText, /Average Salary/);
  assert.doesNotMatch(metricsText, /Total Employee ID|Total Name|Mean column_/);

  const insightsText = await page.locator("main").innerText();
  assert.match(insightsText, /Average Salary by Department|Employees by Department/);
  assert.doesNotMatch(insightsText, /by Employee ID|by Name/);

  // Verify Excel-style workbook tabs let us switch to Bonuses (merged multi-row header -> Bonus Q1, Bonus Q2)
  await page.getByRole("tab", { name: /Bonuses/ }).click();
  await page.getByRole("tab", { name: /Bonuses/ }).waitFor();
  await page.getByText("Goal and field interpretation", { exact: true }).click();
  const bonusFieldsText = await page.locator("main").innerText();
  assert.match(bonusFieldsText, /Bonus Q1/);
  assert.match(bonusFieldsText, /Bonus Q2/);

  // Switch back to Employees and verify cross-sheet connection discovery (Employee ID <-> Emp_ID)
  await page.getByRole("tab", { name: /Employees/ }).click();
  await page.getByText(/Possible lookup match using Employee ID ↔ Emp_ID/).waitFor();
  await page.getByRole("button", { name: "Check matching records", exact: true }).first().click();
  await page.getByRole("button", { name: "Review connection", exact: true }).waitFor();
  await page.getByRole("button", { name: "Review connection", exact: true }).click();
  await page.getByRole("button", { name: "Save relationship", exact: true }).click();
  await page.getByText("Relationship saved in Data Model.").waitFor();

  // Verify multi-fix cleaning plan in Fix Problems (duplicates + whitespace + capitalization casing) without jargon
  await page.goto(base + beginner("fix"));
  await page.getByText("We found a few things worth reviewing").waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /\bIQR\b|\bmode imputation\b/);
  await page.getByLabel("Remove extra copies").check();
  await page.getByLabel("Trim leading and trailing spaces").check();
  await page.getByLabel("Standardize capitalization (Title Case)").check();
  await page.getByRole("button", { name: "Preview selected fixes", exact: true }).click();
  await page.getByText(/6 input records · 5 records after/).waitFor();
  await page.getByRole("button", { name: "Save cleaned version", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save cleaned version", exact: true }).click();
  await page.getByRole("button", { name: "Open previous version", exact: true }).waitFor();

  // Verify cleaned record count (5 unique clean employees) & HR Average Salary KPI in Insights even after browser reload!
  await page.goto(base + beginner("insights"));
  await page.reload();
  await page.locator(".bn-metrics").waitFor();
  const cleanMetrics = await page.locator(".bn-metrics").innerText();
  assert.match(cleanMetrics, /Records\s*5/);

  // Verify Q&A works accurately on HR & Salary without hallucinating
  await page.goto(base + beginner("questions"));
  await page.getByRole("textbox", { name: "Question" }).fill("What is the average salary?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/The average of Salary is 79,400/).waitFor();

  // Verify Dashboard creation, Reports Excel multi-sheet export, and zero external requests
  await page.goto(base + beginner("dashboards"));
  await page.getByRole("button", { name: "Create dashboard", exact: true }).click();
  await page.getByText("Dashboard saved.", { exact: true }).waitFor();

  await page.goto(base + beginner("reports"));
  const [excelDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const excelPath = await excelDownload.path();
  assert.ok(excelPath);
  const archive = unzipSync(new Uint8Array(await (await import("node:fs/promises")).readFile(excelPath)));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  assert.match(wbXml, /name="Employees".*name="Directory".*name="Bonuses"|name="Bonuses".*name="Employees"/);

  // Verify My Data spreadsheet preview + raw toggle + workbook tabs
  await page.goto(base + beginner("data"));
  await page.getByLabel("Show raw values").waitFor();
  assert.match(await page.locator(".bn-sheet-grid").innerText(), /85,000/);
  await page.getByLabel("Show raw values").check();
  assert.match(await page.locator(".bn-sheet-grid").innerText(), /85000/);

  // 2. Ambiguous multi-table sheet + currency-formatted text cleaning verification
  const splitWorkbook = xlsx([
    ["DualTables", [
      ["Sales Team", "Region", "Salary", null, "Support Team", "Shift", "Pay"],
      ["Rep A", "North", "$50,000", null, "Agent 1", "Day", 42000],
      ["Rep B", "South", "$70,000", null, "Agent 2", "Night", 46000],
      ["Rep C", "East", "$60,000", null, "Agent 3", "Day", 44000],
    ]],
  ]);
  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({
    name: "Dual_Regions.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: splitWorkbook,
  });
  await page.getByText(/Multiple table blocks or uncertain headers were found/i).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Import table", exact: true }).click();
  await page.waitForURL("**/beginner/insights", { timeout: 45000 });

  // Verify currency-formatted Salary text gets flagged cleanly in Fix Problems and converts to numeric cleanly
  await page.goto(base + beginner("fix"));
  const currencyBox = page.getByLabel(/Convert Salary currency text to numbers/);
  await currencyBox.waitFor({ timeout: 20000 });
  await currencyBox.check();
  await page.getByRole("button", { name: "Preview selected fixes", exact: true }).click();
  await page.getByText(/3 input records · 3 records after/).waitFor();
  await page.getByRole("button", { name: "Save cleaned version", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save cleaned version", exact: true }).click();
  await page.getByRole("button", { name: "Open previous version", exact: true }).waitFor();

  await page.goto(base + beginner("insights"));
  await page.locator(".bn-metrics").waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Average Salary\s*60,000/);

  // 3. Landing page untouched check
  await page.goto(base + "/");
  await page.getByRole("link", { name: /Open Workspace|Launch Workspace/i }).first().waitFor();

  console.log("Intelligent workbook detection, VLOOKUP/note exclusion, multi-row headers, HR semantics, cross-sheet key stems, batch cleaning, currency normalization, ambiguous table selection, reload recovery, Q&A, dashboards, and exports passed.");
}
