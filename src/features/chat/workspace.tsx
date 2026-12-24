"use client";

import { chooseTables } from "./review";
import { Tools } from "./tools";
import type { Study } from "@/lib/analytics/research";
import { runPipeline, type Transform } from "@/lib/cleaning/pipeline";
import { discard } from "@/lib/database/engine";
import { readDataset, saveDataset, saveUploadBatch } from "@/lib/storage/catalog";
import Markdown from "react-markdown";
import { profiles, choose, selectedProvider, type Profile } from "@/lib/ai/client";
import { execute } from "@/lib/agent/execute";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Brand } from "@/components/ui/brand";
import { Glyph } from "@/components/ui/glyph";
import { ChatResult } from "./result";
import { useDatasets } from "@/providers/dataset-provider";
import { saveTheme, useWorkspaceTheme } from "@/lib/storage/theme";
import { blankChat, history, saveChat, type Attachment, type Chat } from "@/lib/storage/chats";
import { listAllCatalogWorkbooks, type Dataset } from "@/lib/storage/catalog";
import { resolveSource } from "@/lib/agent/analyze";

function attachment({ id, projectId, storageKey, name }: Dataset): Attachment {
  return { id, projectId, storageKey, name };
}

const AnswerText = memo(function AnswerText({ text }: { text: string }) {
  return <Markdown skipHtml allowedElements={["p", "strong", "em", "ul", "ol", "li", "code", "pre"]}>{text}</Markdown>;
});

export function Workspace() {
  const dark = useWorkspaceTheme();
  const router = useRouter();
  const { openProjectDataset, ready } = useDatasets();
  const [available, setAvailable] = useState<Profile[]>([]);
  const [provider, setProvider] = useState("");
  const profile = available.find((item) => item.provider === provider);
  const [chats, setChats] = useState<Chat[]>([]);
  const [current, setCurrent] = useState<Chat>();
  const [library, setLibrary] = useState<Dataset[]>([]);
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? chats.filter((chat) =>
      chat.title.toLowerCase().includes(term) ||
      chat.attachments.some((item) => item.name.toLowerCase().includes(term)) ||
      chat.turns.some((turn) => turn.question.toLowerCase().includes(term))) : chats;
  }, [chats, search]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState("");
  const [retry, setRetry] = useState<{ question: string; research?: Study }>();
  const [error, setError] = useState("");
  const [tools, setTools] = useState(false);
  const [pins, setPins] = useState(false);
  const [toggle, setToggle] = useState(false);
  const [mobile, setMobile] = useState(false);
  const showSidebar = mobile ? toggle : !toggle;
  const openSidebar = useRef<HTMLButtonElement>(null);
  const closeSidebar = useRef<HTMLButtonElement>(null);
  const [drag, setDrag] = useState(false);
  const running = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const source = current?.attachments.find((item) => item.id === current.active);

  useEffect(() => {
    const screen = matchMedia("(max-width: 760px)");
    const resize = () => {
      setMobile(screen.matches);
      setToggle(false);
    };
    resize();
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, []);

  function sidebar(open: boolean) {
    setToggle(mobile ? open : !open);
    requestAnimationFrame(() => (open ? closeSidebar : openSidebar).current?.focus());
  }

  useEffect(() => {
    let live = true;
    void profiles()
      .then((list) => {
        if (live) {
          setAvailable(list);
          setProvider(selectedProvider() ?? "");
        }
      })
      .catch(() => setError("Provider storage unavailable. Using offline mode."));
    void Promise.all([history(), listAllCatalogWorkbooks()])
      .then(([saved, catalog]) => {
        if (!live) return;
        setChats(saved.sort((a, b) => b.updated - a.updated));
        setLibrary(catalog.allDatasets);
        const chat = saved.find((c) => c.id === sessionStorage.getItem("analyst.current")) ?? blankChat();
        setCurrent(chat);
        setDraft(sessionStorage.getItem("analyst.draft." + chat.id) ?? "");
      })
      .catch(() => setError("Could not read browser storage. Check site permissions."));
    return () => {
      live = false;
      running.current?.abort();
    };
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function stop() {
    running.current?.abort();
    running.current = null;
    setBusy("");
  }

  function select(chat: Chat) {
    stop();
    sessionStorage.setItem("analyst.current", chat.id);
    setCurrent(chat);
    setTools(false);
    setPins(false);
    setDraft(sessionStorage.getItem("analyst.draft." + chat.id) ?? "");
    setRetry(undefined);
    setError("");
    if (matchMedia("(max-width: 760px)").matches) setToggle(false);
    requestAnimationFrame(() => composer.current?.focus());
  }

  async function run(
    label: string,
    action: (chat: Chat, signal: AbortSignal) => Promise<Chat | void>,
    remove = false,
  ) {
    if (!current || running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setRetry(undefined);
    setError("");
    setBusy(label);
    try {
      const next = await action(current, signal);
      if (!next || signal.aborted) return;
      const saved = await saveChat(next, remove, signal);
      if (signal.aborted) return;
      setChats((previous) => {
        const others = previous.filter((c) => c.id !== saved.id);
        return remove ? others : [saved, ...others];
      });
      if (signal.aborted) return;
      if (saved.turns.length > current.turns.length || !saved.turns.some((t) => t.pinned)) setPins(false);
      if (remove || saved.turns.length > current.turns.length) {
        sessionStorage.removeItem("analyst.draft." + saved.id);
        setDraft("");
      }
      if (remove) select(blankChat());
      else {
        sessionStorage.setItem("analyst.current", saved.id);
        setCurrent(saved);
      }
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Operation failed.");
    } finally {
      if (running.current === controller) stop();
    }
  }

  function attach(files: File[]) {
    if (!files.length) return;
    if (!current || !ready || running.current) {
      setError("Wait for the workspace to finish loading or processing, then attach the files again.");
      return;
    }
    void run("Reading files locally…", async (chat, signal) => {
      const { inspectUploads } = await import("@/lib/parsing/file-import");
      const temporary = new Set<string>();
      try {
        const tables = await inspectUploads(files, { signal, onInspect: (id) => temporary.add(id) });
        if (!tables.some((item) => item.data))
          throw new Error(tables[0]?.error ?? "No readable tables found.");
        const chosen = await chooseTables(tables, signal);
        signal.throwIfAborted();
        if (!chosen.length) return;
        const items = chosen.map((item) => ({ dataset: item.data!, file: item.file }));
        const saved = await saveUploadBatch(items[0].file.name, items, undefined, true, signal);
        for (const item of saved.datasets) temporary.delete(item.id);
        setLibrary((previous) => [...saved.datasets, ...previous]);
        return {
          ...chat,
          active: saved.datasets[0].id,
          attachments: [...chat.attachments, ...saved.datasets.map(attachment)],
        };
      } finally {
        await Promise.allSettled(Array.from(temporary, (id) => discard(id)));
      }
    });
  }

  function ask(question: string, research?: Study) {
    question = question.trim();
    if (!question) return;
    if (stale) return setError("Attach the current version before asking a question.");
    if (!source) {
      setError("Attach a file or select saved data to ask a question.");
      return;
    }
    void run("Analyzing…", async (chat, signal) => {
      const turn = await execute({
        chat,
        source,
        question,
        research,
        profile,
        cancel: signal,
        status: (message) => {
          if (!signal.aborted) setBusy(message);
        },
      }).catch((error) => {
        if (!signal.aborted) setRetry({ question, research });
        throw error;
      });
      return { ...chat, title: chat.title || question.slice(0, 64), turns: [...chat.turns, turn] };
    });
  }

  function transform(step: Transform) {
    setTools(false);
    if (!source?.projectId) return;
    void run("Preparing preview…", async (chat, signal) => {
      const data = await resolveSource(source);
      const inputs = await Promise.all(
        step.sources.map((id) => {
          const target = chat.attachments.find((a) => a.id === id && a.projectId === source.projectId);
          if (!target) throw new Error("Attach each source first.");
          return resolveSource(target);
        }),
      );
      signal.throwIfAborted();
      const preview = await runPipeline(data, [data, ...inputs], [step], true);
      const output = preview.output!;
      let committed = false;
      try {
        signal.throwIfAborted();
        const result = { columns: preview.columns, rows: preview.rows };
        const sample = preview.rows
          .slice(0, 5)
          .map((row) => row.join(" | "))
          .join("\n");
        const description = step.action + " · " + data.rowCount + " → " + preview.count + " rows";
        if (
          !confirm(
            [
              description,
              ...preview.notes,
              preview.columns.join(" | "),
              sample.slice(0, 1200),
              "Save this preview as a new version?",
            ].join("\n"),
          )
        )
          return;
        const child = {
          ...output.dataset,
          name: data.name + " · " + step.action,
          parentId: data.id,
          isDerived: true,
          rootOriginalId: data.rootOriginalId ?? data.id,
          dependsOn: [data, ...inputs].map((d) => d.id),
        };
        await saveDataset(data.projectId!, child, output.file, [data, ...inputs], signal);
        committed = true;
        const saved = await readDataset(child.id);
        if (!saved) throw new Error("Saved version unavailable.");
        setLibrary((previous) => [saved, ...previous]);
        return {
          ...chat,
          active: saved.id,
          attachments: [...chat.attachments, attachment(saved)],
          turns: [
            ...chat.turns,
            {
              question: step.action,
              source,
              answer: { text: description + ". Saved a child version. First 25 rows shown.", result },
            },
          ],
        };
      } finally {
        if (!committed) await discard(output.dataset.id);
      }
    });
  }

  function exportDataset(format: string) {
    if (!source) return;
    void run("Exporting…", async (_, signal) => {
      const data = await resolveSource(source);
      if (format === "original") {
        const { downloadOriginalWorkbook } = await import("@/lib/exports/workbook-download");
        signal.throwIfAborted();
        await downloadOriginalWorkbook(
          data,
          library.filter((d) => d.projectId === data.projectId),
        );
      } else {
        const { exportRows } = await import("@/lib/exports/export");
        const { download } = await import("@/lib/exports/download");
        const blob = await exportRows(data, format, signal, (message) => {
          if (!signal.aborted) setBusy(message);
        });
        signal.throwIfAborted();
        download(blob, "Analyst-table." + format);
      }
    });
  }

  function openTool(route: string) {
    if (!source?.projectId) return;
    void run("Opening…", async (_, signal) => {
      const data = await resolveSource(source);
      signal.throwIfAborted();
      await openProjectDataset(data.projectId!, data.id);
      signal.throwIfAborted();
      router.push("/" + route);
    });
  }

  const active = library.find((d) => d.id === source?.id);
  const stale =
    source && (!active || active.storageKey !== source.storageKey || active.projectId !== source.projectId);
  const empty = !current?.turns.length;
  return (
    <div
      className="ws chat-shell"
      data-dark={dark}
      data-toggle={toggle}
      onKeyDown={(e) => {
        if (e.key === "Escape" && mobile && showSidebar) sidebar(false);
      }}
    >
      <a className="skip" href="#question">
        Skip to question
      </a>
      <aside id="chat-sidebar" aria-label="Conversation sidebar">
        <div className="chat-row">
          <Brand />
          <button ref={closeSidebar} aria-label="Close sidebar" onClick={() => sidebar(false)}>
            <Glyph name="collapse" />
          </button>
        </div>
        <button className="chat-new" disabled={!current} onClick={() => select(blankChat())}>
          <span>+</span>New chat
        </button>
        <label className="chat-search">
          <Glyph name="search" />
          <input
            type="search"
            placeholder="Search chats"
            aria-label="Search chats"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <nav aria-label="History">
          {!matches.length && search.trim() && <small role="status">No matching chats</small>}
          {matches.map((c) => (
              <button key={c.id} aria-current={current?.id === c.id} onClick={() => select(c)}>
                {c.title || c.attachments[0]?.name}
              </button>
            ))}
        </nav>
        {current?.revision ? (
          <div className="chat-row">
            <button
              disabled={!!busy}
              onClick={() => {
                const title = prompt("Rename conversation", current.title)?.trim();
                if (title) void run("Saving…", async (chat) => ({ ...chat, title }));
              }}
            >
              Rename
            </button>
            <button
              disabled={!!busy}
              onClick={() => {
                if (
                  confirm(
                    "Delete this conversation and its results? Attached datasets will remain in My Files.",
                  )
                )
                  void run("Deleting…", async (chat) => chat, true);
              }}
            >
              Delete chat
            </button>
          </div>
        ) : null}
        <Link href="/files">
          <Glyph name="database" />
          My Files
        </Link>
        <Link href="/settings">
          <Glyph name="menu" />
          Settings
        </Link>
      </aside>
      <button className="chat-scrim" aria-label="Dismiss sidebar" onClick={() => sidebar(false)} />
      <main
        inert={mobile && showSidebar}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          attach(Array.from(e.dataTransfer.files));
        }}
      >
        <header className="chat-row">
          <button ref={openSidebar} className="chat-expand" aria-controls="chat-sidebar" aria-expanded={showSidebar} aria-label="Open sidebar" onClick={() => sidebar(true)}>
            <Glyph name="collapse" />
          </button>
          <select
            aria-label="Dataset"
            value={source?.id ?? ""}
            disabled={!!busy || !ready || !current}
            onChange={(e) => {
              const item = library.find((d) => d.id === e.target.value);
              if (item)
                void run("Attaching…", async (chat) => ({
                  ...chat,
                  active: item.id,
                  attachments: [...chat.attachments.filter((a) => a.id !== item.id), attachment(item)],
                }));
            }}
          >
            <option value="" disabled>
              Attach saved data
            </option>
            {library.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.rowCount} rows · {d.id.slice(0, 6)}
              </option>
            ))}
          </select>
          <button aria-label="Toggle theme" onClick={() => saveTheme(dark ? "light" : "dark")}>
            <Glyph name={dark ? "sun" : "moon"} />
          </button>
        </header>
        {stale && (
          <p role="alert">
            This dataset version is unavailable. Saved answers are snapshots. Attach another version to
            continue.
          </p>
        )}
        {source && !stale && (
          <div className="chat-tools">
            {["preview", "clean", "dashboard", "report"].map((route) => (
              <button key={route} disabled={!!busy} onClick={() => openTool(route)}>
                {route}
              </button>
            ))}
            <button disabled={!!busy || !active} onClick={() => setTools(true)}>
              Data tools
            </button>
            <select
              aria-label="Download dataset"
              disabled={!!busy}
              value=""
              onChange={(e) => exportDataset(e.target.value)}
            >
              <option disabled value="">
                Download
              </option>
              <option value="original">Original file</option>
              {["csv", "json", "xlsx", "parquet"].map((format) => (
                <option key={format} value={format}>
                  Current table · {format.toUpperCase()}
                </option>
              ))}
            </select>
            {(pins || current?.turns.some((t) => t.pinned)) && (
              <button onClick={() => setPins(!pins)}>{pins ? "All messages" : "Pinned results"}</button>
            )}
          </div>
        )}
        {tools && active && (
          <Tools
            data={active}
            siblings={library.filter(
              (d) =>
                d.projectId === active.projectId &&
                d.id !== active.id &&
                current?.attachments.some((a) => a.id === d.id),
            )}
            close={() => setTools(false)}
            onTransform={transform}
            onStudy={(request) => {
              setTools(false);
              ask([request.method, ...request.fields].join(" · "), request);
            }}
          />
        )}
        <div className="chat-scroll">
          <div className="chat-width" role="log">
            {current?.turns.map(
              ({ question, answer, source: origin, study: request, pinned, evidence }, i) =>
                pins && !pinned ? null : (
                  <article key={current.id + "-" + i}>
                    <p className="chat-question">{question}</p>
                    <small>
                      {origin.name} · {origin.id.slice(0, 6)}
                    </small>
                    <AnswerText text={answer.text} />
                    {request && (
                      <p>
                        {request.method} · {request.fields.join(", ")}
                      </p>
                    )}
                    {answer.scope && <p>Workbook scope · {answer.scope}</p>}
                    {answer.route && origin.id === source?.id && origin.storageKey === source.storageKey && (
                      <button disabled={!!busy} onClick={() => openTool(answer.route!)}>
                        Open {answer.route}
                      </button>
                    )}
                    {evidence && (
                      <details>
                        <summary>Evidence</summary>
                        <p>
                          {answer.versions?.map((version) => (
                            <span key={version.id}>
                              {version.name} · {version.storageKey}
                              <br />
                            </span>
                          ))}
                          Plan · {evidence.engine}
                          <br />
                          Local input · {evidence.sourceRows} rows
                          <br />
                          {new Date(evidence.at).toLocaleString()} · {evidence.id}
                        </p>
                      </details>
                    )}
                    {answer.sql && (
                      <details>
                        <summary>SQL</summary>
                        <pre>{answer.sql}</pre>
                        <button
                          onClick={() =>
                            navigator.clipboard
                              .writeText(answer.sql!)
                              .catch(() => setError("Clipboard permission required."))
                          }
                        >
                          Copy SQL
                        </button>
                      </details>
                    )}
                    {answer.result && (
                      <ChatResult
                        key={current.id + "." + i}
                        result={answer.result}
                        kind={answer.chart}
                        disabled={!!busy}
                        onError={setError}
                        change={(kind) =>
                          run("Saving…", async (chat) => ({
                            ...chat,
                            turns: chat.turns.map((turn, index) =>
                              index === i ? { ...turn, answer: { ...turn.answer, chart: kind } } : turn,
                            ),
                          }))
                        }
                      />
                    )}
                    {answer.figures?.map((figure, position) => (
                      <details key={position} open={position === 0}>
                        <summary>{figure.title}</summary>
                        <p>{figure.note}</p>
                        <ChatResult
                          result={figure.result}
                          kind={figure.kind}
                          disabled={!!busy}
                          onError={setError}
                          change={(kind) =>
                            run("Saving…", async (chat) => ({
                              ...chat,
                              turns: chat.turns.map((turn, index) =>
                                index === i
                                  ? {
                                      ...turn,
                                      answer: {
                                        ...answer,
                                        figures: answer.figures?.map((item, j) =>
                                          j === position ? { ...item, kind } : item,
                                        ),
                                      },
                                    }
                                  : turn,
                              ),
                            }))
                          }
                        />
                      </details>
                    ))}
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        run("Saving…", async (chat) => ({
                          ...chat,
                          turns: chat.turns.map((turn, index) =>
                            index === i ? { ...turn, pinned: !pinned } : turn,
                          ),
                        }))
                      }
                    >
                      {pinned ? "Unpin" : "Pin"}
                    </button>
                    <button
                      onClick={() =>
                        navigator.clipboard
                          .writeText(
                            [
                              answer.text,
                              answer.scope,
                              answer.result &&
                                [answer.result.columns, ...answer.result.rows]
                                  .map((row) => row.join("\t"))
                                  .join("\n"),
                            ]
                              .filter(Boolean)
                              .join("\n\n"),
                          )
                          .catch(() => setError("Clipboard permission required."))
                      }
                    >
                      Copy
                    </button>
                    {evidence && origin.id === source?.id && origin.storageKey === source.storageKey && (
                      <button
                        disabled={!!busy || !!stale}
                        onClick={() => ask(answer.figures ? answer.route! : question, request)}
                      >
                        {answer.figures ? "Refresh as new snapshot" : "Regenerate"}
                      </button>
                    )}
                  </article>
                ),
            )}
            <div ref={end} />
          </div>
        </div>
        <div className="chat-width chat-bottom" data-empty={empty}>
          {empty && (
            <h1>
              Your Personal <span>AI</span> Data Analyst.
            </h1>
          )}
          {error && (
            <p role="alert">
              {error}
              {retry && <button onClick={() => ask(retry.question, retry.research)}>Retry</button>}
            </p>
          )}
          <div className="chat-composer" data-drag={drag}>
            <textarea
              id="question"
              aria-label="Question"
              ref={composer}
              placeholder={
                drag ? "Drop files here" : source ? "Ask about your data…" : "Attach data to start analyzing…"
              }
              value={draft}
              disabled={!!busy}
              maxLength={8192}
              onChange={(e) => {
                setDraft(e.target.value);
                if (current?.revision) sessionStorage.setItem("analyst.draft." + current.id, e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(draft);
                }
              }}
            />
            <div className="chat-row">
              <input
                type="file"
                multiple
                hidden
                ref={input}
                accept=".xlsx,.csv,.tsv,.txt,.json,.jsonl,.ndjson,.parquet"
                onChange={(e) => {
                  attach(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <button disabled={!!busy || !ready || !current} onClick={() => input.current?.click()}>
                <Glyph name="upload" />
                Attach
              </button>
              <select
                aria-label="Analysis model"
                disabled={!!busy}
                value={profile?.provider ?? ""}
                onChange={(e) => {
                  if (e.target.value === "settings") return router.push("/settings#providers");
                  choose(e.target.value);
                  setProvider(e.target.value);
                }}
              >
                <option value="">Offline</option>
                {available.map((item) => (
                  <option key={item.provider} value={item.provider}>
                    {item.provider} {item.model}
                  </option>
                ))}
                <option value="settings">Configure models…</option>
              </select>
              {busy ? (
                <>
                  <small role="status">{busy}</small>
                  <button onClick={stop}>Stop</button>
                </>
              ) : (
                <button
                  className="chat-send"
                  aria-label="Send question"
                  disabled={!source || stale || !draft.trim()}
                  onClick={() => ask(draft)}
                >
                  <Glyph name="arrowRight" />
                </button>
              )}
            </div>
          </div>
          <div className="chat-tools">
            {source ? (
              ["Summarize", "Show schema", "Check quality"].map((q) => (
                <button disabled={!!busy} key={q} onClick={(event) => ask(event.currentTarget.textContent)}>
                  {q}
                </button>
              ))
            ) : (
              <>
                <Link href="/upload">
                  <Glyph name="spreadsheet" />
                  Open Excel workspace
                </Link>
                <Link href="/sources">Data sources</Link>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
