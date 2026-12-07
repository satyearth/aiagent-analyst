import { numeric, temporal } from "./analytics";
import type { Dataset } from "./catalog";

export const beginnerGoals = {
  complete: "Complete analysis",
  clean: "Clean my data",
  understand: "Understand and analyze my data",
  dashboard: "Create a dashboard",
  report: "Generate a report",
} as const;

export type BeginnerGoal = keyof typeof beginnerGoals;

export function beginnerGoal(value: string | undefined): BeginnerGoal {
  return value && Object.hasOwn(beginnerGoals, value) ? value as BeginnerGoal : "complete";
}

const domainRules = {
  Sales: ["sales rep", "lead", "deal", "pipeline", "quota", "revenue"],
  Retail: ["store", "sku", "receipt", "units sold", "product", "revenue"],
  Finance: ["cash flow", "budget", "forecast", "expense", "fiscal", "revenue"],
  Accounting: ["ledger", "debit", "credit", "account code", "journal"],
  HR: ["employee", "hire date", "salary", "headcount", "tenure"],
  Education: ["student", "course", "grade", "attendance", "enrollment"],
  Marketing: ["campaign", "impressions", "clicks", "conversion rate", "ad spend"],
  "E-commerce": ["order", "cart", "checkout", "shipping", "refund", "product"],
  Inventory: ["stock", "warehouse", "sku", "reorder", "on hand"],
  "Supply Chain": ["supplier", "purchase order", "lead time", "shipment", "warehouse"],
  Healthcare: ["patient", "diagnosis", "procedure", "clinic", "admission"],
  "Customer Management": ["customer", "segment", "churn", "retention", "lifetime value"],
  "Personal Finance": ["monthly budget", "household", "savings", "spending", "expense"],
  Banking: ["branch", "deposit", "loan", "account balance", "interest rate"],
  "Real Estate": ["property", "rent", "listing", "square feet", "occupancy"],
  "Project Management": ["milestone", "task", "assignee", "due date", "sprint"],
  Manufacturing: ["production", "batch", "defect", "yield", "machine"],
  Restaurant: ["menu item", "covers", "table number", "food cost", "tip"],
  Hotel: ["guest", "room", "check in", "room nights", "occupancy"],
  Agriculture: ["crop", "harvest", "yield", "field", "hectares"],
  Logistics: ["carrier", "route", "delivery", "freight", "tracking"],
  "Social Media": ["platform", "followers", "likes", "shares", "engagement"],
  Survey: ["respondent", "question", "response", "survey", "rating"],
  Insurance: ["policy", "claim", "premium", "deductible", "coverage"],
  Investment: ["ticker", "portfolio", "return", "dividend", "asset class"],
  Sports: ["team", "player", "match", "score", "season"],
  Freelancing: ["client", "billable", "hourly rate", "invoice", "contract"],
  NGO: ["donor", "donation", "beneficiary", "grant", "volunteer"],
  "Event Management": ["event", "venue", "attendee", "ticket", "registration"],
} as const;

export const beginnerDomains = ["General / Custom", ...Object.keys(domainRules)];

export function words(name: string) {
  return name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matches(name: string, term: string) {
  return (" " + name + " ").includes(" " + term + " ");
}

const roleRules = [
  ["Percentage", /\b(percent(age)?|pct|rate|ratio|margin|conversion)\b/],
  ["Price", /\b(price|unit cost|cost per|per unit|per item)\b/],
  ["Target", /\b(target|quota|budget|forecast)\b/],
  ["Rating", /\b(rating|score|grade)\b/],
  ["Duration", /\b(duration|elapsed|tenure|lead time)\b/],
  ["Balance", /\b(balance|inventory value|stock|on hand|valuation|cumulative|running total|ytd|weighted|median|average|avg)\b/],
  ["Revenue", /\b(revenue|sales amount|net sales|gross sales)\b/],
  ["Cost", /\b(cost|expense|spend)\b/],
  ["Profit", /\b(profit|net income)\b/],
  ["Quantity", /\b(quantity|qty|units sold|units ordered|units shipped|units|impressions|clicks|donations received)\b/],
  ["Customer", /\b(customer|client|buyer|account)\b/],
  ["Product", /\b(product|item|sku)\b/],
  ["Location", /\b(location|region|country|city|store|territory|state|branch)\b/],
  ["Status", /\b(status|stage|state)\b/],
] as const;

export type BeginnerRole = typeof roleRules[number][0] | "Date and time" | "Identifier" | "Sensitive field" | "Category" | "Number" | "Unknown";
const addable = new Set<BeginnerRole>(["Revenue", "Cost", "Profit", "Quantity"]);
const money = new Set<BeginnerRole>(["Revenue", "Cost", "Profit"]);
const moneyCodes = /\b(usd|eur|gbp|inr|jpy|cad|aud|chf|cny|sek|nzd|zar|mxn|aed|brl)\b/;

export function understandDataset(data: Dataset) {
  const roleFields = data.columns.map(column => {
    const name = words(column.name);
    const declared = roleRules.find(([, pattern]) => pattern.test(name))?.[0];
    const role: BeginnerRole =
      /\b(email|phone|ssn|passport|address|password|patient|diagnosis|birth|dob|ip address)\b/.test(name) ? "Sensitive field" :
      /\b(id|key|code|sku|zip|postal|identifier)\b|\b(order|account|employee|customer|record|invoice|product|tracking) (number|num|no)\b/.test(name) ? "Identifier" :
      temporal(column.type) ? "Date and time" :
      declared && (numeric(column.type) || ["Customer", "Product", "Location", "Status"].includes(declared)) ? declared :
      numeric(column.type) ? "Number" :
      /^(VARCHAR|BOOLEAN)/.test(column.type) ? "Category" : "Unknown";
    const explicitCurrency = name.match(moneyCodes)?.[0]?.toUpperCase();
    return {
      ...column, role,
      confidence: role === "Category" || role === "Number" || role === "Unknown" || role === "Date and time" ? "Type evidence" : "Name and type",
      evidence: column.type,
      currency: explicitCurrency,
    };
  });
  const matchesByDomain = Object.entries(domainRules).map(([domain, signals]) => ({
    domain,
    evidence: signals.filter(signal => roleFields.some(field => matches(words(field.name), signal))),
  })).sort((a, b) => b.evidence.length - a.evidence.length);
  const top = matchesByDomain[0];
  const grounded = top.evidence.length >= 2 && top.evidence.length > matchesByDomain[1].evidence.length;
  const currencyFields = roleFields.filter(field => /\b(currency|curr|ccy)\b/.test(words(field.name)));
  return {
    fields: roleFields,
    domain: grounded ? top.domain : "General / Custom",
    evidence: grounded ? top.evidence : [],
    currencyFields,
    additiveFields: roleFields.filter(field => addable.has(field.role) && numeric(field.type)),
    currencySensitive: (role: BeginnerRole) => money.has(role),
  };
}
