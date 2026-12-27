import Link from "next/link";
import { ContactLink } from "./ContactLink";
import { PaperCitation, PAPER_URL } from "./PaperCitation";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell footer-top">
        <div>
          <Link className="brand brand-light" href="/">
            <span className="brand-mark" aria-hidden="true">E×</span>
            <span>ERA5-EX</span>
          </Link>
          <p>Global climate extremes, made inspectable.</p>
        </div>
        <div className="footer-links">
          <div>
            <span>Explore</span>
            <Link href="/workspace">Data workspace</Link>
            <Link href="/methods">Methods</Link>
            <Link href="/docs">Python &amp; R</Link>
          </div>
          <div>
            <span>Metadata</span>
            <a href="/catalog/indices.json">Indices JSON</a>
            <a href="/catalog/collections.json">Collections JSON</a>
          </div>
          <div>
            <span>Cite</span>
            <a href="https://doi.org/10.6084/m9.figshare.31812172">DOI record ↗</a>
            <a href={PAPER_URL} target="_blank" rel="noreferrer">Our paper ↗</a>
            <a href="/docs#license">License</a>
          </div>
        </div>
      </div>
      <div className="shell"><PaperCitation /></div>
      <div className="shell footer-bottom">
        <span>ERA5-EX · catalogue v1.0.0</span>
        <ContactLink />
        <span>1950–2025 · EPSG:4326 · 0.1°</span>
      </div>
    </footer>
  );
}
