const fs = require("fs");
const path = require("path");
const { parse } = require("node-html-parser");

function buildWidgetIndex() {
  const root = path.resolve(__dirname, "../site/widgets");
  const index = new Map();
  if (!fs.existsSync(root)) return index;
  function walk(dir, relPrefix) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (/\.html?$/i.test(entry.name)) {
        index.set(entry.name.toLowerCase(), `/widgets/${rel}`);
      }
    }
  }
  walk(root, "");
  return index;
}

function userMarkdownSetup(md) {
  // User markdown-it extensions go here.
}

function userEleventySetup(eleventyConfig) {
  // Serve standalone interactive HTML widgets placed in src/site/widgets/
  eleventyConfig.addPassthroughCopy("src/site/widgets");

  // Sort published non-home notes newest-first by `created` (supporting Obsidian plugin's dg-note-properties)
  eleventyConfig.addFilter("publishedPosts", function (notes) {
    const getCreated = (item) =>
      item.data?.created ||
      item.data?.["dg-note-properties"]?.created ||
      item.data?.["dg-note-properties"]?.date ||
      item.date ||
      0;

    return (notes || [])
      .filter((item) => {
        const tags = item.data?.tags || [];
        return !tags.includes("gardenEntry") && !tags.includes("page") && !item.data?.hide;
      })
      .sort((a, b) => {
        const da = new Date(getCreated(a)).getTime() || 0;
        const db = new Date(getCreated(b)).getTime() || 0;
        return db - da;
      });
  });

  eleventyConfig.addFilter("postCreated", function (data) {
    return (
      data?.created ||
      data?.["dg-note-properties"]?.created ||
      data?.["dg-note-properties"]?.date ||
      ""
    );
  });

  eleventyConfig.addFilter("postDescription", function (data) {
    return data?.description || data?.["dg-note-properties"]?.description || "";
  });

  eleventyConfig.addFilter("formatPostDate", function (val) {
    if (!val) return "";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  });

  eleventyConfig.addFilter("isoDateShort", function (val) {
    if (!val) return "";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toISOString().slice(0, 10);
  });

  eleventyConfig.addFilter("fixFeedUrls", function (html, siteBaseUrl) {
    if (!html || !siteBaseUrl) return html;
    const base = siteBaseUrl.replace(/\/+$/, "");
    const widgetIndex = buildWidgetIndex();
    return html
      .replace(/(src|href)="(\/(?!\/)[^"]*)"/gi, (_m, attr, rel) => `${attr}="${base}${rel}"`)
      .replace(/href="(?:\.\/)?(widgets\/[^"]+\.html?)"/gi, (_m, rel) => {
        const found = widgetIndex.get(path.basename(rel).toLowerCase()) || `/${rel}`;
        return `href="${base}${found}"`;
      });
  });

  // Enhance note HTML with side-by-side image rows and inline widget embeds.
  // Runs before EleventyHtmlBasePlugin so /widgets/... URLs are automatically path-prefixed.
  eleventyConfig.addTransform("user-blog-enhancements", function (content) {
    if (!content || !(this.page.outputPath || "").endsWith(".html")) {
      return content;
    }
    const parsed = parse(content);
    const widgetIndex = buildWidgetIndex();
    let mutated = false;

    // 1. Multi-image paragraphs -> side-by-side responsive .image-row
    for (const p of parsed.querySelectorAll(".cm-s-obsidian p")) {
      const imgs = p.querySelectorAll(":scope > img, :scope > picture");
      if (imgs.length < 2) continue;
      const nonImageNodes = p.childNodes.filter((n) => {
        if (n.nodeType === 3) return n.rawText.trim().length > 0;
        const tag = (n.rawTagName || "").toLowerCase();
        return tag !== "img" && tag !== "picture" && tag !== "br";
      });
      if (nonImageNodes.length === 0) {
        p.classList.add("image-row");
        mutated = true;
      }
    }

    // 2. Auto-embed /widgets/*.html or relative widgets/*.html links as lazy interactive iframes
    const prefix = (process.env.PATH_PREFIX || "/").replace(/\/+$/, "");
    for (const a of parsed.querySelectorAll(".cm-s-obsidian a[href]")) {
      const rawHref = (a.getAttribute("href") || "").trim();
      const unprefixed = prefix && rawHref.startsWith(prefix + "/") ? rawHref.slice(prefix.length) : rawHref;
      let resolvedHref = null;

      if (/^\/widgets\/.+\.html?$/i.test(unprefixed)) {
        resolvedHref = `${prefix}${unprefixed}`;
      } else if (/^(?:\.\/)?widgets\/.+\.html?$/i.test(unprefixed)) {
        const baseName = path.basename(unprefixed).toLowerCase();
        const found = widgetIndex.get(baseName) || `/${unprefixed.replace(/^\.\//, "")}`;
        resolvedHref = `${prefix}${found}`;
      }

      if (!resolvedHref) continue;

      a.setAttribute("href", resolvedHref);
      a.classList.remove("internal-link");
      a.classList.add("widget-link");
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener");
      const title = (a.text || "Interactive widget").trim();
      const parent = a.parentNode;
      if (parent && parent.rawTagName && parent.rawTagName.toLowerCase() === "p") {
        const next = parent.nextElementSibling;
        if (!next || !next.classList?.contains("widget-embed")) {
          parent.insertAdjacentHTML(
            "afterend",
            `<figure class="widget-embed"><iframe class="widget-frame" src="${resolvedHref}" title="${title.replace(/"/g, "&quot;")}" loading="lazy"></iframe></figure>`
          );
          mutated = true;
        }
      }
    }

    return mutated ? parsed.innerHTML : content;
  });
}

exports.userMarkdownSetup = userMarkdownSetup;
exports.userEleventySetup = userEleventySetup;
