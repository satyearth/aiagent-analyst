import { numeric, temporal } from "./analytics";
import type { Dataset } from "./catalog";

export interface DomainQuestionLibrary {
  id: string;
  label: string;
  build: (data: Dataset) => string[];
}

function cols(data: Dataset) {
  const nums = data.columns.filter(c => numeric(c.type)).map(c => c.name);
  const cats = data.columns.filter(c => c.type === "VARCHAR").map(c => c.name);
  const dates = data.columns.filter(c => temporal(c.type)).map(c => c.name);
  const pick = (list: string[], regex: RegExp, fallbackIdx = 0) =>
    list.find(name => regex.test(name)) ?? list[fallbackIdx] ?? data.columns[0]?.name ?? "value";
  return { nums, cats, dates, pick };
}

export const ASSISTANT_DOMAIN_LIBRARIES: DomainQuestionLibrary[] = [
  {
    id: "sales",
    label: "Sales",
    build(data) {
      const { nums, cats, dates, pick } = cols(data);
      const rev = pick(nums, /rev|sales|amount|price|total/i);
      const dim = pick(cats, /region|rep|segment|channel|product|category/i);
      const dt = dates[0];
      return [
        `Summary of ${rev}`,
        `Chart ${rev} by ${dim}`,
        `Top 5 ${dim} by ${rev}`,
        dt ? `Trend of ${rev} over time` : `Average ${rev} by ${dim}`,
        `Create dashboard for ${data.name}`,
      ];
    },
  },
  {
    id: "finance",
    label: "Finance",
    build(data) {
      const { nums, cats, dates, pick } = cols(data);
      const amt = pick(nums, /amount|budget|cost|expense|profit|rev|margin/i);
      const dept = pick(cats, /dept|department|account|category|cost_center/i);
      const dt = dates[0];
      return [
        `Total ${amt} and average ${amt}`,
        `Chart ${amt} by ${dept}`,
        `Top 5 ${dept} by ${amt}`,
        dt ? `Forecast ${amt} next 4 periods` : `Check missing values and outliers`,
        nums.length >= 2 ? `Correlate ${nums[0]} and ${nums[1]}` : `Summary of ${amt}`,
      ];
    },
  },
  {
    id: "hr",
    label: "Human Resources",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const metric = pick(nums, /salary|pay|comp|tenure|rating|hours|headcount/i);
      const dept = pick(cats, /dept|department|role|location|team|status/i);
      return [
        `How many rows in dataset`,
        `Average ${metric} by ${dept}`,
        `Unique ${dept}`,
        `Top 5 ${dept} by ${metric}`,
        `Check missing values and outliers`,
      ];
    },
  },
  {
    id: "marketing",
    label: "Marketing",
    build(data) {
      const { nums, cats, dates, pick } = cols(data);
      const perf = pick(nums, /spend|cost|clicks|impressions|conv|leads|rev|roi/i);
      const channel = pick(cats, /channel|campaign|source|medium|region/i);
      return [
        `Chart ${perf} by ${channel}`,
        `Top 5 ${channel} by ${perf}`,
        dates[0] ? `Trend of ${perf} over time` : `Summary of ${perf}`,
        nums.length >= 2 ? `Correlate ${nums[0]} and ${nums[1]}` : `Unique ${channel}`,
        `Create dashboard for ${data.name}`,
      ];
    },
  },
  {
    id: "ecommerce",
    label: "E-commerce",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const metric = pick(nums, /order|sales|price|qty|units|rev|amount/i);
      const cat = pick(cats, /category|sku|product|brand|channel/i);
      return [
        `Total ${metric}`,
        `Top 5 ${cat} by ${metric}`,
        `Pareto analysis of ${metric} by ${cat}`,
        `Unique ${cat}`,
        `Average ${metric} by ${cat}`,
      ];
    },
  },
  {
    id: "education",
    label: "Education",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const score = pick(nums, /score|grade|gpa|attendance|marks|rate/i);
      const group = pick(cats, /course|program|grade|school|department|subject/i);
      return [
        `Average ${score} by ${group}`,
        `Summary of ${score}`,
        `Top 5 ${group} by ${score}`,
        `Unique ${group}`,
        `Check missing values and outliers`,
      ];
    },
  },
  {
    id: "healthcare",
    label: "Healthcare",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const metric = pick(nums, /cost|bill|stay|days|wait|age|readmit|score/i);
      const dept = pick(cats, /dept|ward|diagnosis|facility|payer|clinic/i);
      return [
        `Average ${metric} by ${dept}`,
        `Summary of ${metric}`,
        `Chart ${metric} by ${dept}`,
        `Check missing values and outliers`,
        `How many rows in dataset`,
      ];
    },
  },
  {
    id: "inventory",
    label: "Inventory",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const stock = pick(nums, /stock|qty|quantity|on_hand|reorder|value|units/i);
      const sku = pick(cats, /warehouse|sku|item|category|location|supplier/i);
      return [
        `Total ${stock} by ${sku}`,
        `Bottom 5 ${sku} by ${stock}`,
        `Top 5 ${sku} by ${stock}`,
        `Check missing values and outliers`,
        `Unique ${sku}`,
      ];
    },
  },
  {
    id: "supply-chain",
    label: "Supply Chain",
    build(data) {
      const { nums, cats, dates, pick } = cols(data);
      const metric = pick(nums, /lead|delay|cost|freight|days|units|ship/i);
      const carrier = pick(cats, /supplier|carrier|vendor|origin|route|region/i);
      return [
        `Average ${metric} by ${carrier}`,
        `Top 5 ${carrier} by ${metric}`,
        dates[0] ? `Trend of ${metric} over time` : `Summary of ${metric}`,
        `Unique ${carrier}`,
        `Check missing values and outliers`,
      ];
    },
  },
  {
    id: "customer",
    label: "Customer Analytics",
    build(data) {
      const { nums, cats, pick } = cols(data);
      const ltv = pick(nums, /ltv|spend|rev|sales|orders|tenure|nps/i);
      const seg = pick(cats, /segment|tier|region|cohort|channel|plan/i);
      return [
        `Chart ${ltv} by ${seg}`,
        `Segment ${seg} by ${ltv} clusters`,
        `Top 5 ${seg} by ${ltv}`,
        nums.length >= 2 ? `Correlate ${nums[0]} and ${nums[1]}` : `Summary of ${ltv}`,
        `Create dashboard for ${data.name}`,
      ];
    },
  },
];

export function buildSchemaSuggestions(data: Dataset): string[] {
  const num = data.columns.find(c => numeric(c.type))?.name;
  const secondNum = data.columns.filter(c => numeric(c.type))[1]?.name;
  const cat = data.columns.find(c => c.type === "VARCHAR")?.name;
  const date = data.columns.find(c => temporal(c.type))?.name;
  const list: string[] = [];
  if (num) list.push(`Summary of ${num}`);
  if (num && cat) list.push(`Chart ${num} by ${cat}`, `Top 5 ${cat} by ${num}`);
  if (num && date) list.push(`Trend of ${num} over time`, `Forecast ${num} next 4 periods`);
  if (num && secondNum) list.push(`Correlate ${num} and ${secondNum}`);
  if (cat) list.push(`Unique ${cat}`);
  list.push("Check missing values and outliers");
  list.push(`Create dashboard for ${data.name}`);
  return list;
}
