import type { Dataset } from "@/lib/storage/catalog";

export type BeginnerGoal = "complete" | "clean" | "understand" | "dashboard" | "report";

export const beginnerGoals: Record<BeginnerGoal, string> = {
  complete: "Run everything step by step",
  clean: "Clean & prepare my data",
  understand: "Understand & analyze my data",
  dashboard: "Build a dashboard",
  report: "Generate a report",
};

export const beginnerGoalDetails: { id: BeginnerGoal; title: string; detail: string }[] = [
  { id: "complete", title: beginnerGoals.complete, detail: "Review quality, check table connections, see key findings, and build a dashboard." },
  { id: "clean", title: beginnerGoals.clean, detail: "Inspect blank cells, extra copies, and formatting quirks to save a clean copy." },
  { id: "understand", title: beginnerGoals.understand, detail: "Jump straight to key numbers, breakdowns, and trends." },
  { id: "dashboard", title: beginnerGoals.dashboard, detail: "Generate an editable visual dashboard ready to share or download." },
  { id: "report", title: beginnerGoals.report, detail: "Prepare a summary report and cleaned Excel export." },
];

export function beginnerGoal(value?: string): BeginnerGoal {
  return value && value in beginnerGoals ? value as BeginnerGoal : "complete";
}

const domainRules: [string, string[]][] = [
  ["Sales", ["sales", "deal", "pipeline", "opportunity", "quota", "revenue", "commission", "sales rep", "lead", "order"]],
  ["Retail", ["retail", "store", "pos", "receipt", "merchandise", "sku", "register", "shopper"]],
  ["Finance", ["cash flow", "ebitda", "variance", "fiscal", "forecast", "balance sheet", "income statement", "budget"]],
  ["Accounting", ["ledger", "journal", "debit", "credit", "gl", "accounts payable", "accounts receivable", "reconciliation"]],
  ["HR", [
    "employee", "emp id", "employee id", "staff", "hire date", "joining date", "join date",
    "department", "designation", "salary", "payroll", "compensation", "headcount", "tenure",
  ]],
  ["Education", ["student", "course", "grade", "gpa", "enrollment", "exam", "tuition", "semester"]],
  ["Marketing", ["campaign", "impressions", "clicks", "ctr", "cpc", "roas", "ad spend", "attribution"]],
  ["E-commerce", ["checkout", "cart", "fulfillment", "return", "aov", "refund", "web order", "shipping"]],
  ["Inventory", ["inventory", "stock", "warehouse", "reorder", "on hand", "safety stock", "bin", "lot"]],
  ["Supply Chain", ["supplier", "procurement", "purchase order", "lead time", "vendor", "sourcing", "replenishment"]],
  ["Healthcare", ["patient", "diagnosis", "icd", "encounter", "clinic", "provider", "treatment", "ward"]],
  ["Customer Management", ["customer", "churn", "retention", "nps", "cohort", "csat", "renewal", "loyalty"]],
  ["Personal Finance", ["monthly budget", "household", "savings", "spending", "paycheck", "utility", "groceries"]],
  ["Banking", ["deposit", "withdrawal", "account balance", "apr", "loan", "mortgage", "interest rate"]],
  ["Real Estate", ["property", "listing", "lease", "rent", "square feet", "tenant", "closing", "parcel"]],
  ["Project Management", ["milestone", "task", "assignee", "sprint", "due date", "story point", "backlog"]],
  ["Manufacturing", ["production", "defect", "scrap", "yield", "batch", "machine", "downtime", "plant"]],
  ["Restaurant", ["menu item", "table number", "cover", "tip", "kitchen", "food cost", "seating"]],
  ["Hotel", ["guest", "room", "occupancy", "adr", "revpar", "check in", "check out", "booking"]],
  ["Agriculture", ["crop", "harvest", "acre", "hectares", "yield", "soil", "irrigation", "livestock"]],
  ["Logistics", ["shipment", "carrier", "tracking", "freight", "route", "manifest", "delivery", "transit"]],
  ["Social Media", ["followers", "likes", "shares", "engagement", "reach", "post", "handle"]],
  ["Survey", ["respondent", "survey", "question", "likert", "rating", "response", "feedback"]],
  ["Insurance", ["policy", "claim", "premium", "deductible", "underwriting", "coverage", "beneficiary"]],
  ["Investment", ["ticker", "portfolio", "dividend", "holding", "asset class", "return", "nav"]],
  ["Sports", ["team", "player", "match", "season", "goal", "win", "tournament", "standing"]],
  ["Freelancing", ["billable", "timesheet", "retainer", "hourly rate", "invoice", "deliverable"]],
  ["NGO", ["donor", "grant", "beneficiary", "program", "volunteer", "impact", "disbursement"]],
  ["Event Management", ["event", "attendee", "registration", "ticket", "venue", "session", "speaker"]],
];

export const beginnerDomains = [...domainRules.map(([name]) => name), "General / Custom"];

export const words = (value: string) =>
  value.toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

const hasCue = (name: string, cue: string) =>
  cue.length <= 2 ? words(name).split(" ").includes(cue) : words(name).includes(cue);

const numericType = (type: string) => /INT|DOUBLE|FLOAT|DECIMAL|REAL|HUGEINT/i.test(type);
const dateType = (type: string) => /DATE|TIME/i.test(type);
const genericColumnName = (name: string) => /^column_?\d+$/i.test(name.trim());

export type FieldSubtype =
  | "identifier"
  | "person_name"
  | "date"
  | "compensation"
  | "money_total"
  | "unit_price"
  | "percentage"
  | "quantity"
  | "category"
  | "metric"
  | "text"
  | "generic";

export interface ColumnValueSignal {
  nonNullCount: number;
  uniqueCount: number;
  nullCount: number;
  numericCount: number;
  integerCount: number;
  dateLikeCount: number;
  currencyLikeCount: number;
  percentLikeCount: number;
  boolLikeCount: number;
  nameLikeCount: number;
  idPatternCount: number;
  sequentialScore: number;
  avgLength: number;
  mixedType: boolean;
  currenciesFound: string[];
  ambiguousDates: boolean;
  sampleValues: string[];
}

export interface FieldInterpretation {
  name: string;
  column: string;
  type: string;
  role: string;
  subtype: FieldSubtype;
  additive: boolean;
  aggregatable: boolean;
  chartable: boolean;
  meaningfulSummary: "sum" | "average" | "count" | "none";
  genericName: boolean;
  currency?: string;
  confidence: string;
  evidence: string;
  reason: string;
  clarification?: string;
}

export interface UnderstandResult {
  suggestion: string;
  domain: string;
  confidence: string;
  ambiguous: boolean;
  competitors: string[];
  evidence: string[];
  fields: FieldInterpretation[];
  additiveFields: FieldInterpretation[];
  currencyFields: FieldInterpretation[];
  currencySensitive: (role: string) => boolean;
  clarifications: { column: string; question: string; options: string[] }[];
  notes: string[];
}

const DATE_VALUE_RE = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}|\d{1,2}[-\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s]\d{2,4})$/i;
const CURRENCY_VALUE_RE = /^(?:(?:USD|EUR|GBP|INR|[$€£₹])\s*-?\d[\d,]*(?:\.\d+)?|-?\d[\d,]*(?:\.\d+)?\s*(?:USD|EUR|GBP|INR))$/i;
const PERCENT_VALUE_RE = /^-?\d+(?:\.\d+)?\s*%$/;
const PURE_NUM_RE = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
const PERSON_NAME_RE = /^[A-Z][a-z'’-]+(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-z'’-]+){1,2}$/;
const ID_CODE_RE = /^(?:[A-Za-z]{1,6}[-_/]?\d{2,8}|\d{4,10})$/;

export function buildSignalsFromSample(
  columns: { name: string; type: string }[],
  rows: (string | number | boolean | null | undefined)[][],
): Record<string, ColumnValueSignal> {
  const out: Record<string, ColumnValueSignal> = {};
  columns.forEach((col, colIdx) => {
    const rawValues = rows.map(r => r[colIdx]);
    const nonNull = rawValues.filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    const strings = nonNull.map(v => String(v).trim());
    const uniqueCount = new Set(strings.map(s => s.toLowerCase())).size;
    let numericCount = 0;
    let integerCount = 0;
    let dateLikeCount = 0;
    let currencyLikeCount = 0;
    let percentLikeCount = 0;
    let boolLikeCount = 0;
    let nameLikeCount = 0;
    let idPatternCount = 0;
    const nums: number[] = [];
    const currencies = new Set<string>();
    let slashFirstGt12 = false;
    let slashSecondGt12 = false;

    for (const s of strings) {
      const currMatch = s.match(/([$€£₹]|\b(?:USD|EUR|GBP|INR)\b)/i);
      if (currMatch) currencies.add(({"₹":"INR","$":"USD","€":"EUR","£":"GBP"} as Record<string,string>)[currMatch[1]] ?? currMatch[1].toUpperCase());
      if (CURRENCY_VALUE_RE.test(s)) {
        currencyLikeCount++;
        numericCount++;
      } else if (PERCENT_VALUE_RE.test(s)) {
        percentLikeCount++;
        numericCount++;
      } else if (/^(?:true|false|yes|no)$/i.test(s)) {
        boolLikeCount++;
      } else if (DATE_VALUE_RE.test(s)) {
        dateLikeCount++;
        const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
        if (m) {
          const p1 = Number(m[1]);
          const p2 = Number(m[2]);
          if (p1 > 12) slashFirstGt12 = true;
          if (p2 > 12) slashSecondGt12 = true;
        }
      } else {
        const clean = s.replace(/,/g, "");
        if (PURE_NUM_RE.test(s) && Number.isFinite(Number(clean))) {
          const val = Number(clean);
          numericCount++;
          if (Number.isInteger(val)) integerCount++;
          nums.push(val);
        } else {
          if (PERSON_NAME_RE.test(s)) nameLikeCount++;
          if (ID_CODE_RE.test(s)) idPatternCount++;
        }
      }
    }

    let sequentialScore = 0;
    if (nums.length >= 3 && integerCount === nums.length && uniqueCount === nonNull.length) {
      const sorted = [...nums].sort((a, b) => a - b);
      let stepOne = 0;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] - sorted[i - 1] === 1) stepOne++;
      }
      sequentialScore = stepOne / Math.max(1, sorted.length - 1);
    }

    const totalNonNull = nonNull.length;
    const mixedType = totalNonNull >= 3
      && numericCount > 0
      && numericCount < totalNonNull
      && dateLikeCount === 0
      && totalNonNull - numericCount - boolLikeCount > 0;

    out[col.name] = {
      nonNullCount: totalNonNull,
      uniqueCount,
      nullCount: rawValues.length - totalNonNull,
      numericCount,
      integerCount,
      dateLikeCount,
      currencyLikeCount,
      percentLikeCount,
      boolLikeCount,
      nameLikeCount,
      idPatternCount,
      sequentialScore,
      avgLength: totalNonNull ? strings.reduce((acc, s) => acc + s.length, 0) / totalNonNull : 0,
      mixedType,
      currenciesFound: Array.from(currencies),
      ambiguousDates: slashFirstGt12 && slashSecondGt12,
      sampleValues: strings.slice(0, 5),
    };
  });
  return out;
}

export const currencyInName = (name: string) => {
  const m = name.match(/\b(USD|EUR|GBP|INR|CAD|AUD|JPY)\b/i);
  if (m) return m[1].toUpperCase();
  if (name.includes("$")) return "USD";
  if (name.includes("€")) return "EUR";
  if (name.includes("£")) return "GBP";
  if (name.includes("₹")) return "INR";
  return undefined;
};

function classifyField(
  col: { name: string; type: string },
  signal: ColumnValueSignal | undefined,
  datasetRowCount: number,
  domain: string,
): FieldInterpretation {
  const base = classifyFieldInner(col, signal, datasetRowCount, domain);
  const confidence = base.genericName ? "Low" : signal?.nonNullCount ? "High" : "Moderate";
  return { ...base, confidence, evidence: base.reason };
}

function classifyFieldInner(
  col: { name: string; type: string },
  signal: ColumnValueSignal | undefined,
  datasetRowCount: number,
  domain: string,
): Omit<FieldInterpretation, "confidence" | "evidence"> {
  const n = words(col.name);
  const generic = genericColumnName(col.name);
  const isNum = numericType(col.type);
  const isDate = dateType(col.type);
  const uniqueRatio = signal && signal.nonNullCount > 0 ? signal.uniqueCount / signal.nonNullCount : 0;
  const currency = currencyInName(col.name) ?? (signal?.currenciesFound.length === 1 ? signal.currenciesFound[0] : undefined);

  let clarification: string | undefined;
  if (signal?.mixedType) {
    clarification = `"${col.name}" mixes numbers with text entries, so calculations may skip non-numeric entries.`;
  } else if ((signal?.currenciesFound.length ?? 0) > 1) {
    clarification = `"${col.name}" mixes multiple currencies (${signal!.currenciesFound.join(", ")}). Confirm whether amounts can be totaled together.`;
  } else if (signal?.ambiguousDates) {
    clarification = `"${col.name}" contains slash-formatted dates that may mix day/month order.`;
  }

  // 1. Sensitive fields (never charted/totaled)
  if (/\b(password|ssn|sin|passport|credit\s*card|cvv|secret|token)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Sensitive field", subtype: "identifier",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "none", genericName: generic,
      reason: "Private or sensitive column kept out of automatic summaries.", clarification,
    };
  }

  // 2. Identifiers (ID, SKU, Employee ID, code, unique sequential integers)
  if (
    /\b(id|identifier|uuid|guid|barcode|serial number|tracking number|account number|code|sku|zip|postal|phone|mobile|roll|emp\s*no|employee\s*no|invoice\s*no|order\s*no)\b/.test(n)
    || (/\b(no|number)$/.test(n) && !/\b(quantity|items|units|employees)\b/.test(n))
    || (!isNum && signal && signal.nonNullCount >= 3 && signal.idPatternCount / signal.nonNullCount >= 0.7 && uniqueRatio >= 0.75)
    || (isNum && signal && signal.nonNullCount >= 4 && signal.sequentialScore >= 0.8 && !/\b(year|age|count|qty|salary|price|amount|total|score|revenue)\b/.test(n))
  ) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Identifier", subtype: "identifier",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "count", genericName: generic,
      reason: "Identifies individual records rather than a quantity to sum or chart.", clarification,
    };
  }

  if (isNum && /\b(stock|on hand|balance|snapshot|reorder level|cumulative|running total|headcount|year to date|ytd)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Snapshot", subtype: "quantity",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "none", genericName: generic,
      reason: "A point-in-time value cannot be added across reporting dates.", clarification,
    };
  }

  // 3. Dates (typed OR header keywords OR date-like text values)
  if (
    isDate
    || (/\b(date|time|month|year|day|created|updated|joined|joining|hired|hire|dob|timestamp)\b/.test(n)
      && !/\b(lead time|response time|wait time|cycle time|duration|minutes|seconds|hours|per day|per month|per year)\b/.test(n))
    || (!isNum && signal && signal.nonNullCount >= 2 && signal.dateLikeCount / signal.nonNullCount >= 0.7)
  ) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Date and time", subtype: "date",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: generic,
      reason: "Represents time or calendar dates for trend views.", clarification,
    };
  }

  // 4. Explicit Currency column (indicates currency unit rather than money value)
  if (/^currency$|\bcurrency\s*code\b/.test(n) && !isNum) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Currency unit", subtype: "category",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: generic,
      reason: "Specifies the currency used by money amounts.", clarification,
    };
  }

  // 5. Person name (Employee Name, Name with person-name values)
  const personHeader = /\b(employee\s*name|staff\s*name|full\s*name|first\s*name|last\s*name|person|assignee|manager|owner|contact\s*name|patient|student)\b/.test(n)
    || (n === "name" && (domain === "HR" || Boolean(signal && signal.nonNullCount >= 2 && signal.nameLikeCount / signal.nonNullCount >= 0.4)));
  const personByValues = !isNum && signal && signal.nonNullCount >= 3 && signal.nameLikeCount / signal.nonNullCount >= 0.65 && uniqueRatio >= 0.6;
  if (personHeader || personByValues) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Person name", subtype: "person_name",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "count", genericName: generic,
      reason: "Identifies people; excluded from arbitrary frequency bar charts.", clarification,
    };
  }

  if (/\b(discount|rebate)\b/.test(n) && (currency || /\bamount\b/.test(n)) && !/%|percent|pct|rate/i.test(col.name)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Cost", subtype: "money_total",
      additive: true, aggregatable: true, chartable: false, meaningfulSummary: "sum", genericName: generic, currency,
      reason: "An explicit discount amount is additive across transactions.", clarification,
    };
  }

  if (isNum && /\b(per|average|avg|median|mean)\b/.test(n) && !/\b(price|cost per unit)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Number", subtype: "metric",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "none", genericName: generic,
      reason: "A precomputed average or per-unit measure needs a denominator for a weighted summary.",
    };
  }

  // 6. Unit price & Rates/Percentages (averagable, NEVER summed!)
  if (/\b(price|unit cost|cost per unit|hourly rate|rate|ratio|pct|percent|margin|discount|return rate)\b/.test(n)
    || (signal && signal.nonNullCount >= 2 && signal.percentLikeCount / signal.nonNullCount >= 0.7)) {
    const isPct = /\b(rate|ratio|pct|percent|margin|discount|return rate)\b/.test(n) || (signal?.percentLikeCount ?? 0) > 0;
    return {
      name: col.name, column: col.name, type: col.type, role: isPct ? "Percentage" : "Price", subtype: isPct ? "percentage" : "unit_price",
      additive: false, aggregatable: true, chartable: false, meaningfulSummary: "average", genericName: generic, currency,
      reason: isPct ? "Rate or percentage — averaged rather than summed." : "Unit price or rate — averaged rather than summed across records.", clarification,
    };
  }

  // 7. Salary / Compensation -> averaged & broken down by department, not blindly summed as sales revenue
  if (/\b(salary|wage|pay|compensation|stipend|ctc|bonus|remuneration)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Salary", subtype: "compensation",
      additive: false, aggregatable: true, chartable: false, meaningfulSummary: "average", genericName: generic, currency,
      reason: "Pay or compensation figure best summarized by average and team breakdown.", clarification,
    };
  }

  // 8. Revenue / Profit / Cost / General additive money amounts
  if (/\b(revenue|sales|turnover|billing|income|premium|donation|tuition|grant)\b/.test(n)
    || (!/\b(cost|expense|spend|profit)\b/.test(n) && /\b(amount|total|balance)\b/.test(n))
    || (signal && signal.nonNullCount >= 2 && signal.currencyLikeCount / signal.nonNullCount >= 0.7)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Revenue", subtype: "money_total",
      additive: true, aggregatable: true, chartable: false, meaningfulSummary: "sum", genericName: generic, currency,
      reason: "Money inflow or total amount suitable for summing and trends.", clarification,
    };
  }
  if (/\b(cost|expense|spend|budget|fee|tax|deductible|loss|debit|claim|food cost|ad spend)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Cost", subtype: "money_total",
      additive: true, aggregatable: true, chartable: false, meaningfulSummary: "sum", genericName: generic, currency,
      reason: "Cost or spend figure suitable for totaling.", clarification,
    };
  }
  if (/\b(profit|net income|ebitda|margin amount)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Profit", subtype: "money_total",
      additive: true, aggregatable: true, chartable: false, meaningfulSummary: "sum", genericName: generic, currency,
      reason: "Net outcome measure.", clarification,
    };
  }

  // 9. Quantities & durations
  if (/\b(qty|quantity|units|items|count|volume|orders|clicks|impressions|conversions|visits|seats|tickets)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Quantity", subtype: "quantity",
      additive: true, aggregatable: true, chartable: false, meaningfulSummary: "sum", genericName: generic,
      reason: "Countable quantity that can be totaled across records.", clarification,
    };
  }
  if (/\b(tenure|age|duration|experience|lead time|hours|days|rating|score|gpa)\b/.test(n)) {
    const isRating = /\b(rating|score|gpa)\b/.test(n);
    return {
      name: col.name, column: col.name, type: col.type, role: isRating ? "Rating" : "Duration", subtype: "metric",
      additive: false, aggregatable: true, chartable: false, meaningfulSummary: "average", genericName: generic,
      reason: "Numeric attribute best summarized by average.", clarification,
    };
  }

  // 10. Generic automatic names (`column_10`, etc.) — NEVER compute fake Mean/Sum unless overridden!
  if (generic) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Unlabeled column", subtype: "generic",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "none", genericName: true,
      reason: "Automatic placeholder header; rename or confirm before computing KPIs.",
      clarification: `"${col.name}" has a generic placeholder header and is skipped from automatic KPIs.`,
    };
  }

  // 11. Named domain numbers
  if (isNum) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Number", subtype: "metric",
      additive: false, aggregatable: true, chartable: false, meaningfulSummary: "average", genericName: false,
      reason: "Numeric measure summarized by average and range.", clarification,
    };
  }

  // 12. Specific meaningful text/category roles used by Q&A and groupings
  if (/\b(product|item|sku|course|menu item|crop|ticker)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Product", subtype: "category",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: false,
      reason: "Item or offering category suitable for top-ranking breakdowns.", clarification,
    };
  }
  if (/\b(customer|client|account|vendor|supplier|donor|member)\b/.test(n) && !isNum) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Customer", subtype: "category",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: false,
      reason: "Counterparty or account dimension.", clarification,
    };
  }
  if (/\b(country|state|city|region|location|branch|store|warehouse|venue|site|office)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Location", subtype: "category",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: false,
      reason: "Geographic or site category.", clarification,
    };
  }
  if (/\b(status|stage|tier|priority|grade)\b/.test(n)) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Status", subtype: "category",
      additive: false, aggregatable: false, chartable: true, meaningfulSummary: "none", genericName: false,
      reason: "Status or workflow grouping.", clarification,
    };
  }

  // 13. High-cardinality free text vs groupable Category
  const highCard = signal && signal.nonNullCount >= 6 && uniqueRatio >= 0.88 && (signal.avgLength > 18 || signal.uniqueCount > 24);
  if (/\b(email|mail|address|url|link|note|notes|comment|comments|description|remarks)\b/.test(n) || highCard) {
    return {
      name: col.name, column: col.name, type: col.type, role: "Text / Details", subtype: "text",
      additive: false, aggregatable: false, chartable: false, meaningfulSummary: "none", genericName: false,
      reason: "Free-form or contact details; excluded from automatic grouping charts.", clarification,
    };
  }

  return {
    name: col.name, column: col.name, type: col.type, role: "Category", subtype: "category",
    additive: false, aggregatable: false, chartable: datasetRowCount <= 24 || !signal || signal.uniqueCount <= 24,
    meaningfulSummary: "none", genericName: false,
    reason: "Grouping category for counts and comparisons.", clarification,
  };
}

/** Resolve measure roles once for both plan eligibility and execution.
 * Only accept a single unambiguous match, regardless of column order.
 */
export function salesMeasures(fields: FieldInterpretation[]) {
  const measures = fields.filter(f => numericType(f.type) && f.subtype !== "identifier" &&
    !f.name.includes("%") && f.role !== "Percentage" && f.role !== "Snapshot");
  const one = (pattern: RegExp) => {
    const matches = measures.filter(f => pattern.test(words(f.name).replace(/\s+(usd|eur|gbp|inr|jpy|cad|aud)$/, "")));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const quantity = one(/^(qty|quantity|units|units sold|sales quantity|quantity sold)$/);
  const price = one(/^(unit price|price per unit|selling price|sales price|price)$/);
  const recorded = one(/^(sales amount|sale amount|net sales|gross sales|sales revenue|total sales|revenue|sales)$/);
  const context = fields.some(f => /\b(sales?|order|customer|revenue|invoice|transaction)\b/.test(words(f.name)));
  if (!quantity || !price || !context) return undefined;
  return { quantity, price, recorded };
}

export function understandDataset(
  data: Dataset,
  overrides?: { domain?: string; roles?: Record<string, string> },
  signals?: Record<string, ColumnValueSignal>,
): UnderstandResult {
  const columnNames = data.columns.map(c => c.name);
  const sheetText = `${data.sheet ?? ""} ${data.workbookTableName ?? ""}`.trim();
  const scores = domainRules.map(([name, cues]) => {
    const columnMatched = cues.filter(cue => columnNames.some(col => hasCue(col, cue)));
    const sheetMatched = cues.some(cue => sheetText && hasCue(sheetText, cue)) ? 1 : 0;
    return { name, score: columnMatched.length * 2 + sheetMatched, columnHits: columnMatched.length, cues: columnMatched };
  }).sort((a, b) => b.score - a.score);

  const top = scores[0];
  const second = scores[1];
  const ambiguous = Boolean(top && second && top.score > 0 && second.score >= top.score);
  const suggestion = top && top.score >= 2 && !ambiguous ? top.name : "General / Custom";
  const domain = overrides?.domain || suggestion;
  const confidence = suggestion === "General / Custom"
    ? (ambiguous ? "Several data areas match — please confirm" : "Not clearly tied to a single template")
    : top.score >= 4 ? "High confidence" : "Moderate confidence";
  const evidence = top && suggestion !== "General / Custom" ? top.cues : [];

  const fields = data.columns.map(column => {
    const auto = classifyField(column, signals?.[column.name], data.rowCount, domain);
    const forcedRole = overrides?.roles?.[column.name];
    if (!forcedRole || forcedRole === auto.role) return auto;
    const isAdditive = ["Revenue", "Cost", "Profit", "Quantity", "Money amount"].includes(forcedRole);
    const isAgg = isAdditive || ["Salary", "Price", "Percentage", "Number", "Duration", "Rating"].includes(forcedRole);
    return {
      ...auto,
      role: forcedRole,
      additive: isAdditive,
      aggregatable: isAgg,
      chartable: ["Category", "Product", "Customer", "Location", "Status", "Date and time", "Currency unit"].includes(forcedRole),
      meaningfulSummary: isAdditive ? "sum" : isAgg ? "average" : "none",
    } satisfies FieldInterpretation;
  });

  const additiveFields = fields.filter(f => f.additive && numericType(f.type));
  const currencyFields = fields.filter(f => f.role === "Currency unit");
  const currencySensitive = (role: string) => ["Revenue", "Cost", "Profit", "Salary", "Price", "Money amount"].includes(role);

  const clarifications: UnderstandResult["clarifications"] = [];
  for (const field of fields) {
    if (field.clarification) {
      clarifications.push({
        column: field.column,
        question: field.clarification,
        options: field.genericName
          ? ["Keep out of totals", "Treat as numeric metric", "Treat as category"]
          : ["Keep valid numeric values only", "Fix formatting in Fix Problems first"],
      });
    }
  }
  if (ambiguous && !overrides?.domain) {
    clarifications.push({
      column: "Dataset area",
      question: `Columns match both ${top.name} and ${second.name}. Which best fits this table?`,
      options: [top.name, second.name, "General / Custom"],
    });
  }

  const notes = [
    data.workbookSummaryNote,
    domain === "General / Custom"
      ? (ambiguous
        ? `Matched cues from ${top.name} and ${second.name}. Confirm a subject area or stay in General / Custom.`
        : "Using General / Custom insights based only on reliable columns.")
      : `Recognized ${domain} data${evidence.length ? ` (${evidence.slice(0, 4).join(", ")})` : ""}.`,
    ...fields.filter(f => f.subtype === "identifier").slice(0, 1).map(f => `${f.name} is an identifier and is excluded from totals and frequency charts.`),
    ...fields.filter(f => f.genericName).slice(0, 1).map(f => `"${f.name}" has an automatic placeholder name and is excluded from automatic KPIs.`),
  ].filter((item): item is string => Boolean(item));

  return {
    suggestion,
    domain,
    confidence,
    ambiguous,
    competitors: ambiguous ? [top.name, second.name] : [],
    evidence,
    fields,
    additiveFields,
    currencyFields,
    currencySensitive,
    clarifications,
    notes,
  };
}
