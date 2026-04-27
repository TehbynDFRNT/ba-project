/*
  GridView — the commodity index. Each card is bordered in the same
  0.5px bark tint as the page rails and splits into two zones: a top
  image panel with an inline "Ranked [coast-blue #N pill] [Name] Globally"
  line at the top and the commodity name at the bottom, and a 2-column
  metrics footer divided by a vertical rail — clay-red extraction
  intensity and bush-olive domestic processing, each with an uppercase
  mono supertext label. A full-sized legend above the grid explains
  all three pill colors; a sort bar below the legend reorders the grid
  by any of the three metrics.

  Heading font on the cards is the regular sans (font-bold) — the display
  heading font (RJ Afilador) is reserved for page-level headers.
*/

import { useMemo, useState } from "react";
import type { CommodityV2 } from "../data/commodities";
import { commodities } from "../data/commodities";

type SortKey = "rank" | "extraction" | "processing";

function RankPill({
  value,
  size = "sm",
}: {
  value: string;
  size?: "sm" | "lg";
}) {
  const cls =
    size === "lg"
      ? "px-3 py-1.5 text-[22px] lg:text-[26px]"
      : "px-2 py-1 text-[15px] lg:text-[17px]";
  return (
    <span className={`inline-flex items-center bg-coast font-bold leading-none text-mist ${cls}`}>
      {value}
    </span>
  );
}

function IntensityPill({
  value,
  size = "sm",
}: {
  value: string;
  size?: "sm" | "lg";
}) {
  const cls =
    size === "lg"
      ? "px-3 py-1.5 text-[22px] lg:text-[26px]"
      : "px-2 py-1 text-[15px] lg:text-[17px]";
  return (
    <span className={`inline-flex items-center bg-clay font-bold leading-none text-mist ${cls}`}>
      {value}
    </span>
  );
}

function ProcessingPill({
  value,
  size = "sm",
}: {
  value: string;
  size?: "sm" | "lg";
}) {
  const cls =
    size === "lg"
      ? "px-3 py-1.5 text-[22px] lg:text-[26px]"
      : "px-2 py-1 text-[15px] lg:text-[17px]";
  return (
    <span className={`inline-flex items-center bg-bush font-bold leading-none text-mist ${cls}`}>
      {value}
    </span>
  );
}

function CommodityCard({
  commodity,
  onOpen,
}: {
  commodity: CommodityV2;
  onOpen: (slug: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(commodity.slug)}
      className="group relative flex w-full flex-col border-[0.5px] border-[#463C2E4D] bg-sand text-left transition-colors hover:bg-khaki/60"
    >
      {/* Image section — keeps its own square aspect so the illustration
          renders at a consistent size regardless of how tall the title
          underneath grows. The rank pill floats absolutely over the
          top-left corner so it doesn't push the image down. */}
      {/* Image section — short aspect (5:4) keeps the card compact.
          Rank pill is its OWN ROW at the top so it doesn't visually
          overlap the image — the image area below it gets all the
          remaining vertical space and centres the illustration in
          that area only (not the whole section), which keeps the
          margins above and below the image even. Inset padding on
          the row + image area is tightened by ~20 % vs the original
          card so the card lands a touch shorter overall. */}
      <div className="relative flex aspect-[5/4] flex-col">
        <div className="z-[1] flex flex-wrap items-center gap-1.5 px-2.5 pt-2.5 lg:px-3 lg:pt-3">
          <RankPill value={commodity.reserves.rank === 99 ? "–" : `#${commodity.reserves.rank}`} />
          {/* The "Global X Deposits" eyebrow wraps onto the image at
              the 2-card mobile width and pushes the image too low.
              Hidden below lg — the commodity name beneath the image
              already conveys it. */}
          <span className="hidden font-mono text-[10px] uppercase tracking-tight text-bark/60 lg:inline">
            Global {commodity.name} Deposits
          </span>
        </div>
        <div className="flex flex-1 items-center justify-center px-2.5 pb-2.5 lg:px-3 lg:pb-3">
          <img
            src={commodity.imagery.image}
            alt=""
            className="aspect-square h-full w-auto max-w-[60%] object-contain"
            draggable={false}
          />
        </div>
      </div>

      {/* Title sits below the image section so it can grow naturally
          (e.g. "Mineral Sands" wraps to two lines on narrow widths)
          without being constrained by the card's aspect ratio. */}
      <div className="relative z-[1] px-3 pt-1 pb-4 font-bold text-[18px] leading-[105%] text-bark lg:px-4 lg:pt-1.5 lg:pb-5 lg:text-[20px]">
        {commodity.name}
      </div>

      <div className="grid grid-cols-2 border-t-[0.5px] border-[#463C2E4D]">
        <div className="flex flex-col items-center gap-1.5 p-2">
          <div className="font-mono text-[9px] uppercase tracking-tight text-bark/50">
            Utilisation
          </div>
          <IntensityPill value={commodity.extraction.rank === 99 ? "–" : `#${commodity.extraction.rank}`} />
        </div>
        <div className="flex flex-col items-center gap-1.5 border-l-[0.5px] border-[#463C2E4D] p-2">
          <div className="font-mono text-[9px] uppercase tracking-tight text-bark/50">
            Capture
          </div>
          <ProcessingPill value={!commodity.refined.auRank || commodity.refined.auRank === 99 ? "–" : `#${commodity.refined.auRank}`} />
        </div>
      </div>
    </button>
  );
}

function SortBar({
  value,
  onChange,
}: {
  value: SortKey;
  onChange: (key: SortKey) => void;
}) {
  const options: { key: SortKey; label: string }[] = [
    { key: "rank", label: "Deposit ranking" },
    { key: "extraction", label: "Utilisation" },
    { key: "processing", label: "Capture" },
  ];
  return (
    /* Mobile: "Sort by" eyebrow on its own line, then a 3-col grid of
       equal-width buttons below — wraps cleanly without an orphan
       button on a third row. Desktop keeps the inline flex row. */
    <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
      <span className="font-mono text-[10px] uppercase tracking-tight text-bark/50 lg:mr-1">
        Sort by
      </span>
      <div className="grid grid-cols-3 gap-2 lg:flex lg:flex-wrap lg:gap-2">
        {options.map((o) => {
          const active = value === o.key;
          return (
            <button
              key={o.key}
              type="button"
              onClick={() => onChange(o.key)}
              className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-tight transition-colors ${
                active
                  ? "bg-bark text-mist"
                  : "border-[0.5px] border-[#463C2E4D] bg-sand text-bark hover:bg-khaki/60"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="mb-6 flex flex-col gap-6 sm:flex-row sm:gap-10 lg:mb-8">
      <div className="flex items-center gap-4">
        <RankPill value="#1" size="lg" />
        <div>
          <div className="font-mono text-[10px] uppercase tracking-tight text-bark/50">
            Reserves rank
          </div>
          <div className="font-bold text-[13px] leading-[125%] text-bark lg:text-[14px]">
            Australia's position as percentage of global reserves
          </div>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <IntensityPill value="#4" size="lg" />
        <div>
          <div className="font-mono text-[10px] uppercase tracking-tight text-bark/50">
            Utilisation
          </div>
          <div className="font-bold text-[13px] leading-[125%] text-bark lg:text-[14px]">
            Australia's position as percentage of global supply
          </div>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <ProcessingPill value="#25" size="lg" />
        <div>
          <div className="font-mono text-[10px] uppercase tracking-tight text-bark/50">
            First-step capture
          </div>
          <div className="font-bold text-[13px] leading-[125%] text-bark lg:text-[14px]">
            Australia's position as percentage of global first-step processed supply
          </div>
        </div>
      </div>
    </div>
  );
}

/*
  EssaySection — longform editorial beneath the grid. Names the gap,
  then turns to what's changing and what's ahead. Reads as a layered
  argument so a visitor scrolling past the commodity grid lands on
  the framing the rest of the project explores.
*/
function EssaySection() {
  const blocks: { eyebrow: string; heading: string; body: string }[] = [
    {
      eyebrow: "01 · Utilisation",
      heading: "Reserves are the start. Production builds capability.",
      body: "Australia's reserve base is one of the largest in the world — a foundation other economies would build entire industries on. Higher-intensity extraction is how those reserves convert into jobs, skills, and supply chains. The geology is in place; the open question is the pace at which we draw on it as global demand for industrial inputs accelerates.",
    },
    {
      eyebrow: "02 · First-step capture",
      heading: "First-step processing is where the chain begins.",
      body: "Concentrating, smelting, refining — these are the steps where economic complexity compounds, and where the supply chains for batteries, magnets, chips and structural metals start. Onshoring more of that work converts existing extraction into the foundation for the heavy industries Australia wants to host next.",
    },
    {
      eyebrow: "03 · How the gap opened",
      heading: "The conditions that shaped the last two decades.",
      body: "Australia's processing footprint narrowed through the 2000s and 2010s as offshore producers scaled on cheaper power and longer-dated capital. Permitting timelines lengthened. Investment shifted toward faster paybacks. None of those conditions are permanent, and several are already moving in the other direction.",
    },
    {
      eyebrow: "04 · What's changing",
      heading: "Power, capital, and policy are aligning again.",
      body: "Renewables-backed industrial precincts are pricing energy-intensive refining competitively for the first time in two decades. The Future Made in Australia framework is concentrating patient capital around critical-minerals capacity. Long-dated offtake with allied buyers — the US, EU, Japan, Korea — is making the customer side bankable. The market that closed processing is opening it again.",
    },
    {
      eyebrow: "05 · What's ahead",
      heading: "The inputs to the next industrial era.",
      body: "Rare earths for magnets. Lithium and nickel for batteries. Silicon for chips. Tungsten, vanadium, and titanium for defence and aerospace. Allied economies are racing to onshore the chains for these inputs, and Australia holds world-leading reserves of nearly all of them. Extracting at pace and processing onshore positions the country as a sovereign supplier in the industries that define the decade ahead.",
    },
  ];

  return (
    <section className="grid-lines grid-lines--outer-only relative border-b-[0.5px] border-[#463C2E4D] bg-mist text-bark">
      <div className="relative z-[1] grid grid-cols-1 lg:grid-cols-[33.33%_33.33%_33.33%] lg:gap-0">
        {blocks.map((b, i) => {
          // Borders painted per-cell so they only appear at the same breakpoint the grid actually switches layout. The ::before rails on .grid-lines kick in at 901px but the grid only goes 3-col at lg: (1024px) — causing stray vertical rails in the 901–1023 gap.
          // Mobile: border-b on all but the last cell (stack dividers).
          // Desktop: column dividers via border-r on cells that aren't in the rightmost column; border-b only on top-row cells.
          const cls = [
            "flex flex-col border-[#463C2E4D] px-10 py-6 lg:p-10",
            i < 5 ? "border-b-[0.5px]" : "",
            i === 3 || i === 4 ? "lg:border-b-0" : "",
            i !== 2 && i !== 5 ? "lg:border-r-[0.5px]" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div key={b.eyebrow} className={cls}>
              <div className="font-mono text-[11px] uppercase leading-[130%] tracking-[-0.06em] text-bark/50">
                {b.eyebrow}
              </div>
              <h2 className="mt-3 text-[30px] font-bold leading-[95%] tracking-[-0.04em] lg:text-[42px]">
                {b.heading}
              </h2>
              <p className="mt-6 text-[16px] leading-[120%] tracking-[-0.02em] lg:text-[19px]">
                {b.body}
              </p>
            </div>
          );
        })}
        {/* Cell 6 — emphatic motto, the closer. */}
        <div className="flex items-center justify-center px-10 py-6 lg:p-10">
          <div className="text-center font-bold leading-[95%] text-[32px] lg:text-[45px]">
            We have the geology.
            <br />
            Let's build the industry.
          </div>
        </div>
      </div>
    </section>
  );
}

export default function GridView({
  onOpen,
}: {
  onOpen: (slug: string) => void;
}) {
  const [sort, setSort] = useState<SortKey>("rank");
  const items = useMemo(() => {
    const list = commodities.filter((c) => c.published);
    // All three sorts are by AU's global rank ascending — best (#1) first,
    // unranked (undefined) at the end.
    const ascByRank = (key: (c: CommodityV2) => number | undefined) =>
      (a: CommodityV2, b: CommodityV2) => {
        const ra = key(a) ?? Number.POSITIVE_INFINITY;
        const rb = key(b) ?? Number.POSITIVE_INFINITY;
        return ra - rb;
      };
    if (sort === "rank") {
      return [...list].sort(ascByRank((c) => c.reserves.rank));
    }
    if (sort === "extraction") {
      return [...list].sort(ascByRank((c) => c.extraction.rank));
    }
    return [...list].sort(ascByRank((c) => c.refined.auRank));
  }, [sort]);

  return (
    <>
      <section className="grid-lines grid-lines--outer-only relative border-b-[0.5px] border-[#463C2E4D] bg-mist text-bark">
        <div className="relative z-[1] px-5 pb-12 pt-6 lg:px-10 lg:pb-16 lg:pt-8">
          <Legend />
          <div className="-mx-5 mb-10 border-y-[0.5px] border-[#463C2E4D] px-5 py-5 lg:-mx-10 lg:mb-14 lg:px-10 lg:py-6">
            <SortBar value={sort} onChange={setSort} />
          </div>
          <div className="grid grid-cols-2 justify-center gap-3 lg:grid-cols-[repeat(auto-fill,256px)] lg:gap-4">
            {items.map((commodity) => (
              <CommodityCard
                key={commodity.slug}
                commodity={commodity}
                onOpen={onOpen}
              />
            ))}
          </div>
        </div>
      </section>
      <EssaySection />
    </>
  );
}
