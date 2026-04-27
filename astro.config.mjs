// Astro + React + Tailwind v4 — matches the stack buildaustralia.com runs on.
// Tailwind v4 is configured CSS-first in src/styles/global.css (no tailwind.config.js).
// React is registered so components can hydrate as Astro islands, including the
// `client:only="react"` mode used for a full-page interactive project canvas.

import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
  },
});
