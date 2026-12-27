export type SqlPreset = {
  id: string;
  title: string;
  tag: string;
  description: string;
  chartType?: "line" | "bar";
  sql: string;
};

export const SQL_PRESETS: SqlPreset[] = [
  {
    id: "txx-warming-trend",
    title: "Global TXx warming trend (1950–2025)",
    tag: "Annual · Temperature",
    description: "Mean, median, and peak annual maximum temperature across all land grid centres.",
    chartType: "line",
    sql: `SELECT
  year,
  ROUND(AVG(value), 2) AS mean_txx_c,
  ROUND(MEDIAN(value), 2) AS median_txx_c,
  ROUND(MAX(value), 2) AS max_txx_c,
  COUNT(*) AS land_centres
FROM annual
WHERE index_id = 'TXx'
GROUP BY year
ORDER BY year;`,
  },
  {
    id: "dry-hot-decades",
    title: "Compound dry-hot days by decade",
    tag: "Annual · Compound",
    description: "Decadal progression of compound dry-hot event days (dry_hot.days) since 1950.",
    chartType: "bar",
    sql: `SELECT
  CAST(CAST(FLOOR(year / 10) * 10 AS INTEGER) AS VARCHAR) || 's' AS decade,
  ROUND(AVG(value), 2) AS mean_days,
  ROUND(PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY value), 2) AS p90_days,
  ROUND(MAX(value), 1) AS max_days
FROM annual
WHERE index_id = 'dry_hot.days'
GROUP BY 1
ORDER BY 1;`,
  },
  {
    id: "warm-days-vs-nights",
    title: "Warm days (TX90p) vs warm nights (TN90p)",
    tag: "Annual · Comparison",
    description: "Compare annual percentage of warm days and warm nights from 1950 to 2025.",
    chartType: "line",
    sql: `SELECT
  year,
  ROUND(AVG(value) FILTER (WHERE index_id = 'TX90p'), 2) AS tx90p_pct,
  ROUND(AVG(value) FILTER (WHERE index_id = 'TN90p'), 2) AS tn90p_pct
FROM annual
WHERE index_id IN ('TX90p', 'TN90p')
GROUP BY year
ORDER BY year;`,
  },
  {
    id: "top-monthly-txx",
    title: "Top 20 hottest monthly TXx records",
    tag: "Monthly · Ranking",
    description: "Highest monthly TXx values joined with 20° planning-grid centre coordinates.",
    chartType: "bar",
    sql: `SELECT
  m.time,
  m.tile_id,
  t.lat_center,
  t.lon_center,
  ROUND(m.value, 2) AS txx_c
FROM monthly m
JOIN tiles t USING (tile_id)
WHERE m.index_id = 'TXx'
ORDER BY m.value DESC
LIMIT 20;`,
  },
  {
    id: "rx1day-latitude-bands",
    title: "Heavy rain (RX1day) by latitude band",
    tag: "Annual · Spatial",
    description: "Mean and extreme 1-day maximum precipitation across climate latitude zones.",
    chartType: "bar",
    sql: `SELECT
  CASE
    WHEN ABS(t.lat_center) < 23.5 THEN '1. Tropics (<23.5°)'
    WHEN ABS(t.lat_center) < 55.0 THEN '2. Mid-latitudes (23.5°–55°)'
    ELSE '3. High-latitudes (>=55°)'
  END AS latitude_band,
  COUNT(DISTINCT a.tile_id) AS land_tiles,
  ROUND(AVG(a.value), 2) AS mean_rx1day_mm,
  ROUND(MAX(a.value), 2) AS max_rx1day_mm
FROM annual a
JOIN tiles t USING (tile_id)
WHERE a.index_id = 'RX1day'
GROUP BY 1
ORDER BY 1;`,
  },
  {
    id: "compound-events-overview",
    title: "All 8 compound events (2015–2025 vs 1961–1990)",
    tag: "Annual · Compound",
    description: "Compare recent decade mean compound event days against the 1961–1990 baseline.",
    chartType: "bar",
    sql: `SELECT
  i.index_id,
  i.title,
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
GROUP BY i.index_id, i.title
ORDER BY delta_days DESC;`,
  },
  {
    id: "catalog-summary",
    title: "Catalog: 66 layers by family & recombination",
    tag: "Metadata · Catalog",
    description: "Inspect all 66 ERA5-EX layers, their themes, and valid annual recombination rules.",
    chartType: "bar",
    sql: `SELECT
  family,
  theme,
  recombines_to_annual_by,
  COUNT(*) AS layer_count,
  SUM(CASE WHEN annual_available THEN 1 ELSE 0 END) AS annual_layers,
  SUM(CASE WHEN monthly_available THEN 1 ELSE 0 END) AS monthly_layers
FROM indices
GROUP BY 1, 2, 3
ORDER BY family, layer_count DESC;`,
  },
];

export const TABLE_SCHEMAS = [
  {
    name: "monthly",
    description: "66 monthly extreme-climate layers (1950-01 to 2025-12) at land grid centres.",
    columns: [
      { name: "index_id", type: "VARCHAR" },
      { name: "tile_id", type: "VARCHAR" },
      { name: "year", type: "SMALLINT" },
      { name: "month", type: "TINYINT" },
      { name: "time", type: "VARCHAR" },
      { name: "value", type: "FLOAT" },
    ],
  },
  {
    name: "annual",
    description: "34 annual extreme-climate layers (1950 to 2025) at land grid centres.",
    columns: [
      { name: "index_id", type: "VARCHAR" },
      { name: "tile_id", type: "VARCHAR" },
      { name: "year", type: "SMALLINT" },
      { name: "value", type: "FLOAT" },
    ],
  },
  {
    name: "indices",
    description: "66 logical layers with units, family, theme, and recombination rules.",
    columns: [
      { name: "index_id", type: "VARCHAR" },
      { name: "title", type: "VARCHAR" },
      { name: "family", type: "VARCHAR" },
      { name: "theme", type: "VARCHAR" },
      { name: "event", type: "VARCHAR" },
      { name: "metric", type: "VARCHAR" },
      { name: "units", type: "VARCHAR" },
      { name: "recombines_to_annual_by", type: "VARCHAR" },
      { name: "annual_available", type: "BOOLEAN" },
      { name: "monthly_available", type: "BOOLEAN" },
    ],
  },
  {
    name: "tiles",
    description: "162 canonical 20° × 20° planning grid cells (h00v00 … h17v08).",
    columns: [
      { name: "tile_id", type: "VARCHAR" },
      { name: "h", type: "SMALLINT" },
      { name: "v", type: "SMALLINT" },
      { name: "lon_min", type: "FLOAT" },
      { name: "lat_min", type: "FLOAT" },
      { name: "lon_max", type: "FLOAT" },
      { name: "lat_max", type: "FLOAT" },
      { name: "lon_center", type: "FLOAT" },
      { name: "lat_center", type: "FLOAT" },
      { name: "is_land", type: "BOOLEAN" },
    ],
  },
] as const;

export function buildWorkspaceSql(params: {
  indexId: string;
  frequency: "monthly" | "annual";
  tiles: string[];
  start: string;
  end: string;
}): string {
  const { indexId, frequency, tiles, start, end } = params;
  const safeIndex = indexId.replace(/'/g, "''");
  const isAll = tiles.length >= 162;
  const tileFilter =
    !isAll && tiles.length > 0
      ? `\n  AND tile_id IN (${tiles.slice(0, 40).map((t) => `'${t.replace(/'/g, "''")}'`).join(", ")})`
      : "";
  const timeCol = frequency === "monthly" ? "time" : "year";
  const timeCond =
    frequency === "monthly"
      ? `time BETWEEN '${start.replace(/'/g, "''")}' AND '${end.replace(/'/g, "''")}'`
      : `year BETWEEN ${Number.parseInt(start, 10) || 1950} AND ${Number.parseInt(end, 10) || 2025}`;

  return `SELECT
  ${timeCol},
  ROUND(AVG(value), 3) AS mean_value,
  ROUND(MIN(value), 3) AS min_value,
  ROUND(MAX(value), 3) AS max_value,
  COUNT(DISTINCT tile_id) AS land_tiles
FROM ${frequency}
WHERE index_id = '${safeIndex}'
  AND ${timeCond}${tileFilter}
GROUP BY 1
ORDER BY 1;`;
}
