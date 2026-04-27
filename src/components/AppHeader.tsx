/*
  AppHeader — persistent site header.

  Rendered once at the top of ResourceWealthCanvas, above both GridView
  and DetailView. Because it's mounted outside the conditional view
  branch, React keeps the same instance across navigation — it does not
  remount when switching between the grid and a resource page.

  The intro paragraph collapses behind a "Read more" toggle so the
  hero stays compact on first load. The lead sentence is always
  visible; expanding reveals the full editorial framing of the
  three-phase model the rest of the project explores.
*/

import { useState } from "react";

export default function AppHeader() {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="grid-lines relative border-b-[0.5px] border-[#463C2E4D] bg-mist text-bark">
      <div className="relative z-[1] flex py-6 lg:py-16">
        <div className="grid w-full grid-cols-1 items-start gap-5 lg:grid-cols-[33.33%_33.33%_33.33%] lg:gap-0">
          <div className="px-5 lg:pl-10 lg:pr-5">
            <h1 className="text-[32px] leading-[95%] font-bold lg:text-h3">
              Resource Wealth:<br />Making our own luck
            </h1>
          </div>
          <div className="px-5">
            <p className="text-[14px] leading-[1.35] tracking-tight text-bark lg:text-paragraphs">
              Australia is a leader in resource wealth. In a world of
              accelerating demand for industrial inputs, that endowment
              is our ticket into bleeding-edge technology and the
              industries built on it.
            </p>
            {expanded ? (
              <>
                <p className="mt-3 text-[14px] leading-[1.35] tracking-tight text-bark lg:text-paragraphs">
                  For some resources we already lead the world in
                  exports — iron ore is the obvious case — but ship
                  every tonne as raw material, leaving the refining
                  margin and the heavy industry it would anchor
                  offshore. For others we lag countries with a
                  fraction of our deposits, hobbled by regulatory
                  bottlenecks. And in the worst cases, world‑class
                  endowments sit unexplored, unmined, or unprocessed
                  altogether.
                </p>
                <p className="mt-3 text-[14px] leading-[1.35] tracking-tight text-bark lg:text-paragraphs">
                  This is the cost of those gaps — and an outline of
                  the facilities we'd need to onshore more domestic
                  value capture, encourage higher‑intensity
                  extraction, and improve our economic complexity.
                </p>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-tight text-bark/70 underline-offset-4 hover:underline"
              aria-expanded={expanded}
            >
              <span>{expanded ? "Read less" : "Read more"}</span>
              <span aria-hidden>{expanded ? "−" : "+"}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
