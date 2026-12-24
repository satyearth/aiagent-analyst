import { useEffect, useState, useRef } from "react";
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
import { defaults, names, type Provider, type Settings } from "@/lib/ai/provider";

export function ProviderSettings() {
  const [saved, setSaved] = useState<Profile[]>([]);
  const [config, setConfig] = useState(defaults("OpenAI"));
  const [models, setModels] = useState<string[]>([]);
  const [key, setKey] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [stored, setStored] = useState<{ provider: string; saved: boolean }>();
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const { provider, vault } = config;
  const previous = saved.find((item) => item.provider === provider);
  const web = provider === "WebLLM";
  const inStore = vault === "system" && stored?.provider === provider ? stored.saved : undefined;
  const hasKey = inStore ?? previous?.hasKey;

  useEffect(() => {
    void profiles()
      .then((list) => {
        setSaved(list);
        const selected = list.find((p) => p.provider === selectedProvider());
        if (selected) setConfig(selected);
        setStatus(selected ? "Active · " + selected.provider : "Offline");
      })
      .catch(() => setStatus("Storage unavailable"));
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    if (vault !== "system" || provider === "Azure") return;
    const cancel = new AbortController();
    void storedKey(defaults(provider), cancel.signal)
      .then((found) => setStored({ provider, saved: found }))
      .catch(() => {});
    return () => cancel.abort();
  }, [provider, vault, saved]);

  function change(patch: Partial<Settings>) {
    setConfig({ ...config, ...patch });
    setStatus("");
  }

  async function act(action: "discover" | "test" | "save" | "delete") {
    if (action === "delete" && !confirm("Remove the saved " + provider + " configuration and credential?"))
      return;
    if (
      action === "test" &&
      !confirm(
        web
          ? "Load WebLLM on this device? The initial download can exceed 300 MB."
          : "Send a synthetic schema request to " + config.endpoint + "? Provider fees may apply.",
      )
    )
      return;
    const cancel = new AbortController();
    controller.current = cancel;
    const { signal } = cancel;
    setBusy(true);
    setStatus("Working…");
    try {
      if (action === "discover") {
        const list = await discover(config, key, signal);
        setModels(list);
        setStatus(
          list.length
            ? list.length + " models available"
            : "No chat models listed. Enter the model ID manually.",
        );
      } else if (action === "test") {
        await plan(config, '{"question":"Show schema","fields":["example"]}', signal, () => {}, key);
        signal.throwIfAborted();
        setStatus("Connection and plan validation succeeded");
      } else {
        await configure(
          action === "delete" ? (previous ?? config) : config,
          key,
          password,
          action === "delete",
        );
        setSaved(await profiles());
        setPassword("");
        setKey("");
        setStatus(action === "save" ? "Active · " + provider : "Removed · Offline");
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
      setBusy(false);
    }
  }
  return (
    <section className="ws-settings-section" id="providers">
      <h2>AI provider</h2>
      <p className="ws-card-sub">
        Offline analysis is available without a key. Review each external request before sending.
      </p>
      <fieldset disabled={busy} className="provider-fields">
        <label>
          Provider
          <select
            value={provider}
            onChange={(e) => {
              const name = e.target.value as Provider;
              setConfig(saved.find((item) => item.provider === name) ?? defaults(name));
              setModels([]);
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
                    setModels([]);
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
                onChange={(e) => change({ vault: e.target.value as Settings["vault"] })}
              >
                <option value="system">OS keyring · npm run local</option>
                <option value="browser">Encrypted browser vault</option>
              </select>
            </label>
            <label>
              API key
              <input
                autoComplete="new-password"
                type="password"
                value={key}
                placeholder={hasKey ? "Saved · type to replace" : "If required"}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            {vault === "browser" && key && (
              <label>
                Vault passphrase
                <input
                  autoComplete="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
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
      {!web && vault === "browser" && (
        <p>
          Requires browser-compatible APIs. Unlock after restart or inactivity. A compromised page can access
          unlocked keys. Lost passphrases require replacing the key.
        </p>
      )}
      <div className="ws-bar">
        {!web && (
          <button className="ws-tool" disabled={busy} onClick={() => act("discover")}>
            Refresh models
          </button>
        )}
        <button className="ws-tool" disabled={busy} onClick={() => act("test")}>
          Test connection
        </button>
        <button className="ws-tool" disabled={busy} onClick={() => act("save")}>
          Save and use
        </button>
        <button
          className="ws-tool"
          disabled={busy}
          onClick={() => {
            choose("");
            setStatus("Offline");
          }}
        >
          Use offline
        </button>
        {(previous || inStore) && (
          <button className="ws-tool" disabled={busy} onClick={() => act("delete")}>
            Delete configuration
          </button>
        )}
      </div>
      <p role="status">{status}</p>
    </section>
  );
}
