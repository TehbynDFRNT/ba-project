/*
  Resource Forfeiture Explorer — commodity dataset.

  ─────────────────────────────────────────────────────────────────────────
  THREE-PHASE ECONOMICS MODEL
  ─────────────────────────────────────────────────────────────────────────

  Each commodity tells a three-step story:

    Phase 1 — Endowment   (scene 0)
      "What's the in-ground value of AU's deposits at today's prices?"
      = AU.reserves × rawPrice × FX

    Phase 2 — Utilisation (scene 1)
      "If AU extracted at the utilisation leader's reserve-adjusted rate,
       what would AU produce and what would it earn vs current reality?"
      hypotheticalVolume = AU.reserves × (utilLeader.extraction ÷ utilLeader.reserves)
      hypotheticalValue  = hypotheticalVolume × rawPrice × FX
      uplift             = hypotheticalValue − currentExportValue

    Phase 3 — Refining   (scene 2)
      "What if AU refined REFINED_HYPOTHETICAL_PCT (30%) of its current mine
       output into next-step refined products, instead of shipping it raw?"
      refiningPool = extraction.volume × (REFINED_HYPOTHETICAL_PCT ÷ 100)
      For each segment in refined.segments:
        poolShare     = refiningPool × (segment.sharePct ÷ 100)
        segmentVolume = max(poolShare, segment.currentAUVolume)
        segmentValue  = segmentVolume × segment.priceUSD × FX
      hypotheticalValue = sum(segmentValue)
      currentRefinedValue = sum(segment.currentAUVolume × segment.priceUSD × FX)
      uplift              = hypotheticalValue − currentRefinedValue

      The max(poolShare, currentAUVolume) floor lets a segment STAY at its
      current refining level when AU already refines more of that product
      than its pool share would imply (e.g. gold bullion: AU already
      refines ~225 t/yr of bullion against a 30% pool of 84 t). In that
      case the segment is "preserved" — uplift on it is zero — and the
      pool's value is captured by other segments that ARE additions
      (e.g. 5-nines gold). Total refined volume can therefore exceed
      30% of mine output for high-current-refining commodities.

  Scene 3 only renders for commodities whose `refined.segments` array is
  populated with the new shape (sharePct + priceUSD). Commodities without
  segments cap at scene 1 and the page's next/back controls hide the
  third step entirely.

  ─────────────────────────────────────────────────────────────────────────
  EDITING RULES
  ─────────────────────────────────────────────────────────────────────────

  1. Store INPUTS ONLY in commodity objects. Never pre-compute AUD,
     uplift, or intensity figures into the data — every dollar value
     is derived by the helpers at the bottom of this file
     (`currentExportValueAUD`, `phase2ScenarioValueAUD`,
     `phase3TotalRevenueAUD`, etc.).

  2. Helpers return `NaN` when inputs are missing. This is deliberate
     so data gaps render as blank cells in the UI instead of silently
     showing zero. Display code guards with `Number.isNaN`.

  3. `published: false` hides a commodity card from the grid while you
     fill in its data. Useful for staging in-progress entries.

  4. Phase 3's right-panel content (Scene 2) is a `buildSuggestion`
     describing the facility AU should construct, not a country
     comparison. Image goes in `/public/builds/`.
*/

export type CommodityCategory =
  | "Extraction Rate"
  | "Onshore Refining & Processing";

export type CommoditySource = { label: string; url: string };

/* A single refined-product segment for the Phase 3 hypothetical pie.
   Each segment names a downstream refined product (e.g. uranium UF₆
   conversion, copper cathode), the share of the hypothetical refining
   pool that becomes this product, its per-unit price, and Australia's
   actual current annual output of that same product (often 0).

   `sharePct` values across all segments must sum to 100. The pool
   itself is sized by REFINED_HYPOTHETICAL_PCT × current mine output. */
export type ProcessingSegment = {
  key: string;
  /* Long-form display label, used in the data-table footer. */
  label: string;
  /* Compact callout label, used by the Phase 3 wedge callouts so the
     pie labels stay narrow enough to fit at tablet/mobile widths
     (e.g. "UF₆", "LEU", "NdPr", "HRC"). Falls back to `label` when
     absent. */
  shortLabel?: string;
  /* Share of the hypothetical refining pool that becomes this product,
     0–100. Pool size = extraction × REFINED_HYPOTHETICAL_PCT. */
  sharePct?: number;
  /* Per-unit price expressed in the SAME unit as `reserves.unit` so the
     same volume number drives both the pie geometry and the AUD
     valuation without a unit conversion. */
  priceUSD?: number;
  /* Australia's actual current annual output of this product, in
     reserves.unit. Drives the "current state" sliver in the unsliced
     pie and the pre-slice value shown in the wedge callout. */
  currentAUVolume?: number;
};

/* Fixed hypothetical: assume Australia refines this share of its CURRENT
   mine output into next-step refined products. 30% is a deliberately
   moderate "what if" — meaningful enough to drive a comparison, not so
   high that the chart implies wholesale industrial reorientation. */
export const REFINED_HYPOTHETICAL_PCT = 30;

export type CommodityImagery = {
  /* Primary illustration for this commodity (painterly, transparent PNG
     in /public/commodities/). Shown as the grid-card hero and as the
     left-column hero on the detail page until the step scene replaces
     it with an interactive visualisation. */
  image: string;
};

/* CommodityV2 — primitives only. Every dollar / ratio figure shown in the
   UI is derived by helpers at the bottom of this file from these inputs.
   (V2 suffix kept so existing imports don't churn; this is now THE
   commodity type.) */
export type CommodityV2 = {
  // Identity
  slug: string;
  name: string;
  symbol?: string;
  category: CommodityCategory;
  eyebrow: string;
  // Strategic use-case framing for the detail page header eyebrow.
  // E.g. "Energy Security" (uranium, shale oil), "Critical Metals &
  // Minerals" (REE, lithium, vanadium), "Industrial Inputs" (iron ore,
  // copper, bauxite), "Stores of Value" (gold, silver). Pairs with
  // the resource title so it reads "ENERGY SECURITY / Uranium".
  useCase: string;
  published: boolean;
  blurb: string;
  // Optional per-scene paragraph override. When set, the entry for the
  // active scene replaces `blurb` in the side column so each phase reads
  // with copy specific to that step instead of repeating the same intro.
  // Falls back to `blurb` (or `refined.blurb` for scene 2) when missing.
  sceneBlurbs?: { 0?: string; 1?: string; 2?: string };
  sources: CommoditySource[];
  imagery: CommodityImagery;

  // Pricing — used by helpers for every Phase 1 / 2 / 3 calculation.
  // rawUSD and refinedUSD are per UNIT of contained commodity, where the
  // unit matches `reserves.unit` (e.g. per kg U, per t Cu, per t ore).
  pricing: {
    rawUSD: number;
    refinedUSD: number;
    rawProduct: string;        // display label, e.g. "U₃O₈ yellowcake"
    /* Compact callout label for the raw wedge. Falls back to `rawProduct`
       when absent. Used by the Phase 3 wedge callout to keep labels narrow
       at tablet/mobile widths. Examples: "U₃O₈", "Cu conc.", "Bauxite". */
    rawProductShort?: string;
    refinedProduct: string;    // display label, e.g. "UO₂ fuel pellets"
    fxAUDPerUSD: number;       // typically 1.398 (Apr 2026 spot)
    basis: string;             // human-readable price-source caveat
  };

  // AU's deposits and current production
  reserves: {
    value: number;
    unit: string;
    rank: number;          // global rank by reserves
    worldSharePct: number;
  };
  extraction: {
    volume: number;
    year: number;
    rank: number;          // global rank by production
    globalVolume?: number; // total world production, for "% global supply" pill
  };

  // AU's current first-step refining (often empty / zero)
  refined: {
    auRank?: number;                   // AU's global rank by refined output
    note: string;                      // technical annotation for tooltips / sources
    blurb?: string;                    // editorial Phase B paragraph (BA voice)
    segments?: ProcessingSegment[];    // AU's stacked refined-product breakdown
    globalVolume?: number;             // global refined output for "% global supply"
    volumeUnit?: string;               // unit for refined volumes (e.g. "ktU/yr")
    // Phase 3 right-panel — instead of a country comparison, scene 2
    // shows a "What We Should Build" suggestion: the kind of facility
    // AU would need to actually capture the refined-product value the
    // pie chart implies. Image is a 16:9 hero in /public/builds/.
    buildSuggestion?: {
      title: string;        // e.g. "Converter Facility"
      image?: string;       // e.g. "/builds/uranium-converter.jpg"
      paragraph: string;    // short explainer (~60–80 words)
    };
  };

  // Phase 2 benchmark — utilisation leader (reserves + extraction)
  utilLeader: {
    country: string;
    countryCode: string;       // ISO2, lowercase
    reserveValue: number;
    reserveUnit: string;
    reserveRank?: number;
    extractionVolume: number;
    extractionYear: number;
    extractionRank?: number;
    source?: string;          // direct citation URL for this leader
  };
};

export const commodities: CommodityV2[] = [
  {
    slug: "uranium",
    name: "Uranium",
    symbol: "U",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Energy Security",
    published: true,
    blurb:
      "Australia ships every gram of its uranium as raw yellowcake. Canada runs the whole chain — Blind River refines the concentrate, Port Hope turns it into the UF₆ and UO₂ a reactor can actually use — on plant capacity roughly equal to its own mine output. The step that turns yellowcake into fuel is the step that pays. We have the resource. We chose not to take the step.",
    sceneBlurbs: {
      0: "Australia holds 1.67 million tonnes of contained uranium — a third of the world's known reserves and the largest concentrated deposit on Earth at Olympic Dam, with substantial resources still in the Lake Frome basin. The endowment is here, in the ground. What we do with it is the open question.",
      1: "Kazakhstan sits on half Australia's reserves and mines five times the volume each year — 23,000 tonnes to our 4,600. Same kind of deposit, harder push to get it out of the ground. Match Kazakhstan's reserve-adjusted intensity and AU output more than quintuples without finding a single new deposit.",
    },
    sources: [
      { label: "Geoscience Australia — AECR 2025: Uranium and Thorium", url: "https://www.ga.gov.au/aecr2025/uranium-and-thorium" },
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "World Nuclear Association — Uranium Production by Country", url: "https://world-nuclear.org/information-library/facts-and-figures/uranium-production-by-country" },
    ],
    imagery: { image: "/commodities/uranium.png" },

    pricing: {
      rawUSD: 226_000,
      refinedUSD: 4_355_000,
      rawProduct: "U₃O₈ yellowcake",
      rawProductShort: "U₃O₈",
      refinedProduct: "LEU 4.95% enriched uranium product",
      fxAUDPerUSD: 1.4029,
      basis: "U₃O₈ spot ~US$86.80/lb → ~US$226,000/tU. UF₆ ~US$290,660/tU. LEU 4.95% EUP ~US$4,355,000/tU. AUD/USD 1.4029 (RBA, 24 Apr 2026).",
    },

    reserves: {
      value: 1_671_200,
      unit: "tU",
      rank: 1,
      worldSharePct: 34.0,
    },

    extraction: {
      volume: 4_598,
      year: 2_024,
      rank: 4,
      globalVolume: 59_500,
    },

    refined: {
      auRank: 4,
      note: "Conversion to UF₆ is the realistic next step — the form fuel-cycle buyers pay for. LEU 4.95% enriched product is the high-value endpoint: hypothetical here, since Australian law currently restricts enrichment, but included as a directional target because the per-tonne value is roughly 15× UF₆.",
      blurb:
        "Australia ships every gram of its uranium as raw yellowcake. Conversion to UF₆ captures the first refining margin; enrichment to LEU multiplies it again by an order of magnitude. Owning the steps from yellowcake to fuel transforms the economics of every tonne we already mine.",
      segments: [
        {
          key: "uf6",
          label: "Uranium hexafluoride UF₆",
          shortLabel: "UF₆",
          sharePct: 80,
          priceUSD: 290_660,
          currentAUVolume: 0,
        },
        {
          key: "leu",
          label: "LEU — 4.95% enriched uranium product",
          shortLabel: "LEU",
          sharePct: 20,
          priceUSD: 4_355_000,
          currentAUVolume: 0,
        },
      ],
      globalVolume: 70_000,
      volumeUnit: "tU/yr",
      buildSuggestion: {
        title: "Converter Facility",
        image: "/builds/uranium-converter.jpg",
        paragraph:
          "Turns mined yellowcake into UF₆ — the form fuel-cycle buyers pay for. Captures the conversion margin we hand to Cameco and Orano today, and lays the foundation for a sovereign Australian fuel chain.",
      },
    },

    utilLeader: {
      country: "Kazakhstan",
      countryCode: "kz",
      reserveValue: 813_900,
      reserveUnit: "tU",
      reserveRank: 2,
      extractionVolume: 23_270,
      extractionYear: 2_024,
      extractionRank: 1,
      source: "https://world-nuclear.org/information-library/nuclear-fuel-cycle/mining-of-uranium/world-uranium-mining-production",
    },
  },
  {
    slug: "rare-earths",
    name: "Rare Earths",
    symbol: "REE",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia mines rare earths, but China keeps the chemistry. We ship concentrate and mixed material into a system China dominates at the separation stage, where oxide production sets up everything that follows — metals, alloys, magnets. In rare earths, the first real industrial step is not mining. It is separation.",
    sources: [
      { label: "USGS — Mineral Commodity Summaries 2026: Rare Earths", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-rare-earths.pdf" },
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "IEA — Rare Earth Elements: Executive Summary", url: "https://www.iea.org/reports/rare-earth-elements/executive-summary" },
      { label: "IEA — Rare Earth Elements (full report)", url: "https://iea.blob.core.windows.net/assets/de6a7c0d-f42e-4b0d-b16a-8dd3b9afb9e0/RareearthelementsPathwaystosecureanddiversifiedsupplychains.pdf" },
      { label: "Lynas Rare Earths — FY2025 Results", url: "https://announcements.asx.com.au/asxpdf/20250828/pdf/06ngtrk361hdnd.pdf" },
      { label: "Lynas Rare Earths — 2025 Sustainability Report", url: "https://lynasrareearths.com/wp-content/uploads/2025/10/LYC-Sustainability-Report-2025-Oct25V2-1.pdf" },
    ],
    imagery: { image: "/commodities/ree.png" },

    pricing: {
      rawUSD: 18_000,
      refinedUSD: 55_000,
      rawProduct: "Mixed RE carbonate",
      rawProductShort: "RE carbonate",
      refinedProduct: "Separated REE oxide basket",
      fxAUDPerUSD: 1.398,
      basis: "Mixed RE carbonate ~US$18,000/t TREO. NdPr-weighted separated oxide basket ~US$55,000/t TREO. AUD/USD 1.398.",
    },

    reserves: {
      value: 36_300_000,
      unit: "t REO",
      rank: 2,
      worldSharePct: 42.7,
    },

    extraction: {
      volume: 29_000,
      year: 2_025,
      rank: 4,
      globalVolume: 390_000,
    },

    refined: {
      auRank: 99,
      note: "First step = separated rare earth oxides. Australia mines and concentrates REE feedstock but does not run separated-oxide production onshore at meaningful commercial scale; Lynas' Australian flow is initial processing, with separation performed in Malaysia. China accounts for 91% of global refined output.",
      blurb:
        "Australia mines rare earths, but China keeps the chemistry. We ship concentrate and mixed material into a system China dominates at the separation stage, where oxide production sets up everything that follows — metals, alloys, magnets. In rare earths, the first real industrial step is not mining. It is separation.",
      segments: [
        // priceUSD per t of REO feedstock input (encodes the
        // representative spot price of each separated-oxide output).
        {
          key: "ndpr",
          label: "NdPr oxide",
          shortLabel: "NdPr",
          sharePct: 60,
          priceUSD: 75_000,     // ~US$75/kg NdPr (magnet feedstock)
          currentAUVolume: 0,
        },
        {
          key: "laCe",
          label: "La/Ce oxides",
          shortLabel: "La/Ce",
          sharePct: 30,
          priceUSD: 10_000,     // ~US$10/kg (catalysts, polishing)
          currentAUVolume: 0,
        },
        {
          key: "dyTb",
          label: "Dy/Tb oxides",
          shortLabel: "Dy/Tb",
          sharePct: 10,
          priceUSD: 300_000,    // ~US$300/kg (heavy REE, magnets + phosphors)
          currentAUVolume: 0,
        },
      ],
      globalVolume: 390_000,
      volumeUnit: "kt separated REO",
      buildSuggestion: {
        title: "Advanced Materials Plant",
        image: "/builds/rare-earths-advanced-materials.jpg",
        paragraph:
          "Closes the rare-earth chain onshore: solvent extraction and oxide separation of NdPr for magnets, Dy and Tb for high-performance motors, La and Ce for catalysts. Anchors the chemistry behind every magnet and electric drivetrain Australia can choose to build at home.",
      },
    },

    utilLeader: {
      country: "United States",
      countryCode: "us",
      reserveValue: 1_900_000,
      reserveUnit: "t REO",
      reserveRank: 7,
      extractionVolume: 51_000,
      extractionYear: 2_025,
      extractionRank: 2,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-rare-earths.pdf",
    },
  },
  {
    slug: "iron-ore",
    name: "Iron Ore",
    symbol: "Fe",
    category: "Onshore Refining & Processing",
    eyebrow: "Phase B · Onshore Processing",
    useCase: "Industrial Inputs",
    published: true,
    blurb:
      "Australia turns less than 1% of its iron ore into domestic steel. India turns roughly four-fifths of its own ore into crude steel onshore. We ship the ore; they melt it. Steel is the step where ore becomes rail, buildings, cars and ship hulls — and the step where Australia has quietly handed the downstream economy to importers.",
    sources: [
      { label: "Geoscience Australia — AECR 2025: Iron Ore", url: "https://www.ga.gov.au/aecr2025/iron-ore" },
      { label: "USGS Mineral Commodity Summaries 2024 — Iron Ore", url: "https://pubs.usgs.gov/periodicals/mcs2024/mcs2024-iron-ore.pdf" },
    ],
    imagery: { image: "/commodities/iron-ore.png" },

    pricing: {
      rawUSD: 107_000_000,
      refinedUSD: 297_000_000,
      rawProduct: "62% Fe fines",
      rawProductShort: "Fe fines",
      refinedProduct: "Crude steel (ore-equivalent)",
      fxAUDPerUSD: 1.398,
      basis: "62% Fe fines CFR China ~US$107/t (Platts IODEX Apr 2026). Crude steel HRC FOB China ~US$475/t at 1.6 t ore per t steel → ore-equivalent ~US$297/t. AUD/USD 1.398.",
    },

    reserves: {
      value: 659_000,
      unit: "Mt crude ore",
      rank: 1,
      worldSharePct: 28.0,
    },

    extraction: {
      volume: 980,
      year: 2_025,
      rank: 1,
      globalVolume: 2_500,
    },

    refined: {
      auRank: 99,
      note: "Iron ore → pig iron → crude steel. AU mills ~4.7 Mt/yr of crude steel in 2024 — roughly 7.5 Mt ore-equivalent (at ~1.6 t ore per t steel) out of ~954 Mt extraction, implying ~0.8% onshore capture. India produces ~152 Mt crude steel/yr (FY2025) from ~289 Mt mine output, implying ~84% onshore capture.",
      blurb:
        "Australia turns less than 1% of its iron ore into domestic steel. India turns roughly four-fifths of its own ore into crude steel onshore. We ship the ore; they melt it. Steel is the step where ore becomes rail, buildings, cars and ship hulls — and the step where Australia has quietly handed the downstream economy to importers.",
      segments: [
        // priceUSD is per Mt of CRUDE ORE equivalent (encodes the
        // ~1.6 t-ore-per-t-steel conversion). Long products (rebar,
        // beams, wire) and plate (structural, shipbuilding-grade)
        // command per-tonne premiums over commodity HRC.
        {
          key: "hrc",
          label: "Hot-rolled coil",
          shortLabel: "HRC",
          sharePct: 50,
          priceUSD: 297_000_000,        // ~US$475/t HRC × 0.625 t steel/t ore
          currentAUVolume: 3.2,         // BlueScope Port Kembla ~2 Mt steel → 3.2 Mt ore equiv
        },
        {
          key: "long-products",
          label: "Long products (rebar, beams)",
          shortLabel: "Long",
          sharePct: 30,
          priceUSD: 325_000_000,        // ~US$520/t × 0.625
          currentAUVolume: 4.0,         // InfraBuild rebar ~2.5 Mt steel → 4.0 Mt ore equiv
        },
        {
          key: "plate",
          label: "Plate (structural / shipbuilding)",
          shortLabel: "Plate",
          sharePct: 20,
          priceUSD: 388_000_000,        // ~US$620/t × 0.625 (premium grades)
          currentAUVolume: 0.32,        // ~0.2 Mt plate → 0.32 Mt ore equiv
        },
      ],
      globalVolume: 1_880,
      volumeUnit: "Mt steel",
      buildSuggestion: {
        title: "Steel Mill",
        image: "/builds/iron-ore-steel-mill.jpg",
        paragraph:
          "Integrated steel mill turning Australian iron ore into rail, beams and plate at scale. Anchors a sovereign foundation for shipbuilding, defence and construction, and converts the world's richest ore body into the highest-value form steel takes.",
      },
    },

    utilLeader: {
      country: "India",
      countryCode: "in",
      reserveValue: 5_500,
      reserveUnit: "Mt crude ore",
      reserveRank: 7,
      extractionVolume: 310,
      extractionYear: 2_025,
      extractionRank: 3,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-iron-ore.pdf",
    },
  },
  {
    slug: "vanadium",
    name: "Vanadium",
    symbol: "V",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia holds half the world's known vanadium reserves and is only now standing up the industry to use them. Vecco Group's first international vanadium electrolyte deliveries and Australian Vanadium's Tenindewa pilot in WA are the leading edge, backed by the Future Made in Australia plan. The endowment is enormous; the build-out has just begun.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — Australian Resource Reviews: Vanadium", url: "https://www.ga.gov.au/scientific-topics/minerals/mineral-resources-and-advice/australian-resource-reviews/vanadium" },
      { label: "USGS — Mineral Commodity Summaries 2026: Vanadium", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-vanadium.pdf" },
      { label: "Vanitec — 2011–2024 Vanadium Statistics", url: "https://vanitec.org/vanadium/production-consumption" },
    ],
    imagery: { image: "/commodities/vanadium.png" },

    pricing: {
      rawUSD: 21_400,
      refinedUSD: 25_000,
      rawProduct: "V₂O₅ flake",
      rawProductShort: "V₂O₅",
      refinedProduct: "Ferrovanadium FeV80",
      fxAUDPerUSD: 1.398,
      basis: "V₂O₅ flake ~US$5.43/lb → ~US$21,400/t V. FeV80 ~US$25,000/t V. AUD/USD 1.398.",
    },

    reserves: {
      value: 10_000_000,
      unit: "t V",
      rank: 1,
      worldSharePct: 51.0,
    },

    extraction: {
      volume: 200,
      year: 2_025,
      rank: 7,
      globalVolume: 110_000,
    },

    refined: {
      auRank: 8,
      note: "Australian Vanadium (Tenindewa, WA) is in advanced feasibility for an integrated mine-to-electrolyte chain. Vecco Group delivered first international vanadium electrolyte orders in 2025 with Idemitsu Australia taking a majority stake. Pilot scale; commercial output yet to ramp. Backed by the Future Made in Australia plan.",
      blurb:
        "Pilot processing is now operating at small scale — Vecco Group exporting vanadium electrolyte and Tenindewa moving into integrated mine-to-battery production. The structural pivot from raw concentrate to refined battery and steel chemicals is underway, but the volumes are tiny next to the reserves they are drawing from.",
      segments: [
        // priceUSD per t of contained V input (encodes the sale price
        // of the refined V product per tonne of V fed). AU has small
        // pilot-scale electrolyte output via Vecco — currentAUVolume
        // tracks that token volume rather than zero.
        {
          key: "v2o5",
          label: "V₂O₅ pentoxide",
          shortLabel: "V₂O₅",
          sharePct: 60,
          priceUSD: 22_000,     // ~US$22,000/t V (pentoxide flake)
          currentAUVolume: 20,
        },
        {
          key: "fev",
          label: "Ferrovanadium (FeV)",
          shortLabel: "FeV",
          sharePct: 40,
          priceUSD: 25_000,     // ~US$25,000/t V (FeV80 for steel)
          currentAUVolume: 0,
        },
      ],
      globalVolume: 122_736,
      volumeUnit: "t V products",
      buildSuggestion: {
        title: "Vanadium Refinery",
        image: "/builds/vanadium-refinery.jpg",
        paragraph:
          "Pentoxide-to-ingot plant running roast-leach, precipitation and thermite reduction on magnetite-hosted vanadium. Produces V₂O₅ flake for redox-flow grid storage and ferrovanadium for premium steel — capturing both growth markets at the source of the richest vanadium reserves on Earth.",
      },
    },

    utilLeader: {
      country: "Brazil",
      countryCode: "br",
      reserveValue: 94_000,
      reserveUnit: "t V",
      reserveRank: 5,
      extractionVolume: 5_300,
      extractionYear: 2_025,
      extractionRank: 4,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-vanadium.pdf",
    },
  },
  {
    slug: "shale-oil",
    name: "Shale Oil",
    symbol: "Oil",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Energy Security",
    published: true,
    blurb:
      "Australia has a meaningful shale oil endowment on paper and no industry in practice. The United States took the same shale, scaled the drilling, then took the next step and turned it into fuels at home. The loss is total: no barrels extracted, no refining margin captured, no domestic chain built.",
    sources: [
      { label: "EIA — Australia technically recoverable shale oil", url: "https://www.eia.gov/analysis/studies/worldshalegas/pdf/australia_2013.pdf" },
      { label: "EIA/ARI — World shale resource overview", url: "https://www.connaissancedesenergies.org/sites/connaissancedesenergies.org/files/pdf-pt-vue/eia_overview_technically_recoverable_shale_oil_and_shale_gas_resources.pdf" },
      { label: "Geoscience Australia — AECR 2025: Oil", url: "https://www.ga.gov.au/aecr2025/oil" },
      { label: "EIA — U.S. crude oil production rose in 2025", url: "https://www.eia.gov/todayinenergy/detail.php?id=67404" },
      { label: "IEA — Oil Market Report October 2025", url: "https://www.iea.org/reports/oil-market-report-october-2025" },
    ],
    imagery: { image: "/commodities/shale-oil.png" },

    pricing: {
      // Per barrel. Crude vs refined-fuels gate-price blended basket
      // (gasoline + diesel + jet). AU produces zero today and the
      // reserve base is mostly kerogen rock not tight oil — these
      // prices are the "if AU could commercialise" reference.
      rawUSD: 73,
      refinedUSD: 95,
      rawProduct: "Crude oil (WTI equivalent)",
      rawProductShort: "Crude oil",
      refinedProduct: "Refined fuels (blended basket)",
      fxAUDPerUSD: 1.398,
      basis:
        "WTI crude ~US$73/bbl (Q1 2026); refined-fuels rack price ~US$95/bbl blended (gasoline / diesel / jet). AUD/USD 1.398. AU's reserve base is overwhelmingly oil shale (kerogen-bearing) — commerciality unproven; treat the Phase 2/3 hypotheticals as illustrative.",
    },

    reserves: {
      value: 13_407_000_000,
      unit: "bbl",
      rank: 6,
      worldSharePct: 5.2,
    },

    extraction: {
      volume: 0,
      year: 2_024,
      rank: 99,
      globalVolume: 4_287_655_000,
    },

    refined: {
      auRank: 99,
      note: "First step = refining shale crude into transport fuels. Australia has no identified shale oil reserves or production. Benchmark uses U.S. Lower 48 onshore crude production as the shale/tight-oil extraction leader and U.S. refinery product output as the first-step processing stack.",
      blurb:
        "Australia has a meaningful shale oil endowment on paper and no industry in practice. The United States took the same shale, scaled the drilling, then took the next step and turned it into fuels at home. The loss is total: no barrels extracted, no refining margin captured, no domestic chain built.",
      segments: [
        // priceUSD per bbl of crude input (encodes rack price of the
        // refined fuel produced per bbl of crude processed). Typical
        // U.S. refinery yield: ~45% gasoline, ~30% diesel, ~25% jet +
        // other. AU has zero current shale-sourced refining.
        {
          key: "gasoline",
          label: "Gasoline",
          sharePct: 45,
          priceUSD: 100,    // ~US$100/bbl crude → gasoline rack
          currentAUVolume: 0,
        },
        {
          key: "diesel",
          label: "Diesel",
          sharePct: 30,
          priceUSD: 105,    // distillate premium
          currentAUVolume: 0,
        },
        {
          key: "jet-other",
          label: "Jet fuel + other",
          shortLabel: "Jet fuel",
          sharePct: 25,
          priceUSD: 80,     // jet + LPG + residuals blended
          currentAUVolume: 0,
        },
      ],
      // Global refined-product output in bbl/yr so units match reserves
      // (bbl) and pricing (US$/bbl). Source figure was 83.5 Mb/d
      // (83,500 kb/d) × 365 = 30.48bn bbl/yr.
      globalVolume: 30_477_500_000,
      volumeUnit: "bbl",
      buildSuggestion: {
        title: "Shale Oil Refinery",
        image: "/builds/shale-oil-refinery.jpg",
        paragraph:
          "Crude-to-fuels refinery turning Australian tight oil into gasoline, diesel and jet at home. Unlocks a layer of fuel-security sovereignty and converts our own production into the rack-price margin every domestic vehicle, ship and aircraft already pays.",
      },
    },

    utilLeader: {
      country: "United States",
      countryCode: "us",
      reserveValue: 218_500_000_000,
      reserveUnit: "bbl",
      reserveRank: 2,
      extractionVolume: 4_818_000_000,
      extractionYear: 2_024,
      extractionRank: 1,
      source: "https://www.eia.gov/outlooks/aeo/assumptions/pdf/HSM_Assumptions.pdf",
    },
  },
  {
    slug: "tungsten",
    name: "Tungsten",
    symbol: "W",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia mines tungsten, but China controls the first meaningful processing step. The market does not stop at concentrate. It moves into APT, oxides and powders, and that is where pricing power and industrial leverage begin. On tungsten, Australia still exits too early.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — 2025 Preliminary Tables", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Tungsten", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-tungsten.pdf" },
      { label: "Reuters — Tungsten rises to record highs as export curbs turn up supply heat", url: "https://www.reuters.com/world/americas/tungsten-rises-record-highs-export-curbs-turn-up-supply-heat-2026-01-29/" },
      { label: "Masan High-Tech Materials — China driving shift in global tungsten market", url: "https://masanhightechmaterials.com/china-driving-shift-in-global-w-market-itia-delegates/" },
    ],
    imagery: { image: "/commodities/tungsten.png" },

    pricing: {
      rawUSD: 69_481,
      refinedUSD: 85_118,
      rawProduct: "65% WO₃ scheelite concentrate",
      rawProductShort: "WO₃ conc.",
      refinedProduct: "APT (ammonium paratungstate)",
      fxAUDPerUSD: 1.52,
      basis: "Rotterdam 65% WO₃ concentrate US$551/MTU and APT US$675/MTU (USGS 2025), 126.1 MTU WO₃ per t W. AUD/USD 1.52.",
    },

    reserves: {
      value: 570_000,
      unit: "t W",
      rank: 2,
      worldSharePct: 12.0,
    },

    extraction: {
      volume: 1_000,
      year: 2_025,
      rank: 7,
      globalVolume: 85_000,
    },

    refined: {
      auRank: 99,
      note: "Tungsten concentrate → ammonium paratungstate (APT) → tungsten metal powder → cemented carbide. Australia's current output stops at concentrate. China dominates the first real downstream step, producing about 80% of global APT supply.",
      blurb:
        "Australia mines tungsten, but China controls the first meaningful processing step. The market does not stop at concentrate. It moves into APT, oxides and powders, and that is where pricing power and industrial leverage begin. On tungsten, Australia still exits too early.",
      segments: [
        // priceUSD per t of contained W input (encodes the sale price
        // of the refined W product per tonne of W fed into the plant).
        {
          key: "apt",
          label: "Ammonium paratungstate (APT)",
          shortLabel: "APT",
          sharePct: 60,
          priceUSD: 85_000,     // ~US$675/MTU × 126 MTU/t W
          currentAUVolume: 0,
        },
        {
          key: "w-powder",
          label: "Tungsten metal powder",
          shortLabel: "W metal",
          sharePct: 25,
          priceUSD: 95_000,     // slight premium on APT
          currentAUVolume: 0,
        },
        {
          key: "w-carbide",
          label: "Cemented carbide (WC)",
          shortLabel: "WC",
          sharePct: 15,
          priceUSD: 140_000,    // significant premium — cutting-tool grade
          currentAUVolume: 0,
        },
      ],
      globalVolume: 85_000,
      volumeUnit: "t W in APT",
      buildSuggestion: {
        title: "Tungsten Smelter",
        image: "/builds/tungsten-smelter.jpg",
        paragraph:
          "Concentrate-to-carbide plant running soda-leach, ion exchange, APT precipitation and hydrogen reduction to tungsten metal powder. Captures four chemistry steps onshore and underwrites Australian cutting-tool, defence and mining-equipment manufacture.",
      },
    },

    utilLeader: {
      country: "China",
      countryCode: "cn",
      reserveValue: 2_500_000,
      reserveUnit: "t W",
      reserveRank: 1,
      extractionVolume: 67_000,
      extractionYear: 2_025,
      extractionRank: 1,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-tungsten.pdf",
    },
  },
  {
    slug: "copper",
    name: "Copper",
    symbol: "Cu",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Industrial Inputs",
    published: true,
    blurb:
      "Australia mines copper well enough to matter and refines some of it, but not nearly enough. China now takes the decisive first step at world scale: turning concentrate into refined cathode before the rest of the chain begins. The result is simple. We sell ore and concentrate into a market where the value-setting product is made elsewhere.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "USGS — Mineral Commodity Summaries 2026: Copper", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-copper.pdf" },
      { label: "UNCTAD — Copper supply crunch threatens energy and digital transitions", url: "https://unctad.org/news/copper-supply-crunch-threatens-energy-and-digital-transitions" },
    ],
    imagery: { image: "/commodities/copper.png" },

    pricing: {
      rawUSD: 12_600_000,
      refinedUSD: 12_660_000,
      rawProduct: "Copper concentrate",
      rawProductShort: "Cu conc.",
      refinedProduct: "LME refined cathode",
      fxAUDPerUSD: 1.398,
      basis: "Copper concentrate ~US$12,600/t Cu (LME minus near-zero 2026 TC/RC). LME refined cathode US$12,660/t. AUD/USD 1.398.",
    },

    reserves: {
      value: 100_000,
      unit: "kt Cu",
      rank: 2,
      worldSharePct: 11.0,
    },

    extraction: {
      volume: 730,
      year: 2_025,
      rank: 8,
      globalVolume: 23_000,
    },

    refined: {
      auRank: 7,
      note: "First step = refined copper cathode. Australia produced 434 kt of refined copper in 2024 against 765 kt of mine output. China produced 12.4 Mt of refined copper in 2024 and accounts for more than 45% of world refined copper output.",
      blurb:
        "Australia mines copper well enough to matter and refines some of it, but not nearly enough. China now takes the decisive first step at world scale: turning concentrate into refined cathode before the rest of the chain begins. The result is simple. We sell ore and concentrate into a market where the value-setting product is made elsewhere.",
      segments: [
        // priceUSD per kt Cu content (matches reserves.unit "kt Cu").
        // LME refined cathode is the sole first-step refined product;
        // the margin over concentrate is tiny in 2026 (~0.5%) because
        // collapsed TC/RCs have shifted nearly all the chain value
        // upstream into mine output. The Phase 3 story is sovereign
        // capacity, not chemistry margin.
        {
          key: "lme-cathode",
          label: "LME refined cathode (99.99% Cu)",
          shortLabel: "Cu cathode",
          sharePct: 100,
          priceUSD: 12_660_000,
          currentAUVolume: 434,         // 2024 AU refined output per existing note
        },
      ],
      globalVolume: 27_600,
      volumeUnit: "kt refined copper",
      buildSuggestion: {
        title: "Electrolytic Copper Refinery",
        image: "/builds/copper-electrolysis-refinery.jpg",
        paragraph:
          "Electrolytic refinery turning Australian concentrate into LME-grade copper cathode at home. Anchors a sovereign cathode supply for domestic wire, motor and grid manufacturing, and keeps the smelting and refining margin onshore alongside the country's mine output.",
      },
    },

    utilLeader: {
      country: "Zambia",
      countryCode: "zm",
      reserveValue: 21_000,
      reserveUnit: "kt Cu",
      reserveRank: 10,
      extractionVolume: 940,
      extractionYear: 2_025,
      extractionRank: 11,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-copper.pdf",
    },
  },
  {
    slug: "lithium",
    name: "Lithium",
    symbol: "Li",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia leads the world in hard-rock lithium extraction, but still hands the chemical step to China. We mine the spodumene and ship it out; China turns lithium into the hydroxide battery makers actually need. That is the pattern this whole project is about: we own the spodumene, someone else owns the chemistry.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "USGS — Mineral Commodity Summaries 2026: Lithium", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-lithium.pdf" },
      { label: "IGO — June 2025 Quarterly Activities Report", url: "https://www.igo.com.au/site/pdf/7aa9280a-4c3d-4d6a-a323-f59d9ef2425a/June-2025-Quarterly-Activities-Report.pdf?Platform=ListPage" },
      { label: "WA Battery and Critical Minerals Profile — November 2025", url: "https://www.watc.wa.gov.au/media/500hlwiu/wa-battery-and-critical-minerals-profile-november-2025.pdf" },
      { label: "Benchmark Mineral Intelligence — Kemerton output", url: "https://source.benchmarkminerals.com/article/what-does-albemarle-s-idling-of-kemerton-mean-for-australia-s-lithium-outlook-" },
    ],
    imagery: { image: "/commodities/lithium.png" },

    pricing: {
      rawUSD: 29_100,
      refinedUSD: 79_500,
      rawProduct: "Spodumene 6% concentrate",
      rawProductShort: "Spodumene",
      refinedProduct: "Battery-grade lithium hydroxide",
      fxAUDPerUSD: 1.398,
      basis: "Spodumene 6% conc. ~US$810/t → ~US$29,100/t Li. LiOH·H₂O battery grade ~US$13,125/t → ~US$79,500/t Li. AUD/USD 1.398.",
    },

    reserves: {
      value: 68_400_000,
      unit: "t Li",
      rank: 2,
      worldSharePct: 28.0,
    },

    extraction: {
      volume: 92_000,
      year: 2_025,
      rank: 1,
      globalVolume: 290_000,
    },

    refined: {
      auRank: 3,
      note: "First step = lithium hydroxide refining. Australia's 2025 stack combines Kwinana output of 6,782 t lithium hydroxide and Kemerton output estimated at 7.5 kt LCE (~8.5 kt LiOH equivalent). Together ~15.3 kt LiOH ≈ 4,450 t contained Li. China is the global refining leader with about 70% of world lithium hydroxide capacity in 2025.",
      blurb:
        "Australia leads the world in hard-rock lithium extraction, but still hands the chemical step to China. We mine the spodumene and ship it out; China turns lithium into the hydroxide battery makers actually need. That is the pattern this whole project is about: we own the spodumene, someone else owns the chemistry.",
      segments: [
        // priceUSD per t of contained Li input (encodes spot price of
        // the refined product per tonne of Li fed). currentAUVolume
        // measured in contained Li — Kwinana + Kemerton ≈ 4,450 t Li.
        {
          key: "lioh",
          label: "Lithium hydroxide (LiOH)",
          shortLabel: "LiOH",
          sharePct: 70,
          priceUSD: 79_500,     // LiOH·H₂O battery grade ~$13,125/t → $79,500/t Li
          currentAUVolume: 4_450,
        },
        {
          key: "li-carbonate",
          label: "Lithium carbonate (Li₂CO₃)",
          shortLabel: "Li₂CO₃",
          sharePct: 30,
          priceUSD: 50_000,     // LFP-grade Li₂CO₃, lower price point
          currentAUVolume: 0,
        },
      ],
      globalVolume: 150_000,
      volumeUnit: "kt lithium hydroxide",
      buildSuggestion: {
        title: "Lithium Hydroxide Processor",
        image: "/builds/lithium-hydroxide-processor.jpg",
        paragraph:
          "Spodumene-to-chemical conversion plant running acid roast, leach, purification and crystallisation to battery-grade lithium hydroxide and carbonate. Lays the foundation for Australian battery-cell manufacturing built on the world's largest lithium reserve base.",
      },
    },

    utilLeader: {
      country: "Zimbabwe",
      countryCode: "zw",
      reserveValue: 500_000,
      reserveUnit: "t Li",
      reserveRank: 7,
      extractionVolume: 28_000,
      extractionYear: 2_025,
      extractionRank: 4,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-lithium.pdf",
    },
  },
  {
    slug: "bauxite",
    name: "Bauxite",
    symbol: "Al₂O₃ feed",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Industrial Inputs",
    // Hidden: AU is a top-tier player in both mining (~#2 globally after
    // Guinea) AND alumina refining (~#2 after China). The "we forfeit
    // value" story doesn't fit — bauxite is the case where AU already
    // captures most of the chain. Aluminium smelting (further downstream)
    // is the real gap there, but that's a different commodity entry.
    published: false,
    blurb:
      "Australia mines bauxite at scale but still leaves a large share of the first industrial step offshore. Brazil converts a far larger share of its ore into alumina before export. That is the real gap in this chain: not whether we have the ore, but how much of the refining margin we keep onshore before it leaves the country.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — 2025 Preliminary Tables", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Bauxite and Alumina", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-bauxite-alumina.pdf" },
    ],
    imagery: { image: "/commodities/bauxite.png" },

    pricing: {
      rawUSD: 60,
      refinedUSD: 160,
      rawProduct: "Bauxite",
      refinedProduct: "Alumina (ore-equivalent)",
      fxAUDPerUSD: 1.398,
      basis: "Bauxite FOB Australia ~US$60/t. Alumina FOB WA ~US$320/t at 2 t bauxite per t alumina → ore-equivalent ~US$160/t. AUD/USD 1.398.",
    },

    reserves: {
      value: 3_969_000_000,
      unit: "t bauxite",
      rank: 2,
      worldSharePct: 13.0,
    },

    extraction: {
      volume: 100_500_000,
      year: 2_024,
      rank: 2,
      globalVolume: 450_000_000,
    },

    refined: {
      auRank: 2,
      note: "Bauxite → alumina. USGS rule-of-thumb: 4 tonnes of dried bauxite yields 2 tonnes of alumina. Australia's 2024 alumina output of 17.1 Mt implies ~34.0% first-step capture against 100.5 Mt of bauxite output. Brazil's 10.6 Mt alumina against 33.0 Mt bauxite implies ~64.2% capture and is normalised to 100.",
      blurb:
        "Australia mines bauxite at scale but still leaves a large share of the first industrial step offshore. Brazil converts a far larger share of its ore into alumina before export. That is the real gap in this chain: not whether we have the ore, but how much of the refining margin we keep onshore before it leaves the country.",
      segments: [],
      globalVolume: 142_000_000,
      volumeUnit: "t alumina",
    },

    utilLeader: {
      country: "China",
      countryCode: "cn",
      reserveValue: 710_000_000,
      reserveUnit: "t bauxite",
      reserveRank: 7,
      extractionVolume: 80_500_000,
      extractionYear: 2_024,
      extractionRank: 3,
    },
  },
  {
    slug: "tin",
    name: "Tin",
    symbol: "Sn",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Industrial Inputs",
    published: true,
    blurb:
      "Australia still ships its tin upstream. China takes the concentrate, runs the smelters and ships refined metal into the electronics chain. That is the missed first step here: not just mining the tin, but turning concentrate into metal before it leaves the country.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — 2025 Preliminary Tables", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Tin", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-tin.pdf" },
      { label: "International Tin Association data via Stellar Resources", url: "https://www.stellarresources.com.au/learn-about-tin/" },
      { label: "International Tin Association — Tin Market Update", url: "https://www.lme.com/-/media/Files/Events/LME-Asia-Week-2025/Presentations/Metals-Debate-Tin--Lan-Gao.pdf" },
    ],
    imagery: { image: "/commodities/tin.png" },

    pricing: {
      rawUSD: 49_355,
      refinedUSD: 50_695,
      rawProduct: "Tin concentrate",
      rawProductShort: "Sn conc.",
      refinedProduct: "LME refined tin",
      fxAUDPerUSD: 1.52,
      basis: "Tin concentrate ~US$49,355/t Sn (LME minus typical TC discount). LME refined tin US$50,695/t. AUD/USD 1.52.",
    },

    reserves: {
      value: 570_000,
      unit: "t Sn",
      rank: 2,
      worldSharePct: 16.0,
    },

    extraction: {
      volume: 12_000,
      year: 2_025,
      rank: 8,
      globalVolume: 290_000,
    },

    refined: {
      auRank: 99,
      note: "Tin concentrate → refined tin metal. Australia's 2024 tin exports were concentrate only. International Tin Association data show Australia refines a negligible quantity of tin as a by-product, while China is the world's leading refined tin producer.",
      blurb:
        "Australia still ships its tin upstream. China takes the concentrate, runs the smelters and ships refined metal into the electronics chain. That is the missed first step here: not just mining the tin, but turning concentrate into metal before it leaves the country.",
      segments: [
        // priceUSD per t Sn content (matches reserves.unit "t Sn").
        // LME refined tin commands a small (~2.7%) margin over
        // concentrate. The Phase 3 story is the sovereign smelting
        // step, not chemistry margin.
        {
          key: "lme-refined",
          label: "LME refined tin (99.85% Sn)",
          shortLabel: "Sn metal",
          sharePct: 100,
          priceUSD: 50_695,
          currentAUVolume: 0,           // No commercial AU tin smelting today
        },
      ],
      globalVolume: 372_131,
      volumeUnit: "t refined tin",
      buildSuggestion: {
        title: "Tin Refinery",
        image: "/builds/tin-refinery.jpg",
        paragraph:
          "Electrolytic tin smelter taking Australian concentrate through electrowinning to LME-grade refined tin metal. Anchors sovereign supply for the domestic electronics, solder and packaging chain, and captures the smelting margin alongside the mine output.",
      },
    },

    utilLeader: {
      country: "Peru",
      countryCode: "pe",
      reserveValue: 150_000,
      reserveUnit: "t Sn",
      extractionVolume: 33_000,
      extractionYear: 2_025,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-tin.pdf",
    },
  },
  {
    slug: "nickel",
    name: "Nickel",
    symbol: "Ni",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Indonesia changed the nickel game by forcing the ore through domestic processing before it left the country. Australia still exports meaningful processed nickel, but a much larger share of the chain now sits in Indonesia's refineries, smelters and chemical plants. The geology is not the gap here. The gap is where the first industrial step happens.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — 2025 Preliminary Tables", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Nickel", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-nickel.pdf" },
      { label: "IISD — Commodity Profile: Nickel", url: "https://www.iisd.org/system/files/2026-02/commodity-profile-nickel.pdf" },
    ],
    imagery: { image: "/commodities/nickel.png" },

    pricing: {
      rawUSD: 6_500,
      refinedUSD: 17_640,
      rawProduct: "MHP intermediate",
      rawProductShort: "MHP",
      refinedProduct: "LME Class 1 refined nickel",
      fxAUDPerUSD: 1.398,
      basis: "MHP (mixed hydroxide precipitate) ~US$6,500/t Ni (Argus 37% LME-payable). LME Class 1 cathode US$17,640/t. AUD/USD 1.398.",
    },

    reserves: {
      value: 25_000_000,
      unit: "t Ni",
      rank: 2,
      worldSharePct: 19.0,
    },

    extraction: {
      volume: 45_000,
      year: 2_025,
      rank: 7,
      globalVolume: 3_600_000,
    },

    refined: {
      auRank: 3,
      note: "Nickel ore/concentrate → refined and intermediate nickel products. Australia's 2024 nickel export mix was 66 kt ore & concentrates and 108 kt refined & intermediate. Phase B uses the share exported in processed form as the first-step capture proxy. Indonesia is normalised to 100 under its processed-export model.",
      blurb:
        "Indonesia changed the nickel game by forcing the ore through domestic processing before it left the country. Australia still exports meaningful processed nickel, but a much larger share of the chain now sits in Indonesia's refineries, smelters and chemical plants. The geology is not the gap here. The gap is where the first industrial step happens.",
      segments: [
        // Nickel splits cleanly between Class 1 cathode (stainless,
        // alloys) and battery-grade nickel sulphate (CAM precursor for
        // EVs). priceUSD per t Ni contained: cathode at LME, sulphate
        // at the battery-grade premium (~25-30% over LME). AU current
        // refined output ~30 kt cathode (Glencore Murrin Murrin) plus
        // ~5 kt sulphate Ni (IGO/Tianqi Kwinana, scaled back). Pool's
        // share is allocated to sulphate as the upgrade target.
        {
          key: "ni-sulphate",
          label: "Battery-grade nickel sulphate",
          shortLabel: "NiSO₄",
          sharePct: 70,
          priceUSD: 22_000,                // ~US$22/kg Ni in NiSO₄
          currentAUVolume: 5_000,          // IGO/Tianqi Kwinana scaled-back
        },
        {
          key: "lme-class1",
          label: "LME Class 1 cathode",
          shortLabel: "Class 1 Ni",
          sharePct: 30,
          priceUSD: 17_640,                // LME cathode
          currentAUVolume: 30_000,         // Glencore Murrin Murrin operating
        },
      ],
      globalVolume: 3_436_000,
      volumeUnit: "t Ni processed",
      buildSuggestion: {
        title: "Nickel Sulphate Refinery",
        image: "/builds/nickel-sulphate-plant.jpg",
        paragraph:
          "Refines MHP intermediate into battery-grade nickel sulphate — the cathode active material precursor for EV battery cells. Locks Australian nickel into the high-margin battery economy and anchors a sovereign foothold in the global EV supply chain.",
      },
    },

    utilLeader: {
      country: "Philippines",
      countryCode: "ph",
      reserveValue: 4_800_000,
      reserveUnit: "t Ni",
      reserveRank: 6,
      extractionVolume: 270_000,
      extractionYear: 2_025,
      extractionRank: 2,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-nickel.pdf",
    },
  },
  {
    slug: "mineral-sands",
    name: "Mineral Sands",
    symbol: "Ti",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia mines mineral sands at world scale and upgrades a high share to synthetic rutile onshore. The next step — turning that feedstock into TiO₂ pigment — happens almost entirely in China. Pigment is the product industry actually buys: paint, plastics, paper, sunscreen. We sell the feedstock; China sells the colour.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "USGS — Mineral Commodity Summaries 2026: Titanium Mineral Concentrates", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-titanium-minerals.pdf" },
      { label: "Iluka Resources — 2024 Full Year Results Presentation", url: "https://www.iluka.com/media/ch4ei2k3/2024-full-year-results-presentation.pdf" },
      { label: "Iluka Resources — Investor Briefing", url: "https://www.iluka.com/media/xyfjf0fr/iluka-investor-briefing.pdf" },
      { label: "South Africa DMRE — Titanium Minerals Overview", url: "https://www.dmre.gov.za/LinkClick.aspx?fileticket=Yp939PhQ8lQ%3D&portalid=0" },
    ],
    imagery: { image: "/commodities/mineral-sands.png" },

    pricing: {
      rawUSD: 450_000,
      refinedUSD: 3_100_000,
      rawProduct: "Heavy mineral concentrate",
      refinedProduct: "TiO₂ pigment + Ti sponge + Zr chemicals basket",
      fxAUDPerUSD: 1.398,
      basis: "HMC ~US$450/t weighted-average raw value. Refined basket weighted-average ~US$3,100/t: TiO₂ pigment ~$3,000/t (4,600 kt), Ti sponge ~$9,000/t (210 kt), Zr chemicals ~$2,000/t (700 kt). AUD/USD 1.398.",
    },

    reserves: {
      value: 205_000,
      unit: "kt Ti minerals",
      rank: 1,
      worldSharePct: 38.0,
    },

    extraction: {
      volume: 980,
      year: 2_025,
      rank: 4,
      globalVolume: 9_680,
    },

    refined: {
      auRank: 99,
      note: "Refined step = the basket of chemical products mineral-sands feedstocks turn into: TiO₂ pigment (paint, plastics, sunscreen), zirconium chemicals (ceramics, refractories, nuclear), and titanium metal/sponge (aerospace). China dominates all three at ~5.5 Mt combined. Australia produces ~0 of any of them domestically.",
      blurb:
        "Australia mines mineral sands at world scale and upgrades a high share to synthetic rutile onshore. Then we stop. China turns mineral-sands feedstocks into the TiO₂ pigment, titanium metal and zirconium chemicals industry actually buys — every chain that starts with our sand finishes in someone else's reactor.",
      segments: [
        // priceUSD is per kt of Ti-mineral feedstock (encodes the
        // conversion ratio into the refined chemical product at
        // representative global prices). China's basket 2024: 4,600 kt
        // TiO₂ pigment, 700 kt Zr chemicals, 210 kt Ti sponge.
        {
          key: "tio2-pigment",
          label: "TiO₂ pigment",
          sharePct: 80,
          priceUSD: 3_000_000,    // ~US$3,000/t pigment
          currentAUVolume: 0,
        },
        {
          key: "zr-chemicals",
          label: "Zirconium chemicals",
          sharePct: 15,
          priceUSD: 2_000_000,    // ~US$2,000/t Zr chems
          currentAUVolume: 0,
        },
        {
          key: "ti-sponge",
          label: "Titanium sponge",
          sharePct: 5,
          priceUSD: 9_000_000,    // ~US$9,000/t Ti sponge (premium, low volume)
          currentAUVolume: 0,
        },
      ],
      globalVolume: 8_500,
      volumeUnit: "kt refined products",
      buildSuggestion: {
        title: "Mineral Separation Plant",
        image: "/builds/mineral-sands-separation.jpg",
        paragraph:
          "Extends Australia's mineral-separation capability into a full chemicals plant — TiO₂ pigment from ilmenite and rutile, zirconium oxychloride from zircon, titanium sponge from premium rutile. Anchors sovereign supply for paint, aerospace alloys and nuclear-grade ceramics.",
      },
    },

    utilLeader: {
      country: "South Africa",
      countryCode: "za",
      reserveValue: 34_200,
      reserveUnit: "kt Ti minerals",
      reserveRank: 5,
      extractionVolume: 1_400,
      extractionYear: 2_025,
      extractionRank: 3,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-titanium-minerals.pdf",
    },
  },
  {
    slug: "graphite",
    name: "Graphite",
    symbol: "C",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Critical Metals & Minerals",
    published: true,
    blurb:
      "Australia mines a token amount of graphite — under US$200k of natural flake exported in 2024 against a reserve base of 22 million tonnes. China mines the bulk of global supply and turns most of it into spherical purified graphite — the battery-grade product anode makers actually need. The endowment is intact; the processing chain isn't built yet.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — Preliminary Tables 2025", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Graphite (Natural)", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-graphite.pdf" },
      { label: "Northern Graphite — Management Discussion and Analysis 2024.12.31", url: "https://www.northerngraphite.com/wp-content/uploads/2025/05/NGC-MDA-2024.12.31.pdf" },
      { label: "EcoGraf — HFfree Delivers Industry-Leading Low Cost and Stage 1 Development Optimization", url: "https://www.ecograf.com.au/wp-content/uploads/2025/08/2928945.pdf" },
      { label: "Northern Graphite — Corporate Presentation September 2025", url: "https://www.northerngraphite.com/wp-content/uploads/2025/09/NGC-Corp-Slide-Deck-September-2025.pdf" },
    ],
    imagery: { image: "/commodities/graphite.png" },

    pricing: {
      rawUSD: 1_000_000,
      refinedUSD: 3_750_000,
      rawProduct: "Natural flake graphite",
      refinedProduct: "Spheronised purified graphite (CSPG)",
      fxAUDPerUSD: 1.398,
      basis: "Natural flake graphite (94% C, FOB China) ~US$1,000/t. Spheronised purified graphite (battery anode precursor) ~US$3,750/t. AUD/USD 1.398.",
    },

    reserves: {
      value: 22_600,
      unit: "kt graphite",
      rank: 5,
      worldSharePct: 7.0,
    },

    extraction: {
      volume: 0.15,
      year: 2_024,
      rank: 14,
      // All extraction volumes in kt graphite/yr to match reserves units.
      // USGS Mineral Commodity Summaries 2024: world ~1,500 kt/yr.
      // AU exported ~US$150k of natural flake graphite in 2024 (~0.15 kt
      // at ~US$1,000/t) — pilot/token scale; no commercial SPG output.
      globalVolume: 1_500,
    },

    refined: {
      auRank: 99,
      note: "Natural graphite concentrate → spherical purified graphite (SPG) for battery anodes. Australia exported ~US$150k of natural flake in 2024 — pilot scale, no commercial onshore SPG industry yet. EcoGraf and Northern Graphite are progressing Australian processing options. China dominates both mined graphite and SPG processing.",
      blurb:
        "Australia ships only the smallest pilot volumes of natural flake graphite today; the higher-value step — turning that flake into spheronised purified graphite for lithium-ion anodes — happens almost entirely in China. The endowment is here; the chain that turns deposits into battery anodes is not yet.",
      segments: [
        // priceUSD per kt of natural flake graphite INPUT (matches
        // reserves.unit). Spheronisation + purification wastes ~70%
        // of feed → ~3.3 t flake per t SPG product, so per-flake
        // price = product-price ÷ 3.3.
        //   USPG  ~US$2,750/t product → ~US$833/t flake = 833_000/kt
        //   CSPG  ~US$8,000/t product → ~US$2,424/t flake = 2,424,000/kt
        // sharePct 30/70 reflects a realistic AU build-out: some USPG
        // sold to overseas coaters (POSCO, BTR off-take) while the
        // bulk is coated onshore for the domestic battery chain.
        {
          key: "uspg",
          label: "Uncoated spherical purified graphite (USPG)",
          sharePct: 30,
          priceUSD: 833_000,
          currentAUVolume: 0,
        },
        {
          key: "cspg",
          label: "Coated SPG (CSPG, battery-grade anode)",
          sharePct: 70,
          priceUSD: 2_424_000,
          currentAUVolume: 0,
        },
      ],
      globalVolume: 700,
      volumeUnit: "kt SPG/yr",
      buildSuggestion: {
        title: "Battery Anode Plant",
        image: "/builds/graphite-anode-plant.jpg",
        paragraph:
          "Turns mined flake graphite into coated, battery-grade spherical purified graphite — the anode material lithium-ion cells run on. Anchors a sovereign anode supply for Australian battery manufacturing and captures the multi-step shaping and purification margin.",
      },
    },

    utilLeader: {
      country: "China",
      countryCode: "cn",
      reserveValue: 100_000,
      reserveUnit: "kt graphite",
      reserveRank: 1,
      extractionVolume: 1_400,
      extractionYear: 2_025,
      extractionRank: 1,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-graphite.pdf",
    },
  },
  {
    slug: "gold",
    name: "Gold",
    symbol: "Au",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Stores of Value",
    published: true,
    blurb:
      "Australia already does more of the first gold step than most of its mineral chains: a large share of newly mined doré is refined at home. But not all of it. China runs the full bullion pipeline onshore. Gold is less a story of zero capture than of a country that still leaves part of a high-value finishing step offshore despite having the world's largest endowment.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — AIMR 2025 Introduction", url: "https://www.ga.gov.au/aimr2025/introduction" },
      { label: "USGS — Mineral Commodity Summaries 2026: Gold", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-gold.pdf" },
      { label: "Perth Mint — Refinery", url: "https://www.perthmint.com/refinery-treasury/refinery/" },
    ],
    imagery: { image: "/commodities/gold.png" },

    pricing: {
      // Per tonne of Au content. Doré is what miners ship (~90% Au);
      // LBMA Good Delivery bullion is the refined form. Refining margin
      // for gold is small (~1%) — the Phase B uplift here is genuinely
      // narrow, the strategic value sits in sovereign refining capacity.
      rawUSD: 86_000_000,
      refinedUSD: 86_800_000,
      rawProduct: "Gold doré (~90% Au)",
      refinedProduct: "LBMA Good Delivery bullion (99.5% Au)",
      fxAUDPerUSD: 1.398,
      basis:
        "Gold spot ~US$2,700/oz (Q1 2026) → ~US$86.8M/t Au content. Doré-to-bullion refining margin ~1%. AUD/USD 1.398.",
    },

    reserves: {
      value: 13_000,
      unit: "t Au",
      rank: 1,
      worldSharePct: 20.0,
    },

    extraction: {
      volume: 280,
      year: 2_025,
      rank: 3,
      globalVolume: 3_300,
    },

    refined: {
      auRank: 3,
      note: "Gold doré → refined bullion. The Perth Mint refined 225.4 tonnes of gold in 2024–25 and states this was about 71% of Australia's newly mined gold. China is used as the benchmark at 100% capture, proxied by mine output refined domestically into bullion and downstream gold products.",
      blurb:
        "Australia already does more of the first gold step than most of its mineral chains: a large share of newly mined doré is refined at home. But not all of it. China runs the full bullion pipeline onshore. Gold is less a story of zero capture than of a country that still leaves part of a high-value finishing step offshore despite having the world's largest endowment.",
      segments: [
        // Gold is the first commodity where AU's CURRENT refining
        // already exceeds the 30% pool: Perth Mint + ABC Refinery
        // turn ~225 t/yr of doré into LBMA bullion against a pool of
        // 84 t (30% of 280 t mine output). Both segments carry
        // sharePct > 0 so they render as distinct slices in the
        // Phase 3 pie. The bullion segment is FLOORED at
        // currentAUVolume by phase3SegmentVolume, so its 70 share is
        // only used to allocate the visual sharePct accent — the
        // actual size stays at 225 t (~80% of mine output). The
        // 5-nines slice is the NET ADDITION: 30% of the pool (~25 t)
        // converts what would otherwise ship as raw doré into
        // technical-grade 5N gold.
        {
          key: "investment-bullion",
          label: "LBMA Good Delivery bullion (99.5% Au)",
          sharePct: 70,
          priceUSD: 86_800_000,
          currentAUVolume: 225,           // Perth Mint + ABC actual
        },
        {
          key: "high-purity-5n",
          label: "5-nines technical gold (99.999%)",
          sharePct: 30,
          priceUSD: 95_500_000,            // ~10% premium over bullion
          currentAUVolume: 0,
        },
      ],
      globalVolume: 3_300,
      volumeUnit: "t refined gold",
      buildSuggestion: {
        title: "5-Nines Gold Refinery",
        image: "/builds/gold-fine-bullion.jpg",
        paragraph:
          "Electrolysis line producing 99.999% pure gold for semiconductors, aerospace, medical implants and high-end electronics. Sits alongside Perth Mint's 4N bullion stream and lifts Australian gold into the highest-value form the metal can take.",
      },
    },

    utilLeader: {
      country: "Ghana",
      countryCode: "gh",
      reserveValue: 1_000,
      reserveUnit: "t Au",
      reserveRank: 13,
      extractionVolume: 150,
      extractionYear: 2_025,
      extractionRank: 6,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-gold.pdf",
    },
  },
  {
    slug: "silver",
    name: "Silver",
    symbol: "Ag",
    category: "Extraction Rate",
    eyebrow: "Phase A · Extraction Intensity",
    useCase: "Stores of Value",
    published: true,
    blurb:
      "Silver is less binary than uranium. Australia does refine some silver onshore, but only a minority of its mine output. China sits at the other end of the chain: a major miner, the world's largest refiner, and the country that turns silver-bearing feedstock into bullion and industrial metal at scale. The gap is smaller than graphite. It is still real.",
    sources: [
      { label: "Geoscience Australia — AIMR 2025 World Rankings", url: "https://www.ga.gov.au/aimr2025/world-rankings" },
      { label: "Geoscience Australia — Preliminary Tables 2025", url: "https://www.ga.gov.au/scientific-topics/minerals/aimr/preliminary-tables" },
      { label: "USGS — Mineral Commodity Summaries 2026: Silver", url: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-silver.pdf" },
      { label: "Perth Mint — Gold and silver refinery", url: "https://www.perthmint.com/refinery-treasury/refinery/" },
      { label: "Tracing the Evolution of Silver Flows and Stocks in China", url: "https://www.sciencedirect.com/science/article/pii/S2667378926000283" },
      { label: "As China tightens silver exports, Korea emerges as crucial link in US supply chain", url: "https://koreajoongangdaily.joins.com/news/2026-01-23/business/industry/As-China-tightens-silver-exports-Korea-emerges-as-crucial-link-in-US-supply-chain/2505605" },
    ],
    imagery: { image: "/commodities/silver.png" },

    pricing: {
      // Per tonne of Ag content. Same dynamic as gold — refining margin
      // (doré → bullion) is small, but onshore refining capacity matters
      // strategically.
      rawUSD: 1_050_000,
      refinedUSD: 1_060_000,
      rawProduct: "Silver doré (~90% Ag)",
      refinedProduct: "LBMA Good Delivery silver (99.9% Ag)",
      fxAUDPerUSD: 1.398,
      basis:
        "Silver spot ~US$33/oz (Q1 2026) → ~US$1.06M/t Ag content. Doré-to-bullion refining margin ~1%. AUD/USD 1.398.",
    },

    reserves: {
      value: 91_000,
      unit: "t Ag",
      rank: 3,
      worldSharePct: 13.0,
    },

    extraction: {
      volume: 1_000,
      year: 2_025,
      rank: 8,
      globalVolume: 25_230,
    },

    refined: {
      auRank: 6,
      note: "Mine silver / dore / concentrate → refined silver bullion. Australia does have domestic refining via Perth Mint, but only for a minority of mined silver volume. China is the largest silver refiner.",
      blurb:
        "Silver is less binary than uranium. Australia does refine some silver onshore, but only a minority of its mine output. China sits at the other end of the chain: a major miner, the world's largest refiner, and the country that turns silver-bearing feedstock into bullion and industrial metal at scale. The gap is smaller than graphite. It is still real.",
      segments: [],
      globalVolume: 21_042,
      volumeUnit: "t refined silver/yr",
      buildSuggestion: {
        title: "Silver Recovery Plant",
        image: "/builds/silver-recovery.jpg",
        paragraph:
          "Recovery facility extracting silver from polymetallic concentrates currently shipped overseas — the by-product stream that feeds copper, lead and zinc refining. Captures the silver content onshore and adds a precious-metal margin to every base-metal mine.",
      },
    },

    utilLeader: {
      country: "Mexico",
      countryCode: "mx",
      reserveValue: 37_000,
      reserveUnit: "t Ag",
      reserveRank: 7,
      extractionVolume: 6_300,
      extractionYear: 2_025,
      extractionRank: 1,
      source: "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-silver.pdf",
    },
  },
];

export const commoditiesByCategory = (list: CommodityV2[] = commodities) => {
  const groups = new Map<CommodityCategory, CommodityV2[]>();
  for (const c of list) {
    if (!c.published) continue;
    const bucket = groups.get(c.category) ?? [];
    bucket.push(c);
    groups.set(c.category, bucket);
  }
  const order: CommodityCategory[] = [
    "Extraction Rate",
    "Onshore Refining & Processing",
  ];
  return order
    .filter((k) => groups.has(k))
    .map((k) => ({ category: k, items: groups.get(k)! }));
};

// ─── ECONOMICS HELPERS ────────────────────────────────────────────────
// Single source of truth for every AUD figure shown in the UI. All inputs
// come from CommodityV2; helpers return `NaN` when a required input is
// missing so the data gap surfaces in the UI rather than getting masked
// by a per-commodity caveat. Display code can guard with `Number.isNaN`.

/** AU's current annual export revenue, raw form (yellowcake / concentrate). */
export function currentExportValueAUD(c: CommodityV2): number {
  return c.extraction.volume * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
}

/** Phase 1 — the in-ground value of AU's known deposits at today's raw price.
 *  Illustrative ceiling, not "what AU would earn". */
export function phase1EndowmentValueAUD(c: CommodityV2): number {
  return c.reserves.value * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
}

/** Phase 2 hypothetical extraction volume — AU at the utilisation leader's
 *  reserve-adjusted intensity. Returns NaN if leader's reserves missing. */
export function phase2ScenarioVolume(c: CommodityV2): number {
  const lr = c.utilLeader;
  if (!lr.reserveValue) return NaN;
  return c.reserves.value * (lr.extractionVolume / lr.reserveValue);
}

/** Phase 2 hypothetical revenue, raw form. */
export function phase2ScenarioValueAUD(c: CommodityV2): number {
  return phase2ScenarioVolume(c) * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
}

/** Phase 2 uplift vs current reality. Negative when AU already extracts
 *  above the leader's intensity (iron ore, lithium, bauxite). */
export function phase2UpliftAUD(c: CommodityV2): number {
  return phase2ScenarioValueAUD(c) - currentExportValueAUD(c);
}

/** AU extraction intensity (% of reserves extracted per year). */
export function auIntensityPct(c: CommodityV2): number {
  if (!c.reserves.value) return NaN;
  return (c.extraction.volume / c.reserves.value) * 100;
}

/** Utilisation leader's extraction intensity (% of reserves extracted per year). */
export function utilLeaderIntensityPct(c: CommodityV2): number {
  if (!c.utilLeader.reserveValue) return NaN;
  return (c.utilLeader.extractionVolume / c.utilLeader.reserveValue) * 100;
}

/** AU's intensity as a % of the utilisation leader's intensity. >100% means
 *  AU already exceeds (iron ore, lithium, bauxite). */
export function relativeUtilisationPct(c: CommodityV2): number {
  const au = auIntensityPct(c);
  const lead = utilLeaderIntensityPct(c);
  if (!lead) return NaN;
  return (au / lead) * 100;
}

// ───────────────────────────── Phase 3 helpers ─────────────────────────────

/** Volume of mined product hypothetically diverted into refining each year
 *  (REFINED_HYPOTHETICAL_PCT × mine output). Same units as
 *  `extraction.volume` / `reserves.unit`. For zero-extraction
 *  commodities (vanadium), falls back to the Phase 2 hypothetical:
 *  "if we mined at the utilisation leader's rate × 30%". */
export function phase3RefiningPoolVolume(c: CommodityV2): number {
  const baseline =
    c.extraction.volume > 0 ? c.extraction.volume : phase2ScenarioVolume(c);
  return baseline * (REFINED_HYPOTHETICAL_PCT / 100);
}

/** Hypothetical volume of THIS refined product that AU would produce under
 *  the Phase 3 scenario. Floored at currentAUVolume so segments where AU
 *  already refines more than its pool share stay at status quo rather
 *  than artificially shrinking (e.g. gold bullion exceeds the 30% pool).
 *  Returns 0 when both sharePct and currentAUVolume are missing. */
export function phase3SegmentVolume(
  c: CommodityV2,
  segment: ProcessingSegment,
): number {
  const poolShare = phase3RefiningPoolVolume(c) * ((segment.sharePct ?? 0) / 100);
  return Math.max(poolShare, segment.currentAUVolume ?? 0);
}

/** Hypothetical AUD revenue from THIS refined product under Phase 3. */
export function phase3SegmentValueAUD(
  c: CommodityV2,
  segment: ProcessingSegment,
): number {
  return (
    phase3SegmentVolume(c, segment) *
    (segment.priceUSD ?? 0) *
    c.pricing.fxAUDPerUSD
  );
}

/** Total Phase 3 hypothetical AUD across every segment. */
export function phase3HypotheticalValueAUD(c: CommodityV2): number {
  return (c.refined.segments ?? []).reduce(
    (a, s) => a + phase3SegmentValueAUD(c, s),
    0,
  );
}

/** Total AUD AU currently earns from these refined products today. Sum of
 *  segment.currentAUVolume × segment.priceUSD × FX. Zero for commodities
 *  with no domestic refining (uranium, tungsten, etc.). */
export function phase3CurrentRefinedValueAUD(c: CommodityV2): number {
  return (c.refined.segments ?? []).reduce(
    (a, s) =>
      a + (s.currentAUVolume ?? 0) * (s.priceUSD ?? 0) * c.pricing.fxAUDPerUSD,
    0,
  );
}

/** Phase 3 uplift vs current refined reality. */
export function phase3UpliftAUD(c: CommodityV2): number {
  return phase3HypotheticalValueAUD(c) - phase3CurrentRefinedValueAUD(c);
}

/** Truthful current annual export value for the Phase 3 baseline:
 *  AU's current refined output at refined-product prices PLUS the
 *  remaining mine volume sold raw at the raw price. For commodities
 *  with no current refining (uranium, vanadium) this collapses to
 *  `currentExportValueAUD`. For commodities where AU already refines
 *  meaningful volumes (gold bullion at Perth Mint, iron ore → steel)
 *  this avoids the false implication that everything ships as raw. */
export function phase3CurrentExportValueAUD(c: CommodityV2): number {
  const refinedVolume = (c.refined.segments ?? []).reduce(
    (a, s) => a + (s.currentAUVolume ?? 0),
    0,
  );
  const rawVolume = Math.max(0, c.extraction.volume - refinedVolume);
  const rawValue = rawVolume * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
  return rawValue + phase3CurrentRefinedValueAUD(c);
}

/** Volume of mine output that remains as raw / unrefined exports under
 *  the Phase 3 hypothetical: extraction minus the sum of refined
 *  segment volumes (each floored at its currentAUVolume). Clamped at
 *  zero so high-current-refining commodities whose segments already
 *  cover all mine output report no raw remainder. */
export function phase3RawRemainderVolume(c: CommodityV2): number {
  const baseline =
    c.extraction.volume > 0 ? c.extraction.volume : phase2ScenarioVolume(c);
  const segmentVolume = (c.refined.segments ?? []).reduce(
    (a, s) => a + phase3SegmentVolume(c, s),
    0,
  );
  return Math.max(0, baseline - segmentVolume);
}

/** AUD value of the Phase 3 raw remainder — what AU still ships as raw
 *  product (doré, ore, concentrate) after the refined segments grow. */
export function phase3RawRemainderValueAUD(c: CommodityV2): number {
  return (
    phase3RawRemainderVolume(c) * c.pricing.rawUSD * c.pricing.fxAUDPerUSD
  );
}

/** Volume currently exported as raw (pre-Phase-3 scenario): mine output
 *  minus whatever AU already refines today. This is the "before"
 *  picture — bigger than the post-slice raw remainder for commodities
 *  whose pool would otherwise grow into still-raw mine volume. */
export function phase3RawCurrentVolume(c: CommodityV2): number {
  const refinedVolume = (c.refined.segments ?? []).reduce(
    (a, s) => a + (s.currentAUVolume ?? 0),
    0,
  );
  return Math.max(0, c.extraction.volume - refinedVolume);
}

/** AUD value of the current raw export. */
export function phase3RawCurrentValueAUD(c: CommodityV2): number {
  return phase3RawCurrentVolume(c) * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
}

/** AUD value of a single refined segment as exported TODAY (currentAUVolume × price). */
export function phase3SegmentCurrentValueAUD(
  c: CommodityV2,
  segment: ProcessingSegment,
): number {
  return (
    (segment.currentAUVolume ?? 0) *
    (segment.priceUSD ?? 0) *
    c.pricing.fxAUDPerUSD
  );
}

/** Total annual export revenue under the Phase 3 hypothetical: AU sells
 *  the share of mine output that ISN'T captured by any refined segment
 *  as raw, plus the refined-segment values. The raw portion is whatever
 *  mine volume is left over after summing per-segment hypothetical
 *  volumes (clamped at zero), so high-current-refining commodities
 *  whose segments already cover all of mine output (gold) report no
 *  raw portion. For zero-extraction commodities (vanadium), the raw
 *  baseline becomes the Phase 2 scenario volume. */
export function phase3TotalRevenueAUD(c: CommodityV2): number {
  const baselineVolume =
    c.extraction.volume > 0 ? c.extraction.volume : phase2ScenarioVolume(c);
  const segmentVolume = (c.refined.segments ?? []).reduce(
    (a, s) => a + phase3SegmentVolume(c, s),
    0,
  );
  const rawVolume = Math.max(0, baselineVolume - segmentVolume);
  const rawValue = rawVolume * c.pricing.rawUSD * c.pricing.fxAUDPerUSD;
  return rawValue + phase3HypotheticalValueAUD(c);
}

/** Whether this commodity has Phase 3 segments wired up in the new shape. */
export function hasPhase3Data(c: CommodityV2): boolean {
  return (c.refined.segments ?? []).some((s) => s.sharePct !== undefined);
}

/* Format a number into "up to 4 integer digits" with the smallest
   abbreviation (k / m / b / t) that keeps the integer part ≤ 4 digits.
     – integer part ≥ 100 → no decimals      (555M, 4556B)
     – integer part 10–99 → 2 decimals       (12.34M)
     – integer part 1–9   → 3 decimals       (1.512M)
   Negative values get a leading "-" rather than the locale's bracket
   notation, which would otherwise render Australian-locale negatives
   weirdly. */
const shortN = (n: number): string => {
  const abs = Math.abs(n);
  if (abs >= 100) return Math.round(abs).toString();
  if (abs >= 10) return abs.toFixed(2);
  return abs.toFixed(3);
};

export const formatAUD = (value: number) => {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${sign}A$${shortN(abs / 1e12)}t`;
  if (abs >= 1e9) return `${sign}A$${shortN(abs / 1e9)}b`;
  if (abs >= 1e6) return `${sign}A$${shortN(abs / 1e6)}m`;
  if (abs >= 1e3) return `${sign}A$${shortN(abs / 1e3)}k`;
  return `${sign}A$${abs.toLocaleString("en-AU")}`;
};

/* Percent formatter that holds non-zero signal at small magnitudes.
   Rounds to `digits` decimals normally; if the result rounds to zero
   (e.g. 0.002 at digits=2 → "0.00%"), expands precision up to
   `maxDigits` until the rendered value is non-zero. Useful for
   utilisation / global-supply % where AU's pilot-scale extraction
   would otherwise render as "0%" and lose all signal. */
export const formatPct = (
  n: number,
  digits = 0,
  maxDigits = 4,
): string => {
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "0%";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  let d = digits;
  let str = abs.toFixed(d);
  while (parseFloat(str) === 0 && d < maxDigits) {
    d += 1;
    str = abs.toFixed(d);
  }
  return `${sign}${str}%`;
};

/* Front-end normalisation — values in the millions+ get the short form
   ("5.8m t V", "10m t V") instead of the full-digit locale string that
   reserve/production volumes would otherwise render as. Data stays as
   plain numbers in commodities.ts. */
export const formatVolume = (value: number, unit: string) => {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${sign}${shortN(abs / 1e9)}b ${unit}`;
  if (abs >= 1e6) return `${sign}${shortN(abs / 1e6)}m ${unit}`;
  if (abs >= 1e3) return `${sign}${shortN(abs / 1e3)}k ${unit}`;
  return `${sign}${abs.toLocaleString("en-AU")} ${unit}`;
};
