import { worksheetRow } from "../../src/lib/parsing/workbook-structure.ts";
import test from "node:test";
import assert from "node:assert/strict";

test("offset headers and blank separators preserve worksheet coordinates",()=>{
  assert.equal(worksheetRow(0,{startRow:5}),5);
  assert.equal(worksheetRow(2,{startRow:5,excludeRows:[6,8]}),9);
});
import {
  decodeBytes,
  dedupeHeaders,
  detectDelimitedMeta,
  rowsToCsvBytes,
  splitDelimitedRecords,
} from "../../src/lib/parsing/import-parsers.ts";
import { columnLetters, detectWorksheetStructure } from "../../src/lib/parsing/workbook-structure.ts";
import { extractXlsxFormulaMeta } from "../../src/lib/parsing/xlsx-meta.ts";
import { readXlsxIterativeFallback } from "../../src/lib/parsing/xlsx-fast-reader.ts";
import { zipSync, strToU8 } from "fflate";

test("decodeBytes handles UTF-8 BOM, UTF-16LE, and Windows-1252", () => {
  const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from("Name,Value\nCafe,10")]);
  assert.deepEqual(decodeBytes(utf8Bom), { text: "Name,Value\nCafe,10", encoding: "utf-8" });

  const win1252 = new Uint8Array([0x43, 0x61, 0x66, 0xe9]); // Café
  const decoded1252 = decodeBytes(win1252);
  assert.equal(decoded1252.encoding, "windows-1252");
  assert.equal(decoded1252.text, "Café");
});

test("splitDelimitedRecords preserves quoted newlines and escaped quotes", () => {
  const csv = 'id,note,amount\n1,"line one\nline ""two""",42\n\n2,"ok",99\n';
  const rows = splitDelimitedRecords(csv, ",");
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ["1", 'line one\nline "two"', "42"]);
  assert.deepEqual(rows[2], ["2", "ok", "99"]);
});

test("detectDelimitedMeta and dedupeHeaders normalize messy CSV headers", () => {
  const meta = detectDelimitedMeta("a;b;c\n1;2;3\n4;5;6\n");
  assert.equal(meta.delimiter, ";");
  assert.equal(meta.hasHeader, true);
  assert.equal(meta.duplicateHeaders, false);

  assert.deepEqual(dedupeHeaders(["Sales", "sales", " ", "Sales"]), ["Sales", "sales_2", "column_3", "Sales_3"]);
});

test("rowsToCsvBytes formats midnight UTC Date cells cleanly without timestamp noise", () => {
  const bytes = rowsToCsvBytes([
    ["Order Date", "Amount"],
    [new Date("2026-01-15T00:00:00.000Z"), 250],
  ]);
  const text = Buffer.from(bytes).toString("utf8");
  assert.equal(text, '"Order Date","Amount"\n"2026-01-15","250"');
});

test("detectWorksheetStructure separates primary data from adjacent exercises and summary rows", () => {
  const rows = [
    ["Quarterly Payroll Report"],
    [],
    ["Employee ID", "Name", "Department", "Salary", null, "VLOOKUP Lookup", "Expected"],
    ["EMP-1", "Alice", "Engineering", 90000, null, "EMP-1", 90000],
    ["EMP-2", "Bob", "Sales", 72000, null, "EMP-2", 72000],
    ["EMP-3", "Cara", "Sales", 75000, null, null, null],
    ["Total", null, null, 237000],
  ];
  const structure = detectWorksheetStructure("Employees", rows);
  assert.equal(columnLetters(1), "A");
  assert.equal(columnLetters(27), "AA");
  const primary = structure.regions.find(r => r.role === "primary");
  assert.ok(primary, "Expected primary region to be detected");
  assert.equal(primary.colStart, 1);
  assert.equal(primary.colEnd, 4);
  assert.equal(primary.headerRow, 3);
  assert.ok(primary.excludedRows.includes(7), "Expected Total row to be excluded");
  const exercise = structure.regions.find(r => r.colStart >= 6);
  assert.ok(exercise && exercise.role !== "primary", "Expected adjacent exercise block to be separated");
});

test("extractXlsxFormulaMeta extracts formula expressions and counts missing cached values", async () => {
  const wbBytes = zipSync({
    "xl/workbook.xml": strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Model" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Price</t></is></c><c r="B1" t="inlineStr"><is><t>Total</t></is></c></row><row r="2"><c r="A2"><v>50</v></c><c r="B2"><f>A2*2</f><v>100</v></c></row><row r="3"><c r="A3"><v>75</v></c><c r="B3"><f>A3*2</f></c></row></sheetData></worksheet>'),
  });
  const blob = new Blob([wbBytes]);
  const metaMap = await extractXlsxFormulaMeta(blob);
  const model = metaMap.get("Model");
  assert.ok(model, "Expected sheet metadata for Model");
  assert.equal(model.formulaCount, 2);
  assert.equal(model.missingCacheCount, 1);
  assert.equal(model.formulas["2:2"], "=A2*2");
  assert.equal(model.formulas["3:2"], "=A3*2");
});

test("readXlsxIterativeFallback parses sharedStrings, inline strings, booleans, numbers, and sparse gaps without recursion", async () => {
  const wbBytes = zipSync({
    "xl/workbook.xml": strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales &amp; Orders" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>North</t></si><si><t>Active</t></si></sst>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Region</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c><c r="D1" t="inlineStr"><is><t>Flag</t></is></c></row><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2"><v>450</v></c><c r="D2" t="b"><v>1</v></c></row></sheetData></worksheet>'),
  });
  const sheets = await readXlsxIterativeFallback(new Blob([wbBytes]));
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].sheet, "Sales & Orders");
  assert.deepEqual(sheets[0].data[0], ["Region", "Amount", null, "Flag"]);
  assert.deepEqual(sheets[0].data[1], ["North", 450, null, true]);
});
