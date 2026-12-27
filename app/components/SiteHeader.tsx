import Link from "next/link";

export function SiteHeader({ dark = false }: { dark?: boolean }) {
  return (
    <header className={`site-header${dark ? " site-header-dark" : ""}`}>
      <div className="shell header-inner">
        <Link className="brand" href="/" aria-label="ERA5-EX home">
          <span className="brand-mark" aria-hidden="true">E×</span>
          <span>ERA5-EX</span>
        </Link>
        <nav aria-label="Primary navigation">
          <Link href="/">Globe</Link>
          <Link href="/workspace">Workspace</Link>
          <Link href="/query">SQL Lab</Link>
          <Link href="/docs">Guide <span aria-hidden="true">↗</span></Link>
        </nav>
      </div>
    </header>
  );
}
