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
const home = "local-workspace";
let migrating: Promise<Awaited<ReturnType<typeof catalog>>> | undefined;

// Keep restores atomic with the project and its remapped dataset versions.
function database(): Promise<Awaited<ReturnType<typeof catalog>>> {
  return (migrating ??= (async () => {
    const db = await catalog();
    if (await db.get("preferences", marker)) return db;
    let hasLegacy = true;
    if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
      try {
        const list = await indexedDB.databases();
        hasLegacy = list.some((entry) => entry.name === "analyst-conversations");
      } catch {
        hasLegacy = true;
      }
    }
    if (!hasLegacy) {
      const tx = db.transaction("preferences", "readwrite");
      if (!(await tx.store.get(marker))) await tx.store.put("1", marker);
      await tx.done;
      return db;
    }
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
  })().catch((error) => {
    migrating = undefined;
    throw error;
  }));
}

export async function history(): Promise<Chat[]> {
  const db = await database();
  const records = await db.getAll("preferences", IDBKeyRange.bound(prefix, prefix + "\uffff"));
  const chats: Chat[] = [];
  for (const record of records) {
    try {
      const parsed = JSON.parse(record);
      if (parsed && typeof parsed === "object" && typeof parsed.id === "string" && Array.isArray(parsed.turns)) {
        chats.push(parsed as Chat);
      }
    } catch {
      // Skip corrupt conversation records so healthy chats remain accessible.
    }
  }
  return chats;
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
  let previous: Chat | undefined;
  if (stored) {
    try {
      previous = JSON.parse(stored) as Chat;
    } catch {
      previous = undefined;
    }
  }
  if ((previous?.revision ?? 0) !== chat.revision) {
    throw new Error("This conversation changed elsewhere. Reload before continuing.");
  }
  if (!remove) {
    const attachedIds = new Set(chat.attachments.map((source) => source.id));
    if (chat.active && !attachedIds.has(chat.active)) {
      throw new Error("The active attachment is not part of this conversation.");
    }
    const previousAttachmentKeys = new Set(
      (previous?.attachments ?? []).map(
        (source) => `${source.projectId ?? home}\0${source.id}\0${source.storageKey ?? source.id}`,
      ),
    );
    const validateRef = async (source: Attachment) => {
      const data = await tx.objectStore("datasets").get(source.id);
      if (
        !data ||
        (data.storageKey ?? data.id) !== (source.storageKey ?? source.id) ||
        (data.projectId ?? home) !== (source.projectId ?? home)
      ) {
        throw new Error("The source changed before saving. Attach the current version and retry.");
      }
    };
    for (const source of chat.attachments) {
      const refKey = `${source.projectId ?? home}\0${source.id}\0${source.storageKey ?? source.id}`;
      if (!previousAttachmentKeys.has(refKey)) await validateRef(source);
    }
    // Validate new evidence in the same transaction as its write. Keep older snapshots readable.
    for (const turn of chat.turns.slice(previous?.turns.length ?? 0)) {
      for (const source of [turn.source, ...(turn.answer.versions ?? [])]) {
        await validateRef(source);
      }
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
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith("analyst.draft.")) sessionStorage.removeItem(key);
    sessionStorage.removeItem("analyst.current");
  } catch {
    /* sessionStorage may be unavailable in restricted contexts. */
  }
  await database();
}
