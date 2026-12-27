import { useEffect, useState, useRef } from "react";
import { Glyph } from "@/components/ui/glyph";
import {
  configure,
  discover,
  profiles,
  choose,
  plan,
  selectedProvider,
  storedKey,
  type Profile,
} from "@/lib/ai/client";
import { ModelPicker } from "./model-picker";
import { baseURL, defaults, names, type Provider, type Settings } from "@/lib/ai/provider";

function normalizedEndpoint(config: Settings): string {
  try {
    return baseURL(config);
  } catch {
    return config.endpoint;
  }
}

export function ProviderSettings() {
  const [saved, setSaved] = useState<Profile[]>([]);
  const [config, setConfig] = useState(defaults("OpenAI"));
  const [models, setModels] = useState<string[]>([]);
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [stored, setStored] = useState<{ provider: Provider; endpoint: string; saved: boolean }>();
  const [bridgeUnavailable, setBridgeUnavailable] = useState<{ provider: Provider; endpoint: string }>();
  const [busy, setBusy] = useState<"initial" | "discover" | "test" | "save" | "delete" | "">("initial");
  const controller = useRef<AbortController | null>(null);
  const automatic = useRef<AbortController | null>(null);
  const edited = useRef(false);
  const { provider, vault, endpoint } = config;
  const normEndpoint = normalizedEndpoint(config);
  const previous = saved.find((item) => item.provider === provider);
  const web = provider === "WebLLM";
  const initializing = busy === "initial";
  const isLocalHost =
    typeof window !== "undefined" && ["localhost:3000", "127.0.0.1:3000"].includes(window.location.host);
  const inStore =
    vault === "system" && stored?.provider === provider && stored.endpoint === normEndpoint
      ? stored.saved
      : undefined;
  const keyringUnreachable =
    !web &&
    vault === "system" &&
    !initializing &&
    (!isLocalHost ||
      (bridgeUnavailable?.provider === provider && bridgeUnavailable.endpoint === normEndpoint));
  const previousMatches =
    previous && previous.vault === vault && normalizedEndpoint(previous) === normEndpoint;
  const hasKey = inStore ?? (previousMatches && previous.hasKey);

  useEffect(() => {
    void profiles()
      .then((list) => {
        setSaved(list);
        const selected = list.find((p) => p.provider === selectedProvider());
        if (selected) setConfig(selected);
        setStatus(selected ? "Active · " + selected.provider : "Offline");
      })
      .catch(() => setStatus("Storage unavailable"))
      .finally(() => setBusy(""));
    return () => {
      controller.current?.abort();
      automatic.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (vault !== "system" || initializing || !["localhost:3000", "127.0.0.1:3000"].includes(location.host)) return;
    try {
      baseURL({ ...defaults(provider), endpoint });
    } catch {
      return;
    }
    const cancel = new AbortController();
    const timer = setTimeout(() => {
      void storedKey({ ...defaults(provider), endpoint }, cancel.signal)
        .then((found) => {
          if (!cancel.signal.aborted) {
            setBridgeUnavailable(undefined);
            setStored({ provider, endpoint: normEndpoint, saved: found });
          }
        })
        .catch(() => {
          if (!cancel.signal.aborted) {
            setBridgeUnavailable({ provider, endpoint: normEndpoint });
          }
        });
    }, provider === "Azure" ? 500 : 0);
    return () => {
      clearTimeout(timer);
      cancel.abort();
    };
  }, [provider, vault, saved, endpoint, normEndpoint, initializing]);

  function clearDiscovery() {
    automatic.current?.abort();
    edited.current = false;
    setModels([]);
    setStatus("");
  }

  async function loadModels(signal: AbortSignal) {
    const list = await discover(config, key, signal);
    signal.throwIfAborted();
    setModels(list);
    setStatus(list.length ? `${list.length} model${list.length === 1 ? "" : "s"} available`
      : "No chat models listed. Enter the model ID manually.");
  }

  function autoDiscover() {
    if (!edited.current || !key.trim() || provider === "Custom") return;
    edited.current = false;
    const cancel = new AbortController();
    automatic.current = cancel;
    setStatus("Loading models…");
    void loadModels(cancel.signal).catch((error) => {
      if (!cancel.signal.aborted) setStatus(error instanceof Error ? error.message : "Refresh models or enter an ID.");
    });
  }

  function change(patch: Partial<Settings>) {
    setConfig({ ...config, ...patch });
    setStatus("");
  }

  async function act(action: "discover" | "test" | "save" | "delete") {
    if (controller.current) return;
    automatic.current?.abort();
    edited.current = false;
    if (action === "test" && !web && !config.model.trim()) return setStatus("Choose a model or enter an ID.");
    if (action === "delete" && !confirm("Remove the saved " + provider + " configuration and credential?"))
      return;
    const cancel = new AbortController();
    controller.current = cancel;
    const { signal } = cancel;
    setBusy(action);
    setStatus("Working…");
    try {
      if (action === "discover") {
        await loadModels(signal);
      } else if (action === "test") {
        if (!confirm(web ? "Load WebLLM on this device? The initial download can exceed 300 MB."
          : "Send a synthetic schema request to " + baseURL(config) + "? Provider fees may apply."))
          return setStatus("Stopped");
        await plan(config, '{"question":"Show schema","fields":["example"]}', signal, () => {}, key);
        signal.throwIfAborted();
        setStatus("Connection and plan validation succeeded");
      } else {
        const deleteTarget =
          previousMatches ? previous : inStore ? config : (previous ?? config);
        await configure(
          action === "delete" ? deleteTarget : config,
          key,
          password,
          action === "delete",
        );
        setSaved(await profiles());
        setPassword("");
        setKey("");
        setStored(undefined);
        if (action === "delete") {
          setConfig(defaults(provider));
          setModels([]);
        }
        setStatus(action === "save" ? "Active · " + provider : "Removed · " + (selectedProvider() ?? "Offline"));
      }
    } catch (error) {
      setStatus(
        signal.aborted
          ? "Stopped"
          : error instanceof Error && !(error instanceof SyntaxError)
            ? error.message
            : "Provider request failed",
      );
    } finally {
      controller.current = null;
      setBusy("");
    }
  }
  return (
    <section className="ws-settings-section" id="providers">
      <h2>AI provider</h2>
      <p className="ws-card-sub">
        Offline analysis needs no key. Leaving the API key field loads models from the selected preset.
        Custom endpoints require Refresh models.
      </p>
      <fieldset disabled={!!busy} className="provider-fields">
        <label>
          Provider
          <select
            value={provider}
            onChange={(e) => {
              const name = e.target.value as Provider;
              setConfig(saved.find((item) => item.provider === name) ?? defaults(name));
              clearDiscovery();
              setPassword("");
              setKey("");
              setStatus("");
            }}
          >
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        {web ? (
          <p>Automatic SmolLM2 selection · WebGPU required. First use downloads a model.</p>
        ) : (
          <>
            {["Custom", "Azure"].includes(provider) && (
              <label>
                HTTPS endpoint
                <input
                  type="url"
                  value={config.endpoint}
                  onChange={(e) => {
                    change({ endpoint: e.target.value });
                    setKey("");
                    clearDiscovery();
                  }}
                />
              </label>
            )}
            <ModelPicker value={config.model} models={models} onChange={(model) => change({ model })} />
            <label>
              Credential storage
              <select
                disabled={provider === "Custom"}
                value={vault}
                onChange={(e) => {
                  clearDiscovery();
                  setPassword("");
                  change({ vault: e.target.value as Settings["vault"] });
                }}
              >
                <option value="system">OS keyring · npm run local</option>
                <option value="browser">Encrypted browser vault</option>
              </select>
              {provider === "Custom" && (
                <small className="provider-hint">Custom endpoints use encrypted browser storage.</small>
              )}
            </label>
            <div className="provider-key-field">
              <label htmlFor="provider-api-key">API key</label>
              <div className="provider-key-control">
                <input
                  id="provider-api-key"
                  autoComplete="new-password"
                  type={showKey ? "text" : "password"}
                  value={key}
                  placeholder={hasKey ? "Saved · type to replace" : "If required"}
                  onChange={(e) => {
                    clearDiscovery();
                    edited.current = true;
                    setKey(e.target.value);
                  }}
                  onBlur={(e) => {
                    if (!e.relatedTarget?.closest("button,select")) autoDiscover();
                  }}
                />
                <button
                  type="button"
                  className="provider-key-toggle"
                  aria-label={showKey ? "Hide secret" : "Reveal secret"}
                  title={showKey ? "Hide API key" : "Show API key"}
                  aria-pressed={showKey}
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  <Glyph name={showKey ? "eyeOff" : "eye"} />
                </button>
              </div>
            </div>
            {vault === "browser" && key && (
              <label>
                Vault passphrase
                <input
                  autoComplete="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <small className="provider-hint">Minimum 12 characters</small>
              </label>
            )}
            <label>
              Timeout in seconds
              <input
                type="number"
                min="5"
                max="300"
                value={config.timeout}
                onChange={(e) => change({ timeout: Number(e.target.value) })}
              />
            </label>
            <label>
              <input type="checkbox" checked={config.stream !== false}
                onChange={(e) => change({ stream: e.target.checked })} /> Stream response
            </label>
            <label>
              <input
                type="checkbox"
                checked={config.tools}
                onChange={(e) => change({ tools: e.target.checked })}
              />{" "}
              Native tool calling
            </label>
          </>
        )}
      </fieldset>
      {!web && inStore && !previous && (
        <p className="provider-hint">
          API key found in OS store. Choose a model and click Save and use to activate it in this browser profile.
        </p>
      )}
      {keyringUnreachable && (
        <p className="provider-note">
          OS keyring bridge is unavailable in this session. Start with <code>npm run local</code> or switch Credential storage to Encrypted browser vault.
        </p>
      )}
      {!web && vault === "browser" && (
        <p>
          Requires browser-compatible APIs. Unlock after restart or inactivity. A compromised page can access
          unlocked keys. Lost passphrases require replacing the key.
        </p>
      )}
      <div className="ws-bar">
        <button className="ws-primary" disabled={!!busy} onClick={() => act("save")}>
          Save and use
        </button>
        {!web && (
          <button className="ws-tool" disabled={!!busy} onClick={() => act("discover")}>
            Refresh models
          </button>
        )}
        <button className="ws-tool" disabled={!!busy} onClick={() => act("test")}>
          Test connection
        </button>
        <button
          className="ws-tool"
          disabled={!!busy}
          onClick={() => {
            clearDiscovery();
            setPassword("");
            setKey("");
            choose("");
            setStatus("Offline");
          }}
        >
          Use offline
        </button>
        {(previous || inStore) && (
          <button className="ws-tool ws-danger" disabled={!!busy} onClick={() => act("delete")}>
            Delete configuration
          </button>
        )}
        {(busy === "test" || busy === "discover") && (
          <button className="ws-tool" onClick={() => controller.current?.abort()}>Stop</button>
        )}
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
