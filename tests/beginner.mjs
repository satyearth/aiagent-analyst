import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const encoder = (value) => strToU8(value);
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const beginner = (name) => name === "home" ? "/workspace" : "/workspace/beginner/" + name;
const missing = (value) => value == null || value === "";
const states = [
  ["home", "Home"], ["projects", "My Projects"], ["upload", "Upload Data"], ["data", "My Data"],
  ["fix", "Fix Problems"], ["insights", "Insights"], ["dashboards", "Dashboards"], ["questions", "Ask Questions"], ["reports", "Reports"],
];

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
    "[Content_Types].xml": encoder(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": encoder(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": encoder(`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": encoder(`<Relationships xmlns="${pkg}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  }));
}

async function screenshots(page, base, state) {
  const output = process.env.BEGINNER_SCREENSHOTS;
  if (!output) return;
  await mkdir(output, { recursive: true });
  for (const layout of [{ name: "desktop", width: 1440, height: 960 }, { name: "tablet", width: 768, height: 1024 }, { name: "mobile", width: 390, height: 844 }]) {
    await page.setViewportSize({ width: layout.width, height: layout.height });
    for (const mode of ["light", "dark"]) {
      await page.evaluate(theme => localStorage.setItem("cleanlytics.workspace.theme", theme), mode);
      for (const [path, heading] of states) {
        await page.goto(base + beginner(path));
        await page.getByRole("heading", { level: 1, name: heading, exact: true }).waitFor();
        await page.locator(".ws-opening").first().waitFor({ state: "hidden" });
        if (state === "populated" && ["insights", "dashboards", "reports"].includes(path)) {
          await page.locator(".bn-metrics").waitFor();
        }
        await page.waitForFunction(() => [...document.querySelectorAll(".bn-page .ws-chart")].every(chart => chart.querySelector("svg")));
        await page.evaluate(() => document.fonts.ready);
        const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, window: innerWidth }));
        assert.ok(width.content <= width.window + 1, JSON.stringify({ state, layout, mode, path, width }));
        await page.screenshot({ path: join(output, state + "-" + layout.name + "-" + mode + "-" + path + ".png"), animations: "disabled" });
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.evaluate(() => localStorage.setItem("cleanlytics.workspace.theme", "light"));
}

async function stageScreenshot(page, name) {
  const output = process.env.BEGINNER_STAGE_SCREENSHOTS || process.env.BEGINNER_SCREENSHOTS;
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "workflow-" + name + ".png"), animations: "disabled" });
  }
}

export async function verifyBeginner(page, base) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(base + "/workspace");
  await page.getByRole("heading", { name: "Start with your data" }).waitFor();
  assert.equal(await page.locator("#workspace-navigation a").count(), 9);
  await screenshots(page, base, "empty");
  await page.goto(base + beginner("upload"));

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
  await page.getByLabel("Data files").setInputFiles({ name: "Sales workbook.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook });
  await page.getByText("Ready to import", { exact: true }).nth(1).waitFor();
  await page.getByText("Empty worksheet", { exact: true }).first().waitFor();
  await page.getByText(/Header detected.*Row 3/).waitFor();
  await page.getByText("Preview and header settings", { exact: true }).first().click();
  await stageScreenshot(page, "sheet-preview");
  await page.reload();
  await page.getByRole("button", { name: "Resume upload", exact: true }).click();
  await page.getByRole("button", { name: "Import 2 tables", exact: true }).click();
  await page.waitForURL("**/beginner/insights");
  await page.getByRole("heading", { name: "We found a few things worth reviewing" }).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Total Revenue USD\s+525/);
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(), /Total Order ID|Total Unit Price/);
  assert.match(await page.locator(".bn-line").filter({ has: page.getByRole("heading", { name: "We found a few things worth reviewing" }) }).innerText(), /original data was kept/);
  await page.getByRole("button", { name: "Check matching records" }).first().click();
  await page.getByText(/4 of 4 records match/).waitFor();
  await page.getByText(/2 of 2 match/).waitFor();
  await stageScreenshot(page, "relationship-preview");
  assert.equal(await page.getByText("Relationship saved in Data Model.").count(), 0);
  await page.getByRole("button", { name: "Review connection" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save relationship" }).click();
  await page.getByText("Relationship saved in Data Model.").waitFor();
  await page.getByRole("button", { name: "Compare records", exact: true }).click();
  await page.getByText("Show related record counts").click();
  assert.match(await page.getByRole("region", { name: "Result table" }).last().innerText(), /East\s+3/);

  await page.getByRole("link", { name: "Review data quality" }).click();
  const duplicate = page.getByRole("checkbox", { name: "Remove extra copies" });
  await duplicate.waitFor();
  assert.equal(await duplicate.isChecked(), false);
  await duplicate.check();
  await page.getByRole("button", { name: "Preview selected fixes" }).click();
  await page.getByText(/4 input records · 3 records after/).waitFor();
  await page.getByRole("button", { name: "Save cleaned version" }).click();
  await stageScreenshot(page, "cleaning-confirmation");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  assert.doesNotMatch(await page.getByLabel("Current dataset").locator("option:checked").innerText(), /Cleaned/);
  await page.getByRole("button", { name: "Save cleaned version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save cleaned version" }).click();
  await page.getByRole("button", { name: "Open previous version" }).waitFor();
  await page.goto(base + beginner("insights"));
  await page.getByText("Total Revenue USD", { exact: true }).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Total Revenue USD\s+500/);
  if (process.env.BEGINNER_STAGE_SCREENSHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    const metrics = page.locator(".bn-metric");
    const [grid, final] = await Promise.all([page.locator(".bn-metrics").boundingBox(), metrics.last().boundingBox()]);
    assert.ok(Math.abs(grid.width - final.width) <= 2, "An unpaired mobile metric should span the grid.");
    await stageScreenshot(page, "mobile-insights");
    await page.setViewportSize({ width: 1440, height: 960 });
  }
  await page.getByText("Chart options and values", { exact: true }).first().click();
  const png = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download chart image", exact: true }).first().click();
  assert.match((await png).suggestedFilename(), /\.png$/);
  await stageScreenshot(page, "chart-options");

  await page.goto(base + beginner("dashboards"));
  await page.getByRole("button", { name: "Create dashboard", exact: true }).click();
  await page.getByText("Dashboard saved.", { exact: true }).waitFor();
  const dashboardPdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download summary PDF", exact: true }).click();
  assert.match((await dashboardPdf).suggestedFilename(), /\.pdf$/);
  await page.goto(base + beginner("questions"));
  await page.getByRole("button", { name: "How many records are there?" }).click();
  await page.getByText("The selected version has 3 records.").waitFor();
  await page.reload();
  await page.getByText("The selected version has 3 records.").waitFor();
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
  await page.goto(base + beginner("reports"));
  await page.getByRole("button", { name: "Create report", exact: true }).click();
  await page.getByText("Report saved.", { exact: true }).waitFor();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  assert.match((await pdf).suggestedFilename(), /\.pdf$/);
  const excel = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Excel", exact: true }).click();
  const excelDownload = await excel;
  const archive = unzipSync(new Uint8Array(await readFile(await excelDownload.path())));
  assert.match(strFromU8(archive["xl/workbook.xml"]), /name="Orders".*name="Customers"/);
  assert.equal((strFromU8(archive["xl/worksheets/sheet1.xml"]).match(/<row\b/g) ?? []).length, 4);

  await page.getByRole("button", { name: "Switch to Advanced mode", exact: true }).click();
  await page.waitForURL("**/workspace/reports");
  await page.locator("#workspace-navigation").getByRole("link", { name: "SQL Studio" }).waitFor();
  await page.getByRole("button", { name: "Switch to Beginner mode", exact: true }).click();
  await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
  assert.match(await page.getByLabel("Current dataset").locator("option:checked").innerText(), /Cleaned/);
  await screenshots(page, base, "populated");
  console.log("Beginner workbook preview, restart recovery, confirmed cleaning and links, analytical totals, dashboard, assistant, PDF, Excel, and mode switch passed.");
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
  await page.getByRole("button", { name: "Import " + sheets.length + " tables", exact: true }).click({ timeout: 45000 });
  await page.waitForURL("**/beginner/insights", { timeout: 90000 });
  for (const [domain] of sheets) {
    const selected = "Domain cases.xlsx · " + domain;
    await page.getByLabel("Current dataset").selectOption({ label: selected });
    await page.getByText(selected + " · Results for the selected version", { exact: true }).waitFor();
    await page.getByText("Goal and field interpretation", { exact: true }).click();
    const suggestion = await page.getByLabel("Data type", { exact: false }).locator("option").first().innerText();
    assert.equal(suggestion, "Automatic · " + (["Unknown", "Ambiguous"].includes(domain) ? "General / Custom" : domain), domain);
    assert.doesNotMatch(await page.locator(".bn-metrics").innerText(), /Total Record ID|Total Unit Price|Total Return Rate/);
  }
  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({ name: "numbers.csv", mimeType: "text/csv", buffer: Buffer.from("100,200\n300,400\n") });
  await page.getByText("2 records · 2 columns", { exact: true }).waitFor();
  await page.getByRole("radio", { name: "Generate a report" }).check();
  await page.getByRole("button", { name: "Import table", exact: true }).click();
  await page.waitForURL("**/beginner/reports");
  await page.getByRole("heading", { level: 1, name: "Reports", exact: true }).waitFor();
  console.log("All domain rules, unknown and ambiguous fallback, non-additive fields, and report routing passed.");
}
