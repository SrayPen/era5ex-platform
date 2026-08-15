import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="brand" href="/" aria-label="ERA5—EX home">
          <span className="brand-mark" aria-hidden="true">E×</span>
          <span>ERA5—EX</span>
        </Link>
        <nav aria-label="Primary navigation">
          <Link href="/#explorer">Explorer</Link>
          <Link href="/methods">Methods</Link>
          <Link href="/docs">Docs</Link>
          <a
            className="nav-doi"
            href="https://doi.org/10.6084/m9.figshare.31812172"
            target="_blank"
            rel="noreferrer"
          >
            DOI ↗
          </a>
        </nav>
      </div>
    </header>
  );
}
