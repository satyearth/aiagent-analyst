import { strToU8, zipSync } from "fflate";
import { splitDelimitedRecords } from "@/lib/parsing/import-parsers";
import { inspectUploads } from "@/lib/parsing/file-import";
import { discard } from "@/lib/database/engine";
import { loadCatalog, saveUploadBatch, selectDataset, type Dataset } from "@/lib/storage/catalog";

function xmlEscape(v: string) {
  return v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function colRef(cZero: number, rOne: number) {
  let col = "";
  let n = cZero + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return `${col}${rOne}`;
}

function buildExampleXlsx(sheets: { name: string; rows: (string | number | null)[][] }[]): File {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
  const enc = (s: string) => strToU8(s);

  const entries: Record<string, Uint8Array> = {};
  for (const [i, { rows }] of sheets.entries()) {
    const body = rows.map((row, rIdx) => {
      const cells = row.map((val, cIdx) => {
        if (val === null || val === "") return "";
        const ref = colRef(cIdx, rIdx + 1);
        if (typeof val === "number" && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(String(val))}</t></is></c>`;
      }).join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    }).join("");
    entries[`xl/worksheets/sheet${i + 1}.xml`] = enc(`<worksheet xmlns="${main}"><sheetData>${body}</sheetData></worksheet>`);
  }

  const zipBytes = zipSync({
    ...entries,
    "[Content_Types].xml": enc(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": enc(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": enc(`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${sheets.map(({ name }, i) => `<sheet name="${xmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": enc(`<Relationships xmlns="${pkg}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  });

  return new File([new Uint8Array(zipBytes)], "Sample_Retail_Workbook.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function parseCsvForSheet(text: string): (string | number | null)[][] {
  return splitDelimitedRecords(text, ",").map((row, rowIdx) =>
    row.map(cell => {
      if (rowIdx > 0 && /^-?\d+(?:\.\d+)?$/.test(cell.trim())) {
        const n = Number(cell.trim());
        if (Number.isFinite(n)) return n;
      }
      return cell;
    }),
  );
}

export async function launchGuidedSampleProject(): Promise<Dataset> {
  const catalog = await loadCatalog();
  const existingDemo = catalog.projects.find(p => p.name === "Retail Sales Demo");
  if (existingDemo) {
    const { changeProject, loadCatalog: reload } = await import("@/lib/storage/catalog");
    await changeProject("open", existingDemo.id);
    const reopened = await reload();
    if (reopened.active) return reopened.active;
  }

  const [salesRes, messyRes] = await Promise.all([
    fetch("/samples/retail-sales.csv"),
    fetch("/samples/retail-messy-demo.csv"),
  ]);
  if (!salesRes.ok) throw new Error("Example workbook unavailable.");

  const salesRows = parseCsvForSheet(await salesRes.text());
  const messyRows = messyRes.ok ? parseCsvForSheet(await messyRes.text()) : undefined;

  const productSet = new Set<string>();
  const productCol = salesRows[0]?.findIndex(h => String(h).toLowerCase() === "product") ?? -1;
  const priceCol = salesRows[0]?.findIndex(h => String(h).toLowerCase().includes("price")) ?? -1;
  const productsTable: (string | number | null)[][] = [["Product", "Category", "Unit Price"]];
  if (productCol >= 0) {
    for (const r of salesRows.slice(1)) {
      const name = String(r[productCol] ?? "").trim();
      if (!name || productSet.has(name)) continue;
      productSet.add(name);
      const price = priceCol >= 0 && typeof r[priceCol] === "number" ? r[priceCol] : 25;
      productsTable.push([name, "Office Supplies", price]);
    }
  }

  const exampleXlsx = buildExampleXlsx([
    { name: "Sales", rows: messyRows ?? salesRows },
    ...(productsTable.length > 1 ? [{ name: "Products", rows: productsTable }] : []),
    { name: "Clean Reference", rows: salesRows },
  ]);

  const inspectedTables = await inspectUploads([exampleXlsx], { excelOnly: true });
  const valid = inspectedTables.filter(t => Boolean(t.data) && t.defaultSelected);
  if (!valid.length) throw new Error("Could not prepare the example workbook.");

  try {
    const saved = await saveUploadBatch(
      "Retail Sales Demo",
      valid.map((item, idx) => ({
        dataset: {
          ...item.data!,
          retailDemo: true,
          beginnerGoal: "complete",
          beginnerImportKey: `example:${idx}`,
        },
        file: exampleXlsx,
      })),
    );
    const active = saved.datasets.find(d => d.id === saved.project.active) ?? saved.datasets[0];
    await selectDataset(saved.project.id, active.id);
    return active;
  } catch (err) {
    for (const item of inspectedTables) {
      if (item.data) await discard(item.data.id).catch(() => {});
    }
    throw err;
  }
}
