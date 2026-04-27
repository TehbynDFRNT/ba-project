/*
  DetailView — single-commodity page.

  Layout
  ------
  Desktop (lg+): a 33/33/33 grid split horizontally by a full-width
  rule. TOP-left two thirds carry the title + Core canvas + scene
  controls; TOP-right third carries the country comparison panel
  (scenes 0/1) or the "What We Should Build" panel (scene 2). BOTTOM
  three thirds carry the Assessing-Australia blurb + AU stats, the
  Economics column, and the Sources column.

  Mobile (single column): the page collapses into one stack — canvas,
  scene controls, Assessing-Australia content (incl. economics), the
  "What We Should Build" panel (scene 2 only), then Sources. The
  utilisation-leader column is dropped on mobile entirely; horizontal
  rules separate the build panel and sources from the content above.

  Scene state
  -----------
  `scene` is a 0|1|2 integer held in DetailView state and threaded into
  Core. On scene change the side panels re-resolve via `resolveSide`
  (which returns this scene's stats / paragraph / economics) and a
  fade-out → swap → fade-in plays via `useFadeOnChange` for each
  content slot. Scene 2 only exists when the commodity has Phase 3
  segments wired in `commodities.ts`.

  Back bar on top is a slim bark strip. The main section uses the
  `grid-lines--no-left-inner` BA helper so only the outer rails + 66%
  divider show, matching the grid page's column rails.
*/

import { useEffect, useState } from "react";
import Core from "./Core";
import NationShape from "./NationShape";
import type { CommodityV2 } from "../data/commodities";
import {
  formatAUD,
  formatPct,
  formatVolume,
  currentExportValueAUD,
  phase2ScenarioValueAUD,
  phase2ScenarioVolume,
  phase2UpliftAUD,
  auIntensityPct,
  utilLeaderIntensityPct,
  relativeUtilisationPct,
  REFINED_HYPOTHETICAL_PCT,
  hasPhase3Data,
  phase3RefiningPoolVolume,
  phase3SegmentVolume,
  phase3SegmentValueAUD,
  phase3SegmentCurrentValueAUD,
  phase3TotalRevenueAUD,
  phase3CurrentExportValueAUD,
  phase3RawRemainderValueAUD,
  phase3RawCurrentValueAUD,
} from "../data/commodities";

// Scene count is 3 only when the commodity has Phase 3 segments wired
// (sharePct + priceUSD set). Otherwise the commodity stops at scene 1
// and the next/back controls cap at 2 of 2.
function sceneCount(c: CommodityV2): number {
  return hasPhase3Data(c) ? 3 : 2;
}

function padded(n: number) {
  return String(n).padStart(2, "0");
}

/* FADE_MS — duration of the side-column fade-out, content swap, fade-in.
   Long enough to read, short enough to keep pace with the Core scene
   transitions (which sit in the ~1.9s range for scene 1 → 2). */
const FADE_MS = 420;
/* FADE_EASING — symmetric ease-in-out so the content settles in and out
   gently rather than snapping. Cubic-bezier(0.65, 0, 0.35, 1) is the
   stock CSS `ease-in-out` profile. */
const FADE_EASING = "cubic-bezier(0.65, 0, 0.35, 1)";

/* Fade-out → swap → fade-in whenever `key` changes. The caller reads back
   `stable` — the payload currently painted — so they can compute fresh
   scene-derived data every render without the new payload flashing mid-fade.

   Key is a string (not a derivation function) so the effect deps stay
   referentially stable; otherwise every render of the host would cancel
   and reschedule the timeout, and the fade-in would never land. */
function useFadeOnChange<T>(value: T, key: string) {
  const [stable, setStable] = useState<{ value: T; key: string }>({
    value,
    key,
  });
  const [opacity, setOpacity] = useState(1);

  useEffect(() => {
    if (key === stable.key) return;
    setOpacity(0);
    const t = setTimeout(() => {
      setStable({ value, key });
      setOpacity(1);
    }, FADE_MS);
    return () => clearTimeout(t);
    // `value` intentionally omitted — we only react to key changes. The
    // value closed over in setTimeout comes from the render that triggered
    // the key flip, which is exactly the payload we want to paint on
    // fade-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stable.key]);

  return { stable: stable.value, opacity };
}

/* Side-column content per scene. Returns everything the right column, the
   paragraph block and the economics block need. Each scene tag identifies
   whether the content actually changed from the last scene — the UI uses
   that to skip fading when nothing is different (e.g. scene 0 → 1 keeps the
   same extraction benchmark and paragraph). */
type StatShape = { label: string; value: string };
/* PillColor mirrors the cylinder accent for each scene so the rank pill
   beside the title / country reads as part of the same colour language as
   the Core viz: coast = endowment, clay = utilisation, bush = capture. */
type PillColor = "coast" | "clay" | "bush";
type SceneSide = {
  title: string; // h2 caption beneath the scene controls
  auRank?: number; // AU's rank for the metric this scene focuses on
  benchmarkRank?: number; // benchmark country's rank for the same metric
  pillColor: PillColor;
  benchmarkLabel: string;
  benchmarkCountryCode: string;
  stats: StatShape[];
  // Mirror of `stats` with AU's values. Rendered under the left h2 so
  // the page reads as a parallel comparison: AU on the left, benchmark
  // on the right, same labels in the same positions.
  auStats: StatShape[];
  panel: {
    eyebrow: string;
    value: string;
    narrative: string;
    barPct: number;
  };
  blurb: string;
  economicsStats: StatShape[]; // always 3 — current, scenario, uplift
  economicsPriceBasis: string;
  economicsBenchmarkLabel: string;
};

/* Describe the reserve-base relationship between AU and the benchmark in
   a single phrase. Used inside panel narratives so the sentence doesn't
   assert "smaller reserve base" when AU's actually the smaller holder. */
function reserveBaseClause(auValue: number, benchValue: number): string {
  if (benchValue <= 0) return "from a comparable reserve base";
  const ratio = auValue / benchValue;
  if (ratio >= 1.2) return "from a smaller reserve base";
  if (ratio <= 0.8) return "from a larger reserve base";
  return "from a comparable reserve base";
}

function resolveSide(scene: number, commodity: CommodityV2): SceneSide {
  const { reserves, extraction, utilLeader, pricing } = commodity;
  const extractionBench = utilLeader.country;
  const baseClause = reserveBaseClause(
    reserves.value,
    utilLeader.reserveValue,
  );

  // Extraction stats (scene 1) — cached because scene 2 re-uses the
  // structure when Phase B numbers aren't modelled separately. The
  // "If AU matched" + "Uplift" pair only renders when there's an actual
  // scenario to compare against; brown coal sits at all-zero so the
  // whole comparison section drops out, leaving just "Current export
  // value".
  const phaseAComparable =
    phase2ScenarioValueAUD(commodity) !== 0 || phase2UpliftAUD(commodity) !== 0;
  const extractionEconomics: StatShape[] = [
    {
      label: "Current export value",
      value: formatAUD(currentExportValueAUD(commodity)),
    },
  ];
  if (phaseAComparable) {
    extractionEconomics.push(
      {
        label: `If AU matched ${extractionBench}`,
        value: formatAUD(phase2ScenarioValueAUD(commodity)),
      },
      {
        label: "Annual uplift forgone",
        value: formatAUD(phase2UpliftAUD(commodity)),
      },
    );
  }

  // Deposit worth (scene 0) — the "ground value" of the known reserves.
  // Derives the implicit market price per unit from the Phase A scenario
  // (scenario = AU reserves × benchmark intensity × price), then
  // multiplies through. Falls back to just the share stat when price
  // isn't modelled (e.g. brown coal, shale oil where the scenario is 0).
  const derivedPricePerUnitAUD =
    phase2ScenarioValueAUD(commodity) > 0 && utilLeaderIntensityPct(commodity) > 0
      ? phase2ScenarioValueAUD(commodity) /
        ((reserves.value * utilLeaderIntensityPct(commodity)) / 100)
      : 0;
  const auDepositWorthAUD = reserves.value * derivedPricePerUnitAUD;
  const benchDepositWorthAUD =
    utilLeader.reserveValue * derivedPricePerUnitAUD;
  const depositEconomics: StatShape[] =
    derivedPricePerUnitAUD > 0
      ? [
          {
            label: "Estimated AU deposit value",
            value: formatAUD(auDepositWorthAUD),
          },
          {
            label: `${extractionBench} deposit value`,
            value: formatAUD(benchDepositWorthAUD),
          },
        ]
      : [
          {
            label: "AU share of global",
            value: `${reserves.worldSharePct}%`,
          },
        ];
  const depositEconomicsPriceBasis =
    derivedPricePerUnitAUD > 0
      ? `Estimated as reserves × current market price (derived from the Phase A scenario). Illustrative only — a full reserve base can't be extracted in a single year. ${pricing.basis}`
      : `${commodity.name} isn't modelled as a tradeable export commodity (no Phase A scenario value), so deposit worth isn't shown.`;

  if (scene === 0) {
    // Endowment — reserves comparison. Right column still frames vs the
    // extraction benchmark country (data model doesn't carry a separate
    // reserves leader), but stats pivot to the reserve side.
    const auSharePct = reserves.worldSharePct;
    const benchSharePct = reserves.value
      ? (utilLeader.reserveValue / reserves.value) * reserves.worldSharePct
      : 0;
    const ratio = utilLeader.reserveValue
      ? (reserves.value / utilLeader.reserveValue) * 100
      : 0;
    const auIsLarger = reserves.value >= utilLeader.reserveValue;
    const multiple = (
      auIsLarger
        ? reserves.value / (utilLeader.reserveValue || 1)
        : utilLeader.reserveValue / (reserves.value || 1)
    ).toFixed(1);
    return {
      title: `Our ${commodity.name} Endowment`,
      auRank: reserves.rank,
      benchmarkRank: utilLeader.reserveRank,
      pillColor: "coast",
      benchmarkLabel: extractionBench,
      benchmarkCountryCode: utilLeader.countryCode,
      stats: [
        {
          label: "Reserves",
          value: formatVolume(utilLeader.reserveValue, utilLeader.reserveUnit),
        },
        {
          label: "% of Global",
          value: `${benchSharePct.toFixed(1)}%`,
        },
      ],
      auStats: [
        {
          label: "Reserves",
          value: formatVolume(reserves.value, reserves.unit),
        },
        {
          label: "% of Global",
          value: `${auSharePct}%`,
        },
      ],
      panel: {
        eyebrow: "AU vs benchmark reserves",
        value: formatPct(ratio, 0),
        // Single template — no ahead/behind branching and no reserve-
        // base qualifier that could contradict itself. Same structure
        // as the scene 1 & 2 narratives so line counts match.
        narrative: `AU holds ${multiple}× ${extractionBench}'s known reserves on record.`,
        barPct: Math.min(100, ratio),
      },
      blurb: commodity.sceneBlurbs?.[0] ?? commodity.blurb,
      economicsStats: depositEconomics,
      economicsPriceBasis: depositEconomicsPriceBasis,
      economicsBenchmarkLabel: extractionBench,
    };
  }

  if (scene === 1) {
    // One unified narrative — just the reserve-adjusted ratio. No
    // branching on ahead/behind, no commodity-specific carve-outs, no
    // reserve-base qualifier (the ratio is already reserve-adjusted, so
    // asserting "from a smaller/larger base" was redundant AND often
    // contradictory for commodities where AU leads). Same length every
    // time, so the panel doesn't jitter between commodities.
    const narrative = `AU extracts at ${formatPct(
      relativeUtilisationPct(commodity),
      0,
    )} of ${extractionBench}'s reserve-adjusted intensity.`;
    return {
      title: "Maximising Utilisation",
      auRank: extraction.rank,
      benchmarkRank: utilLeader.extractionRank,
      pillColor: "clay",
      benchmarkLabel: extractionBench,
      benchmarkCountryCode: utilLeader.countryCode,
      stats: [
        {
          label: "Extraction",
          value: formatVolume(utilLeader.extractionVolume, reserves.unit),
        },
        {
          label: "Utilisation",
          value: formatPct(utilLeaderIntensityPct(commodity), 2),
        },
      ],
      auStats: [
        {
          label: "Extraction",
          value: formatVolume(extraction.volume, reserves.unit),
        },
        {
          label: "Utilisation",
          value: formatPct(auIntensityPct(commodity), 2),
        },
      ],
      panel: {
        eyebrow: "Relative utilisation",
        value: formatPct(relativeUtilisationPct(commodity), 0),
        narrative,
        barPct: Math.min(100, relativeUtilisationPct(commodity)),
      },
      blurb: commodity.sceneBlurbs?.[1] ?? commodity.blurb,
      economicsStats: extractionEconomics,
      economicsPriceBasis: pricing.basis,
      economicsBenchmarkLabel: extractionBench,
    };
  }

  // Scene 2 — Phase 3 refining hypothetical. The right column swaps to
  // a "What We Should Build" panel (Phase3RightPanel in DetailView),
  // so the benchmark fields here aren't displayed. We deliberately
  // INHERIT scene 1's benchmark identity (label + code + rank + stats
  // + dark uplift panel) so the fade hooks driving the comparison
  // panel keep their stable state on those scene-1 values. Otherwise,
  // when the user navigates back from scene 2 → scene 1, the panel
  // re-mounts showing whatever scene 2 last pushed (Australia) before
  // fading to the real Phase 2 leader — visible as a flicker.
  const segments = commodity.refined.segments ?? [];
  const refinedUnit = commodity.refined.volumeUnit ?? commodity.reserves.unit;
  const refiningPool = phase3RefiningPoolVolume(commodity);
  const currentRawAUD = currentExportValueAUD(commodity);
  const totalRevenueAUD = phase3TotalRevenueAUD(commodity);
  const upliftAUD = totalRevenueAUD - currentRawAUD;
  const scene1Side = resolveSide(1, commodity);
  // Refinement-phase AU stats. Sum AU's current refined output across
  // segments (in reserves.unit equivalents) and express it as a share
  // of mine output. Falls back to "—" when nothing is currently
  // refined onshore so the card still occupies its grid slot.
  const currentRefinedVolume = segments.reduce(
    (a, s) => a + (s.currentAUVolume ?? 0),
    0,
  );
  const refinedSharePct =
    extraction.volume > 0
      ? (currentRefinedVolume / extraction.volume) * 100
      : 0;
  const phase3AuStats: StatShape[] = [
    {
      label: "First-step output",
      value:
        currentRefinedVolume > 0
          ? formatVolume(currentRefinedVolume, reserves.unit)
          : "—",
    },
    {
      label: "Capture rate",
      value:
        currentRefinedVolume > 0 ? formatPct(refinedSharePct, 2) : "—",
    },
  ];
  return {
    title: "Taking the Next Step",
    auRank: undefined,
    benchmarkRank: scene1Side.benchmarkRank,
    pillColor: "bush",
    benchmarkLabel: scene1Side.benchmarkLabel,
    benchmarkCountryCode: scene1Side.benchmarkCountryCode,
    // Inherit scene 1's right-column stats + panel — they're not
    // visible at scene 2 (Phase3RightPanel hides them), but keeping
    // them stable prevents the back-nav flicker described above. AU
    // stats however SWAP to refinement-relevant figures so the
    // Assessing-Australia row reads on-topic for scene 2.
    stats: scene1Side.stats,
    auStats: phase3AuStats,
    panel: scene1Side.panel,
    blurb:
      commodity.sceneBlurbs?.[2] ??
      commodity.refined.blurb ??
      commodity.blurb,
    economicsStats: [
      {
        label: "Current export value",
        value: formatAUD(currentRawAUD),
      },
      {
        label: `If AU refined ${REFINED_HYPOTHETICAL_PCT}% of mine output`,
        value: formatAUD(totalRevenueAUD),
      },
      {
        label: "Annual uplift forgone",
        value: formatAUD(upliftAUD),
      },
    ],
    economicsPriceBasis: pricing.basis,
    economicsBenchmarkLabel: "Australia",
  };
}

/* EconomicsDataTable — structured 2-col footer that exposes every input
   feeding the Economics column's AUD figures. Field on the left,
   value right-aligned. The AU primitives (reserves, production, FX)
   stay constant across scenes; only the scene-specific sub-grid
   (Phase A scenario / Phase 3 segment breakdown) fades on scene
   change. Hidden on mobile where the value cards alone are enough. */
type DataRow =
  | { kind: "section"; label: string }
  | { kind: "row"; label: string; value: string };

/* Helpers shared by EconomicsDataTable and the scene-specific section
   builder. */
const dt_usdPerUnit = (c: CommodityV2, n: number) =>
  `US$${n.toLocaleString("en-AU")}/${c.reserves.unit}`;
const dt_pct = (n: number) =>
  Number.isFinite(n) ? formatPct(n, 2) : "—";
const dt_yrVol = (v: number, u: string) =>
  Number.isFinite(v) ? `${formatVolume(v, u)}/yr` : "—";

/* Build the scene-specific portion of the table — everything BELOW the
   AU section. Pulled out so the surrounding fade wrapper can swap this
   block out as a unit on scene change while the AU rows above stay put. */
function sceneSpecificRows(c: CommodityV2, scene: number): DataRow[] {
  if (scene === 0) {
    return [
      { kind: "section", label: `Benchmark · ${c.utilLeader.country}` },
      {
        kind: "row",
        label: "Reserves",
        value: formatVolume(c.utilLeader.reserveValue, c.utilLeader.reserveUnit),
      },
    ];
  }
  if (scene === 1) {
    return [
      { kind: "section", label: `Utilisation leader · ${c.utilLeader.country}` },
      {
        kind: "row",
        label: "Reserves",
        value: formatVolume(c.utilLeader.reserveValue, c.utilLeader.reserveUnit),
      },
      {
        kind: "row",
        label: `Production (${c.utilLeader.extractionYear})`,
        value: dt_yrVol(c.utilLeader.extractionVolume, c.utilLeader.reserveUnit),
      },
      {
        kind: "row",
        label: "Extraction intensity",
        value: dt_pct(utilLeaderIntensityPct(c)),
      },
      { kind: "section", label: "Hypothetical" },
      {
        kind: "row",
        label: `AU at ${c.utilLeader.country} extraction rate`,
        value: dt_yrVol(phase2ScenarioVolume(c), c.reserves.unit),
      },
      {
        kind: "row",
        label: "= raw export value",
        value: formatAUD(phase2ScenarioValueAUD(c)),
      },
      { kind: "section", label: "Pricing" },
      {
        kind: "row",
        label: c.pricing.rawProduct,
        value: dt_usdPerUnit(c, c.pricing.rawUSD),
      },
      { kind: "row", label: "AUD/USD", value: c.pricing.fxAUDPerUSD.toFixed(3) },
    ];
  }
  // Scene 2 — Phase 3 refining hypothetical. One row per refined-product
  // segment (volume + value), plus the pricing rows.
  const segments = c.refined.segments ?? [];
  const rows: DataRow[] = [
    { kind: "section", label: `Hypothetical · ${REFINED_HYPOTHETICAL_PCT}% of mine output` },
    {
      kind: "row",
      label: "Refining pool",
      value: dt_yrVol(phase3RefiningPoolVolume(c), c.reserves.unit),
    },
  ];
  for (const seg of segments) {
    rows.push(
      { kind: "section", label: seg.label },
      {
        kind: "row",
        label: `Hypothetical volume (${seg.sharePct ?? 0}% share)`,
        value: dt_yrVol(phase3SegmentVolume(c, seg), c.reserves.unit),
      },
      {
        kind: "row",
        label: "= refined value",
        value: formatAUD(phase3SegmentValueAUD(c, seg)),
      },
      {
        kind: "row",
        label: "Current AU output",
        value: dt_yrVol(seg.currentAUVolume ?? 0, c.reserves.unit),
      },
      {
        kind: "row",
        label: "Unit price",
        value: `US$${(seg.priceUSD ?? 0).toLocaleString("en-AU")}/${c.reserves.unit}`,
      },
    );
  }
  rows.push(
    { kind: "section", label: "FX" },
    { kind: "row", label: "AUD/USD", value: c.pricing.fxAUDPerUSD.toFixed(3) },
  );
  return rows;
}

function renderRow(
  r: DataRow,
  i: number,
  opts: { noTopBorder?: boolean } = {},
) {
  if (r.kind === "section") {
    // The very first section in the whole table (Australia) has no top
    // border. Every other section — including the first section of the
    // scene-specific sub-grid — gets a hairline divider so the spacing
    // between sections stays uniform.
    const sep = opts.noTopBorder
      ? ""
      : "mt-3 border-t border-[#463C2E1A] pt-2";
    return (
      <div key={i} className={`col-span-2 text-bark/60 ${sep}`}>
        {r.label}
      </div>
    );
  }
  return (
    <div key={i} className="contents">
      <div className="truncate text-left text-bark/50">{r.label}</div>
      <div className="text-right text-bark/70">{r.value}</div>
    </div>
  );
}

/* EconomicsDataTable — AU rows render unchanged at every scene; the
   leader / hypothetical / pricing rows below fade as a group when scene
   flips. The fade wrapper paints the *stable* scene's rows during the
   fade-out so the user sees the OLD content fade away before the swap. */
function EconomicsDataTable({
  c,
  scene,
}: {
  c: CommodityV2;
  scene: number;
}) {
  const auRows: DataRow[] = [
    { kind: "section", label: "Australia" },
    {
      kind: "row",
      label: "Reserves",
      value: formatVolume(c.reserves.value, c.reserves.unit),
    },
    {
      kind: "row",
      label: `Production (${c.extraction.year})`,
      value: dt_yrVol(c.extraction.volume, c.reserves.unit),
    },
  ];

  // Scene-specific block — single fade keyed on scene so the whole
  // sub-table fades out, swaps, fades back in.
  const sceneFade = useFadeOnChange(scene, `econ-table:${c.slug}:${scene}`);
  const stableScene = sceneFade.stable;
  const sceneRows = sceneSpecificRows(c, stableScene);

  return (
    <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-tight">
      {/* AU rows always render unchanged. The first row (Australia
          section header) is the only section in the whole table without
          a top border — every section below it gets the hairline
          divider for consistent spacing. */}
      {auRows.map((r, i) => renderRow(r, i, { noTopBorder: i === 0 }))}
      {/* Scene-specific sub-grid; fades as a unit on scene change. */}
      <div
        className="col-span-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 transition-opacity"
        style={{
          opacity: sceneFade.opacity,
          transitionDuration: `${FADE_MS}ms`,
          transitionTimingFunction: FADE_EASING,
        }}
      >
        {sceneRows.map((r, i) => renderRow(r, i))}
      </div>
    </div>
  );
}

/* Scene 2 (Phase 3) right-panel. Replaces the country comparison with
   a "what should we build" suggestion: monospace eyebrow + facility
   title + 16:9 hero image + short paragraph. The image is optional —
   when missing we render a sand placeholder so the layout stays put. */
function Phase3RightPanel({
  suggestion,
}: {
  suggestion: { title: string; image?: string; paragraph: string };
}) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="font-mono text-[11px] uppercase tracking-tight text-bark/60">
          What we should build
        </div>
        <div className="text-[28px] font-bold leading-[95%] lg:text-[36px]">
          {suggestion.title}
        </div>
      </div>
      <div className="overflow-hidden rounded-md aspect-video w-full max-w-xl lg:max-w-none bg-sand/60">
        {suggestion.image ? (
          <img
            src={suggestion.image}
            alt={suggestion.title}
            className="h-full w-full object-cover"
          />
        ) : null}
      </div>
      <p className="text-paragraphs-mobile lg:text-paragraphs text-bark/85">
        {suggestion.paragraph}
      </p>
    </>
  );
}

/* Stat — single eyebrow-label + value card.
   - `accent` switches both label and value to the BA scene-accent hue
     (coast / clay / bush) so the cards visually echo the cylinder
     colour for the active scene. Without it, the card defaults to the
     bark on mist palette.
   - `compact` shrinks the value font and drops the value min-height.
     The label always reserves two lines (min-h-[2.6em]) so siblings
     stay baseline-aligned even when one wraps and another doesn't. */
function Stat({
  label,
  value,
  accent,
  compact = false,
}: {
  label: string;
  value: string;
  accent?: PillColor;
  compact?: boolean;
}) {
  // Explicit classname maps (not `text-${accent}`) so Tailwind's JIT
  // detects the classes at build time.
  const labelClr =
    accent === "clay"
      ? "text-clay/80"
      : accent === "bush"
        ? "text-bush/80"
        : accent === "coast"
          ? "text-coast/80"
          : "text-bark/45";
  const valClr =
    accent === "clay"
      ? "text-clay"
      : accent === "bush"
        ? "text-bush"
        : accent === "coast"
          ? "text-coast"
          : "text-bark";
  const valueMinH = compact ? "" : "min-h-[1.9em]";
  const valueMt = compact ? "mt-0.5" : "mt-1";
  const valueSize = compact
    ? "text-[22px] lg:text-[24px]"
    : "text-[28px] lg:text-[32px]";
  return (
    <div>
      <div
        className={`font-mono text-[10px] uppercase tracking-tight leading-[1.3] min-h-[2.6em] transition-colors duration-500 ${labelClr}`}
      >
        {label}
      </div>
      <div
        className={`${valueMt} ${valueMinH} ${valueSize} font-bold leading-[95%] transition-colors duration-500 ${valClr}`}
      >
        {value}
      </div>
    </div>
  );
}

export default function DetailView({
  commodity,
  onBack,
}: {
  commodity: CommodityV2;
  onBack: () => void;
}) {
  const { reserves, extraction, utilLeader, pricing } = commodity;
  const totalScenes = sceneCount(commodity);
  const [scene, setScene] = useState(0);
  const canBack = scene > 0;
  const canNext = scene < totalScenes - 1;

  // Scene-driven side content. Each element below has its *own* fade hook
  // keyed on its own content — only the pieces that actually differ between
  // scenes animate. Scene 0 → 1 keeps the country name and shape put (same
  // Kazakhstan) and only fades the two stats + panel. Scene 1 → 2 on uranium
  // fades everything because Kazakhstan → Canada flips country, shape, stat
  // contents, panel narrative, blurb and economics benchmark label.
  const side = resolveSide(scene, commodity);
  const nameFade = useFadeOnChange(side.benchmarkLabel, side.benchmarkLabel);
  const shapeFade = useFadeOnChange(
    side.benchmarkCountryCode,
    side.benchmarkCountryCode,
  );
  const stat0Key = `${side.stats[0].label}|${side.stats[0].value}`;
  const stat1Key = `${side.stats[1].label}|${side.stats[1].value}`;
  const stat0Fade = useFadeOnChange(side.stats[0], stat0Key);
  const stat1Fade = useFadeOnChange(side.stats[1], stat1Key);
  // AU mirror stats — rendered under the left h2 so the user sees AU's
  // numbers paired with the benchmark country's. Same fade pattern.
  const auStat0Key = `au:${side.auStats[0].label}|${side.auStats[0].value}`;
  const auStat1Key = `au:${side.auStats[1].label}|${side.auStats[1].value}`;
  const auStat0Fade = useFadeOnChange(side.auStats[0], auStat0Key);
  const auStat1Fade = useFadeOnChange(side.auStats[1], auStat1Key);
  const panelKey = `${side.panel.eyebrow}|${side.panel.value}|${side.panel.narrative}|${side.panel.barPct}`;
  const panelFade = useFadeOnChange(side.panel, panelKey);
  const blurbFade = useFadeOnChange(side.blurb, side.blurb);
  const titleFade = useFadeOnChange(side.title, side.title);
  // Economics: per-stat fades driven by stat CONTENT only. Identical text
  // across scenes (e.g. "Current export value" between scenes 1 and 2)
  // never triggers a fade — only the accent colour transitions, via
  // `transition-colors` on Stat. Slots that drop out (brown coal hides
  // scenario + uplift because there's no meaningful comparison) pad to
  // null so the wrapper still mounts and the fade plays in both
  // directions when the count changes.
  type EconPayload = StatShape | null;
  const econStat = (idx: number): EconPayload =>
    side.economicsStats[idx] ?? null;
  const econKey = (p: EconPayload, idx: number) =>
    p ? `${p.label}|${p.value}` : `empty:${idx}`;
  const econ0Fade = useFadeOnChange<EconPayload>(
    econStat(0),
    econKey(econStat(0), 0),
  );
  const econ1Fade = useFadeOnChange<EconPayload>(
    econStat(1),
    econKey(econStat(1), 1),
  );
  const econ2Fade = useFadeOnChange<EconPayload>(
    econStat(2),
    econKey(econStat(2), 2),
  );
  // Unified fade for the right column kind. Scene 2 swaps to the
  // "What We Should Build" panel, every other scene shows the country
  // comparison. Wrapping both branches in a single fade hook means the
  // outgoing panel fades to 0, swaps, and the incoming panel fades to
  // 1 — same rhythm as the side stats / blurb / economics fades.
  type RightPanelKind = "phase3" | "comparison";
  const rightPanelKind: RightPanelKind =
    scene === 2 && commodity.refined.buildSuggestion ? "phase3" : "comparison";
  const rightPanelFade = useFadeOnChange<RightPanelKind>(
    rightPanelKind,
    rightPanelKind,
  );

  // Inline helper for the per-element fade wrapper style. Keeping it
  // declared once avoids the verbose `{ opacity, transitionDuration,
  // transitionTimingFunction }` spread at every site.
  const fadeStyle = (opacity: number) => ({
    opacity,
    transitionDuration: `${FADE_MS}ms`,
    transitionTimingFunction: FADE_EASING,
  });

  return (
    <>
      {/* Back bar */}
      <section className="grid-lines relative border-b-[0.5px] border-[#463C2E4D] bg-mist text-bark">
        <div className="relative z-[1] px-5 py-5 lg:px-10">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 font-mono text-accents uppercase text-bark transition-opacity hover:opacity-70"
          >
            <span aria-hidden>&lt;</span>
            <span>Back</span>
          </button>
        </div>
      </section>

      {/* Main — 2/3 + 1/3 outer split, now SPLIT VERTICALLY by a
          full-width horizontal rule. Top row: left col-span-2 carries
          title + Core + scene controls; right col holds a COMPACT
          benchmark summary (name, map, stats, panel) sized to fit the
          same height as the Core block to its left. Rule spans the
          whole section. Bottom row: blurb/sources + economics fill the
          left two thirds; the right third is left empty so the rule
          reads as a clean horizontal divider across the full page.
          Vertical 66% rail from .grid-lines still separates the
          economics col from the empty right slot. */}
      <section className="grid-lines grid-lines--no-left-inner relative border-b-[0.5px] border-[#463C2E4D] bg-mist text-bark">
        {/* TOP — Core on the left, compact benchmark on the right. */}
        <div className="relative z-[1] grid grid-cols-1 gap-10 pt-6 lg:grid-cols-[33.33%_33.33%_33.33%] lg:gap-0 lg:pt-8">
          {/* LEFT — spans cols 1–2 */}
          <div className="flex flex-col gap-6 px-5 lg:col-span-2 lg:pl-10 lg:pr-5">
            <div className="flex flex-col gap-2">
              <div className="font-mono text-[11px] uppercase tracking-tight text-bark/60">
                {commodity.useCase}
              </div>
              <h1 className="text-[28px] font-bold leading-[95%] lg:text-[36px]">
                {commodity.name}
              </h1>
            </div>

            <div className="h-[480px] w-full lg:h-[380px]">
              <Core
                scene={scene}
                auValue={reserves.value}
                auUnit={reserves.unit}
                auLabel="Australia"
                auRank={reserves.rank}
                auExtractionVolume={extraction.volume}
                auExtractionRank={extraction.rank}
                auIntensityPct={auIntensityPct(commodity)}
                auGlobalSupplyPct={
                  extraction.globalVolume
                    ? (extraction.volume / extraction.globalVolume) * 100
                    : 0
                }
                benchmarkValue={utilLeader.reserveValue}
                benchmarkUnit={utilLeader.reserveUnit}
                benchmarkLabel={utilLeader.country}
                benchmarkRank={utilLeader.reserveRank}
                benchmarkExtractionVolume={utilLeader.extractionVolume}
                benchmarkExtractionRank={utilLeader.extractionRank}
                benchmarkIntensityPct={utilLeaderIntensityPct(commodity)}
                benchmarkGlobalSupplyPct={
                  extraction.globalVolume
                    ? (utilLeader.extractionVolume / extraction.globalVolume) * 100
                    : 0
                }
                phase3Segments={commodity.refined.segments}
                phase3RawValueAUD={phase3RawRemainderValueAUD(commodity)}
                phase3RawCurrentAUD={phase3RawCurrentValueAUD(commodity)}
                phase3TotalValueAUD={phase3TotalRevenueAUD(commodity)}
                phase3CurrentTotalAUD={phase3CurrentExportValueAUD(commodity)}
                phase3RawProduct={
                  commodity.pricing.rawProductShort ?? commodity.pricing.rawProduct
                }
                phase3SegmentDisplays={(commodity.refined.segments ?? [])
                  .filter((s) => (s.sharePct ?? 0) > 0)
                  .map((s) => ({
                    key: s.key,
                    label: s.shortLabel ?? s.label,
                    valueAUD: phase3SegmentValueAUD(commodity, s),
                    currentValueAUD: phase3SegmentCurrentValueAUD(commodity, s),
                  }))}
                phase3ExtractionVolume={extraction.volume}
              />
            </div>

            {/* Scene controls — inline beneath the Core canvas at all
                breakpoints. Mobile gets an extra pb-4 below so the
                page-section break to the Assessing-Australia content
                reads as a clear gap; desktop has its own pt-12 on the
                next zone, so no bottom-pad needed there. */}
            <div className="flex items-center justify-between pb-4 lg:pb-0">
              <button
                type="button"
                onClick={() => setScene((s) => Math.max(0, s - 1))}
                disabled={!canBack}
                className="inline-flex items-center gap-2 font-mono text-accents uppercase text-bark transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-25"
              >
                <span aria-hidden>&lt;</span>
                <span>Back</span>
              </button>
              <span className="font-mono text-[11px] uppercase tracking-tight text-bark/50">
                {padded(scene + 1)} / {padded(totalScenes)}
              </span>
              <button
                type="button"
                onClick={() => setScene((s) => Math.min(totalScenes - 1, s + 1))}
                disabled={!canNext}
                className="inline-flex items-center gap-2 font-mono text-accents uppercase text-bark transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-25"
              >
                <span>Next</span>
                <span aria-hidden>&gt;</span>
              </button>
            </div>
          </div>

          {/* RIGHT — col 3 (DESKTOP ONLY). Scene 0/1: country comparison
              summary (header, shape, stats, dark uplift panel). Scene 2:
              swaps wholesale to a "What We Should Build" facility
              suggestion — country comparison no longer applies once the
              story shifts to what AU should construct domestically. The
              outer wrapper carries the unified fade so the swap reads as
              a fade-out + fade-in rather than a hard cut. Hidden on
              mobile: at single-column the utilisation-leader summary is
              dropped entirely, and the Phase 3 build suggestion is
              re-rendered below the Assessing Australia content instead
              (see the bottom-zone block). */}
          <div
            className="hidden flex-col gap-5 px-5 pb-8 transition-opacity lg:flex lg:pb-6 lg:pl-5 lg:pr-10"
            style={fadeStyle(rightPanelFade.opacity)}
          >
            {rightPanelFade.stable === "phase3" &&
            commodity.refined.buildSuggestion ? (
              <Phase3RightPanel
                suggestion={commodity.refined.buildSuggestion}
              />
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <div className="font-mono text-[11px] uppercase tracking-tight text-bark/60">
                    Reserve utilisation leader
                  </div>
                  <div
                    className="text-[28px] font-bold leading-[95%] transition-opacity lg:text-[36px]"
                    style={fadeStyle(nameFade.opacity)}
                  >
                    {nameFade.stable}
                  </div>
                </div>

                <div
                  className="transition-opacity"
                  style={fadeStyle(shapeFade.opacity)}
                >
                  <NationShape
                    countryCode={shapeFade.stable}
                    className="h-auto w-full max-w-[180px]"
                  />
                </div>

                <div className="flex flex-wrap gap-x-[50px] gap-y-6 lg:grid lg:grid-cols-2 lg:gap-4">
                  <div
                    className="transition-opacity"
                    style={fadeStyle(stat0Fade.opacity)}
                  >
                    <Stat
                      label={stat0Fade.stable.label}
                      value={stat0Fade.stable.value}
                      compact
                    />
                  </div>
                  <div
                    className="transition-opacity"
                    style={fadeStyle(stat1Fade.opacity)}
                  >
                    <Stat
                      label={stat1Fade.stable.label}
                      value={stat1Fade.stable.value}
                      compact
                    />
                  </div>
                </div>

                <div
                  className="bg-bark p-3 text-mist transition-opacity"
                  style={fadeStyle(panelFade.opacity)}
                >
                  <div className="font-mono text-[10px] uppercase tracking-tight text-mist/50">
                    {panelFade.stable.eyebrow}
                  </div>
                  <div className="mt-1 font-bold text-[32px] leading-[95%]">
                    {panelFade.stable.value}
                  </div>
                  <div className="mt-1.5 min-h-[2.4em] font-mono text-[11px] leading-[1.3] uppercase tracking-tight text-mist/60">
                    {panelFade.stable.narrative}
                  </div>
                  <div className="mt-2 h-1.5 w-full bg-mist/15">
                    <div
                      className="h-full bg-clay"
                      style={{ width: `${panelFade.stable.barPct}%` }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* FULL-WIDTH horizontal divider — spans the entire section,
            including under the right column. The `border-b-[0.5px]` on
            the section already caps the bottom; this one caps the top
            of the bottom zone. */}
        <div className="relative z-[1] border-t-[0.5px] border-[#463C2E4D]" />

        {/* BOTTOM — blurb/sources + economics. Col 3 left empty so the
            rule above can read as a single horizontal divider all the
            way to the section's right edge; the 66% rail from
            .grid-lines still visually separates economics from the
            empty third col. */}
        <div className="relative z-[1] grid grid-cols-1 gap-10 pb-12 pt-10 lg:grid-cols-[33.33%_33.33%_33.33%] lg:gap-0 lg:pb-0 lg:pt-0">
          <div className="flex flex-col gap-5 px-5 lg:gap-6 lg:pl-10 lg:pr-5 lg:pt-12 lg:pb-16">
            {/* Scene caption — lives with the paragraph that explains
                the scene, rather than floating above Core in the top
                zone. H2 + AU rank pill fade together as scene changes. */}
            <div>
              <div className="font-mono text-[10px] uppercase tracking-tight leading-[1.3] min-h-[2.6em] text-bark/45">
                Assessing Australia
              </div>
              <h2
                className="mt-1 text-[28px] font-bold leading-[95%] transition-opacity lg:text-[36px]"
                style={fadeStyle(titleFade.opacity)}
              >
                {titleFade.stable}
              </h2>
            </div>

            {/* AU's mirror of the right-column stats — same labels, AU
                values. Lets the eye compare AU vs benchmark left-to-right
                without scanning columns. */}
            <div className="flex flex-wrap gap-x-[50px] gap-y-6 lg:grid lg:grid-cols-2 lg:gap-4">
              <div
                className="transition-opacity"
                style={fadeStyle(auStat0Fade.opacity)}
              >
                <Stat
                  label={auStat0Fade.stable.label}
                  value={auStat0Fade.stable.value}
                  compact
                />
              </div>
              <div
                className="transition-opacity"
                style={fadeStyle(auStat1Fade.opacity)}
              >
                <Stat
                  label={auStat1Fade.stable.label}
                  value={auStat1Fade.stable.value}
                  compact
                />
              </div>
            </div>

            <p
              className="text-paragraphs-mobile transition-opacity lg:text-paragraphs"
              style={fadeStyle(blurbFade.opacity)}
            >
              {blurbFade.stable}
            </p>
          </div>

          {/* Economics column — no section eyebrow, so the first stat's
              supertext label aligns vertically with the blurb paragraph in
              the column to the left. The Stat component already enforces a
              constant 2-line label height (min-h-[2.6em]) for baseline
              alignment across the 3-up grid. */}
          <div className="flex flex-col gap-6 px-5 lg:border-l-[0.5px] lg:border-[#463C2E4D] lg:pl-5 lg:pr-5 lg:pt-12 lg:pb-16">
            {/* On mobile force a 2-col grid so the three metrics pack
                tightly (2 + 1 wrap) instead of a 1-col stack — combined
                with `compact` Stat sizing the values stay readable
                without overflowing the narrower column. Desktop keeps
                its auto-fit 3-up layout. */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:gap-6 lg:[grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
              {[econ0Fade, econ1Fade, econ2Fade].map((f, i) => (
                <div
                  key={i}
                  className="transition-opacity"
                  style={fadeStyle(f.opacity)}
                >
                  {f.stable ? (
                    <Stat
                      label={f.stable.label}
                      value={f.stable.value}
                      accent={side.pillColor}
                      compact
                    />
                  ) : null}
                </div>
              ))}
            </div>
            {/* Structured 2-col data footer — the model primitives that
                feed every Phase 1 / 2 / 3 calculation. Same content for
                every scene so it sits outside the per-scene fade
                wrappers. */}
            <div className="hidden lg:block">
              <EconomicsDataTable c={commodity} scene={scene} />
            </div>
          </div>

          {/* Mobile-only Phase 3 build suggestion — at single-column we
              hide the utilisation-leader column above the rule, so the
              Phase 3 right-panel content needs a slot below the
              Assessing Australia + economics content. Scene 0/1 mobile
              shows nothing here. Preceded by a horizontal rule so the
              build suggestion reads as its own section. */}
          {scene === 2 && commodity.refined.buildSuggestion ? (
            <>
              <div className="border-t-[0.5px] border-[#463C2E4D] lg:hidden" />
              <div className="flex flex-col gap-5 px-5 lg:hidden">
                <Phase3RightPanel
                  suggestion={commodity.refined.buildSuggestion}
                />
              </div>
            </>
          ) : null}

          {/* Mobile-only horizontal rule above Sources so the source
              list reads as its own section instead of running on from
              the data table / build panel above. */}
          <div className="border-t-[0.5px] border-[#463C2E4D] lg:hidden" />

          {/* Sources — third column. Right-aligned text and bottom-aligned
              within the column so the list anchors to the bottom of the
              section while the data table on the left aligns top. */}
          <div className="flex flex-col gap-6 px-5 text-right lg:justify-end lg:pl-5 lg:pr-10 lg:pt-12 lg:pb-16">
            <div className="font-mono text-accents uppercase text-bark/50">
              Sources
            </div>
            <ul className="space-y-2">
              {commodity.sources.map((s) => (
                <li key={s.url}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[12px] uppercase tracking-tight text-bark/80 underline-offset-4 hover:underline"
                  >
                    {s.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}
