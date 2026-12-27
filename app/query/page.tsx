import type { Metadata } from "next";
import Link from "next/link";
import manifest from "@/public/duckdb/data/manifest.json";
import { SiteHeader } from "../components/SiteHeader";
import { SiteFooter } from "../components/SiteFooter";
import { SqlWorkbench } from "../components/SqlWorkbench";

export const metadata: Metadata = {
  title: "SQL Analytics (DuckDB-Wasm)",
  description:
    "Run read-only SQL analytics directly in your browser over 66 monthly and 34 annual ERA5-EX climate extreme layers using self-hosted DuckDB-Wasm.",
};

export default async function QueryPage(props: {
  searchParams?: Promise<{
    preset?: string;
    index?: string;
    frequency?: string;
    tiles?: string;
    start?: string;
    end?: string;
  }>;
}) {
  const isStatic = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
  const params = !isStatic && props.searchParams ? await props.searchParams : {};
  const frequency =
    params.frequency === "annual" || params.frequency === "monthly"
      ? params.frequency
      : undefined;
  const tiles =
    typeof params.tiles === "string" && params.tiles.trim()
      ? params.tiles
          .split(",")
          .map((t) => t.trim())
          .filter((t) => /^h\d\dv\d\d$/.test(t))
      : undefined;

  return (
    <main className="workspace-page duckdb-page">
      <SiteHeader />
      <div className="workspace-breadcrumb shell">
        <Link href="/workspace">← Back to Workspace</Link>
        <span>DUCKDB-WASM · IN-BROWSER SQL · READ-ONLY</span>
      </div>
      <SqlWorkbench
        manifest={manifest}
        initialPresetId={params.preset}
        workspaceSeed={
          params.index && frequency
            ? {
                indexId: params.index,
                frequency,
                tiles: tiles ?? [],
                start: params.start ?? (frequency === "monthly" ? "1950-01" : "1950"),
                end: params.end ?? (frequency === "monthly" ? "2025-12" : "2025"),
              }
            : undefined
        }
      />
      <div className="workspace-resources shell">
        <span>Go deeper</span>
        <Link href="/workspace">Data workspace ↗</Link>
        <Link href="/indices">All index definitions ↗</Link>
        <Link href="/methods">Methods &amp; caveats ↗</Link>
      </div>
      <SiteFooter />
    </main>
  );
}
