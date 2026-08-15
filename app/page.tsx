import type { Metadata } from "next";
import indicesCatalog from "@/public/catalog/indices.json";
import collectionsCatalog from "@/public/catalog/collections.json";
import filesCatalog from "@/public/catalog/files.json";
import { Explorer } from "./components/Explorer";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";

export const metadata: Metadata = {
  description:
    "Explore the ERA5—EX annual and monthly extreme-climate index collections from 1950–2025.",
};

const collectionByFrequency = Object.fromEntries(
  collectionsCatalog.collections.map((collection) => [
    collection.frequency,
    collection,
  ]),
);

export default function Home() {
  return (
    <main>
      <SiteHeader />

      <section className="hero shell" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">ERA5-derived global extremes · release 1.0</p>
          <h1 id="hero-title">
            Extreme climate,
            <br />
            <span>indexed.</span>
          </h1>
          <p className="hero-lede">
            One coherent catalogue for annual and monthly extreme-climate
            indices—definitions, availability, spatial planning, and code in
            the same place.
          </p>
          <div className="hero-actions">
            <a className="button button-primary" href="#explorer">
              Build a selection <span aria-hidden="true">↓</span>
            </a>
            <a
              className="button button-quiet"
              href="https://doi.org/10.6084/m9.figshare.31812172"
              target="_blank"
              rel="noreferrer"
            >
              View DOI record ↗
            </a>
          </div>
        </div>

        <div className="hero-ledger" aria-label="Dataset summary">
          <div className="ledger-heading">
            <span>Release ledger</span>
            <span className="status-dot">catalogue verified</span>
          </div>
          <dl>
            <div>
              <dt>Monthly layers</dt>
              <dd>{collectionByFrequency.monthly.available_layers}</dd>
            </div>
            <div>
              <dt>Annual layers</dt>
              <dd>{collectionByFrequency.annual.available_layers}</dd>
            </div>
            <div>
              <dt>Coverage</dt>
              <dd>1950—2025</dd>
            </div>
            <div>
              <dt>Grid</dt>
              <dd>0.1° global</dd>
            </div>
          </dl>
          <div className="ledger-foot">
            <span>100 validated NetCDF assets</span>
            <span>57.69 GiB</span>
          </div>
        </div>
      </section>

      <section className="status-ribbon" aria-label="Release status">
        <div className="shell status-ribbon-inner">
          <span><i className="live-mark" /> Catalogue ready</span>
          <span>100 source assets inventoried</span>
          <span>20° delivery grid specified</span>
          <span className="staging">Object mirror awaiting connection</span>
        </div>
      </section>

      <Explorer
        indices={indicesCatalog.indices}
        collections={collectionsCatalog.collections}
        files={filesCatalog.files}
        tiles={collectionsCatalog.tile_schema.tiles}
      />

      <section className="principles shell" id="about" aria-labelledby="principles-title">
        <div className="section-kicker">
          <span>02</span>
          <span>Why this catalogue</span>
        </div>
        <div className="principles-intro">
          <h2 id="principles-title">Definitions travel with the data.</h2>
          <p>
            Monthly extremes are not always miniature annual extremes. ERA5—EX
            exposes definition class, recombination rule, and known caveats at
            layer level so the statistically important differences are hard to
            miss.
          </p>
        </div>
        <div className="principle-grid">
          <article>
            <span className="principle-number">01 / 03</span>
            <h3>One registry</h3>
            <p>
              Sixty-six logical layers connect titles, units, variables,
              definitions, availability, and physical files.
            </p>
          </article>
          <article>
            <span className="principle-number">02 / 03</span>
            <h3>Explicit asymmetry</h3>
            <p>
              Annual compound data publish event days; monthly data add event
              counts and within-month duration statistics.
            </p>
          </article>
          <article>
            <span className="principle-number">03 / 03</span>
            <h3>Code-first access</h3>
            <p>
              The same manifest drives the portal and Python client, with R and
              command-line recipes generated from each selection.
            </p>
          </article>
        </div>
      </section>

      <section className="release-note">
        <div className="shell release-note-inner">
          <div>
            <p className="eyebrow">Publication boundary</p>
            <h2>Catalogue complete. Data delivery is storage-ready.</h2>
          </div>
          <p>
            The release inventory is built from the validated local collections.
            Public asset URLs intentionally remain empty until an object-storage
            destination is connected; the portal never invents a download link.
          </p>
          <a className="text-link" href="/docs#publishing">Read the publishing checklist →</a>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
