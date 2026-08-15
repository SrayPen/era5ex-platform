import type { Metadata } from "next";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "Install and use the ERA5—EX Python client, read the public catalog, and prepare a data release.",
};

export default function DocsPage() {
  return (
    <main>
      <SiteHeader />
      <section className="subpage-hero shell">
        <p className="eyebrow">Documentation · Python-first</p>
        <h1>A small client around a transparent manifest.</h1>
        <p>
          Browse without installing anything, or use the Python package for
          repeatable planning, cached transfer, xarray access, and point queries.
        </p>
      </section>

      <section className="docs-layout shell">
        <aside className="page-index" aria-label="Documentation sections">
          <span>Start here</span>
          <a href="#install">Install</a>
          <a href="#python">Python</a>
          <a href="#cli">Command line</a>
          <a href="#catalog">Catalog API</a>
          <a href="#publishing">Publishing</a>
          <a href="#license">License</a>
        </aside>

        <div className="prose-column docs-prose">
          <section id="install">
            <span className="prose-number">01</span>
            <h2>Install the local package</h2>
            <p>The client is self-contained under the project&apos;s <code>python/</code> directory.</p>
            <pre className="docs-code"><code>{`cd era5ex-platform
python -m pip install -e "python[xarray]"`}</code></pre>
          </section>

          <section id="python">
            <span className="prose-number">02</span>
            <h2>Plan first, then open</h2>
            <p>
              Planning resolves layers, temporal frequency, spatial coverage,
              expected size, and source availability before any transfer begins.
            </p>
            <pre className="docs-code"><code>{`from era5ex import Client

client = Client(
    catalog_url="./public/catalog",
    local_root="/path/to/ERA5-EX",
)

layers = client.list_indices(
    frequency="monthly",
    family="compound",
)

plan = client.plan_download(
    indices=["dry_hot.days", "wet_hot.days"],
    frequency="monthly",
    bbox=[100, 10, 120, 50],
    start="1991-01",
    end="2020-12",
)

print(plan.file_count, plan.total_bytes, plan.remote_file_count)
data = client.open(plan)`}</code></pre>
            <div className="inline-note">
              <strong>Remote behaviour</strong>
              <p>
                Downloads use cache, retry, resumable transfer, and checksum
                validation when those fields exist in the manifest. Assets with
                a null <code>href</code> fail clearly instead of guessing a URL.
              </p>
            </div>
          </section>

          <section id="cli">
            <span className="prose-number">03</span>
            <h2>Command line</h2>
            <pre className="docs-code"><code>{`era5ex indices --frequency monthly --family compound

era5ex plan \\
  dry_hot.days \\
  --frequency monthly \\
  --bbox 100 10 120 50 \\
  --start 1991-01 \\
  --end 2020-12`}</code></pre>
          </section>

          <section id="catalog">
            <span className="prose-number">04</span>
            <h2>Catalog endpoints</h2>
            <div className="endpoint-list">
              <a href="/catalog/indices.json"><code>GET /catalog/indices.json</code><span>Definitions, units, availability, caveats</span></a>
              <a href="/catalog/collections.json"><code>GET /catalog/collections.json</code><span>Temporal collections and 20° grid schema</span></a>
              <a href="/catalog/files.json"><code>GET /catalog/files.json</code><span>100 validated source objects and publication state</span></a>
              <a href="/catalog/availability.json"><code>GET /catalog/availability.json</code><span>Explicit monthly / annual matrix</span></a>
            </div>
          </section>

          <section id="publishing">
            <span className="prose-number">05</span>
            <h2>Connect the public data mirror</h2>
            <p>
              The current portal publishes metadata, not the 57.69 GiB NetCDF
              payload. To complete remote delivery without changing the client
              or UI contract:
            </p>
            <ol className="ordered-list">
              <li>Choose a durable object store and immutable release prefix.</li>
              <li>Upload the 100 ready assets; do not upload the two excluded partial files.</li>
              <li>Record content checksums and public HTTPS URLs.</li>
              <li>Regenerate <code>files.json</code> with <code>published: true</code> and populated <code>href</code>.</li>
              <li>Run both catalog checks and Python integration tests before announcing the mirror.</li>
            </ol>
          </section>

          <section id="license">
            <span className="prose-number">06</span>
            <h2>License and citation</h2>
            <p>
              The Figshare release is licensed under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> and
              links every layer to DOI <a href="https://doi.org/10.6084/m9.figshare.31812172.v3">10.6084/m9.figshare.31812172.v3</a>.
              ERA5/Copernicus source attribution should remain alongside the
              derived dataset citation in downstream products.
            </p>
          </section>
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}
