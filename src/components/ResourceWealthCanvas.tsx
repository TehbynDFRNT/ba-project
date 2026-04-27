/*
  ResourceWealthCanvas — the top-level React island for the project.

  Two views, swapped via local state, so the whole project mounts as a
  single `client:only="react"` island (matching BA's
  ProductExplorerCanvas pattern):

    • GridView    — commodity index, sortable by reserves rank,
                    utilisation rank, or first-step capture rank.
    • DetailView  — single-commodity deep dive: 3D scene, scene
                    controls, AU stats + paragraph + economics, build
                    suggestion, sources.

  AppHeader sits ABOVE the conditional swap so the persistent page
  hero ("Resource Wealth: Making Our Own Luck" + intro paragraph)
  doesn't remount during navigation.
*/

import { useEffect, useState } from "react";
import AppHeader from "./AppHeader";
import GridView from "./GridView";
import DetailView from "./DetailView";
import { commodities } from "../data/commodities";

export default function ResourceWealthCanvas() {
  const [slug, setSlug] = useState<string | null>(null);

  // Scroll to top when the view switches so each page starts at the hero.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [slug]);

  const selected = slug ? commodities.find((c) => c.slug === slug) : null;

  return (
    <>
      <AppHeader />
      {selected ? (
        <DetailView commodity={selected} onBack={() => setSlug(null)} />
      ) : (
        <GridView onOpen={setSlug} />
      )}
    </>
  );
}
