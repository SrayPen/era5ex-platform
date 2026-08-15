"use client";

import { useMemo, useState } from "react";

type Frequency = "monthly" | "annual";
type Family = "all" | "single" | "compound";
type CodeTab = "python" | "r" | "curl";

type Availability = {
  available: boolean;
  collection_id: string;
  variable: string | null;
  variable_name?: string | null;
  file_id: string | null;
  definition_scope?: string | null;
  reason?: string;
};

type IndexLayer = {
  id: string;
  short_name?: string;
  title: string;
  display_name?: string;
  family: "single" | "compound";
  theme: string;
  event?: string | null;
  metric?: string | null;
  definition: string;
  definitions?: { annual?: string | null; monthly?: string | null };
  definition_class: string;
  units: string;
  recombines_to_annual_by: string;
  recombination?: string;
  baseline_period?: string;
  availability: { annual: Availability; monthly: Availability };
  caveats: string[];
};

type Collection = {
  id: string;
  frequency: string;
  available_layers: number;
  ready_files: number;
  ready_bytes: number;
  delivery?: {
    global_netcdf?: string;
    "20_degree_tiles"?: string;
  };
};

type FileAsset = {
  id: string;
  index_id?: string;
  layer_id?: string;
  frequency: string;
  filename?: string;
  basename?: string;
  bytes: number;
  status: string;
  published?: boolean;
  storage_key?: string;
  href?: string | null;
};

type Tile = {
  id: string;
  h?: number;
  v?: number;
  x?: number;
  y?: number;
  bbox: number[];
};

type ExplorerProps = {
  indices: IndexLayer[];
  collections: Collection[];
  files: FileAsset[];
  tiles: Tile[];
};

const METRIC_LABELS: Record<string, string> = {
  days: "Event days",
  count: "Event starts",
  dur_max: "Max duration",
  dur_min: "Min duration",
  dur_avg: "Mean duration",
};

const CLASS_LABELS: Record<string, string> = {
  monthly_standard: "Standard monthly statistic",
  monthly_extension: "Monthly extension",
  spell_days_monthly_additive: "Additive spell days",
  spell_length_within_month: "Within-month spell length",
  compound_event_days: "Compound event days",
  compound_event_count_monthly_extension: "Monthly event-start extension",
  compound_duration_within_month: "Within-month event duration",
};

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const rank = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** rank).toFixed(rank > 2 ? 2 : 1)} ${units[rank]}`;
}

function selectedPeriodFraction(
  frequency: Frequency,
  start: string,
  end: string,
) {
  if (frequency === "annual") {
    const first = Number(start);
    const last = Number(end);
    if (!first || !last || last < first) return 0;
    return Math.min((last - first + 1) / 76, 1);
  }

  const [startYear, startMonth] = start.split("-").map(Number);
  const [endYear, endMonth] = end.split("-").map(Number);
  const months = (endYear - startYear) * 12 + endMonth - startMonth + 1;
  return Math.max(0, Math.min(months / 912, 1));
}

function unionBbox(selected: string[], tiles: Tile[]) {
  const chosen = tiles.filter((tile) => selected.includes(tile.id));
  if (!chosen.length) return null;
  return [
    Math.min(...chosen.map((tile) => tile.bbox[0])),
    Math.min(...chosen.map((tile) => tile.bbox[1])),
    Math.max(...chosen.map((tile) => tile.bbox[2])),
    Math.max(...chosen.map((tile) => tile.bbox[3])),
  ];
}

function codeSafe(value: string) {
  return value.replaceAll("'", "\\'");
}

export function Explorer({ indices, collections, files, tiles }: ExplorerProps) {
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [family, setFamily] = useState<Family>("all");
  const [theme, setTheme] = useState("all");
  const [metric, setMetric] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedLayerId, setSelectedLayerId] = useState("TXx");
  const [selectedTiles, setSelectedTiles] = useState<string[]>([
    "h14v02",
    "h14v03",
  ]);
  const [monthlyStart, setMonthlyStart] = useState("1950-01");
  const [monthlyEnd, setMonthlyEnd] = useState("2025-12");
  const [annualStart, setAnnualStart] = useState("1950");
  const [annualEnd, setAnnualEnd] = useState("2025");
  const [codeTab, setCodeTab] = useState<CodeTab>("python");
  const [copied, setCopied] = useState(false);

  const filteredLayers = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return indices.filter((layer) => {
      if (!layer.availability[frequency]?.available) return false;
      if (family !== "all" && layer.family !== family) return false;
      if (theme !== "all" && layer.theme !== theme) return false;
      if (metric !== "all" && layer.metric !== metric) return false;
      if (
        normalizedQuery &&
        !`${layer.id} ${layer.title} ${layer.event ?? ""}`
          .toLowerCase()
          .includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [family, frequency, indices, metric, query, theme]);

  const availableLayers = useMemo(
    () => indices.filter((layer) => layer.availability[frequency]?.available),
    [frequency, indices],
  );

  const activeLayer =
    filteredLayers.find((layer) => layer.id === selectedLayerId) ??
    filteredLayers[0] ??
    availableLayers[0];

  const activeFile = files.find(
    (file) =>
      (file.index_id === activeLayer?.id || file.layer_id === activeLayer?.id) &&
      file.frequency === frequency,
  );
  const activeCollection = collections.find(
    (collection) => collection.frequency === frequency,
  );
  const start = frequency === "monthly" ? monthlyStart : annualStart;
  const end = frequency === "monthly" ? monthlyEnd : annualEnd;
  const bbox = unionBbox(selectedTiles, tiles);
  const timeFraction = selectedPeriodFraction(frequency, start, end);
  const estimatedSubsetBytes = activeFile
    ? activeFile.bytes * (selectedTiles.length / tiles.length) * timeFraction
    : 0;

  const bboxText = bbox ? bbox.join(", ") : "west, south, east, north";
  const rExtentText = bbox
    ? [bbox[0], bbox[2], bbox[1], bbox[3]].join(", ")
    : "xmin, xmax, ymin, ymax";
  const indexId = activeLayer?.id ?? "TXx";
  const storageKey = activeFile?.storage_key ?? `global/${frequency}/${indexId}.nc`;
  const definition =
    activeLayer?.definitions?.[frequency] ?? activeLayer?.definition ?? "";

  const snippets: Record<CodeTab, string> = {
    python: `from era5ex import Client

client = Client(
    catalog_url="./public/catalog",
    local_root="/path/to/ERA5-EX",
)
plan = client.plan_download(
    indices=["${indexId}"],
    frequency="${frequency}",
    bbox=[${bboxText}],
    start="${start}",
    end="${end}",
)
print(plan.file_count, plan.total_bytes, plan.remote_file_count)

# Works now against the validated local release.
data = client.open(plan)`,
    r: `library(jsonlite)
library(terra)

catalog <- fromJSON(
  "https://YOUR-ERA5EX-HOST/catalog/files.json"
)$files

asset <- subset(
  catalog,
  index_id == "${indexId}" & frequency == "${frequency}"
)
x <- rast(file.path("/path/to/ERA5-EX", asset$storage_key))
roi <- crop(x, ext(${rExtentText}))`,
    curl: `# The catalogue endpoint is live with the portal.
ERA5EX_HOST="https://YOUR-ERA5EX-HOST"
curl -L "$ERA5EX_HOST/catalog/files.json" \\
  -o era5ex-files.json

# Selected source object
# ${codeSafe(storageKey)}
# Public href is populated only after the data mirror is connected.`,
  };

  const toggleTile = (tileId: string) => {
    setSelectedTiles((current) =>
      current.includes(tileId)
        ? current.filter((id) => id !== tileId)
        : [...current, tileId],
    );
  };

  const copySnippet = async () => {
    await navigator.clipboard.writeText(snippets[codeTab]);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <section className="explorer-section" id="explorer" aria-labelledby="explorer-title">
      <div className="shell">
        <div className="section-kicker">
          <span>01</span>
          <span>Build a selection</span>
        </div>
        <div className="explorer-heading">
          <div>
            <h2 id="explorer-title">From definition to executable plan.</h2>
            <p>
              Filter a layer, mark 20° planning cells, then copy a reproducible
              recipe. The estimate reflects the requested subset; the source
              object size remains visible.
            </p>
          </div>
          <div className="collection-switch" aria-label="Temporal frequency">
            {(["monthly", "annual"] as Frequency[]).map((item) => (
              <button
                className={frequency === item ? "is-active" : ""}
                key={item}
                onClick={() => {
                  setFrequency(item);
                  setMetric("all");
                }}
                type="button"
              >
                <span>{item}</span>
                <small>
                  {collections.find((collection) => collection.frequency === item)
                    ?.available_layers ?? 0} layers
                </small>
              </button>
            ))}
          </div>
        </div>

        <div className="explorer-frame">
          <aside className="filter-panel" aria-label="Layer filters">
            <div className="panel-label">
              <span>Filters</span>
              <button
                type="button"
                onClick={() => {
                  setFamily("all");
                  setTheme("all");
                  setMetric("all");
                  setQuery("");
                }}
              >
                Reset
              </button>
            </div>

            <label className="control">
              <span>Find an index</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="TXx, drought, event days…"
              />
            </label>

            <fieldset className="choice-group">
              <legend>Family</legend>
              {(["all", "single", "compound"] as Family[]).map((item) => (
                <button
                  className={family === item ? "is-active" : ""}
                  key={item}
                  onClick={() => setFamily(item)}
                  type="button"
                >
                  {item === "all" ? "All" : item}
                </button>
              ))}
            </fieldset>

            <label className="control">
              <span>Theme</span>
              <select value={theme} onChange={(event) => setTheme(event.target.value)}>
                <option value="all">All themes</option>
                <option value="temperature">Temperature</option>
                <option value="precipitation">Precipitation</option>
                <option value="compound">Compound</option>
              </select>
            </label>

            <label className="control">
              <span>Metric</span>
              <select value={metric} onChange={(event) => setMetric(event.target.value)}>
                <option value="all">All metrics</option>
                {Object.entries(METRIC_LABELS).map(([value, label]) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>

            <label className="control layer-select">
              <span>Layer · {filteredLayers.length} match{filteredLayers.length === 1 ? "" : "es"}</span>
              <select
                value={activeLayer?.id ?? ""}
                onChange={(event) => setSelectedLayerId(event.target.value)}
                disabled={!filteredLayers.length}
              >
                {!filteredLayers.length && <option>No matching layer</option>}
                {filteredLayers.map((layer) => (
                  <option value={layer.id} key={layer.id}>
                    {layer.id} — {layer.title}
                  </option>
                ))}
              </select>
            </label>

            <div className="time-controls">
              <label className="control">
                <span>From</span>
                <input
                  type={frequency === "monthly" ? "month" : "number"}
                  min={frequency === "monthly" ? "1950-01" : 1950}
                  max={frequency === "monthly" ? "2025-12" : 2025}
                  value={start}
                  onChange={(event) =>
                    frequency === "monthly"
                      ? setMonthlyStart(event.target.value)
                      : setAnnualStart(event.target.value)
                  }
                />
              </label>
              <label className="control">
                <span>To</span>
                <input
                  type={frequency === "monthly" ? "month" : "number"}
                  min={frequency === "monthly" ? "1950-01" : 1950}
                  max={frequency === "monthly" ? "2025-12" : 2025}
                  value={end}
                  onChange={(event) =>
                    frequency === "monthly"
                      ? setMonthlyEnd(event.target.value)
                      : setAnnualEnd(event.target.value)
                  }
                />
              </label>
            </div>
          </aside>

          <div className="map-panel">
            <div className="panel-label map-label">
              <div>
                <span>Spatial plan</span>
                <small>20° × 20° · EPSG:4326</small>
              </div>
              <div className="map-actions">
                <button type="button" onClick={() => setSelectedTiles(tiles.map((tile) => tile.id))}>All</button>
                <button type="button" onClick={() => setSelectedTiles([])}>Clear</button>
              </div>
            </div>
            <div className="world-grid-wrap">
              <div className="latitude-labels" aria-hidden="true">
                <span>90°N</span><span>0°</span><span>90°S</span>
              </div>
              <div className="world-grid" role="group" aria-label="Select 20 degree planning cells">
                {tiles.map((tile) => {
                  const isSelected = selectedTiles.includes(tile.id);
                  return (
                    <button
                      className={isSelected ? "map-cell is-selected" : "map-cell"}
                      key={tile.id}
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${tile.id}: ${tile.bbox.join(", ")}`}
                      title={`${tile.id} · ${tile.bbox.join(", ")}`}
                      onClick={() => toggleTile(tile.id)}
                    >
                      {isSelected && <span>{tile.id}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="longitude-labels" aria-hidden="true">
                <span>180°W</span><span>0°</span><span>180°E</span>
              </div>
            </div>
            <div className="map-summary">
              <span><strong>{selectedTiles.length}</strong> / {tiles.length} cells</span>
              <span>{bbox ? `BBox ${bbox.join(" · ")}` : "No spatial cells selected"}</span>
            </div>
          </div>

          <aside className="plan-panel" aria-label="Selection plan">
            <div className="panel-label">
              <span>Selection</span>
              <span className="manifest-badge">manifest v1</span>
            </div>

            {activeLayer ? (
              <>
                <div className="layer-title">
                  <span className={`theme-chip theme-${activeLayer.theme}`}>{activeLayer.theme}</span>
                  <h3><code>{activeLayer.id}</code>{activeLayer.title}</h3>
                  <p>{definition}</p>
                </div>

                <dl className="metadata-list">
                  <div><dt>Units</dt><dd>{activeLayer.units}</dd></div>
                  <div><dt>Definition class</dt><dd>{CLASS_LABELS[activeLayer.definition_class] ?? activeLayer.definition_class}</dd></div>
                  <div><dt>Annual recombination</dt><dd>{activeLayer.recombines_to_annual_by === "none" ? "Not valid" : activeLayer.recombines_to_annual_by}</dd></div>
                  <div><dt>Variable</dt><dd><code>{activeLayer.availability[frequency].variable}</code></dd></div>
                </dl>

                {activeLayer.caveats.length > 0 && (
                  <div className="caveat">
                    <span>Read before use</span>
                    <p>{activeLayer.caveats[0]}</p>
                  </div>
                )}

                <div className="estimate-grid">
                  <div><span>Subset estimate</span><strong>{formatBytes(estimatedSubsetBytes)}</strong></div>
                  <div><span>Source object</span><strong>{formatBytes(activeFile?.bytes ?? 0)}</strong></div>
                </div>
                <p className="estimate-note">
                  Estimate scales the source NetCDF by selected time and grid cells.
                  It is not a transfer quote.
                </p>
              </>
            ) : (
              <div className="empty-state">No layer matches the current filters.</div>
            )}
          </aside>

          <div className="code-panel">
            <div className="code-tabs" role="tablist" aria-label="Access recipes">
              {(["python", "r", "curl"] as CodeTab[]).map((tab) => (
                <button
                  role="tab"
                  aria-selected={codeTab === tab}
                  className={codeTab === tab ? "is-active" : ""}
                  key={tab}
                  type="button"
                  onClick={() => setCodeTab(tab)}
                >
                  {tab === "r" ? "R" : tab === "curl" ? "cURL" : "Python"}
                </button>
              ))}
            </div>
            <pre><code>{snippets[codeTab]}</code></pre>
            <div className="code-foot">
              <span>
                {activeFile?.published
                  ? "Public source URL available"
                  : "Local access ready · public asset URL pending"}
              </span>
              <button type="button" onClick={copySnippet} disabled={!activeLayer || !bbox}>
                {copied ? "Copied" : "Copy recipe"}
              </button>
            </div>
          </div>
        </div>

        <div className="explorer-caption">
          <span>Collection: {activeCollection?.id}</span>
          <span>Source: {activeFile?.filename ?? activeFile?.basename ?? "—"}</span>
          <span>Status: {activeFile?.status ?? "—"}</span>
        </div>
      </div>
    </section>
  );
}
