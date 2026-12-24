import {history} from "./chats";
import {belongsToProject,chatArchive,restoreChats} from "./chat-backup";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";
import { exportProjectState, restoreProjectState, type Dataset, type Project } from "@/lib/storage/catalog";

const ColumnSchema = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
});

const DatasetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  format: z.string().min(1),
  projectId: z.string().optional(),
  storageKey: z.string().optional(),
  backend: z.enum(["opfs", "idb"]).optional(),
  bytes: z.number().int().nonnegative().optional(),
  queries: z.object({
    saved: z.array(z.object({ id: z.string(), name: z.string(), sql: z.string() }).passthrough()),
    history: z.array(z.string()),
  }).passthrough().optional(),
  reports: z.array(z.record(z.string(), z.unknown())).optional(),
  conversation: z.array(z.record(z.string(), z.unknown())).optional(),
  boards: z.object({
    active: z.string(),
    items: z.array(z.record(z.string(), z.unknown())),
    brandKits: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
    draft: z.record(z.string(), z.unknown()).optional(),
  }).optional(),
  retailDemo: z.boolean().optional(),
  parentId: z.string().optional(),
  step: z.object({
    label: z.string(),
    affected: z.number(),
    at: z.number(),
  }).optional(),
  sheet: z.string().optional(),
  workbookHeaderRow: z.number().int().min(0).max(1048576).optional(),
  workbookSheetIndex: z.number().int().nonnegative().optional(),
  workbookRange: z.string().max(64).optional(),
  workbookTableName: z.string().max(120).optional(),
  workbookTableRole: z.enum(["primary", "secondary", "reference", "exercise", "summary", "note"]).optional(),
  workbookSummaryNote: z.string().max(500).optional(),
  workbookImportOptions: z.object({
    headerRow: z.number().int().min(0).max(1048576).optional(),
    startRow: z.number().int().min(1).max(1048576).optional(),
    maxRows: z.number().int().min(0).max(1048576).optional(),
    colStart: z.number().int().min(1).max(16384).optional(),
    colEnd: z.number().int().min(1).max(16384).optional(),
    headerOverride: z.array(z.string().max(200)).max(2000).optional(),
    excludeRows: z.array(z.number().int().min(1).max(1048576)).max(5000).optional(),
  }).optional(),
  beginnerGoal: z.enum(["complete", "clean", "understand", "dashboard", "report"]).optional(),
  beginnerDomain: z.string().max(100).optional(),
  beginnerQuestions: z.array(z.object({
    question: z.string().max(1000), answer: z.string().max(10000),
    chart: z.enum(["line", "bar"]).optional(),
    result: z.object({
      columns: z.array(z.string()).length(2),
      rows: z.array(z.array(z.string().nullable()).length(2)).max(100),
    }).optional(),
  })).max(30).optional(),
  description: z.string().optional(),
  columns: z.array(ColumnSchema).min(1),
  rowCount: z.number().int().nonnegative(),
}).passthrough();

const BackupManifestSchema = z.object({
  version: z.literal(1),
  app: z.enum(["analyst", "analysislab", "cleanlytics"]),
  exportedAt: z.number(),
  project: z.object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    opened: z.number(),
    active: z.string().optional(),
    visualizations: z.record(z.string(), z.unknown()).optional(),
    assistantConversations: z.array(z.object({ datasetId: z.string() }).passthrough()).max(100).optional(),
    assistantActiveThreads: z.record(z.string(), z.string()).optional(),
    assistantPreferences: z.record(z.string(), z.unknown()).optional(),
    reportBrandKits: z.array(z.object({ name: z.string(), palette: z.array(z.string()) }).passthrough()).max(20).optional(),
    reportDrafts: z.record(z.string(), z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      layout: z.enum(["single", "columns"]),
      sections: z.array(z.object({ id: z.string(), title: z.string(), text: z.string(), kind: z.string() }).passthrough()),
    }).passthrough()).optional(),
  }).passthrough(),
  datasets: z.array(DatasetSchema),
  chats: chatArchive.optional(),
  files: z.record(z.string(), z.object({
    path: z.string().min(1),
    bytes: z.number().int().nonnegative(),
  })),
});

export async function exportProjectBackup(projectId: string, includeChats = false) {
  const { project, datasets, blobs } = await exportProjectState(projectId);
  const limit = 512 * 1024 * 1024;
  const bytesTotal = Array.from(blobs.values()).reduce((sum,blob)=>sum+blob.size,0);
  if (bytesTotal > limit) throw new Error("This project exceeds the 512 MiB restore limit.");
  const files: Record<string, { path: string; bytes: number }> = {};
  const entries: Record<string, Uint8Array> = {};

  for (const [key, blob] of blobs) {
    const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, "_");
    const path = `files/${safeKey}.bin`;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files[key] = { path, bytes: bytes.byteLength };
    entries[path] = bytes;
  }

  const manifest = {
    version: 1 as const,
    app: "analyst" as const,
    exportedAt: Date.now(),
    project,
    datasets,
    files,
    chats: includeChats ? chatArchive.parse((await history()).filter(chat => belongsToProject(chat,projectId,datasets))) : undefined,
  };
  entries["manifest.json"] = strToU8(JSON.stringify(manifest));

  if (bytesTotal + entries["manifest.json"].byteLength > limit)
    throw new Error("The backup including metadata exceeds the 512 MiB restore limit.");
  const zipped = zipSync(entries, { level: 6 });
  const stem = project.name.trim().replace(/[<>:"/\\|?*]+/g, "_") || "analyst-project";
  return {
    blob: new Blob([new Uint8Array(zipped)], { type: "application/zip" }),
    filename: `${stem}.analyst.zip`,
  };
}

export async function importProjectBackup(file: File): Promise<Project> {
  if (!file.size) throw new Error("Choose a non-empty Analyst backup archive.");
  let entries: Record<string, Uint8Array>;
  try {
    let total = 0;
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(info) {
        total += info.originalSize;
        if (total > 512 * 1024 * 1024) throw new Error("Backup archive exceeds the 512 MB local restore limit.");
        return true;
      },
    });
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes("512 MB") ? e.message : "Invalid or corrupted project backup archive.");
  }

  const rawManifest = entries["manifest.json"];
  if (!rawManifest) throw new Error("Backup archive is missing manifest.json.");

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(strFromU8(rawManifest));
  } catch {
    throw new Error("Backup manifest is not valid JSON.");
  }

  const validated = BackupManifestSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("Backup manifest failed schema validation.");
  }
  const manifest = validated.data;

  const blobs = new Map<string, Blob>();
  for (const dataset of manifest.datasets) {
    const key = dataset.storageKey ?? dataset.id;
    const meta = manifest.files[key];
    if (!meta) throw new Error(`Backup archive is missing file metadata for ${dataset.name}.`);
    if (!/^files\/[a-zA-Z0-9_-]+\.bin$/.test(meta.path)) {
      throw new Error(`Invalid archive file path for ${dataset.name}.`);
    }
    const bytes = entries[meta.path];
    if (!bytes || bytes.byteLength !== meta.bytes) {
      throw new Error(`Backup file data for ${dataset.name} is missing or corrupted.`);
    }
    blobs.set(key, new Blob([new Uint8Array(bytes)]));
  }

  const datasets = manifest.datasets as Dataset[];
  const chats = manifest.chats ?? [];
  if (new Set(datasets.map(d=>d.id)).size !== datasets.length ||
      !chats.every(chat => belongsToProject(chat,manifest.project.id,datasets)))
    throw new Error("Invalid backup dataset references.");
  return restoreProjectState(manifest.project, datasets, blobs,
    (projectId,ids,versions) => restoreChats(chats,projectId,ids,versions));
}
