import { aggregate, field, finite, query, correlationMatrix, numeric, temporal } from "./analytics";
import { table } from "@/lib/database/engine";
import type { Dataset } from "@/lib/storage/catalog";
import type { Answer } from "@/lib/agent/analyze";
import { compare, independence } from "./inference";
import { forecast } from "./forecast";

export const methods = {
  Distribution: ["Measure"],
  Histogram: ["Measure"],
  "Box plot": ["Measure", "Group"],
  Frequencies: ["Category"],
  "Monthly churn": ["Customer", "Date"],
  "Observed lifetime value": ["Amount", "Customer", "Date"],
  "Conversion funnel": ["Customer", "Stage number", "Date"],
  "Correlation matrix": [],
  "One-sample t": ["Measure"],
  "One-sample Z": ["Measure"],
  "Welch A/B": ["Measure", "Group"],
  ANOVA: ["Measure", "Group"],
  "Chi-square": ["First category", "Second category"],
  "Multiple regression": ["Outcome", "First predictor", "Second predictor"],
  Seasonality: ["Measure", "Date"],
  Anomalies: ["Measure", "Record"],
  "Linear regression": ["Outcome", "Predictor"],
  "Totals by group": ["Measure", "Group"],
  Pareto: ["Measure", "Group"],
  "Monthly growth": ["Measure", "Date"],
  "Quarterly growth": ["Measure", "Date"],
  "Annual growth": ["Measure", "Date"],
  "Monthly forecast": ["Measure", "Date"],
  "Customer RFM": ["Amount", "Customer", "Date"],
  "Cohort retention": ["Customer", "Date"],
  "Market baskets": ["Order", "Product"],
} as const;
export type Method = keyof typeof methods;
export type Study = { method: Method; fields: string[]; reference?: number; sigma?: number };

export async function study(
  data: Dataset,
  { method, fields, reference, sigma }: Study,
  signal: AbortSignal,
): Promise<Answer> {
  const labels = methods[method];
  if (fields.length !== labels.length || new Set(fields).size !== fields.length)
    throw new Error("Choose distinct fields for each role.");
  const [a, b, c] = fields.map((name, i) => {
    const col = field(data, name);
    const type = data.columns.find((item) => item.name === name)!.type;
    if (labels[i] === "Date" && !temporal(type)) throw new Error("Choose a date or timestamp field.");
    if (
      ["Measure", "Amount", "Outcome", "Predictor", "First predictor", "Second predictor"].includes(labels[i])
    ) {
      if (!numeric(type)) throw new Error("Choose numeric measures.");
      return finite(col);
    }
    return col;
  });
  const source = table(data.id);
  const execute = (statement: string) => query(data, statement, signal);
  switch (method) {
    case "Histogram":
    case "Box plot": {
      const kind = method === "Histogram" ? "histogram" : "box";
      const result = await aggregate(
        data,
        {
          dimension: fields[1] ?? fields[0],
          measure: fields[0],
          second: fields[0],
          aggregation: "count",
          kind,
          sort: "dimension",
        },
        [],
        source,
        undefined,
        signal,
      );
      return {
        text:
          kind === "box"
            ? "First 100 groups · whiskers show minimum and maximum."
            : "Up to twelve equal-width bins of finite observations. Labels show lower boundaries.",
        result,
        chart: kind,
      };
    }
    case "Frequencies":
      return {
        text: "Top 500 categories including missing values. Share uses all rows.",
        result: await execute(
          `SELECT ${a} category,count(*) frequency,100.0*count(*)/sum(count(*)) OVER () share_pct FROM ${source} GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 500`,
        ),
        chart: "bar",
      };
    case "Monthly churn": {
      const coverage = await execute(`WITH periods AS (
        SELECT DISTINCT date_trunc('month',${b}) m FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL)
        SELECT count(*),date_diff('month',min(m),max(m))+1 FROM periods`);
      const [observed, span] = coverage.rows[0];
      if (Number(observed) < 2 || observed !== span)
        throw new Error("Churn requires at least two consecutive months with no missing months.");
      return {
        text: "Customers active in one month and absent the following month. Assumes complete monthly coverage. Last month excluded.",
        result:
          await execute(`WITH activity AS (SELECT DISTINCT ${a} customer,date_trunc('month',${b}) m FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL),
        periods AS (SELECT m,lead(m) OVER (PARTITION BY customer ORDER BY m) next_m,max(m) OVER () last_m FROM activity)
        SELECT m,count(*) customers,count(*) FILTER (WHERE next_m IS NULL OR date_diff('month',m,next_m)>1) lost,100.0*lost/customers churn_pct FROM periods WHERE m<last_m GROUP BY 1 ORDER BY 1 LIMIT 500`),
      };
    }
    case "Observed lifetime value":
      return {
        text: "Historical spend, one currency. Excludes incomplete transactions. Top 500 customers by observed spend.",
        result: await execute(
          `SELECT ${b} customer,sum(${a}) spend,min(${c}) first_seen,max(${c}) last_seen FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL AND ${c} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 500`,
        ),
        chart: "bar",
      };
    case "Conversion funnel": {
      if (!numeric(data.columns.find((item) => item.name === fields[1])!.type))
        throw new Error("Choose numeric stages starting at one.");
      const result =
        await execute(`WITH events AS (SELECT ${a} customer,${b} stage,min(${c}) t FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL AND ${c} IS NOT NULL GROUP BY 1,2),
        ordered AS (SELECT *,row_number() OVER w position_index,lag(t) OVER w previous_t FROM events WINDOW w AS (PARTITION BY customer ORDER BY stage)),
        paths AS (SELECT *,bool_and(stage=position_index AND (previous_t IS NULL OR t>=previous_t)) OVER (PARTITION BY customer ORDER BY stage) valid_path FROM ordered)
        SELECT stage,count(*) customers FROM paths WHERE valid_path GROUP BY stage ORDER BY stage LIMIT 21`);
      if (result.rows.length < 2 || result.rows.length > 20)
        throw new Error("Use 2–20 consecutive stages beginning at one.");
      return {
        text: "Distinct customers reaching each consecutive stage in first occurrence order. Equal timestamps allowed.",
        result,
        chart: "funnel",
      };
    }
    case "Chi-square": {
      const counts = await execute(
        `SELECT ${a},${b},count(*) FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL GROUP BY 1,2 LIMIT 1001`,
      );
      if (counts.rows.length > 1000) throw new Error("Too many categories.");
      const values = independence(counts.rows as string[][]);
      return {
        text: "Pearson independence test · complete pairs, independent observations, expected cell counts ≥ 5.",
        result: {
          columns: ["Metric", "Value"],
          rows: Object.entries(values).map(([key, value]) => [key, String(value)]),
        },
      };
    }
    case "One-sample t":
    case "One-sample Z":
    case "Welch A/B":
    case "ANOVA": {
      const stats =
        await execute(`SELECT ${b ?? "'Sample'"} AS category,count(*),avg(${a}),var_samp(${a}) FROM ${source}
        WHERE ${a} IS NOT NULL ${b ? "AND " + b + " IS NOT NULL" : ""} GROUP BY 1 ORDER BY 1 LIMIT 101`);
      const groups = stats.rows.map(([name, n, mean, variance]) => ({
        name: name!,
        n: Number(n),
        mean: Number(mean),
        variance: Number(variance),
      }));
      const values = compare(groups, method, reference, sigma);
      const rows = Object.entries(values).map(([key, value]) => [key, String(value)]);
      if (Object.values(values).some((value) => !Number.isFinite(value)))
        throw new Error("Unstable estimate. Check sample variation.");
      rows.push(["Excluded", String(data.rowCount - values.n)]);
      for (const group of groups) rows.push([group.name + " mean (n=" + group.n + ")", String(group.mean)]);
      const detail =
        method === "ANOVA"
          ? "One-way F test assuming equal variances."
          : "Two-sided test and 95% interval for " +
            (b ? "first minus second group mean." : "the population mean.");
      return {
        text: detail + " Assumes independent observations and approximately normal errors.",
        result: { columns: ["Metric", "Value"], rows },
      };
    }
    case "Distribution": {
      const result = await execute(`WITH sample AS (SELECT ${a} x FROM ${source})
        SELECT count(x) n,count(*)-count(x) excluded,avg(x) AS mean,median(x) AS median,mode(x ORDER BY x) AS mode,
        min(x) minimum,max(x) maximum,max(x)-min(x) AS span,var_samp(x) AS sample_variance,stddev_samp(x) AS sample_sd,
        quantile_cont(x,.25) p25,quantile_cont(x,.75) p75,quantile_cont(x,.95) p95,
        quantile_cont(x,.75)-quantile_cont(x,.25) iqr,
        CASE WHEN isfinite(skewness(x)) THEN skewness(x) END skew,
        CASE WHEN isfinite(kurtosis(x)) THEN kurtosis(x) END excess_kurtosis FROM sample`);
      return {
        text: "Finite values · sample statistics · continuous percentiles. Mode ties use the smallest value.",
        result: {
          columns: ["Statistic", "Value"],
          rows: result.columns.map((name, i) => [name, result.rows[0][i]]),
        },
      };
    }
    case "Correlation matrix": {
      const result = await correlationMatrix(data, [], signal);
      if (!result) throw new Error("Choose a table with at least two numeric fields.");
      return {
        text: "Pearson correlations · first six numeric fields, pairwise complete observations. Association does not establish causality.",
        result,
        chart: "heatmap",
      };
    }
    case "Anomalies":
      return {
        text: "Tukey fences at 1.5 interquartile ranges. Review these observations against their source before excluding them. Up to 500 rows.",
        result: await execute(`
        WITH points AS (SELECT ${a} x,${b} record_id FROM ${source}),
        bounds AS (SELECT quantile_cont(x,.25) q1,quantile_cont(x,.75) q3 FROM points)
        SELECT record_id,x AS observed,q1-1.5*(q3-q1) lower_fence,q3+1.5*(q3-q1) upper_fence
        FROM points CROSS JOIN bounds WHERE x<lower_fence OR x>upper_fence ORDER BY x,record_id LIMIT 500`),
      };
    case "Multiple regression": {
      // Partial out the first predictor before fitting the second (Frisch–Waugh–Lovell).
      const result = await execute(`
        WITH observations AS (SELECT ${a} y,${b} x,${c} z FROM ${source}),
        complete AS (SELECT * FROM observations WHERE y IS NOT NULL AND x IS NOT NULL AND z IS NOT NULL),
        baseline AS (SELECT regr_slope(y,x) yx,regr_slope(z,x) zx,
          avg(y) my,avg(x) mx,avg(z) mz, var_pop(y) vy FROM complete
          HAVING count(*)>3 AND var_pop(y)>0 AND var_pop(x)>0 AND var_pop(z)>0 AND abs(corr(x,z))<0.999999),
        residuals AS (SELECT (y-my)-yx*(x-mx) ry,(z-mz)-zx*(x-mx) rz FROM complete CROSS JOIN baseline),
        partial_fit AS (SELECT regr_slope(ry,rz) beta_z FROM residuals),
        fit AS (SELECT beta_z,yx-zx*beta_z AS beta_x,my-beta_x*mx-beta_z*mz AS constant_term,vy FROM partial_fit CROSS JOIN baseline)
        SELECT count(*) n,constant_term,beta_x,beta_z,1-avg((ry-beta_z*rz)^2)/vy AS r_squared,
          sqrt(sum((ry-beta_z*rz)^2)/(count(*)-3)) residual_standard_error
        FROM residuals CROSS JOIN fit GROUP BY constant_term,beta_x,beta_z,vy`);
      if (
        !result.rows.length ||
        result.rows[0].some((value) => value === null || !Number.isFinite(Number(value)))
      )
        throw new Error("Use four or more complete rows with variation and independent predictors.");
      return {
        text:
          "OLS with intercept. X = " +
          fields[1] +
          ", Z = " +
          fields[2] +
          ". Excluded " +
          (data.rowCount - Number(result.rows[0][0])) +
          " incomplete rows. Assumes linear effects and independent errors. Associations alone cannot establish causation.",
        result,
      };
    }
    case "Linear regression": {
      const result = await execute(`WITH pairs AS (SELECT ${a} y,${b} x FROM ${source})
        SELECT count(*) n,regr_slope(y,x) slope,regr_intercept(y,x) intercept,regr_r2(y,x) r_squared,
        covar_samp(x,y) covariance,corr(y,x) pearson_r FROM pairs WHERE x IS NOT NULL AND y IS NOT NULL
        HAVING count(*)>=3 AND min(x)<max(x) AND min(y)<max(y)`);
      if (!result.rows.length)
        throw new Error("Regression requires at least three complete pairs with variation in both fields.");
      return {
        text: "Ordinary least squares with intercept · complete pairs. Assumes a linear relationship and independent errors.",
        result,
      };
    }
    case "Totals by group":
    case "Pareto": {
      const pareto = method === "Pareto";
      const result =
        await execute(`WITH groups AS (SELECT ${b} category,sum(${a}) amount FROM ${source} GROUP BY 1 HAVING count(${a})>0)
        SELECT category,amount${pareto ? ",100*sum(amount) OVER (ORDER BY amount DESC,category ROWS UNBOUNDED PRECEDING)/nullif(sum(amount) OVER (),0) cumulative_pct,min(amount) OVER () minimum" : ""}
        FROM groups ORDER BY amount DESC,category LIMIT 500`);
      if (pareto) {
        if (!result.rows.length)
          throw new Error("No finite group values are available for Pareto analysis.");
        if (Number(result.rows[0][3]) < 0 || result.rows[0][2] == null)
          throw new Error("Pareto requires nonnegative totals and a positive sum.");
        result.columns.pop();
        result.rows.forEach((row) => row.pop());
      }
      return {
        text: "Top 500 groups by sum of finite values. Percentages use all groups.",
        result,
        chart: "bar",
      };
    }
    case "Customer RFM":
      return {
        text: "Recency in days from latest valid transaction, transaction row count and amount sum. Assumes one transaction per row and a shared currency. Top 500 by spend.",
        result: await execute(`WITH orders AS (SELECT ${b} customer,${c} d,${a} amount FROM ${source})
        SELECT customer,date_diff('day',max(d),max(max(d)) OVER ()) recency,count(*) frequency,sum(amount) monetary FROM orders WHERE customer IS NOT NULL AND d IS NOT NULL AND amount IS NOT NULL GROUP BY 1 ORDER BY monetary DESC,customer LIMIT 500`),
      };
    case "Cohort retention":
      return {
        text: "Monthly activity by first observed month. Retention uses distinct active customers divided by original cohort size. Only observed months shown, up to 500 rows.",
        result:
          await execute(`WITH activity AS (SELECT DISTINCT ${a} customer,date_trunc('month',${b}) m FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL),
        members AS (SELECT *,min(m) OVER (PARTITION BY customer) cohort FROM activity)
        SELECT cohort,date_diff('month',cohort,m) month_number,count(*) active_customers,100*count(*)/first_value(count(*)) OVER (PARTITION BY cohort ORDER BY m) retention_pct FROM members GROUP BY cohort,m ORDER BY cohort,m LIMIT 500`),
      };
    case "Market baskets": {
      const base = `SELECT DISTINCT ${a} basket,${b} product FROM ${source} WHERE ${a} IS NOT NULL AND ${b} IS NOT NULL`;
      const size = await execute(`SELECT max(n) FROM (SELECT count(*) n FROM (${base}) GROUP BY basket)`);
      if (Number(size.rows[0][0]) > 100 || data.rowCount > 100000)
        throw new Error("Use up to 100 products per order and 100,000 rows.");
      return {
        text: "Top 500 unordered product pairs by distinct orders containing both products.",
        result: await execute(
          `WITH items AS (${base}) SELECT l.product AS first_product,r.product AS second_product,count(*) orders FROM items l JOIN items r ON l.basket=r.basket AND l.product<r.product GROUP BY 1,2 ORDER BY 3 DESC,1,2 LIMIT 500`,
        ),
      };
    }
  }
  const period = method === "Quarterly growth" ? "quarter" : method === "Annual growth" ? "year" : "month";
  const series =
    await execute(`WITH totals AS (SELECT date_trunc('${period}',${b}) AS period_start,sum(${a}) amount FROM ${source} WHERE ${b} IS NOT NULL GROUP BY 1),
    changes AS (SELECT *,lag(amount) OVER w previous_amount,date_diff('${period}',lag(period_start) OVER w,period_start) gap,avg(amount) OVER (ORDER BY period_start ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) rolling FROM totals WINDOW w AS (ORDER BY period_start))
    SELECT period_start,amount,CASE WHEN gap=1 THEN 100*(amount-previous_amount)/nullif(abs(previous_amount),0) END growth_pct,rolling,gap FROM changes ORDER BY period_start LIMIT 501`);
  if (series.rows.length > 500 || !series.rows.length)
    throw new Error("Choose a date range with 1–500 periods.");
  if (method === "Seasonality") {
    if (series.rows.length < 24 || series.rows.some((row, i) => row[1] === null || (i > 0 && row[4] !== "1")))
      throw new Error("Use at least 24 consecutive complete months.");
    const result =
      await execute(`WITH months AS (SELECT date_trunc('month',${b}) m,sum(${a}) amount FROM ${source} WHERE ${b} IS NOT NULL GROUP BY 1)
      SELECT month(m) calendar_month,avg(amount) mean_total,count(*) years_observed FROM months GROUP BY 1 ORDER BY 1`);
    return {
      text: "Average monthly sums across years. Assumes full calendar months. Long-term trends may also influence seasonal differences.",
      result,
      chart: "line",
    };
  }
  if (method !== "Monthly forecast")
    return {
      text: "Calendar sums · growth omitted for missing or zero baselines. Rolling mean covers up to three observed periods. Boundary periods may be partial.",
      result: series,
      chart: "line",
    };
  if (series.rows.some((row, i) => row[1] == null || (i > 0 && row[4] !== "1")))
    throw new Error("Resolve missing months before forecasting.");
  const fit = forecast(series.rows.map((row) => Number(row[1])));
  const last = series.rows.at(-1)![0]!;
  const [year, month] = last.slice(0, 7).split("-").map(Number);
  const rows = fit.predictions.map((value, i) => [
    new Date(Date.UTC(year, month + i, 1)).toISOString().slice(0, 7),
    String(value),
  ]);
  const scores = fit.scores
    .map((s) => s.name + " MAE " + s.mae.toPrecision(5) + ", RMSE " + s.rmse.toPrecision(5))
    .join("\n");
  return {
    text:
      "Forecast of monthly sums · " +
      fit.best.name +
      ". Assumes complete calendar months. Selected by one-step MAE over " +
      fit.trials +
      " rolling origins. Point estimates only.\n" +
      scores,
    result: { columns: ["Future month", "Forecast"], rows },
    chart: "line",
  };
}
