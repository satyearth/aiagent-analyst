import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";
import {librarySchema,visualizationPinSchema} from "./visualization-config";
import { exportProjectState, restoreProjectState, type Dataset, type Project } from "./catalog";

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
  reports: z.array(z.object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    layout: z.enum(["single", "columns"]),
    sections: z.array(z.object({
      id: z.string(),
      title: z.string(),
      text: z.string(),
      kind: z.string(),
      result: z.object({
        columns: z.array(z.string()),
        rows: z.array(z.array(z.string().nullable())),
      }).optional(),
      color: z.string().optional(),
      labels: z.boolean().optional(),
    })),
  })).optional(),
  conversation: z.array(z.object({
    id: z.string(),
    question: z.string(),
    mode: z.string(),
    answer: z.string(),
    sql: z.string().optional(),
    result: z.object({
      columns: z.array(z.string()),
      rows: z.array(z.array(z.string().nullable())),
    }).optional(),
    mapping: z.object({
      dimension: z.string(),
      measure: z.string(),
      second: z.string(),
      aggregation: z.string(),
      kind: z.string(),
      sort: z.string(),
    }).optional(),
    cleaning: z.boolean().optional(),
  })).optional(),
  boards: z.object({
    active: z.string(),
    items: z.array(z.object({
      id: z.string(),
      name: z.string(),
      filters: z.array(z.object({
        field: z.string(),
        value: z.string(),
        mode: z.enum(["equals", "from", "until","contains","at least","at most","missing"]),
      })),
      widgets: z.array(z.object({
        id: z.string(),
        title: z.string(),
        mapping: z.object({
          dimension: z.string(),
          measure: z.string(),
          second: z.string(),
          aggregation: z.string(),
          kind: z.string(),
          sort: z.string(),
        }),
        color: z.string(),
        labels: z.boolean(),
        legend: z.boolean().optional(),
        customExpr: z.string().optional(),
        visualization:visualizationPinSchema.optional(),
        queryId: z.string(),
        drill: z.string(),
        x: z.number(),
        y: z.number(),
        w: z.number(),
        h: z.number(),
      })),
      measures: z.array(z.object({ id: z.string(), name: z.string(), expression: z.string() })).optional(),
    })),
  }).optional(),
  retailDemo: z.boolean().optional(),
  parentId: z.string().optional(),
  step: z.object({
    label: z.string(),
    affected: z.number(),
    at: z.number(),
  }).optional(),
  sheet: z.string().optional(),
  description: z.string().optional(),
  columns: z.array(ColumnSchema).min(1),
  rowCount: z.number().int().nonnegative(),
}).passthrough();

const BackupManifestSchema = z.object({
  version: z.literal(1),
  app: z.literal("cleanlytics"),
  exportedAt: z.number(),
  project: z.object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    opened: z.number(),
    active: z.string().optional(),
    visualizations:librarySchema.optional(),
  }).passthrough(),
  datasets: z.array(DatasetSchema),
  files: z.record(z.string(), z.object({
    path: z.string().min(1),
    bytes: z.number().int().nonnegative(),
  })),
});

export async function exportProjectBackup(projectId: string) {
  const { project, datasets, blobs } = await exportProjectState(projectId);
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
    app: "cleanlytics" as const,
    exportedAt: Date.now(),
    project,
    datasets,
    files,
  };
  entries["manifest.json"] = strToU8(JSON.stringify(manifest));

  const zipped = zipSync(entries, { level: 6 });
  const stem = project.name.trim().replace(/[<>:"/\\|?*]+/g, "_") || "cleanlytics-project";
  return {
    blob: new Blob([new Uint8Array(zipped)], { type: "application/zip" }),
    filename: `${stem}.cleanlytics.zip`,
  };
}

export async function importProjectBackup(file: File): Promise<Project> {
  if (!file.size) throw new Error("Choose a non-empty Cleanlytics backup archive.");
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

  return restoreProjectState(manifest.project, manifest.datasets as Dataset[], blobs);
}
