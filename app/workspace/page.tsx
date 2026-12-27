import type { Metadata } from "next";
import Link from "next/link";
import indicesCatalog from "@/public/catalog/indices.json";
import collectionsCatalog from "@/public/catalog/collections.json";
import filesCatalog from "@/public/catalog/files.json";
import { Explorer } from "../components/Explorer";
import { SiteHeader } from "../components/SiteHeader";
import { SiteFooter } from "../components/SiteFooter";

export const metadata: Metadata = {
  title: "Data workspace",
  description: "Choose an extreme-climate index, select a region and time period, and browse read-only monthly and annual data in one workspace.",
};

export default async function Workspace(props: { searchParams?: Promise<{ tile?: string | string[] }> }) {
  const isStatic = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
  const query = !isStatic && props.searchParams ? await props.searchParams : {};
  const requested = typeof query.tile === "string" ? query.tile.split(",") : [];
  const selected = collectionsCatalog.tile_schema.tiles.filter(tile => requested.includes(tile.id)).map(tile => tile.id);
  return <main className="workspace-page">
    <SiteHeader />
    <div className="workspace-breadcrumb shell"><Link href="/">← Back to Earth</Link><span>SELECT · EXPLORE · UNDERSTAND</span></div>
    <Explorer indices={indicesCatalog.indices} collections={collectionsCatalog.collections} files={filesCatalog.files} tiles={collectionsCatalog.tile_schema.tiles} initialTileIds={selected.length ? selected : undefined} />
    <div className="workspace-resources shell"><span>Go deeper</span><Link href="/indices">All index definitions ↗</Link><Link href="/methods">Methods &amp; caveats ↗</Link></div>
    <SiteFooter />
  </main>;
}
