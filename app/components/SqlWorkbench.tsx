"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  initDuckDB,
  runReadOnlyQuery,
  subscribeDuckDBStatus,
  type DuckDBManifest,
  type DuckDBStatus,
  type QueryResult,
} from "../lib/duckdb";
import {
  buildWorkspaceSql,
  SQL_PRESETS,
  TABLE_SCHEMAS,
} from "../lib/duckdb-presets";
import { AgentWorkflowDemo } from "./AgentWorkflowDemo";

type WorkspaceSeed = {
  indexId: string;
  frequency: "monthly" | "annual";
  tiles: string[];
  start: string;
  end: string;
};

type SqlWorkbenchProps = {
  manifest: DuckDBManifest;
  initialPresetId?: string;
  workspaceSeed?: WorkspaceSeed;
};

const SERIES_COLORS = ["#006c72", "#d26546", "#d9a441", "#3e6b89"];

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1000 && Number.isInteger(value)) {
    return value.toLocaleString("en-US");
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function ResultChart({
  result,
  chartType,
  xCol,
  yCols,
}: {
  result: QueryResult;
  chartType: "line" | "bar";
  xCol: string;
  yCols: string[];
}) {
  if (!result.rows.length || !xCol || !yCols.length) return null;

  const plotRows = result.rows.slice(0, 1000);
  const allVals: number[] = [];
  for (const row of plotRows) {
    for (const col of yCols) {
      const v = row[col];
      if (typeof v === "number" && Number.isFinite(v)) allVals.push(v);
    }
  }
  if (!allVals.length) return null;

  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const minVal = chartType === "bar" ? Math.min(0, rawMin) : rawMin;
  const maxVal = rawMax === minVal ? minVal + 1 : rawMax;
  const range = maxVal - minVal;

  const width = 920;
  const height = 250;
  const padL = 78;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toY = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;

  const xLabels = plotRows.map((row) => String(row[xCol] ?? ""));
  const tickIndices =
    plotRows.length <= 6
      ? plotRows.map((_, i) => i)
      : [
          0,
          Math.floor((plotRows.length - 1) * 0.25),
          Math.floor((plotRows.length - 1) * 0.5),
          Math.floor((plotRows.length - 1) * 0.75),
          plotRows.length - 1,
        ];

  return (
    <div className="duckdb-chart-box">
      <div className="duckdb-chart-legend">
        {yCols.map((col, idx) => (
          <span key={col} className="duckdb-legend-item">
            <i style={{ background: SERIES_COLORS[idx % SERIES_COLORS.length] }} />
            <code>{col}</code>
          </span>
        ))}
        {result.rows.length > plotRows.length && (
          <span className="duckdb-legend-note">
            Showing first {plotRows.length} rows
          </span>
        )}
      </div>
      <svg
        className="duckdb-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Query chart of ${yCols.join(", ")} by ${xCol}`}
      >
        {[0, 1, 2, 3, 4].map((step) => {
          const y = padT + (step * plotH) / 4;
          const val = maxVal - (step * range) / 4;
          return (
            <g key={step}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="#76818333"
                strokeDasharray="3 5"
              />
              <text x={padL - 10} y={y + 4} textAnchor="end" className="duckdb-axis-label">
                {formatNumber(val)}
              </text>
            </g>
          );
        })}

        {chartType === "line" ? (
          yCols.map((col, sIdx) => {
            let pen = false;
            const path = plotRows
              .map((row, i) => {
                const v = row[col];
                if (typeof v !== "number" || !Number.isFinite(v)) {
                  pen = false;
                  return "";
                }
                const x =
                  padL + (i / Math.max(1, plotRows.length - 1)) * plotW;
                const y = toY(v);
                const cmd = `${pen ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
                pen = true;
                return cmd;
              })
              .join(" ");
            return (
              <path
                key={col}
                d={path}
                fill="none"
                stroke={SERIES_COLORS[sIdx % SERIES_COLORS.length]}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            );
          })
        ) : (
          plotRows.slice(0, 40).map((row, i, arr) => {
            const groupW = plotW / Math.max(1, arr.length);
            const barW = Math.max(3, (groupW * 0.76) / yCols.length);
            const groupStart = padL + i * groupW + groupW * 0.12;
            const zeroY = toY(0);
            return (
              <g key={i}>
                {yCols.map((col, sIdx) => {
                  const v = row[col];
                  if (typeof v !== "number" || !Number.isFinite(v)) return null;
                  const y = toY(v);
                  const rectY = Math.min(y, zeroY);
                  const rectH = Math.max(1, Math.abs(zeroY - y));
                  return (
                    <rect
                      key={col}
                      x={groupStart + sIdx * barW}
                      y={rectY}
                      width={Math.max(2, barW - 1)}
                      height={rectH}
                      fill={SERIES_COLORS[sIdx % SERIES_COLORS.length]}
                      opacity="0.88"
                    >
                      <title>{`${xLabels[i]} · ${col}: ${formatNumber(v)}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          })
        )}

        {tickIndices.map((idx) => {
          const count = chartType === "bar" ? Math.min(plotRows.length, 40) : plotRows.length;
          if (idx >= count) return null;
          const x =
            chartType === "bar"
              ? padL + ((idx + 0.5) / Math.max(1, count)) * plotW
              : padL + (idx / Math.max(1, count - 1)) * plotW;
          const label = xLabels[idx].length > 18 ? `${xLabels[idx].slice(0, 17)}…` : xLabels[idx];
          return (
            <text
              key={idx}
              x={x}
              y={height - 14}
              textAnchor={idx === 0 ? "start" : idx === count - 1 ? "end" : "middle"}
              className="duckdb-axis-label"
            >
              {label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function SqlWorkbench({
  manifest,
  initialPresetId,
  workspaceSeed,
}: SqlWorkbenchProps) {
  const defaultPreset =
    SQL_PRESETS.find((p) => p.id === initialPresetId) ?? SQL_PRESETS[0];

  const [sql, setSql] = useState<string>(() =>
    workspaceSeed ? buildWorkspaceSql(workspaceSeed) : defaultPreset.sql,
  );
  const [activePresetId, setActivePresetId] = useState<string>(
    workspaceSeed ? "workspace-custom" : defaultPreset.id,
  );
  const [chartType, setChartType] = useState<"line" | "bar">(
    workspaceSeed ? "line" : (defaultPreset.chartType ?? "line"),
  );
  const [status, setStatus] = useState<DuckDBStatus>("idle");
  const [engineError, setEngineError] = useState("");
  const [running, setRunning] = useState(false);
  const [queryError, setQueryError] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [selectedXCol, setSelectedXCol] = useState<string>("");
  const [selectedYCols, setSelectedYCols] = useState<string[]>([]);
  const editorSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeDuckDBStatus((nextStatus, nextErr) => {
      setStatus(nextStatus);
      setEngineError(nextErr);
    });
  }, []);

  const execute = useCallback(async (sqlToRun: string) => {
    setRunning(true);
    setQueryError("");
    try {
      const res = await runReadOnlyQuery(sqlToRun, { maxRows: 2000 });
      setResult(res);
      const firstCol = res.columns[0]?.name ?? "";
      const numericCols = res.columns
        .filter((c, i) => c.isNumeric && (i > 0 || res.columns.length === 1))
        .map((c) => c.name);
      setSelectedXCol(firstCol);
      setSelectedYCols(numericCols.slice(0, 3));
    } catch (err) {
      setResult(null);
      setQueryError(err instanceof Error ? err.message : "Query execution failed.");
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let initialSql = workspaceSeed
      ? buildWorkspaceSql(workspaceSeed)
      : defaultPreset.sql;

    // On static GitHub Pages export, hydrate ?preset= or ?index=&frequency= from window.location.search
    if (!workspaceSeed && !initialPresetId && typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const urlPreset = sp.get("preset");
      const urlIndex = sp.get("index");
      const urlFreq = sp.get("frequency");
      if (urlIndex && (urlFreq === "monthly" || urlFreq === "annual")) {
        const tiles = (sp.get("tiles") ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter((t) => /^h\d\dv\d\d$/.test(t));
        initialSql = buildWorkspaceSql({
          indexId: urlIndex,
          frequency: urlFreq,
          tiles,
          start: sp.get("start") ?? (urlFreq === "monthly" ? "1950-01" : "1950"),
          end: sp.get("end") ?? (urlFreq === "monthly" ? "2025-12" : "2025"),
        });
        queueMicrotask(() => {
          if (active) {
            setActivePresetId("workspace-custom");
            setSql(initialSql);
            setChartType("line");
          }
        });
      } else if (urlPreset) {
        const found = SQL_PRESETS.find((p) => p.id === urlPreset);
        if (found) {
          initialSql = found.sql;
          queueMicrotask(() => {
            if (active) {
              setActivePresetId(found.id);
              setSql(found.sql);
              setChartType(found.chartType ?? "line");
            }
          });
        }
      }
    }

    initDuckDB()
      .then(() => {
        if (active) {
          void execute(initialSql);
        }
      })
      .catch(() => {
        // Error state is surfaced via subscribeDuckDBStatus
      });
    return () => {
      active = false;
    };
  }, [defaultPreset.sql, execute, initialPresetId, workspaceSeed]);

  const numericColumns = useMemo(
    () => result?.columns.filter((c) => c.isNumeric).map((c) => c.name) ?? [],
    [result],
  );

  const totalBytes =
    manifest.tables.indices.bytes +
    manifest.tables.tiles.bytes +
    manifest.tables.annual.bytes +
    manifest.tables.monthly.bytes;

  const statusLabel =
    status === "ready"
      ? "DuckDB-Wasm ready (offline)"
      : status === "loading-engine"
        ? "Initializing WASM engine…"
        : status === "loading-data"
          ? `Loading Parquet tables (${formatBytes(totalBytes)})…`
          : status === "error"
            ? "Engine error"
            : "Starting…";

  return (
    <section className="duckdb-section" aria-labelledby="duckdb-title">
      <div className="shell">
        <div className="section-kicker">
          <span>02</span>
          <span>Browser SQL Lab</span>
        </div>

        <div className="duckdb-heading">
          <div>
            <h1 id="duckdb-title">Query ERA5-EX directly in your browser.</h1>
            <p>
              Powered by self-hosted DuckDB-Wasm over compressed Parquet views of
              all 66 monthly and 34 annual extreme-climate layers (1950–2025) at
              the 162 canonical 20° grid centres. Everything runs locally in your
              browser; read-only mode is enforced and exports are disabled.
            </p>
          </div>
          <div className={`duckdb-status-pill is-${status}`} role="status">
            <span className="duckdb-status-dot" aria-hidden="true" />
            <span>{statusLabel}</span>
          </div>
        </div>

        <AgentWorkflowDemo
          onLoadSql={(nextSql, nextChartType) => {
            setActivePresetId("custom");
            setSql(nextSql);
            setChartType(nextChartType);
            void execute(nextSql);
            editorSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />

        <div className="duckdb-layout" ref={editorSectionRef}>
          <aside className="duckdb-sidebar" aria-label="Registered tables and presets">
            <div className="duckdb-panel">
              <div className="panel-label">
                <span>Parquet Views</span>
                <span>{formatBytes(totalBytes)}</span>
              </div>
              <div className="duckdb-schema-list">
                {TABLE_SCHEMAS.map((table) => {
                  const stats = manifest.tables[table.name];
                  return (
                    <details
                      key={table.name}
                      className="duckdb-schema-item"
                      open={table.name === "annual" || table.name === "monthly"}
                    >
                      <summary>
                        <code>{table.name}</code>
                        <small>{stats.rows.toLocaleString("en-US")} rows</small>
                      </summary>
                      <p>{table.description}</p>
                      <ul className="duckdb-col-list">
                        {table.columns.map((col) => (
                          <li key={col.name}>
                            <button
                              type="button"
                              title={`Insert ${col.name}`}
                              onClick={() =>
                                setSql((prev) => `${prev}${prev.endsWith(" ") ? "" : " "}${col.name}`)
                              }
                            >
                              <code>{col.name}</code>
                              <span>{col.type}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  );
                })}
              </div>
            </div>

            <div className="duckdb-panel">
              <div className="panel-label">
                <span>Climate Presets</span>
                <span>{SQL_PRESETS.length} queries</span>
              </div>
              <div className="duckdb-preset-list">
                {SQL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`duckdb-preset-btn${activePresetId === preset.id ? " is-active" : ""}`}
                    onClick={() => {
                      setActivePresetId(preset.id);
                      setSql(preset.sql);
                      setChartType(preset.chartType ?? "line");
                      void execute(preset.sql);
                    }}
                  >
                    <span className="duckdb-preset-tag">{preset.tag}</span>
                    <strong>{preset.title}</strong>
                    <small>{preset.description}</small>
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <div className="duckdb-main">
            <div className="duckdb-editor-panel">
              <div className="panel-label">
                <span>SQL Editor (Read-only)</span>
                <span className="duckdb-shortcut">Ctrl + Enter to run</span>
              </div>
              <textarea
                className="duckdb-textarea"
                aria-label="Read-only SQL query editor"
                spellCheck={false}
                value={sql}
                onChange={(event) => {
                  setSql(event.target.value);
                  setActivePresetId("custom");
                }}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    void execute(sql);
                  }
                }}
              />
              <div className="duckdb-editor-actions">
                <button
                  type="button"
                  className="duckdb-run-btn"
                  disabled={running || status === "loading-engine" || status === "loading-data"}
                  onClick={() => void execute(sql)}
                >
                  {running ? "Running query…" : "Run SQL"}
                </button>
                <span className="duckdb-guard-note">
                  SELECT / WITH / DESCRIBE / SUMMARIZE only · point samples at 20° grid centres · exports disabled
                </span>
              </div>
            </div>

            {engineError && (
              <div className="duckdb-error" role="alert">
                <strong>DuckDB-Wasm error:</strong> {engineError}
              </div>
            )}

            {queryError && (
              <div className="duckdb-error" role="alert">
                <strong>Query rejected or failed:</strong> {queryError}
              </div>
            )}

            {result && (
              <div className="duckdb-results-panel">
                <div className="duckdb-results-bar">
                  <div className="duckdb-results-meta">
                    <strong>{result.rowCount.toLocaleString("en-US")}</strong> rows
                    {result.truncated && ` (showing first ${result.rows.length.toLocaleString("en-US")})`}
                    <span>· {result.elapsedMs.toFixed(1)} ms</span>
                    <span>· {result.columns.length} cols</span>
                  </div>

                  {numericColumns.length > 0 && result.rows.length > 1 && (
                    <div className="duckdb-chart-controls">
                      <label>
                        <span>X</span>
                        <select
                          value={selectedXCol}
                          onChange={(e) => setSelectedXCol(e.target.value)}
                        >
                          {result.columns.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Y</span>
                        <select
                          value={selectedYCols[0] ?? ""}
                          onChange={(e) => setSelectedYCols(e.target.value ? [e.target.value] : [])}
                        >
                          {numericColumns.map((col) => (
                            <option key={col} value={col}>
                              {col}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="duckdb-chart-toggle">
                        <button
                          type="button"
                          className={chartType === "line" ? "is-active" : ""}
                          onClick={() => setChartType("line")}
                        >
                          Line
                        </button>
                        <button
                          type="button"
                          className={chartType === "bar" ? "is-active" : ""}
                          onClick={() => setChartType("bar")}
                        >
                          Bar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {selectedXCol && selectedYCols.length > 0 && result.rows.length > 1 && (
                  <ResultChart
                    result={result}
                    chartType={chartType}
                    xCol={selectedXCol}
                    yCols={selectedYCols}
                  />
                )}

                <div className="duckdb-table-wrap">
                  <table className="duckdb-table">
                    <thead>
                      <tr>
                        {result.columns.map((col) => (
                          <th key={col.name}>
                            <span>{col.name}</span>
                            <small>{col.type}</small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.length === 0 ? (
                        <tr>
                          <td colSpan={Math.max(1, result.columns.length)} className="duckdb-empty-cell">
                            Query returned 0 rows.
                          </td>
                        </tr>
                      ) : (
                        result.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {result.columns.map((col) => {
                              const val = row[col.name];
                              return (
                                <td key={col.name} className={col.isNumeric ? "is-num" : ""}>
                                  {val === null ? (
                                    <span className="duckdb-null">NULL</span>
                                  ) : typeof val === "number" ? (
                                    formatNumber(val)
                                  ) : typeof val === "boolean" ? (
                                    val ? "true" : "false"
                                  ) : (
                                    val
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
