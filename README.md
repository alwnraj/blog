# Alwin's Blog

Personal blog built with Astro + MDX.

## Commands

```bash
bun install
bun run sync     # sync posts + images from ~/Documents/Blog (Obsidian vault)
bun run dev      # local preview at http://localhost:4321
bun run build    # build static site to dist/
bun run preview  # preview built dist/
bun run check    # TypeScript & Astro checks
```

## Writing in Obsidian

Keep writing in `~/Documents/Blog` (one folder per post with its `.md` + images, or standalone `.md` files). Run `bun run sync` to copy posts and images into `src/content/posts/`, convert `![[image.png]]` embeds to standard Markdown, and fill in default `title`/`date` frontmatter if missing (override vault path with `OBSIDIAN_VAULT=/path/to/vault`). Your Obsidian vault is never modified.

## Writing a Post

Drop a `.md` or `.mdx` file into `src/content/posts/` (the filename becomes the URL slug, e.g. `my-post.md` → `/my-post/`):

```markdown
---
title: "Post title"
date: 2026-12-17
description: "Optional summary for RSS and meta tags"
draft: false
---
```

## Deployment

- **GitHub Pages:** Push to `master` (or `main`) and set **Settings → Pages → Source** to **GitHub Actions** (`.github/workflows/deploy.yml` builds with `BASE_PATH=/blog`).
- **Cloudflare Pages / Vercel / custom domain:** Point directly at the repo with build command `npm run build` and output directory `dist` (uses root `/` automatically).
