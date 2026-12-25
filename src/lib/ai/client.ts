import { openDB } from "idb";
import {
  baseURL,
  deadline,
  explain,
  failure,
  modelIds,
  names,
  needsKey,
  planSchema,
  ProviderError,
  readPlan,
  settingsSchema,
  upstream,
  type Failure,
  type Settings,
} from "./provider";

export type Profile = Settings & { hasKey: boolean };
const encoder = new TextEncoder();
const unlocked = new Map<string, CryptoKey>();
let idle: ReturnType<typeof setTimeout> | undefined;
export function lock() {
  unlocked.clear();
  clearTimeout(idle);
}

function vault() {
  return openDB("analyst-vault", 1, {
    upgrade(db) {
      db.createObjectStore("providers");
    },
  });
}

export async function profiles(): Promise<Profile[]> {
  const db = await vault();
  try {
    const records = await db.getAll("providers");
    const valid: Profile[] = [];
    for (const record of records) {
      const parsed = settingsSchema.safeParse(record?.settings);
      if (parsed.success) valid.push({ ...parsed.data, hasKey: !!record.hasKey });
    }
    return valid;
  } finally {
    db.close();
  }
}

export function selectedProvider() {
  const name = localStorage.getItem("analyst.provider");
  return names.find((item) => item === name);
}

export function choose(name: string) {
  localStorage.setItem("analyst.provider", name);
  if (!name) lock();
}

type Secret = { salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 12) throw new Error("Use a vault passphrase of at least 12 characters.");
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function binding(config: Settings) {
  return config.provider + ":" + baseURL(config);
}
async function encrypt(config: Settings, key: string, password: string): Promise<Secret> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const derived = await derive(password, salt);
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(binding(config)) },
    derived,
    encoder.encode(key),
  );
  return { salt, iv, bytes };
}

function unlockPassword(provider: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const dialog = document.createElement("dialog");
    const form = document.createElement("form");
    const heading = document.createElement("h2");
    const label = document.createElement("label");
    const input = document.createElement("input");
    const hint = document.createElement("p");
    const actions = document.createElement("div");
    const submit = document.createElement("button");
    const cancel = document.createElement("button");
    heading.textContent = "Unlock browser vault";
    label.textContent = "Unlock " + provider + " browser vault";
    input.type = "password";
    input.autocomplete = "current-password";
    input.required = true;
    label.append(input);
    hint.textContent = "Minimum 12 characters";
    hint.className = "ws-card-sub";
    submit.type = "submit";
    submit.className = "ws-primary";
    submit.textContent = "Unlock";
    cancel.type = "button";
    cancel.className = "ws-tool";
    cancel.textContent = "Cancel";
    cancel.onclick = () => dialog.close();
    actions.className = "ws-bar-group";
    actions.append(submit, cancel);
    form.method = "dialog";
    form.onsubmit = () => resolve(input.value);
    form.append(heading, label, hint, actions);
    dialog.className = "vault-unlock";
    dialog.append(form);
    document.body.append(dialog);
    const close = () => dialog.close();
    signal.addEventListener("abort", close, { once: true });
    dialog.onclose = () => {
      signal.removeEventListener("abort", close);
      input.value = "";
      dialog.remove();
      reject(new Error("Vault locked."));
    };
    dialog.showModal();
  });
}

async function decrypt(config: Settings, signal: AbortSignal) {
  const db = await vault();
  const record = await db.get("providers", config.provider);
  db.close();
  if (!record?.secret) return "";
  const { salt, iv, bytes }: Secret = record.secret;
  const id = binding(config);
  const derived = unlocked.get(id) ?? (await derive(await unlockPassword(config.provider, signal), salt));
  try {
    const clear = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(id) },
      derived,
      bytes,
    );
    signal.throwIfAborted();
    unlocked.set(id, derived);
    clearTimeout(idle);
    idle = setTimeout(lock, 900000);
    return new TextDecoder().decode(clear);
  } catch {
    throw new Error("Could not unlock this credential for the selected endpoint.");
  }
}

function clean(config: Settings) {
  const { provider, model, tools, stream, timeout, vault } = config;
  if (!Number.isInteger(timeout) || timeout < 5 || timeout > 300)
    throw new Error("Choose a whole number of seconds from 5 to 300.");
  if (model.length > 200) throw new Error("Model IDs must be at most 200 characters.");
  return settingsSchema.parse({ provider, model, tools, stream, timeout, vault, endpoint: baseURL(config) });
}

async function request(
  config: Settings,
  action: "plan" | "models" | "save" | "delete" | "status",
  signal: AbortSignal,
  key = "",
  prompt?: string,
) {
  const body = { config: clean(config), action, key: key || undefined, prompt };
  const system = config.vault === "system";
  const response = system
    ? await fetch("/api/analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Analyst": "local" },
        body: JSON.stringify(body),
        signal,
        redirect: "error",
      })
    : await upstream(config, key, signal, prompt);
  if (response.status === 200) return response;
  if (!system) throw await failure(response, action === "models");
  const failureHeader = response.headers.get("X-Analyst-Failure") as Failure | null;
  const statusHeader = Number(response.headers.get("X-Analyst-Status")) || undefined;
  let detail: string | undefined;
  if (response.headers.get("content-type")?.includes("application/json")) {
    const payload = await response.json().catch(() => null);
    if (payload && typeof payload.error === "string" && payload.error.length <= 300) {
      detail = payload.error;
    }
  }
  if (failureHeader) throw new ProviderError(failureHeader, statusHeader, detail);
  if (response.status === 413)
    throw new ProviderError("request", 413, detail ?? "Request is too large for the local bridge.");
  if (response.status === 404)
    throw new ProviderError(
      "local",
      404,
      detail ?? "Local API bridge route not found. Rebuild and restart with npm run local.",
    );
  if (response.status === 400)
    throw new ProviderError("request", 400, detail ?? "Invalid request sent to the local bridge.");
  if (response.status >= 500)
    throw new ProviderError(
      "unavailable",
      response.status,
      detail ?? "Local bridge returned a server error (HTTP " + response.status + ").",
    );
  throw new ProviderError("local", response.status, detail);
}

export async function storedKey(config: Settings, signal: AbortSignal): Promise<boolean> {
  const response = await request(config, "status", signal);
  return (await response.json()).saved === true;
}

async function exchange<T>(
  config: Settings,
  action: "plan" | "models",
  cancel: AbortSignal,
  key: string | undefined,
  prompt: string | undefined,
  read: (response: Response, touch: () => void) => Promise<T>,
): Promise<T> {
  config = clean(config);
  const publicCatalog = action === "models" && !needsKey(config.provider, true) && needsKey(config.provider, false);
  const credential = publicCatalog ? "" : key?.trim() || (config.vault === "browser" ? await decrypt(config, cancel) : "");
  const limit = deadline(config.timeout, cancel);
  try {
    if (config.vault === "browser" && !credential && needsKey(config.provider, action === "models"))
      throw new ProviderError("no_key");
    const response = await request(config, action, limit.signal, credential, prompt);
    limit.touch();
    const result = await read(response, limit.touch);
    limit.signal.throwIfAborted();
    return result;
  } catch (error) {
    cancel.throwIfAborted();
    const cause = limit.signal.aborted ? limit.signal.reason : error;
    if (cause instanceof ProviderError) throw new Error(explain(config, cause));
    if (cause instanceof TypeError) throw new Error(explain(config, new ProviderError("network")));
    throw cause;
  } finally {
    limit.stop();
  }
}

export async function configure(config: Settings, key: string, password: string, remove = false) {
  const settings = clean(config);
  key = remove ? "" : key.trim();
  if (key.length > 4096 || /[^\x21-\x7e]/.test(key)) throw new Error("Enter a valid API key without spaces.");
  const db = await vault();
  try {
    const old = await db.get("providers", settings.provider);
    if (
      old?.hasKey &&
      (old.settings.vault !== settings.vault || binding(old.settings) !== binding(settings))
    ) {
      throw new Error("Delete the previous credential before changing its vault or endpoint.");
    }
    if (!remove && !settings.model && settings.provider !== "WebLLM")
      throw new Error("Choose a model or enter an ID.");
    let secret = old?.secret;
    if (settings.vault === "system" && (key || remove)) {
      await request(settings, remove ? "delete" : "save", AbortSignal.timeout(15000), key).catch((error) => {
        throw error instanceof ProviderError ? new Error(explain(settings, error)) : error;
      });
    } else if (key && !remove) secret = await encrypt(settings, key, password);
    if (remove) await db.delete("providers", settings.provider);
    else {
      const hasKey = !!key || (settings.vault === "system"
        ? await storedKey(settings, AbortSignal.timeout(15000)).catch((error) => {
            if (
              !needsKey(settings.provider, false) &&
              (error instanceof TypeError ||
                (error instanceof ProviderError && (error.code === "local" || error.status === 404)))
            ) {
              return false;
            }
            throw error instanceof ProviderError ? new Error(explain(settings, error)) : error;
          })
        : !!secret);
      if (!hasKey && needsKey(settings.provider, false)) throw new Error(explain(settings, new ProviderError("no_key")));
      await db.put("providers", { settings, hasKey, secret }, settings.provider);
    }
    lock();
    if (!remove) choose(settings.provider);
    else if (selectedProvider() === settings.provider) choose("");
  } finally {
    db.close();
  }
}

export async function discover(config: Settings, key: string, signal: AbortSignal): Promise<string[]> {
  if (config.provider === "WebLLM") {
    const { detectLocalAiHardware } = await import("@/lib/intelligence/local-ai");
    const info = await detectLocalAiHardware();
    if (!info.supported) throw new Error(info.detail);
    return ["Automatic · SmolLM2"];
  }
  return exchange(config, "models", signal, key, undefined, async (response, touch) =>
    modelIds(await readModels(response, touch), config.provider));
}

async function readModels(response: Response, touch: () => void) {
  if (!response.body) throw new ProviderError("listing");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let body = "";
  try {
    while (true) {
      const chunk = await reader.read();
      touch();
      if (chunk.done) break;
      body += chunk.value;
      if (body.length > 8_000_000) throw new Error("Model list too large. Enter the model ID manually.");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ProviderError("listing");
  }
  return parsed;
}

export async function plan(
  config: Settings,
  prompt: string,
  cancel: AbortSignal,
  progress: (n: number) => void,
  key?: string,
) {
  if (config.provider === "WebLLM") {
    const local = await import("@/lib/intelligence/local-ai");
    cancel.throwIfAborted();
    let initSignal: AbortSignal | undefined;
    let inferSignal: AbortSignal | undefined;
    try {
      if (local.getLocalAiSnapshot().status !== "ready") {
        // Initial model downloads (210-340 MB) need a separate budget from per-query inference.
        initSignal = AbortSignal.any([cancel, AbortSignal.timeout(Math.max(config.timeout, 600) * 1000)]);
        const onInitAbort = () => local.cancelEnhancedLocalIntelligence();
        initSignal.addEventListener("abort", onInitAbort, { once: true });
        try {
          await local.enableEnhancedLocalIntelligence();
        } finally {
          initSignal.removeEventListener("abort", onInitAbort);
        }
        cancel.throwIfAborted();
        if (initSignal.aborted) throw new Error("WebLLM model download timed out.");
        const afterInit = local.getLocalAiSnapshot();
        if (afterInit.status !== "ready") {
          throw new Error(afterInit.reason || "Local model failed to initialize.");
        }
      }
      inferSignal = AbortSignal.any([cancel, AbortSignal.timeout(config.timeout * 1000)]);
      const reply = await local.localPlan(prompt, inferSignal);
      cancel.throwIfAborted();
      if (inferSignal.aborted) throw new Error(`WebLLM timed out after ${config.timeout} seconds.`);
      return planSchema.parse(JSON.parse(reply));
    } catch (error) {
      cancel.throwIfAborted();
      if (inferSignal?.aborted) {
        throw new Error(`WebLLM timed out after ${config.timeout} seconds.`);
      }
      if (initSignal?.aborted) {
        throw new Error("WebLLM model download timed out.");
      }
      const reason = error instanceof Error && error.message ? error.message : "Check WebGPU or use Offline.";
      throw new Error(reason.startsWith("WebLLM") ? reason : "WebLLM · " + reason);
    }
  }
  return exchange(config, "plan", cancel, key, prompt, (response, touch) =>
    readPlan(response, progress, touch).catch((error) => {
      throw error instanceof ProviderError || error instanceof TypeError ? error : new ProviderError("plan");
    }),
  );
}
