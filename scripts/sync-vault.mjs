import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import matter from "gray-matter";

const VAULT_DIR = process.env.OBSIDIAN_VAULT || path.join(os.homedir(), "Documents", "Blog");
const NOTES_DIR = path.resolve(import.meta.dirname, "../src/site/notes");
const USER_IMG_DIR = path.resolve(import.meta.dirname, "../src/site/img/user");
const WIDGETS_DIR = path.resolve(import.meta.dirname, "../src/site/widgets");
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg"]);

function isIgnored(name) {
  return name.startsWith(".") || name.startsWith("_");
}

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isIgnored(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function stripComments(md) {
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/%%[\s\S]*?%%/g, "")))
    .join("");
}

if (!fs.existsSync(VAULT_DIR)) {
  console.error(`Obsidian vault not found: ${VAULT_DIR}`);
  process.exit(1);
}

const allFiles = walkFiles(VAULT_DIR);
const imageIndex = new Map();
const mdFiles = [];

for (const file of allFiles) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".md") mdFiles.push(file);
  else if (IMAGE_EXTS.has(ext)) imageIndex.set(path.basename(file).toLowerCase(), file);
}

// Clean previous notes (keep Eleventy data files notes.json & notes.11tydata.js)
for (const entry of fs.readdirSync(NOTES_DIR, { withFileTypes: true })) {
  if (entry.name === "notes.json" || entry.name === "notes.11tydata.js") continue;
  fs.rmSync(path.join(NOTES_DIR, entry.name), { recursive: true, force: true });
}
fs.rmSync(USER_IMG_DIR, { recursive: true, force: true });
fs.mkdirSync(USER_IMG_DIR, { recursive: true });

// Collect published notes first so wikilinks resolve cleanly
const published = [];
const titleIndex = new Map();

for (const file of mdFiles) {
  const raw = fs.readFileSync(file, "utf8");
  const parsed = matter(raw);
  if (parsed.data["dg-publish"] !== true) continue;
  const relPath = path.relative(VAULT_DIR, file);
  const baseName = path.basename(file, ".md");
  const relNoExt = relPath.replace(/\.md$/i, "").split(path.sep).join("/");
  published.push({ file, relPath, relNoExt, baseName, parsed });
  titleIndex.set(baseName.toLowerCase(), relNoExt);
  if (parsed.data.title) titleIndex.set(String(parsed.data.title).toLowerCase(), relNoExt);
}

let imgCount = 0;
let widgetCount = 0;

for (const note of published) {
  const noteDir = path.dirname(note.file);

  // Copy colocated widgets/ directory if present
  const srcWidgets = path.join(noteDir, "widgets");
  if (fs.existsSync(srcWidgets) && fs.statSync(srcWidgets).isDirectory()) {
    const folderSlug = path.basename(noteDir);
    const destWidgets = path.join(WIDGETS_DIR, folderSlug);
    fs.mkdirSync(destWidgets, { recursive: true });
    for (const entry of fs.readdirSync(srcWidgets, { withFileTypes: true })) {
      if (entry.isFile() && /\.html?$/i.test(entry.name)) {
        fs.copyFileSync(path.join(srcWidgets, entry.name), path.join(destWidgets, entry.name));
        widgetCount += 1;
      }
    }
  }

  function copyImage(ref) {
    const cleanRef = decodeURIComponent(ref.trim());
    const localCandidate = path.resolve(noteDir, cleanRef);
    const src = fs.existsSync(localCandidate)
      ? localCandidate
      : imageIndex.get(path.basename(cleanRef).toLowerCase());
    if (!src || !fs.existsSync(src)) return null;
    const relImg = path.relative(VAULT_DIR, src).split(path.sep).join("/");
    const dest = path.join(USER_IMG_DIR, relImg);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    imgCount += 1;
    return `/img/user/${relImg.split("/").map(encodeURIComponent).join("/")}`;
  }

  let content = stripComments(note.parsed.content);

  // Convert ![[image.png]] or ![[image.png|440]] or ![[image.png|alt text]]
  content = content.replace(/!\[\[([^\]]+)\]\]/g, (full, inner) => {
    const [target, meta] = inner.split("|").map((s) => s.trim());
    const url = copyImage(target);
    if (!url) return full;
    const alt = !meta
      ? path.basename(target)
      : /^\d+$/.test(meta)
        ? `${path.basename(target)}|${meta}`
        : meta;
    return `![${alt}](${url})`;
  });

  // Convert local ![alt](relative.png)
  content = content.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (full, alt, href) => {
    if (/^(https?:|\/|data:)/.test(href.trim())) return full;
    const url = copyImage(href);
    return url ? `![${alt}](${url})` : full;
  });

  // Convert [[Note]] -> [[relPath|Label]] for Digital Garden's link filter
  content = content.replace(/(?<!!)\[\[([^\]]+)\]\]/g, (full, inner) => {
    const [rawTarget, label] = inner.split("|").map((s) => s.trim());
    if (rawTarget.startsWith("#")) {
      const display = label || rawTarget.slice(1);
      return `[[${rawTarget}|${display}]]`;
    }
    const [target, anchor] = rawTarget.split("#");
    const resolved = titleIndex.get(target.toLowerCase()) || target;
    const linkTarget = anchor ? `${resolved}#${anchor}` : resolved;
    const display = label || target;
    return `[[${linkTarget}|${display}]]`;
  });

  // Ensure dg-home notes carry the gardenEntry tag
  const data = { ...note.parsed.data };
  if (data["dg-home"] === true) {
    const tags = Array.isArray(data.tags) ? [...data.tags] : data.tags ? [data.tags] : [];
    if (!tags.includes("gardenEntry")) tags.push("gardenEntry");
    data.tags = tags;
  }

  const outPath = path.join(NOTES_DIR, note.relPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, matter.stringify(content, data), "utf8");
  console.log(`Synced: ${note.relPath}`);
}

console.log(`Done: ${published.length} published note(s), ${imgCount} image(s), ${widgetCount} widget(s).`);
