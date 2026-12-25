import {bindCancellation} from "./cancellation";
import type { BrandTheme, Report } from "@/lib/exports/report-model";
import type {
  CleaningRecipe,
  DataModel,
  ImportHistoryEntry,
  ImportTemplate,
  PipelineDefinition,
  PipelineStep,
  ProfileSnapshot,
  QualityRule,
} from "@/types/data";
import { openDB, type DBSchema } from "idb";

export interface LegacyBoards {
  active: string;
  items: Record<string, unknown>[];
  brandKits?: BrandTheme[];
  draft?: Record<string, unknown>;
}
export const noBoards: LegacyBoards = { active: "", items: [] };
type Versions = Map<string, { before: string; after: string }>;

export interface Dataset {
  id: string;
  name: string;
  format: string;
  projectId?: string;
  storageKey?: string;
  backend?: "opfs" | "idb";
  bytes?: number;
  queries?: QueryBook;
  reports?: Report[];
  conversation?: Record<string, unknown>[];
  boards?: LegacyBoards;
  retailDemo?: boolean;
  parentId?: string;
  rootOriginalId?: string;
  isDerived?: boolean;
  dependsOn?: string[];
  pipelineId?: string;
  fingerprint?: string;
  workbookName?: string;
  workbookHeaderRow?: number;
  workbookSheetIndex?: number;
  workbookRange?: string;
  workbookTableName?: string;
  workbookTableRole?: import("@/lib/parsing/workbook-structure").DetectedRegionRole;
  workbookSummaryNote?: string;
  workbookFormulas?: Record<string, string>;
  workbookFormulaCount?: number;
  workbookMissingCacheCount?: number;
  workbookTotalSheets?: number;
  workbookImportOptions?: {
    headerRow?: number;
    startRow?: number;
    maxRows?: number;
    colStart?: number;
    colEnd?: number;
    headerOverride?: string[];
    excludeRows?: number[];
  };
  beginnerGoal?: import("@/lib/analytics/semantic-analysis").BeginnerGoal;
  beginnerDomain?: string;
  beginnerImportKey?: string;
  beginnerQuestions?: unknown[];
  beginnerDashboard?: {
    filters?: { tableId?: string; dateFrom?: string; dateTo?: string; categoryValue?: string; dimension?: string; values?: string[]; combine?: boolean };
    hiddenCharts?: string[];
    chartOrder?: string[];
    chartStyles?: Record<string, { kind: string; color: string }>;
  };
  qualityRules?: QualityRule[];
  cachedProfile?: ProfileSnapshot;
  businessAnalyses?: unknown[];
  studioSource?: { active: string; sql: string; dependencies: { id: string; version?: string }[]; views?: unknown[]; bound?: (string | number | boolean | null)[] };
  techniqueAnalyses?: unknown[];
  transformStep?: PipelineStep;
  step?: { label: string; affected: number; at: number };
  sheet?: string;
  description?: string;
  columns: { name: string; type: string }[];
  rowCount: number;
}
export interface SavedQuery {
  id: string; name: string; sql: string;
  description?: string; tags?: string[]; folder?: string; favorite?: boolean;
  versions?: { sql: string; at: number }[]; dependencies?: { id: string; version?: string }[];
  parameters?: Record<string, unknown>;
}
export interface StudioHistory { id: string; sql: string; at: number; elapsed: number; status: "success" | "failure" | "cancelled" }
export interface QueryBook { saved: SavedQuery[]; history: string[]; studioHistory?: StudioHistory[]; session?: Record<string, unknown>; studioViews?: unknown[]; learning?: string[] }
export const emptyBook: QueryBook = { saved: [], history: [] };
export interface Project {
  id: string;
  name: string;
  opened: number;
  active?: string;
  retailDemo?: boolean;
  importHistory?: ImportHistoryEntry[];
  importTemplates?: ImportTemplate[];
  cleaningRecipes?: CleaningRecipe[];
  pipelines?: PipelineDefinition[];
  model?: DataModel;
  visualizations?: Record<string, unknown>;
  assistantConversations?: { datasetId: string; [key: string]: unknown }[];
  assistantActiveThreads?: Record<string, string>;
  assistantPreferences?: Record<string, unknown>;
  reportBrandKits?: BrandTheme[];
  reportDrafts?: Record<string, Report>;
}
const home = "local-workspace";
export interface BeginnerUploadDraft {
  files: { id: string; file: File }[];
  headers: Record<string, number>;
  excluded: string[];
  included?: string[];
  goal: import("@/lib/analytics/semantic-analysis").BeginnerGoal;
  stage?: "upload" | "understand" | "review";
  savedIds?: Record<string, string>;
}
interface Catalog extends DBSchema {
  datasets: { key: string; value: Dataset & { backend: "opfs" | "idb" } };
  projects: { key: string; value: Project };
  garbage: { key: string; value: string };
  originals: { key: string; value: Blob };
  preferences: { key: string; value: string };
  beginnerUploads: { key: string; value: BeginnerUploadDraft };
}
function remapStep(step: PipelineStep, ids: Map<string, string>): PipelineStep {
  function mappedParams(params: Record<string, unknown>, depth = 0): Record<string, unknown> {
    if (depth > 16) throw new Error("Pipeline nesting exceeds supported depth.");
    const next: Record<string, unknown> = { ...params };
    if (Array.isArray(next.sources)) {
      next.sources = next.sources.flatMap((id) => {
        const key = String(id);
        return ids.has(key) ? [ids.get(key)!] : [];
      });
    }
    if (next.mapping && typeof next.mapping === "object" && !Array.isArray(next.mapping)) {
      next.mapping = Object.fromEntries(
        Object.entries(next.mapping).flatMap(([id, m]) => (ids.has(id) ? [[ids.get(id)!, m]] : [])),
      );
    }
    if (Array.isArray(next.steps)) {
      next.steps = next.steps.map((s) =>
        s && typeof s === "object" && !Array.isArray(s)
          ? mappedParams(s as Record<string, unknown>, depth + 1)
          : s,
      );
    }
    return next;
  }
  return {
    ...step,
    datasetId: ids.get(step.datasetId) ?? step.datasetId,
    dependsOn: step.dependsOn?.flatMap((k) => ids.get(k) ?? []),
    params: mappedParams(step.params),
  };
}
function remapDeps(deps: { id: string; version?: string }[] | undefined, ids: Map<string, string>, versions: Versions) {
  return deps?.map(dep => ({ id: ids.get(dep.id) ?? dep.id, version: versions.get(dep.id)?.after ?? dep.version }));
}
function remapDataset(d: Dataset, ids: Map<string, string>, versions: Versions, _projectId: string) {
  void _projectId;
  const boards = d.boards && {
    ...d.boards,
    items: d.boards.items.map(board => ({
      ...board,
      sourceDeps: Array.isArray(board.sourceDeps)
        ? board.sourceDeps.flatMap((dep: unknown) => {
            if (!dep || typeof dep !== "object") return [];
            const { datasetId, version } = dep as { datasetId?: unknown; version?: unknown };
            if (typeof datasetId !== "string") return [];
            return [{
              datasetId: ids.get(datasetId) ?? datasetId,
              version: versions.get(datasetId)?.after ?? (typeof version === "string" ? version : ""),
            }];
          })
        : undefined,
    })),
  };
  const queries = d.queries && { ...d.queries, saved: d.queries.saved.map(q => ({ ...q, dependencies: remapDeps(q.dependencies, ids, versions) })) };
  const studioSource = d.studioSource && {
    ...d.studioSource,
    active: ids.get(d.studioSource.active) ?? d.studioSource.active,
    dependencies: remapDeps(d.studioSource.dependencies, ids, versions) ?? [],
  };
  const reports = d.reports?.map(rep => ({
    ...rep,
    sourceDeps: rep.sourceDeps?.map(dep => ({ datasetId: ids.get(dep.datasetId) ?? dep.datasetId, version: versions.get(dep.datasetId)?.after ?? dep.version })),
  }));
  return {
    boards,
    reports,
    queries,
    studioSource,
    parentId: d.parentId && ids.get(d.parentId),
    rootOriginalId: d.rootOriginalId && ids.get(d.rootOriginalId),
    dependsOn: d.dependsOn?.flatMap(k => ids.get(k) ?? []),
    transformStep: d.transformStep && remapStep(d.transformStep, ids),
  };
}
function remapProject(p: Project, ids: Map<string, string>, versions: Versions): Partial<Project> {
  const mapKeys = <T,>(obj: Record<string, T>) => Object.fromEntries(Object.entries(obj).flatMap(([k, v]) => ids.has(k) ? [[ids.get(k)!, v]] : []));
  const model = p.model;
  return {
    importTemplates: p.importTemplates,
    cleaningRecipes: p.cleaningRecipes,
    visualizations: p.visualizations,
    assistantConversations: p.assistantConversations?.flatMap(t => ids.has(t.datasetId) ? [{ ...t, datasetId: ids.get(t.datasetId)! }] : []),
    assistantActiveThreads: p.assistantActiveThreads && mapKeys(p.assistantActiveThreads),
    assistantPreferences: p.assistantPreferences,
    reportBrandKits: p.reportBrandKits,
    reportDrafts: p.reportDrafts && Object.fromEntries(Object.entries(p.reportDrafts).flatMap(([k, rep]) => ids.has(k) ? [[ids.get(k)!, { ...rep, sourceDeps: rep.sourceDeps?.map(dep => ({ datasetId: ids.get(dep.datasetId) ?? dep.datasetId, version: versions.get(dep.datasetId)?.after ?? dep.version })) }]] : [])),
    importHistory: p.importHistory?.flatMap(h => ids.has(h.datasetId) ? [{ ...h, datasetId: ids.get(h.datasetId)! }] : []),
    pipelines: p.pipelines?.map(r => ({ ...r, rootDatasetIds: r.rootDatasetIds.flatMap(k => ids.get(k) ?? []), targetDatasetId: ids.get(r.targetDatasetId) ?? "", steps: r.steps.map(s => remapStep(s, ids)) })),
    model: model && {
      positions: mapKeys(model.positions),
      roles: mapKeys(model.roles),
      relationships: model.relationships.flatMap(r => ids.has(r.fromDatasetId) && ids.has(r.toDatasetId) ? [{ ...r, fromDatasetId: ids.get(r.fromDatasetId)!, toDatasetId: ids.get(r.toDatasetId)! }] : []),
      measures: model.measures.flatMap(m => ids.has(m.datasetId) ? [{ ...m, datasetId: ids.get(m.datasetId)! }] : []),
    },
  };
}
function openCatalog() {
  return openDB<Catalog>("cleanlytics-data", 4, {
    async upgrade(db, old, _version, tx) {
      if (old < 1) {
        db.createObjectStore("datasets", { keyPath: "id" });
        db.createObjectStore("originals");
        db.createObjectStore("preferences");
      }
      if (old < 2) {
        const projects = db.createObjectStore("projects", { keyPath: "id" });
        db.createObjectStore("garbage");
        const active = await tx.objectStore("preferences").get("active");
        await projects.add({ id: home, name: "My workspace", opened: Date.now(), active });
        await tx.objectStore("preferences").put(home, "project");
      }
      if (old < 4) db.createObjectStore("beginnerUploads");
    },
    blocking() {
      const prev = connection;
      connection = undefined;
      void prev?.then((db) => db.close()).catch(() => {});
    },
    terminated() {
      connection = undefined;
    },
  });
}
let connection: ReturnType<typeof openCatalog> | undefined;
export function catalog() {
  return connection ??= openCatalog().catch(error => { connection = undefined; throw error; });
}
export async function readBeginnerUpload(projectId: string) {
  return (await catalog()).get("beginnerUploads", projectId);
}
export async function writeBeginnerUpload(projectId: string, draft?: BeginnerUploadDraft) {
  const db = await catalog();
  const tx = db.transaction(["projects", "beginnerUploads"], "readwrite");
  if (!await tx.objectStore("projects").get(projectId)) throw new Error("The project is no longer available.");
  const store = tx.objectStore("beginnerUploads");
  if (draft) await store.put(draft, projectId);
  else await store.delete(projectId);
  await tx.done;
}
async function directory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle("cleanlytics-originals", { create: true });
}
export async function loadCatalog() {
  const db = await catalog();
  const tx = db.transaction(["datasets", "projects", "preferences"]);
  let projects = (await tx.objectStore("projects").getAll()).sort((a, b) => b.opened - a.opened);
  const current = await tx.objectStore("preferences").get("project");
  let project = projects.find((p) => p.id === current) ?? projects[0];
  const allDatasets = await tx.objectStore("datasets").getAll();
  await tx.done;
  if (!project) {
    const wtx = db.transaction(["projects", "preferences"], "readwrite");
    const existing = (await wtx.objectStore("projects").getAll()).sort((a, b) => b.opened - a.opened);
    if (existing.length) {
      projects = existing;
      project = existing[0];
    } else {
      project = { id: home, name: "My workspace", opened: Date.now() };
      await wtx.objectStore("projects").put(project);
      await wtx.objectStore("preferences").put(project.id, "project");
      projects = [project];
    }
    await wtx.done;
  }
  const datasets = allDatasets.filter((d) => (d.projectId ?? home) === project.id);
  const projectStats = Object.fromEntries(projects.map(p => {
    const items = allDatasets.filter(d => (d.projectId ?? home) === p.id);
    return [p.id, { count: items.length, bytes: items.reduce((s, d) => s + (d.bytes ?? 0), 0) }];
  }));
  // Version-one records did not store the file size. Read metadata without
  // loading file contents and leave unavailable originals visible for recovery.
  await Promise.all(datasets.filter(d => d.bytes === undefined).map(async d => {
    try { d.bytes = (await original(d)).size; } catch { /* Size remains unknown. */ }
  }));
  return { projects, project, datasets, projectStats, active: datasets.find(d => d.id === project.active) ?? datasets[0] };
}
export async function selectDataset(projectId: string, id: string) {
  const db = await catalog();
  const tx = db.transaction(["datasets","projects"], "readwrite");
  const project = await tx.objectStore("projects").get(projectId);
  const data = await tx.objectStore("datasets").get(id);
  if (!project || !data || (data.projectId ?? home) !== projectId) throw new Error("Dataset is unavailable.");
  await tx.objectStore("projects").put({ ...project, active: id });
  await tx.done;
}
export type ProjectAction = "create" | "open" | "rename" | "duplicate" | "delete";
export async function changeProject(action: ProjectAction, id: string, name = "") {
  const db = await catalog();
  const tx = db.transaction(["projects","datasets","originals","preferences","garbage","beginnerUploads"], "readwrite");
  const projects = tx.objectStore("projects");
  const datasets = tx.objectStore("datasets");
  const prefs = tx.objectStore("preferences");
  const source = await projects.get(id);
  if (!source) throw new Error("Project is no longer available.");
  if ((action === "create" || action === "rename") && !name.trim()) throw new Error("Enter a project name.");
  const now = Date.now();
  if (action === "delete") {
    const all = await datasets.getAll();
    const retained = new Set(all.filter(d => (d.projectId ?? home) !== id).map(d => d.storageKey ?? d.id));
    for (const d of all.filter(d => (d.projectId ?? home) === id)) {
      const key = d.storageKey ?? d.id;
      await datasets.delete(d.id);
      if (retained.has(key)) continue;
      if (d.backend === "idb") await tx.objectStore("originals").delete(key);
      else await tx.objectStore("garbage").put(key,key);
    }
    await projects.delete(id);
    await tx.objectStore("beginnerUploads").delete(id);
    const chatKeys = await prefs.getAllKeys(IDBKeyRange.bound("analyst.chat.", "analyst.chat.\uffff"));
    for (const chatKey of chatKeys) {
      const raw = await prefs.get(chatKey);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as {
          attachments?: { projectId?: string }[];
          turns?: { source?: { projectId?: string } }[];
        };
        const attachments = Array.isArray(parsed.attachments) ? parsed.attachments : [];
        const turns = Array.isArray(parsed.turns) ? parsed.turns : [];
        const belongsOnlyToDeleted =
          attachments.length > 0 &&
          attachments.every((a) => (a?.projectId ?? home) === id) &&
          turns.every((t) => !t?.source || (t.source.projectId ?? home) === id);
        if (belongsOnlyToDeleted) await prefs.delete(chatKey);
      } catch {
        // Leave unreadable records untouched.
      }
    }
    let next = (await projects.getAll()).sort((a,b) => b.opened-a.opened)[0];
    if (!next) {
      next = { id: crypto.randomUUID(), name: "My workspace", opened: now };
      await projects.add(next);
    }
    if (await prefs.get("project") === id) await prefs.put(next.id, "project");
  } else {
    let project = action === "rename" ? { ...source, name: name.trim() } : { ...source, opened: now };
    if (action === "create" || action === "duplicate") {
      project = { id: crypto.randomUUID(), opened: now, name: action === "create" ? name.trim() : source.name + " (copy)" };
      if (action === "duplicate") {
        const records = (await datasets.getAll()).filter(d => (d.projectId ?? home) === id);
        const ids = new Map(records.map(d => [d.id,crypto.randomUUID()]));
        const versions:Versions=new Map(records.map(d=>[d.id,{before:d.storageKey??d.id,after:d.storageKey??d.id}]));
        for (const d of records) await datasets.add({ ...d, id: ids.get(d.id)!, projectId: project.id,
          ...remapDataset(d,ids,versions,project.id), storageKey: d.storageKey ?? d.id });
        project = {...project,...remapProject(source,ids,versions),active:ids.get(source.active??"")};
      }
    }
    await projects.put(project);
    if (action !== "rename") await prefs.put(project.id, "project");
  }
  await tx.done;
  if (action === "delete") {
    try { await collectGarbage(); } catch { /* Retry cleanup on next load. */ }
  }
}
export async function collectGarbage() {
  const db = await catalog();
  let removed = 0;
  for (const key of await db.getAll("garbage")) {
    try { await (await directory()).removeEntry(key); }
    catch (e) { if (!(e instanceof DOMException && e.name === "NotFoundError")) continue; }
    await db.delete("garbage",key);
    removed++;
  }
  return removed;
}
export async function storageInventory() {
  const db = await catalog();
  const tx = db.transaction(["projects", "datasets", "garbage"]);
  const projects = await tx.objectStore("projects").getAll();
  const datasets = await tx.objectStore("datasets").getAll();
  const pendingGarbage = await tx.objectStore("garbage").count();
  const opfsCount = datasets.filter(d => d.backend === "opfs").length;
  const idbCount = datasets.filter(d => d.backend === "idb").length;
  const recordedBytes = datasets.reduce((sum, d) => sum + (d.bytes ?? 0), 0);
  return { projectCount: projects.length, datasetCount: datasets.length, opfsCount, idbCount, pendingGarbage, recordedBytes };
}
export async function clearAllWorkspaceData() {
  await (await import("./chats")).prepareWorkspaceClear();
  const db = await catalog();
  const tx = db.transaction(["projects", "datasets", "originals", "preferences", "garbage", "beginnerUploads"], "readwrite");
  const [datasets, existingGarbage] = await Promise.all([
    tx.objectStore("datasets").getAll(),
    tx.objectStore("garbage").getAll(),
  ]);
  const opfsKeys = new Set<string>(existingGarbage);
  for (const d of datasets) {
    if (d.backend === "opfs" && d.storageKey) opfsKeys.add(d.storageKey);
  }
  await Promise.all([
    tx.objectStore("projects").clear(),
    tx.objectStore("datasets").clear(),
    tx.objectStore("originals").clear(),
    tx.objectStore("preferences").clear(),
    tx.objectStore("garbage").clear(),
    tx.objectStore("beginnerUploads").clear(),
  ]);
  const garbageStore = tx.objectStore("garbage");
  for (const key of opfsKeys) {
    await garbageStore.put(key, key);
  }
  const fresh: Project = { id: crypto.randomUUID(), name: "My workspace", opened: Date.now() };
  await tx.objectStore("projects").add(fresh);
  await tx.objectStore("preferences").put(fresh.id, "project");
  await tx.objectStore("preferences").put("1", "analyst.historyMigrated");
  await tx.done;
  await collectGarbage().catch(() => {});
  return fresh;
}
async function writeStoredBlob(source: Blob, idbFallbackKey: string) {
  const opfsKey = crypto.randomUUID();
  let dir: FileSystemDirectoryHandle | undefined;
  let backend: "opfs" | "idb" = "idb";
  try {
    dir = await directory();
    const writer = await (await dir.getFileHandle(opfsKey, { create: true })).createWritable();
    await writer.write(source);
    await writer.close();
    backend = "opfs";
  } catch {
    await dir?.removeEntry(opfsKey).catch(() => {});
  }
  return { backend, storageKey: backend === "opfs" ? opfsKey : idbFallbackKey, cleanup: () => backend === "opfs" ? dir?.removeEntry(opfsKey).catch(() => {}) : Promise.resolve() };
}
export async function saveDataset(projectId: string, data: Dataset, source: Blob, expected: Dataset[] = [], signal?:AbortSignal) {
  signal?.throwIfAborted();
  const db = await catalog();
  const stored = await writeStoredBlob(source, data.id);
  try {
    signal?.throwIfAborted();
    const tx = db.transaction(["datasets", "originals", "projects"], "readwrite");
    bindCancellation(tx,signal);
    const project = await tx.objectStore("projects").get(projectId);
    if (!project) throw new Error("Project has been deleted.");
    for (const input of expected) {
      const latest=await tx.objectStore("datasets").get(input.id);
      if (!latest || (latest.projectId ?? home)!==projectId || latest.storageKey!==input.storageKey) {
        throw new Error("A source changed. Preview again.");
      }
    }
    if (data.beginnerImportKey) {
      const records = await tx.objectStore("datasets").getAll();
      if (records.some(record => (record.projectId ?? home) === projectId && record.beginnerImportKey === data.beginnerImportKey)) {
        throw new Error("Another tab already saved this table. Reopen Upload Data and resume the saved upload.");
      }
    }
    await Promise.all([tx.done, tx.objectStore("datasets").add({ ...data, projectId, storageKey: stored.storageKey, bytes: source.size, backend: stored.backend }),
      tx.objectStore("projects").put({ ...project, active: data.id, opened: Date.now() }),
      stored.backend === "idb" && tx.objectStore("originals").add(source, data.id)]);
  } catch (error) {
    await stored.cleanup();
    throw error;
  }
}

export async function saveUploadBatch(
  projectName: string,
  items: { dataset: Dataset; file: Blob }[],
  clearDraftForProjectId?: string,
  freshProject = false,
  signal?:AbortSignal,
): Promise<{ project: Project; datasets: Dataset[] }> {
  if (!items.length) throw new Error("Select at least one spreadsheet table to upload.");
  signal?.throwIfAborted();
  const db = await catalog();

  // Deduplicate blob storage per unique source File when multiple sheets come from one workbook
  const blobByKey = new Map<Blob, Awaited<ReturnType<typeof writeStoredBlob>>>();
  const writtenBlobs: Awaited<ReturnType<typeof writeStoredBlob>>[] = [];
  const preparedBase: Omit<Dataset & { backend: "opfs" | "idb" }, "projectId">[] = [];

  try {
    for (const item of items) {
      signal?.throwIfAborted();
      let stored = blobByKey.get(item.file);
      if (!stored) {
        stored = await writeStoredBlob(item.file, item.dataset.id);
        blobByKey.set(item.file, stored);
        writtenBlobs.push(stored);
      }
      preparedBase.push({
        ...item.dataset,
        retailDemo: item.dataset.retailDemo === true,
        storageKey: stored.storageKey,
        bytes: item.file.size,
        backend: stored.backend,
      });
    }

    signal?.throwIfAborted();
    const tx = db.transaction(["projects", "datasets", "originals", "preferences", "beginnerUploads"], "readwrite");
    bindCancellation(tx, signal);
    const [existingProjects, existingDatasets, currentPrefId] = await Promise.all([
      tx.objectStore("projects").getAll(),
      tx.objectStore("datasets").getAll(),
      tx.objectStore("preferences").get("project"),
    ]);
    const currentProject = existingProjects.find((p) => p.id === currentPrefId) ?? existingProjects[0];
    const currentDatasets = currentProject
      ? existingDatasets.filter((d) => (d.projectId ?? home) === currentProject.id)
      : [];

    // Reuse active folder ONLY if it is completely empty and NOT marked as a demo folder.
    const isDemoBatch = items.some((item) => item.dataset.retailDemo === true);
    const canReuse = !freshProject && Boolean(
      currentProject &&
      currentDatasets.length === 0 &&
      !currentProject.retailDemo,
    );

    const now = Date.now();
    const cleanTitle = projectName.replace(/\.[^.]+$/, "").trim() || "Uploaded workbook";
    const targetProjectId = canReuse ? currentProject!.id : crypto.randomUUID();
    const targetProject: Project = {
      ...(canReuse ? currentProject! : { id: targetProjectId, opened: now }),
      id: targetProjectId,
      name: cleanTitle,
      opened: now,
      active: items[0].dataset.id,
      ...(isDemoBatch ? { retailDemo: true } : {}),
    };
    const prepared: (Dataset & { backend: "opfs" | "idb" })[] = preparedBase.map((ds) => ({
      ...ds,
      projectId: targetProjectId,
    }));

    await tx.objectStore("projects").put(targetProject);
    await tx.objectStore("preferences").put(targetProjectId, "project");
    for (const ds of prepared) {
      await tx.objectStore("datasets").add(ds);
    }
    for (const [blob, stored] of blobByKey.entries()) {
      if (stored.backend === "idb") {
        await tx.objectStore("originals").add(blob, stored.storageKey);
      }
    }
    if (clearDraftForProjectId) {
      await tx.objectStore("beginnerUploads").delete(clearDraftForProjectId);
    }
    await tx.objectStore("beginnerUploads").delete(targetProjectId);
    await tx.done;
    return { project: targetProject, datasets: prepared };
  } catch (err) {
    await Promise.all(writtenBlobs.map(s => s.cleanup()));
    throw err;
  }
}

export async function listAllCatalogWorkbooks() {
  const db = await catalog();
  const tx = db.transaction(["projects", "datasets", "preferences"]);
  const projects = (await tx.objectStore("projects").getAll()).sort((a, b) => b.opened - a.opened);
  const allDatasets = await tx.objectStore("datasets").getAll();
  const activeProjectId = await tx.objectStore("preferences").get("project");
  return { projects, allDatasets, activeProjectId };
}
export async function exportProjectState(projectId: string) {
  const db = await catalog();
  const tx = db.transaction(["projects", "datasets", "originals"]);
  const project = await tx.objectStore("projects").get(projectId);
  if (!project) throw new Error("Project is no longer available.");
  const datasets = (await tx.objectStore("datasets").getAll()).filter((d) => (d.projectId ?? home) === projectId);
  const blobs = new Map<string, Blob>();
  const opfsEntries: { key: string; name: string }[] = [];
  const seenKeys = new Set<string>();
  for (const d of datasets) {
    const key = d.storageKey ?? d.id;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (d.backend === "opfs") {
      opfsEntries.push({ key, name: d.name });
    } else {
      const blob = await tx.objectStore("originals").get(key);
      if (!blob) throw new Error(`The original file for ${d.name} is missing from browser storage.`);
      blobs.set(key, blob);
    }
  }
  await tx.done;
  if (opfsEntries.length) {
    const dir = await directory();
    for (const { key, name } of opfsEntries) {
      try {
        blobs.set(key, await (await dir.getFileHandle(key)).getFile());
      } catch {
        throw new Error(`The original file for ${name} is missing from browser storage.`);
      }
    }
  }
  return { project, datasets, blobs };
}
export async function restoreProjectState(sourceProject: Project, sourceDatasets: Dataset[], sourceBlobs: Map<string, Blob>,
  conversations?: (projectId: string, ids: Map<string,string>, versions: Versions) => import("./chats").Chat[]) {
  const db = await catalog();
  const now = Date.now();
  const projectId = crypto.randomUUID();
  const idMap = new Map(sourceDatasets.map(d => [d.id, crypto.randomUUID()]));
  const storedFiles = new Map<string, Awaited<ReturnType<typeof writeStoredBlob>> & { blob: Blob }>();
  try {
    for (const [oldKey, blob] of sourceBlobs) {
      const idbKey = crypto.randomUUID();
      const written = await writeStoredBlob(blob, idbKey);
      storedFiles.set(oldKey, { ...written, blob });
    }
    const versions:Versions=new Map(sourceDatasets.flatMap(d=>{
      const before=d.storageKey??d.id,after=storedFiles.get(before)?.storageKey;
      return after?[[d.id,{before,after}]]:[];
    }));
    const project: Project = {
      ...remapProject(sourceProject,idMap,versions),
      id: projectId,
      name: sourceProject.name,
      opened: now,
      active: sourceProject.active ? idMap.get(sourceProject.active) : idMap.get(sourceDatasets[0]?.id ?? ""),
    };
    const chats = conversations?.(projectId,idMap,versions) ?? [];
    const tx = db.transaction(["projects", "datasets", "originals", "preferences"], "readwrite");
    for (const chat of chats) {
      await tx.objectStore("preferences").add(JSON.stringify(chat), "analyst.chat." + chat.id);
    }
    await tx.objectStore("projects").add(project);
    await tx.objectStore("preferences").put(project.id, "project");
    for (const d of sourceDatasets) {
      const newId = idMap.get(d.id)!;
      const key = d.storageKey ?? d.id;
      const stored = storedFiles.get(key);
      if (!stored) throw new Error("Backup archive is missing dataset file bytes.");
      await tx.objectStore("datasets").add({
        ...d,
        id: newId,
        projectId,
        ...remapDataset(d,idMap,versions,projectId), cachedProfile:undefined,
        storageKey: stored.storageKey,
        backend: stored.backend,
        bytes: stored.blob.size,
      });
    }
    for (const stored of storedFiles.values()) {
      if (stored.backend === "idb") await tx.objectStore("originals").add(stored.blob, stored.storageKey);
    }
    await tx.done;
    return project;
  } catch (error) {
    await Promise.all(Array.from(storedFiles.values(), s => s.cleanup()));
    throw error;
  }
}
export async function original(data: Dataset) {
  const db = await catalog();
  const tx = db.transaction(["datasets", "originals"]);
  const entry = await tx.objectStore("datasets").get(data.id);
  if (!entry) {
    await tx.done;
    throw new Error("The original file is missing from browser storage.");
  }
  if (data.storageKey !== undefined && entry.storageKey !== data.storageKey) {
    await tx.done;
    throw new Error("This dataset version has changed. Reload or re-attach the current version.");
  }
  const key = entry.storageKey ?? data.id;
  if (entry.backend === "opfs") {
    await tx.done;
    return (await (await directory()).getFileHandle(key)).getFile();
  }
  const blob = await tx.objectStore("originals").get(key);
  await tx.done;
  if (!blob) throw new Error("The original file is missing from browser storage.");
  return blob;
}

export async function updateQueries(data:Dataset,update:(book:QueryBook)=>QueryBook) {
  const db=await catalog();
  const tx=db.transaction("datasets","readwrite");
  const record=await tx.store.get(data.id);
  if(!record)throw new Error("Dataset has been deleted.");
  const queries=update(record.queries??emptyBook);
  await tx.store.put({...record,queries});await tx.done;
  return queries;
}

export async function readQueries(id:string){return (await (await catalog()).get("datasets",id))?.queries ?? emptyBook;}

export async function readBoards(id:string) {
  const record=await (await catalog()).get("datasets",id);
  return record?.boards??noBoards;
}
export async function updateBoards(id: string, change: (previous: LegacyBoards) => LegacyBoards) {
  const db=await catalog();
  const tx=db.transaction("datasets","readwrite");
  const record=await tx.store.get(id);
  if(!record)throw new Error("Dataset has been deleted.");
  const boards=change(record.boards??noBoards);
  await tx.store.put({...record,boards});await tx.done;
  return boards;
}

export async function readDataset(id:string){return (await catalog()).get("datasets",id);}
export async function editDataset(id:string,change:(record:Dataset)=>Partial<Dataset>){
  const db=await catalog(),tx=db.transaction("datasets","readwrite");
  const record=await tx.store.get(id);
  if(!record)throw new Error("Dataset is no longer available.");
  const patch=change(record);
  const updated={...record,...patch,id:record.id,backend:record.backend,storageKey:record.storageKey,projectId:record.projectId};
  await tx.store.put(updated);await tx.done;return updated;
}
export async function readProject(projectId:string){ return (await catalog()).get("projects",projectId); }

export async function editProject(projectId: string, change: (project: Project) => Partial<Project>) {
  const db = await catalog();
  const tx = db.transaction("projects", "readwrite");
  const project = await tx.store.get(projectId);
  if (!project) throw new Error("Project is no longer available.");
  const updated: Project = { ...project, ...change(project), id: project.id };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}
export async function replaceDatasetFile(
  datasetId: string,
  replacement: Pick<Dataset, "format" | "sheet" | "columns" | "rowCount" | "fingerprint" | "workbookName" | "description">,
  file: Blob,
  expectedInputs: {id:string;storageKey?:string}[] = [],
) {
  const db = await catalog();
  const current = await db.get("datasets", datasetId);
  if (!current) throw new Error("Dataset is no longer available.");
  const stored = await writeStoredBlob(file, crypto.randomUUID());
  const oldKey = current.storageKey ?? current.id;
  try {
    const tx = db.transaction(["datasets", "originals", "garbage"], "readwrite");
    const all = await tx.objectStore("datasets").getAll();
    const latest = all.find(d=>d.id===datasetId);
    if(!latest || latest.storageKey!==current.storageKey || expectedInputs.some(d=>!all.some(r=>r.id===d.id && r.storageKey===d.storageKey)))throw new Error("An input changed. Preview the operation again.");
    const oldStillUsed = all.some(d => d.id !== datasetId && (d.storageKey ?? d.id) === oldKey);
    const next: Dataset & { backend: "opfs" | "idb" } = {
      ...latest,
      ...replacement,
      id: current.id,
      storageKey: stored.storageKey,
      backend: stored.backend,
      bytes: file.size,
      cachedProfile: undefined,
    };
    await tx.objectStore("datasets").put(next);
    if (stored.backend === "idb") await tx.objectStore("originals").put(file, stored.storageKey);
    if (!oldStillUsed) {
      if (current.backend === "idb") await tx.objectStore("originals").delete(oldKey);
      else await tx.objectStore("garbage").put(oldKey, oldKey);
    }
    await tx.done;
    await collectGarbage().catch(() => {});
    return next;
  } catch (err) {
    await stored.cleanup();
    throw err;
  }
}
