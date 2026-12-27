"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  queryWorkspaceAggregate,
  subscribeDuckDBStatus,
  type DuckDBStatus,
  type WorkspaceAggregateStats,
} from "../lib/duckdb";
import { AnimatedMetricValue } from "./MotionPrimitives";

type WorkspaceAnalyticsProps = {
  indexId?: string;
  units?: string;
  frequency: "monthly" | "annual";
  tiles: string[];
  start: string;
  end: string;
};

function fmt(val: number | null, units?: string): string {
  if (val === null || !Number.isFinite(val)) return "—";
  const text = Math.abs(val) >= 100 ? val.toFixed(1) : val.toFixed(2);
  return units ? `${text} ${units}` : text;
}

export function WorkspaceAnalytics({
  indexId,
  units,
  frequency,
  tiles,
  start,
  end,
}: WorkspaceAnalyticsProps) {
  const [status, setStatus] = useState<DuckDBStatus>("idle");
  const [resultState, setResultState] = useState<{
    key: string;
    stats: WorkspaceAggregateStats | null;
    error: string;
  }>({ key: "", stats: null, error: "" });

  useEffect(() => {
    return subscribeDuckDBStatus((next) => setStatus(next));
  }, []);

  const tilesKey = useMemo(() => tiles.join(","), [tiles]);
  const queryKey = indexId && tiles.length ? `${indexId}|${frequency}|${start}|${end}|${tilesKey}` : "";

  useEffect(() => {
    if (!indexId || !tiles.length) return;
    let cancelled = false;
    queryWorkspaceAggregate({ indexId, frequency, tiles, start, end })
      .then((res) => {
        if (!cancelled) {
          setResultState({ key: queryKey, stats: res, error: "" });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setResultState({
            key: queryKey,
            stats: null,
            error: err instanceof Error ? err.message : "DuckDB-Wasm query failed.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [end, frequency, indexId, queryKey, start, tiles]);

  const stats = queryKey && resultState.key === queryKey ? resultState.stats : null;
  const error = queryKey && resultState.key === queryKey ? resultState.error : "";
  const loading = Boolean(queryKey) && resultState.key !== queryKey;

  const sqlLabHref = useMemo(() => {
    if (!indexId) return "/query";
    const params = new URLSearchParams({
      index: indexId,
      frequency,
      start,
      end,
    });
    if (tiles.length > 0 && tiles.length < 162) {
      params.set("tiles", tiles.slice(0, 40).join(","));
    }
    return `/query?${params.toString()}`;
  }, [end, frequency, indexId, start, tiles]);

  const chartGeometry = useMemo(() => {
    if (!stats || stats.series.length < 2) return null;
    const allNums: number[] = [];
    for (const pt of stats.series) {
      if (pt.min !== null) allNums.push(pt.min);
      if (pt.max !== null) allNums.push(pt.max);
      if (pt.mean !== null) allNums.push(pt.mean);
    }
    if (!allNums.length) return null;
    const minimum = Math.min(...allNums);
    const maximum = Math.max(...allNums);
    const range = maximum - minimum || 1;

    const toX = (i: number) =>
      84 + (i / Math.max(1, stats.series.length - 1)) * 792;
    const toY = (v: number) => 176 - ((v - minimum) / range) * 142;

    let pen = false;
    const meanLine = stats.series
      .map((pt, i) => {
        if (pt.mean === null) {
          pen = false;
          return "";
        }
        const cmd = `${pen ? "L" : "M"}${toX(i).toFixed(2)},${toY(pt.mean).toFixed(2)}`;
        pen = true;
        return cmd;
      })
      .join(" ");

    const upperPoints: string[] = [];
    const lowerPoints: string[] = [];
    stats.series.forEach((pt, i) => {
      if (pt.max !== null && pt.min !== null) {
        const x = toX(i).toFixed(2);
        upperPoints.push(`${x},${toY(pt.max).toFixed(2)}`);
        lowerPoints.unshift(`${x},${toY(pt.min).toFixed(2)}`);
      }
    });
    const bandPath =
      upperPoints.length >= 2
        ? `M${upperPoints.join(" L")} L${lowerPoints.join(" L")} Z`
        : "";

    return { minimum, maximum, range, meanLine, bandPath };
  }, [stats]);

  const delta =
    stats?.firstDecadeMean !== null &&
    stats?.firstDecadeMean !== undefined &&
    stats?.lastDecadeMean !== null &&
    stats?.lastDecadeMean !== undefined
      ? stats.lastDecadeMean - stats.firstDecadeMean
      : null;

  return (
    <section
      className="workspace-duckdb-panel"
      aria-labelledby="workspace-duckdb-title"
    >
      <div className="workspace-duckdb-header">
        <div>
          <p className="workspace-duckdb-kicker">
            DUCKDB-WASM · MULTI-GRID IN-BROWSER AGGREGATION
          </p>
          <h3 id="workspace-duckdb-title">
            Selected region summary ({tiles.length} grid{" "}
            {tiles.length === 1 ? "cell" : "cells"})
          </h3>
        </div>
        <div className="workspace-duckdb-actions">
          <span className={`duckdb-status-pill is-${status}`}>
            <span className="duckdb-status-dot" aria-hidden="true" />
            <span>
              {status === "ready"
                ? stats
                  ? `DuckDB-Wasm · ${stats.elapsedMs.toFixed(1)} ms`
                  : "DuckDB-Wasm ready"
                : status === "loading-engine"
                  ? "Loading WASM…"
                  : status === "loading-data"
                    ? "Loading Parquet…"
                    : "DuckDB-Wasm"}
            </span>
          </span>
          <Link className="workspace-sql-link" href={sqlLabHref}>
            Open in SQL Lab ↗
          </Link>
        </div>
      </div>

      {!indexId || !tiles.length ? (
        <p className="series-message">
          Select an index and one or more grid cells to run in-browser DuckDB-Wasm
          aggregation.
        </p>
      ) : loading && !stats ? (
        <p className="series-message" role="status">
          Computing multi-grid summary in DuckDB-Wasm…
        </p>
      ) : error ? (
        <p className="series-message" role="status">
          {error}
        </p>
      ) : !stats || stats.tileCount === 0 ? (
        <p className="series-message">
          No land grid centres with valid data in the selected cells and period.
        </p>
      ) : (
        <>
          <div className="workspace-duckdb-stats">
            <div className="workspace-stat-card">
              <span>Valid land centres</span>
              <strong><AnimatedMetricValue text={String(stats.tileCount)} /></strong>
            </div>
            <div className="workspace-stat-card">
              <span>Mean across selection</span>
              <strong><AnimatedMetricValue text={fmt(stats.mean, units)} /></strong>
            </div>
            <div className="workspace-stat-card">
              <span>Median</span>
              <strong><AnimatedMetricValue text={fmt(stats.median, units)} /></strong>
            </div>
            <div className="workspace-stat-card">
              <span>Min / Max</span>
              <strong>
                {fmt(stats.min)} – {fmt(stats.max)}
              </strong>
            </div>
            <div className="workspace-stat-card">
              <span>2016–2025 vs 1950s</span>
              <strong>
                {delta === null ? (
                  "—"
                ) : (
                  <AnimatedMetricValue
                    text={`${delta >= 0 ? "+" : ""}${fmt(delta, units)}`}
                  />
                )}
              </strong>
            </div>
          </div>

          {chartGeometry && (
            <div className="workspace-duckdb-chart">
              <div className="duckdb-chart-legend">
                <span className="duckdb-legend-item">
                  <i style={{ background: "#006c72" }} />
                  <span>Mean across {stats.tileCount} land centres</span>
                </span>
                <span className="duckdb-legend-item">
                  <i style={{ background: "#d7e6e2", border: "1px solid #006c72" }} />
                  <span>Min–max range across selected centres</span>
                </span>
              </div>
              <svg
                className="duckdb-chart-svg"
                viewBox="0 0 900 206"
                role="img"
                aria-label={`DuckDB-Wasm multi-grid mean and range for ${indexId}`}
              >
                {[0, 1, 2, 3].map((row) => {
                  const y = 34 + (row * 142) / 3;
                  const val =
                    chartGeometry.maximum - (row * chartGeometry.range) / 3;
                  return (
                    <g key={row}>
                      <line
                        x1="84"
                        x2="876"
                        y1={y}
                        y2={y}
                        stroke="#76818333"
                        strokeDasharray="3 5"
                      />
                      <text
                        x="74"
                        y={y + 4}
                        textAnchor="end"
                        className="duckdb-axis-label"
                      >
                        {val.toFixed(1)}
                      </text>
                    </g>
                  );
                })}
                {chartGeometry.bandPath && (
                  <path
                    d={chartGeometry.bandPath}
                    fill="#006c72"
                    fillOpacity="0.14"
                  />
                )}
                <path
                  d={chartGeometry.meanLine}
                  fill="none"
                  stroke="#006c72"
                  strokeWidth="1.8"
                  vectorEffect="non-scaling-stroke"
                />
                <text x="84" y="198" className="duckdb-axis-label">
                  {stats.series[0]?.time}
                </text>
                <text
                  x="876"
                  y="198"
                  textAnchor="end"
                  className="duckdb-axis-label"
                >
                  {stats.series.at(-1)?.time}
                </text>
              </svg>
            </div>
          )}
        </>
      )}
      <p className="series-note">
        Aggregated in-browser from the selected 20° planning-grid centre points
        via DuckDB-Wasm (not an area-weighted mean). Read-only; exports are
        disabled.
      </p>
    </section>
  );
}
