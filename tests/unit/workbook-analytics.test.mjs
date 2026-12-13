import test from "node:test";
import assert from "node:assert/strict";
import { classifyWorkbookTables } from "../../src/lib/analytics/table-classification.ts";

function fakeDataset(overrides) {
  return {
    format: "xlsx",
    rowCount: overrides.rowCount ?? 100,
    ...overrides,
    columns: overrides.columns.map(name => ({ name, type: "VARCHAR" })),
  };
}

test("equally sized months are candidates, not proven copies",()=>{
  const months=["January","February"].map(name=>fakeDataset({id:name,name,columns:["Order ID","Amount"]}));
  const result=classifyWorkbookTables(months);
  assert.equal(result.usableTables.length,2);
  assert.equal(result.appendCandidates.length,1);
});

test("classifyWorkbookTables excludes duplicate copies and helper exercises from primary analysis", () => {
  const sales = fakeDataset({
    id: "sales-clean",
    name: "Workbook · Sales",
    workbookTableName: "Sales",
    workbookSheetIndex: 0,
    parentId: "sales-raw",
    columns: ["Order ID", "Product", "Qty", "Price"],
    rowCount: 240,
  });
  const duplicateCopy = fakeDataset({
    id: "sales-backup",
    name: "Workbook · Clean Reference",
    workbookTableName: "Clean Reference",
    workbookSheetIndex: 1,
    columns: ["Order ID", "Product", "Qty", "Price"],
    rowCount: 240,
  });
  const exercise = fakeDataset({
    id: "vlookup-ex",
    name: "Workbook · VLOOKUP Practice",
    workbookTableName: "VLOOKUP Practice",
    workbookTableRole: "exercise",
    workbookSheetIndex: 2,
    columns: ["Lookup", "Expected"],
    rowCount: 12,
  });
  const products = fakeDataset({
    id: "products",
    name: "Workbook · Products",
    workbookTableName: "Products",
    workbookSheetIndex: 3,
    columns: ["Product", "Category", "Unit Cost"],
    rowCount: 15,
  });

  const { classifications, usableTables } = classifyWorkbookTables(
    [sales, duplicateCopy, exercise, products],
    [{
      id: "rel-1",
      fromDatasetId: "sales-clean",
      fromColumns: ["Product"],
      toDatasetId: "products",
      toColumns: ["Product"],
      cardinality: "N:1",
      direction: "single",
      active: true,
    }],
  );

  assert.equal(usableTables.some(t => t.id === "sales-clean"), true);
  assert.equal(usableTables.some(t => t.id === "products"), true);
  assert.equal(usableTables.some(t => t.id === "sales-backup"), false);
  assert.equal(usableTables.some(t => t.id === "vlookup-ex"), false);

  const dupInfo = classifications.find(c => c.dataset.id === "sales-backup");
  assert.equal(dupInfo?.role, "duplicate");
  assert.equal(dupInfo?.duplicateOf, "Sales");

  const lookupInfo = classifications.find(c => c.dataset.id === "products");
  assert.equal(lookupInfo?.role, "lookup");
});
