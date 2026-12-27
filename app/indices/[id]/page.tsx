import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import indicesCatalog from "@/public/catalog/indices.json";
import filesCatalog from "@/public/catalog/files.json";
import { SiteFooter } from "../../components/SiteFooter";
import { SiteHeader } from "../../components/SiteHeader";
import { RECOMBINATION, humanBytes } from "../recombination";

type Params = { id: string };

const INDICES = indicesCatalog.indices as ReadonlyArray<
  (typeof indicesCatalog.indices)[number]
>;

function findIndex(id: string) {
  const wanted = decodeURIComponent(id).toLowerCase();
  return INDICES.find((entry) => entry.id.toLowerCase() === wanted);
}

export function generateStaticParams(): Params[] {
  return INDICES.map((entry) => ({ id: entry.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { id } = await params;
  const entry = findIndex(id);
  if (!entry) return { title: "Index not found" };
  return {
    title: `${entry.short_name ?? entry.id} — ${entry.title}`,
    description: entry.definition,
  };
}

export default async function IndexDetailPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { id } = await params;
  const entry = findIndex(id);
  if (!entry) notFound();

  const rule = entry.recombines_to_annual_by ?? entry.recombination ?? null;
  const recomb = rule ? RECOMBINATION[rule] : null;
  const annual = entry.availability?.annual;
  const monthly = entry.availability?.monthly;

  // Definitions differ between frequencies only for the truncated spell indices;
  // showing one line when they agree keeps the page honest about that.
  const defAnnual = entry.definitions?.annual ?? entry.definition;
  const defMonthly = entry.definitions?.monthly ?? entry.definition;
  const definitionsDiffer = defAnnual !== defMonthly;

  const files = (filesCatalog.files as ReadonlyArray<Record<string, unknown>>)
    .filter((f) => String(f.index_id ?? f.layer_id) === entry.id)
    .map((f) => ({
      frequency: String(f.frequency ?? ""),
      filename: String(f.filename ?? f.basename ?? ""),
      bytes: typeof f.bytes === "number" ? f.bytes : null,
      storageKey: f.storage_key ? String(f.storage_key) : null,
      status: String(f.status ?? ""),
      published: Boolean(f.published),
    }));

  const variable = monthly?.variable ?? annual?.variable ?? entry.id;

  return (
    <main>
      <SiteHeader />

      <section className="subpage-hero shell">
        <p className="eyebrow">
          <Link className="text-link" href="/indices">
            ← All indices
          </Link>
          {" · "}
          {entry.family === "compound" ? "Compound event" : "Single index"} ·{" "}
          {entry.theme}
        </p>
        <h1>
          {entry.short_name ?? entry.id} — {entry.title}
        </h1>
        <p>{entry.definition}</p>
      </section>

      <section className="docs-layout shell">
        <aside className="page-index" aria-label="Sections">
          <span>On this page</span>
          <a href="#definition">Definition</a>
          <a href="#aggregation">Monthly to annual</a>
          <a href="#availability">Availability</a>
          <a href="#get">Get the data</a>
          <a href="#cite">Cite</a>
        </aside>

        <div className="prose-column docs-prose">
          <section id="definition">
            <span className="prose-number">01</span>
            <h2>Definition</h2>
            {definitionsDiffer ? (
              <>
                <p>
                  This index is <strong>defined differently</strong> at the two
                  frequencies, which is why the monthly value is published under
                  its own variable name.
                </p>
                <dl className="definition-list">
                  <dt>Annual</dt>
                  <dd>{defAnnual}</dd>
                  <dt>Monthly</dt>
                  <dd>{defMonthly}</dd>
                </dl>
              </>
            ) : (
              <p>
                {defAnnual} The definition is identical at both frequencies —
                only the aggregation window changes.
              </p>
            )}

            <dl className="metadata-list">
              <dt>Units</dt>
              <dd>{entry.units || "—"}</dd>
              <dt>Variable name</dt>
              <dd>
                <code>{variable}</code>
              </dd>
              <dt>Baseline period</dt>
              <dd>{entry.baseline_period ?? "—"}</dd>
              <dt>Time range</dt>
              <dd>
                {entry.time_range?.start_year}–{entry.time_range?.end_year} (
                {entry.time_range?.monthly_steps} months,{" "}
                {entry.time_range?.annual_steps} years)
              </dd>
            </dl>
          </section>

          <section id="aggregation">
            <span className="prose-number">02</span>
            <h2>Monthly to annual</h2>
            {recomb ? (
              <>
                <p>
                  Every variable carries a{" "}
                  <code>recombines_to_annual_by</code> attribute, so a user
                  holding a single file can tell how — or whether — its months
                  may be aggregated. For this index the value is{" "}
                  <code>{rule}</code>.
                </p>
                <div className="release-note">
                  <div className="release-note-inner">
                    <p>
                      <strong>{recomb.title}</strong>
                    </p>
                    <p>{recomb.description}</p>
                    {recomb.formula ? (
                      <pre className="docs-code">
                        <code>{recomb.formula}</code>
                      </pre>
                    ) : null}
                  </div>
                </div>
                {rule === "none" ? (
                  <p className="caveat">
                    Summing or maximising the twelve monthly values does{" "}
                    <strong>not</strong> give the annual value, and no error is
                    raised if you try. Take the annual figure from the annual
                    product instead.
                  </p>
                ) : null}
              </>
            ) : (
              <p>No recombination rule is declared for this layer.</p>
            )}
          </section>

          <section id="availability">
            <span className="prose-number">03</span>
            <h2>Availability</h2>
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">Frequency</th>
                  <th scope="col">Available</th>
                  <th scope="col">Variable</th>
                  <th scope="col">Scope</th>
                </tr>
              </thead>
              <tbody>
                {(["annual", "monthly"] as const).map((freq) => {
                  const a = entry.availability?.[freq];
                  return (
                    <tr key={freq}>
                      <th scope="row">{freq}</th>
                      <td>{a?.available ? "yes" : "no"}</td>
                      <td>{a?.variable ? <code>{a.variable}</code> : "—"}</td>
                      <td>{a?.definition_scope ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {files.length ? (
              <>
                <h3>Files</h3>
                <table className="comparison-table">
                  <thead>
                    <tr>
                      <th scope="col">Frequency</th>
                      <th scope="col">File</th>
                      <th scope="col">Size</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((f) => (
                      <tr key={`${f.frequency}:${f.filename}`}>
                        <td>{f.frequency}</td>
                        <td>
                          <code>{f.filename}</code>
                        </td>
                        <td>{humanBytes(f.bytes)}</td>
                        <td>{f.published ? f.status : `${f.status} (not yet served)`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : null}

            {entry.caveats?.length ? (
              <>
                <h3>Caveats</h3>
                <ul className="caveat-list">
                  {entry.caveats.map((c: string) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>

          <section id="get">
            <span className="prose-number">04</span>
            <h2>Get the data</h2>
            <p>
              Point the client at the server that hosts the files, then plan
              before you transfer — planning resolves the exact file list and
              total size without moving any bytes.
            </p>
            <pre className="docs-code">
              <code>{`from era5ex import Client

client = Client(data_base_url="https://<your-host>/era5ex")

plan = client.plan_download(
    index="${entry.id}",
    frequency="${monthly?.available ? "monthly" : "annual"}",
)
print(plan.file_count, plan.total_bytes)

paths = client.download(plan, destination="./data")
ds = client.open(plan)`}</code>
            </pre>
            <p>Or from the command line:</p>
            <pre className="docs-code">
              <code>{`era5ex --data-base-url https://<your-host>/era5ex \\
  plan ${entry.id} --frequency ${monthly?.available ? "monthly" : "annual"}`}</code>
            </pre>
            <p className="inline-note">
              Reading any counted index (<code>units = days</code>) requires{" "}
              <code>decode_timedelta=False</code>; the client sets this for you,
              and <Link className="text-link" href="/download">the download page</Link>{" "}
              explains why it matters when you open files yourself.
            </p>
          </section>

          <section id="cite">
            <span className="prose-number">05</span>
            <h2>Cite</h2>
            <p>
              Released under {entry.license?.name ?? "CC BY 4.0"}. Cite the
              versioned DOI so the exact release you used stays resolvable.
            </p>
            <pre className="docs-code">
              <code>{`ERA5-EX: global 0.1° extreme climate indices, ${entry.time_range?.start_year}–${entry.time_range?.end_year}.
Version ${entry.version ?? "1.0"}. ${entry.version_doi_url ?? entry.doi ?? ""}`}</code>
            </pre>
          </section>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
