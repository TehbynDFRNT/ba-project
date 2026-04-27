# Resource Wealth: Making Our Own Luck

A draft project submission for **buildaustralia.com** — an interactive
explorer of Australia's resource endowment versus its actual extraction
and first‑step processing, commodity by commodity.

> **Status:** Draft. Intended for review by buildaustralia.com to
> assess whether they'd publish it as a project page (under
> `/projects/<slug>`). This README and the code below describe how it
> works, how to run it locally, the data behind every figure, and the
> small list of integration steps required to mount it inside the
> live BA site.

## What it shows

For each commodity (uranium, iron ore, lithium, rare earths, vanadium,
crude oil, tungsten, copper, tin, nickel, mineral sands, graphite,
gold, silver) the page walks the user through three scenes:

1. **Endowment.** Two cylinders, sized by reserves: Australia versus
   the world's extraction leader for that commodity.
2. **Utilisation.** The cylinders re‑scale to annual production.
   Australia's intensity (production ÷ reserves) is contrasted with
   the leader's, and the foregone export uplift is calculated.
3. **Refining.** The Australian cylinder tips into a pie chart that
   carves out a hypothetical 30 % refining pool — converting raw
   exports into the next downstream product (UF₆, LME copper cathode,
   battery‑grade lithium hydroxide, etc.). The annual revenue uplift
   is calculated and a "what we should build" facility suggestion
   replaces the country comparison.

A grid index at the project root sorts every commodity by reserves
rank, utilisation rank, or first‑step capture rank.

## Stack

Mirrors the live buildaustralia.com stack so the submission ports
cleanly into BA's repo:

- **Astro 5** for the page shell, with the project body mounted as a
  `client:only="react"` island.
- **React 19** for the entire interactive surface (grid + detail page +
  3D canvas).
- **Three.js / @react‑three/fiber / @react‑three/drei** for the 3D
  cylinder + pie‑chart scenes.
- **@react‑spring/three** for the scene transitions.
- **Tailwind CSS v4 (CSS‑first)** for styling — tokens are declared in
  `src/styles/global.css`'s `@theme {}` block, no `tailwind.config.js`.

## Running locally

Requires Node 18.17+ (Astro 5 minimum).

```bash
npm install
npm run dev
```

Then open the URL Astro prints (typically `http://localhost:4321`).
The root `/` redirects to `/projects/my-project` while in starter
form; rename the page file before final submission (see
[Submission notes](#submission-notes) below).

Other scripts:

```bash
npm run build     # production build → dist/
npm run preview   # preview the production build
```

## Architecture

```
src/
├── pages/
│   ├── index.astro              # dev redirect → /projects/my-project
│   └── projects/
│       └── my-project.astro     # one Astro page, mounts the React canvas
├── layouts/
│   └── ProjectLayout.astro      # bare shell — BA adds header + footer at integration time
├── components/
│   ├── MyProjectCanvas.tsx      # top-level island, owns view state (grid ↔ detail)
│   ├── AppHeader.tsx            # in-island page hero (title + intro paragraph)
│   ├── GridView.tsx             # commodity index with sort + legend
│   ├── DetailView.tsx           # single-commodity page with scene controls
│   ├── Core.tsx                 # the 3D canvas: cylinders, scene state machine, pie chart
│   ├── NationShape.tsx          # SVG silhouettes for benchmark countries
│   └── nations/                 # one .tsx per country flag
├── data/
│   └── commodities.ts           # the entire dataset + AUD-derivation helpers
├── styles/
│   └── global.css               # Tailwind v4 tokens, BA fonts, .grid-lines helper
└── env.d.ts
```

### One Astro page → one React island

`my-project.astro` mounts `MyProjectCanvas` with `client:only="react"`.
The canvas owns all interactive state. Astro provides the page shell
and global CSS; nothing else.

### Two views, one island

`MyProjectCanvas` swaps between **GridView** and **DetailView**
through local state — no router. `AppHeader` renders above the swap
so the persistent page hero never remounts.

### Scene state machine

`DetailView` owns a single integer `scene: 0 | 1 | 2`. Stepping it
drives two independent animation systems off the same prop change:

- **Core** runs an internal phase enum. Scene 0 → 1 chains five
  setTimeouts (`fadeOld → highlight → separate → exit → grow →
  resume`) at 600/1200/1700/2400/3600 ms. Scene 1 → 2 chains four
  more for the Phase 3 tip + slice. Backward navigation **snaps**
  to the destination scene's stable end state (the design call —
  reverse‑animating each transition would make every back‑press a
  4‑5 s wait).
- **DetailView's side panels** use a `useFadeOnChange<T>(value, key)`
  hook to fade out → swap → fade in whenever the content
  fingerprint changes. Identical content across scenes (e.g.
  uranium's Kazakhstan benchmark on scenes 0 → 1) does not animate.

### Three‑phase economics model

All AUD figures are **derived** from the inputs in `commodities.ts`,
never pre‑computed and stored. Helper functions at the bottom of
`commodities.ts` build the model in three phases (see the file
header for the formulas). Missing inputs return `NaN` so data gaps
render as blank cells rather than silently zero‑valued cards.

### Responsive behaviour

The 3D scene is fully responsive across desktop / tablet /
mobile widths:

- Phase 3 wedge callouts shorten their elbow + label distances on
  narrow viewports (the pie itself stays full size).
- The scene‑1 utilisation callout collapses into the column header
  stack below ~700 px, instead of routing off‑canvas.
- A small additional `mobileScale` shrinks the cylinder pair (not
  the title labels) at true mobile widths so AU + benchmark fit
  comfortably with their country names below.
- DetailView itself reflows to a single column below `lg`, with the
  utilisation‑leader panel hidden, the EconomicsDataTable hidden,
  and the Phase 3 build suggestion moved below the stats. On
  desktop the original 3 × 3 grid is preserved.

## Data & methodology

Every figure on every page comes from public sources cited in the
"Sources" column of each commodity (Geoscience Australia AECR /
AIMR, USGS Mineral Commodity Summaries, World Nuclear Association,
EIA, IEA, ASX disclosures, etc.). Prices are spot‑market or rack
where applicable, with the basis line in each commodity's `pricing`
record naming the snapshot date and the FX cross used (typically
RBA AUD/USD).

The hypothetical refining share is fixed at 30 % of current mine
output across every commodity — a deliberately moderate
"what if" — and the per‑segment shares within the pool come from a
mix of industry consensus (e.g. ~80 % UF₆ vs 20 % LEU for the
uranium fuel cycle), Lynas / IEA splits for rare earths, and World
Steel Association mix data for the iron‑ore steel basket.

## BA design system

Tokens, fonts and the `.grid-lines` helper are declared CSS‑first in
`src/styles/global.css`:

- Colours: `bark`, `mist`, `sand`, `khaki`, `coast`, `clay`,
  `bush`, `gumleaf` — same hex values as the live site's compiled
  CSS bundle.
- Type scale: `text-h1-mobile`, `text-h2-mobile`, `text-h3` /
  `text-h3-mobile`, `text-paragraphs` / `text-paragraphs-mobile`,
  `text-accents` — verbatim from the live bundle.
- Fonts: **RJ Afilador** (display) + **RJ Schema** (body) loaded
  via `@font-face` straight from `buildaustralia.com/fonts/`
  (CORS‑open). **Martian Mono** is loaded via a `<link>` tag in
  `ProjectLayout.astro` because Tailwind v4's `@import` inlining
  trips on `@import url(...)` for Google fonts.
- `.grid-lines` reproduces BA's column rails (four 0.5 px vertical
  rules at edge / 33 % / 66 % / edge), with mobile collapsing to
  outer‑only at ≤ 900 px.

## Submission notes

Before BA pushes this into production:

1. **Vendor the BA fonts.** RJ Afilador and RJ Schema currently load
   from `https://buildaustralia.com/fonts/` for development
   convenience. For a self‑contained drop‑in, copy them into
   `/public/fonts/` and update the `@font-face` URLs in
   `src/styles/global.css`.
2. **Rename the project route** from `my-project` to whatever slug
   BA prefers (e.g. `resource-forfeiture` or
   `making-our-own-luck`). Three places need updating:
   - `src/pages/projects/my-project.astro` → match the slug.
   - `src/components/MyProjectCanvas.tsx` → rename the component +
     file to match (e.g. `ResourceForfeitureCanvas`).
   - `src/pages/index.astro` → update the redirect target, or
     delete this dev redirect entirely once the slug is final.
3. **Drop the dev shell.** `ProjectLayout.astro` deliberately omits
   site header / footer — BA's existing layout will wrap this
   automatically when the page is dropped under their `/projects/`
   route.
4. **Cherry‑pick the data.** Every `published: false` flag in
   `commodities.ts` keeps that commodity hidden from the grid.
   Currently bauxite is staged this way (Australia leads the chain
   already, so the "we forfeit value" framing doesn't apply). BA
   may want to flag others on or off.

## Known limitations

- Reverse navigation across scenes is a snap, not a reverse animation
  (intentional — see *Architecture › Scene state machine*).
- The Phase 3 hypothetical (30 % refining pool) is a uniform
  policy assumption, not a per‑commodity feasibility study. Every
  commodity's `note` and `blurb` field qualifies that for the
  reader.
- The shale oil entry is illustrative only — Australia's oil
  reserves are largely kerogen rock and not commercially
  recoverable today. The page surfaces this in its narrative copy
  but the reader should be aware that the dollar figure for that
  commodity is a "what if commercialised" reference number, not a
  forecast.

## License & attribution

Code: copyright © the author, 2026. Granted to buildaustralia.com
under whatever license BA uses for its project pages, on
acceptance.

Data: each commodity's `sources` array credits every figure used
in its calculations. The aggregations and any framing are the
author's; the underlying numbers are public.
