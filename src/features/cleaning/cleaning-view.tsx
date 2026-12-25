"use client";

import { worksheetCache } from "@/lib/cleaning/worksheet-cache";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { checkQuality, type BeginnerQualityItem, type QualityFixChoice } from "@/lib/analytics/data-analysis";
import { type Dataset } from "@/lib/storage/catalog";
import { cleaningPlan, review, type Step } from "@/lib/cleaning/cleaning";
import { ensureTable } from "@/lib/database/engine";
import { emptyModel, validateModel } from "@/lib/analytics/modeling";
import { newTransform, runPipeline, type CleaningImpact } from "@/lib/cleaning/pipeline";
import { inspectIssueCellIndices, inspectIssueRows } from "@/lib/cleaning/profiling";
import { activeProjectTables, proposeWorkbookImprovements, type ConnectionProposal } from "@/lib/analytics/workbook-analytics";
import { columnLetters, worksheetRow } from "@/lib/parsing/workbook-structure";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { errorText } from "@/hooks/use-async-resource";
import { useDatasets } from "@/providers/dataset-provider";
import { ResultTable } from "@/components/ui/chart";
import { useWorkspaceDialog } from "@/components/ui/dialogs";
import { requestWorkbookIntelligence, useLocalAiState } from "@/lib/intelligence/local-ai";
import {
  WorkbookWorkspace,
  type CellIssueHighlight,
  type WorkbookFocusTarget,
} from "@/features/spreadsheet/spreadsheet-preview";

interface SheetScanResult {
  dataset: Dataset;
  items: BeginnerQualityItem[];
  genericHeaders: string[];
  /** Affected 0-based row indices per issue ID */
  rowIndices: Record<string, number[]>;
  examples:Record<string,string[]>;
  counts:Record<string,number>;
}

const scanSheet = worksheetCache(async sheet => {
  const res = await checkQuality(sheet);
  const counts:Record<string,number>={};
  const examples:Record<string,string[]>={};
  const rowIndices: Record<string, number[]> = {};
  await Promise.all(
    res.items.map(async item => {
      if (sheet.columns.some(c => c.name === item.issue.column)) {
        const choice=item.choices.find(c=>c.recommended) ?? item.choices.find(c=>c.step.op==="Standardize categories");
        let where=item.issue.whereSql;
        if(choice && (!choice.requiresDecision || choice.step.op==="Standardize categories")){
          const plan=cleaningPlan(sheet,choice.step);
          if(!plan.dedup && plan.condition) where=plan.condition;
          const result=await review(sheet,choice.step).catch(()=>undefined);
          if(result) counts[item.issue.id]=result.affected;
          if(result?.rows[0]) examples[item.issue.id]=result.rows[0];
        }
        rowIndices[item.issue.id] = await inspectIssueCellIndices(sheet, where, 100);
      }
    }),
  );
  return {
    dataset: sheet,
    items: res.items.map(item => ({ ...item, issue: { ...item.issue, affectedCount: counts[item.issue.id] ?? item.issue.affectedCount } })),
    genericHeaders: res.genericHeaders,
    rowIndices,examples,counts,
  } satisfies SheetScanResult;
});

const destructive = (step: Step) => ["Drop missing rows","Cap outliers (IQR)","Fill missing (median)","Clear formula errors"].includes(step.op);

interface SheetPreview {
  scan: SheetScanResult;
  choices: QualityFixChoice[];
  steps: Step[];
  predictedRows: number;
  impact: CleaningImpact;
  edits: number;
  example?: string;
}

function CleaningReview({ previews, links, risky }: {
  previews: SheetPreview[];
  links: ConnectionProposal[];
  risky: boolean;
}) {
  return <div className="sc-review">
    {previews.some(p => p.choices.some(c => c.requiresDecision)) && (
      <p className="sc-warning">Approval includes the listed decisions. Check repeated rows and category matches before continuing.</p>
    )}
    {risky && <strong className="sc-warning">Warning — these changes may remove valid records or alter totals. Cancel to revise your selection.</strong>}
    <p>{previews.length ? "Changes will be saved in a copy. Your original stays untouched." : "Only sheet connections will change. Your original stays untouched."}</p>
    {previews.map(({scan, choices, predictedRows, edits, impact, example}) => {
      const removed = scan.dataset.rowCount - predictedRows;
      return <section key={scan.dataset.id}>
        <h3>{shortDatasetLabel(scan.dataset)}</h3>
        <div className="sc-counts">{edits.toLocaleString()} cell {edits === 1 ? "edit" : "edits"} · {scan.dataset.rowCount.toLocaleString()} → {predictedRows.toLocaleString()} rows</div>
        {removed > 0 && <strong>{removed.toLocaleString()} {removed === 1 ? "row" : "rows"} will be removed</strong>}
        {impact.warning && <p className="sc-warning">{impact.warning}</p>}
        {impact.rows.length > 0 && <dl>
          {impact.rows.map(row => <div key={row.name}>
            <dt>{row.name}</dt>
            <dd>{row.before} → {row.after}</dd>
          </div>)}
        </dl>}
        {impact.currency && <small>Amounts in {impact.currency}</small>}
        {example && <p className="sc-example">{example}</p>}
        <details open={risky || choices.length <= 2}>
          <summary>{choices.length === 1 ? "1 proposed fix" : choices.length + " proposed fixes"}</summary>
          <ul>{choices.map(({id, label, step}) => <li key={id}>
            {step.op === "Standardize categories" ? "Standardize capitalization in " + step.column
              : step.op === "Trim whitespace" || step.op === "Strip invisible characters" ? label + " in " + step.column : label}
          </li>)}</ul>
        </details>
      </section>;
    })}
    {links.length > 0 && <section>
      <h3>Sheet connections</h3>
      <ul>{links.map(link => <li key={link.id}>
        Connect {shortDatasetLabel(link.left)} ↔ {shortDatasetLabel(link.right)} by {link.leftColumns.join(" and ")}
        {link.unmatchedLeft > 0 && <strong className="sc-warning">{link.unmatchedLeft.toLocaleString()} unmatched {link.unmatchedLeft === 1 ? "row stays" : "rows stay"} in totals</strong>}
      </li>)}</ul>
    </section>}
  </div>;
}

function IssueItem({
  sheet,
  item,
  rowIndices,
  selectedChoiceIds,
  onToggleChoice,
  onJumpToCell,
  disabled,
}: {
  sheet: Dataset;
  item: BeginnerQualityItem;
  rowIndices: number[];
  selectedChoiceIds: string[];
  onToggleChoice: (choice: QualityFixChoice) => void;
  onJumpToCell: (sheetId: string, rowIdx: number, colName: string) => void;
  disabled: boolean;
}) {
  const [samples, setSamples] = useState<{
    rows?: Awaited<ReturnType<typeof inspectIssueRows>>;
    beforeAfter?: string[][];
  }>();
  const [waiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState("");

  const colIndex = sheet.columns.findIndex(c => c.name === item.issue.column);
  const cellRefs = colIndex >= 0
    ? rowIndices.slice(0, 4).map(rIdx => ({
        rowIdx: rIdx,
        label: `${columnLetters(colIndex + (sheet.workbookImportOptions?.colStart ?? 1))}${worksheetRow(rIdx,sheet.workbookImportOptions,sheet.workbookHeaderRow)}`,
      }))
    : [];

  async function loadExamples() {
    if (samples || waiting) return;
    setWaiting(true);
    setFailure("");
    try {
      const chosenStep = item.choices.find(c => selectedChoiceIds.includes(c.id))?.step ?? item.choices.find(c=>c.recommended || c.step.op==="Standardize categories")?.step;
      const [rawRows, rev] = await Promise.all([
        item.issue.kind !== "pii" ? inspectIssueRows(sheet, item.issue.whereSql, 5).catch(() => undefined) : Promise.resolve(undefined),
        chosenStep ? review(sheet, chosenStep).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      setSamples({
        rows: rawRows,
        beforeAfter: rev?.rows.slice(0, 5),
      });
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setWaiting(false);
    }
  }

  return (
    <article className="sc-issue">
      <div className="sc-issue-head">
        <h4>{item.title}</h4>
        <span className="ws-badge">
          {item.issue.affectedCount.toLocaleString()}{" "}
          {item.issue.kind === "inconsistent_categories"
            ? "cells"
            : item.issue.kind === "fuzzy_duplicates"
              ? "candidates"
              : "affected"}
        </span>
      </div>
      <p className="sc-issue-desc">{item.explanation}</p>

      {cellRefs.length > 0 && (
        <div className="sc-cell-refs" aria-label="Affected cells">
          <span>Cells:</span>
          {cellRefs.map(ref => (
            <button
              key={ref.label}
              type="button"
              className="sc-cell-chip"
              title={`Jump to ${shortDatasetLabel(sheet)} cell ${ref.label}`}
              onClick={() => onJumpToCell(sheet.id, ref.rowIdx, item.issue.column)}
            >
              {ref.label}
            </button>
          ))}
        </div>
      )}

      {item.choices.length > 0 && (
        <div className="sc-choices">
          {item.choices.map(choice => {
            const checked = selectedChoiceIds.includes(choice.id);
            const control = (
              <div key={choice.id} className="bn-choice-wrap">
                <label className="bn-check">
                  <input type="checkbox" checked={checked} disabled={disabled} onChange={() => onToggleChoice(choice)} />
                  <span>{choice.label}</span>
                </label>
                {choice.consequence && <p className="sc-choice-note">{choice.consequence}</p>}
              </div>
            );
            return destructive(choice.step) ? (
              <details key={choice.id}>
                <summary>Advanced · changes totals{checked ? " (selected)" : ""}</summary>
                {control}
              </details>
            ) : control;
          })}
        </div>
      )}

      {item.issue.kind !== "pii" && (
        <details onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open) void loadExamples(); }}>
          <summary>Before &amp; after preview</summary>
          {waiting && <p className="bn-soft">Loading preview…</p>}
          {samples?.beforeAfter && samples.beforeAfter.length > 0 && (
            <div className="bn-preview">
              <ResultTable result={{ columns: ["Before", "After"], rows: samples.beforeAfter }} nullLabel="" />
            </div>
          )}
          {!samples?.beforeAfter?.length && samples?.rows && (
            <div className="bn-preview"><ResultTable result={samples.rows} nullLabel="" /></div>
          )}
          {failure && <p role="alert">{failure}</p>}
        </details>
      )}
    </article>
  );
}

export function CleaningView({ data }: { data: Dataset }) {
  const router = useRouter();
  const { datasets, project, save, select, updateProject, refreshAll } = useDatasets();
  const dialog = useWorkspaceDialog();

  const siblings = useMemo(() => activeProjectTables(data, datasets), [data, datasets]);
  const workbookSignature = useMemo(
    () => siblings.map(s => `${s.id}:${s.storageKey ?? s.rowCount}`).join("|"),
    [siblings],
  );

  const [panelOpen, setPanelOpen] = useState(true);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState("");
  const [scanMap, setScanMap] = useState<Record<string, SheetScanResult>>({});
  /** Keyed by sheetId -> selected choice IDs */
  const [selectedBySheet, setSelectedBySheet] = useState<Record<string, string[]>>({});
  /** Keyed by sheetId -> generic col renames */
  const [headerEditsBySheet, setHeaderEditsBySheet] = useState<Record<string, Record<string, string>>>({});
  const [customPlan,setCustomPlan] = useState(false);
  const [checkedBook, setCheckedBook] = useState("");
  const [connections, setConnections] = useState<ConnectionProposal[]>([]);
  const [approvedLinks, setApprovedLinks] = useState<string[]>([]);
  const [redoTargetId, setRedoTargetId] = useState<string>();
  const [focusTarget, setFocusTarget] = useState<WorkbookFocusTarget>();
  const [pendingFocus, setPendingFocus] = useState<{ sheetId: string; rowIndex: number; colName: string; seq: number }>();

  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [aiCleaningNotes, setAiCleaningNotes] = useState<{ column: string; operation: string; reason: string }[]>([]);
  const seededSig = useRef("");
  const customDetailsRef = useRef<HTMLDetailsElement>(null);
  const aiState = useLocalAiState();

  const childVersion = useMemo(() => {
    if (redoTargetId) {
      const target = datasets.find(d => d.id === redoTargetId);
      if (target) return target;
    }
    return datasets
      .filter(d => d.parentId === data.id)
      .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0))[0];
  }, [datasets, data.id, redoTargetId]);

  // Automatically scan ALL selected worksheets across the workbook in parallel
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (live) {
        setScanning(true);
        setScanError("");
      }
    });

    void Promise.all(
      siblings.map(async sheet => ({ ...await scanSheet(sheet), dataset: sheet })),
    ).then(
      results => {
        if (!live) return;
        const map: Record<string, SheetScanResult> = {};
        for (const r of results) map[r.dataset.id] = r;
        setScanMap(map);
        setScanning(false);

        if (seededSig.current !== workbookSignature) {
          seededSig.current = workbookSignature;
          const initialSelections: Record<string, string[]> = {};
          for (const r of results) {
            const safeIds: string[] = [];
            for (const item of r.items) {
              if (item.category !== "safe" && item.category !== "format") continue;
              const safeChoice = item.choices.find(c => c.recommended && !c.requiresDecision);
              if (safeChoice) safeIds.push(safeChoice.id);
            }
            initialSelections[r.dataset.id] = safeIds;
          }
          setCustomPlan(false);
          setApprovedLinks([]);
          setSelectedBySheet(initialSelections);
          setHeaderEditsBySheet({});
        }
      },
      err => {
        if (!live) return;
        setScanning(false);
        setScanError(errorText(err));
      },
    );

    return () => { live = false; };
  }, [siblings, workbookSignature]);

  // Inspect safe multi-sheet relationships across all workbook sheets
  useEffect(() => {
    let live = true;
    if (siblings.length < 2) {
      queueMicrotask(() => { if (live) setConnections([]); });
      return;
    }
    void proposeWorkbookImprovements(siblings, project?.model?.relationships ?? [], true)
      .then(imp => {
        if (!live) return;
        setConnections(imp.connections.filter(c => c.safe && !c.alreadySaved));
      })
      .catch(() => { if (live) { setConnections([]); setScanError("Worksheet connections could not be verified."); } })
      .finally(() => { if (live) setCheckedBook(workbookSignature); });
    return () => { live = false; };
  }, [siblings, project?.model?.relationships, workbookSignature]);

  // Optionally enrich active sheet advice via local AI only when model is ready (never downloads unasked)
  useEffect(() => {
    let live = true;
    const scan = scanMap[data.id];
    if (aiState.status !== "ready" || !scan) {
      queueMicrotask(() => { if (live) setAiCleaningNotes([]); });
      return;
    }
    void requestWorkbookIntelligence({
      workbookName: data.workbookName ?? shortDatasetLabel(data),
      domain: data.beginnerDomain ?? "General",
      columns: data.columns,
      cleaningTitles: scan.items.map(i => i.title),
      topInsights: [],
    }).then(advice => {
      if (live && advice.source === "local-model") {
        setAiCleaningNotes(advice.cleaningRecommendations.flatMap(note => {
          const match = scan.items.find(item => item.issue.column === note.column && item.choices.some(c=>!destructive(c.step) && c.step.op===note.operation));
          return match ? [{...note,reason:match.explanation}] : [];
        }));
      }
    });
    return () => { live = false; };
  }, [aiState.status, data, scanMap]);

  // Complete jump focus once active sheet switches
  useEffect(() => {
    if (!pendingFocus || pendingFocus.sheetId !== data.id) return;
    queueMicrotask(() => {
      setFocusTarget({ rowIndex: pendingFocus.rowIndex, colName: pendingFocus.colName, seq: pendingFocus.seq });
      setPendingFocus(undefined);
    });
  }, [pendingFocus, data.id]);

  // Build issue count badge per worksheet tab (using both root & current sheet IDs so WorkbookBottomTabs resolves seamlessly)
  const issueCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of Object.values(scanMap)) {
      const n = r.items.length + r.genericHeaders.length;
      if (n > 0) {
        counts[r.dataset.id] = n;
        if (r.dataset.rootOriginalId) counts[r.dataset.rootOriginalId] = n;
      }
    }
    return counts;
  }, [scanMap]);

  // Highlight affected cells for the currently visible worksheet
  const cellHighlights = useMemo(() => {
    const map = new Map<string, CellIssueHighlight>();
    const activeScan = scanMap[data.id];
    if (!activeScan) return map;
    for (const item of activeScan.items) {
      if (!data.columns.some(c => c.name === item.issue.column)) continue;
      const tone: "issue" | "warning" = item.category === "safe" || item.category === "format" ? "warning" : "issue";
      const rows = activeScan.rowIndices[item.issue.id] ?? [];
      if (rows.length > 0) {
        for (const r of rows) {
          map.set(`${r}:${item.issue.column}`, { tone, message: item.title });
        }
      }
    }
    return map;
  }, [scanMap, data.id, data.columns]);

  function recommendedPlan() {
    const selections: Record<string,string[]> = {};
    for (const scan of Object.values(scanMap)) {
      selections[scan.dataset.id] = scan.items.flatMap(item => item.choices.filter(choice =>
        (choice.recommended && !(choice.step.op==="Trim whitespace" &&
          /^(attendance status|payment method)$/i.test(choice.step.column) &&
          scan.items.some(other=>other.issue.column===choice.step.column && other.choices.some(c=>c.step.op==="Standardize categories")))) || (choice.step.op === "Standardize categories" && /^(sales channel|channel|payment status|attendance status|payment method|employment status)$/i.test(choice.step.column))
      ).map(c=>c.id));
    }
    return selections;
  }

  function selectVerified() {
    setCustomPlan(true);
    setSelectedBySheet(recommendedPlan());
    setHeaderEditsBySheet({});
    setApprovedLinks(connections.map(c=>c.id));
  }

  function toggleChoice(sheetId: string, item: BeginnerQualityItem, choice: QualityFixChoice) {
    setSavedNotice("");
    setCustomPlan(true);
    const siblingsChoices = item.choices.map(c => c.id);
    setSelectedBySheet(prev => {
      const current = prev[sheetId] ?? [];
      const next = current.includes(choice.id)
        ? current.filter(id => id !== choice.id)
        : [...current.filter(id => !siblingsChoices.includes(id)), choice.id];
      return { ...prev, [sheetId]: next };
    });
  }

  function jumpToCell(sheetId: string, rowIdx: number, colName: string) {
    const seq = Math.max(focusTarget?.seq??0,pendingFocus?.seq??0)+1;
    if (sheetId === data.id) {
      setFocusTarget({ rowIndex: rowIdx, colName, seq });
    } else {
      setPendingFocus({ sheetId, rowIndex: rowIdx, colName, seq });
      void select(sheetId);
    }
  }

  function buildStepsForSheet(sheetScan: SheetScanResult, selection = selectedBySheet): { choices: QualityFixChoice[]; steps: Step[] } {
    const sheetId = sheetScan.dataset.id;
    const selectedIds = selection[sheetId] ?? [];
    const headerEdits = headerEditsBySheet[sheetId] ?? {};

    const allChoices = sheetScan.items.flatMap(item => item.choices.map(choice => ({ item, choice })));
    const chosen = allChoices
      .filter(({ choice }) => selectedIds.includes(choice.id))
      .sort((a, b) => Number(b.choice.step.op === "Remove duplicates") - Number(a.choice.step.op === "Remove duplicates"));

    const renameSteps: Step[] = Object.entries(headerEdits)
      .map(([column, value]) => ({ column, value: value.trim() }))
      .filter(({ column, value }) => value && value !== column)
      .map(({ column, value }) => ({ column, op: "Rename column", value, replacement: "" }));

    const choices = [
      ...chosen.map(c => c.choice),
      ...renameSteps.map(step => ({
        id: `rename:${step.column}`,
        label: `Rename "${step.column}" to "${step.value}"`,
        consequence: "Gives this column a clearer header label in Cleaned Workbook and Dashboard.",
        step,
      })),
    ];
    return { choices, steps: choices.map(c => c.step) };
  }

  async function reviewAndApplyFixes() {
    if (busy) return;
    setFailure("");
    setSavedNotice("");

    const selection = selectedBySheet;
    const perSheetPlans = Object.values(scanMap)
      .map(scan => ({ scan, ...buildStepsForSheet(scan,selection) }))
      .filter(p => p.steps.length > 0);
    const linksToAdd = connections.filter(c => approvedLinks.includes(c.id));

    if (!perSheetPlans.length && !linksToAdd.length) return;

    const recipeFor = (sheet: Dataset, steps: Step[]) =>
      steps.map(cleaning => ({ ...newTransform(sheet), action: "Clean" as const, cleaning }));

    setBusy("Checking selected fixes across workbook…");
    try {
      const previews: SheetPreview[] = [];
      for (const planItem of perSheetPlans) {
        const batch = await runPipeline(planItem.scan.dataset, datasets, recipeFor(planItem.scan.dataset, planItem.steps));
        // Show one real, short example per sheet. Never include full records in the dialog.
        const format = planItem.steps.find(step=>/^(Normalize |Standardize date|Standardize categories|Trim whitespace|Strip invisible)/.test(step.op));
        const sample = format && await review(planItem.scan.dataset, format).catch(()=>undefined);
        const pair = sample?.rows.find(([before,after])=>before!==after && before.length+after.length<=80);
        previews.push({
          example: pair && format ? `${format.column} · “${pair[0]}” → “${pair[1]}”` : undefined,
          scan: planItem.scan,
          choices: planItem.choices,
          steps: planItem.steps,
          predictedRows: batch.count,
          impact: batch.impact,
          edits: batch.changes.reduce((a,b)=>a+b,0) - (planItem.scan.dataset.rowCount - batch.count),
        });
      }

      const risky = previews.some(p=>p.steps.some(destructive));
      setBusy("Waiting for confirmation…");
      const confirmed = await dialog.review(
        "Review changes",
        <CleaningReview previews={previews} links={linksToAdd} risky={risky} />,
        "Approve & Clean",
        risky,
      );
      if (!confirmed) {
        setBusy("");
        return;
      }

      const remappedIds = new Map<string, string>();
      const newlySaved: Dataset[] = [];
      for (const planItem of previews) {
        const sheet = planItem.scan.dataset;
        setBusy(`Cleaning ${shortDatasetLabel(sheet)} locally…`);
        await ensureTable(sheet);
        const checked = await runPipeline(sheet, datasets, recipeFor(sheet, planItem.steps), true);
        if (!checked.output) throw new Error(`A cleaned copy of "${shortDatasetLabel(sheet)}" could not be saved.`);
        const { dataset, file } = checked.output;
        const label = planItem.choices.length === 1 ? planItem.choices[0].label : `${planItem.choices.length} fixes applied`;
        const affected = checked.changes.reduce((count, cur) => count + cur, 0) - (sheet.rowCount - checked.count);
        const cleanedDataset: Dataset = {
          ...dataset,
          name: `${sheet.name} · Cleaned`,
          projectId: sheet.projectId,
          retailDemo: sheet.retailDemo,
          parentId: sheet.id,
          rootOriginalId: sheet.rootOriginalId ?? sheet.id,
          workbookName: sheet.workbookName,
          workbookSheetIndex: sheet.workbookSheetIndex,
          workbookRange: sheet.workbookRange,
          workbookTableName: sheet.workbookTableName ?? sheet.sheet ?? shortDatasetLabel(sheet),
          workbookTableRole: sheet.workbookTableRole,
          workbookFormulas: sheet.workbookFormulas,
          workbookFormulaCount: sheet.workbookFormulaCount,
          workbookMissingCacheCount: sheet.workbookMissingCacheCount,
          workbookTotalSheets: sheet.workbookTotalSheets,
          dependsOn: [sheet.id],
          qualityRules: sheet.qualityRules,
          beginnerGoal: sheet.beginnerGoal,
          beginnerDomain: sheet.beginnerDomain,
          step: { label, affected, at: Date.now() },
          transformStep: {
            id: crypto.randomUUID(),
            kind: "cleaning",
            datasetId: sheet.id,
            label,
            createdAt: Date.now(),
            params: { steps: recipeFor(sheet, planItem.steps) },
          },
        };
        await save(cleanedDataset, file);
        remappedIds.set(sheet.id, cleanedDataset.id);
        newlySaved.push(cleanedDataset);
      }

      if (linksToAdd.length) {
        setBusy("Saving confirmed sheet connections…");
        const validDatasets = [...datasets, ...newlySaved];
        await updateProject(current => {
          const base = current.model ?? emptyModel;
          const added = linksToAdd.map(link => ({
            id: crypto.randomUUID(),
            fromDatasetId: remappedIds.get(link.left.id) ?? link.left.id,
            fromColumns: link.leftColumns,
            toDatasetId: remappedIds.get(link.right.id) ?? link.right.id,
            toColumns: link.rightColumns,
            cardinality: link.cardinality,
            direction: "single" as const,
            active: true,
          }));
          const nextModel = { ...base, relationships: [...base.relationships, ...added] };
          const errs = validateModel(nextModel, validDatasets);
          if (errs.length) throw new Error(errs.join(" "));
          return { model: nextModel };
        });
        setApprovedLinks([]);
      }

      const activeNextId = remappedIds.get(data.id) ?? newlySaved[0]?.id ?? data.id;
      if (activeNextId !== data.id) {
        await select(activeNextId);
      }
      await refreshAll();
      setSavedNotice("Cleaned workbook saved locally.");
      router.push("/cleaned");
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function undoCleanup() {
    if (!data.parentId || busy) return;
    setRedoTargetId(data.id);
    await select(data.parentId);
  }

  async function redoCleanup() {
    if (!childVersion || busy) return;
    setRedoTargetId(undefined);
    await select(childVersion.id);
  }

  const allScans = Object.values(scanMap);
  const totalIssues = allScans.reduce((sum, s) => sum + s.items.length + s.genericHeaders.length, 0) + connections.length;
  const activeScan = scanMap[data.id];
  const otherScansWithIssues = allScans.filter(s => s.dataset.id !== data.id && (s.items.length + s.genericHeaders.length > 0));

  const totalSelectedSteps =
    allScans.reduce((sum, s) => sum + buildStepsForSheet(s).steps.length, 0) + connections.filter(c=>approvedLinks.includes(c.id)).length;
  const recommended = selectedBySheet;
  const groups = allScans.flatMap(scan=>scan.items.map(item=>({scan,item})));
  const checking = scanning || (siblings.length>1 && checkedBook!==workbookSignature);
  const sheetCount = new Set(siblings.map(s=>s.workbookSheetIndex ?? s.sheet ?? s.id)).size;
  const corrections = groups.filter(({scan,item})=>item.choices.some(c=>recommended[scan.dataset.id]?.includes(c.id)));
  const observations = groups.filter(g=>!corrections.includes(g) && (g.item.category==="notice" || ["missing","outliers","pii"].includes(g.item.issue.kind)));
  const decisions = groups.filter(g=>!observations.includes(g) && !corrections.includes(g));
  const canReview = totalSelectedSteps > 0;
  const activeSafe = (activeScan?.items ?? []).filter(i => i.category === "safe" || i.category === "format");
  const activeDecisions = (activeScan?.items ?? []).filter(i => i.category === "decision" || i.category === "notice");

  const cleaningPanel = panelOpen ? (
    <div className="sc-panel" role="region" aria-label="Review workbook issues">
      <div className="sc-panel-head">
        <div>
          <h2>Smart Cleaning</h2>
          {checking && <progress aria-label="Checking worksheets" />}
          <p className="sc-panel-sub" role="status">
            {checking
              ? `Scanning ${siblings.length} ${siblings.length === 1 ? "worksheet" : "worksheets"}…`
              : `${sheetCount} ${sheetCount===1?"worksheet":"worksheets"} checked · ${siblings.length} ${siblings.length===1?"table":"tables"}`}
          </p>
        </div>
        <button type="button" className="ws-tool ws-ghost" onClick={() => setPanelOpen(false)} aria-label="Collapse cleaning panel">
          Hide
        </button>
      </div>

      {scanError && <p role="alert" className="bn-message">{scanError}</p>}
      {failure && <p role="alert" className="bn-message">{failure}</p>}
      {savedNotice && <p role="status" className="bn-message">{savedNotice}</p>}
      {busy && <p role="status" className="bn-message">{busy}<progress aria-label="Cleaning progress" /></p>}



      {aiCleaningNotes.length > 0 && (
        <div className="sc-ai-notes" aria-label="Local AI cleaning suggestions">
          <strong>Local AI notes:</strong>
          <ul>
            {aiCleaningNotes.map((n, idx) => (
              <li key={`${n.column}:${idx}`}>
                <strong>{n.column}</strong> ({n.operation}): {n.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!checking && !scanError && totalIssues === 0 && (
        <div className="sc-empty-clean">
          <p><strong>Your workbook looks clean.</strong></p>
          <p className="bn-soft">No duplicate rows, stray spaces, or mixed types were flagged across your sheets.</p>
          <div className="bn-actions">
            <Link className="ws-primary" href="/cleaned">Continue unchanged</Link>
            <Link className="ws-tool" href="/dashboard">Skip to Dashboard</Link>
          </div>
        </div>
      )}

      {!checking && activeScan && totalIssues>0 && (
        <div className="sc-panel-body">
          <section className="sc-group sc-plan">
            {canReview && <p className="sc-choice-note">Workbook review · Check the selected fixes before saving a copy.</p>}
            <h3>{canReview ? customPlan ? "Your selection" : "Recommended changes" : "Ready to analyze"}</h3>
            {!customPlan && !!corrections.length && <ul>{corrections.map(({scan,item})=>{
              const issue=item.issue;
              const row=scan.rowIndices[issue.id]?.[0];
              const example=scan.examples[issue.id];
              const action=issue.kind==="duplicates"?"Review repeated rows":
                issue.kind==="whitespace"?"Trim extra spaces":
                issue.kind==="inconsistent_categories"?"Match capitalization":
                issue.kind==="inconsistent_type"?"Convert text to "+(issue.suggestedOp==="Standardize date"?"dates":"numbers"):item.title;
              return <li key={scan.dataset.id+issue.id}>
                <button type="button" className="fix-target" disabled={Boolean(busy)} onClick={()=>{
                  if(row!=null)jumpToCell(scan.dataset.id,row,issue.column);
                  else {
                    if(scan.dataset.id!==data.id)void select(scan.dataset.id);
                    const details=customDetailsRef.current;
                    if(details){details.open=true;details.querySelector("summary")?.focus();}
                  }
                }}>
                  <strong>{item.choices.some(c => c.requiresDecision) ? "Decide · " : ""}{action} · {(scan.counts[issue.id]??issue.affectedCount).toLocaleString()}</strong>
                  <small>{shortDatasetLabel(scan.dataset)}{issue.column?" / "+issue.column:""}</small>
                  {example && <span className="sc-comparison"><del>{JSON.stringify(example[0])}</del> → <ins>{String(example[1] ?? "(blank)")}</ins></span>}
                </button>
              </li>;
            })}</ul>}
            {!customPlan && connections.length>0 && <details>
              <summary>{connections.length} verified sheet connections</summary>
              {connections.map(c=><p className="sc-choice-note" key={c.id}>{c.explanation}</p>)}
            </details>}
            {decisions.length>0 && <p>{decisions.length} optional {decisions.length===1?"decision":"decisions"}. Open details to review them.</p>}
            {observations.length>0 && <p className="sc-choice-note">We’ll keep blanks and unusual values. They may be valid.</p>}
          </section>
          <details className="sc-custom" ref={customDetailsRef}>
            <summary>Inspect examples &amp; choose fixes</summary>
            <p className="sc-choice-note">This table · {shortDatasetLabel(activeScan.dataset)} · {activeScan.items.length} checks flagged</p>
            <button type="button" className="ws-tool" disabled={Boolean(busy) || (!connections.length && !Object.values(recommendedPlan()).some(ids=>ids.length))} onClick={selectVerified}>Select verified fixes &amp; links</button>
          {activeSafe.length > 0 && (
            <section className="sc-group">
              <h3>Safe formatting ({activeSafe.filter(i=>i.choices.some(c=>selectedBySheet[activeScan.dataset.id]?.includes(c.id))).length} selected)</h3>
              {activeSafe.map(item => (
                <IssueItem
                  key={item.issue.id}
                  sheet={activeScan.dataset}
                  item={item}
                  rowIndices={activeScan.rowIndices[item.issue.id] ?? []}
                  selectedChoiceIds={selectedBySheet[activeScan.dataset.id] ?? []}
                  onToggleChoice={choice => toggleChoice(activeScan.dataset.id, item, choice)}
                  onJumpToCell={jumpToCell}
                  disabled={Boolean(busy)}
                />
              ))}
            </section>
          )}

          {activeDecisions.length > 0 && (
            <section className="sc-group">
              <h3>Review only if needed ({activeDecisions.length})</h3>
              {activeDecisions.map(item => (
                <IssueItem
                  key={item.issue.id}
                  sheet={activeScan.dataset}
                  item={item}
                  rowIndices={activeScan.rowIndices[item.issue.id] ?? []}
                  selectedChoiceIds={selectedBySheet[activeScan.dataset.id] ?? []}
                  onToggleChoice={choice => toggleChoice(activeScan.dataset.id, item, choice)}
                  onJumpToCell={jumpToCell}
                  disabled={Boolean(busy)}
                />
              ))}
            </section>
          )}

          {activeScan.genericHeaders.length > 0 && (
            <section className="sc-group">
              <h3>Generic column labels</h3>
              {activeScan.genericHeaders.map(col => (
                <label key={col} className="sc-rename-row">
                  <span>{col}</span>
                  <input
                    type="text"
                    placeholder={`Rename ${col}…`}
                    value={headerEditsBySheet[activeScan.dataset.id]?.[col] ?? ""}
                    disabled={Boolean(busy)}
                    onChange={e => {
                      setCustomPlan(true);
                      const val = e.target.value;
                      setHeaderEditsBySheet(prev => ({
                        ...prev,
                        [activeScan.dataset.id]: { ...(prev[activeScan.dataset.id] ?? {}), [col]: val },
                      }));
                    }}
                  />
                </label>
              ))}
            </section>
          )}

          {otherScansWithIssues.length > 0 && (
            <section className="sc-group">
              <h3>Other worksheets with issues ({otherScansWithIssues.length})</h3>
              {otherScansWithIssues.map(other => (
                <div key={other.dataset.id} className="sc-other-sheet">
                  <button
                    type="button"
                    className="sc-other-sheet-btn"
                    onClick={() => void select(other.dataset.id)}
                  >
                    <strong>{shortDatasetLabel(other.dataset)}</strong>
                    <span>{other.items.length + other.genericHeaders.length} issues · Switch tab →</span>
                  </button>
                  <div className="sc-other-list">
                    {other.items.map(item => (
                      <IssueItem
                        key={item.issue.id}
                        sheet={other.dataset}
                        item={item}
                        rowIndices={other.rowIndices[item.issue.id] ?? []}
                        selectedChoiceIds={selectedBySheet[other.dataset.id] ?? []}
                        onToggleChoice={choice => toggleChoice(other.dataset.id, item, choice)}
                        onJumpToCell={jumpToCell}
                        disabled={Boolean(busy)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {connections.length > 0 && (
            <section className="sc-group">
              <h3>Sheet relationships (optional)</h3>
              {connections.map(link => (
                <article key={link.id} className="sc-issue">
                  <label className="bn-check">
                    <input
                      type="checkbox"
                      checked={approvedLinks.includes(link.id)}
                      disabled={Boolean(busy)}
                      onChange={() => {setCustomPlan(true);setApprovedLinks(prev => prev.includes(link.id) ? prev.filter(x => x !== link.id) : [...prev, link.id]);}}
                    />
                    <span><strong>Connect {shortDatasetLabel(link.left)} ↔ {shortDatasetLabel(link.right)}</strong></span>
                  </label>
                  <p className="sc-choice-note">{link.explanation}</p>
                </article>
              ))}
            </section>
          )}
          </details>
        </div>
      )}

      {!checking && totalIssues > 0 && (
        <div className="sc-panel-foot">
          {canReview ? <button
            type="button"
            className="ws-primary"
            disabled={Boolean(busy)}
            onClick={() => void reviewAndApplyFixes()}
          >
            {customPlan ? "Review selection ("+totalSelectedSteps+")" : "Review recommended changes"}
          </button> : <Link className="ws-primary" href="/cleaned">Continue unchanged</Link>}
          {canReview && !busy && <Link className="ws-tool" href="/cleaned">Skip cleaning</Link>}
        </div>
      )}
    </div>
  ) : undefined;

  return (
    <WorkbookWorkspace
      data={data}
      mode="clean"
      issueCounts={issueCounts}
      cellHighlights={cellHighlights}
      focusTarget={focusTarget}
      onSelectSheet={id => { void select(id); }}
      sidePanel={cleaningPanel}
      headerActions={
        <>
          {data.parentId && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void undoCleanup()}>
              Undo clean
            </button>
          )}
          {childVersion && (
            <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void redoCleanup()}>
              Redo
            </button>
          )}
          {!panelOpen && (
            <button type="button" className="ws-tool" onClick={() => setPanelOpen(true)}>
              Smart Cleaning{totalIssues > 0 ? ` (${totalIssues})` : ""}
            </button>
          )}
          {!panelOpen && (totalSelectedSteps > 0 ? (
            <button type="button" className="ws-primary" disabled={Boolean(busy)} onClick={() => void reviewAndApplyFixes()}>
              Review &amp; Clean
            </button>
          ) : (
            <Link className="ws-primary" href="/cleaned">
              Continue unchanged
            </Link>
          ))}
        </>
      }
    />
  );
}
