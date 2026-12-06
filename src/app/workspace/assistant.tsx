"use client";

import { useWorkspaceDialog } from "./workspace-dialog";
import { ImportState } from "./workspace-state";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDatasets } from "./datasets";
import { editDataset, emptyBook, readDataset, readProject, type Dataset, type Project } from "@/lib/data/catalog";
import { answer, summarizeConversation, type Message } from "@/lib/data/assistant";
import { buildSchemaSuggestions } from "@/lib/data/assistant-domains";
import {
  DEFAULT_ASSISTANT_PREFERENCES,
  sanitizeUntrustedText,
  type AssistantPreferences,
  type AssistantThread,
} from "@/lib/data/assistant-schema";
import { newWidget, querySchema } from "@/lib/data/boards";
import { recommend } from "@/lib/data/analytics";
import { snapshot } from "@/lib/data/cleaning";
import { emptyVizLibrary, newVisualization, type ChartKind, type Visualization } from "@/lib/data/visualization-config";
import { SUPPORTED_LOCAL_MODELS } from "@/lib/data/model.worker";
import { Chart, ResultTable } from "./chart";
import {
  AssistantPreferencesAndDomains,
  ConversationSidebar,
  inspectWebLlmStorage,
  purgeWebLlmCaches,
} from "./assistant-panels";
import "./assistant.css";

function newThread(data: Dataset, initialMessages: Message[] = []): AssistantThread {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: `${data.name.replace(/\.[^.]+$/, "")} chat`,
    datasetId: data.id,
    datasetName: data.name,
    datasetVersion: data.step?.label ?? `v0 (${data.rowCount} rows)`,
    createdAt: now,
    updatedAt: now,
    messages: initialMessages,
    summary: summarizeConversation(initialMessages),
  };
}

function buildCleanedRecord(draft: Dataset, source: Dataset, op: string, affected: number): Dataset {
  return {
    ...draft,
    name: `${source.name} · cleaned (${op})`,
    parentId: source.id,
    rootOriginalId: source.rootOriginalId ?? source.id,
    dependsOn: [source.id],
    qualityRules: source.qualityRules,
    step: { label: `Assistant · ${op}`, affected, at: Date.now() },
  };
}

export function Assistant() {
  const { active, project, updateProject, save } = useDatasets();
  const [globalNotice, setGlobalNotice] = useState("");
  return (
    <>
      <header className="ws-page-head">
        <div>
          <h1>Smart Assistant</h1>
          <p>Ask natural-language questions, run validated local DuckDB SQL, and generate charts without leaving your browser.</p>
        </div>
      </header>
      {globalNotice && <p role="status">{globalNotice}</p>}
      {active ? (
        <Conversation
          key={active.id}
          data={active}
          project={project}
          updateProject={updateProject}
          saveCleanedDataset={save}
          onGlobalNotice={setGlobalNotice}
        />
      ) : (
        <ImportState module="smart-assistant" message="Ask questions about an imported dataset using the local assistant." action="Import a dataset to ask a question" />
      )}
    </>
  );
}

function Conversation({
  data,
  project,
  updateProject,
  saveCleanedDataset,
  onGlobalNotice,
}: {
  data: Dataset;
  project?: Project;
  updateProject: (change: (p: Project) => Partial<Project>) => Promise<Project>;
  saveCleanedDataset: (d: Dataset, file: File) => Promise<void>;
  onGlobalNotice: (msg: string) => void;
}) {
  const { confirm } = useWorkspaceDialog();
  const [threads, setThreads] = useState<AssistantThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState("");
  const [searchChats, setSearchChats] = useState("");
  const [prefs, setPrefs] = useState<AssistantPreferences>(
    project?.assistantPreferences ?? DEFAULT_ASSISTANT_PREFERENCES,
  );
  const [domainId, setDomainId] = useState("sales");

  const [question, setQuestion] = useState("");
  const [model, setModel] = useState(SUPPORTED_LOCAL_MODELS[0]);
  const [gpu, setGpu] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [streamPreview, setStreamPreview] = useState("");
  const [loadProgress, setLoadProgress] = useState<number>();
  const [storageInfo, setStorageInfo] = useState<{ cachesFound: string[]; usageMb?: number; quotaMb?: number }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const worker = useRef<Worker | null>(null);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<{ resolve: (s: string) => void; reject: (e: Error) => void } | null>(null);

  const suggestions = useMemo(() => buildSchemaSuggestions(data), [data]);

  const activeThread = useMemo(
    () => threads.find(t => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId],
  );
  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);

  const refreshStorage = useCallback(() => {
    void inspectWebLlmStorage().then(setStorageInfo).catch(() => {});
  }, []);

  useEffect(() => {
    let live = true;
    Promise.all([
      readDataset(data.id),
      project?.id ? readProject(project.id) : Promise.resolve(undefined),
    ])
      .then(([dsRecord, projRecord]) => {
        if (!live) return;
        const legacyMsgs = dsRecord?.conversation ?? [];
        const existingThreads = (projRecord?.assistantConversations ?? []).filter(t => t.datasetId === data.id);
        const initialThreads = existingThreads.length ? existingThreads : [newThread(data, legacyMsgs)];
        const savedId = projRecord?.assistantActiveThreads?.[data.id];
        const chosenId = (savedId && initialThreads.some(t => t.id === savedId) ? savedId : initialThreads[0].id);
        setThreads(initialThreads);
        setActiveThreadId(prev => (prev && initialThreads.some(t => t.id === prev) ? prev : chosenId));
        if (projRecord?.assistantPreferences) setPrefs(projRecord.assistantPreferences);
      })
      .catch(e => {
        if (live) setError(String(e));
      });

    navigator.gpu?.requestAdapter().then(a => { if (live) setGpu(!!a); }).catch(() => {});
    refreshStorage();
    return () => {
      live = false;
      worker.current?.terminate();
      controller.current?.abort();
      pending.current?.reject(new Error("Cancelled."));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.id, project?.id, refreshStorage]);

  async function persistThreads(nextDatasetThreads: AssistantThread[], activeId = activeThreadId) {
    setThreads(nextDatasetThreads);
    const chosen = nextDatasetThreads.find(t => t.id === activeId) ?? nextDatasetThreads[0];
    if (chosen) {
      setActiveThreadId(chosen.id);
      await editDataset(data.id, () => ({ conversation: chosen.messages.slice(-50) }));
    }
    if (project?.id) {
      await updateProject(p => {
        const others = (p.assistantConversations ?? []).filter(t => t.datasetId !== data.id);
        return {
          assistantConversations: [...nextDatasetThreads, ...others].slice(0, 100),
          assistantActiveThreads: chosen ? { ...(p.assistantActiveThreads ?? {}), [data.id]: chosen.id } : p.assistantActiveThreads,
        };
      });
    }
  }

  function updatePreferences(next: AssistantPreferences) {
    setPrefs(next);
    if (project?.id) {
      void updateProject(() => ({ assistantPreferences: next }));
    }
  }

  function stop() {
    worker.current?.terminate();
    worker.current = null;
    pending.current?.reject(new Error("Cancelled."));
    pending.current = null;
    controller.current?.abort();
    setReady(false);
    setBusy("");
    setStreamPreview("");
    setLoadProgress(undefined);
  }

  function load() {
    stop();
    setError("");
    setNotice("");
    setBusy("Starting local WebGPU model download…");
    setLoadProgress(0);
    const w = new Worker(new URL("../../lib/data/model.worker.ts", import.meta.url));
    worker.current = w;
    w.onerror = e => {
      setError(e.message || "Model worker failed. Continuing with deterministic rule-based SQL fallback.");
      stop();
    };
    w.onmessage = ({ data: r }) => {
      if (r.error) {
        setError(String(r.error));
        stop();
      } else if (r.progress) {
        setBusy(r.progress);
        if (typeof r.ratio === "number") setLoadProgress(Math.round(r.ratio * 100));
      } else if (r.ready) {
        setReady(true);
        setBusy("");
        setLoadProgress(100);
        setNotice(`Loaded ${model} locally in WebGPU cache.`);
        refreshStorage();
      } else if (typeof r.delta === "string") {
        setStreamPreview(prev => prev + r.delta);
      } else if (typeof r.sql === "string") {
        pending.current?.resolve(r.sql);
        pending.current = null;
      }
    };
    w.postMessage({ model });
  }

  async function clearCache() {
    stop();
    await purgeWebLlmCaches();
    refreshStorage();
    setNotice("Cleared locally cached WebGPU model weights.");
  }

  async function ask(promptOverride?: string) {
    const q = (promptOverride ?? question).trim();
    if (!q) return;
    const c = new AbortController();
    controller.current = c;
    setBusy("Analyzing locally…");
    setStreamPreview("");
    setError("");
    setNotice("");
    const timer = setTimeout(() => {
      c.abort();
      pending.current?.reject(new Error("Question timed out."));
      if (pending.current) stop();
    }, 60000);

    try {
      let modelSql: string | undefined;
      if (ready && worker.current && !/clean|quality|missing|anomal|outlier|dashboard|forecast|pareto|cluster|formula|measure|explain/i.test(q)) {
        setBusy("Streaming local WebGPU query plan…");
        try {
          modelSql = await new Promise<string>((resolve, reject) => {
            pending.current = { resolve, reject };
            worker.current!.postMessage({ question: q, columns: data.columns });
          });
        } catch (workerErr) {
          // Automatic deterministic fallback if model inference fails mid-turn
          if (c.signal.aborted) throw workerErr;
          setNotice("Local WebGPU inference fell back cleanly to deterministic SQL rules.");
          modelSql = undefined;
        }
      }

      const contextSlice = messages.slice(-prefs.contextLimit);
      const m = await answer(data, q, c.signal, modelSql, {
        history: contextSlice,
        project,
        preferences: prefs,
        onProgress: msg => setBusy(msg),
      });
      c.signal.throwIfAborted();

      const cur = activeThread ?? newThread(data, []);
      const updatedMsgs = [...cur.messages, m].slice(-50);
      const updatedThread: AssistantThread = {
        ...cur,
        datasetName: data.name,
        datasetVersion: data.step?.label ?? `Original (${data.rowCount} rows)`,
        updatedAt: Date.now(),
        messages: updatedMsgs,
        summary: summarizeConversation(updatedMsgs),
      };
      const nextList = threads.some(t => t.id === updatedThread.id)
        ? threads.map(t => (t.id === updatedThread.id ? updatedThread : t))
        : [updatedThread, ...threads];
      await persistThreads(nextList, updatedThread.id);
      if (!promptOverride) setQuestion("");
    } catch (e) {
      setError(String(e));
    } finally {
      clearTimeout(timer);
      setBusy("");
      setStreamPreview("");
    }
  }

  async function remove(id?: string) {
    try {
      const cur = activeThread ?? newThread(data, []);
      const nextMsgs = id ? cur.messages.filter(m => m.id !== id) : [];
      const updated: AssistantThread = {
        ...cur,
        updatedAt: Date.now(),
        messages: nextMsgs,
        summary: summarizeConversation(nextMsgs),
      };
      const nextList = threads.map(t => (t.id === updated.id ? updated : t));
      await persistThreads(nextList, updated.id);
    } catch (e) {
      setError(String(e));
    }
  }

  async function pinToDashboard(m: Message) {
    if (!m.sql || !(await confirm("Add this query and chart to the current dashboard?", "Add chart"))) return;
    try {
      const q = { id: crypto.randomUUID(), name: m.question, sql: m.sql };
      const schema = await querySchema(data, q);
      await editDataset(data.id, d => {
        const items = [...(d.boards?.items ?? [])];
        const index = items.findIndex(b => b.id === d.boards?.active);
        const board = index < 0 ? { id: crypto.randomUUID(), name: "Assistant charts", filters: [], widgets: [] } : items[index];
        const w = newWidget(schema, Math.max(0, ...board.widgets.map(w => w.y + w.h)));
        w.mapping = recommend(schema);
        w.mapping.kind = m.chartKind ?? m.mapping?.kind ?? w.mapping.kind;
        w.queryId = q.id;
        w.title = m.question;
        items[index < 0 ? items.length : index] = { ...board, widgets: [...board.widgets, w] };
        const book = d.queries ?? emptyBook;
        return { boards: { active: board.id, items }, queries: { ...book, saved: [...book.saved, q] } };
      });
      setNotice("Chart added to Dashboard Builder.");
    } catch (e) {
      setError(String(e));
    }
  }

  async function saveToVisualizationStudio(m: Message) {
    if (!project?.id) return;
    try {
      const kind: ChartKind = (m.chartKind ?? (m.mapping?.kind as ChartKind) ?? "bar");
      const viz: Visualization = newVisualization(data, kind, {
        category: m.mapping?.dimension ? [{ field: m.mapping.dimension, agg: "none" }] : [],
        value: m.mapping?.measure
          ? [{ field: m.mapping.measure, agg: (m.mapping.aggregation as "sum" | "avg" | "min" | "max" | "count") || "sum" }]
          : [],
      });
      viz.title = sanitizeUntrustedText(m.question, 120) || "Assistant visualization";
      const now = Date.now();
      await updateProject(p => {
        const lib = p.visualizations ?? emptyVizLibrary;
        const nextItem = {
          id: crypto.randomUUID(),
          created: now,
          changed: now,
          favorite: false,
          tags: ["assistant"],
          folder: "",
          config: viz,
          history: [{ at: now, config: viz }],
        };
        return { visualizations: { ...lib, items: [...lib.items, nextItem].slice(-100) } };
      });
      setNotice(`Saved "${viz.title}" to Visualization Studio.`);
    } catch (e) {
      setError(String(e));
    }
  }

  async function saveToSqlEditor(m: Message) {
    if (!m.sql) return;
    try {
      await editDataset(data.id, d => {
        const book = d.queries ?? emptyBook;
        const item = {
          id: crypto.randomUUID(),
          name: sanitizeUntrustedText(m.question, 80) || "Assistant query",
          sql: m.sql!,
          tags: ["assistant"],
        };
        return { queries: { ...book, saved: [...book.saved, item] } };
      });
      setNotice("Saved SQL query to SQL Editor.");
    } catch (e) {
      setError(String(e));
    }
  }

  async function confirmSaveDashboard(m: Message) {
    if (!m.dashboardProposal || !(await confirm(`Create dashboard "${m.dashboardProposal.board.name}" in Dashboard Builder?`, "Create dashboard"))) return;
    try {
      const newBoard = m.dashboardProposal.board;
      await editDataset(data.id, d => {
        const prev = d.boards ?? { active: newBoard.id, items: [] };
        return { boards: { ...prev, active: newBoard.id, items: [...prev.items, newBoard] } };
      });
      setNotice(`Dashboard "${newBoard.name}" saved to Dashboard Builder.`);
    } catch (e) {
      setError(String(e));
    }
  }

  async function confirmSaveMeasure(m: Message) {
    if (!m.formulaProposal || !(await confirm(`Save calculated measure "${m.formulaProposal.name}" to dashboards?`, "Save measure"))) return;
    try {
      const f = m.formulaProposal;
      await editDataset(data.id, d => {
        const prev = d.boards ?? { active: "", items: [] };
        const items = prev.items.length
          ? prev.items.map((b, i) => (i === 0 ? { ...b, measures: [...(b.measures ?? []), f] } : b))
          : [{ id: crypto.randomUUID(), name: "Measures board", filters: [], widgets: [], measures: [f] }];
        return { boards: { ...prev, active: prev.active || items[0].id, items } };
      });
      setNotice(`Calculated measure "${f.name}" saved to Dashboard Builder.`);
    } catch (e) {
      setError(String(e));
    }
  }

  async function confirmApplyCleaning(m: Message) {
    if (!m.cleaningProposal) return;
    if (!(await confirm(`Create a new cleaned dataset version applying: ${m.cleaningProposal.summary}`, "Create cleaned snapshot"))) return;
    setBusy("Creating cleaned snapshot locally…");
    try {
      const step = m.cleaningProposal.step;
      const engine = await import("@/lib/data/engine");
      const file = await snapshot(data, step);
      const { dataset: draft } = await engine.inspectWithMeta(file, undefined, undefined, true);
      await saveCleanedDataset(buildCleanedRecord(draft, data, step.op, m.cleaningProposal.affectedCount), file);
      onGlobalNotice(`Created new cleaned dataset snapshot for "${step.op}". Original preserved.`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function copyAnswer(m: Message) {
    const text = [
      `Question: ${m.question}`,
      `Answer: ${m.answer}`,
      m.sql ? `SQL: ${m.sql}` : "",
      m.facts?.length ? `Facts:\n- ${m.facts.join("\n- ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied answer and evidence to clipboard.");
    } catch {
      setNotice("Clipboard unavailable in this context.");
    }
  }

  return (
    <section className="ws-panel ws-data ws-controls ai-shell">
      <div className="ws-bar">
        <div>
          <h2 style={{ border: 0, padding: 0 }}>
            {data.name} · {ready ? "Local AI" : "Built-in assistant"} mode
          </h2>
          <p>Ask a question about this dataset. Your questions and results stay on this device.</p>
        </div>
        <div className="ai-thread-row">
          <span className="ws-badge">{data.step?.label ?? `Original (${data.rowCount} rows)`}</span>
          <span className={`ws-badge ${ready ? "ws-badge-ok" : ""}`}>
            {ready ? `WebGPU (${model.split("-")[0]})` : "Built-in assistant"}
          </span>
        </div>
      </div>

      <ConversationSidebar
        threads={threads}
        activeId={activeThread?.id ?? ""}
        search={searchChats}
        onSearch={setSearchChats}
        onSelect={id => {
          setActiveThreadId(id);
          void persistThreads(threads, id);
        }}
        onCreate={() => {
          const t = newThread(data, []);
          void persistThreads([t, ...threads], t.id);
        }}
        onRename={(id, title) => {
          void persistThreads(threads.map(t => (t.id === id ? { ...t, title } : t)));
        }}
        onDelete={id => {
          const remaining = threads.filter(t => t.id !== id);
          void persistThreads(remaining.length ? remaining : [newThread(data, [])]);
        }}
      />

      <fieldset className="ai-composer">
        <label>
          Dataset question
          <input
            maxLength={2000}
            value={question}
            onChange={e => setQuestion(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !busy && question.trim()) void ask();
            }}
            placeholder="Average revenue by region (supports English & Hindi)"
          />
        </label>
        <button className="ws-primary" disabled={!!busy || !question.trim()} onClick={() => void ask()}>
          Ask
        </button>
        {busy && <button onClick={stop}>Cancel</button>}
        {!!messages.length && (
          <button
            onClick={async () => {
              if (await confirm("Clear this dataset’s conversation?", "Clear conversation", true)) void remove();
            }}
          >
            Clear history
          </button>
        )}
      </fieldset>

      <div className="ws-prompt-chips" aria-label="Suggested questions">
        {suggestions.map(s => (
          <button key={s} type="button" disabled={!!busy} onClick={() => void ask(s)}>
            {s}
          </button>
        ))}
      </div>

      {activeThread?.summary && messages.length > 4 && (
        <details>
          <summary>Compact conversation summary ({messages.length} turns · context window {prefs.contextLimit})</summary>
          <p style={{ fontSize: "0.85rem", marginTop: 6 }}>{activeThread.summary}</p>
        </details>
      )}

      <details>
        <summary>Optional WebGPU model</summary>
        <p>
          {gpu
            ? "WebGPU adapter available."
            : "WebGPU unavailable. Rule-based questions run locally."}{" "}
          Model weights require hundreds of MB of storage and GPU memory. Downloading weights transfers public CDN model files ONLY; your datasets, schemas, and prompts never leave this device.
        </p>
        <fieldset>
          <label>
            Model
            <select disabled={!!busy || ready} value={model} onChange={e => setModel(e.target.value)}>
              {SUPPORTED_LOCAL_MODELS.map(m => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <button disabled={!gpu || !!busy || ready} onClick={load}>
            Download or load cached model
          </button>
          {ready && <button onClick={stop}>Unload model</button>}
          {!!storageInfo?.cachesFound.length && (
            <button type="button" onClick={() => void clearCache()}>
              Clear cached model weights
            </button>
          )}
        </fieldset>
        {typeof loadProgress === "number" && (
          <div className="ai-progress-track" role="progressbar" aria-label="Model download progress" aria-valuenow={Math.min(100, Math.max(0, loadProgress))}>
            <div className="ai-progress-bar" style={{ width: `${Math.min(100, loadProgress)}%` }} />
          </div>
        )}
        {storageInfo && (
          <small style={{ color: "var(--soft)" }}>
            Browser storage used: {storageInfo.usageMb ?? 0} MB
            {storageInfo.quotaMb ? ` of ${storageInfo.quotaMb} MB` : ""} · Cached AI stores: {storageInfo.cachesFound.length}
          </small>
        )}
      </details>

      <AssistantPreferencesAndDomains
        data={data}
        prefs={prefs}
        domainId={domainId}
        disabled={!!busy}
        onChangePrefs={updatePreferences}
        onChangeDomain={setDomainId}
        onAsk={prompt => void ask(prompt)}
      />



      {busy && <p role="status">{busy}</p>}
      {streamPreview && (
        <div className="ai-callout" aria-live="polite">
          <strong>Streaming output:</strong> <code>{streamPreview}</code>
        </div>
      )}
      {error && (
        <div role="alert" className="ws-data-error">
          {error}{" "}
          {question.trim() && (
            <button type="button" className="ws-tool" onClick={() => void ask()}>
              Retry
            </button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}

      {[...messages].reverse().map(m => (
        <section key={m.id} className="ws-answer">
          <h3>{m.question}</h3>
          <div className="ai-evidence">
            <small>{m.mode}</small>
            {m.evidence && (
              <span>
                · Evidence: {m.evidence.datasetName} ({m.evidence.datasetVersion})
              </span>
            )}
          </div>
          <p>{m.answer}</p>

          {(prefs.detailLevel === "detailed" || m.uncertainty) && (
            <div className="ai-meta-grid">
              {m.facts && m.facts.length > 0 && prefs.detailLevel === "detailed" && (
                <div className="ai-callout">
                  <strong>Calculated Facts</strong>
                  <ul>
                    {m.facts.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </div>
              )}
              {m.interpretation && prefs.detailLevel === "detailed" && (
                <div className="ai-callout">
                  <strong>Interpretation</strong>
                  <p>{m.interpretation}</p>
                </div>
              )}
              {m.uncertainty && (
                <div className="ai-callout ai-callout-warn">
                  <strong>Limitations &amp; Uncertainty</strong>
                  <p>{m.uncertainty}</p>
                </div>
              )}
            </div>
          )}

          {m.sql && (
            <details>
              <summary>Executed SQL</summary>
              <pre>{m.sql}</pre>
              {m.sqlExplanation && <p>{m.sqlExplanation}</p>}
              {m.methodExplanation && <p><small>{m.methodExplanation}</small></p>}
            </details>
          )}

          {m.steps && m.steps.length > 0 && prefs.detailLevel === "detailed" && (
            <details>
              <summary>Execution steps ({m.steps.length})</summary>
              <ol>
                {m.steps.map((s, idx) => (
                  <li key={idx}>
                    {s.label} — {s.status}
                    {s.detail ? ` (${s.detail})` : ""}
                  </li>
                ))}
              </ol>
            </details>
          )}

          {m.result && <ResultTable result={m.result} />}
          {m.mapping && m.result && <Chart kind={m.chartKind ?? m.mapping.kind} result={m.result} />}
          {m.mapping && (
            <p>
              Recommended chart · {m.chartKind ?? m.mapping.kind} by {m.mapping.dimension}
              {m.chartExplanation ? ` — ${m.chartExplanation}` : ""}
            </p>
          )}

          {m.cleaningProposal && (
            <div className="ai-callout">
              <strong>Recommended cleaning preview:</strong> {m.cleaningProposal.summary}{" "}
              <button type="button" className="ws-tool" onClick={() => void confirmApplyCleaning(m)}>
                Apply cleaned snapshot
              </button>
            </div>
          )}
          {m.cleaning && <Link href="/workspace/cleaning-studio">Review suggested changes in Cleaning Studio</Link>}

          {m.formulaProposal && (
            <div className="ai-callout">
              <strong>Validated Formula ({m.formulaProposal.name}):</strong>{" "}
              <code>{m.formulaProposal.expression}</code>{" "}
              <button type="button" className="ws-tool" onClick={() => void confirmSaveMeasure(m)}>
                Save calculated measure
              </button>
            </div>
          )}

          {m.dashboardProposal && (
            <div className="ai-callout">
              <strong>Generated Smart Dashboard:</strong> {m.dashboardProposal.board.name} (
              {m.dashboardProposal.board.widgets.length} widgets){" "}
              <button type="button" className="ws-primary" onClick={() => void confirmSaveDashboard(m)}>
                Save generated dashboard
              </button>
            </div>
          )}

          <fieldset>
            {m.sql && <button onClick={() => void pinToDashboard(m)}>Add dashboard chart</button>}
            {m.mapping && (
              <button type="button" onClick={() => void saveToVisualizationStudio(m)}>
                Save to Visualization Studio
              </button>
            )}
            {m.sql && (
              <button type="button" onClick={() => void saveToSqlEditor(m)}>
                Save to SQL Editor
              </button>
            )}
            <button type="button" onClick={() => void copyAnswer(m)}>
              Copy response
            </button>
            <button type="button" disabled={!!busy} onClick={() => void ask(m.question)}>
              Regenerate
            </button>
            <button onClick={() => void remove(m.id)}>Delete message</button>
          </fieldset>
        </section>
      ))}
    </section>
  );
}
