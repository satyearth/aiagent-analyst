import { methods, type Method, type Study } from "@/lib/analytics/research";
import { plan, type Profile } from "@/lib/ai/client";
import { baseURL } from "@/lib/ai/provider";
import { compileSelect } from "@/lib/database/select";
import type { Dataset } from "@/lib/storage/catalog";

const MAX_REMOTE_FIELDS = 64;

const normalizeField = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-./]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const SENSITIVE_FIELD_RE =
  /\b(?:password|passwd|pwd|secret|token|api ?key|auth|authorization|cookie|session|bearer|private ?key|credential|email|e ?mail|mail|phone|mobile|telephone|tel|cell|fax|address|addr|street|home ?addr|billing ?addr|shipping ?addr|ip ?address|ip ?addr|zip|zip ?code|postal|postal ?code|postcode|birth|birthday|dob|date of birth|ssn|social security|passport|pan|aadhaar|aadhar|upi|iban|routing|swift|bic|ifsc|cvv|cvc|pin|otp|tax ?id|tin|ein|nin|sin|national ?id|driver|drivers? ?licen[cs]e|licen[cs]e|medical|diagnosis|patient|prescription|salary|wages?|income|payroll|bank|credit ?card|debit ?card|card|account ?(?:num|number|no|id)|acct ?(?:num|number|no|id))\b/;

const PERSON_NAME_RE =
  /^(?:name|full name|first name|last name|middle name|given name|family name|surname|forename|username|user name)$|\b(?:customer|client|user|employee|emp|patient|student|contact|holder|owner|applicant|beneficiary|recipient|sender|buyer|seller|person|staff|member|candidate|lead|guardian|spouse|parent|author|manager|rep|agent) name\b/;

function isSensitiveColumn(name: string) {
  const normalized = normalizeField(name);
  return SENSITIVE_FIELD_RE.test(normalized) || PERSON_NAME_RE.test(normalized);
}

function detectSensitiveQuestionHints(question: string): string[] {
  const hints: string[] = [];
  if (/\b(?:nvapi-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{16,})/.test(question)) {
    hints.push("API key or access token");
  }
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(question)) {
    hints.push("email address");
  }
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(question)) {
    hints.push("SSN-like number");
  }
  if (/\b(?:[3-6]\d{3}[ -]?\d{4}[ -]?\d{4}[ -]?\d{1,4}|[3-6]\d{12,18})\b/.test(question)) {
    hints.push("payment card-like number");
  }
  return hints;
}

function escapeVisible(text: string): string {
  return text.replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function hasProjectionStar(sql: string): boolean {
  const tokenPattern = /\s+|'(?:''|[^'])*'|"(?:""|[^"])*"|[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?|<=|>=|<>|!=|[=<>+*/(),;%-]/gy;
  let depth = 0;
  let prev = "";
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < sql.length) {
    const token = tokenPattern.exec(sql)?.[0];
    if (!token) break;
    if (!token.trim()) continue;
    const lower = token.toLowerCase();
    if (lower === "from" && depth === 0) return false;
    if (token === "(") depth += 1;
    else if (token === ")") depth = Math.max(0, depth - 1);
    else if (token === "*" && depth === 0 && (prev === "select" || prev === "distinct" || prev === ",")) {
      return true;
    }
    prev = lower;
  }
  return false;
}

function showConsentDialog(options: {
  title: string;
  summary: string;
  detailLabel: string;
  details: string;
  note?: string;
  warning?: string;
  confirmLabel: string;
  cancelLabel?: string;
  signal: AbortSignal;
}): Promise<boolean> {
  options.signal.throwIfAborted();
  return new Promise<boolean>((resolve) => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const host = document.querySelector(".ws") ?? document.body;
    const dialog = document.createElement("dialog");
    dialog.className = "ws-confirm";
    dialog.setAttribute("data-review", "");
    const titleId = `consent-title-${crypto.randomUUID()}`;
    dialog.setAttribute("aria-labelledby", titleId);

    const form = document.createElement("form");
    form.method = "dialog";

    const head = document.createElement("div");
    head.className = "ws-confirm-head";
    const heading = document.createElement("h2");
    heading.id = titleId;
    heading.textContent = options.title;
    head.append(heading);

    const body = document.createElement("div");
    body.className = "ws-confirm-body";

    const summary = document.createElement("p");
    summary.textContent = options.summary;
    body.append(summary);

    if (options.warning) {
      const alert = document.createElement("p");
      alert.setAttribute("role", "alert");
      alert.style.color = "var(--danger)";
      alert.style.background = "var(--danger-bg)";
      alert.style.border = "1px solid var(--danger)";
      alert.style.borderRadius = "var(--radius-sm)";
      alert.style.padding = "10px 12px";
      alert.textContent = options.warning;
      body.append(alert);
    }

    if (options.note) {
      const note = document.createElement("p");
      note.textContent = options.note;
      body.append(note);
    }

    const meta = document.createElement("div");
    meta.style.display = "flex";
    meta.style.justifyContent = "space-between";
    meta.style.gap = "12px";
    meta.style.fontSize = "var(--type-label)";
    meta.style.fontWeight = "550";
    const labelSpan = document.createElement("span");
    labelSpan.textContent = options.detailLabel;
    const countSpan = document.createElement("span");
    countSpan.textContent = `${options.details.length.toLocaleString()} characters`;
    countSpan.style.color = "var(--soft)";
    countSpan.style.fontVariantNumeric = "tabular-nums";
    meta.append(labelSpan, countSpan);
    body.append(meta);

    const pre = document.createElement("pre");
    pre.textContent = escapeVisible(options.details);
    pre.tabIndex = 0;
    pre.style.whiteSpace = "pre-wrap";
    pre.style.wordBreak = "break-word";
    pre.style.maxHeight = "min(44dvh, 340px)";
    pre.style.overflow = "auto";
    pre.style.padding = "12px";
    pre.style.margin = "0";
    pre.style.border = "1px solid var(--line)";
    pre.style.borderRadius = "var(--radius-sm)";
    pre.style.background = "var(--surface-alt)";
    pre.style.color = "var(--text)";
    pre.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
    pre.style.fontSize = "0.8125rem";
    pre.style.lineHeight = "1.45";
    body.append(pre);

    const actions = document.createElement("div");
    actions.className = "ws-confirm-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "ws-tool";
    cancelBtn.textContent = options.cancelLabel ?? "Cancel";
    const approveBtn = document.createElement("button");
    approveBtn.type = "submit";
    approveBtn.className = "ws-primary";
    approveBtn.textContent = options.confirmLabel;
    actions.append(cancelBtn, approveBtn);

    form.append(head, body, actions);
    dialog.append(form);
    host.append(dialog);

    let settled = false;
    const finish = (approved: boolean) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener("abort", onAbort);
      if (dialog.open) dialog.close();
      dialog.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(approved);
    };
    const onAbort = () => finish(false);

    cancelBtn.addEventListener("click", () => finish(false));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      finish(true);
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener("close", () => finish(false));
    options.signal.addEventListener("abort", onAbort, { once: true });

    dialog.showModal();
    cancelBtn.focus();
  });
}

export async function plannedQuestion(
  data: Dataset,
  question: string,
  profile: Profile,
  signal: AbortSignal,
  progress: (count: number) => void,
  pauseDeadline?: <T>(wait: () => Promise<T>) => Promise<T>,
): Promise<{ question: string; chart: boolean; study?: Study }> {
  const local = profile.provider === "WebLLM";
  const unfiltered = local ? data.columns : data.columns.filter((c) => !isSensitiveColumn(c.name));
  const redactedCount = data.columns.length - unfiltered.length;
  const truncatedCount = Math.max(0, unfiltered.length - MAX_REMOTE_FIELDS);
  const fields = unfiltered.slice(0, MAX_REMOTE_FIELDS).map(({ name, type }) => ({ name, type }));
  const studies = Object.fromEntries(
    Object.entries(methods).filter(([name]) => !name.startsWith("One-sample")),
  );
  const prompt = JSON.stringify({ question, fields, studies });
  if (prompt.length > 12000) throw new Error("Shorten the question or use local SQL.");
  const destination = local
    ? "WebLLM on this device (initial download may exceed 300 MB)"
    : baseURL(profile) + " · " + profile.model;
  const notes: string[] = [];
  if (redactedCount > 0) notes.push(`${redactedCount} sensitive field(s) excluded from this request.`);
  if (truncatedCount > 0) notes.push(`${truncatedCount} additional field(s) omitted (64-field limit).`);
  const sensitiveHints = local ? [] : detectSensitiveQuestionHints(question);
  const warning = sensitiveHints.length
    ? `Your question may contain sensitive text (${sensitiveHints.join(", ")}). Remove secrets or personal data before approving.`
    : undefined;

  signal.throwIfAborted();
  const runConsent = <T,>(fn: () => Promise<T>) => (pauseDeadline ? pauseDeadline(fn) : fn());
  const approvedPlan = await runConsent(() =>
    showConsentDialog({
      title: local ? "Plan with local WebLLM?" : "Send request to external AI?",
      summary: local
        ? `Destination: ${destination}`
        : `Destination: ${destination}. Provider fees may apply. Review the exact user message below.`,
      detailLabel: "Exact payload",
      details: prompt,
      note: notes.length ? notes.join(" ") : undefined,
      warning,
      confirmLabel: "Approve & plan",
      signal,
    }),
  );
  signal.throwIfAborted();
  if (!approvedPlan) throw new Error("Planning cancelled.");

  const proposal = await plan(profile, prompt, signal, progress);
  signal.throwIfAborted();
  if (proposal.tool === "study") {
    const method = proposal.method as Method;
    const selected = proposal.fields ?? [];
    if (
      !Object.hasOwn(studies, method) ||
      selected.length !== methods[method].length ||
      new Set(selected).size !== selected.length ||
      !selected.every((name) => fields.some((field) => field.name === name))
    ) {
      throw new Error("The proposed analysis needs valid unique fields. Choose them in Data tools.");
    }
    const roles = selected.map((name, i) => methods[method][i] + " · " + name);
    const approvedStudy = await runConsent(() =>
      showConsentDialog({
        title: `Run ${method} locally?`,
        summary: `Dataset: ${data.name}`,
        detailLabel: "Proposed fields",
        details: roles.length ? roles.join("\n") : "(No field parameters required)",
        confirmLabel: "Approve & run",
        signal,
      }),
    );
    signal.throwIfAborted();
    if (!approvedStudy) throw new Error("Analysis cancelled.");
    return { question, chart: false, study: { method, fields: selected } };
  }
  if (proposal.tool === "sql" || proposal.tool === "chart") {
    if (!/^select\s/i.test(proposal.sql)) throw new Error("Expected a SELECT query.");
    if (hasProjectionStar(proposal.sql)) {
      throw new Error("Generated SQL must select explicit allowed fields instead of *.");
    }
    // Enforce the redacted fields allowlist and dry-run compile before prompting.
    const allowedData: Dataset = { ...data, columns: fields };
    compileSelect(allowedData, proposal.sql, undefined, false, true);
    const approvedSql = await runConsent(() =>
      showConsentDialog({
        title: "Run proposed SQL locally?",
        summary: `Dataset: ${data.name}`,
        detailLabel: "Proposed SELECT query",
        details: proposal.sql,
        confirmLabel: "Approve & run",
        signal,
      }),
    );
    signal.throwIfAborted();
    if (!approvedSql) throw new Error("Query cancelled.");
    return { question: proposal.sql, chart: proposal.tool === "chart" };
  }
  return { question: proposal.tool, chart: false };
}
