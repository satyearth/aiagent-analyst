import { emptyBook, loadCatalog, saveDataset, selectDataset, changeProject, type Dataset } from "./catalog";
import { retailBoard } from "./boards";
import { capture, freshReport } from "./reports";
import { identifier } from "./engine";

export async function launchGuidedSampleProject(): Promise<Dataset> {
  const [res, messyRes] = await Promise.all([
    fetch("/samples/retail-sales.csv"),
    fetch("/samples/retail-messy-demo.csv"),
  ]);
  if (!res.ok) throw new Error("Sample dataset unavailable.");
  const file = new File([await res.blob()], "Sample retail sales.csv", { type: "text/csv" });
  const messyFile = messyRes.ok ? new File([await messyRes.blob()], "Raw retail transactions (messy).csv", { type: "text/csv" }) : null;

  let catalog = await loadCatalog();
  const existingDemo = catalog.projects.find(p => p.name === "Retail Sales Demo");
  if (existingDemo) {
    await changeProject("open", existingDemo.id);
    catalog = await loadCatalog();
    if (catalog.active) return catalog.active;
  } else {
    await changeProject("create", catalog.project.id, "Retail Sales Demo");
    catalog = await loadCatalog();
  }

  const { inspect } = await import("./engine");
  if (messyFile) {
    const messyInspected = await inspect(messyFile);
    await saveDataset(catalog.project.id, { ...messyInspected, retailDemo: true }, messyFile);
  }
  const inspected = await inspect(file);
  const boards = [retailBoard(inspected, false), retailBoard(inspected, true)];
  const savedQuery = {
    id: crypto.randomUUID(),
    name: "Revenue by region & product",
    sql: `SELECT ${identifier("Region")}, ${identifier("Product")}, SUM(${identifier("Revenue")}) AS revenue FROM dataset GROUP BY ${identifier("Region")}, ${identifier("Product")} ORDER BY revenue DESC LIMIT 50`,
  };
  const enriched: Dataset = {
    ...inspected,
    retailDemo: true,
    boards: { active: boards[0].id, items: boards },
    queries: { ...emptyBook, saved: [savedQuery] },
  };
  await saveDataset(catalog.project.id, enriched, file);
  await selectDataset(catalog.project.id, enriched.id);

  // Build a real computed sample report using DuckDB-Wasm results.
  const ac = new AbortController();
  const [summary, kpi, chart, findings] = await Promise.all([
    capture(enriched, [enriched], "Dataset summary", ac.signal),
    capture(enriched, [enriched], "KPI", ac.signal),
    capture(enriched, [enriched], "Recommended chart", ac.signal),
    capture(enriched, [enriched], "Analytical findings", ac.signal),
  ]);
  const sampleReport = {
    ...freshReport(enriched),
    title: "Retail Executive Summary",
    description: "Guided end-to-end sample report computed locally via DuckDB-Wasm.",
    layout: "columns" as const,
    sections: [summary, kpi, chart, findings],
  };
  const { editDataset } = await import("./catalog");
  const updated = await editDataset(enriched.id, () => ({ reports: [sampleReport] }));
  return updated;
}
