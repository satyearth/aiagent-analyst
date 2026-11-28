import { openDB, type DBSchema } from "idb";

export interface Dataset {
  id: string;
  name: string;
  format: string;
  sheet?: string;
  columns: { name: string; type: string }[];
  rowCount: number;
}
interface Catalog extends DBSchema {
  datasets: { key: string; value: Dataset & { backend: "opfs" | "idb" } };
  originals: { key: string; value: Blob };
  preferences: { key: string; value: string };
}
function openCatalog() {
  return openDB<Catalog>("cleanlytics-data", 1, { upgrade(db) {
    db.createObjectStore("datasets", { keyPath: "id" });
    db.createObjectStore("originals");
    db.createObjectStore("preferences");
  } });
}
let connection: ReturnType<typeof openCatalog> | undefined;
function catalog() {
  return connection ??= openCatalog().catch(error => { connection = undefined; throw error; });
}
async function directory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle("cleanlytics-originals", { create: true });
}
export async function loadCatalog() {
  const db = await catalog();
  const tx = db.transaction(["datasets", "preferences"]);
  const [datasets, active] = await Promise.all([tx.objectStore("datasets").getAll(), tx.objectStore("preferences").get("active")]);
  return { datasets, active };
}
export async function selectDataset(id: string) {
  await (await catalog()).put("preferences", id, "active");
}
export async function saveDataset(data: Dataset, source: Blob) {
  const db = await catalog();
  let dir: FileSystemDirectoryHandle | undefined;
  let backend: "opfs" | "idb" = "idb";
  try {
    dir = await directory();
    const writer = await (await dir.getFileHandle(data.id, { create: true })).createWritable();
    await writer.write(source);
    await writer.close();
    backend = "opfs";
  } catch {
    await dir?.removeEntry(data.id).catch(() => {});
  }
  try {
    const tx = db.transaction(["datasets", "originals", "preferences"], "readwrite");
    await Promise.all([tx.done, tx.objectStore("datasets").add({ ...data, backend }),
      tx.objectStore("preferences").put(data.id, "active"),
      backend === "idb" && tx.objectStore("originals").add(source, data.id)]);
  } catch (error) {
    if (backend === "opfs") await dir?.removeEntry(data.id);
    throw error;
  }
}
export async function original(data: Dataset) {
  const db = await catalog();
  const entry = await db.get("datasets", data.id);
  if (entry?.backend === "opfs") return (await (await directory()).getFileHandle(data.id)).getFile();
  const blob = await db.get("originals", data.id);
  if (!blob) throw new Error("The original file is missing from browser storage.");
  return blob;
}
