/*
  Core — animated 3D deposit comparison.

  Architecture
  ------------
  Single React-Three-Fiber Canvas owning ALL the interactive scene state.
  DepositScene mounts two `AnimatedCylinder`s (Australia + benchmark
  country) and drives a phase state machine off the `scene` prop fed in
  from DetailView. Each scene change steps the phase forward through a
  timed sequence (setTimeout chain) — backwards navigation snaps to the
  destination scene's stable end state instead of reverse-animating.

  Three "scenes", one continuous canvas:

  Scene 0 — Endowment
    Two earth-tone cylinders, heights proportional to reserves. AU (bark)
    on the left, benchmark (bush) on the right. Coast-blue rank pills
    above each; country names below.

  Scene 1 — Utilisation (forward sequence, 3.6s)
       0.0s  fadeOld    — reserves pills + country names fade out.
       0.6s  highlight  — top sliver of each cylinder recolours to clay
                          and a callout line/label fades in
                          ("X.XX% utilised annually").
       1.2s  separate   — caps lift a hair off the body so the fracture
                          reads as physical separation.
       1.7s  exit       — bodies slide left off-camera and fade out;
                          caps and callouts stay put.
       2.4s  grow       — caps drop to ground and scale-y to
                          extraction-volume heights.
       3.6s  resume     — country names return below each cap and a clay
                          extraction-rank pill fades in above.

  Scene 2 — Refining hypothetical (forward sequence, 4.8s)
    Only AU is the "subject" — the benchmark cylinder fades out entirely.
    The AU cap rotates ~90° around X so its top face turns toward the
    camera, the cylinder body fades, and the face becomes a pie chart.
    The pie animates in two states: "current" (showing today's tiny
    refined sliver) and "potential" (after slicing in the hypothetical
    refining pool). Wedge callouts route to label anchors that stagger
    vertically when adjacent wedges would collide.

  Sliver amplification
  --------------------
  Utilisation slivers at true scale can be invisible (AU uranium is
  0.28% of a ~4-unit cylinder = ~1px). `computeAmplifyFactors` decides
  a per-pair amplify factor so slivers under READABLE_THRESHOLD_PCT get
  scaled up just enough to be visible — but capped so a smaller country
  never looks comparable to a larger one. The text label always carries
  the REAL percentage; only the geometry is amplified.

  Responsive layout
  -----------------
  Two scaling axes drive narrow-viewport layout:
   - `phase3WidthScale` shrinks the wedge-callout elbow + label-X
     distances at narrow widths so labels stay on-canvas without
     shrinking the pie itself.
   - `compactUtil` collapses the side utilisation callouts into the
     column header stack on viewports below ~700px.
  `mobileScale` further scales the cylinder pair (NOT the title labels)
  on true mobile widths so AU + benchmark fit comfortably.
*/

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { useSpring, animated, to } from "@react-spring/three";
import { Suspense } from "react";
import * as THREE from "three";
import type { ProcessingSegment } from "../data/commodities";
type CoreProps = {
  scene: number;
  auValue: number;
  auUnit: string;
  auLabel: string;
  auRank?: number;
  auExtractionVolume: number;
  auExtractionRank?: number;
  auIntensityPct: number;
  auGlobalSupplyPct: number;
  benchmarkValue: number;
  benchmarkUnit: string;
  benchmarkLabel: string;
  benchmarkRank?: number;
  benchmarkExtractionVolume: number;
  benchmarkExtractionRank?: number;
  benchmarkIntensityPct: number;
  benchmarkGlobalSupplyPct: number;
  // Phase 3 (scene 2) — refined-product segments AU could produce if it
  // refined REFINED_HYPOTHETICAL_FRACTION of mine output. sharePct values
  // sum to 100 across the segments and slice the carved-out 30% wedge.
  phase3Segments?: ProcessingSegment[];
  // Phase 3 ticker values. Raw = post-slice raw remainder AUD. Total =
  // hypothetical post-refining total AUD. RawCurrent = pre-slice raw
  // export AUD (mine output minus what AU already refines). CurrentTotal
  // = current annual export revenue across raw + already-refined.
  phase3RawValueAUD?: number;
  phase3RawCurrentAUD?: number;
  phase3TotalValueAUD?: number;
  phase3CurrentTotalAUD?: number;
  phase3RawProduct?: string; // display label e.g. "U₃O₈ yellowcake"
  // One entry per refined wedge — drives the per-wedge leader-line
  // callouts. valueAUD = potential (post-slice) value;
  // currentValueAUD = today's value (currentAUVolume × price).
  phase3SegmentDisplays?: Array<{
    key: string;
    label: string;
    valueAUD: number;
    currentValueAUD?: number;
  }>;
  // AU's current annual mine output, used to size the "initial" pie
  // state. Non-zero currentAUVolume on a segment becomes a visible
  // mustard sliver in the unsliced pie (reflecting the refined share
  // AU actually makes today, before the hypothetical expands it to
  // REFINED_HYPOTHETICAL_PCT). Uranium → slivers are 0. Iron ore →
  // the ~0.77% of mine output already turned into steel.
  phase3ExtractionVolume?: number;
};

const AU_COLOR = "#463c2e"; // bark
const BENCHMARK_COLOR = "#ada446"; // bush
const HIGHLIGHT_COLOR = "#f45141"; // clay

const BRAND = {
  bark: "#463c2e",
  bush: "#ada446",
  khaki: "#c3be92",
  sand: "#e4decc",
  clay: "#f45141",
  coast: "#417ce5",
  gumleaf: "#68d34d",
};

const RESERVES_MAX_HEIGHT = 4;
const GROUND_Y = -RESERVES_MAX_HEIGHT / 2;
const RADIUS = 0.65;
const SPACING = 1.55;

// Camera-tilt-aware Phase 3 tip angle. The camera sits above the
// horizon (Y=1.8) and looks down at world origin from Z=11. During the
// tip we also dolly the disc forward (+Z) so it grows toward the
// camera; that shortens the camera-to-disc depth and steepens the
// effective tilt. Compute the tilt at the disc's FINAL dolly position
// so the rotation lands the face exactly perpendicular to the camera's
// view ray at rest. Residual mismatch during the transition is
// imperceptible (cos error < 2% across the dolly range).
const CAMERA_POS: [number, number, number] = [0, 1.8, 11];
const PHASE3_DOLLY_Z = 6.5;
const CAMERA_TILT_AT_DISC = Math.atan2(
  CAMERA_POS[1],
  CAMERA_POS[2] - PHASE3_DOLLY_Z,
);
const PHASE3_TIP_ANGLE = Math.PI / 2 - CAMERA_TILT_AT_DISC;
// World Y of the camera's line-of-sight at z = PHASE3_DOLLY_Z. The
// camera looks at world origin from (0, 1.8, 11), so the line passes
// through (0, lerpY, PHASE3_DOLLY_Z) where lerpY scales linearly with
// distance from the look-at point. Placing the disc at this Y centres
// it vertically in the camera frame at the dolly depth.
const PHASE3_DISC_WORLD_Y =
  (CAMERA_POS[1] * (CAMERA_POS[2] - PHASE3_DOLLY_Z)) / CAMERA_POS[2];
// Country label sits a fixed pad below the disc bottom edge in world
// space, so its on-screen Y is identical for tall and short cylinders.
// Without this, the label rides the cylinder group's tip translation
// and lands far below the disc on tall caps (iron ore) while staying
// near the disc on short ones (uranium).
const PHASE3_LABEL_WORLD_Y = PHASE3_DISC_WORLD_Y - RADIUS - 0.5;

/* Utilisation-sliver amplification
   ---------------------------------
   Tiny utilisation slivers (<1% of reserves) are invisible on the
   reserves cylinder, so we scale them up for readability. The scaling
   is decided per-pair so it kicks in only when needed and never makes
   a smaller country look visually comparable to a larger one:

     - If a country's intensity is ≥ READABLE_THRESHOLD_PCT, don't
       amplify it — it's already readable.
     - If it's below, amplify toward AMPLIFY_TARGET_PCT but cap the
       visual percentage so it stays at most
       MAX_SMALLER_FRACTION_OF_LARGER of the comparison country's real
       percentage.
     - If BOTH are below the threshold, amplify both by the same
       factor (bringing the larger of the two up to target) so their
       relative proportions are preserved. */
const READABLE_THRESHOLD_PCT = 1.0;
const AMPLIFY_TARGET_PCT = 1.0;
const MAX_SMALLER_FRACTION_OF_LARGER = 0.75;

function computeAmplifyFactors(
  auPct: number,
  benchPct: number,
): { auFactor: number; benchFactor: number } {
  const auBelow = auPct > 0 && auPct < READABLE_THRESHOLD_PCT;
  const benchBelow = benchPct > 0 && benchPct < READABLE_THRESHOLD_PCT;

  if (auBelow && benchBelow) {
    // Both tiny — scale proportionally so the larger reaches target
    // and the smaller stays at its real ratio.
    const larger = Math.max(auPct, benchPct);
    const factor = AMPLIFY_TARGET_PCT / larger;
    return { auFactor: factor, benchFactor: factor };
  }

  const factorFor = (thisPct: number, otherPct: number): number => {
    if (!(thisPct > 0 && thisPct < READABLE_THRESHOLD_PCT)) return 1;
    const cappedByOther = otherPct * MAX_SMALLER_FRACTION_OF_LARGER;
    const target = Math.min(AMPLIFY_TARGET_PCT, cappedByOther);
    return Math.max(1, target / thisPct);
  };

  return {
    auFactor: factorFor(auPct, benchPct),
    benchFactor: factorFor(benchPct, auPct),
  };
}

type Phase =
  | "scene0"
  | "fadeOld"
  | "highlight"
  | "separate"
  | "exit"
  | "grow"
  | "resume"
  // Phase 3 (refining hypothetical) — subject = AU cylinder.
  // Other labels and the benchmark cylinder fade away first; AU country
  // name stays. Then AU tips 90° around X so its top face turns toward
  // the camera. Once the rotation lands, the body disappears entirely
  // and the disc remains as a flat circular surface. The "current raw
  // export value" callout fades in with a routed line to the disc;
  // brief pause; then the disc carves into a pie chart while a ticker
  // above counts the total revenue up from raw to raw+refined.
  | "p3LabelsOff"
  | "p3Tip"
  | "p3DiscOnly"
  | "p3RawLabel"
  | "p3Slice";

const PHASE_ORDER: Phase[] = [
  "scene0",
  "fadeOld",
  "highlight",
  "separate",
  "exit",
  "grow",
  "resume",
  "p3LabelsOff",
  "p3Tip",
  "p3DiscOnly",
  "p3RawLabel",
  "p3Slice",
];

// Phase 3 pie chart constants. Raw wedge ends fixed at the 12 o'clock
// anchor (THREE angles measured CCW from +X, so 12 o'clock = π/2). The
// start edge sweeps CCW from there as the slice opens. Refined wedges
// grow into the carved space, ordered counter-clockwise from the anchor.
const PIE_ANCHOR = Math.PI / 2;
const REFINED_HYPOTHETICAL_FRACTION = 0.3;
const REFINED_TOTAL_ANGLE = REFINED_HYPOTHETICAL_FRACTION * Math.PI * 2; // 0.6π
// Mustard-bush palette for refined wedges (darkest first → lightest last
// across deeper conversion steps). Falls back to last colour if more
// segments than palette entries exist.
const REFINED_COLORS = ["#6e6627", "#ada446", "#d4c56b"];

const phaseIdx = (p: Phase) => PHASE_ORDER.indexOf(p);
const isAtOrAfter = (p: Phase, target: Phase) =>
  phaseIdx(p) >= phaseIdx(target);

function CameraRig({
  position,
  fov,
  near = 0.1,
  far = 100,
}: {
  position: [number, number, number];
  fov: number;
  near?: number;
  far?: number;
}) {
  const { camera } = useThree();
  useLayoutEffect(() => {
    camera.position.set(position[0], position[1], position[2]);
    camera.near = near;
    camera.far = far;
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      (camera as THREE.PerspectiveCamera).fov = fov;
    }
    camera.updateProjectionMatrix();
    camera.lookAt(0, 0, 0);
  });
  return null;
}

function formatReserve(val: number, unit: string): string {
  return `${val.toLocaleString()} ${unit}`;
}

type CylinderGeom = {
  bodyHeight: number; // reserves-scale height (total visible cylinder in scene 0)
  capHeight: number; // amplified utilisation sliver height (visual cue, not true scale)
  newCapHeight: number; // extraction-scale target height after scene-1 grow
  initCapCenterY: number;
  finalCapCenterY: number;
  growScaleY: number;
};

function computeGeom(
  reserveValue: number,
  extractionValue: number,
  intensityPct: number,
  amplifyFactor: number,
  maxReserveValue: number,
  maxExtractionValue: number,
): CylinderGeom {
  // ZERO_HEIGHT renders genuinely-zero values as a true sliver instead
  // of the 0.3 readability floor — otherwise a country with no
  // production looks visually comparable to a small producer.
  const ZERO_HEIGHT = 0.04;
  const bodyHeight =
    reserveValue === 0
      ? ZERO_HEIGHT
      : Math.max(0.3, RESERVES_MAX_HEIGHT * (reserveValue / maxReserveValue));
  const trueCap = bodyHeight * (intensityPct / 100);
  const capHeight =
    intensityPct === 0
      ? ZERO_HEIGHT
      : Math.max(0.08, trueCap * amplifyFactor);
  const newCapHeight =
    extractionValue === 0
      ? ZERO_HEIGHT
      : Math.max(0.3, RESERVES_MAX_HEIGHT * (extractionValue / maxExtractionValue));
  return {
    bodyHeight,
    capHeight,
    newCapHeight,
    initCapCenterY: GROUND_Y + bodyHeight - capHeight / 2,
    finalCapCenterY: GROUND_Y + newCapHeight / 2,
    growScaleY: newCapHeight / capHeight,
  };
}

/* Single pie wedge whose CircleGeometry rebuilds each frame from the
   current spring values. Disposing + recreating geometry per frame is
   cheap at 96 segments (~96 triangles) and avoids fighting the spring
   system. Wedge collapses to invisible when length ≈ 0. */
function PieWedge({
  thetaStartTarget,
  thetaLengthTarget,
  thetaStartInitial,
  thetaLengthInitial,
  active,
  color,
  y,
  z,
  fadeIn,
}: {
  thetaStartTarget: number;
  thetaLengthTarget: number;
  thetaStartInitial: number;
  thetaLengthInitial: number;
  active: boolean;
  color: string;
  y: number;
  z: number;
  fadeIn: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const fade = useSpring({
    opacity: fadeIn ? 1 : 0,
    config: { duration: 400 },
  });
  const slice = useSpring({
    start: active ? thetaStartTarget : thetaStartInitial,
    length: active ? thetaLengthTarget : thetaLengthInitial,
    config: { tension: 55, friction: 22 },
  });
  useFrame(() => {
    const m = meshRef.current;
    if (!m) return;
    const ts = slice.start.get();
    const tl = Math.max(0.0001, slice.length.get());
    const old = m.geometry;
    m.geometry = new THREE.CircleGeometry(RADIUS, 96, ts, tl);
    if (old) old.dispose();
  });
  return (
    <animated.mesh ref={meshRef} position-x={0} position-y={y} position-z={z}>
      <animated.meshStandardMaterial
        color={color}
        roughness={0.85}
        metalness={0}
        transparent
        opacity={fade.opacity}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </animated.mesh>
  );
}

/* Phase 3 pie chart — replaces the cap once the tip lands. Begins as a
   single full red (clay) disc matching the cap's colour so the swap is
   seamless. On `sliced`, the disc carves out a 30% wedge by sweeping
   its start edge counter-clockwise from the 12 o'clock anchor; the
   refined wedges grow into the carved space, ordered counter-clockwise
   from the anchor by share. */
function Phase3Pie({
  visible,
  sliced,
  segments,
  y,
  z,
  extractionVolume,
}: {
  visible: boolean;
  sliced: boolean;
  segments: ProcessingSegment[];
  y: number;
  z: number;
  /* AU's total annual mine output (in reserves.unit). Used to seed
     each refined wedge's INITIAL angle — the share of current mine
     output that's already refined onshore today. For uranium this is
     0 across all segments; for iron ore ~0.77% total, split across
     HRC / long / plate in proportion to currentAUVolume. */
  extractionVolume?: number;
}) {
  const refined = segments.filter((s) => (s.sharePct ?? 0) > 0);
  const totalRefinedShare = refined.reduce(
    (a, s) => a + (s.sharePct ?? 0),
    0,
  );
  const refinedFraction =
    totalRefinedShare > 0 ? totalRefinedShare / 100 : 1;
  const poolCarveAngle = REFINED_TOTAL_ANGLE * refinedFraction;

  // Per-segment current fraction of total mine output (0 if no
  // extraction volume is provided, or no current AU refined output).
  const currentFractions = refined.map((s) =>
    extractionVolume && extractionVolume > 0
      ? (s.currentAUVolume ?? 0) / extractionVolume
      : 0,
  );

  // Refined wedges. Initial angle = currentFraction of pie. Final angle
  // = max(currentFraction, share-of-pool) — segments whose current
  // refining already exceeds their pool share are PRESERVED at current
  // (gold bullion case), and the pool grows other segments in addition.
  // Total carved area can therefore exceed REFINED_TOTAL_ANGLE.
  let cumulativeCurrent = 0;
  let cumulativeFinal = 0;
  const refinedWedges = refined.map((seg, i) => {
    const currentLen = currentFractions[i] * 2 * Math.PI;
    const poolShareLen =
      ((seg.sharePct ?? 0) / Math.max(1, totalRefinedShare)) * poolCarveAngle;
    const finalLen = Math.max(currentLen, poolShareLen);
    const initialStart = PIE_ANCHOR - cumulativeCurrent - currentLen;
    const targetStart = PIE_ANCHOR - cumulativeFinal - finalLen;
    cumulativeCurrent += currentLen;
    cumulativeFinal += finalLen;
    return {
      key: seg.key,
      color: REFINED_COLORS[Math.min(i, REFINED_COLORS.length - 1)],
      initialStart,
      initialLen: currentLen,
      targetStart,
      targetLen: finalLen,
    };
  });

  // Raw wedge: start edge anchored at PIE_ANCHOR (12 o'clock); end edge
  // sweeps CW (visually) so the raw already has a small carve-out for
  // today's refined sliver, which expands to whatever the refined
  // segments collectively occupy after slicing.
  const initialCarvedAngle = cumulativeCurrent;
  const finalCarvedAngle = cumulativeFinal;
  const rawLengthInitial = 2 * Math.PI - initialCarvedAngle;
  const rawLengthTarget = 2 * Math.PI - finalCarvedAngle;

  return (
    <>
      <PieWedge
        thetaStartInitial={PIE_ANCHOR}
        thetaLengthInitial={rawLengthInitial}
        thetaStartTarget={PIE_ANCHOR}
        thetaLengthTarget={sliced ? rawLengthTarget : rawLengthInitial}
        active
        color={HIGHLIGHT_COLOR}
        y={y}
        z={z}
        fadeIn={visible}
      />
      {refinedWedges.map((w) => (
        <PieWedge
          key={w.key}
          thetaStartInitial={w.initialStart}
          thetaLengthInitial={w.initialLen}
          thetaStartTarget={sliced ? w.targetStart : w.initialStart}
          thetaLengthTarget={sliced ? w.targetLen : w.initialLen}
          active
          color={w.color}
          y={y}
          z={z}
          fadeIn={visible}
        />
      ))}
    </>
  );
}

/* Format AUD into the same shorthand the rest of the app uses (k/m/b/t),
   without importing from data/commodities to keep this module's import
   surface lean. Mirrors `formatAUD` in commodities.ts. */
/* Percent formatter with small-magnitude protection. Mirrors `formatPct`
   in commodities.ts — kept inline to preserve Core's lean import surface.
   Rounds to `digits` decimals; if that rounds to "0.x0", expands precision
   up to `maxDigits` so vanishingly small but non-zero values still show
   signal instead of vanishing into "0%". */
function formatPct(n: number, digits = 0, maxDigits = 4): string {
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
}

function shortFormatAUD(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const shortN = (n: number): string => {
    if (n >= 100) return Math.round(n).toString();
    if (n >= 10) return n.toFixed(2);
    return n.toFixed(3);
  };
  if (abs >= 1e12) return `${sign}A$${shortN(abs / 1e12)}t`;
  if (abs >= 1e9) return `${sign}A$${shortN(abs / 1e9)}b`;
  if (abs >= 1e6) return `${sign}A$${shortN(abs / 1e6)}m`;
  if (abs >= 1e3) return `${sign}A$${shortN(abs / 1e3)}k`;
  return `${sign}A$${Math.round(abs)}`;
}

/* Leader-line callout pointing at a wedge. Used for BOTH refined
   wedges and the raw remainder. The wedge it labels can occupy
   different parts of the pie before vs. after slicing — a single
   useSpring lerps the centre angle (and the displayed AUD) between
   the initial state (current AU exports) and the final state
   (post-slice scenario), driven by the `active` prop.

   Line geometry, group position (Html label anchor), label text and
   label-side transform are all updated imperatively in useFrame, so
   no React re-renders fire during the slice animation. The line
   origin is the wedge's outer edge at the live centre angle; a short
   radial elbow extends outward, then a horizontal segment runs to
   the label X anchor on whichever side of the pie the wedge currently
   sits (cos ≥ 0 → right, cos < 0 → left). */
function Phase3WedgeCallout({
  visible,
  active,
  discY,
  discZ,
  initialAngle,
  finalAngle,
  initialValueAUD,
  finalValueAUD,
  title,
  widthScale,
  labelYOverride,
}: {
  visible: boolean;
  active: boolean;
  discY: number;
  discZ: number;
  initialAngle: number;
  finalAngle: number;
  initialValueAUD: number;
  finalValueAUD: number;
  title: string;
  /* Shrinks the elbow + label-X distances when the canvas is too
     narrow to fit native-width callouts. Pie chart geometry is
     preserved; only the routed lines (and their label anchors) get
     shorter, so labels stay on-canvas without sacrificing the disc
     visual at narrow widths. 1.0 = native width. */
  widthScale: number;
  /* When provided, the elbow + label sit at this fixed world Y
     instead of the angle-derived `discY + elbowR * sin(angle)`. The
     line still originates from the wedge's outer edge, so the routed
     line bends to reach the staggered label position. Used by the
     parent to push closely-positioned wedge labels apart so their
     titles don't overlap. */
  labelYOverride?: number;
}) {
  const elbowR = RADIUS + 0.4 * widthScale;
  const labelX = RADIUS + 1.5 * widthScale;
  const lineZ = discZ + 0.01;

  const computeFor = (a: number) => {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const side: "left" | "right" = cos < 0 ? "left" : "right";
    const sign = side === "left" ? -1 : 1;
    const wedgeEdgeY = discY + RADIUS * sin;
    const elbowY = labelYOverride ?? discY + elbowR * sin;
    // 4-point route to keep the line OUTSIDE the disc when the label
    // has been staggered to a Y that the radial elbow alone would cross
    // through. (1) wedge edge → (2) horizontal to side at wedge-edge Y
    // → (3) vertical at sign*elbowR to staggered label Y → (4)
    // horizontal to label X. The vertical segment sits at |x|=elbowR
    // (just outside the disc), so it never overlaps the pie geometry.
    return {
      side,
      points: [
        [RADIUS * cos, wedgeEdgeY, lineZ] as [number, number, number],
        [sign * elbowR, wedgeEdgeY, lineZ] as [number, number, number],
        [sign * elbowR, elbowY, lineZ] as [number, number, number],
        [sign * labelX, elbowY, lineZ] as [number, number, number],
      ],
      labelPos: [sign * labelX, elbowY, lineZ] as [
        number,
        number,
        number,
      ],
    };
  };

  const initial = computeFor(active ? finalAngle : initialAngle);

  const spring = useSpring({
    a: active ? finalAngle : initialAngle,
    v: active ? finalValueAUD : initialValueAUD,
    config: { tension: 50, friction: 25 },
  });

  const lineRef = useRef<any>(null);
  const groupRef = useRef<THREE.Group>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const labelDivRef = useRef<HTMLDivElement>(null);
  const lastSideRef = useRef<"left" | "right">(initial.side);

  useFrame(() => {
    const a = spring.a.get();
    const v = spring.v.get();
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const side: "left" | "right" = cos < 0 ? "left" : "right";
    const sign = side === "left" ? -1 : 1;
    const wedgeEdgeY = discY + RADIUS * sin;
    const elbowY = labelYOverride ?? discY + elbowR * sin;
    if (lineRef.current?.geometry?.setPositions) {
      lineRef.current.geometry.setPositions([
        RADIUS * cos,
        wedgeEdgeY,
        lineZ,
        sign * elbowR,
        wedgeEdgeY,
        lineZ,
        sign * elbowR,
        elbowY,
        lineZ,
        sign * labelX,
        elbowY,
        lineZ,
      ]);
    }
    if (groupRef.current) {
      groupRef.current.position.set(
        sign * labelX,
        elbowY,
        lineZ,
      );
    }
    if (valueRef.current) {
      valueRef.current.textContent = shortFormatAUD(v);
    }
    if (labelDivRef.current && side !== lastSideRef.current) {
      lastSideRef.current = side;
      labelDivRef.current.style.transform =
        side === "left" ? "translate(-100%, -50%)" : "translate(0, -50%)";
      labelDivRef.current.style.textAlign = side === "left" ? "right" : "left";
    }
  });

  const [lineOpacity, setLineOpacity] = useState(visible ? 1 : 0);
  useEffect(() => {
    const target = visible ? 1 : 0;
    const start = lineOpacity;
    const t0 = performance.now();
    const dur = 500;
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (performance.now() - t0) / dur);
      setLineOpacity(start + (target - start) * t);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return (
    <>
      <Line
        ref={lineRef}
        points={initial.points}
        color={BRAND.bark}
        lineWidth={1.4}
        transparent
        opacity={lineOpacity}
      />
      <group ref={groupRef} position={initial.labelPos}>
        <Html>
          <div
            ref={labelDivRef}
            style={{
              opacity: visible ? 1 : 0,
              transition: "opacity 500ms ease",
              transform:
                initial.side === "left"
                  ? "translate(-100%, -50%)"
                  : "translate(0, -50%)",
              textAlign: initial.side === "left" ? "right" : "left",
            }}
            className="pointer-events-none whitespace-nowrap pr-2 pl-2"
          >
            <div className="font-mono text-[9px] font-bold uppercase tracking-tight text-bark/60">
              {title}
            </div>
            <div className="font-mono text-[11px] font-bold text-bark">
              <span ref={valueRef}>
                {shortFormatAUD(active ? finalValueAUD : initialValueAUD)}
              </span>
            </div>
          </div>
        </Html>
      </group>
    </>
  );
}

/* Ticker that counts up from `from` to `to` over the slice duration.
   Mirrors react-spring's number interpolation: a single useSpring drives
   a number value, which we read in useFrame to imperatively update the
   text content of an Html-anchored div. Avoids re-rendering the React
   tree at 60fps. Positioned at the canvas left edge (matching SceneTitle)
   by deriving world-X from camera + FOV + aspect — must be rendered
   OUTSIDE the scene-scale group so the world-X resolves to the actual
   canvas border, not a scaled inner offset. */
function Phase3Ticker({
  visible,
  active, // when true, animate from → to; otherwise hold at `from`
  from,
  to,
}: {
  visible: boolean;
  active: boolean;
  from: number;
  to: number;
}) {
  const { camera, size } = useThree();
  const valueRef = useRef<HTMLSpanElement>(null);
  const num = useSpring({
    n: active ? to : from,
    config: { tension: 50, friction: 25 },
    immediate: !active && !visible,
  });
  useFrame(() => {
    if (valueRef.current) {
      valueRef.current.textContent = shortFormatAUD(num.n.get());
    }
  });
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 38;
  const aspect = size.width / Math.max(1, size.height);
  const halfHeightAtZ0 =
    camera.position.z * Math.tan((fov / 2) * (Math.PI / 180));
  const halfWidthAtZ0 = halfHeightAtZ0 * aspect;
  // Padding constant lifted to a value that gives ~25px of clearance off
  // the canvas left edge at the worst case (380px desktop canvas height).
  // At wider desktop aspects the canvas keeps the same height, so the
  // pixel clearance derived from this world value stays constant — but
  // 0.55 is enough that small projection / sub-pixel rounding errors
  // never push the first character off the visible area.
  const leftEdgeX = -halfWidthAtZ0 + 0.55;
  // Vertical anchor matches the SceneTitle's world Y so all three scene
  // captions sit at the same on-screen height. No vertical centering
  // transform — the eyebrow row lands at the projected screen Y, with
  // the value flowing below it.
  const tickerY = 3.5;
  return (
    <Html position={[leftEdgeX, tickerY, 0]}>
      <div
        style={{
          opacity: visible ? 1 : 0,
          transition: "opacity 600ms ease",
        }}
        className="pointer-events-none flex flex-col items-start gap-1 whitespace-nowrap text-left"
      >
        <div
          className="font-mono text-[10px] font-bold uppercase tracking-tight transition-colors duration-500"
          style={{ color: active ? "var(--color-bush)" : "var(--color-clay)" }}
        >
          {/* CURRENT / POTENTIAL share one inline-grid cell so the cell
              sizes to the widest word and the two states fade in place
              without nudging "annual export revenue" sideways. Eyebrow
              colour transitions clay → bush as the slice flips active,
              tying the current/potential split to the same scene accent
              shown elsewhere. */}
          <span className="inline-grid">
            <span
              className="col-start-1 row-start-1"
              style={{
                opacity: active ? 0 : 1,
                transition: "opacity 600ms ease",
              }}
            >
              Current
            </span>
            <span
              className="col-start-1 row-start-1"
              style={{
                opacity: active ? 1 : 0,
                transition: "opacity 600ms ease",
              }}
            >
              Potential
            </span>
          </span>{" "}
          annual export revenue
        </div>
        <div className="font-mono text-[18px] font-bold text-bark">
          <span ref={valueRef}>{shortFormatAUD(from)}</span>
        </div>
      </div>
    </Html>
  );
}

/* Top-of-scene title label — mirrors the Phase 3 ticker eyebrow style
   so the three scenes feel like variants of the same caption pattern.
   Anchored to the *actual canvas left edge* by deriving the world X of
   the canvas border from camera position + FOV + aspect, so the title
   stays flush with the canvas border at any viewport width regardless
   of any scene-scale applied to the inner group. Hidden during Phase 3
   because the Phase3Ticker takes over inside that scene. */
function SceneTitle({ scene }: { scene: number }) {
  const { camera, size } = useThree();
  const visible = scene === 0 || scene === 1;
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 38;
  const aspect = size.width / Math.max(1, size.height);
  const halfHeightAtZ0 =
    camera.position.z * Math.tan((fov / 2) * (Math.PI / 180));
  const halfWidthAtZ0 = halfHeightAtZ0 * aspect;
  // Padding constant lifted to a value that gives ~25px of clearance off
  // the canvas left edge at the worst case (380px desktop canvas height).
  // At wider desktop aspects the canvas keeps the same height, so the
  // pixel clearance derived from this world value stays constant — but
  // 0.55 is enough that small projection / sub-pixel rounding errors
  // never push the first character off the visible area.
  const leftEdgeX = -halfWidthAtZ0 + 0.55;
  return (
    <Html position={[leftEdgeX, 3.5, 0]}>
      <div
        style={{
          opacity: visible ? 1 : 0,
          transition: "opacity 600ms ease, color 500ms ease",
          // Scene 0 (deposits) → coast blue, scene 1 (utilisation) →
          // clay red. Mirrors the rank-pill colours so the title and
          // its column ranks read as the same scene accent.
          color: scene === 1 ? "var(--color-clay)" : "var(--color-coast)",
        }}
        className="pointer-events-none whitespace-nowrap text-left font-mono text-[10px] font-bold uppercase tracking-tight"
      >
        <span className="inline-grid">
          <span
            className="col-start-1 row-start-1"
            style={{
              opacity: scene === 0 ? 1 : 0,
              transition: "opacity 600ms ease",
            }}
          >
            Comparing Australia&rsquo;s Deposits
          </span>
          <span
            className="col-start-1 row-start-1"
            style={{
              opacity: scene === 1 ? 1 : 0,
              transition: "opacity 600ms ease",
            }}
          >
            Comparing Resource Utilisation
          </span>
        </span>
      </div>
    </Html>
  );
}

function AnimatedCylinder({
  xPos,
  geom,
  bodyColor,
  phase,
  label,
  sublabel,
  rank,
  extractionRank,
  extractionRankSublabel,
  calloutPct,
  calloutSide, // "left" | "right" — where the callout line/label extends
  phase3Subject = false, // AU = true, benchmark = false. Subject keeps its
  // country label through Phase 3 and is the cylinder that tips. Non-subject
  // fades away fully when Phase 3 starts.
  phase3Segments,
  phase3RawValueAUD = 0,
  phase3RawCurrentAUD = 0,
  phase3TotalValueAUD = 0,
  phase3CurrentTotalAUD = 0,
  phase3RawProduct,
  phase3SegmentDisplays,
  phase3ExtractionVolume,
  phase3WidthScale = 1,
  utilWidthScale = 1,
  compactUtil = false,
}: {
  xPos: number;
  geom: CylinderGeom;
  bodyColor: string;
  phase: Phase;
  label: string;
  sublabel: string;
  rank?: number;
  extractionRank?: number;
  extractionRankSublabel: string;
  calloutPct: number;
  calloutSide: "left" | "right";
  phase3Subject?: boolean;
  phase3Segments?: ProcessingSegment[];
  phase3RawValueAUD?: number;
  phase3RawCurrentAUD?: number;
  phase3TotalValueAUD?: number;
  phase3CurrentTotalAUD?: number;
  phase3RawProduct?: string;
  phase3SegmentDisplays?: Array<{
    key: string;
    label: string;
    valueAUD: number;
    currentValueAUD?: number;
  }>;
  phase3ExtractionVolume?: number;
  phase3WidthScale?: number;
  /* Shrinks the scene-1/2 utilisation callout line length when the
     canvas is too narrow for full-width labels. 1.0 = native length. */
  utilWidthScale?: number;
  /* When true, hides the side-anchored utilisation callout (line +
     label) and instead stacks the utilisation % under the column's
     extraction rank pill. Set on viewports too narrow for the side
     callouts to fit. */
  compactUtil?: boolean;
}) {
  const { bodyHeight, capHeight, newCapHeight, initCapCenterY, finalCapCenterY, growScaleY } =
    geom;
  const bodyCenterY = GROUND_Y + (bodyHeight - capHeight) / 2;
  const bodyMeshHeight = bodyHeight - capHeight;

  const atOrBefore = (p: Phase, target: Phase): boolean =>
    phaseIdx(p) <= phaseIdx(target);

  const isScene0 = phase === "scene0";
  const isResume = phase === "resume";
  // Phase 3 gates — once we step into p3LabelsOff every label except
  // the subject's country name fades out, and the non-subject cylinder
  // fades away entirely.
  const phase3Started = isAtOrAfter(phase, "p3LabelsOff");
  const phase3Tipped = isAtOrAfter(phase, "p3Tip");
  const phase3DiscOnly = isAtOrAfter(phase, "p3DiscOnly");
  const phase3RawLabel = isAtOrAfter(phase, "p3RawLabel");
  const phase3Sliced = isAtOrAfter(phase, "p3Slice");

  const oldLabelsVisible = isScene0; // reserves pill fades out when we leave scene 0 and doesn't come back
  // Country name stays visible during Phase 3 only on the subject cylinder.
  const countryNameVisible =
    (!phase3Started && (isScene0 || isResume)) ||
    (phase3Started && phase3Subject);
  const extractionRankVisible = !phase3Started && isResume;
  const highlightActive = !atOrBefore(phase, "fadeOld");
  const separated = !atOrBefore(phase, "highlight");
  const exited = !atOrBefore(phase, "separate");
  const grown = !atOrBefore(phase, "exit");

  // Body motion is deliberately slow while the fade is quick — the block
  // visually "leaves" fast but keeps drifting in the background so the
  // cap stays uncluttered.
  const bodyMoveSpring = useSpring({
    x: exited ? -10 : 0,
    config: { tension: 40, friction: 22 },
  });
  const bodyFadeSpring = useSpring({
    opacity: exited ? 0 : 1,
    config: { duration: 400 },
  });

  const capColorSpring = useSpring({
    color: highlightActive ? HIGHLIGHT_COLOR : bodyColor,
    config: { duration: 500 },
  });

  const capSeparateSpring = useSpring({
    offset: separated && !grown ? 0.2 : 0,
    config: { duration: 400 },
  });

  const capGrowSpring = useSpring({
    y: grown ? finalCapCenterY : initCapCenterY,
    scaleY: grown ? growScaleY : 1,
    config: { tension: 110, friction: 26 },
  });

  // Non-subject cylinder fades away entirely at Phase 3 start. Subject
  // body fades out only after the tip lands (p3DiscOnly), leaving just
  // the disc on screen as the canvas for the upcoming pie chart.
  const phase3FullFade =
    (!phase3Subject && phase3Started) ||
    (phase3Subject && phase3DiscOnly);
  const phase3FadeSpring = useSpring({
    opacity: phase3FullFade ? 0 : 1,
    config: { duration: 600 },
  });

  // Tip rotation — subject only. Rotates the cap group around its own
  // centre so the top face turns toward the camera. Angle is slightly
  // less than π/2 to account for the camera looking down at ~9° from
  // its (0, 1.8, 11) perch — see PHASE3_TIP_ANGLE.
  const tipRotationSpring = useSpring({
    rotX: phase3Subject && phase3Tipped ? PHASE3_TIP_ANGLE : 0,
    config: { tension: 90, friction: 22 },
  });

  // Phase 3 translate — subject only. During the tip we slide the whole
  // cylinder group to land the cap's (rotated) top face at a FIXED world
  // position regardless of cap height. After the π/2-ish tip, the cap's
  // top face shifts by (cos θ × halfH, sin θ × halfH) from the cap centre.
  // Subtracting that shift from the parent's y/z targets anchors the
  // pie disc at (0, PHASE3_DISC_WORLD_Y, PHASE3_DOLLY_Z) regardless of
  // newCapHeight — otherwise taller caps (iron ore) end up visibly
  // closer to the camera than shorter ones (uranium).
  const phase3HalfCap = newCapHeight / 2;
  const phase3TopOffsetY = Math.cos(PHASE3_TIP_ANGLE) * phase3HalfCap;
  const phase3TopOffsetZ = Math.sin(PHASE3_TIP_ANGLE) * phase3HalfCap;
  const phase3MoveSpring = useSpring({
    x: phase3Subject && phase3Tipped ? 0 : xPos,
    y:
      phase3Subject && phase3Tipped
        ? PHASE3_DISC_WORLD_Y - finalCapCenterY - phase3TopOffsetY
        : 0,
    z:
      phase3Subject && phase3Tipped
        ? PHASE3_DOLLY_Z - phase3TopOffsetZ
        : 0,
    config: { tension: 60, friction: 22 },
  });

  // Country-label world-Y target. Switches from its scene-0 anchor
  // (just below ground) to a fixed Phase 3 anchor (pad below the disc)
  // when the subject cylinder tips. Combined with phase3MoveSpring's Y
  // below, the label's local Y compensates for the cylinder group's
  // tip translation so the label lands at the SAME world Y — and
  // therefore the same on-screen Y — for every cap height.
  const labelWorldYSpring = useSpring({
    y:
      phase3Subject && phase3Tipped
        ? PHASE3_LABEL_WORLD_Y
        : GROUND_Y - 0.9,
    config: { tension: 60, friction: 22 },
  });

  // Country-label world-Z target. Tall caps push the parent group's Z
  // toward the camera (parent.z = PHASE3_DOLLY_Z - sin(θ)*halfCap), and
  // the label inherits that depth. Closer-to-camera Z foreshortens the
  // world-Y gap on screen, so on tall columns the label visually rides
  // up into the disc. Pin the label's world Z at PHASE3_DOLLY_Z (same
  // depth as the disc centre) so its apparent vertical offset from the
  // disc is constant regardless of newCapHeight.
  const labelWorldZSpring = useSpring({
    z: phase3Subject && phase3Tipped ? PHASE3_DOLLY_Z : 0,
    config: { tension: 60, friction: 22 },
  });

  // DOM fades (pills, country, callout label, final label) run via CSS
  // transitions on plain divs — @react-spring/three's animated proxy is
  // three-only, so spring values don't drive DOM styles. Only the 3D
  // <Line> callout still needs a spring for its material opacity.
  // Callout material fades in at highlight and STAYS through grow +
  // resume so the utilisation callout coexists with the global-supply
  // rank pill for a richer read. It only fades out once we step into
  // Phase 3 (p3LabelsOff), when all scene-1 labels go away together.
  const calloutActive = highlightActive && !phase3Started;
  const calloutSpring = useSpring({
    opacity: calloutActive ? 1 : 0,
    config: { duration: 500 },
  });

  // Callout geometry — line leaves the cap's outer side at the cap's
  // FINAL Y (after grow), routes out + up/down to a uniform label Y
  // shared by both cylinders so the two labels sit at the same height
  // regardless of each cap's individual size.
  const capSideX = calloutSide === "left" ? -RADIUS : RADIUS;
  const calloutDirX = calloutSide === "left" ? -1 : 1;
  const UTIL_LABEL_Y = 0.3; // world Y where both utilisation labels anchor
  // Shrink the elbow + label-X offsets on narrow viewports so the label
  // anchor stays within canvas bounds.
  const utilElbowOffset = 0.6 * utilWidthScale;
  const utilLabelOffset = 2.0 * utilWidthScale;
  const lineStart: [number, number, number] = [
    capSideX,
    finalCapCenterY,
    0,
  ];
  const lineElbow: [number, number, number] = [
    capSideX + calloutDirX * utilElbowOffset,
    UTIL_LABEL_Y,
    0,
  ];
  const lineEnd: [number, number, number] = [
    capSideX + calloutDirX * utilLabelOffset,
    UTIL_LABEL_Y,
    0,
  ];
  const labelAnchor: [number, number, number] = lineEnd;

  return (
    <animated.group
      position-x={phase3MoveSpring.x}
      position-y={phase3MoveSpring.y}
      position-z={phase3MoveSpring.z}
    >
      {/* Main body (reserves minus amplified cap) — translates left +
          fades on exit. Cap and labels stay at x=0 relative to this
          group so only the body leaves. */}
      <animated.mesh
        position-x={bodyMoveSpring.x}
        position-y={bodyCenterY}
        position-z={0}
      >
        <cylinderGeometry args={[RADIUS, RADIUS, bodyMeshHeight, 96]} />
        <animated.meshStandardMaterial
          color={bodyColor}
          roughness={0.85}
          metalness={0}
          transparent
          opacity={bodyFadeSpring.opacity}
        />
      </animated.mesh>

      {/* Utilisation cap — splits off, recolours, separates, then grows
          to extraction-scale. Position uses separate-offset + grow-y;
          they're exclusive so addition is safe. Wrapped in an animated
          group so Phase 3 can tip the cap 90° around its OWN centre
          (rotation pivot = group origin = cap centre). The mesh inside
          carries scale-y from the grow spring. */}
      <animated.group
        position-y={capGrowSpring.y.to(
          (y) => y + capSeparateSpring.offset.get(),
        )}
        rotation-x={tipRotationSpring.rotX}
      >
        <animated.mesh position-x={0} position-y={0} position-z={0} scale-y={capGrowSpring.scaleY}>
          <cylinderGeometry args={[RADIUS, RADIUS, capHeight, 96]} />
          <animated.meshStandardMaterial
            color={capColorSpring.color}
            roughness={0.85}
            metalness={0}
            transparent
            opacity={phase3FadeSpring.opacity}
            depthWrite={false}
          />
        </animated.mesh>
      </animated.group>

      {/* Phase 3 disc + callouts — only render for the subject cylinder.
          Disc Y/Z offsets compensate for the cap's tip rotation: cos and
          sin of PHASE3_TIP_ANGLE map the cap's local +Y top-face vector
          into world space, so the disc lands flush on the camera-facing
          surface (not behind it). Tiny Z epsilon avoids z-fighting with
          the still-fading cap. */}
      {(() => {
        if (!phase3Subject) return null;
        const halfH = newCapHeight / 2;
        const discY = finalCapCenterY + Math.cos(PHASE3_TIP_ANGLE) * halfH;
        const discZ = Math.sin(PHASE3_TIP_ANGLE) * halfH + 0.005;

        // Per-segment callouts. We compute BOTH the initial centre
        // angle (where the wedge sits when the disc first appears,
        // showing AU's current export mix) and the FINAL centre angle
        // (post-slice scenario). The Phase3WedgeCallout component lerps
        // between them as `active` flips. Mirrors Phase3Pie's geometry:
        // wedges anchor CW from PIE_ANCHOR; each wedge length is
        // currentLen (initial) or max(currentLen, poolShareLen) (final).
        const refinedActive = (phase3Segments ?? []).filter(
          (s) => (s.sharePct ?? 0) > 0,
        );
        const totalShare = refinedActive.reduce(
          (a, s) => a + (s.sharePct ?? 0),
          0,
        );
        const refinedFrac = totalShare > 0 ? totalShare / 100 : 1;
        const carved = REFINED_TOTAL_ANGLE * refinedFrac;

        let cumInitial = 0;
        let cumFinal = 0;
        const refinedCallouts = refinedActive.map((s) => {
          const currentLen =
            phase3ExtractionVolume && phase3ExtractionVolume > 0
              ? ((s.currentAUVolume ?? 0) / phase3ExtractionVolume) * 2 * Math.PI
              : 0;
          const poolShareLen =
            ((s.sharePct ?? 0) / Math.max(1, totalShare)) * carved;
          const finalLen = Math.max(currentLen, poolShareLen);
          const initialAngle = PIE_ANCHOR - cumInitial - currentLen / 2;
          const finalAngle = PIE_ANCHOR - cumFinal - finalLen / 2;
          cumInitial += currentLen;
          cumFinal += finalLen;
          const display = phase3SegmentDisplays?.find((d) => d.key === s.key);
          return {
            key: s.key,
            title: display?.label ?? s.label,
            initialAngle,
            finalAngle,
            initialValueAUD: display?.currentValueAUD ?? 0,
            finalValueAUD: display?.valueAUD ?? 0,
          };
        });

        // Raw-remainder callout. Spans the leftover arc starting at
        // PIE_ANCHOR sweeping CCW. Centre = anchor + half the leftover.
        const rawInitialSpan = 2 * Math.PI - cumInitial;
        const rawFinalSpan = 2 * Math.PI - cumFinal;
        const rawInitialAngle = PIE_ANCHOR + rawInitialSpan / 2;
        const rawFinalAngle = PIE_ANCHOR + rawFinalSpan / 2;
        const rawCallout = {
          key: "__raw__",
          title: phase3RawProduct ?? "Raw export",
          initialAngle: rawInitialAngle,
          finalAngle: rawFinalAngle,
          initialValueAUD: phase3RawCurrentAUD,
          finalValueAUD: phase3RawValueAUD,
        };

        const allCallouts = [rawCallout, ...refinedCallouts];

        /* Stagger label Ys per side so closely-positioned wedges
           don't overlap. Compute each callout's "natural" Y from its
           final angle, group by left/right side, sort top-to-bottom,
           then walk the list and clamp each subsequent label to at
           least MIN_LABEL_GAP world units below the previous one.
           Lines bend to reach the staggered Y. */
        const elbowRForStagger = RADIUS + 0.4 * phase3WidthScale;
        // Just enough vertical separation that two adjacent labels' text
        // boxes don't overlap (label is ~9px title + 11px value + ~2px
        // gap ≈ 22px tall). 0.32 world units ≈ 13px at canvas h=300 —
        // the ascender of the lower label clears the descender of the
        // upper one without forcing a big visible gap.
        const MIN_LABEL_GAP = 0.32;
        const naturalY = (a: number) =>
          discY + elbowRForStagger * Math.sin(a);
        const calloutsWithSide = allCallouts.map((c) => ({
          ...c,
          side:
            Math.cos(c.finalAngle) < 0 ? ("left" as const) : ("right" as const),
          natY: naturalY(c.finalAngle),
        }));
        const stagger = (cs: typeof calloutsWithSide) => {
          const sorted = [...cs].sort((a, b) => b.natY - a.natY);
          const out: { key: string; y: number }[] = [];
          for (const c of sorted) {
            const prev = out[out.length - 1];
            const minBelow = prev ? prev.y - MIN_LABEL_GAP : Infinity;
            out.push({ key: c.key, y: Math.min(c.natY, minBelow) });
          }
          return Object.fromEntries(out.map((o) => [o.key, o.y]));
        };
        const leftYByKey = stagger(
          calloutsWithSide.filter((c) => c.side === "left"),
        );
        const rightYByKey = stagger(
          calloutsWithSide.filter((c) => c.side === "right"),
        );
        const yByKey: Record<string, number> = {
          ...leftYByKey,
          ...rightYByKey,
        };

        return (
          <>
            <Phase3Pie
              visible={phase3DiscOnly}
              sliced={phase3Sliced}
              segments={phase3Segments ?? []}
              y={discY}
              z={discZ}
              extractionVolume={phase3ExtractionVolume}
            />
            {/* Phase3Ticker is rendered by DepositScene (outside the
                scene-scale group) so it can anchor at the canvas left
                border just like SceneTitle. */}
            {allCallouts.map((c) => {
              // Show pre-slice only if this product already has a current
              // export value (raw always; refined only if AU already
              // refines some of it). Zero-current refined segments
              // (uranium yellowcake, vanadium VRFB feedstock) only fade
              // in once slicing has revealed their wedge.
              const hasCurrent = c.initialValueAUD > 0;
              const visible = phase3Sliced || (phase3RawLabel && hasCurrent);
              return (
                <Phase3WedgeCallout
                  key={c.key}
                  visible={visible}
                  active={phase3Sliced}
                  discY={discY}
                  discZ={discZ}
                  initialAngle={c.initialAngle}
                  finalAngle={c.finalAngle}
                  initialValueAUD={c.initialValueAUD}
                  finalValueAUD={c.finalValueAUD}
                  title={c.title}
                  widthScale={phase3WidthScale}
                  labelYOverride={yByKey[c.key]}
                />
              );
            })}
          </>
        );
      })()}

      {/* Reserves rank pill + reserve metric. Anchored above the original
          (scene-0) cylinder top. Fades out the moment we leave scene 0
          and doesn't return — the extraction pill replaces it. Plain div
          because @react-spring/three's animated proxy is three-only. */}
      <Html position={[0, bodyHeight + GROUND_Y + 0.7, 0]} center>
        <div
          style={{
            opacity: oldLabelsVisible ? 1 : 0,
            transition: "opacity 800ms ease",
          }}
          className="pointer-events-none flex flex-col items-center gap-1.5 whitespace-nowrap text-center"
        >
          {rank !== undefined ? (
            <span className="inline-flex items-center bg-coast px-2.5 py-1 font-bold leading-none text-mist text-[15px] lg:text-[17px]">
              {rank === 99 ? "–" : `#${rank}`}
            </span>
          ) : null}
          <div className="font-mono text-[11px] font-bold uppercase tracking-tight text-bark">
            {sublabel}
          </div>
        </div>
      </Html>

      {/* Extraction rank pill — anchored above the grown cap. Only visible
          once we reach resume. Clay-coloured to distinguish from the
          reserves pill (coast). Hides again when scene 2 begins.
          On compact (narrow) viewports, the per-column utilisation % is
          stacked beneath the global-supply line so the side callout
          isn't needed to convey it. The Y anchor sits ~0.2 world units
          higher when compact to push the whole label group clear of
          the Phase 2 column tops. */}
      <Html
        position={[
          0,
          GROUND_Y + newCapHeight + (compactUtil ? 0.95 : 0.7),
          0,
        ]}
        center
      >
        <div
          style={{
            opacity: extractionRankVisible ? 1 : 0,
            transition: "opacity 800ms ease",
          }}
          className="pointer-events-none flex flex-col items-center gap-1.5 whitespace-nowrap text-center"
        >
          {extractionRank !== undefined ? (
            <span className="inline-flex items-center bg-clay px-2.5 py-1 font-bold leading-none text-mist text-[15px] lg:text-[17px]">
              {extractionRank === 99 ? "–" : `#${extractionRank}`}
            </span>
          ) : null}
          <div className="font-mono text-[11px] font-bold uppercase tracking-tight text-bark">
            {extractionRankSublabel}
          </div>
          {compactUtil ? (
            <div className="-mt-1 font-mono text-[11px] font-bold uppercase tracking-tight text-clay">
              {formatPct(calloutPct, 2)} utilised annually
            </div>
          ) : null}
        </div>
      </Html>

      {/* Country label — below the column. Visible at scene 0, fades
          out with the reserves pill, then fades BACK in at resume. The
          label's WORLD Y is normalised across cylinder heights via
          labelWorldYSpring; subtracting the parent group's Y translation
          gives the local Y needed to land at that world Y, so tall caps
          (iron ore) and short caps (uranium) both sit the same distance
          below the disc in Phase 3. */}
      <animated.group
        position-y={to(
          [labelWorldYSpring.y, phase3MoveSpring.y],
          (wy, py) => wy - py,
        )}
        position-z={to(
          [labelWorldZSpring.z, phase3MoveSpring.z],
          (wz, pz) => wz - pz,
        )}
      >
        <Html position={[0, 0, 0]} center>
          <div
            style={{
              opacity: countryNameVisible ? 1 : 0,
              transition: "opacity 800ms ease",
            }}
            className="pointer-events-none whitespace-nowrap text-center"
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-tight text-bark">
              {label}
            </div>
          </div>
        </Html>
      </animated.group>

      {/* Callout — line + label pointing at the cap. Suppressed on
          compact viewports where the utilisation % is stacked under
          the column header instead. */}
      {compactUtil ? null : (
        <>
          <Line
            points={[lineStart, lineElbow, lineEnd]}
            color={HIGHLIGHT_COLOR}
            lineWidth={1}
            transparent
            opacity={calloutSpring.opacity as unknown as number}
          />
          <Html position={labelAnchor}>
            <div
              style={{
                opacity: calloutActive ? 1 : 0,
                transition: "opacity 800ms ease",
                // Anchor the label's *inner* edge to the line end and
                // shift it vertically to centre on the endpoint. The
                // text then flows outward, never back over the cap.
                transform:
                  calloutSide === "left"
                    ? "translate(-100%, -50%)"
                    : "translate(0, -50%)",
              }}
              className={`pointer-events-none whitespace-nowrap pr-2 pl-2 ${calloutSide === "left" ? "text-right" : "text-left"}`}
            >
              <div className="font-mono text-[11px] font-bold uppercase tracking-tight text-clay">
                {formatPct(calloutPct, 2)} utilised annually
              </div>
            </div>
          </Html>
        </>
      )}

    </animated.group>
  );
}


function DepositScene(props: CoreProps) {
  const {
    scene,
    auValue,
    auUnit,
    auLabel,
    auRank,
    auExtractionVolume,
    auExtractionRank,
    auIntensityPct,
    auGlobalSupplyPct,
    benchmarkValue,
    benchmarkUnit,
    benchmarkLabel,
    benchmarkRank,
    benchmarkExtractionVolume,
    benchmarkExtractionRank,
    benchmarkIntensityPct,
    benchmarkGlobalSupplyPct,
    phase3Segments,
    phase3RawValueAUD,
    phase3RawCurrentAUD,
    phase3TotalValueAUD,
    phase3CurrentTotalAUD,
    phase3RawProduct,
    phase3SegmentDisplays,
    phase3ExtractionVolume,
  } = props;

  const maxReserve = Math.max(auValue, benchmarkValue);
  const maxExtraction = Math.max(auExtractionVolume, benchmarkExtractionVolume);
  const { auFactor, benchFactor } = computeAmplifyFactors(
    auIntensityPct,
    benchmarkIntensityPct,
  );

  const auGeom = computeGeom(
    auValue,
    auExtractionVolume,
    auIntensityPct,
    auFactor,
    maxReserve,
    maxExtraction,
  );
  const benchGeom = computeGeom(
    benchmarkValue,
    benchmarkExtractionVolume,
    benchmarkIntensityPct,
    benchFactor,
    maxReserve,
    maxExtraction,
  );

  const [phase, setPhase] = useState<Phase>(
    scene >= 1 ? "resume" : "scene0",
  );
  // Track last scene to distinguish forward vs. backward navigation.
  // Scene animations only play when advancing (e.g. 1 → 2); going back
  // (2 → 1) snaps to the target scene's stable end state so the user
  // doesn't re-watch the whole transition in reverse.
  const prevSceneRef = useRef(scene);

  useEffect(() => {
    const prev = prevSceneRef.current;
    prevSceneRef.current = scene;
    const goingForward = scene > prev;

    if (scene === 0) {
      setPhase("scene0");
      return;
    }

    if (scene === 1) {
      if (!goingForward) {
        // Backward nav (scene 2 → 1): snap straight to scene 1's stable
        // end state. Reverse-animating the Phase 3 tip + slice was
        // explicitly avoided — it'd make every back-press a 5s wait.
        setPhase("resume");
        return;
      }
      setPhase("fadeOld");
      const t1 = setTimeout(() => setPhase("highlight"), 600);
      const t2 = setTimeout(() => setPhase("separate"), 1200);
      const t3 = setTimeout(() => setPhase("exit"), 1700);
      const t4 = setTimeout(() => setPhase("grow"), 2400);
      const t5 = setTimeout(() => setPhase("resume"), 3600);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
        clearTimeout(t4);
        clearTimeout(t5);
      };
    }

    // Scene 2 — Phase 3 refining hypothetical. Forward sequence
    // (4.8s total):
    //   0.0s  p3LabelsOff — scene 1 labels + benchmark cylinder fade.
    //   0.8s  p3Tip       — AU cap rotates ~90° around X so its top
    //                       face turns toward the camera, with a Y/Z
    //                       compensation translate so the disc lands
    //                       at a fixed world position regardless of
    //                       cap height.
    //   1.8s  p3DiscOnly  — body fades; the disc replaces the cap as
    //                       the canvas for the pie chart.
    //   2.4s  p3RawLabel  — "current annual export revenue" + each
    //                       wedge's per-product current value fades
    //                       in.
    //   4.8s  p3Slice     — pie carves out the hypothetical refining
    //                       pool; ticker counts up to total potential
    //                       revenue; eyebrow swaps clay → bush.
    if (scene === 2) {
      if (!goingForward) {
        setPhase("resume");
        return;
      }
      setPhase("p3LabelsOff");
      const t1 = setTimeout(() => setPhase("p3Tip"), 800);
      const t2 = setTimeout(() => setPhase("p3DiscOnly"), 1800);
      // Hold on the "current exports" state long enough for viewers to
      // read the raw-value callout + sliver before the pie expands.
      const t3 = setTimeout(() => setPhase("p3RawLabel"), 2400);
      const t4 = setTimeout(() => setPhase("p3Slice"), 4800);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
        clearTimeout(t4);
      };
    }
  }, [scene]);

  // Phase 3 wedge callouts route to labels at world X = ±(RADIUS + 1.5),
  // which slide off-canvas at narrow widths because Html labels don't
  // shrink with their anchor. Rather than scaling the whole scene (which
  // makes the pie smaller), we shorten just the elbow + label-X
  // distances so the routed lines stay attached to the disc but their
  // label anchors come closer to the disc on narrow viewports — pie at
  // full size, labels still on canvas. Linear ramp from 0.35 at 800px
  // down to 1.0 at 1200px+.
  const { size } = useThree();
  const widthScale = (() => {
    const w = size.width;
    if (w >= 1200) return 1;
    if (w <= 800) return 0.35;
    return 0.35 + ((w - 800) / 400) * 0.65;
  })();
  // Scene-1/2 utilisation callouts at z=0 have a far wider visible field
  // than the Phase 3 disc at z=6.5, so they need much less aggressive
  // shrinking. Stay at native length down to ~600px, then ramp.
  const utilWidthScale = (() => {
    const w = size.width;
    if (w >= 900) return 1;
    if (w <= 500) return 0.4;
    return 0.4 + ((w - 500) / 400) * 0.6;
  })();
  // Below ~700px the side callouts can't fit a multi-character pct +
  // "utilised annually" without colliding with the cylinders, so we
  // collapse the utilisation % into the column header stack instead.
  const compactUtil = size.width < 700;
  // At true mobile widths even the cylinders themselves get cramped —
  // gently shrink the cylinder pair (NOT the title labels) so AU +
  // benchmark fit comfortably with their country names below. Stays at
  // native size at 600px+, ramps down to 0.75 at 360px.
  const mobileScale = (() => {
    const w = size.width;
    if (w >= 600) return 1;
    if (w <= 360) return 0.75;
    return 0.75 + ((w - 360) / 240) * 0.25;
  })();

  // Phase 3 disc-Y anchor for the ticker is fixed in world space:
  // PHASE3_DISC_WORLD_Y is the disc's centre, RADIUS is its top edge.
  const phase3RawLabelActive = isAtOrAfter(phase, "p3RawLabel");
  const phase3SlicedActive = isAtOrAfter(phase, "p3Slice");

  return (
    <>
      <SceneTitle scene={scene} />
      <Phase3Ticker
        visible={phase3RawLabelActive}
        active={phase3SlicedActive}
        from={phase3CurrentTotalAUD ?? 0}
        to={phase3TotalValueAUD ?? 0}
      />
      <group scale={mobileScale}>
        <AnimatedCylinder
          xPos={-SPACING}
          geom={auGeom}
          bodyColor={AU_COLOR}
          phase={phase}
          label={auLabel}
          sublabel={formatReserve(auValue, auUnit)}
          rank={auRank}
          extractionRank={auExtractionRank}
          extractionRankSublabel={`${formatPct(auGlobalSupplyPct, 1)} of global supply`}
          calloutPct={auIntensityPct}
          calloutSide="left"
          phase3Subject
          phase3Segments={phase3Segments}
          phase3RawValueAUD={phase3RawValueAUD}
          phase3RawCurrentAUD={phase3RawCurrentAUD}
          phase3TotalValueAUD={phase3TotalValueAUD}
          phase3CurrentTotalAUD={phase3CurrentTotalAUD}
          phase3RawProduct={phase3RawProduct}
          phase3SegmentDisplays={phase3SegmentDisplays}
          phase3ExtractionVolume={phase3ExtractionVolume}
          phase3WidthScale={widthScale}
          utilWidthScale={utilWidthScale}
          compactUtil={compactUtil}
        />
        <AnimatedCylinder
          xPos={SPACING}
          geom={benchGeom}
          bodyColor={BENCHMARK_COLOR}
          phase={phase}
          label={benchmarkLabel}
          sublabel={formatReserve(benchmarkValue, benchmarkUnit)}
          rank={benchmarkRank}
          extractionRank={benchmarkExtractionRank}
          extractionRankSublabel={`${formatPct(benchmarkGlobalSupplyPct, 1)} of global supply`}
          calloutPct={benchmarkIntensityPct}
          calloutSide="right"
          utilWidthScale={utilWidthScale}
          compactUtil={compactUtil}
        />
      </group>
    </>
  );
}

export default function Core(props: CoreProps) {
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, premultipliedAlpha: false }}
      style={{ width: "100%", height: "100%", background: "transparent" }}
    >
      <CameraRig position={CAMERA_POS} fov={38} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[3, 4, 5]} intensity={0.9} />
      <directionalLight position={[-3, -2, -4]} intensity={0.3} />
      <Suspense fallback={null}>
        <DepositScene {...props} />
      </Suspense>
    </Canvas>
  );
}
