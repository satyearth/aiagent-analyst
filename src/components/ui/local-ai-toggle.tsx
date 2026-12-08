"use client";

import { useState } from "react";
import {
  cancelEnhancedLocalIntelligence,
  clearCachedLocalAiWeights,
  detectLocalAiHardware,
  enableEnhancedLocalIntelligence,
  useLocalAiState,
} from "@/lib/intelligence/local-ai";
import { Glyph } from "./glyph";

export function LocalIntelligenceControl({
  compact = false,
  showClearCache = false,
}: {
  compact?: boolean;
  showClearCache?: boolean;
}) {
  const ai = useLocalAiState();
  const [expanded, setExpanded] = useState(false);
  const [hardwareNote, setHardwareNote] = useState<string>("");
  const [checking, setChecking] = useState(false);
  const [clearedMsg, setClearedMsg] = useState("");

  async function inspectDevice() {
    setExpanded(v => !v);
    if (!hardwareNote && !checking) {
      setChecking(true);
      const info = await detectLocalAiHardware();
      setHardwareNote(info.detail);
      setChecking(false);
    }
  }

  return (
    <div className={compact ? "ai-box ai-box-compact" : "ai-box"}>
      <div className="ai-box-head">
        <div className="ai-box-title">
          <span className="ai-icon"><Glyph name="sparkles" /></span>
          <div>
            <strong>Enable enhanced local intelligence</strong>
            <p className="ai-box-sub">
              {ai.status === "ready"
                ? "Active locally in this browser. Outputs are schema-validated; numbers always come from DuckDB."
                : ai.status === "downloading"
                  ? ai.progressText || "Downloading local model into browser cache…"
                  : "Optional local helper. Deterministic semantic analysis is active without any download."}
            </p>
          </div>
        </div>

        <div className="ai-box-actions">
          {ai.status === "ready" && (
            <span className="ds-badge ds-badge-active">Local AI ready</span>
          )}
          {ai.status === "downloading" ? (
            <button type="button" className="ws-tool" onClick={cancelEnhancedLocalIntelligence}>
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="ws-tool"
              aria-expanded={expanded}
              onClick={() => void inspectDevice()}
            >
              {expanded ? "Hide details" : ai.status === "ready" ? "Manage" : "Configure"}
            </button>
          )}
        </div>
      </div>

      {ai.status === "downloading" && (
        <div className="ai-progress-wrap" aria-live="polite">
          <div className="ai-progress-track">
            <div
              className="ai-progress-fill"
              style={{ width: `${Math.max(4, Math.min(100, Math.round(ai.progressRatio * 100)))}%` }}
            />
          </div>
          <span className="ai-progress-pct">{Math.round(ai.progressRatio * 100)}%</span>
        </div>
      )}

      {expanded && ai.status !== "downloading" && (
        <div className="ai-consent">
          <ul className="ai-facts">
            <li><strong>One-time download:</strong> ~210–340 MB (`SmolLM2-360M-Instruct`, Apache-2.0 license), cached inside your browser so repeated runs do not re-download.</li>
            <li><strong>Device requirements:</strong> A WebGPU-capable desktop or modern browser with graphics memory available.</li>
            <li><strong>100% browser-local:</strong> Your workbook columns and numbers never leave this device; AI only assists with context and plain-language summaries while calculations remain deterministic.</li>
          </ul>
          {hardwareNote && <p className="ai-device-note">{checking ? "Checking graphics support…" : hardwareNote}</p>}
          {ai.reason && <p role="status" className="ai-device-note">{ai.reason}</p>}
          {clearedMsg && <p role="status" className="ai-device-note">{clearedMsg}</p>}
          <div className="ai-consent-actions">
            {ai.status !== "ready" && (
              <button
                type="button"
                className="ws-primary"
                disabled={!ai.supported && ai.status === "unsupported"}
                onClick={() => void enableEnhancedLocalIntelligence()}
              >
                Agree &amp; download locally
              </button>
            )}
            {(showClearCache || ai.status === "ready") && (
              <button
                type="button"
                className="ws-tool"
                onClick={() => {
                  void clearCachedLocalAiWeights().then(() => {
                    setClearedMsg("Cleared cached local AI model weights.");
                  });
                }}
              >
                Clear model cache
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
