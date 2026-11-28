import { Icon } from "./icon";

const metrics = [
  { label: "Total revenue", value: "$248,600" },
  { label: "Orders", value: "3,482" },
  { label: "Avg. order", value: "$71.40" },
];

const channels = [
  { label: "Direct", share: 52 },
  { label: "Organic", share: 31 },
  { label: "Referral", share: 17 },
];

const revenue = [27, 33, 30, 37, 35, 43, 39, 41, 46, 44, 51, 56];
const points = revenue.map((value, index) => [index * 30, 112 - value * 1.65]);
const trend = points.map(([x, y], index) => {
  if (index === 0) return `M ${x} ${y}`;
  const [previousX, previousY] = points[index - 1];
  return `C ${previousX + 14} ${previousY}, ${x - 14} ${y}, ${x} ${y}`;
}).join(" ");

export function DashboardPreview() {
  return (
    <figure className="preview">
      <figcaption><span className="window-dots" aria-hidden="true"><i /><i /><i /></span> Dashboard preview</figcaption>
      <div className="report">
        <div className="report-header"><div><p className="sample">Sample data</p><h2>Sales overview</h2></div><span className="period"><Icon name="calendar" /> Jan – Jun</span></div>
        <dl className="metrics">{metrics.map(({ label, value }) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}</dl>
        <div className="charts">
          <div className="plot-panel"><h3>Revenue trend</h3>
            <svg role="img" aria-label="Illustrative biweekly revenue rises from 27 to 56 thousand dollars" viewBox="0 0 330 112" preserveAspectRatio="none" className="trend">
              <defs><linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#6665dc" stopOpacity=".3" /><stop offset="1" stopColor="#6665dc" stopOpacity=".03" /></linearGradient></defs>
              {[20, 50, 80, 110].map(y => <path key={y} d={`M0 ${y}H330`} stroke="#e7e8ef" strokeDasharray="3 4" />)}
              <path d={`${trend} L330 112H0Z`} fill="url(#revenue-fill)" /><path d={trend} fill="none" stroke="#5854cd" strokeWidth="2.8" vectorEffect="non-scaling-stroke" />
            </svg>
            <div className="months">{["Jan","Feb","Mar","Apr","May","Jun"].map(month => <span key={month}>{month}</span>)}</div>
          </div>
          <div className="plot-panel"><h3>Sales by channel</h3>
            {channels.map(({ label, share }) => <div key={label} className="channel"><div>{label}<b>{share}%</b></div><span><i style={{ width: share + "%" }} /></span></div>)}
          </div>
        </div>
      </div>
    </figure>
  );
}
