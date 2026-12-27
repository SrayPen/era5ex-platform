import type { Metadata } from "next";
import collectionsCatalog from "@/public/catalog/collections.json";
import indicesCatalog from "@/public/catalog/indices.json";
import { AgentWorkflowDemo } from "./components/AgentWorkflowDemo";
import { EarthLanding } from "./components/EarthLanding";
import { EarthScrollytelling } from "./components/EarthScrollytelling";
import { SiteHeader } from "./components/SiteHeader";

export const metadata: Metadata = {
  title: { absolute: "ERA5-EX | Every extreme. One Earth." },
  description: "Explore Earth's extreme climate. Select a geographic grid on the globe, then open one workspace for indices, spatial selection, and data access.",
};

export default function Home() {
  return (
    <main className="globe-page">
      <SiteHeader dark />
      <EarthLanding tiles={collectionsCatalog.tile_schema.tiles} indices={indicesCatalog.indices} />
      <div className="home-agent-band">
        <div className="shell">
          <AgentWorkflowDemo variant="dark" lazyStart />
        </div>
      </div>
      <EarthScrollytelling />
    </main>
  );
}
