"use client";

import { ImportState, LoadingState } from "./workspace-state";
import { fieldTypeLabel } from "./field-label";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { editDataset, type Dataset } from "@/lib/data/catalog";
import {
  buildRecommendations,
  computeDeepProfile,
  evaluateQualityRule,
  inspectIssueRows,
  type ProfilingIssue,
  type QualityRuleResult,
} from "@/lib/data/profiling";
import type { ProfileSnapshot, QualityRule } from "@/lib/data/types";
import { Chart } from "./chart";
import { useDatasets } from "./datasets";

function findRootDataset(datasets: Dataset[], current: Dataset): Dataset {
  const byId = new Map(datasets.map(d => [d.id, d]));
  let cursor: Dataset | undefined = current;
  const seen = new Set<string>();
  while (cursor?.parentId && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    const parent = byId.get(cursor.parentId);
    if (!parent) break;
    cursor = parent;
  }
  return cursor ?? current;
}

export function DataProfiling() {
  const { active } = useDatasets();
  return <ProfileView key={active ? active.id + "/" + (active.storageKey ?? active.id) : ""} />;
}

function ProfileView() {
  const { datasets, active, ready, refreshAll } = useDatasets();
  const router = useRouter();

  const [computed, setComputed] = useState<{ id: string; snap: ProfileSnapshot }>();
  const [rawCompare, setRawCompare] = useState<{ id: string; score: number | null }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [selectedCol, setSelectedCol] = useState<string>("");
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>([]);
  const [ignoredIssueIds, setIgnoredIssueIds] = useState<string[]>([]);
  const [inspected, setInspected] = useState<{ title: string; columns: string[]; rows: (string | null)[][] }>();

  // Quality rules state
  const [ruleName, setRuleName] = useState("");
  const [ruleKind, setRuleKind] = useState<QualityRule["kind"]>("required");
  const [ruleCol, setRuleCol] = useState("");
  const [ruleSecondCol, setRuleSecondCol] = useState("");
  const [ruleOp, setRuleOp] = useState<NonNullable<QualityRule["operator"]>>("<=");
  const [ruleMin, setRuleMin] = useState("");
  const [ruleMax, setRuleMax] = useState("");
  const [ruleAllowed, setRuleAllowed] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleResults, setRuleResults] = useState<Record<string, QualityRuleResult>>({});

  const snapshot = active
    ? (computed?.id === active.id ? computed.snap : active.cachedProfile)
    : undefined;

  const rawRoot = useMemo(() => (active ? findRootDataset(datasets, active) : undefined), [datasets, active]);

  useEffect(() => {
    if (!active) return;
    if (active.cachedProfile && computed?.id !== active.id) return;
    if (computed?.id === active.id) return;

    let live = true;
    void computeDeepProfile(active)
      .then(async snap => {
        await editDataset(active.id, record => record.storageKey === active.storageKey ? { cachedProfile: snap } : {}).catch(() => {});
        if (live) {
          setComputed({ id: active.id, snap });
          setError("");
        }
      })
      .catch(e => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => { live = false; };
  }, [active, computed?.id]);

  async function recomputeProfile() {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      const snap = await computeDeepProfile(active);
      await editDataset(active.id, record => record.storageKey === active.storageKey ? { cachedProfile: snap } : {});
      setComputed({ id: active.id, snap });
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function compareWithRaw() {
    if (!rawRoot) return;
    setBusy(true);
    try {
      const rawSnap = rawRoot.cachedProfile ?? await computeDeepProfile(rawRoot);
      if (!rawRoot.cachedProfile) await editDataset(rawRoot.id, record => record.storageKey === rawRoot.storageKey ? { cachedProfile: rawSnap } : {}).catch(() => {});
      setRawCompare({ id: rawRoot.id, score: rawSnap.score });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const recommendations = useMemo<ProfilingIssue[]>(() => {
    if (!snapshot || !active) return [];
    return buildRecommendations(snapshot, active).filter(i => !ignoredIssueIds.includes(i.id));
  }, [snapshot, active, ignoredIssueIds]);

  const activeColName = selectedCol && snapshot?.columns.some(c => c.name === selectedCol)
    ? selectedCol
    : snapshot?.columns[0]?.name ?? "";
  const activeColProfile = snapshot?.columns.find(c => c.name === activeColName);

  const issueChartResult = useMemo(() => {
    if (!snapshot) return { columns: ["Column", "Issues"], rows: [] };
    return {
      columns: ["Column", "Issues"],
      rows: snapshot.columns.map(c => [
        c.name,
        String(c.absent + c.whitespace + c.inconsistent + c.outliers),
      ]).filter(row => Number(row[1]) > 0).slice(0, 15),
    };
  }, [snapshot]);

  const columnDistResult = useMemo(() => {
    if (!activeColProfile) return { columns: ["Bucket", "Count"], rows: [] };
    if (activeColProfile.histogram?.length) {
      return {
        columns: ["Range", "Count"],
        rows: activeColProfile.histogram.map(b => [b.bin, String(b.count)]),
      };
    }
    return {
      columns: ["Value", "Count"],
      rows: (activeColProfile.topValues ?? []).map(tv => [tv.value, String(tv.count)]),
    };
  }, [activeColProfile]);

  async function inspectWhere(title: string, whereSql: string) {
    if (!active) return;
    setError("");
    try {
      const res = await inspectIssueRows(active, whereSql, 20);
      setInspected({ title, ...res });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function reviewSelectedInCleaning() {
    if (!active || !selectedIssueIds.length) return;
    const chosen = recommendations.filter(r => selectedIssueIds.includes(r.id));
    if (!chosen.length) return;
    try {
      sessionStorage.setItem(
        `cleanlytics.profileQueue.${active.id}`,
        JSON.stringify(chosen.map(c => ({ op: c.suggestedOp, column: c.column, value: c.suggestedValue ?? "", title: c.title }))),
      );
    } catch {
      setError("Browser storage is unavailable. Open Cleaning Studio to choose an operation manually.");
      return;
    }
    router.push("/workspace/cleaning-studio");
  }

  async function addQualityRule() {
    if (!active) return;
    const targetCol = ruleCol || active.columns[0]?.name;
    if (!targetCol) return;
    const newRule: QualityRule = {
      id: crypto.randomUUID(),
      name: ruleName.trim() || `${ruleKind}: ${targetCol}`,
      kind: ruleKind,
      column: targetCol,
      secondColumn: (ruleKind === "cross_column" || ruleKind === "date_order") ? (ruleSecondCol || active.columns[1]?.name || targetCol) : undefined,
      operator: (ruleKind === "cross_column" || ruleKind === "date_order") ? ruleOp : undefined,
      min: ruleKind === "range" ? ruleMin : undefined,
      max: ruleKind === "range" ? ruleMax : undefined,
      allowed: ruleKind === "categories" ? ruleAllowed.split(",").map(s => s.trim()).filter(Boolean) : undefined,
      pattern: ruleKind === "regex" ? rulePattern : undefined,
    };
    await editDataset(active.id, record => ({ qualityRules: [...(record.qualityRules??[]),newRule] }));
    const res = await evaluateQualityRule(active, newRule);
    setRuleResults(prev => ({ ...prev, [newRule.id]: res }));
    setRuleName("");
    await refreshAll();
  }

  async function runAllQualityRules() {
    if (!active || !active.qualityRules?.length) return;
    setBusy(true);
    const out: Record<string, QualityRuleResult> = {};
    for (const r of active.qualityRules) {
      out[r.id] = await evaluateQualityRule(active, r);
    }
    setRuleResults(out);
    setBusy(false);
  }

  async function deleteQualityRule(id: string) {
    if (!active) return;
    await editDataset(active.id, record => ({ qualityRules: (record.qualityRules??[]).filter(r=>r.id!==id) }));
    await refreshAll();
  }

  if (!active) {
    return <>
      <h1>Data Profiling</h1>
      {ready ? <ImportState module="data-profiling" message="Import a file to check for missing values, duplicates, and unusual values." /> : <LoadingState>Opening local workspace…</LoadingState>}
    </>;
  }

  const effectiveRules = active.qualityRules ?? [];
  const priorRawScore = rawRoot && rawRoot.id !== active.id
    ? (rawCompare?.id === rawRoot.id ? rawCompare.score : rawRoot.cachedProfile?.score ?? null)
    : null;
  const scoreDelta = snapshot?.score != null && priorRawScore != null ? snapshot.score - priorRawScore : null;

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Data Profiling</h1>
        <p>Check missing values, duplicates, and unusual values in <strong>{active.name}</strong> ({active.rowCount.toLocaleString()} rows × {active.columns.length} columns)</p>
      </div>
      <div className="ws-bar-group">
        {rawRoot && rawRoot.id !== active.id && (
          <button className="ws-tool" disabled={busy} onClick={() => void compareWithRaw()}>
            Compare with original score
          </button>
        )}
        <button className="ws-tool" disabled={busy} onClick={() => void recomputeProfile()}>
          Check again
        </button>
        <Link className="ws-primary" href="/workspace/cleaning-studio">Continue to Cleaning Studio</Link>
      </div>
    </header>

    {error && <p className="ws-data-error" role="alert">{error}</p>}

    {!snapshot ? (
      <section className="ws-panel ws-data"><LoadingState>Checking all columns…</LoadingState></section>
    ) : (
      <>
        <section className="ws-card-grid" aria-label="Dataset quality metrics">
          <article className="ws-card ws-card-active">
            <span style={{ color: "var(--soft)", fontSize: ".8rem" }}>Quality score</span>
            <strong style={{ fontSize: "1.6rem" }}>{snapshot.score ?? "—"}%</strong>
            <div className="ws-meter"><i style={{ width: `${snapshot.score ?? 0}%` }} /></div>
            {scoreDelta !== null ? (
              <small className={scoreDelta >= 0 ? "ws-badge ws-badge-ok" : "ws-badge ws-badge-warn"}>
                vs raw ({priorRawScore}%): {scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta} pts
              </small>
            ) : (
              <small style={{ color: "var(--soft)" }}>100% × (1 − issues / {snapshot.rowCount * (snapshot.colCount * 4 + 1)} checks)</small>
            )}
          </article>

          <article className="ws-card">
            <span style={{ color: "var(--soft)", fontSize: ".8rem" }}>Size and completeness</span>
            <strong>{snapshot.rowCount.toLocaleString()} × {snapshot.colCount}</strong>
            <small style={{ color: "var(--soft)" }}>
              Missing cells: {snapshot.columns.reduce((s, c) => s + c.absent, 0).toLocaleString()} · Empty rows: {snapshot.emptyRows} · Empty cols: {snapshot.emptyColumns}
            </small>
          </article>

          <article className="ws-card">
            <span style={{ color: "var(--soft)", fontSize: ".8rem" }}>Duplicates</span>
            <strong>{snapshot.duplicates.toLocaleString()} exact</strong>
            <small style={{ color: "var(--soft)" }}>
              Fuzzy candidates: {snapshot.fuzzyDuplicatesSampled} ({snapshot.fuzzySampleSize < snapshot.rowCount ? `sampled ${snapshot.fuzzySampleSize} rows` : "exact scope"})
            </small>
          </article>

          <article className="ws-card">
            <span style={{ color: "var(--soft)", fontSize: ".8rem" }}>Primary key candidates</span>
            <strong>{snapshot.primaryKeyCandidates.length ? snapshot.primaryKeyCandidates.join(", ") : "None unique & non-null"}</strong>
            <small style={{ color: "var(--soft)" }}>Candidate columns contain unique values with no blanks.</small>
          </article>
        </section>

        <section className="ws-split-grid">
          <div className="ws-panel ws-data">
            <h2 style={{ padding: "12px 16px" }}>Column issues breakdown</h2>
            {issueChartResult.rows.length > 0
              ? <Chart result={issueChartResult} kind="bar" integerTicks />
              : <div className="ws-positive-state"><h3>No column issues found</h3><p>The checks found no missing values, whitespace problems, mixed types, or unusual values.</p><Link href="/workspace/analytics">Continue to analysis</Link></div>}
          </div>
          <div className="ws-panel ws-data">
            <div className="ws-bar">
              <h2 style={{ border: 0, padding: 0 }}>Column distribution · {activeColName}</h2>
              <select aria-label="Select column to inspect" value={activeColName} onChange={e => setSelectedCol(e.target.value)}>
                {snapshot.columns.map(c => <option key={c.name} value={c.name} title={c.type}>{c.name} · {fieldTypeLabel(c.type)}</option>)}
              </select>
            </div>
            <Chart result={columnDistResult} kind="bar" color="#47a8a2" integerTicks />
          </div>
        </section>

        {activeColProfile && (
          <section className="ws-panel ws-data" aria-label="Selected column statistical details">
            <div className="ws-bar">
              <div>
                <h2 style={{ border: 0, padding: 0 }}>Column profile: {activeColProfile.name}</h2>
                <p>
                  Type: {activeColProfile.type} · Valid: {activeColProfile.validPct}% · Invalid: {Math.max(0,100-activeColProfile.validPct-activeColProfile.emptyPct).toFixed(1)}% · Empty: {activeColProfile.emptyPct}% · Distinct: {activeColProfile.unique.toLocaleString()} · Mode: {activeColProfile.mode ?? "—"}
                </p>
              </div>
              {activeColProfile.piiHints?.length && (
                <span className="ws-badge ws-badge-warn">Possible sensitive data (pattern matches can produce false positives): {activeColProfile.piiHints.join(", ")}</span>
              )}
            </div>
            <div className="ws-insights">
              {activeColProfile.min != null && <div className="ws-insight"><strong>Min / Max</strong>{activeColProfile.min} → {activeColProfile.max}</div>}
              {activeColProfile.mean != null && <div className="ws-insight"><strong>Mean / Median</strong>{activeColProfile.mean} / {activeColProfile.median}</div>}
              {activeColProfile.stddev != null && <div className="ws-insight"><strong>StdDev / Variance</strong>{activeColProfile.stddev} / {activeColProfile.variance}</div>}
              {activeColProfile.q1 != null && <div className="ws-insight"><strong>Quartiles (Q1 / Q3)</strong>{activeColProfile.q1} / {activeColProfile.q3} (IQR {Number(activeColProfile.q3) - Number(activeColProfile.q1)} · {activeColProfile.outliers} IQR outliers)</div>}
              {activeColProfile.minLen != null && <div className="ws-insight"><strong>Text length (min / avg / max)</strong>{activeColProfile.minLen} / {activeColProfile.avgLen} / {activeColProfile.maxLen}</div>}
              {activeColProfile.dateFormat && <div className="ws-insight"><strong>Detected date format</strong>{activeColProfile.dateFormat}</div>}
              {activeColProfile.categoryVariants?.length ? (
                <div className="ws-insight"><strong>Case/space variants</strong>{activeColProfile.categoryVariants.map(g => g.join(" ≈ ")).join("; ")}</div>
              ) : null}
              <div className="ws-insight">
                <strong>Top frequencies</strong>
                {(activeColProfile.topValues ?? []).slice(0, 4).map(tv => `${tv.value} (${tv.count})`).join(", ") || "—"}
              </div>
            </div>
          </section>
        )}

        <section className="ws-panel ws-data" aria-label="All columns profile matrix">
          <h2 style={{ padding: "12px 16px" }}>Column-by-column summary</h2>
          <div className="ws-grid-scroll">
            <table>
              <thead>
                <tr>
                  <th>Column</th><th>Type</th><th>Valid %</th><th>Empty %</th><th>Distinct</th><th>Whitespace</th><th>Type mismatch</th><th>Outliers</th><th>Min / Avg len</th><th>Max / Mean</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.columns.map(c => (
                  <tr key={c.name} style={{ cursor: "pointer" }} onClick={() => setSelectedCol(c.name)}>
                    <th scope="row">{c.name}</th>
                    <td>{c.type}</td>
                    <td>{c.validPct}%</td>
                    <td>{c.emptyPct}%</td>
                    <td>{c.unique.toLocaleString()}</td>
                    <td>{c.whitespace}</td>
                    <td>{c.inconsistent ? `${c.inconsistent} (→${c.expected})` : 0}</td>
                    <td>{c.outliers}</td>
                    <td>{c.min ?? (c.minLen != null ? `len ${c.minLen}` : "—")}</td>
                    <td>{c.mean ?? c.max ?? (c.maxLen != null ? `len ${c.maxLen}` : "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ws-panel ws-data ws-controls" aria-label="Detected issues and recommendations">
          <div className="ws-bar">
            <div>
              <h2 style={{ border: 0, padding: 0 }}>Detected issues &amp; consent checklist ({recommendations.length})</h2>
              <p>All suggestions are unselected by default. Inspect rows or select specific fixes to review and preview in Cleaning Studio.</p>
            </div>
            <div className="ws-bar-group">
              {ignoredIssueIds.length > 0 && (
                <button className="ws-tool" onClick={() => setIgnoredIssueIds([])}>Show dismissed ({ignoredIssueIds.length})</button>
              )}
              <button className="ws-primary" disabled={!selectedIssueIds.length} onClick={reviewSelectedInCleaning}>
                Review selected in Cleaning Studio ({selectedIssueIds.length})
              </button>
            </div>
          </div>

          {recommendations.length === 0 ? (
            <p style={{ padding: 16 }}>No data quality issues detected in this dataset snapshot.</p>
          ) : (
            <div className="ws-queue">
              {recommendations.map(rec => (
                <div key={rec.id} className="ws-queue-item">
                  <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 0, flexDirection: "row" }}>
                    <input
                      type="checkbox"
                      aria-label={`Select fix: ${rec.title}`}
                      checked={selectedIssueIds.includes(rec.id)}
                      onChange={e => setSelectedIssueIds(prev => e.target.checked ? [...prev, rec.id] : prev.filter(x => x !== rec.id))}
                    />
                    <div>
                      <strong>{rec.title}</strong>{" "}
                      <span className={rec.severity === "high" ? "ws-badge ws-badge-warn" : "ws-badge"}>{rec.severity}</span>
                      <div style={{ fontSize: ".82rem", color: "var(--soft)" }}>{rec.description} Suggested: <code>{rec.suggestedOp}</code></div>
                    </div>
                  </label>
                  <div className="ws-bar-group">
                    <button className="ws-tool" onClick={() => void inspectWhere(rec.title, rec.whereSql)}>Inspect affected rows</button>
                    <button className="ws-tool" onClick={() => {
                      setIgnoredIssueIds(prev => [...prev, rec.id]);
                      setSelectedIssueIds(prev => prev.filter(x => x !== rec.id));
                    }}>Ignore</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="ws-panel ws-data ws-controls" aria-label="User-defined data quality rules">
          <div className="ws-bar">
            <div>
              <h2 style={{ border: 0, padding: 0 }}>Custom quality validation rules ({effectiveRules.length})</h2>
              <p>Define project constraints saved alongside this dataset and validate on demand.</p>
            </div>
            <button className="ws-tool" disabled={busy || !effectiveRules.length} onClick={() => void runAllQualityRules()}>
              Run validation rules
            </button>
          </div>
          <fieldset>
            <label>Rule name<input placeholder="e.g. Units positive" value={ruleName} onChange={e => setRuleName(e.target.value)} /></label>
            <label>Rule type
              <select aria-label="Quality rule type" value={ruleKind} onChange={e => setRuleKind(e.target.value as QualityRule["kind"])}>
                <option value="required">Required (non-null/non-empty)</option>
                <option value="unique">Unique key constraint</option>
                <option value="range">Numeric range (min / max)</option>
                <option value="categories">Allowed categories</option>
                <option value="regex">Regex format match</option>
                <option value="cross_column">Cross-column numeric comparison</option>
                <option value="date_order">Date order comparison</option>
              </select>
            </label>
            <label>Column
              <select aria-label="Quality rule column" value={ruleCol || active.columns[0]?.name} onChange={e => setRuleCol(e.target.value)}>
                {active.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </label>
            {ruleKind === "range" && <>
              <label>Min<input aria-label="Rule min" value={ruleMin} onChange={e => setRuleMin(e.target.value)} /></label>
              <label>Max<input aria-label="Rule max" value={ruleMax} onChange={e => setRuleMax(e.target.value)} /></label>
            </>}
            {ruleKind === "categories" && (
              <label>Allowed values (comma-separated)<input aria-label="Allowed categories" placeholder="North, South" value={ruleAllowed} onChange={e => setRuleAllowed(e.target.value)} /></label>
            )}
            {ruleKind === "regex" && (
              <label>Regex pattern<input aria-label="Regex pattern" placeholder="^[A-Z]{2}-\\d+$" value={rulePattern} onChange={e => setRulePattern(e.target.value)} /></label>
            )}
            {(ruleKind === "cross_column" || ruleKind === "date_order") && <>
              <label>Operator
                <select aria-label="Rule operator" value={ruleOp} onChange={e => setRuleOp(e.target.value as NonNullable<QualityRule["operator"]>)}>
                  <option value="<=">&lt;=</option><option value="<">&lt;</option><option value=">=">&gt;=</option><option value=">">&gt;</option><option value="=">=</option><option value="!=">!=</option>
                </select>
              </label>
              <label>Second column
                <select aria-label="Rule second column" value={ruleSecondCol || active.columns[1]?.name || active.columns[0]?.name} onChange={e => setRuleSecondCol(e.target.value)}>
                  {active.columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              </label>
            </>}
            <button className="ws-primary" onClick={() => void addQualityRule()}>Add rule</button>
          </fieldset>
          {effectiveRules.length > 0 && (
            <div className="ws-queue">
              {effectiveRules.map(rule => {
                const res = ruleResults[rule.id];
                return (
                  <div key={rule.id} className="ws-queue-item">
                    <div>
                      <strong>{rule.name}</strong> ({rule.kind} on <code>{rule.column}</code>)
                      {res && (res.error
                        ? <span className="ws-badge ws-badge-warn" style={{ marginLeft: 8 }}>Error: {res.error}</span>
                        : <span className={res.passed ? "ws-badge ws-badge-ok" : "ws-badge ws-badge-warn"} style={{ marginLeft: 8 }}>
                            {res.passed ? "PASS (0 failed)" : `FAIL (${res.failedCount} rows · ${res.failedPct}%)`}
                          </span>)}
                    </div>
                    <div className="ws-bar-group">
                      {res && !res.passed && !res.error && (
                        <button className="ws-tool" onClick={() => void inspectWhere(`Rule failed: ${rule.name}`, res.whereSql)}>Inspect failing rows</button>
                      )}
                      <button className="ws-tool" onClick={() => void deleteQualityRule(rule.id)}>Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {inspected && (
          <section className="ws-drawer" aria-label="Affected rows inspector">
            <div className="ws-bar" style={{ padding: 0, border: 0 }}>
              <strong>Inspecting up to 20 matching rows · {inspected.title}</strong>
              <button className="ws-tool" onClick={() => setInspected(undefined)}>Close inspector</button>
            </div>
            {inspected.rows.length === 0 ? (
              <p>No matching rows returned for this filter predicate.</p>
            ) : (
              <div className="ws-grid-scroll" style={{ maxHeight: 260 }}>
                <table>
                  <thead><tr>{inspected.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                  <tbody>{inspected.rows.map((r, ri) => <tr key={ri}>{r.map((v, ci) => <td key={ci}>{v ?? <em>NULL</em>}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </>
    )}
  </>;
}
