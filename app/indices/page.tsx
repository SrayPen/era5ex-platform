import type { Metadata } from "next";
import Link from "next/link";
import indicesCatalog from "@/public/catalog/indices.json";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { RECOMBINATION } from "./recombination";

export const metadata: Metadata = {
  title: "Indices",
  description:
    "All ERA5-EX layers: 26 ETCCDI indices and 8 compound event types, with the rule each one uses to recombine into its annual value.",
};

const INDICES = indicesCatalog.indices as ReadonlyArray<
  (typeof indicesCatalog.indices)[number]
>;

const RULE_ORDER = ["sum", "max", "min", "daymean", "ratio", "none"];

export default function IndicesPage() {
  const single = INDICES.filter((i) => i.family !== "compound");
  const compound = INDICES.filter((i) => i.family === "compound");

  const byRule = new Map<string, typeof single>();
  for (const entry of single) {
    const rule = String(entry.recombines_to_annual_by ?? entry.recombination ?? "—");
    byRule.set(rule, [...(byRule.get(rule) ?? []), entry]);
  }
  const rules = [...byRule.keys()].sort(
    (a, b) => RULE_ORDER.indexOf(a) - RULE_ORDER.indexOf(b),
  );

  return (
    <main>
      <SiteHeader />

      <section className="subpage-hero shell">
        <p className="eyebrow">Catalogue · {INDICES.length} layers</p>
        <h1>Every layer, and how it aggregates.</h1>
        <p>
          Grouped by the rule that turns twelve monthly values into an annual
          one. That rule travels with the data as{" "}
          <code>recombines_to_annual_by</code>, because the variable name alone
          cannot tell you which of the four applies — and misusing one returns a
          plausible wrong number rather than an error.
        </p>
      </section>

      <section className="docs-layout shell">
        <aside className="page-index" aria-label="Groups">
          <span>Groups</span>
          {rules.map((rule) => (
            <a key={rule} href={`#rule-${rule}`}>
              {RECOMBINATION[rule]?.title.split(" — ")[0] ?? rule}
            </a>
          ))}
          <a href="#compound">Compound events</a>
        </aside>

        <div className="prose-column docs-prose">
          {rules.map((rule) => {
            const entries = byRule.get(rule) ?? [];
            const meta = RECOMBINATION[rule];
            return (
              <section id={`rule-${rule}`} key={rule}>
                <h2>
                  {meta?.title ?? rule}{" "}
                  <span className="theme-chip">{entries.length}</span>
                </h2>
                {meta ? <p>{meta.description}</p> : null}
                <table className="comparison-table">
                  <thead>
                    <tr>
                      <th scope="col">Index</th>
                      <th scope="col">Name</th>
                      <th scope="col">Units</th>
                      <th scope="col">Theme</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <th scope="row">
                          <Link className="text-link" href={`/indices/${entry.id}`}>
                            <code>{entry.short_name ?? entry.id}</code>
                          </Link>
                        </th>
                        <td>{entry.title}</td>
                        <td>{entry.units || "—"}</td>
                        <td>{entry.theme}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}

          <section id="compound">
            <h2>
              Compound events <span className="theme-chip">{compound.length}</span>
            </h2>
            <p>
              Eight event types, each reported through five statistics. Event{" "}
              <em>days</em> and event <em>count</em> inherit the additive rule —
              a day, and the start of a run, each lie in exactly one month — while
              the three duration statistics are truncated at the boundary and are
              therefore not aggregable.
            </p>
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">Layer</th>
                  <th scope="col">Event</th>
                  <th scope="col">Metric</th>
                  <th scope="col">Aggregates by</th>
                </tr>
              </thead>
              <tbody>
                {compound.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">
                      <Link className="text-link" href={`/indices/${entry.id}`}>
                        <code>{entry.short_name ?? entry.id}</code>
                      </Link>
                    </th>
                    <td>{entry.event ?? "—"}</td>
                    <td>{entry.metric ?? "—"}</td>
                    <td>
                      <code>
                        {String(
                          entry.recombines_to_annual_by ??
                            entry.recombination ??
                            "—",
                        )}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
