import { z } from "zod";
import type { Attachment, Chat } from "./chats";
import type { Dataset } from "./catalog";
import { methods, type Method } from "../analytics/research";

const reference = z.object({
  id: z.string(),
  name: z.string(),
  projectId: z.string(),
  storageKey: z.string(),
});
const result = z
  .object({
    columns: z.array(z.string()).max(16384),
    rows: z.array(z.array(z.string().nullable())).max(5000),
  })
  .refine((value) => value.rows.every((row) => row.length === value.columns.length));

export const chatArchive = z.array(
  z.object({
    title: z.string(),
    active: z.string().optional(),
    attachments: z.array(reference).min(1),
    turns: z.array(
      z.object({
        question: z.string(),
        source: reference,
        pinned: z.boolean().optional(),
        answer: z.object({
          text: z.string(),
          scope: z.string().optional(),
          versions: z.array(reference).optional(),
          route: z.enum(["report", "dashboard", "preview", "clean"]).optional(),
          sql: z.string().optional(),
          chart: z.string().optional(),
          result: result.optional(),
          figures: z
            .array(z.object({ title: z.string(), kind: z.string(), result, note: z.string() }))
            .max(6)
            .optional(),
        }),
        evidence: z
          .object({ at: z.number(), engine: z.string(), sourceRows: z.number().int().nonnegative() })
          .optional(),
        study: z
          .object({
            method: z.enum(Object.keys(methods) as Method[]),
            fields: z.array(z.string()),
            reference: z.number().optional(),
            sigma: z.number().optional(),
          })
          .optional(),
      }),
    ),
  }),
);

type Archived = z.infer<typeof chatArchive>[number];

export function belongsToProject(
  chat: Pick<Chat, "attachments" | "turns" | "active"> | Archived,
  projectId: string,
  datasets: Dataset[],
) {
  const sources = new Map(datasets.map((data) => [data.id, data.storageKey ?? data.id]));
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
        engine: "Imported · " + turn.evidence.engine,
      },
    })),
  }));
}
