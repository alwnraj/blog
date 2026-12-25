# AGENTS.md — Alwin's Obsidian Digital Garden Blog

This repository (`alwnraj/blog`, deployed to `https://alwnraj.github.io/blog/`) runs **[Obsidian Digital Garden](https://github.com/oleeskild/digitalgarden)** (Eleventy v3 + Sass), customized for GitHub Pages subpath hosting and a `notes.ole.dev`-inspired dark indigo theme.

> The previous Astro blog setup is preserved on the local `archive/astro` git branch.

## How Publishing Works

- Notes are published directly from Obsidian using the **Digital Garden** community plugin (`oleeskild/obsidian-digital-garden`).
- Only notes with `dg-publish: true` in frontmatter are uploaded by the plugin into `src/site/notes/` (images go into `src/site/img/user/`).
- Exactly **one** note should have `dg-home: true` (and `tags: [gardenEntry]`) to act as the site homepage (`/`).
- Pushing to `master` triggers `.github/workflows/deploy.yml`, which builds with `PATH_PREFIX=/blog/` and deploys `dist/` to GitHub Pages.

## Key Customizations (Preserve on Upstream Template Updates)

1. **GitHub Pages `/blog/` subpath support:**
   - `.eleventy.js` registers `EleventyHtmlBasePlugin` and sets `pathPrefix: process.env.PATH_PREFIX || "/"`.
   - `src/plugins/dg-search/templates/searchContainer.njk`, `search-index.njk`, `src/plugins/dg-filetree/templates/filetree.njk`, and `src/site/_includes/components/graphScript.njk` use Eleventy's `| url` filter and strip/prepend `GRAPH_BASE` so Search, Graph View, and File Tree work cleanly under `/blog/`.
   - `src/site/styles/digital-garden-base.scss` uses relative `../img/...` asset paths.
2. **Visual Theme (`src/site/styles/custom-style.scss`):**
   - Deep navy-indigo dark theme (`#1a1b26`) with bold editorial serif headings (`Iowan Old Style` / `Georgia`), single-line non-wrapping table measurement cells, centered MathJax display equations, side-by-side `.image-row` multi-image layout, and dark Mermaid diagram theming (`pageheader.njk`).
   - `.env` sets `dgShowFileTree=false` for the uncluttered `notes.ole.dev` top-bar + `⌘ K` Search + `On this page` drawer layout.
3. **Interactive HTML Widgets (`src/helpers/userSetup.js` + `src/site/_includes/components/user/common/footer/widgetResize.njk`):**
   - Place standalone HTML widgets under `src/site/widgets/<post-slug>/<widget>.html` (copied via passthrough).
   - Linking to `/widgets/<post-slug>/<widget>.html` inside a note automatically renders an inline lazy-loaded, auto-resizing `<iframe class="widget-frame">` underneath the link (and works inside collapsible callouts).

## Local Commands

```bash
# Build CSS + Eleventy site into dist/ (root URL)
./node_modules/.bin/sass src/site/styles:dist/styles --style compressed && ./node_modules/.bin/eleventy

# Test exact GitHub Pages /blog/ subpath build
PATH_PREFIX=/blog/ ./node_modules/.bin/eleventy

# Run Eleventy dev server locally
./node_modules/.bin/sass src/site/styles:dist/styles --style compressed && ./node_modules/.bin/eleventy --serve --port 8080

# Run Digital Garden test suite
./node_modules/.bin/vitest run --exclude "src/plugins/!(dg-*)/**"
```
