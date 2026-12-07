import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";

const encoder = value => strToU8(value);
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const missing = value => value == null || value === "";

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

  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "Training_Workbook_V2.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbookBuffer,
  });

  await page.getByRole("heading", { level: 1, name: "Review sheets before cleaning", exact: true }).waitFor({ timeout: 30000 });
  await page.getByText(/Excluded 1 summary row/i).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /column_1|column_10/);
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();

  await page.waitForURL("**/clean", { timeout: 45000 });
  await page.getByText(/1 duplicate row/).waitFor();
  await page.getByText(/Connect Employees ↔ Directory/).waitFor();

  // Duplicate & connection choices require explicit user opt-in
  await page.getByText(/1 duplicate row/).click();
  await page.getByText(/Connect Employees ↔ Directory/).click();
  await page.getByRole("button", { name: /Clean & save/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Clean", exact: true }).click();
  await page.getByText(/Viewing cleaned version/i).waitFor({ timeout: 30000 });

  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const cleanMetrics = await page.locator(".bn-metrics").innerText();
  assert.match(cleanMetrics, /Records\s*5|5\s*records/i);
  assert.match(cleanMetrics, /Average Salary/i);
  assert.doesNotMatch(cleanMetrics, /Total Employee ID|Total Name|Mean column_/);

  const dashText = await page.locator("main").innerText();
  assert.match(dashText, /Average Salary by Department|Employees by Department/i);
  assert.doesNotMatch(dashText, /by Employee ID|by Name/);

  await page.getByRole("tab", { name: /Bonuses/ }).click();
  await page.getByText(/How these numbers are calculated/i).click();
  const bonusFieldsText = await page.locator("main").innerText();
  assert.match(bonusFieldsText, /Bonus Q1|Q1/);
  console.log("Intelligent workbook detection, exercise separation, summary exclusion, and HR analytics passed");
}
