import type { QueryResult } from "./duckdb";

export type AgentMetricCard = {
  label: string;
  value: string;
  detail?: string;
};

export type AgentScenario = {
  id: string;
  buttonLabel: string;
  tag: string;
  question: string;
  planSteps: string[];
  sql: string;
  chartType: "line" | "bar";
  xCol: string;
  yCols: string[];
  summarize: (result: QueryResult) => {
    metrics: AgentMetricCard[];
    takeaway: string;
  };
};

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function fmtSigned(val: number, unit: string, digits = 2): string {
  const sign = val >= 0 ? "+" : "";
  return `${sign}${val.toFixed(digits)} ${unit}`.trim();
}

export const AGENT_SCENARIOS: AgentScenario[] = [
  {
    id: "txx-warming",
    buttonLabel: "Warming of TXx",
    tag: "Temperature · 1950–2025",
    question:
      "How much has the annual maximum temperature (TXx) warmed across global land grid centres since 1950?",
    planSteps: [
      "Inspect view `annual` (34 layers, 1950–2025) and filter `index_id = 'TXx'` (°C).",
      "Aggregate yearly mean, median, and peak values across all valid land grid centres.",
      "Compare the 1950–1959 decade against 2016–2025 and identify the warmest year on record.",
    ],
    sql: `SELECT
  year,
  ROUND(AVG(value), 2) AS mean_txx_c,
  ROUND(MEDIAN(value), 2) AS median_txx_c,
  ROUND(MAX(value), 2) AS peak_txx_c,
  COUNT(*) AS land_centres
FROM annual
WHERE index_id = 'TXx'
GROUP BY year
ORDER BY year;`,
    chartType: "line",
    xCol: "year",
    yCols: ["mean_txx_c", "median_txx_c"],
    summarize: (result) => {
      const rows = result.rows;
      const early = rows
        .filter((r) => (num(r.year) ?? 0) >= 1950 && (num(r.year) ?? 0) <= 1959)
        .map((r) => num(r.mean_txx_c))
        .filter((v): v is number => v !== null);
      const recent = rows
        .filter((r) => (num(r.year) ?? 0) >= 2016 && (num(r.year) ?? 0) <= 2025)
        .map((r) => num(r.mean_txx_c))
        .filter((v): v is number => v !== null);
      const earlyMean = early.length
        ? early.reduce((a, b) => a + b, 0) / early.length
        : 0;
      const recentMean = recent.length
        ? recent.reduce((a, b) => a + b, 0) / recent.length
        : 0;
      const delta = recentMean - earlyMean;
      const warmest = rows.reduce(
        (best, r) =>
          (num(r.mean_txx_c) ?? -999) > (num(best.mean_txx_c) ?? -999) ? r : best,
        rows[0] ?? {},
      );
      return {
        metrics: [
          { label: "1950–1959 mean", value: `${earlyMean.toFixed(2)} °C` },
          { label: "2016–2025 mean", value: `${recentMean.toFixed(2)} °C` },
          {
            label: "Observed warming",
            value: fmtSigned(delta, "°C"),
            detail: "2016–2025 vs 1950s",
          },
          {
            label: "Warmest year",
            value: `${warmest.year ?? "—"} (${num(warmest.mean_txx_c)?.toFixed(2) ?? "—"} °C)`,
          },
        ],
        takeaway: `Across valid land planning-grid centres, annual TXx rose from ${earlyMean.toFixed(2)} °C in the 1950s to ${recentMean.toFixed(2)} °C in 2016–2025 (${fmtSigned(delta, "°C")}), peaking in ${warmest.year ?? "—"} at ${num(warmest.mean_txx_c)?.toFixed(2) ?? "—"} °C.`,
      };
    },
  },
  {
    id: "dry-hot-surge",
    buttonLabel: "Compound Dry-Hot",
    tag: "Compound · Decades",
    question:
      "Are compound dry-hot event days (dry_hot.days) accelerating in recent decades?",
    planSteps: [
      "Query `annual` for `index_id = 'dry_hot.days'` (land-masked via TXx).",
      "Group observations into 10-year bins from the 1950s to the 2020s.",
      "Compute decadal mean, 90th percentile (p90), and maximum annual event days.",
    ],
    sql: `SELECT
  CAST(CAST(FLOOR(year / 10) * 10 AS INTEGER) AS VARCHAR) || 's' AS decade,
  ROUND(AVG(value), 2) AS mean_days,
  ROUND(PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY value), 2) AS p90_days,
  ROUND(MAX(value), 1) AS max_days
FROM annual
WHERE index_id = 'dry_hot.days'
GROUP BY 1
ORDER BY 1;`,
    chartType: "bar",
    xCol: "decade",
    yCols: ["mean_days", "p90_days"],
    summarize: (result) => {
      const first = result.rows[0] ?? {};
      const last = result.rows.at(-1) ?? {};
      const d1 = num(first.mean_days) ?? 0;
      const d2 = num(last.mean_days) ?? 0;
      const ratio = d1 > 0 ? d2 / d1 : 0;
      return {
        metrics: [
          {
            label: `${first.decade ?? "1950s"} mean`,
            value: `${d1.toFixed(2)} days`,
          },
          {
            label: `${last.decade ?? "2020s"} mean`,
            value: `${d2.toFixed(2)} days`,
          },
          {
            label: "Change",
            value: fmtSigned(d2 - d1, "days"),
            detail: ratio > 0 ? `${ratio.toFixed(2)}× of 1950s level` : undefined,
          },
          {
            label: `${last.decade ?? "2020s"} p90`,
            value: `${num(last.p90_days)?.toFixed(1) ?? "—"} days`,
          },
        ],
        takeaway: `Mean annual compound dry-hot days increased from ${d1.toFixed(2)} days in the ${first.decade ?? "1950s"} to ${d2.toFixed(2)} days in the ${last.decade ?? "2020s"} (${fmtSigned(d2 - d1, "days")}, ${ratio.toFixed(2)}×), with the 90th percentile reaching ${num(last.p90_days)?.toFixed(1) ?? "—"} days.`,
      };
    },
  },
  {
    id: "days-vs-nights",
    buttonLabel: "Warm Days vs Nights",
    tag: "TX90p vs TN90p",
    question:
      "Are warm nights (TN90p) increasing faster than warm days (TX90p) over 1950–2025?",
    planSteps: [
      "Filter `annual` for both `TX90p` (warm days, %) and `TN90p` (warm nights, %).",
      "Pivot yearly land-centre averages side by side from 1950 to 2025.",
      "Measure the 2016–2025 shift relative to the 1961–1990 baseline (~10%).",
    ],
    sql: `SELECT
  year,
  ROUND(AVG(value) FILTER (WHERE index_id = 'TX90p'), 2) AS tx90p_pct,
  ROUND(AVG(value) FILTER (WHERE index_id = 'TN90p'), 2) AS tn90p_pct
FROM annual
WHERE index_id IN ('TX90p', 'TN90p')
GROUP BY year
ORDER BY year;`,
    chartType: "line",
    xCol: "year",
    yCols: ["tx90p_pct", "tn90p_pct"],
    summarize: (result) => {
      const recent = result.rows.filter(
        (r) => (num(r.year) ?? 0) >= 2016 && (num(r.year) ?? 0) <= 2025,
      );
      const base = result.rows.filter(
        (r) => (num(r.year) ?? 0) >= 1961 && (num(r.year) ?? 0) <= 1990,
      );
      const avg = (arr: typeof result.rows, key: string) => {
        const vals = arr
          .map((r) => num(r[key]))
          .filter((v): v is number => v !== null);
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      };
      const txRecent = avg(recent, "tx90p_pct");
      const tnRecent = avg(recent, "tn90p_pct");
      const txBase = avg(base, "tx90p_pct");
      const tnBase = avg(base, "tn90p_pct");
      const gap = tnRecent - txRecent;
      return {
        metrics: [
          {
            label: "TX90p (2016–2025)",
            value: `${txRecent.toFixed(1)}%`,
            detail: `${fmtSigned(txRecent - txBase, "pp", 1)} vs 1961–1990`,
          },
          {
            label: "TN90p (2016–2025)",
            value: `${tnRecent.toFixed(1)}%`,
            detail: `${fmtSigned(tnRecent - tnBase, "pp", 1)} vs 1961–1990`,
          },
          {
            label: "Night–Day gap",
            value: fmtSigned(gap, "pp", 1),
            detail: "TN90p minus TX90p",
          },
          {
            label: "Baseline (1961–1990)",
            value: `${txBase.toFixed(1)}% / ${tnBase.toFixed(1)}%`,
          },
        ],
        takeaway: `In 2016–2025, warm nights (TN90p) averaged ${tnRecent.toFixed(1)}% vs ${txRecent.toFixed(1)}% for warm days (TX90p) — a ${Math.abs(gap).toFixed(1)} percentage-point ${gap >= 0 ? "faster rise in warm nights" : "faster rise in warm days"} above the 1961–1990 baseline.`,
      };
    },
  },
  {
    id: "rx1day-latitudes",
    buttonLabel: "Heavy Rain by Latitude",
    tag: "Precipitation · Spatial",
    question:
      "How does extreme 1-day precipitation (RX1day) differ across tropical, mid-latitude, and high-latitude zones?",
    planSteps: [
      "Join `annual` (`RX1day`, mm) with `tiles` (`lat_center`) on `tile_id`.",
      "Classify land grid centres into Tropics (<23.5°), Mid-latitudes (23.5°–55°), and High-latitudes (>=55°).",
      "Compute mean, 90th percentile, and maximum annual RX1day per latitude band.",
    ],
    sql: `SELECT
  CASE
    WHEN ABS(t.lat_center) < 23.5 THEN 'Tropics (<23.5°)'
    WHEN ABS(t.lat_center) < 55.0 THEN 'Mid-latitudes'
    ELSE 'High-latitudes'
  END AS latitude_band,
  COUNT(DISTINCT a.tile_id) AS land_tiles,
  ROUND(AVG(a.value), 1) AS mean_rx1day_mm,
  ROUND(MAX(a.value), 1) AS max_rx1day_mm
FROM annual a
JOIN tiles t USING (tile_id)
WHERE a.index_id = 'RX1day'
GROUP BY 1
ORDER BY mean_rx1day_mm DESC;`,
    chartType: "bar",
    xCol: "latitude_band",
    yCols: ["mean_rx1day_mm"],
    summarize: (result) => {
      const top = result.rows[0] ?? {};
      const low = result.rows.at(-1) ?? {};
      const topMean = num(top.mean_rx1day_mm) ?? 0;
      const lowMean = num(low.mean_rx1day_mm) ?? 0;
      const ratio = lowMean > 0 ? topMean / lowMean : 0;
      return {
        metrics: [
          {
            label: `Highest (${top.latitude_band ?? "—"})`,
            value: `${topMean.toFixed(1)} mm`,
            detail: `${top.land_tiles ?? "—"} land centres`,
          },
          {
            label: `Lowest (${low.latitude_band ?? "—"})`,
            value: `${lowMean.toFixed(1)} mm`,
            detail: `${low.land_tiles ?? "—"} land centres`,
          },
          {
            label: "Peak RX1day",
            value: `${num(top.max_rx1day_mm)?.toFixed(1) ?? "—"} mm`,
          },
          {
            label: "Gradient ratio",
            value: `${ratio.toFixed(2)}×`,
            detail: "Highest vs lowest band",
          },
        ],
        takeaway: `${top.latitude_band ?? "The tropics"} records the heaviest 1-day extremes at ${topMean.toFixed(1)} mm/year on average (peak ${num(top.max_rx1day_mm)?.toFixed(1) ?? "—"} mm), ${ratio.toFixed(2)}× higher than ${low.latitude_band ?? "high latitudes"} (${lowMean.toFixed(1)} mm).`,
      };
    },
  },
  {
    id: "compound-ranking",
    buttonLabel: "8 Compound Events",
    tag: "Compound · Baseline Shift",
    question:
      "Which of the 8 compound climate event types increased the most in 2015–2025 compared to 1961–1990?",
    planSteps: [
      "Join `annual` with `indices` and select all 8 compound event `days` layers.",
      "Compute mean annual event days for 1961–1990 vs 2015–2025 per event type.",
      "Rank all 8 compound events by their observed delta (days/year).",
    ],
    sql: `SELECT
  i.event AS compound_event,
  ROUND(AVG(a.value) FILTER (WHERE a.year BETWEEN 1961 AND 1990), 2) AS baseline_61_90,
  ROUND(AVG(a.value) FILTER (WHERE a.year BETWEEN 2015 AND 2025), 2) AS recent_15_25,
  ROUND(
    AVG(a.value) FILTER (WHERE a.year BETWEEN 2015 AND 2025) -
    AVG(a.value) FILTER (WHERE a.year BETWEEN 1961 AND 1990),
    2
  ) AS delta_days
FROM annual a
JOIN indices i USING (index_id)
WHERE i.family = 'compound' AND i.metric = 'days'
GROUP BY i.event
ORDER BY delta_days DESC;`,
    chartType: "bar",
    xCol: "compound_event",
    yCols: ["delta_days"],
    summarize: (result) => {
      const top = result.rows[0] ?? {};
      const bottom = result.rows.at(-1) ?? {};
      const incCount = result.rows.filter((r) => (num(r.delta_days) ?? 0) > 0).length;
      return {
        metrics: [
          {
            label: "Largest increase",
            value: String(top.compound_event ?? "—"),
            detail: fmtSigned(num(top.delta_days) ?? 0, "days/yr"),
          },
          {
            label: "Largest decrease",
            value: String(bottom.compound_event ?? "—"),
            detail: fmtSigned(num(bottom.delta_days) ?? 0, "days/yr"),
          },
          {
            label: "Rising / Falling",
            value: `${incCount} / ${result.rows.length - incCount}`,
            detail: "out of 8 compound types",
          },
          {
            label: "Top recent mean",
            value: `${num(top.recent_15_25)?.toFixed(1) ?? "—"} days/yr`,
          },
        ],
        takeaway: `Relative to 1961–1990, \`${top.compound_event ?? "—"}\` surged the most (${fmtSigned(num(top.delta_days) ?? 0, "days/yr")}, reaching ${num(top.recent_15_25)?.toFixed(1) ?? "—"} days/yr), whereas cold-linked \`${bottom.compound_event ?? "—"}\` declined by ${fmtSigned(num(bottom.delta_days) ?? 0, "days/yr")}.`,
      };
    },
  },
];
