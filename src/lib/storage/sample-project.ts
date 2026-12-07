import { emptyBook, loadCatalog, saveDataset, selectDataset, changeProject, type Dataset } from "@/lib/storage/catalog";
import { identifier } from "@/lib/database/engine";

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

  const { inspect } = await import("@/lib/database/engine");
  if (messyFile) {
    const messyInspected = await inspect(messyFile);
    await saveDataset(catalog.project.id, { ...messyInspected, retailDemo: true }, messyFile);
  }
  const inspected = await inspect(file);
  const savedQuery = {
    id: crypto.randomUUID(),
    name: "Revenue by region & product",
    sql: `SELECT ${identifier("Region")}, ${identifier("Product")}, SUM(${identifier("Revenue")}) AS revenue FROM dataset GROUP BY ${identifier("Region")}, ${identifier("Product")} ORDER BY revenue DESC LIMIT 50`,
  };
  const enriched: Dataset = {
    ...inspected,
    retailDemo: true,
    queries: { ...emptyBook, saved: [savedQuery] },
  };
  await saveDataset(catalog.project.id, enriched, file);
  await selectDataset(catalog.project.id, enriched.id);
  return enriched;
}
