"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatedMetricValue } from "./MotionPrimitives";

type StoryChapter = {
  id: string;
  number: string;
  kicker: string;
  title: string;
  body: string;
  focusRegion: string;
  coords: string;
  angleDeg: number;
  metrics: { label: string; value: string; note?: string }[];
  ctaLabel: string;
  ctaHref: string;
};

const CHAPTERS: StoryChapter[] = [
  {
    id: "monthly-resolution",
    number: "01",
    kicker: "MONTHLY ARCHITECTURE · 1950–2025",
    title: "Every month, recomputed from daily fields.",
    body: "Existing gridded ETCCDI products stop at annual totals — discarding when extremes happen within the year. ERA5-EX Monthly recomputes 26 single indices and 8 compound-event classes (5 statistics each) directly from 0.1° ERA5-Land daily fields, bypassing the erroneous 2022–2024 monthly-mean precipitation archive.",
    focusRegion: "Global Land Footprint",
    coords: "90°N – 90°S · 0.1° × 0.1°",
    angleDeg: 18,
    metrics: [
      { label: "Monthly layers", value: "66", note: "26 single + 40 compound" },
      { label: "Time steps", value: "912", note: "1950-01 to 2025-12" },
      { label: "Self-consistency", value: "24 / 26", note: "exact monthly↔annual" },
    ],
    ctaLabel: "Explore all 66 index rules ↗",
    ctaHref: "/indices",
  },
  {
    id: "case-1-timing",
    number: "02",
    kicker: "CASE STUDY 01 · INTRA-ANNUAL TIMING",
    title: "The hottest period is arriving earlier.",
    body: "Annual TXx keeps only one peak temperature per year and erases which month it occurred in. Using circular statistics on monthly TXx (1950–2025), 21.5% of non-ice land shows a statistically significant shift in peak-heat timing — and 81.1% of those areas are shifting earlier, with a median advance of 4.8 days.",
    focusRegion: "Amazon · North China · India",
    coords: "Circular centroid · Theil–Sen",
    angleDeg: 112,
    metrics: [
      { label: "Significant land area", value: "21.5%", note: "outside Antarctica & Greenland" },
      { label: "Shifting earlier", value: "81.1%", note: "of significant land cells" },
      { label: "Median shift", value: "−4.8 days", note: "1950–2025 advance" },
    ],
    ctaLabel: "Run TXx warming SQL in browser ↗",
    ctaHref: "/query?preset=txx-warming-trend",
  },
  {
    id: "case-2-compound",
    number: "03",
    kicker: "CASE STUDY 02 · CROP PHENOLOGY",
    title: "Compound dry-hot stress hits critical crop windows.",
    body: "Annual dry-hot day counts cannot distinguish off-season heat from flowering or grain-filling stress. Monthly compound statistics align dry-hot extremes directly with regional crop calendars — revealing that annual totals misrepresent growing-window trends in two of three major global breadbaskets.",
    focusRegion: "North China · US Corn Belt · India",
    coords: "dry_hot.days · phenology windows",
    angleDeg: 215,
    metrics: [
      { label: "1950s dry-hot mean", value: "31.62 days", note: "annual land-centre avg" },
      { label: "2020s dry-hot mean", value: "62.34 days", note: "1.97× of 1950s level" },
      { label: "Compound classes", value: "8 × 5", note: "days, starts & durations" },
    ],
    ctaLabel: "Inspect compound dry-hot SQL ↗",
    ctaHref: "/query?preset=dry-hot-decades",
  },
  {
    id: "duckdb-wasm",
    number: "04",
    kicker: "SERVERLESS ANALYTICS · DUCKDB-WASM",
    title: "2.47 million monthly rows, queried locally in milliseconds.",
    body: "No cluster, no backend API, no downloads required. All 162 canonical 20° planning-grid centres across 1950–2025 are compressed into 3.51 MiB of ZSTD Parquet and queried directly inside your browser via self-hosted DuckDB-Wasm — complete with an interactive AI-agent workflow simulation.",
    focusRegion: "In-Browser SQL Engine",
    coords: "Parquet · 3.51 MiB · Read-only",
    angleDeg: 308,
    metrics: [
      { label: "Monthly records", value: "2473727", note: "3.22 MiB ZSTD Parquet" },
      { label: "Annual records", value: "134758", note: "0.28 MiB ZSTD Parquet" },
      { label: "Typical SQL latency", value: "15 ms", note: "100% local in browser" },
    ],
    ctaLabel: "Open DuckDB-Wasm SQL Lab ↗",
    ctaHref: "/query",
  },
];

export function EarthScrollytelling() {
  const [activeIndex, setActiveIndex] = useState(0);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.getAttribute("data-story-index"));
            if (!Number.isNaN(idx)) setActiveIndex(idx);
          }
        }
      },
      { rootMargin: "-30% 0px -45% 0px", threshold: 0.1 },
    );
    for (const node of stepRefs.current) {
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, []);

  const active = CHAPTERS[activeIndex] ?? CHAPTERS[0];

  return (
    <>
      <section className="apogee-telemetry-strip" aria-label="Dataset orbital telemetry">
        <div className="shell apogee-telemetry-grid">
          <div className="apogee-telemetry-item">
            <div className="apogee-telemetry-value">
              <strong>0.1°</strong>
              <span>GRID</span>
            </div>
            <small>1801 × 3600 global land cells</small>
          </div>
          <div className="apogee-telemetry-item">
            <div className="apogee-telemetry-value">
              <strong>912</strong>
              <span>MONTHS</span>
            </div>
            <small>1950-01 through 2025-12 record</small>
          </div>
          <div className="apogee-telemetry-item">
            <div className="apogee-telemetry-value">
              <strong>66</strong>
              <span>LAYERS</span>
            </div>
            <small>26 single + 8 × 5 compound stats</small>
          </div>
          <div className="apogee-telemetry-item">
            <div className="apogee-telemetry-value">
              <strong>3.51</strong>
              <span>MIB PARQUET</span>
            </div>
            <small>2.47M monthly rows in DuckDB-Wasm</small>
          </div>
        </div>
      </section>

      <section
        className="scrolly-section"
        aria-labelledby="scrolly-heading"
      >
      <div className="shell">
        <div className="scrolly-header">
          <p className="atlas-kicker">
            <span />
            SCROLL STORY · WHAT MONTHLY EXTREMES REVEAL
          </p>
          <h2 id="scrolly-heading">
            Four findings annual records cannot see.
          </h2>
        </div>

        <div className="scrolly-grid">
          <div className="scrolly-steps">
            {CHAPTERS.map((chapter, idx) => {
              const isActive = idx === activeIndex;
              return (
                <article
                  key={chapter.id}
                  ref={(el) => {
                    stepRefs.current[idx] = el;
                  }}
                  data-story-index={idx}
                  className={`scrolly-step${isActive ? " is-active" : ""}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <div className="scrolly-step-meta">
                    <span className="scrolly-session-pill">SESSION {chapter.number}</span>
                    <span>{chapter.kicker}</span>
                  </div>
                  <h3>{chapter.title}</h3>
                  <p>{chapter.body}</p>
                  <Link className="scrolly-step-link" href={chapter.ctaHref}>
                    {chapter.ctaLabel}
                  </Link>
                </article>
              );
            })}
          </div>

          <aside className="scrolly-stage-col" aria-live="polite">
            <div className="scrolly-stage">
              <div className="scrolly-stage-head">
                <span>CHAPTER {active.number} / 04</span>
                <span>{active.coords}</span>
              </div>

              <div className="scrolly-reticle" aria-hidden="true">
                <div
                  className="scrolly-orbit-arc"
                  style={{ transform: `rotate(${active.angleDeg}deg)` }}
                />
                <div className="scrolly-orbit-inner" />
                <div className="scrolly-reticle-core">
                  <small>{active.focusRegion}</small>
                  <strong>{active.metrics[0].value}</strong>
                  <span>{active.metrics[0].label}</span>
                </div>
              </div>

              <div className="scrolly-metrics">
                {active.metrics.map((m) => (
                  <div key={`${active.id}-${m.label}`} className="scrolly-metric-card">
                    <span>{m.label}</span>
                    <strong>
                      <AnimatedMetricValue
                        key={`${active.id}-${m.value}`}
                        text={m.value}
                        durationMs={600}
                      />
                    </strong>
                    {m.note && <small>{m.note}</small>}
                  </div>
                ))}
              </div>

              <div className="scrolly-rail" role="tablist" aria-label="Story chapters">
                {CHAPTERS.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={idx === activeIndex}
                    className={idx === activeIndex ? "is-active" : ""}
                    onClick={() => setActiveIndex(idx)}
                  >
                    {c.number}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>

    <footer className="apogee-footer">
      <div className="shell">
        <div className="apogee-footer-grid">
          <div className="apogee-footer-col">
            <h4>Atlas</h4>
            <ul>
              <li><Link href="/">3D Orbital Globe</Link></li>
              <li><Link href="/workspace">Multi-Grid Workspace</Link></li>
              <li><Link href="/indices">All 66 Extreme Indices</Link></li>
            </ul>
          </div>
          <div className="apogee-footer-col">
            <h4>Analysis</h4>
            <ul>
              <li><Link href="/query">DuckDB-Wasm SQL Lab</Link></li>
              <li><Link href="/methods">Methods &amp; Recombination</Link></li>
              <li><Link href="/docs">Guide &amp; Worked Notebooks</Link></li>
            </ul>
          </div>
          <div className="apogee-footer-col">
            <h4>Publication</h4>
            <ul>
              <li><a href="https://doi.org/10.1038/s41597-026-08312-x" target="_blank" rel="noreferrer">Scientific Data (2026) ↗</a></li>
              <li><a href="https://doi.org/10.6084/m9.figshare.31812172.v3" target="_blank" rel="noreferrer">Figshare Annual v3 (CC BY 4.0) ↗</a></li>
              <li><a href="mailto:pengshilei@isa.ac.cn">Contact · pengshilei@isa.ac.cn</a></li>
            </ul>
          </div>
        </div>
        <div className="apogee-footer-bottom">
          <span>© 2026 ERA5-EX · Built for one planet (1950–2025)</span>
          <span>CC BY 4.0 · Read-only DuckDB-Wasm Atlas</span>
        </div>
      </div>
    </footer>
    </>
  );
}
