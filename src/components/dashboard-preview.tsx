import { Icon } from "./icon";

const metrics = [
  { label: "Total revenue", value: "$248,600", delta: "18.2%" },
  { label: "Orders", value: "3,482", delta: "9.8%" },
  { label: "Avg. order", value: "$71.40", delta: "4.4%" },
];

const bars = [44, 58, 52, 68, 72, 86];

const channels = [
  { label: "Website", share: 52, color: "#ff4700" },
  { label: "Direct", share: 31, color: "#5b92dd" },
  { label: "Referral", share: 17, color: "#47a8a2" },
];

export function DashboardPreview() {
  return (
    <figure className="preview">
      <figcaption>
        <Icon name="dashboard" />
        Sales Overview
        <span className="sample">Sample data</span>
      </figcaption>
      <div className="report">
        <dl className="metrics">
          {metrics.map(({ label, value, delta }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              <span className="metric-delta">↗ {delta}</span>
            </div>
          ))}
        </dl>
        <div className="charts">
          <div className="plot-panel">
            <h3>Revenue trend</h3>
            <p className="plot-sub">Monthly revenue progression</p>
            <div className="trend-bars" role="img" aria-label="Illustrative monthly bar progression across Jan to Jun">
              {bars.map((h, idx) => (
                <span key={idx} style={{ height: `${h}%` }} />
              ))}
            </div>
            <div className="months">
              {["Jan", "Feb", "Mar", "Apr", "May", "Jun"].map(m => (
                <span key={m}>{m}</span>
              ))}
            </div>
          </div>
          <div className="plot-panel">
            <h3>Sales channel</h3>
            <p className="plot-sub">Share by source</p>
            <div className="donut-wrap">
              <svg width="108" height="108" viewBox="0 0 120 120" role="img" aria-label="Illustrative channel distribution donut">
                <circle cx="60" cy="60" r="42" fill="none" stroke="#ff4700" strokeWidth="14" strokeDasharray="134 264" strokeDashoffset="0" strokeLinecap="round" transform="rotate(-90 60 60)" />
                <circle cx="60" cy="60" r="42" fill="none" stroke="#5b92dd" strokeWidth="14" strokeDasharray="76 264" strokeDashoffset="-142" strokeLinecap="round" transform="rotate(-90 60 60)" />
                <circle cx="60" cy="60" r="42" fill="none" stroke="#47a8a2" strokeWidth="14" strokeDasharray="38 264" strokeDashoffset="-226" strokeLinecap="round" transform="rotate(-90 60 60)" />
              </svg>
              <div className="donut-center">
                <strong>$248.6K</strong>
                <small>revenue</small>
              </div>
            </div>
            <div className="channel-list">
              {channels.map(c => (
                <div key={c.label} className="channel-row">
                  <span><i style={{ background: c.color }} />{c.label}</span>
                  <b>{c.share}%</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
