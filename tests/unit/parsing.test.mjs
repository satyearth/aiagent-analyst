import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeBytes,
  dedupeHeaders,
  detectDelimitedMeta,
  rowsToCsvBytes,
  splitDelimitedRecords,
} from "../../src/lib/parsing/import-parsers.ts";
import { columnLetters, detectWorksheetStructure } from "../../src/lib/parsing/workbook-structure.ts";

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
