import type { Metadata } from "next";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";

export const metadata: Metadata = {
  title: "Methods",
  description:
    "Definitions, temporal semantics, recombination rules, and release caveats for ERA5-EX.",
};

const definitionClasses = [
  ["monthly_standard", "A reporting-period statistic with the same mathematical form at monthly and annual scales.", "Depends on statistic"],
  ["monthly_extension", "An annual index intentionally evaluated for each calendar month.", "See layer rule"],
  ["spell_days_monthly_additive", "Days belonging to qualifying spells, assigned to months after runs are found on the full year.", "Sum"],
  ["spell_length_within_month", "Longest run contained within a month; runs are truncated at month boundaries.", "Do not recombine"],
  ["compound_event_days", "Days satisfying a compound condition inside the reporting period.", "Sum"],
  ["compound_event_count_monthly_extension", "Full-year event starts attributed to the month containing each start.", "Sum"],
  ["compound_duration_within_month", "Run duration computed inside each month, with boundary truncation.", "Do not recombine"],
];

export default function MethodsPage() {
  return (
    <main>
      <SiteHeader />
      <section className="subpage-hero shell">
        <p className="eyebrow">Methods · release 1.0</p>
        <h1>Time scale is part of the definition.</h1>
        <p>
          ERA5-EX keeps the monthly and annual collections in one catalogue
          while preserving their different statistical meanings.
        </p>
      </section>

      <section className="method-layout shell">
        <aside className="page-index" aria-label="On this page">
          <span>On this page</span>
          <a href="#collections">Collections</a>
          <a href="#classes">Definition classes</a>
          <a href="#thresholds">Thresholds</a>
          <a href="#caveats">Known caveats</a>
        </aside>

        <div className="prose-column">
          <section id="collections">
            <span className="prose-number">01</span>
            <h2>Two collections, one registry</h2>
            <p>
              Both collections cover 1950–2025 on the same global 0.1° grid.
              The annual release contains 26 single indices plus occurrence
              days for eight compound events. The monthly release contains the
              same 26 single indices and five measures for every compound event:
              days, event starts, minimum duration, maximum duration, and mean
              duration.
            </p>
            <div className="comparison-table" role="table" aria-label="Collection comparison">
              <div role="row" className="table-head"><span>Collection</span><span>Steps</span><span>Single</span><span>Compound</span><span>Total</span></div>
              <div role="row"><strong>Annual</strong><span>76</span><span>26</span><span>8 days layers</span><span>34</span></div>
              <div role="row"><strong>Monthly</strong><span>912</span><span>26</span><span>8 × 5 measures</span><span>66</span></div>
            </div>
          </section>

          <section id="classes">
            <span className="prose-number">02</span>
            <h2>Definition classes</h2>
            <p>
              Every logical layer carries a machine-readable definition class
              and recombination rule. These fields prevent a convenient but
              invalid aggregation from becoming the default.
            </p>
            <div className="definition-list">
              {definitionClasses.map(([name, meaning, rule]) => (
                <article key={name}>
                  <code>{name}</code>
                  <p>{meaning}</p>
                  <span>{rule}</span>
                </article>
              ))}
            </div>
          </section>

          <section id="thresholds">
            <span className="prose-number">03</span>
            <h2>Threshold conventions</h2>
            <div className="method-cards">
              <article>
                <h3>Temperature percentiles</h3>
                <p>
                  Thresholds use the 1961–1990 baseline with a centred ±2-day
                  calendar-day window.
                </p>
              </article>
              <article>
                <h3>Precipitation percentiles</h3>
                <p>
                  Thresholds are pooled from baseline wet days, where daily
                  precipitation is at least 1 mm.
                </p>
              </article>
              <article>
                <h3>Compound wet/dry split</h3>
                <p>
                  Compound conditions use 1.5 mm to distinguish wet and dry
                  days, intentionally different from the 1 mm single-index wet-day threshold.
                </p>
              </article>
            </div>
          </section>

          <section id="caveats">
            <span className="prose-number">04</span>
            <h2>Known release caveats</h2>
            <ul className="caveat-list">
              <li>Monthly CDD/CWD and duration extrema truncate runs at month boundaries; do not derive their annual counterparts by combining months.</li>
              <li>A reporting period with no wet days has an undefined SDII value (NaN), not zero.</li>
              <li>Ocean and no-data cells are encoded as NaN.</li>
              <li>The source release needs a future CF-metadata normalization pass, including time-bound repair, before declaring a CF-complete version.</li>
              <li>Two interrupted monthly outputs are recorded as excluded partial files and never appear as available assets.</li>
            </ul>
            <a className="button button-primary" href="/catalog/indices.json">Inspect machine-readable definitions →</a>
          </section>
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}
