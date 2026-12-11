# Static pages (Astro)

The indexable out-of-combat pages (home, modes, guides, info, changelog) are Astro sources rendered at
build time. The game (`public/battlefield.html`, `public/src/`, `public/vendor/`) is never processed by
Astro or Vite: `public/` is copied into the build untouched.

```bash
pnpm run build:site      # -> dist/site (pages + a copy of public/)
pnpm start               # build, then serve dist/site on http://localhost:3000
pnpm run dev             # Astro dev server with live reload for page editing (port 3000)
```

- `src/layouts/PageLayout.astro`: head (meta, canonical, hreflang, Open Graph, Twitter, JSON-LD), import map,
  footer and the page's own script from `public/src/pages/`.
- `src/components/LanguageMenu.astro`: top-right language switcher (localized pages only).
- `src/components/SiteFooter.astro`: footer navigation and settings/medal buttons.
- `src/i18n/index.js`: `LOCALIZED_SLUGS`, `t()` over `i18n/pages/<locale>.mjs` (a missing key fails the
  build), `localHref` / `pageHref` for relative links, `localizeJsonLd` for structured data.
- `src/pages/[...locale]/<slug>.astro`: one source per page. Extra locales are `es`, `pt-BR` (`/pt-br/`),
  `de`, `fr`, `ja`, `ko`, and `pl`. Pages in `LOCALIZED_SLUGS` build to `/<slug>` and `/<locale>/<slug>` with
  `hreflang` alternates, `og:locale`, and `sitemap.xml` entries; the others (e.g. `changelog`) stay
  English-only.

Rules:
- Every `<script>` / `<style>` is `is:inline` so Vite never bundles or rewrites it; no client-side Astro
  islands or framework components; page behaviour stays in `public/src/pages/*.js` and is loaded as-is.
- Links are relative (`h('./campaign')`) so the itch.io package keeps working; `build.format: 'preserve'`
  keeps `about.html` and `es/index.html`; assets come from `../public` unchanged.
- Keep visible copy, `<title>`, `meta description`, Open Graph / Twitter tags and JSON-LD consistent with
  each other and with the current game facts. `battlefield.html` is `noindex`; contracts open directly as
  `battlefield?mode=contract&id=<contract id>`.
- Home JSON-LD `softwareVersion` is read from `package.json` at build time; `scripts/deploy.mjs` syncs
  sitemap `<lastmod>` dates from the last commit of each page's sources.

`scripts/compare.mjs <refDir> <page.html>...` compares built pages with reference HTML (for example
`git show <rev>:public/about.html`), ignoring formatting only.
