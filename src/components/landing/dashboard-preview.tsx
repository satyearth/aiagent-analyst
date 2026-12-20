import { Icon } from "@/components/ui/icon";

const metrics = [
  { label: "Net revenue", value: "$248,600", note: "+18.2% vs prior", positive: true },
  { label: "Orders", value: "3,482", note: "+9.8% vs prior", positive: true },
  { label: "Avg. order", value: "$71.40", note: "+4.4% vs prior", positive: true },
  { label: "Data quality", value: "99.4%", note: "0 duplicate rows", positive: false },
];

const monthly = [
  { month: "Jan", label: "$32K", pct: 48 },
  { month: "Feb", label: "$38K", pct: 58 },
  { month: "Mar", label: "$35K", pct: 53 },
  { month: "Apr", label: "$44K", pct: 68 },
  { month: "May", label: "$46K", pct: 73 },
  { month: "Jun", label: "$54K", pct: 88 },
];

const channels = [
  { label: "Website", share: 52, color: "var(--chart-1)" },
  { label: "Direct", share: 31, color: "var(--chart-2)" },
  { label: "Referral", share: 17, color: "var(--chart-3)" },
];

const regions = [
  { region: "North", revenue: "$94,200" },
  { region: "West", revenue: "$81,400" },
  { region: "South", revenue: "$73,000" },
];

export function DashboardPreview() {
  return (
    <figure className="lp-showcase" aria-label="Sample retail sales analytics workspace preview">
      <figcaption className="lp-showcase-bar">
        <span className="lp-showcase-file">
          <Icon name="dashboard" />
          Retail_Sales_FY26.xlsx
        </span>
        <span className="lp-showcase-meta">
          <span>1,248 rows · 6 columns</span>
          <span className="lp-sample-tag">Sample data</span>
        </span>
      </figcaption>

      <dl className="lp-kpis">
        {metrics.map(item => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
            <span className={item.positive ? "lp-delta" : "lp-kpi-note"}>{item.note}</span>
          </div>
        ))}
      </dl>

      <div className="lp-canvas">
        <div className="lp-pane">
          <div className="lp-pane-head">
            <span className="lp-pane-title">Revenue trend</span>
            <span className="lp-pane-sub">Jan – Jun</span>
          </div>
          <div className="lp-bars-wrap" role="img" aria-label="Monthly sample revenue progression from $32K in January to $54K in June">
            {monthly.map(item => (
              <div key={item.month} className="lp-bar-col">
                <span className="lp-bar-val">{item.label}</span>
                <span className="lp-bar-fill" style={{ height: `${item.pct}%` }} />
              </div>
            ))}
          </div>
          <div className="lp-months" aria-hidden="true">
            {monthly.map(item => (
              <span key={item.month}>{item.month}</span>
            ))}
          </div>
        </div>

        <div className="lp-pane">
          <div className="lp-pane-head">
            <span className="lp-pane-title">Channel mix</span>
            <span className="lp-pane-sub">Share of revenue</span>
          </div>
          <div className="lp-share-list">
            {channels.map(channel => (
              <div key={channel.label} className="lp-share-item">
                <div className="lp-share-row">
                  <span>{channel.label}</span>
                  <strong>{channel.share}%</strong>
                </div>
                <div className="lp-track">
                  <i style={{ width: `${channel.share}%`, background: channel.color }} />
                </div>
              </div>
            ))}
          </div>

          <div className="lp-mini-table" aria-label="Sample top regions summary">
            <div className="lp-pane-sub">Top regions</div>
            {regions.map(row => (
              <div key={row.region} className="lp-mini-row">
                <span>{row.region}</span>
                <strong>{row.revenue}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
