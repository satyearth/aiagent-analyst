import { history } from "./chats";
import { belongsToProject, chatArchive, chatArchiveItem, restoreChats } from "./chat-backup";
import { strFromU8, strToU8, Unzip, UnzipInflate, UnzipPassThrough, zipSync } from "fflate";
import { z } from "zod";
import { exportProjectState, restoreProjectState, type Dataset, type Project } from "@/lib/storage/catalog";

const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const MAX_BACKUP_ENTRIES = 2000;
const ALLOWED_ENTRY_RE = /^files\/[a-zA-Z0-9_-]+\.bin$/;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

class BackupSizeError extends Error {
  constructor(message = "Backup archive exceeds the 512 MiB local restore limit.") {
    super(message);
    this.name = "BackupSizeError";
  }
}

function hasDangerousKey(value: unknown, depth = 0): boolean {
  if (depth > 32) return true;
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => hasDangerousKey(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasDangerousKey((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer
      ? (bytes as Uint8Array<ArrayBuffer>)
      : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const SafeImageDataUrlSchema = z.union([
  z.literal(""),
  z
    .string()
    .max(2_000_000)
    .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
]);

const BrandThemeSchema = z.object({
  id: z.string().max(256).optional(),
  name: z.string().max(200),
  palette: z.array(z.string().max(64)).max(32),
  background: z.string().max(64).optional(),
  surface: z.string().max(64).optional(),
  text: z.string().max(64).optional(),
  font: z.enum(["inherit", "sans-serif", "serif", "monospace"]).optional(),
  radius: z.number().finite().min(0).max(100).optional(),
  logoDataUrl: SafeImageDataUrlSchema.optional(),
  brandTitle: z.string().max(200).optional(),
});

const SectionSchema = z
  .object({
    id: z.string().max(256),
    title: z.string().max(500),
    text: z.string().max(100_000),
    kind: z.string().max(100),
    imageDataUrl: SafeImageDataUrlSchema.optional(),
  })
  .passthrough();

const ReportPageSchema = z.object({
  id: z.string().max(256),
  name: z.string().max(200),
  sections: z.array(SectionSchema).max(200),
});

const ReportVersionSchema = z.object({
  id: z.string().max(256),
  label: z.string().max(200),
  savedAt: z.number().finite(),
  sectionsCount: z.number().int().nonnegative(),
  snapshotSections: z.array(SectionSchema).max(200),
});

const ReportSchema = z
  .object({
    id: z.string().max(256),
    title: z.string().max(500),
    description: z.string().max(10_000),
    layout: z.enum(["single", "columns"]),
    sections: z.array(SectionSchema).max(500),
    pages: z.array(ReportPageSchema).max(100).optional(),
    activePageId: z.string().max(256).optional(),
    theme: BrandThemeSchema.optional(),
    versions: z.array(ReportVersionSchema).max(50).optional(),
  })
  .passthrough();

const DuckDbTypeSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^(?:VARCHAR|TEXT|CHAR|STRING|BOOLEAN|BOOL|DATE|TIMESTAMP(?:TZ|_TZ|_NS|_MS|_S| WITH TIME ZONE)?|TIME|UUID|TINYINT|SMALLINT|INTEGER|INT(?:1|2|4|8|16|32|64|128)?|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT(?:4|8)?|DOUBLE|REAL|DECIMAL\(\d{1,2}(?:, ?\d{1,2})?\)|NUMERIC\(\d{1,2}(?:, ?\d{1,2})?\)|INTERVAL|JSON|BLOB|BYTEA)$/i,
  );

const ColumnSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => !value.includes("\0")),
  type: DuckDbTypeSchema,
});

const DependencyRefSchema = z.object({
  id: z.string().min(1).max(256),
  version: z.string().max(256).optional(),
});

const PipelineStepSchema = z.object({
  id: z.string().max(256),
  kind: z.enum(["import", "cleaning", "transform", "formula", "append", "join"]),
  label: z.string().max(500),
  createdAt: z.number().finite(),
  datasetId: z.string().max(256),
  dependsOn: z.array(z.string().max(256)).max(100).optional(),
  params: z.record(z.string(), z.unknown()),
});

const DatasetSchema = z.object({
  id: z.string().min(1).max(256),
  name: z.string().min(1).max(512),
  format: z.enum(["xlsx", "csv", "tsv", "txt", "json", "jsonl", "ndjson", "parquet"]),
  projectId: z.string().min(1).max(256).optional(),
  storageKey: z.string().min(1).max(256).optional(),
  backend: z.enum(["opfs", "idb"]).optional(),
  bytes: z.number().int().nonnegative().optional(),
  queries: z
    .object({
      saved: z
        .array(
          z.object({
            id: z.string().max(256),
            name: z.string().max(256),
            sql: z.string().max(65_536),
            description: z.string().max(2000).optional(),
            tags: z.array(z.string().max(100)).max(50).optional(),
            folder: z.string().max(200).optional(),
            favorite: z.boolean().optional(),
            versions: z.array(z.object({ sql: z.string().max(65_536), at: z.number().finite() })).max(100).optional(),
            dependencies: z.array(DependencyRefSchema).max(100).optional(),
            parameters: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .max(500),
      history: z.array(z.string().max(65_536)).max(500),
      studioHistory: z
        .array(
          z.object({
            id: z.string().max(256),
            sql: z.string().max(65_536),
            at: z.number().finite(),
            elapsed: z.number().finite().nonnegative(),
            status: z.enum(["success", "failure", "cancelled"]),
          }),
        )
        .max(500)
        .optional(),
      session: z.record(z.string(), z.unknown()).optional(),
      studioViews: z.array(z.unknown()).max(200).optional(),
      learning: z.array(z.string().max(2000)).max(200).optional(),
    })
    .optional(),
  reports: z.array(ReportSchema).max(200).optional(),
  conversation: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
  boards: z
    .object({
      active: z.string().max(256),
      items: z.array(z.record(z.string(), z.unknown())).max(100),
      brandKits: z.array(BrandThemeSchema).max(20).optional(),
      draft: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  retailDemo: z.boolean().optional(),
  parentId: z.string().max(256).optional(),
  rootOriginalId: z.string().max(256).optional(),
  isDerived: z.boolean().optional(),
  dependsOn: z.array(z.string().max(256)).max(200).optional(),
  pipelineId: z.string().max(256).optional(),
  fingerprint: z.string().max(256).optional(),
  workbookName: z.string().max(512).optional(),
  workbookHeaderRow: z.number().int().min(0).max(1048576).optional(),
  workbookSheetIndex: z.number().int().nonnegative().optional(),
  workbookRange: z.string().max(64).optional(),
  workbookTableName: z.string().max(120).optional(),
  workbookTableRole: z.enum(["primary", "secondary", "reference", "exercise", "summary", "note"]).optional(),
  workbookSummaryNote: z.string().max(500).optional(),
  workbookFormulas: z.record(z.string().max(64), z.string().max(4096)).optional(),
  workbookFormulaCount: z.number().int().nonnegative().optional(),
  workbookMissingCacheCount: z.number().int().nonnegative().optional(),
  workbookTotalSheets: z.number().int().nonnegative().optional(),
  workbookImportOptions: z
    .object({
      headerRow: z.number().int().min(0).max(1048576).optional(),
      startRow: z.number().int().min(1).max(1048576).optional(),
      maxRows: z.number().int().min(0).max(1048576).optional(),
      colStart: z.number().int().min(1).max(16384).optional(),
      colEnd: z.number().int().min(1).max(16384).optional(),
      headerOverride: z.array(z.string().max(200)).max(2000).optional(),
      excludeRows: z.array(z.number().int().min(1).max(1048576)).max(5000).optional(),
    })
    .optional(),
  beginnerGoal: z.enum(["complete", "clean", "understand", "dashboard", "report"]).optional(),
  beginnerDomain: z.string().max(100).optional(),
  beginnerImportKey: z.string().max(256).optional(),
  beginnerQuestions: z
    .array(
      z.object({
        question: z.string().max(1000),
        answer: z.string().max(10000),
        chart: z.enum(["line", "bar"]).optional(),
        result: z
          .object({
            columns: z.array(z.string().max(512)).length(2),
            rows: z.array(z.array(z.string().max(65536).nullable()).length(2)).max(100),
          })
          .optional(),
      }),
    )
    .max(30)
    .optional(),
  beginnerDashboard: z
    .object({
      filters: z
        .object({
          tableId: z.string().max(256).optional(),
          dateFrom: z.string().max(64).optional(),
          dateTo: z.string().max(64).optional(),
          categoryValue: z.string().max(512).optional(),
          dimension: z.string().max(512).optional(),
          values: z.array(z.string().max(512)).max(500).optional(),
          combine: z.boolean().optional(),
        })
        .optional(),
      hiddenCharts: z.array(z.string().max(256)).max(200).optional(),
      chartOrder: z.array(z.string().max(256)).max(200).optional(),
      chartStyles: z
        .record(z.string().max(256), z.object({ kind: z.string().max(64), color: z.string().max(64) }))
        .optional(),
    })
    .optional(),
  qualityRules: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
  businessAnalyses: z.array(z.unknown()).max(100).optional(),
  studioSource: z
    .object({
      active: z.string().max(256),
      sql: z.string().max(65_536),
      dependencies: z.array(DependencyRefSchema).max(200),
      views: z.array(z.unknown()).max(100).optional(),
      bound: z.array(z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])).max(200).optional(),
    })
    .optional(),
  techniqueAnalyses: z.array(z.unknown()).max(100).optional(),
  transformStep: PipelineStepSchema.optional(),
  step: z
    .object({
      label: z.string().max(500),
      affected: z.number().finite(),
      at: z.number().finite(),
    })
    .optional(),
  sheet: z.string().max(256).optional(),
  description: z.string().max(4000).optional(),
  columns: z.array(ColumnSchema).min(1).max(2000),
  rowCount: z.number().int().nonnegative(),
});

const BackupManifestSchema = z.object({
  version: z.literal(1),
  app: z.enum(["analyst", "analysislab", "cleanlytics"]),
  exportedAt: z.number().finite(),
  project: z.object({
    id: z.string().min(1).max(256),
    name: z.string().trim().min(1).max(200),
    opened: z.number().finite(),
    active: z.string().max(256).optional(),
    retailDemo: z.boolean().optional(),
    importHistory: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    importTemplates: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
    cleaningRecipes: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    pipelines: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
    model: z.record(z.string(), z.unknown()).optional(),
    visualizations: z.record(z.string(), z.unknown()).optional(),
    assistantConversations: z
      .array(z.object({ datasetId: z.string().max(256) }).passthrough())
      .max(100)
      .optional(),
    assistantActiveThreads: z.record(z.string().max(256), z.string().max(256)).optional(),
    assistantPreferences: z.record(z.string(), z.unknown()).optional(),
    reportBrandKits: z.array(BrandThemeSchema).max(20).optional(),
    reportDrafts: z.record(z.string().max(256), ReportSchema).optional(),
  }),
  datasets: z.array(DatasetSchema).max(1000),
  chats: chatArchive.optional(),
  files: z.record(
    z.string().min(1).max(256),
    z.object({
      path: z.string().min(1).max(512),
      bytes: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
    }),
  ),
});

export async function exportProjectBackup(projectId: string, includeChats = false) {
  const { project, datasets, blobs } = await exportProjectState(projectId);
  const bytesTotal = Array.from(blobs.values()).reduce((sum, blob) => sum + blob.size, 0);
  if (bytesTotal > MAX_BACKUP_BYTES) throw new BackupSizeError("This project exceeds the 512 MiB restore limit.");
  const files: Record<string, { path: string; bytes: number; sha256: string }> = {};
  const entries: Record<string, Uint8Array> = Object.create(null);

  for (const [key, blob] of blobs) {
    const baseSafeKey = key.replace(/[^a-zA-Z0-9_-]/g, "_") || "file";
    let safeKey = baseSafeKey;
    let suffix = 1;
    while (Object.hasOwn(entries, `files/${safeKey}.bin`)) {
      safeKey = `${baseSafeKey}_${suffix++}`;
    }
    const path = `files/${safeKey}.bin`;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files[key] = { path, bytes: bytes.byteLength, sha256: await sha256Hex(bytes) };
    entries[path] = bytes;
  }

  let chats: z.infer<typeof chatArchive> | undefined;
  if (includeChats) {
    const candidates = (await history()).filter((chat) => belongsToProject(chat, projectId, datasets));
    const validChats: z.infer<typeof chatArchive> = [];
    let skipped = 0;
    for (const chat of candidates) {
      const parsed = chatArchiveItem.safeParse(chat);
      if (parsed.success) validChats.push(parsed.data);
      else skipped += 1;
    }
    if (skipped > 0) {
      console.warn(`Skipped ${skipped} conversation(s) that failed backup validation.`);
    }
    chats = validChats;
  }

  const manifest = {
    version: 1 as const,
    app: "analyst" as const,
    exportedAt: Date.now(),
    project,
    datasets,
    files,
    chats,
  };
  entries["manifest.json"] = strToU8(JSON.stringify(manifest));

  if (bytesTotal + entries["manifest.json"].byteLength > MAX_BACKUP_BYTES) {
    throw new BackupSizeError("The backup including metadata exceeds the 512 MiB restore limit.");
  }
  const zipped = zipSync(entries, { level: 6 });
  const stem = project.name.trim().replace(/[<>:"/\\|?*]+/g, "_") || "analyst-project";
  return {
    blob: new Blob([new Uint8Array(zipped)], { type: "application/zip" }),
    filename: `${stem}.analyst.zip`,
  };
}

function unzipArchiveSafely(raw: Uint8Array): Record<string, Uint8Array> {
  if (raw.byteLength < 4 || raw[0] !== 0x50 || raw[1] !== 0x4b) {
    throw new Error("Invalid or corrupted project backup archive.");
  }
  const entries: Record<string, Uint8Array> = Object.create(null);
  let entryCount = 0;
  let declaredTotal = 0;
  let extractedTotal = 0;
  let abortError: Error | undefined;

  const fail = (err: Error) => {
    if (!abortError) abortError = err;
    throw abortError;
  };

  const unzipper = new Unzip((entry) => {
    if (abortError) return;
    entryCount += 1;
    if (entryCount > MAX_BACKUP_ENTRIES) {
      fail(new Error("Backup archive contains too many entries."));
    }
    if (entry.name !== "manifest.json" && !ALLOWED_ENTRY_RE.test(entry.name)) {
      fail(new Error("Backup archive contains a disallowed file path."));
    }
    if (Object.hasOwn(entries, entry.name)) {
      fail(new Error("Backup archive contains duplicate entries."));
    }
    if (entry.compression !== 0 && entry.compression !== 8) {
      fail(new Error("Unsupported compression method in backup archive."));
    }
    const declared = Math.max(entry.originalSize ?? 0, entry.size ?? 0);
    declaredTotal += declared;
    if (declaredTotal > MAX_BACKUP_BYTES) {
      fail(new BackupSizeError());
    }

    const chunks: Uint8Array[] = [];
    let entryBytes = 0;
    entry.ondata = (err, data, final) => {
      if (abortError) return;
      if (err) {
        fail(new Error("Invalid or corrupted project backup archive."));
      }
      entryBytes += data.byteLength;
      extractedTotal += data.byteLength;
      if (extractedTotal > MAX_BACKUP_BYTES) {
        chunks.length = 0;
        entry.terminate();
        fail(new BackupSizeError());
      }
      chunks.push(data);
      if (final) {
        const merged = new Uint8Array(entryBytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        chunks.length = 0;
        entries[entry.name] = merged;
      }
    };
    entry.start();
  });

  unzipper.register(UnzipPassThrough);
  unzipper.register(UnzipInflate);
  unzipper.push(raw, true);

  if (abortError) throw abortError;
  if (extractedTotal > MAX_BACKUP_BYTES) throw new BackupSizeError();
  return entries;
}

export async function importProjectBackup(file: File): Promise<Project> {
  if (!file.size) throw new Error("Choose a non-empty Analyst backup archive.");
  if (file.size > MAX_BACKUP_BYTES) {
    throw new BackupSizeError("Backup archive exceeds the 512 MiB local restore limit.");
  }
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipArchiveSafely(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    throw e instanceof BackupSizeError ? e : new Error("Invalid or corrupted project backup archive.");
  }

  const rawManifest = Object.hasOwn(entries, "manifest.json") ? entries["manifest.json"] : undefined;
  if (!rawManifest) throw new Error("Backup archive is missing manifest.json.");

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(strFromU8(rawManifest));
  } catch {
    throw new Error("Backup manifest is not valid JSON.");
  }
  if (hasDangerousKey(parsedJson)) {
    throw new Error("Backup manifest failed schema validation.");
  }

  const validated = BackupManifestSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("Backup manifest failed schema validation.");
  }
  const manifest = validated.data;

  const blobs = new Map<string, Blob>();
  for (const dataset of manifest.datasets) {
    if (dataset.projectId !== undefined && dataset.projectId !== manifest.project.id) {
      throw new Error(`Invalid project reference for ${dataset.name}.`);
    }
    const key = dataset.storageKey ?? dataset.id;
    const meta = Object.hasOwn(manifest.files, key) ? manifest.files[key] : undefined;
    if (!meta) throw new Error(`Backup archive is missing file metadata for ${dataset.name}.`);
    if (!ALLOWED_ENTRY_RE.test(meta.path)) {
      throw new Error(`Invalid archive file path for ${dataset.name}.`);
    }
    const bytes = Object.hasOwn(entries, meta.path) ? entries[meta.path] : undefined;
    if (!bytes || bytes.byteLength !== meta.bytes) {
      throw new Error(`Backup file data for ${dataset.name} is missing or corrupted.`);
    }
    if (meta.sha256 && (await sha256Hex(bytes)) !== meta.sha256.toLowerCase()) {
      throw new Error(`Backup integrity check failed for ${dataset.name}.`);
    }
    blobs.set(key, new Blob([new Uint8Array(bytes)]));
  }

  const datasets = manifest.datasets as Dataset[];
  const chats = manifest.chats ?? [];
  if (
    new Set(datasets.map((d) => d.id)).size !== datasets.length ||
    !chats.every((chat) => belongsToProject(chat, manifest.project.id, datasets))
  ) {
    throw new Error("Invalid backup dataset references.");
  }
  return restoreProjectState(
    manifest.project as Project,
    datasets,
    blobs,
    (projectId, ids, versions) => restoreChats(chats, projectId, ids, versions),
  );
}
