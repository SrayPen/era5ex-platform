import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { PaperCitation } from "../components/PaperCitation";

export const metadata: Metadata = {
  title: "Guide",
  description: "Browse monthly and annual ERA5-EX climate extremes in the read-only geographic atlas.",
};

export default function DocsPage() {
  return <main>
    <SiteHeader />
    <section className="subpage-hero shell">
      <p className="eyebrow">A guide to the atlas</p>
      <h1>One Earth. A closer look.</h1>
      <p>Pick a place, choose an index, and explore 76 years of climate extremes.</p>
    </section>
    <section className="docs-layout shell">
      <aside className="page-index" aria-label="Guide sections">
        <span>In this guide</span><a href="#browse">Browse the data</a><a href="#interpret">Read the charts</a><a href="#notebooks">Worked notebooks</a><a href="#python">Python reference</a><a href="#license">Citation &amp; contact</a>
      </aside>
      <div className="prose-column docs-prose">
        <section id="browse"><span className="prose-number">01</span><h2>A read-only data workspace</h2>
          <p>Rotate the <Link href="/">globe</Link>, choose a monthly index and a year/month, and view its spatial pattern. Click anywhere on the globe or select one of the 162 marked grids to see its monthly profile. The profile can show the selected year or the full record. The current map month is highlighted on the curve.</p>
          <p>Use <strong>Play months</strong> and <strong>Pause months</strong> to animate the data. Speeds range from 0.5× (two seconds per month) to 4× (a quarter-second per month). Playback loops from December 2025 to January 1950 and continues when you change the index. It waits for each frame to load and rests while the browser tab is hidden. The globe-rotation controls operate separately.</p>
          <p>The globe uses 1° display samples from the original 0.1° data. Curves use the original 0.1° cell nearest each planning-grid centre. The fixed colour scale uses the 2nd–98th percentiles across all months of that index; values beyond those bounds take the end colours. Ocean and missing data have no coloured overlay.</p>
          <p>Switch between 66 monthly layers and 34 annual layers. Both products cover 1950–2025. Advanced filters and metadata stay folded until you need them.</p>
          <p className="inline-note">This atlas supports browsing only. Original data files, notebook downloads, and exports are disabled by the server.</p>
        </section>
        <section id="interpret"><span className="prose-number">02</span><h2>Read the charts</h2>
          <p>Each chart shows actual index values sampled at a selected 20° grid centre on the original 0.1° grid. It is a point sample, not a spatial average. When several grids are selected, use the chart selector to switch centres. The centre, units and number of time steps appear alongside the chart.</p>
          <p>Ocean locations may have no land data. Compound event days and counts use a temperature-derived land reference so that ocean zeros are not presented as observations.</p>
          <p>For event-duration layers, a missing value can also mean that no event occurred in that month. It is not a zero-duration event.</p>
          <p>Annual values come from the annual product. They are not calculated by blindly summing or averaging the monthly series: each index has its own aggregation rule, and some cannot be recombined across month boundaries.</p>
          <p><Link href="/indices">Index definitions ↗</Link> &nbsp; <Link href="/methods">Methods &amp; caveats ↗</Link></p>
        </section>
        <section id="notebooks"><span className="prose-number">03</span><h2>Worked notebooks</h2>
          <p>Read two executed examples in the browser.</p>
          <h3><a href="/notebooks/era5ex_quickstart.html">Quickstart ↗</a></h3><p>Discover indices, read data with xarray, and recombine monthly values using the declared aggregation rule.</p>
          <h3><a href="/notebooks/era5ex_compound_events.html">Compound events and the land mask ↗</a></h3><p>Explore the eight compound event types and understand why ocean masking matters for event-day and event-count statistics.</p>
        </section>
        <section id="python"><span className="prose-number">04</span><h2>Python reference</h2>
          <p>The accompanying <code>era5ex</code> package supports local research workflows. It reads a separately obtained local dataset; this website does not provide a download endpoint.</p>
          <pre className="docs-code"><code>{`from era5ex import Client

client = Client(
    catalog_url="./catalog",
    local_root="/path/to/your/local/ERA5-EX",
)
series = client.point(
    110, 20,
    indices="TXx",
    frequency="monthly",
    time="2001-01:2020-12",
)`}</code></pre>
        </section>
        <section id="license"><span className="prose-number">05</span><h2>Citation &amp; contact</h2>
          <PaperCitation />
          <p>ERA5-EX Dataset v1.0, Figshare version 3. Data are licensed under CC BY 4.0. Please cite <a href="https://doi.org/10.6084/m9.figshare.31812172.v3">the dataset record ↗</a> when using the data.</p>
          <p><a href="mailto:pengshilei@isa.ac.cn">Contact: pengshilei@isa.ac.cn</a></p>
        </section>
      </div>
    </section>
    <SiteFooter />
  </main>;
}
