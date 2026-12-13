import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";

const encoder = value => strToU8(value);
const mainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const docNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkgNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const missing = value => value == null || value === "";
const xmlEsc = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function xlsx(sheets) {
  const entries = {};
  for (const [i, [, rows]] of sheets.entries()) {
    const xml = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, column) => {
      if (missing(value)) return "";
      const address = String.fromCharCode(65 + column) + (rowIndex + 1);
      if (typeof value === "object" && value !== null && "f" in value) {
        const cached = value.v !== undefined ? `<v>${xmlEsc(value.v)}</v>` : "";
        return `<c r="${address}"><f>${xmlEsc(value.f)}</f>${cached}</c>`;
      }
      return typeof value === "number"
        ? `<c r="${address}"><v>${value}</v></c>`
        : `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`;
    }).join("")}</row>`).join("");
    entries[`xl/worksheets/sheet${i + 1}.xml`] = encoder(`<worksheet xmlns="${mainNs}"><sheetData>${xml}</sheetData></worksheet>`);
  }
  return Buffer.from(zipSync({
    ...entries,
    "[Content_Types].xml": encoder(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": encoder(`<Relationships xmlns="${pkgNs}"><Relationship Id="rId1" Type="${docNs}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": encoder(`<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>${sheets.map(([name], i) => `<sheet name="${xmlEsc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": encoder(`<Relationships xmlns="${pkgNs}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${docNs}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  }));
}

export async function verifyIntelligentWorkbook(page, base) {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Chapter 4 / Chapter 6 synthetic messy workbook with title rows, multi-row headers, VLOOKUP exercise, OOXML formulas, duplicate, summary row, and Instructions
  const trainingBuffer = xlsx([
    ["Employees", [
      ["Chapter 6 — Data Analysts Training Workbook"],
      [],
      ["Employee ID", "Name", "Department", "Salary", "Joining Date", null, "VLOOKUP Exercise", "Salary Lookup", "Formula"],
      ["EMP-101", "Alice Morgan", "  engineering  ", 85000, "2022-03-15", null, "EMP-101", { f: "VLOOKUP(G4,A4:E10,4,FALSE)" }, { f: "G4" }],
      ["EMP-101", "Alice Morgan", "  engineering  ", 85000, "2022-03-15", null, "EMP-102", "#N/A", "Enter lookup ID"],
      ["EMP-102", "Brian Carter", "Engineering", 92000, "2021-07-01"],
      ["EMP-103", "Clara Nguyen", "Sales", 74000, "2023-01-10"],
      ["EMP-104", "David Patel", "sales", 78000, "2022-11-20"],
      ["EMP-105", "Eva Brooks", "Marketing", 68000, "2024-02-05"],
      ["Total", null, null, 482000],
    ]],
    ["Employees Copy", [
      ["Employee ID", "Name", "Department", "Salary", "Joining Date"],
      ["EMP-101", "Alice Morgan", "Engineering", 85000, "2022-03-15"],
      ["EMP-102", "Brian Carter", "Engineering", 92000, "2021-07-01"],
      ["EMP-103", "Clara Nguyen", "Sales", 74000, "2023-01-10"],
      ["EMP-104", "David Patel", "Sales", 78000, "2022-11-20"],
      ["EMP-105", "Eva Brooks", "Marketing", 68000, "2024-02-05"],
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
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "Training_Chapter6_V2.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: trainingBuffer,
  });

  // Auto-resolves confident detections straight to /preview (or prompts only if ambiguous)
  await page.waitForFunction(
    () => location.pathname === "/preview" || [...document.querySelectorAll("button")].some(b => b.textContent?.trim() === "Open Original Workbook"),
    { timeout: 30000 },
  );
  if (await page.getByRole("button", { name: "Open Original Workbook", exact: true }).count()) {
    await page.getByRole("button", { name: "Open Original Workbook", exact: true }).click();
  }
  await page.waitForURL("**/preview", { timeout: 30000 });

  // Original Workbook grid shows detected Employees headers and formula bar
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const previewText = await page.locator(".ss-table").innerText();
  assert.match(previewText, /Alice Morgan/);
  assert.match(previewText, /Employee ID/);
  assert.doesNotMatch(previewText, /VLOOKUP Exercise|Total/);

  // Navigate to Smart Cleaning via primary CTA
  await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });

  await page.getByText("Inspect examples & choose fixes",{exact:true}).click();
  await page.getByText(/Identical records/).waitFor({ timeout: 30000 });
  await page.getByLabel("Remove extra copies").check();
  await page.getByLabel("Connect Employees ↔ Directory").check();
  await page.getByRole("button", { name: /Review selection/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve & Clean", exact: true }).click();
  await page.waitForURL("**/cleaned", { timeout: 30000 });
  await page.locator(".wb-cleaned-bar").waitFor({ timeout: 20000 });

  // This copy has different capitalization and spacing. It must remain independent.
  await page.getByRole("link", { name: "Generate Dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard", { timeout: 30000 });
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dashText = await page.locator("main").innerText();
  assert.match(dashText, /5/);
  assert.match(dashText, /Salary|Employees/i);
  assert.match(dashText, /Employees Copy\s+independent/);
  assert.match(dashText, /Average Salary\s+79,400/);
  assert.doesNotMatch(dashText, /Total Employee ID|Total Name|Mean column_/);

  // Navigate to Report & export PDF
  await page.getByRole("link", { name: "Prepare PDF Report", exact: true }).click();
  await page.waitForURL("**/report", { timeout: 30000 });
  await page.locator(".rp-sheet").first().waitFor({ timeout: 20000 });
  const [pdfDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF Report", exact: true }).click(),
  ]);
  const pdfHead = (await readFile(await pdfDl.path())).subarray(0, 4).toString("utf8");
  assert.equal(pdfHead, "%PDF");

  // 2. 16-worksheet stress workbook (verifies compact bottom sheet switcher + Sheets popover + smooth switching)
  const manySheets = Array.from({ length: 16 }, (_, i) => [
    `Region_${String(i + 1).padStart(2, "0")}`,
    [
      ["Order_ID", "Segment", "Amount"],
      [`ORD-${i + 1}-1`, i % 2 === 0 ? "Enterprise" : "SMB", (i + 1) * 1000],
      [`ORD-${i + 1}-2`, "Midmarket", (i + 1) * 500],
    ],
  ]);
  const wideBuffer = xlsx(manySheets);
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "Sixteen_Regions.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: wideBuffer,
  });
  await page.waitForURL("**/preview", { timeout: 45000 });
  await page.locator(".wb-bottom-bar").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Open worksheet list", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitemradio", { name: /Region_16/ }).click();
  await page.getByText(/ORD-16-1/).waitFor({ timeout: 15000 });

  console.log("Intelligent workbook regression (Chapter 6 multi-block + OOXML formulas + duplicate suppression + PDF + 16-sheet switcher) passed.");
}
