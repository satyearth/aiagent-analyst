"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import type { AssistantPreferences, AssistantThread } from "@/lib/data/assistant-schema";
import { ASSISTANT_DOMAIN_LIBRARIES } from "@/lib/data/assistant-domains";
import type { Dataset } from "@/lib/data/catalog";

export async function inspectWebLlmStorage() {
  const cachesFound: string[] = [];
  if (typeof caches !== "undefined") {
    for (const k of await caches.keys()) {
      if (/webllm|mlc/i.test(k)) cachesFound.push(`Cache: ${k}`);
    }
  }
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    for (const db of await indexedDB.databases()) {
      if (db.name && /webllm|mlc/i.test(db.name)) cachesFound.push(`IndexedDB: ${db.name}`);
    }
  }
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  return {
    cachesFound,
    usageMb: est?.usage ? Math.round(est.usage / (1024 * 1024)) : undefined,
    quotaMb: est?.quota ? Math.round(est.quota / (1024 * 1024)) : undefined,
  };
}

export async function purgeWebLlmCaches() {
  if (typeof caches !== "undefined") {
    for (const k of await caches.keys()) {
      if (/webllm|mlc/i.test(k)) await caches.delete(k);
    }
  }
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    for (const db of await indexedDB.databases()) {
      if (db.name && /webllm|mlc/i.test(db.name)) {
        await new Promise<void>(resolve => {
          const req = indexedDB.deleteDatabase(db.name!);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        });
      }
    }
  }
}

export function ConversationSidebar({
  threads,
  activeId,
  search,
  onSearch,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: {
  threads: AssistantThread[];
  activeId: string;
  search: string;
  onSearch: (q: string) => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const { prompt, confirm } = useWorkspaceDialog();
  const q = search.trim().toLowerCase();
  const visible = q
    ? threads.filter(
        t =>
          t.title.toLowerCase().includes(q) ||
          t.messages.some(m => m.question.toLowerCase().includes(q) || m.answer.toLowerCase().includes(q)),
      )
    : threads;

  return (
    <section className="ai-threads" aria-label="Conversation history">
      <div className="ai-toolbar">
        <strong>Conversations ({threads.length})</strong>
        <div className="ai-thread-row">
          <input
            aria-label="Search conversations"
            placeholder="Search chats…"
            value={search}
            onChange={e => onSearch(e.target.value)}
          />
          <button type="button" className="ws-tool" onClick={onCreate}>New chat</button>
        </div>
      </div>
      <div className="ai-thread-row">
        {visible.map(t => (
          <div key={t.id} className="ai-thread-chip" data-active={t.id === activeId}>
            <button type="button" onClick={() => onSelect(t.id)}>{t.title}</button>
            <small>({t.messages.length})</small>
            <button
              type="button"
              title="Rename chat"
              aria-label={`Rename ${t.title}`}
              onClick={async () => {
                const next = (await prompt("Rename conversation", t.title))?.trim();
                if (next) onRename(t.id, next);
              }}
            >
              Edit
            </button>
            {threads.length > 1 && (
              <button
                type="button"
                title="Delete chat"
                aria-label={`Delete ${t.title}`}
                onClick={async () => {
                  if (await confirm(`Delete conversation "${t.title}"?`, "Delete conversation", true)) onDelete(t.id);
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
        {!visible.length && <small>No matching conversations.</small>}
      </div>
    </section>
  );
}

export function AssistantPreferencesAndDomains({
  data,
  prefs,
  domainId,
  disabled,
  onChangePrefs,
  onChangeDomain,
  onAsk,
}: {
  data: Dataset;
  prefs: AssistantPreferences;
  domainId: string;
  disabled: boolean;
  onChangePrefs: (next: AssistantPreferences) => void;
  onChangeDomain: (id: string) => void;
  onAsk: (prompt: string) => void;
}) {
  const domain = ASSISTANT_DOMAIN_LIBRARIES.find(d => d.id === domainId) ?? ASSISTANT_DOMAIN_LIBRARIES[0];
  const domainPrompts = domain.build(data);

  return (
    <>
      <details>
        <summary>10 Domain Question Libraries ({domain.label})</summary>
        <div style={{ display: "grid", gap: 8, paddingTop: 8 }}>
          <label>
            Business domain
            <select aria-label="Domain question library" value={domain.id} onChange={e => onChangeDomain(e.target.value)}>
              {ASSISTANT_DOMAIN_LIBRARIES.map(d => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          </label>
          <div className="ws-prompt-chips" aria-label="Domain prompts">
            {domainPrompts.map(p => (
              <button key={p} type="button" disabled={disabled} onClick={() => onAsk(p)}>
                {p}
              </button>
            ))}
          </div>
        </div>
      </details>

      <details>
        <summary>Assistant preferences &amp; context controls</summary>
        <div className="ai-meta-grid" style={{ paddingTop: 8 }}>
          <label>
            Response language
            <select
              aria-label="Assistant language"
              value={prefs.language}
              onChange={e => onChangePrefs({ ...prefs, language: e.target.value as AssistantPreferences["language"] })}
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="bilingual">Bilingual (EN + HI)</option>
            </select>
          </label>
          <label>
            Detail level
            <select
              aria-label="Assistant detail level"
              value={prefs.detailLevel}
              onChange={e => onChangePrefs({ ...prefs, detailLevel: e.target.value as AssistantPreferences["detailLevel"] })}
            >
              <option value="concise">Concise</option>
              <option value="detailed">Detailed (facts + steps + SQL notes)</option>
            </select>
          </label>
          <label>
            Context window turns
            <select
              aria-label="Context turn limit"
              value={prefs.contextLimit}
              onChange={e => onChangePrefs({ ...prefs, contextLimit: Number(e.target.value) })}
            >
              <option value={4}>Last 4 turns</option>
              <option value={8}>Last 8 turns</option>
              <option value={12}>Last 12 turns</option>
            </select>
          </label>
        </div>
      </details>
    </>
  );
}
