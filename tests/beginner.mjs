import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const encoder = (value) => strToU8(value);
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const beginner = (name) => name === "home" ? "/workspace" : "/workspace/beginner/" + name;
const missing = (value) => value == null || value === "";

function xlsx(sheets) {
  const entries = {};
  for (const [i, [, rows]] of sheets.entries()) {
    const xml = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, column) => {
      if (missing(value)) return "";
      const address = String.fromCharCode(65 + column) + (rowIndex + 1);
      return typeof value === "number" ? `<c r="${address}"><v>${value}</v></c>`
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

export async function verifyBeginner(page, base) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(base + "/workspace");
  await page.getByRole("heading", { name: "Start with your data" }).waitFor();
  assert.equal(await page.locator(".ws-side nav a").count(), 5);

  await page.goto(base + beginner("upload"));
  await page.getByRole("heading", { level: 1, name: "What would you like to analyze?", exact: true }).waitFor();

  const workbook = xlsx([
    ["Orders", [
      ["Order export"], [],
      ["Order ID", "Customer ID", "Order Date", "Product", "Status", "Revenue USD", "Unit Price"],
      [1001, 2, "2026-01-05", "Widget", " Open ", 125, 25],
      [1002, 1, "2026-02-04", "Widget", "Closed", 350, 70],
      [1003, 1, "2026-02-05", "Gadget", "Closed", 25, 25],
      [1003, 1, "2026-02-05", "Gadget", "Closed", 25, 25],
    ]],
    ["Customers", [["Customer ID", "Customer Name", "Region"], [1, "Riverview", "East"], [2, "Birch", "West"]]],
    ["Empty", []],
  ]);

  await page.getByLabel("Data files").setInputFiles({
    name: "Sales workbook.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbook,
  });
  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor();
  await page.getByText(/Primary table/).first().waitFor();
  await page.getByText("Preview data and headers", { exact: true }).first().click();
  await page.getByRole("spinbutton", { name: "Header row" }).first().waitFor();

  // Reload recovery preserves uploaded workbook draft cleanly
  await page.reload();
  await page.getByRole("button", { name: "Resume analysis", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // Screen 3 — Review Improvements
  await page.getByRole("heading", { level: 1, name: "Review improvements", exact: true }).waitFor();
  await page.getByText(/Orders: 1 duplicate row/).waitFor();
  await page.getByText(/Connect Orders ↔ Customers/).waitFor();
  await page.getByRole("button", { name: "Continue without changes", exact: true }).click();

  // Screen 4 — Results (unmodified source: 4 records, Revenue USD 525)
  await page.waitForURL("**/beginner/insights");
  await page.locator(".bn-metrics").waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Total Revenue USD\s+525/);
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(), /Total Order ID|Total Unit Price/);

  // Confirmed cleaning in standalone Fix Problems route keeps original & creates 3-row cleaned copy (Revenue USD 500)
  await page.getByRole("link", { name: "Review data quality" }).click();
  const duplicate = page.getByRole("checkbox", { name: "Remove extra copies" });
  await duplicate.waitFor();
  assert.equal(await duplicate.isChecked(), false);
  await duplicate.check();
  await page.getByRole("button", { name: "Preview selected fixes" }).click();
  await page.getByText(/4 input records · 3 records after/).waitFor();
  await page.getByRole("button", { name: "Save cleaned version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Save cleaned version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save cleaned version" }).click();
  await page.getByRole("button", { name: "Open previous version" }).waitFor();

  await page.goto(base + beginner("insights"));
  await page.getByText("Total Revenue USD", { exact: true }).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Total Revenue USD\s+500/);

  // Chart image download
  await page.getByText("Customize & view values", { exact: true }).first().click();
  const [pngDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download image", exact: true }).first().click(),
  ]);
  assert.match(pngDownload.suggestedFilename(), /\.png$/);

  // Dashboard tab + save + PDF
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Create dashboard", exact: true }).click();
  await page.getByText("Dashboard saved.", { exact: true }).waitFor();
  const [dashboardPdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download summary PDF", exact: true }).click(),
  ]);
  assert.match(dashboardPdf.suggestedFilename(), /\.pdf$/);

  // Ask Questions persistence
  await page.goto(base + beginner("questions"));
  await page.getByRole("button", { name: "How many records are there?", exact: true }).click();
  await page.getByText("The selected table has 3 records.").waitFor();
  await page.reload();
  await page.getByText("The selected table has 3 records.").waitFor();
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("What were my total sales?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/Total Revenue USD is 500\./).waitFor();
  await question.fill("Which product performed best?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/Widget leads at 475/).waitFor();
  await question.fill("Create a chart of monthly sales");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/Total Revenue USD by month/).waitFor();

  // Report tab + PDF + multi-sheet Excel export
  await page.goto(base + beginner("reports"));
  await page.getByRole("button", { name: "Create report", exact: true }).click();
  await page.getByText("Report saved.", { exact: true }).waitFor();
  const [pdfDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF", exact: true }).first().click(),
  ]);
  assert.match(pdfDownload.suggestedFilename(), /\.pdf$/);
  const [excelDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await excelDownload.path())));
  assert.match(strFromU8(archive["xl/workbook.xml"]), /name="Orders".*name="Customers"/);
  assert.equal((strFromU8(archive["xl/worksheets/sheet1.xml"]).match(/<row\b/g) ?? []).length, 4);

  // Mode switch back & forth
  await page.getByRole("button", { name: "Switch to Advanced mode", exact: true }).click();
  await page.waitForURL("**/workspace/reports");
  await page.locator("#workspace-navigation").getByRole("link", { name: "SQL Studio" }).waitFor();
  await page.getByRole("button", { name: "Switch to Beginner mode", exact: true }).click();
  await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
  console.log("Beginner 4-screen workflow, reload recovery, confirmed cleaning and links, totals, dashboard, assistant, PDF, Excel, and mode switch passed.");
}

export async function verifyBeginnerDomains(page, base) {
  const fixtures = {
    Sales: ["Sales Rep", "Lead", "Quota"],
    Retail: ["Store", "SKU", "Receipt"],
    Finance: ["Cash Flow", "Fiscal", "Forecast"],
    Accounting: ["Ledger", "Debit", "Credit"],
    HR: ["Employee", "Salary", "Tenure"],
    Education: ["Student", "Course", "Grade"],
    Marketing: ["Campaign", "Impressions", "Ad Spend"],
    "E-commerce": ["Cart", "Checkout", "Refund"],
    Inventory: ["Stock", "On Hand", "Reorder"],
    "Supply Chain": ["Supplier", "Purchase Order", "Lead Time"],
    Healthcare: ["Patient", "Diagnosis", "Clinic"],
    "Customer Management": ["Customer", "Churn", "Retention"],
    "Personal Finance": ["Monthly Budget", "Household", "Spending"],
    Banking: ["Deposit", "Loan", "Account Balance"],
    "Real Estate": ["Property", "Listing", "Square Feet"],
    "Project Management": ["Milestone", "Assignee", "Sprint"],
    Manufacturing: ["Production", "Batch", "Machine"],
    Restaurant: ["Menu Item", "Table Number", "Food Cost"],
    Hotel: ["Guest", "Room", "Check In"],
    Agriculture: ["Crop", "Harvest", "Hectares"],
    Logistics: ["Carrier", "Route", "Freight"],
    "Social Media": ["Followers", "Shares", "Engagement"],
    Survey: ["Respondent", "Survey", "Rating"],
    Insurance: ["Claim", "Premium", "Deductible"],
    Investment: ["Ticker", "Portfolio", "Dividend"],
    Sports: ["Team", "Player", "Match"],
    Freelancing: ["Billable", "Hourly Rate", "Invoice"],
    NGO: ["Donor", "Beneficiary", "Volunteer"],
    "Event Management": ["Event", "Venue", "Registration"],
    Unknown: ["Signal", "Level", "Measure"],
    Ambiguous: ["Lead", "Deal", "Ledger", "Debit"],
  };
  const sheets = Object.entries(fixtures).map(([domain, fields]) => [domain, [
    [...fields, "Record ID", "Unit Price", "Return Rate"],
    [...fields.map((_, index) => index + 1), 10001, 29, 0.15],
    [...fields.map((_, index) => index + 2), 10002, 34, 0.18],
  ]]);
  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({ name: "Domain cases.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: xlsx(sheets) });
  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor({ timeout: 45000 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // Clean tables with no quality issues skip straight or go through Review
  const reviewOrResults = await Promise.race([
    page.waitForURL("**/beginner/insights", { timeout: 60000 }).then(() => "results"),
    page.getByRole("heading", { level: 1, name: "Review improvements", exact: true }).waitFor({ timeout: 60000 }).then(() => "review"),
  ]);
  if (reviewOrResults === "review") {
    await page.getByRole("button", { name: "Continue without changes", exact: true }).click();
    await page.waitForURL("**/beginner/insights", { timeout: 60000 });
  }
  await page.locator(".bn-metrics").waitFor();
  for (const [domain] of sheets) {
    const tab = page.getByRole("tab", { name: new RegExp(`^${domain}\\s+\\d+$`) });
    await tab.click();
    await page.getByRole("tab", { name: new RegExp(`^${domain}\\s+\\d+$`), selected: true }).waitFor();
    const expectedDomain = ["Unknown", "Ambiguous"].includes(domain) ? "General / Custom" : domain;
    await page.getByText(`Detected subject area: ${expectedDomain}`).waitFor({ state: "attached" });
    const details = page.locator("details", { hasText: "How figures were calculated & limitations" });
    if (!(await details.evaluate(el => el instanceof HTMLDetailsElement && el.open))) {
      await details.locator("summary").click();
    }
    await page.getByText(`Detected subject area: ${expectedDomain}`).waitFor();
    assert.doesNotMatch(await page.locator(".bn-metrics").innerText(), /Total Record ID|Total Unit Price|Total Return Rate/);
  }
  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({ name: "numbers.csv", mimeType: "text/csv", buffer: Buffer.from("100,200\n300,400\n") });
  await page.getByText(/2 records · 2 columns/).waitFor();
  await page.getByRole("radio", { name: "Create a report" }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL("**/beginner/reports");
  await page.getByRole("heading", { level: 1, name: "Your Results", exact: true }).waitFor();
  console.log("All domain rules, unknown and ambiguous fallback, non-additive fields, and report routing passed.");
}
