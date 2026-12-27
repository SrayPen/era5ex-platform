"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AGENT_SCENARIOS,
  type AgentScenario,
} from "../lib/agent-scenarios";
import { runReadOnlyQuery, type QueryResult } from "../lib/duckdb";
import { AnimatedMetricValue } from "./MotionPrimitives";

type Stage = 1 | 2 | 3 | 4;

type AgentWorkflowDemoProps = {
  variant?: "light" | "dark";
  lazyStart?: boolean;
  onLoadSql?: (sql: string, chartType: "line" | "bar") => void;
};

const SERIES_COLORS_LIGHT = ["#006c72", "#d26546", "#d9a441"];
const SERIES_COLORS_DARK = ["#7fd6c2", "#f0946d", "#ddb674"];

function fmtAxis(v: number): string {
  if (!Number.isFinite(v)) return "";
  return Math.abs(v) >= 100 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1);
}

function splitChartLabel(raw: string): [string, string?] {
  const clean = raw.replaceAll("_", " ").trim();
  if (clean.length <= 11 || !clean.includes(" ")) return [clean];
  const words = clean.split(/\s+/);
  if (words.length === 2) return [words[0], words[1]];
  return [words[0], words.slice(1).join(" ")];
}

function AgentMiniChart({
  scenario,
  result,
  dark,
}: {
  scenario: AgentScenario;
  result: QueryResult;
  dark: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const rows = result.rows;
  if (rows.length < 2) return null;

  const colors = dark ? SERIES_COLORS_DARK : SERIES_COLORS_LIGHT;
  const gridStroke = dark ? "#7ea5a828" : "#76818333";
  const yCols = scenario.yCols;
  const allVals: number[] = [];
  for (const row of rows) {
    for (const col of yCols) {
      const v = row[col];
      if (typeof v === "number" && Number.isFinite(v)) allVals.push(v);
    }
  }
  if (!allVals.length) return null;

  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const minVal = scenario.chartType === "bar" ? Math.min(0, rawMin) : rawMin;
  const maxVal = rawMax === minVal ? minVal + 1 : rawMax;
  const range = maxVal - minVal;

  const width = 820;
  const height = scenario.chartType === "bar" ? 238 : 220;
  const padL = 62;
  const padR = 20;
  const padT = 22;
  const padB = scenario.chartType === "bar" ? 54 : 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const toY = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;

  const xLabels = rows.map((r) => String(r[scenario.xCol] ?? ""));
  const tickIndices =
    rows.length <= 8
      ? rows.map((_, i) => i)
      : [
          0,
          Math.floor((rows.length - 1) * 0.25),
          Math.floor((rows.length - 1) * 0.5),
          Math.floor((rows.length - 1) * 0.75),
          rows.length - 1,
        ];

  const hoveredRow =
    hoverIdx !== null && hoverIdx < rows.length ? rows[hoverIdx] : null;
  const hoveredX =
    hoverIdx !== null
      ? scenario.chartType === "bar"
        ? padL + ((hoverIdx + 0.5) / Math.max(1, rows.length)) * plotW
        : padL + (hoverIdx / Math.max(1, rows.length - 1)) * plotW
      : 0;

  return (
    <div className="agent-chart-wrap">
      <div className="duckdb-chart-legend">
        {yCols.map((col, i) => (
          <span key={col} className="duckdb-legend-item">
            <i style={{ background: colors[i % colors.length] }} />
            <code>{col}</code>
          </span>
        ))}
        <span className="duckdb-legend-note">
          {hoveredRow
            ? `${xLabels[hoverIdx!]} · ${yCols
                .map((c) => {
                  const v = hoveredRow[c];
                  const txt =
                    typeof v === "number"
                      ? Number.isInteger(v)
                        ? String(v)
                        : v.toFixed(2)
                      : String(v ?? "—");
                  return `${c}: ${txt}`;
                })
                .join(" · ")}`
            : `Live DuckDB-Wasm · ${result.elapsedMs.toFixed(1)} ms (hover to inspect)`}
        </span>
      </div>
      <svg
        className="duckdb-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Live DuckDB-Wasm chart for ${scenario.buttonLabel}`}
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const relX =
            ((event.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const norm = Math.max(0, Math.min(1, (relX - padL) / plotW));
          const idx = Math.min(
            rows.length - 1,
            Math.round(norm * (rows.length - 1)),
          );
          setHoverIdx(idx);
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 1, 2, 3].map((step) => {
          const y = padT + (step * plotH) / 3;
          const val = maxVal - (step * range) / 3;
          return (
            <g key={step}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke={gridStroke}
                strokeDasharray="3 5"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="duckdb-axis-label"
              >
                {fmtAxis(val)}
              </text>
            </g>
          );
        })}

        {scenario.chartType === "bar" && minVal < 0 && maxVal > 0 && (
          <line
            x1={padL}
            x2={width - padR}
            y1={toY(0)}
            y2={toY(0)}
            stroke={dark ? "#7ea5a8" : "#768183"}
            strokeWidth="1"
          />
        )}

        {scenario.chartType === "line"
          ? yCols.map((col, sIdx) => {
              let pen = false;
              const path = rows
                .map((row, i) => {
                  const v = row[col];
                  if (typeof v !== "number" || !Number.isFinite(v)) {
                    pen = false;
                    return "";
                  }
                  const x = padL + (i / Math.max(1, rows.length - 1)) * plotW;
                  const y = toY(v);
                  const cmd = `${pen ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
                  pen = true;
                  return cmd;
                })
                .join(" ");
              return (
                <path
                  key={`${scenario.id}-${col}`}
                  className="agent-draw-line"
                  pathLength={1000}
                  d={path}
                  fill="none"
                  stroke={colors[sIdx % colors.length]}
                  strokeWidth="2.3"
                  vectorEffect="non-scaling-stroke"
                  style={{ animationDelay: `${sIdx * 140}ms` }}
                />
              );
            })
          : rows.map((row, i) => {
              const groupW = plotW / Math.max(1, rows.length);
              const barW = Math.max(6, (groupW * 0.72) / yCols.length);
              const groupStart = padL + i * groupW + groupW * 0.14;
              const zeroY = toY(0);
              return (
                <g key={i}>
                  {yCols.map((col, sIdx) => {
                    const v = row[col];
                    if (typeof v !== "number" || !Number.isFinite(v)) return null;
                    const y = toY(v);
                    const rectY = Math.min(y, zeroY);
                    const rectH = Math.max(1.5, Math.abs(zeroY - y));
                    const fill =
                      yCols.length === 1 && v < 0
                        ? dark
                          ? "#6ca4cc"
                          : "#3e6b89"
                        : colors[sIdx % colors.length];
                    return (
                      <g key={col}>
                        <rect
                          className="agent-grow-bar"
                          x={groupStart + sIdx * barW}
                          y={rectY}
                          width={Math.max(4, barW - 2)}
                          height={rectH}
                          fill={fill}
                          opacity="0.92"
                          style={{
                            transformOrigin: `${groupStart + sIdx * barW}px ${zeroY}px`,
                            animationDelay: `${i * 45 + sIdx * 60}ms`,
                          }}
                        >
                          <title>{`${xLabels[i]} · ${col}: ${v}`}</title>
                        </rect>
                        {rows.length <= 10 && yCols.length === 1 && (
                          <text
                            x={groupStart + sIdx * barW + Math.max(4, barW - 2) / 2}
                            y={v >= 0 ? Math.max(padT + 9, rectY - 5) : Math.min(padT + plotH + 12, rectY + rectH + 12)}
                            textAnchor="middle"
                            className="duckdb-axis-label"
                          >
                            {v >= 0 && minVal < 0 ? `+${v.toFixed(1)}` : v.toFixed(1)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

        {hoverIdx !== null && hoveredRow && (
          <g className="agent-hover-guide">
            <line
              x1={hoveredX}
              x2={hoveredX}
              y1={padT}
              y2={padT + plotH}
              stroke="#ddb674"
              strokeDasharray="3 3"
              strokeWidth="1.2"
            />
            {scenario.chartType === "line" &&
              yCols.map((col, sIdx) => {
                const v = hoveredRow[col];
                if (typeof v !== "number" || !Number.isFinite(v)) return null;
                return (
                  <circle
                    key={col}
                    cx={hoveredX}
                    cy={toY(v)}
                    r="4.2"
                    fill={colors[sIdx % colors.length]}
                    stroke={dark ? "#071116" : "#fffdf7"}
                    strokeWidth="1.5"
                  />
                );
              })}
          </g>
        )}

        {tickIndices.map((idx) => {
          const x =
            scenario.chartType === "bar"
              ? padL + ((idx + 0.5) / Math.max(1, rows.length)) * plotW
              : padL + (idx / Math.max(1, rows.length - 1)) * plotW;
          const [line1, line2] = splitChartLabel(xLabels[idx]);
          return (
            <text
              key={idx}
              x={x}
              y={scenario.chartType === "bar" ? height - 26 : height - 12}
              textAnchor={
                scenario.chartType === "line" && idx === 0
                  ? "start"
                  : scenario.chartType === "line" && idx === rows.length - 1
                    ? "end"
                    : "middle"
              }
              className="duckdb-axis-label"
            >
              <tspan x={x} dy="0">
                {line1.length > 14 ? `${line1.slice(0, 13)}…` : line1}
              </tspan>
              {line2 && (
                <tspan x={x} dy="13">
                  {line2.length > 14 ? `${line2.slice(0, 13)}…` : line2}
                </tspan>
              )}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function AgentWorkflowDemo({
  variant = "light",
  lazyStart = false,
  onLoadSql,
}: AgentWorkflowDemoProps) {
  const dark = variant === "dark";
  const sectionRef = useRef<HTMLElement | null>(null);
  const [activated, setActivated] = useState(!lazyStart);
  const [scenarioId, setScenarioId] = useState<string>(AGENT_SCENARIOS[0].id);
  const [runToken, setRunToken] = useState<number>(0);

  useEffect(() => {
    if (activated || !lazyStart) return;
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      queueMicrotask(() => setActivated(true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setActivated(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activated, lazyStart]);
  const [state, setState] = useState<{
    runKey: string;
    stage: Stage;
    typedChars: number;
    sqlLinesShown: number;
    result: QueryResult | null;
    error: string;
  }>({
    runKey: "",
    stage: 1,
    typedChars: 0,
    sqlLinesShown: 0,
    result: null,
    error: "",
  });

  const scenario =
    AGENT_SCENARIOS.find((item) => item.id === scenarioId) ?? AGENT_SCENARIOS[0];
  const runKey = `${scenario.id}#${runToken}`;
  const sqlLines = useMemo(() => scenario.sql.split("\n"), [scenario.sql]);

  useEffect(() => {
    if (!activated) return;
    let cancelled = false;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const timers: number[] = [];
    const intervals: number[] = [];
    const queryPromise = runReadOnlyQuery(scenario.sql, { maxRows: 500 });

    if (reducedMotion) {
      queryPromise
        .then((res) => {
          if (!cancelled) {
            setState({
              runKey,
              stage: 4,
              typedChars: scenario.question.length,
              sqlLinesShown: sqlLines.length,
              result: res,
              error: "",
            });
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setState({
              runKey,
              stage: 3,
              typedChars: scenario.question.length,
              sqlLinesShown: sqlLines.length,
              result: null,
              error: err instanceof Error ? err.message : "Query failed.",
            });
          }
        });
      return () => {
        cancelled = true;
      };
    }

    // Stream user question text
    let chars = 0;
    const stepChars = Math.max(2, Math.ceil(scenario.question.length / 18));
    intervals.push(
      window.setInterval(() => {
        if (cancelled) return;
        chars = Math.min(scenario.question.length, chars + stepChars);
        setState((prev) =>
          prev.runKey === runKey
            ? { ...prev, typedChars: chars }
            : {
                runKey,
                stage: 1,
                typedChars: chars,
                sqlLinesShown: 0,
                result: null,
                error: "",
              },
        );
      }, 28),
    );

    // Stage 2: Agent Plan
    timers.push(
      window.setTimeout(() => {
        if (!cancelled) {
          setState((prev) => ({
            runKey,
            stage: prev.runKey === runKey && prev.stage >= 2 ? prev.stage : 2,
            typedChars: scenario.question.length,
            sqlLinesShown: prev.runKey === runKey ? prev.sqlLinesShown : 0,
            result: prev.runKey === runKey ? prev.result : null,
            error: "",
          }));
        }
      }, 540),
    );

    // Stage 3: Stream SQL tool call lines
    timers.push(
      window.setTimeout(() => {
        if (cancelled) return;
        let shown = 1;
        setState((prev) => ({
          runKey,
          stage: prev.runKey === runKey && prev.stage >= 3 ? prev.stage : 3,
          typedChars: scenario.question.length,
          sqlLinesShown: shown,
          result: prev.runKey === runKey ? prev.result : null,
          error: "",
        }));
        intervals.push(
          window.setInterval(() => {
            if (cancelled) return;
            shown = Math.min(sqlLines.length, shown + 1);
            setState((prev) =>
              prev.runKey === runKey
                ? { ...prev, sqlLinesShown: shown }
                : prev,
            );
          }, 70),
        );
      }, 1020),
    );

    // Stage 4: Reveal real DuckDB-Wasm computed chart & KPIs
    const minRevealDelay = new Promise<void>((resolve) => {
      timers.push(window.setTimeout(resolve, 1850));
    });

    Promise.all([queryPromise, minRevealDelay])
      .then(([res]) => {
        if (!cancelled) {
          setState({
            runKey,
            stage: 4,
            typedChars: scenario.question.length,
            sqlLinesShown: sqlLines.length,
            result: res,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setState({
            runKey,
            stage: 3,
            typedChars: scenario.question.length,
            sqlLinesShown: sqlLines.length,
            result: null,
            error: err instanceof Error ? err.message : "Query failed.",
          });
        }
      });

    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
      for (const id of intervals) window.clearInterval(id);
    };
  }, [activated, runKey, scenario.question, scenario.sql, sqlLines.length]);

  const activeStage: Stage = state.runKey === runKey ? state.stage : 1;
  const typedChars =
    state.runKey === runKey ? state.typedChars : scenario.question.length;
  const sqlLinesShown =
    state.runKey === runKey ? state.sqlLinesShown : sqlLines.length;
  const activeResult = state.runKey === runKey ? state.result : null;
  const activeError = state.runKey === runKey ? state.error : "";

  const summary = useMemo(() => {
    if (!activeResult || activeResult.rows.length === 0) return null;
    return scenario.summarize(activeResult);
  }, [activeResult, scenario]);

  const handleSelectScenario = (id: string) => {
    setScenarioId(id);
    setRunToken((n) => n + 1);
  };

  const displayedQuestion =
    activeStage === 1 && state.runKey === runKey
      ? scenario.question.slice(0, typedChars)
      : scenario.question;

  const displayedSql = sqlLines.slice(0, Math.max(1, sqlLinesShown)).join("\n");

  return (
    <section
      ref={sectionRef}
      className={`agent-demo-panel${dark ? " is-dark" : ""}`}
      aria-labelledby={`agent-demo-title-${variant}`}
    >
      <div className="agent-demo-top">
        <div>
          <p className="workspace-duckdb-kicker">
            SIMULATED AGENT WORKFLOW · LIVE DUCKDB-WASM COMPUTATION
          </p>
          <h2 id={`agent-demo-title-${variant}`}>
            From climate question to live SQL analysis
          </h2>
        </div>
        <div className="agent-demo-controls">
          <button
            type="button"
            className="agent-ctrl-btn"
            onClick={() => setRunToken((n) => n + 1)}
          >
            ↻ Replay
          </button>
          {onLoadSql ? (
            <button
              type="button"
              className="agent-ctrl-btn is-primary"
              onClick={() => onLoadSql(scenario.sql, scenario.chartType)}
            >
              Edit SQL below ↓
            </button>
          ) : (
            <Link
              className="agent-ctrl-btn is-primary"
              href={`/query?preset=${encodeURIComponent(scenario.id)}`}
            >
              Open SQL Lab ↗
            </Link>
          )}
        </div>
      </div>

      <div
        className="agent-question-bar"
        role="tablist"
        aria-label="Switch analysis question"
      >
        {AGENT_SCENARIOS.map((item) => {
          const selected = item.id === scenario.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`agent-question-pill${selected ? " is-active" : ""}`}
              onClick={() => handleSelectScenario(item.id)}
            >
              <span>{item.buttonLabel}</span>
              <small>{item.tag}</small>
            </button>
          );
        })}
      </div>

      <div className="agent-stepper" aria-label="Agent workflow progress">
        {[
          { step: 1, label: "1. Ask question" },
          { step: 2, label: "2. Plan & schema" },
          { step: 3, label: "3. Run DuckDB-Wasm SQL" },
          { step: 4, label: "4. Live findings & chart" },
        ].map((item) => {
          const isDone =
            activeStage > item.step ||
            (item.step === 4 && activeStage === 4 && !!activeResult);
          const isCurrent = activeStage === item.step && !isDone;
          return (
            <div
              key={item.step}
              className={`agent-step-chip${isDone ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
            >
              <span className="agent-step-dot" aria-hidden="true" />
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>

      <div className="agent-beam-track" aria-hidden="true">
        <div
          className="agent-beam-fill"
          style={{
            width: `${activeStage === 4 && activeResult ? 100 : activeStage * 24}%`,
          }}
        />
      </div>

      <div className="agent-chat-window">
        {/* User Prompt Bubble */}
        <div className="agent-msg agent-msg-user">
          <span className="agent-avatar agent-avatar-user" aria-hidden="true">
            Q
          </span>
          <div className="agent-bubble agent-bubble-user">
            <div className="agent-bubble-meta">USER QUESTION</div>
            <p className="agent-prompt-text">
              {displayedQuestion}
              {activeStage === 1 && state.runKey === runKey && (
                <span className="agent-cursor" aria-hidden="true" />
              )}
            </p>
          </div>
        </div>

        {/* Agent Response Stream */}
        <div className="agent-msg agent-msg-ai">
          <span className="agent-avatar agent-avatar-ai" aria-hidden="true">
            E×
          </span>
          <div className="agent-bubble agent-bubble-ai">
            <div className="agent-bubble-meta">
              <span>ERA5-EX AGENT</span>
              <span>
                {activeResult
                  ? `Completed · ${activeResult.rowCount} rows · ${activeResult.elapsedMs.toFixed(1)} ms`
                  : activeStage >= 3
                    ? "Running DuckDB-Wasm…"
                    : activeStage >= 2
                      ? "Inspecting Parquet schema…"
                      : "Reading question…"}
              </span>
            </div>

            {activeStage >= 2 && (
              <div className="agent-thought-block">
                <div className="agent-block-tag">PLAN &amp; SCHEMA CHECK</div>
                <ul className="agent-plan-list">
                  {scenario.planSteps.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            {activeStage >= 3 && (
              <div className="agent-tool-block">
                <div className="agent-tool-header">
                  <code>tool: duckdb_wasm.query(read_only=true)</code>
                  <span
                    className={`agent-tool-badge${activeResult ? " is-done" : ""}`}
                  >
                    {activeResult
                      ? `✓ ${activeResult.rowCount} rows · ${activeResult.elapsedMs.toFixed(1)} ms`
                      : "Executing…"}
                  </span>
                </div>
                <pre className="agent-sql-code">
                  <code>{displayedSql}</code>
                </pre>
              </div>
            )}

            {activeError && (
              <p className="duckdb-error" role="alert">
                {activeError}
              </p>
            )}

            {activeStage >= 4 && activeResult && summary && (
              <div className="agent-result-block">
                <div className="agent-block-tag">
                  04 · LIVE COMPUTED RESULT (ERA5-EX 1950–2025)
                </div>
                <div className="agent-kpi-grid">
                  {summary.metrics.map((metric) => (
                    <div
                      key={metric.label}
                      className="workspace-stat-card agent-kpi-card"
                    >
                      <span>{metric.label}</span>
                      <strong>
                        <AnimatedMetricValue text={metric.value} />
                      </strong>
                      {metric.detail && (
                        <small className="agent-kpi-detail">
                          {metric.detail}
                        </small>
                      )}
                    </div>
                  ))}
                </div>
                <AgentMiniChart
                  scenario={scenario}
                  result={activeResult}
                  dark={dark}
                />
                <p className="agent-takeaway">{summary.takeaway}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="agent-demo-footnote">
        An animation virtually reproducing an AI agent&apos;s workflow from
        asking a question to running the analysis. All charts and numbers above
        are actual results computed live from this ERA5-EX dataset via
        DuckDB-Wasm. Switch questions using the buttons above.
      </p>
    </section>
  );
}
