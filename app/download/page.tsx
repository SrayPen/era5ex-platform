import type { Metadata } from "next";
import Link from "next/link";
import filesCatalog from "@/public/catalog/files.json";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { humanBytes } from "../indices/recombination";

export const metadata: Metadata = {
  title: "Download",
  description:
    "How ERA5-EX files are addressed, how to point the client at a host, and how to serve the release from your own server.",
};

const FILES = filesCatalog.files as ReadonlyArray<Record<string, unknown>>;

export default function DownloadPage() {
  const byFrequency = new Map<string, { count: number; bytes: number }>();
  for (const file of FILES) {
    const freq = String(file.frequency ?? "other");
    const prev = byFrequency.get(freq) ?? { count: 0, bytes: 0 };
    byFrequency.set(freq, {
      count: prev.count + 1,
      bytes: prev.bytes + (typeof file.bytes === "number" ? file.bytes : 0),
    });
  }
  const served = FILES.filter((f) => Boolean(f.published)).length;

  return (
    <main>
      <SiteHeader />

      <section className="subpage-hero shell">
        <p className="eyebrow">Download · storage keys and endpoints</p>
        <h1>One stable key per file, one configurable host.</h1>
        <p>
          Every file has a storage key that never changes. The host is supplied
          separately, so the catalogue can be published before a host exists —
          and so any mirror can serve the same catalogue without regenerating it.
        </p>
      </section>

      <section className="docs-layout shell">
        <aside className="page-index" aria-label="Sections">
          <span>Sections</span>
          <a href="#addressing">Addressing</a>
          <a href="#configure">Point the client</a>
          <a href="#serve">Serve it yourself</a>
          <a href="#reading">Reading the files</a>
          <a href="#status">What is served today</a>
        </aside>

        <div className="prose-column docs-prose">
          <section id="addressing">
            <span className="prose-number">01</span>
            <h2>Addressing</h2>
            <p>
              A download URL is the endpoint joined to the storage key. Nothing
              else is encoded in the path.
            </p>
            <pre className="docs-code">
              <code>{`url = <endpoint> + "/" + <storage_key>

global/monthly/TX90p_monthly.nc
global/annual/TXx_1950_2025.nc`}</code>
            </pre>
            <p>
              The endpoint is resolved in this order, highest first: an{" "}
              <code>href</code> already present in the catalogue, the client
              argument <code>data_base_url</code>, then the environment variable{" "}
              <code>ERA5EX_DATA_BASE_URL</code>. A catalogue href wins so that a
              mirror setting cannot silently override an authoritative address.
            </p>
            <p className="inline-note">
              When none of the three is set the client raises an error naming all
              three ways out, rather than returning an empty result. Listed and
              downloadable are two separate facts, and the catalogue reports them
              separately.
            </p>
          </section>

          <section id="configure">
            <span className="prose-number">02</span>
            <h2>Point the client at a host</h2>
            <pre className="docs-code">
              <code>{`# per call
client = Client(data_base_url="https://your-host.example/era5ex")

# or for the whole session
export ERA5EX_DATA_BASE_URL=https://your-host.example/era5ex
era5ex plan TXx --frequency monthly

# or read a copy you already have on disk, offline
client = Client(local_root="/mnt/era5ex")`}</code>
            </pre>
            <p>
              <code>local_root</code> lets the same analysis script run against a
              local copy and against a server without changing anything else.
            </p>
            <p>
              Every catalogue entry carries a <code>sha256</code> alongside its
              byte count, and the client verifies both before accepting a file.
              Size alone cannot see corruption that preserves length — a single
              flipped byte keeps the file exactly as long — so the digest is what
              actually protects a 62 GB transfer.
            </p>
          </section>

          <section id="serve">
            <span className="prose-number">03</span>
            <h2>Serve it yourself</h2>
            <p>
              The release is static files, so any web server will do. Two
              settings matter: <strong>range requests</strong>, without which the
              client cannot resume an interrupted transfer, and a{" "}
              <strong>correct media type</strong> for NetCDF.
            </p>
            <pre className="docs-code">
              <code>{`# /etc/nginx/conf.d/era5ex.conf
types { application/x-netcdf nc; }

server {
    listen 443 ssl http2;
    server_name your-host.example;

    location /era5ex/ {
        alias /srv/era5ex/;

        # resume support: nginx serves ranges for static files by default,
        # but say so explicitly and do not let compression disable it
        add_header Accept-Ranges bytes;
        gzip off;

        # NetCDF is already compressed internally (zlib level 4)
        sendfile on;
        tcp_nopush on;

        # let the browser-based explorer read the catalogue cross-origin
        add_header Access-Control-Allow-Origin "*";
        add_header Access-Control-Allow-Methods "GET, HEAD, OPTIONS";
        add_header Access-Control-Allow-Headers "Range";
        add_header Access-Control-Expose-Headers "Content-Length, Content-Range, Accept-Ranges";

        autoindex off;
    }
}`}</code>
            </pre>
            <p>
              Lay the files out so that the path under the location block matches
              the storage key exactly:
            </p>
            <pre className="docs-code">
              <code>{`/srv/era5ex/
  global/
    monthly/   TX90p_monthly.nc, ...
    annual/    TXx_1950_2025.nc, ...`}</code>
            </pre>
            <p className="caveat">
              Verify range support before announcing the endpoint — a server that
              silently ignores <code>Range</code> will appear to work until a
              large transfer is interrupted, and will then restart from zero:
            </p>
            <pre className="docs-code">
              <code>{`curl -sI -H "Range: bytes=0-1023" \\
  https://your-host.example/era5ex/global/monthly/TX90p_monthly.nc \\
  | grep -i -E "HTTP/|content-range|accept-ranges"

# expected: HTTP/2 206  and  Content-Range: bytes 0-1023/...`}</code>
            </pre>
          </section>

          <section id="reading">
            <span className="prose-number">04</span>
            <h2>Reading the files</h2>
            <p>
              Counted indices carry <code>units = days</code>. xarray reads that
              as a duration and returns <code>timedelta64</code>, which then
              fails or quietly changes dtype in arithmetic. Disable it:
            </p>
            <pre className="docs-code">
              <code>{`ds = xr.open_dataset(path, decode_timedelta=False)`}</code>
            </pre>
            <p>
              The client already does this for you; the note is for anyone
              opening the files directly. Longitudes run 0–359.9°E, latitudes
              descend from 90 to −90, and missing values are <code>NaN</code>{" "}
              rather than zero — except in the compound{" "}
              <code>days</code> and <code>count</code> layers, where ocean is
              stored as 0 and a land mask must be applied before any area
              average.
            </p>
            <p>
              <Link className="text-link" href="/indices">
                Each index page
              </Link>{" "}
              states how that layer aggregates to its annual value.
            </p>
          </section>

          <section id="status">
            <span className="prose-number">05</span>
            <h2>What is served today</h2>
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">Frequency</th>
                  <th scope="col">Files</th>
                  <th scope="col">Volume</th>
                </tr>
              </thead>
              <tbody>
                {[...byFrequency.entries()].map(([freq, v]) => (
                  <tr key={freq}>
                    <th scope="row">{freq}</th>
                    <td>{v.count}</td>
                    <td>{humanBytes(v.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {served === 0 ? (
              <p className="caveat">
                No endpoint is configured in the published catalogue yet, so
                every entry lists as available metadata without a download
                address. Set <code>data_base_url</code> against your own host, or
                take the release from the DOI record, until the served endpoint
                is announced here.
              </p>
            ) : (
              <p>
                {served} of {FILES.length} catalogued files currently resolve to
                a download address.
              </p>
            )}
          </section>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
