import { openDB } from "idb";
import { baseURL, names, planSchema, readPlan, settingsSchema, upstream, type Settings } from "./provider";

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
    return records.map((record) => ({ ...settingsSchema.parse(record.settings), hasKey: !!record.hasKey }));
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
    const input = document.createElement("input");
    const submit = document.createElement("button");
    const cancel = document.createElement("button");
    const label = document.createElement("label");
    label.textContent = "Unlock " + provider + " browser vault";
    input.type = "password";
    input.autocomplete = "current-password";
    input.required = true;
    label.append(input);
    submit.textContent = "Unlock";
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.onclick = () => dialog.close();
    form.method = "dialog";
    form.onsubmit = () => resolve(input.value);
    form.append(label, submit, cancel);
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
  const { provider, model, tools, timeout, vault } = config;
  return settingsSchema.parse({ provider, model, tools, timeout, vault, endpoint: baseURL(config) });
}

async function request(
  config: Settings,
  action: "plan" | "models" | "save" | "delete",
  signal: AbortSignal,
  key?: string,
  prompt?: string,
) {
  const body = { config: clean(config), action, key, prompt };
  const system = config.vault === "system";
  const response = system
    ? await fetch("/api/analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Analyst": "local" },
        body: JSON.stringify(body),
        signal,
        redirect: "error",
      })
    : await upstream(config, key || (await decrypt(config, signal)), signal, prompt);
  if (response.ok) return response;
  const reason =
    system && response.status === 403
      ? "Start with npm run local or use browser storage."
      : response.status === 401 || response.status === 403
        ? "Check the API key and permissions."
        : response.status === 429
          ? "Rate limit exceeded. Try later."
          : system && response.status === 503
            ? "Unlock the OS credential store or use browser storage."
            : "Request failed (" + response.status + "). Check the endpoint and model.";
  throw new Error(config.provider + " · " + reason);
}

export async function configure(config: Settings, key: string, password: string, remove = false) {
  const settings = clean(config);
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
      await request(settings, remove ? "delete" : "save", AbortSignal.timeout(15000), key || undefined);
    } else if (key && !remove) secret = await encrypt(settings, key, password);
    if (remove) await db.delete("providers", settings.provider);
    else await db.put("providers", { settings, hasKey: !!key || !!old?.hasKey, secret }, settings.provider);
    lock();
    choose(remove ? "" : settings.provider);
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
  const response = await request(config, "models", signal, key);
  if (!response.body) throw new Error("Empty model list. Enter the model ID manually.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let body = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      body += chunk.value;
      if (body.length > 8_000_000) throw new Error("Model list too large. Enter the model ID manually.");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const models = JSON.parse(body)?.data;
  if (!Array.isArray(models)) throw new Error("Model listing unavailable. Enter the model ID manually.");
  return models
    .map((model) => model?.id)
    .filter((id) => typeof id === "string" && id.length <= 200)
    .sort();
}

export async function plan(
  config: Settings,
  prompt: string,
  cancel: AbortSignal,
  progress: (n: number) => void,
  key?: string,
) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(config.timeout * 1000)]);
  if (config.provider === "WebLLM") {
    const local = await import("@/lib/intelligence/local-ai");
    await local.enableEnhancedLocalIntelligence();
    signal.throwIfAborted();
    const reply = await local.localPlan(prompt);
    return planSchema.parse(JSON.parse(reply));
  }
  const response = await request(config, "plan", signal, key, prompt);
  try {
    return await readPlan(response, progress);
  } catch {
    throw new Error(config.provider + " did not return a valid analysis plan. Check model and tool support.");
  }
}
