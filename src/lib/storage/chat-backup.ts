import { z } from "zod";
import type { Attachment, Chat } from "./chats";
import type { Dataset } from "./catalog";
import { methods, type Method } from "../analytics/research";

const reference = z.object({
  id: z.string().min(1).max(256),
  name: z.string().max(512),
  projectId: z.string().min(1).max(256),
  storageKey: z.string().min(1).max(256),
});
const result = z
  .object({
    columns: z.array(z.string().max(512)).max(500),
    rows: z.array(z.array(z.string().max(65536).nullable())).max(5000),
  })
  .refine(
    (value) =>
      value.rows.every((row) => row.length === value.columns.length) &&
      value.columns.length * value.rows.length <= 200000,
  );

export const chatArchiveItem = z.object({
  title: z.string().max(200),
  active: z.string().max(256).optional(),
  attachments: z.array(reference).min(1).max(200),
  turns: z
    .array(
      z.object({
        question: z.string().max(8192),
        source: reference,
        pinned: z.boolean().optional(),
        answer: z.object({
          text: z.string().max(65536),
          scope: z.string().max(4096).optional(),
          versions: z.array(reference).max(200).optional(),
          route: z.enum(["report", "dashboard", "preview", "clean"]).optional(),
          sql: z.string().max(8192).optional(),
          chart: z.string().max(64).optional(),
          result: result.optional(),
          figures: z
            .array(
              z.object({
                title: z.string().max(500),
                kind: z.string().max(64),
                result,
                note: z.string().max(4096),
              }),
            )
            .max(6)
            .optional(),
        }),
        evidence: z
          .object({
            at: z.number().finite(),
            engine: z.string().max(256),
            sourceRows: z.number().int().nonnegative(),
          })
          .optional(),
        study: z
          .object({
            method: z.enum(Object.keys(methods) as Method[]),
            fields: z.array(z.string().max(512)).max(16),
            reference: z.number().finite().optional(),
            sigma: z.number().finite().optional(),
          })
          .optional(),
      }),
    )
    .max(500),
});

export const chatArchive = z.array(chatArchiveItem);

type Archived = z.infer<typeof chatArchiveItem>;

export function belongsToProject(
  chat: Pick<Chat, "attachments" | "turns" | "active"> | Archived,
  projectId: string,
  datasets: Dataset[],
) {
  const sources = new Map(
    datasets
      .filter((data) => (data.projectId ?? "local-workspace") === projectId)
      .map((data) => [data.id, data.storageKey ?? data.id]),
  );
  const valid = (ref: Attachment) =>
    ref.projectId === projectId && sources.has(ref.id) && sources.get(ref.id) === ref.storageKey;
  const attached = new Set(chat.attachments.map((ref) => ref.id));
  return (
    chat.attachments.length > 0 &&
    (!chat.active || attached.has(chat.active)) &&
    chat.attachments.every(valid) &&
    chat.turns.every(
      (turn) =>
        attached.has(turn.source.id) && valid(turn.source) && (turn.answer.versions ?? []).every(valid),
    )
  );
}

export function restoreChats(
  chats: Archived[],
  projectId: string,
  ids: Map<string, string>,
  versions: Map<string, { after: string }>,
): Chat[] {
  const remap = (ref: Attachment) => ({
    ...ref,
    projectId,
    id: ids.get(ref.id)!,
    storageKey: versions.get(ref.id)!.after,
  });
  return chats.map((chat) => ({
    ...chat,
    id: crypto.randomUUID(),
    updated: Date.now(),
    revision: 1,
    active: chat.active ? ids.get(chat.active) : undefined,
    attachments: chat.attachments.map(remap),
    turns: chat.turns.map((turn) => ({
      ...turn,
      source: remap(turn.source),
      answer: { ...turn.answer, versions: turn.answer.versions?.map(remap) },
      evidence: turn.evidence && {
        ...turn.evidence,
        id: crypto.randomUUID(),
        engine: turn.evidence.engine.startsWith("Imported · ")
          ? turn.evidence.engine
          : "Imported · " + turn.evidence.engine,
      },
    })),
  }));
}
