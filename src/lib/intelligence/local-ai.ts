"use client";

import { useSyncExternalStore } from "react";
import { selectVerifiedFacts, validateAiAdvice, type VerifiedAiAdvice } from "./schema";

export interface LocalAiSnapshot {
  status: "idle" | "checking" | "downloading" | "ready" | "unsupported" | "error";
  progressText: string;
  progressRatio: number;
  modelId?: string;
  supported: boolean;
  reason?: string;
}

let state: LocalAiSnapshot = {
  status: "idle",
  progressText: "",
  progressRatio: 0,
  supported: typeof navigator !== "undefined" && "gpu" in navigator,
};

let worker: Worker | undefined;
let initPromise: Promise<void> | undefined;
let initGeneration = 0;
const listeners = new Set<() => void>();
const pending = new Map<string, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();

function emit(patch: Partial<LocalAiSnapshot>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeLocalAi(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getLocalAiSnapshot(): LocalAiSnapshot {
  return state;
}

export function useLocalAiState(): LocalAiSnapshot {
  return useSyncExternalStore(subscribeLocalAi, getLocalAiSnapshot, getLocalAiSnapshot);
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./model.worker.ts", import.meta.url));
  instance.onmessage = (event: MessageEvent<{
    type: string;
    requestId?: string;
    text?: string;
    ratio?: number;
    modelId?: string;
    content?: string;
    message?: string;
  }>) => {
    const msg = event.data;
    if (msg.type === "progress") {
      emit({
        status: "downloading",
        progressText: msg.text ?? "Loading local intelligence…",
        progressRatio: typeof msg.ratio === "number" ? msg.ratio : state.progressRatio,
      });
      return;
    }
    const waiter = msg.requestId ? pending.get(msg.requestId) : undefined;
    if (!waiter) return;
    pending.delete(msg.requestId!);
    if (msg.type === "error") {
      waiter.reject(new Error(msg.message || "Local AI request failed."));
    } else {
      waiter.resolve(msg);
    }
  };
  instance.onerror = ev => {
    const err = new Error(ev.message || "Local intelligence worker stopped.");
    for (const w of pending.values()) w.reject(err);
    pending.clear();
    worker = undefined;
    emit({ status: "error", reason: err.message });
  };
  worker = instance;
  return instance;
}

function sendWorker<T>(
  type: "plan" | "init" | "analyze" | "narrative" | "unload",
  payload?: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("Local AI request cancelled."));
  }
  const id = crypto.randomUUID();
  const w = ensureWorker();
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      pending.delete(id);
      cleanup();
      reject(signal?.reason instanceof Error ? signal.reason : new Error("Local AI request cancelled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    pending.set(id, {
      resolve: val => {
        cleanup();
        resolve(val as T);
      },
      reject: err => {
        cleanup();
        reject(err);
      },
    });
    w.postMessage({ type, requestId: id, payload });
  });
}

export async function detectLocalAiHardware(): Promise<{ supported: boolean; detail: string }> {
  if (typeof navigator === "undefined") {
    return { supported: false, detail: "Browser environment unavailable." };
  }
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (!gpu) {
    emit({ supported: false, status: "unsupported", reason: "WebGPU is unavailable in this browser. Deterministic analytics remains active." });
    return { supported: false, detail: "WebGPU is unavailable in this browser." };
  }
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) {
      emit({ supported: false, status: "unsupported", reason: "No hardware WebGPU adapter detected. Deterministic analytics remains active." });
      return { supported: false, detail: "No hardware WebGPU adapter detected." };
    }
    const f16 = adapter.features.has("shader-f16" as GPUFeatureName);
    emit({ supported: true, reason: undefined });
    return {
      supported: true,
      detail: f16
        ? "WebGPU ready · ~210 MB one-time local download (SmolLM2-360M q4f16)"
        : "WebGPU ready · ~340 MB one-time local download (SmolLM2-360M q4f32)",
    };
  } catch {
    emit({ supported: false, status: "unsupported", reason: "Could not access WebGPU hardware." });
    return { supported: false, detail: "Could not access WebGPU hardware." };
  }
}

export function enableEnhancedLocalIntelligence(): Promise<void> {
  if (state.status === "ready") return Promise.resolve();
  if (initPromise) return initPromise;
  const current = ++initGeneration;
  emit({ status: "downloading", progressText: "Checking WebGPU hardware…", progressRatio: 0, reason: undefined });
  initPromise = sendWorker<{ modelId: string }>("init")
    .then(res => {
      if (current !== initGeneration) return;
      emit({
        status: "ready",
        modelId: res.modelId,
        progressText: "Local model ready",
        progressRatio: 1,
        supported: true,
        reason: undefined,
      });
    })
    .catch(err => {
      if (current !== initGeneration) return;
      const message = err instanceof Error ? err.message : String(err);
      const unsupported = /WebGPU|memory|adapter/i.test(message);
      emit({
        status: unsupported ? "unsupported" : "error",
        reason: message,
        progressText: "",
        progressRatio: 0,
      });
    })
    .finally(() => {
      if (current === initGeneration) initPromise = undefined;
    });
  return initPromise;
}

export function cancelEnhancedLocalIntelligence() {
  initGeneration++;
  initPromise = undefined;
  if (worker) {
    worker.terminate();
    worker = undefined;
  }
  for (const w of pending.values()) {
    w.reject(new Error("Local model download cancelled."));
  }
  pending.clear();
  emit({
    status: "idle",
    progressText: "",
    progressRatio: 0,
    modelId: undefined,
    reason: "Download cancelled cleanly.",
  });
}

export async function clearCachedLocalAiWeights(): Promise<void> {
  cancelEnhancedLocalIntelligence();
  if (typeof caches !== "undefined") {
    const keys = await caches.keys().catch(() => [] as string[]);
    await Promise.all(keys.filter(k => /webllm|mlc/i.test(k)).map(k => caches.delete(k).catch(() => false)));
  }
  if (typeof indexedDB !== "undefined" && indexedDB.databases) {
    const dbs = await indexedDB.databases().catch(() => []);
    for (const db of dbs) {
      if (db.name && /webllm|mlc/i.test(db.name)) {
        indexedDB.deleteDatabase(db.name);
      }
    }
  }
}

export function deterministicWorkbookAdvice(input: {
  workbookName: string;
  domain: string;
  columns: { name: string; type: string }[];
  cleaningTitles: string[];
  topInsights: string[];
}): VerifiedAiAdvice {
  return {
    workbookContext: `${input.domain} workbook (${input.workbookName}) analyzed with deterministic schema and value rules.`,
    ambiguousColumns: [],
    cleaningRecommendations: [],
    suggestedKpis: [],
    suggestedCharts: [],
    analyticalQuestions: input.cleaningTitles.slice(0, 3).map(t => `Review ${t}`),
    narrativeSummary: input.topInsights.slice(0, 2).join(" "),
    source: "deterministic",
  };
}

export async function requestWorkbookIntelligence(input: {
  workbookName: string;
  domain: string;
  columns: { name: string; type: string }[];
  cleaningTitles: string[];
  topInsights: string[];
}): Promise<VerifiedAiAdvice> {
  const fallback = deterministicWorkbookAdvice(input);
  if (state.status !== "ready" || !state.modelId) return fallback;

  try {
    const safeContext = JSON.stringify({
      workbook: input.workbookName.slice(0, 80),
      domain: input.domain,
      columns: input.columns.slice(0, 24),
      detectedIssues: input.cleaningTitles.slice(0, 8),
      verifiedFacts: input.topInsights.slice(0, 5),
    });
    const res = await sendWorker<{ content: string; modelId: string }>("analyze", safeContext);
    const validated = validateAiAdvice(res.content, input.columns);
    if (!validated) return fallback;
    return {
      ...validated,
      source: "local-model",
      modelId: res.modelId,
    };
  } catch {
    return fallback;
  }
}

export async function requestGroundedReportSummary(facts: string[], fallbackSummary: string): Promise<{
  summary: string;
  source: "local-model" | "deterministic";
  modelId?: string;
}> {
  if (state.status !== "ready" || !state.modelId || !facts.length) {
    return { summary: fallbackSummary, source: "deterministic" };
  }
  try {
    const res = await sendWorker<{ content: string; modelId: string }>(
      "narrative",
      JSON.stringify({ verifiedFindings: facts.slice(0, 8) }),
    );
    const text = selectVerifiedFacts(res.content,facts);
    if (!text || text.length < 20) return { summary: fallbackSummary, source: "deterministic" };
    return { summary: text, source: "local-model", modelId: res.modelId };
  } catch {
    return { summary: fallbackSummary, source: "deterministic" };
  }
}

export async function localPlan(payload: string, signal?: AbortSignal) {
  const reply = await sendWorker<{ content: string }>("plan", payload, signal);
  return reply.content;
}
