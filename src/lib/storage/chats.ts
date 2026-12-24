import { bindCancellation } from "./cancellation";
import { openDB } from "idb";
import type { Answer } from "@/lib/agent/analyze";
import { catalog, type Dataset } from "./catalog";

export type Attachment = Pick<Dataset, "id" | "projectId" | "name" | "storageKey">;
export type Turn = {
  evidence?: { id: string; at: number; engine: string; sourceRows: number };
  study?: import("@/lib/analytics/research").Study;
  pinned?: boolean;
  question: string;
  answer: Answer;
  source: Attachment;
};
export type Chat = {
  id: string;
  title: string;
  updated: number;
  revision: number;
  attachments: Attachment[];
  active?: string;
  turns: Turn[];
};

export function blankChat(): Chat {
  return { id: crypto.randomUUID(), title: "", updated: Date.now(), revision: 0, attachments: [], turns: [] };
}

const prefix = "analyst.chat.";
const marker = "analyst.historyMigrated";

// Keep restores atomic with the project and its remapped dataset versions.
async function database() {
  const db = await catalog();
  if (await db.get("preferences", marker)) return db;
  const legacy = await openDB("analyst-conversations", 1, {
    upgrade(old) {
      old.createObjectStore("chats", { keyPath: "id" });
    },
  });
  try {
    const previous: Chat[] = await legacy.getAll("chats");
    const tx = db.transaction("preferences", "readwrite");
    if (!(await tx.store.get(marker))) {
      for (const chat of previous) await tx.store.put(JSON.stringify(chat), prefix + chat.id);
      await tx.store.put("1", marker);
    }
    await tx.done;
    await legacy.clear("chats");
  } finally {
    legacy.close();
  }
  return db;
}

export async function history(): Promise<Chat[]> {
  const db = await database();
  const records = await db.getAll("preferences", IDBKeyRange.bound(prefix, prefix + "\uffff"));
  return records.map((record) => JSON.parse(record));
}

export async function saveChat(chat: Chat, remove = false, signal?: AbortSignal) {
  const db = await database();
  signal?.throwIfAborted();
  const tx = db.transaction(["preferences", "datasets"], "readwrite");
  const records = tx.objectStore("preferences");
  bindCancellation(tx, signal);
  const key = prefix + chat.id;
  const stored = await records.get(key);
  signal?.throwIfAborted();
  const previous: Chat | undefined = stored ? JSON.parse(stored) : undefined;
  if ((previous?.revision ?? 0) !== chat.revision) {
    throw new Error("This conversation changed elsewhere. Reload before continuing.");
  }
  // Validate new evidence in the same transaction as its write. Keep older snapshots readable.
  for (const turn of chat.turns.slice(previous?.turns.length ?? 0)) {
    for (const source of [turn.source, ...(turn.answer.versions ?? [])]) {
      const data = await tx.objectStore("datasets").get(source.id);
      if (!data || data.storageKey !== source.storageKey || data.projectId !== source.projectId)
        throw new Error("The source changed before saving. Attach the current version and retry.");
    }
  }
  signal?.throwIfAborted();
  const next = { ...chat, revision: chat.revision + 1, updated: Date.now() };
  if (remove) await records.delete(key);
  else await records.put(JSON.stringify(next), key);
  await tx.done;
  return next;
}

export async function prepareWorkspaceClear() {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("analyst.draft.")) sessionStorage.removeItem(key);
  sessionStorage.removeItem("analyst.current");
  await database();
}
