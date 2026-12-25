# AGENTS.md — Alwin's Blog

Concise operational guide for humans and coding agents working in this repository.

## 1. Stack & Architecture

- **Framework:** Astro 5 (static output) + `@astrojs/mdx`, `@astrojs/rss`, `@astrojs/sitemap`.
- **Package manager:** Bun (`bun.lock`). Use `bun install` / `bun run ...`.
- **Zero client JS:** Plain Markdown/MDX posts ship 0 KB of client JS and 100% inlined CSS (`build.inlineStylesheets: 'always'`).

### Key Files
- `astro.config.mjs` — `SITE_URL` / `BASE_PATH` config, MDX, sitemap, inline stylesheets, and Monokai Shiki transformer (keeps syntax colors WCAG AA–compliant on `#2f3039`).
- `src/config.ts` — Single source of truth for site title, author, description, nav, external links, `withBase()`, and UTC date formatters.
- `src/content.config.ts` — Astro Content Layer schema for `src/content/posts/**/*.{md,mdx}` (`title`, `date`, `description?`, `draft`).
- `src/layouts/Base.astro` — HTML shell, critical font preload, Open Graph / Twitter cards, JSON-LD (`WebSite` / `BlogPosting`), Speculation Rules, skip link, `<header>`, `<main>`, `<footer>`.
- `src/layouts/Post.astro` — Article wrapper passing `type="article"` and `publishedTime` to `Base.astro`.
- `src/styles/global.css` — Contrast framed theme (light + dark mode via CSS custom properties + `color-scheme: light dark`, WCAG AA contrast tokens, `:focus-visible`, Forced Colors fallback).
- `src/pages/` — `index.astro` (`/`), `[slug].astro` (`/:slug/`), `about.astro` (`/about/`), `archive.astro` (`/archive/`), `404.astro`, `feed.xml.ts` (`/feed.xml`), `robots.txt.ts` (`/robots.txt`).
- `public/` — `favicon.svg`, `icons.svg` (3 footer symbols: `envelope`, `github`, `rss`), `og-default.png` (1200×630 social card).
- `scripts/sync-obsidian.mjs` — Read-only Obsidian vault sync script (`bun run sync`).
- `.github/workflows/deploy.yml` — GitHub Pages deploy (builds with `SITE_URL=https://alwnraj.github.io` and `BASE_PATH=/blog`).

---

## 2. Obsidian Sync Script (`bun run sync`)

**Script:** `scripts/sync-obsidian.mjs` (`node scripts/sync-obsidian.mjs`, zero external dependencies).

### What It Interacts With
- **Reads (strictly read-only):** `process.env.OBSIDIAN_VAULT` or default `~/Documents/Blog`.
  - **Privacy & safety rule:** Never write to, rename, or modify files inside the Obsidian vault, and never scan outside `OBSIDIAN_VAULT`.
  - Skips dotfiles/hidden directories (`.obsidian/`, `.trash/`, `.DS_Store`), `_`-prefixed folders/files (`_templates/`, `_drafts/`), and root `Welcome.md`.
- **Writes:** `src/content/posts/<slug>/` inside this repo.
  - Each synced folder gets `index.md`, copied/sanitized images, and an empty `.obsidian-sync` marker file.
  - **Safe cleanup:** Only directories containing `.obsidian-sync` are removed if their source note disappears from Obsidian. Hand-maintained posts (e.g. `src/content/posts/remote-ssh.md`) are **never** touched.

### How Sync Transforms Content
1. **Slugs:**
   - Folder-per-post (`<vault>/<folder>/<note>.md`) → slug is `<folder>` (slugified) if the folder has one Markdown file, otherwise the note filename. Renders at `/<slug>/`.
   - Standalone root note (`<vault>/<note>.md`) → slugified filename at `/<slug>/`.
2. **Images:**
   - Rewrites Obsidian embeds `![[file.png]]`, `![[file.png|alt]]`, and `![[file.png|400]]`, as well as relative Markdown images `![alt](file.png)`.
   - Looks up images first in the note's folder, then anywhere in the vault by filename.
   - Copies images into `src/content/posts/<slug>/` with URL-safe lowercase hyphenated filenames (`./clean-name.ext`) so Astro automatically compresses them to WebP/AVIF.
3. **Wikilinks & Comments:**
   - Strips Obsidian `%%...%%` comments (outside code blocks/inline code) so private inline notes never publish.
   - `[[Target]]` / `[[Target|Label]]` links to `/<slug>/` if `Target` is another synced post; otherwise degrades to plain text so no broken links are emitted.
4. **Frontmatter:**
   - Preserves any existing YAML frontmatter / Obsidian Properties (`title`, `date`, `description`, `draft`).
   - Synthesizes `title` (from filename) and `date` (from file `mtime`, `YYYY-MM-DD`) if omitted.
   - Posts with `draft: true` are synced with the flag intact and excluded from routes, RSS, and index lists by Astro.

---

## 3. Design, Accessibility & SEO Invariants

- **Keep the Contrast visual design intact** unless explicitly asked to redesign.
- **Always use `withBase()`** from `src/config.ts` for internal URLs and `public/` assets so both `/` (local/Cloudflare/Vercel) and `BASE_PATH=/blog` (GitHub Pages) work without broken links.
- **Maintain WCAG AA (≥ 4.5:1) contrast** across light mode, dark mode, and Shiki code blocks (`#4466ee` light / `#6688ff` dark links, `#6c6d72` light / `#909194` dark dates, `#ff6675` footer `<3`, solid `#2f3039` code blocks).
- **Keep landmarks & semantics intact:** one `<main id="main-content">`, one `<h1>` per page, uniquely labeled `<nav>` elements (`Primary`, `External links`), `aria-label` on icon-only `<a>` links with `aria-hidden="true"` on `<svg>`.
- **Images:** Never lazy-load above-the-fold LCP images (e.g. `src/pages/about.astro` uses `<Picture>` with `loading="eager"` and `fetchpriority="high"`). Use lowercase image extensions in `src/assets/` for TypeScript compatibility.

---

## 4. Commands & Verification

```bash
bun install                                # install dependencies
bun run sync                               # sync posts + images from ~/Documents/Blog
bun run dev                                # local dev server (http://localhost:4321)
bun run check                              # TypeScript + Astro diagnostics (must be 0 errors)
bun run build                              # production static build to dist/
BASE_PATH=/blog bun run build              # verify GitHub Pages subpath build
```

> In sandboxed environments where `~/.config` / `~/Library/Preferences` is read-only, prefix Astro commands with `ASTRO_TELEMETRY_DISABLED=1`.
