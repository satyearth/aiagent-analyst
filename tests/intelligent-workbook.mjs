import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor({ timeout: 30000 });
  await page.getByText(/Excluded 1 summary row/i).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /column_1|column_10/);
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // Screen 3 applies approved deduplication + whitespace/casing + Emp_ID connection cleanly in one confirmation
  await page.getByRole("heading", { level: 1, name: "Review improvements", exact: true }).waitFor({ timeout: 45000 });
  await page.getByText(/Employees: 1 duplicate row/).waitFor();
  await page.getByText(/Connect Employees ↔ Directory/).waitFor();
  await page.getByRole("button", { name: "Review and apply selected improvements", exact: true }).click();

  await page.waitForURL("**/beginner/insights", { timeout: 60000 });
  await page.locator(".bn-metrics").waitFor();
  const cleanMetrics = await page.locator(".bn-metrics").innerText();
  assert.match(cleanMetrics, /Records\s*5/);
  assert.match(cleanMetrics, /Average Salary/);
  assert.doesNotMatch(cleanMetrics, /Total Employee ID|Total Name|Mean column_/);

  const insightsText = await page.locator("main").innerText();
  assert.match(insightsText, /Average Salary by Department|Employees by Department/);
  assert.doesNotMatch(insightsText, /by Employee ID|by Name/);

  // Multi-row header table tab check
  await page.getByRole("tab", { name: /Bonuses/ }).click();
  await page.getByText(/How figures were calculated & limitations/).click();
  const bonusFieldsText = await page.locator("main").innerText();
  assert.match(bonusFieldsText, /Bonus Q1/);
  assert.match(bonusFieldsText, /Bonus Q2/);

  // Reload recovery on cleaned Employees
  await page.getByRole("tab", { name: /Employees/ }).click();
  await page.reload();
  await page.locator(".bn-metrics").waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Records\s*5/);

  // Q&A on HR & Salary
  await page.goto(base + beginner("questions"));
  await page.getByRole("textbox", { name: "Question" }).fill("What is the average salary?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/The average of Salary is 79,400/).waitFor();

  // Multi-sheet Excel export from Report tab
  await page.goto(base + beginner("reports"));
  const [excelDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await excelDownload.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  assert.match(wbXml, /name="Employees".*name="Directory".*name="Bonuses"|name="Bonuses".*name="Employees"/);

  // Ambiguous side-by-side tables preview + currency conversion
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
  await page.getByText(/Multiple possible table blocks were found/i).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Review improvements", exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Review and apply selected improvements", exact: true }).click();
  await page.waitForURL("**/beginner/insights", { timeout: 45000 });
  await page.locator(".bn-metrics").waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Average Salary\s*60,000/);

  await page.goto(base + "/");
  await page.getByRole("link", { name: /Open Workspace|Launch Workspace/i }).first().waitFor();
  console.log("Intelligent workbook detection, VLOOKUP/note exclusion, multi-row headers, HR semantics, cross-sheet key stems, batch cleaning, currency normalization, ambiguous table selection, reload recovery, Q&A, and exports passed.");
}
