import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { jsPDF } from "jspdf";

function buildOdsFixture() {
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:spreadsheet>
    <table:table table:name="Summary">
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>Region</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>Revenue</text:p></table:table-cell>
      </table:table-row>
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>North</text:p></table:table-cell>
        <table:table-cell office:value-type="float" office:value="450"><text:p>450</text:p></table:table-cell>
      </table:table-row>
    </table:table>
    <table:table table:name="Targets">
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>Region</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>Goal</text:p></table:table-cell>
      </table:table-row>
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>North</text:p></table:table-cell>
        <table:table-cell office:value-type="float" office:value="500"><text:p>500</text:p></table:table-cell>
      </table:table-row>
    </table:table>
  </office:spreadsheet></office:body>
</office:document-content>`;
  return Buffer.from(zipSync({
    mimetype: strToU8("application/vnd.oasis.opendocument.spreadsheet"),
    "content.xml": strToU8(contentXml),
  }));
}

function buildPdfTableFixture() {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFontSize(11);
  const rows = [
    ["Region", "Product", "Sales"],
    ["North", "Notebook", "120"],
    ["South", "Planner", "240"],
  ];
  rows.forEach((cols, r) => {
    const y = 80 + r * 22;
    cols.forEach((val, c) => doc.text(val, 60 + c * 140, y));
  });
  return Buffer.from(doc.output("arraybuffer"));
}

export async function verifyAllImports(page, base, commit) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const openImport = () => page.goto(base + "/workspace/import-data");

  // 1. TSV + Pipe-delimited TXT + JSONL/NDJSON + Duplicate Headers + Latin-1 CSV
  for (const [name, content, expectedCell] of [
    ["items.tsv", Buffer.from("Region\tUnits\nNorth\t12\nSouth\t8\n"), "12"],
    ["pipe.txt", Buffer.from("Region|Units\nEast|20\nWest|15\n"), "20"],
    ["events.jsonl", Buffer.from('{"region":"East","sales":15}\n{"region":"West","sales":25}\n'), "25"],
    ["events.ndjson", Buffer.from('{"region":"Central","sales":35}\n{"region":"North","sales":45}\n'), "35"],
    ["dups.csv", Buffer.from("col,col\nalpha,beta\n"), "beta"],
    ["latin1.csv", Buffer.from("city,qty\nCaf\xe9,9\n", "latin1"), "Café"],
  ]) {
    await openImport();
    await page.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer: content });
    await commit();
    await page.getByRole("cell", { name: expectedCell, exact: true }).waitFor();
    await page.reload();
    await page.getByRole("cell", { name: expectedCell, exact: true }).waitFor();
  }
  console.log("TSV, delimited TXT, JSONL, NDJSON, duplicate headers and Windows-1252 encoding passed");

  // 2. XML with attributes & nested tags
  await openImport();
  const xml = `<orders><order id="101"><region>North</region><sales>99</sales></order><order id="102"><region>South</region><sales>55</sales></order></orders>`;
  await page.locator("input[type=file]").setInputFiles({ name: "orders.xml", mimeType: "application/xml", buffer: Buffer.from(xml) });
  await commit();
  await page.getByRole("cell", { name: "101", exact: true }).waitFor();
  await page.getByRole("cell", { name: "99", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("cell", { name: "99", exact: true }).waitFor();
  console.log("XML table import with attributes and reload persistence passed");

  // 3. ODS multi-worksheet selection & reload persistence
  await openImport();
  await page.locator("input[type=file]").setInputFiles({ name: "plan.ods", mimeType: "application/vnd.oasis.opendocument.spreadsheet", buffer: buildOdsFixture() });
  await page.getByLabel("Worksheet").selectOption("Targets");
  await commit();
  await page.getByRole("cell", { name: "500", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("cell", { name: "500", exact: true }).waitFor();
  console.log("ODS worksheet selection and reload persistence passed");

  // 4. Digitally generated PDF table extraction via self-hosted pdfjs worker
  await openImport();
  await page.locator("input[type=file]").setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: buildPdfTableFixture() });
  await commit();
  await page.getByRole("cell", { name: "Notebook", exact: true }).waitFor();
  await page.getByRole("cell", { name: "240", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("cell", { name: "Notebook", exact: true }).waitFor();
  console.log("PDF table extraction and reload persistence passed");

  // 5. Copy & Paste Data
  await openImport();
  await page.getByRole("tab", { name: "Paste Data" }).click();
  await page.getByLabel("Dataset name").fill("Pasted Sheet");
  await page.getByLabel("Paste tabular data").fill("Item\tQty\nMarker\t44\nClip\t88\n");
  await button("Preview pasted data").click();
  await commit();
  await page.getByRole("cell", { name: "Marker", exact: true }).waitFor();
  console.log("Copy & Paste Data import passed");

  // 6. Create Blank Table
  await openImport();
  await page.getByRole("tab", { name: "Blank Table" }).click();
  await page.getByLabel("Table name").fill("Starter Budget");
  await page.getByLabel("Row 1 Col 1").fill("Cloud");
  await page.getByLabel("Row 1 Col 3").fill("120");
  await button("Create & preview table").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "Cloud", exact: true }).waitFor();
  console.log("Blank Table creation passed");

  // 7. Sample Datasets gallery (10 domains)
  await openImport();
  await page.getByRole("tab", { name: /Sample Datasets/ }).click();
  await button("Finance").click();
  await page.locator("article", { hasText: "Corporate Expense Ledger" }).getByRole("button", { name: "Import sample", exact: true }).click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "FIN-101", exact: true }).first().waitFor();
  console.log("Sample Datasets gallery category filter and one-click import passed");

  // 8. Multi-file import
  await openImport();
  await page.locator("input[type=file]").setInputFiles([
    { name: "m1.csv", mimeType: "text/csv", buffer: Buffer.from("k,v\nA,10\n") },
    { name: "m2.csv", mimeType: "text/csv", buffer: Buffer.from("k,t\nA,99\n") },
  ]);
  await button("Import 2 files").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "99", exact: true }).waitFor();
  console.log("Multi-file batch import passed");

  // 9. Combine Datasets (Join & Append)
  await openImport();
  await page.getByRole("tab", { name: "Combine Datasets" }).click();
  await page.getByLabel("Operation").selectOption("inner");
  await page.getByLabel("First dataset").selectOption({ label: "m1.csv" });
  await page.getByLabel("Second dataset").selectOption({ label: "m2.csv" });
  await button("Preview combined").click();
  await page.getByRole("cell", { name: "10", exact: true }).waitFor();
  await button("Save combined dataset").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "10", exact: true }).waitFor();
  await page.getByRole("cell", { name: "99", exact: true }).waitFor();
  console.log("Combine Datasets inner join passed");

  // 10. Nested JSON flattening (stringify + expand) & ZIP archive import & Duplicate fingerprint & Template & Replace Source
  await openImport();
  const nestedJson = JSON.stringify([
    { id: 1, customer: { name: "Ada", city: "NYC" }, tags: ["vip", "retail"] },
    { id: 2, customer: { name: "Bea", city: "SF" }, tags: ["smb"] },
  ]);
  await page.locator("input[type=file]").setInputFiles({ name: "nested.json", mimeType: "application/json", buffer: Buffer.from(nestedJson) });
  await page.getByText(/Advanced import options/).click();
  await page.getByLabel("Nested JSON arrays").selectOption("expand");
  await button("Re-detect with options").click();
  await page.getByText(/3 rows × 4 columns/).waitFor();
  await page.getByLabel("Import template name").fill("ExpandJSON");
  await button("Save template").click();
  await page.getByText(/Saved import template/).waitFor();
  await commit();
  await page.getByRole("cell", { name: "vip", exact: true }).waitFor();
  await page.getByRole("cell", { name: "retail", exact: true }).waitFor();

  // Duplicate file fingerprint detection + Replace source
  await openImport();
  await page.locator("input[type=file]").setInputFiles({ name: "nested_copy.json", mimeType: "application/json", buffer: Buffer.from(nestedJson) });
  await page.getByText(/Duplicate file fingerprint detected/).waitFor();
  await button("Replace existing").click();
  await page.getByText(/Schema check:/).waitFor();
  await button("Confirm source replacement").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "Ada", exact: true }).first().waitFor();

  // ZIP archive import containing two datasets
  const zipBuf = Buffer.from(zipSync({
    "folder/z1.csv": strToU8("k,v\nZ1,100\n"),
    "folder/z2.tsv": strToU8("k\tw\nZ2\t200\n"),
  }));
  await openImport();
  await page.locator("input[type=file]").setInputFiles({ name: "bundle.zip", mimeType: "application/zip", buffer: zipBuf });
  await button("Import 2 files").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "200", exact: true }).waitFor();

  // Multi-Table Retail Project one-click import
  await openImport();
  await page.getByRole("tab", { name: /Sample Datasets/ }).click();
  await button("Import multi-table retail project").click();
  await page.waitForURL("**/data-preview");
  await page.getByRole("cell", { name: "PRD-01", exact: true }).waitFor();
  console.log("Nested JSON expand, template, fingerprint duplicate, replace source, ZIP archive and multi-table retail project passed");

  // 11. Malicious XML (XXE DOCTYPE), malformed XML, corrupt ODS, PDF without tables
  for (const [name, buf] of [
    ["xxe.xml", Buffer.from('<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]><r><row><a>1</a></row></r>')],
    ["bad.xml", Buffer.from("<r><unclosed>")],
    ["bad.ods", Buffer.from("not-a-zip")],
    ["empty.pdf", Buffer.from((await readFile(new URL("./fixtures/sales.parquet", import.meta.url))).toString())],
  ]) {
    await openImport();
    await page.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer: buf });
    await page.locator("main [role=alert]").waitFor();
  }
  console.log("Malicious XML DOCTYPE/XXE, malformed XML, corrupt ODS and invalid PDF rejection passed");

  // 11. Mobile responsive & dark theme check on Import Data
  await page.setViewportSize({ width: 375, height: 780 });
  await openImport();
  await page.getByRole("button", { name: "Dark theme" }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "true");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log("Mobile responsive dark-mode Import Data passed");
}
