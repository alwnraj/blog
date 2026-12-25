import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VAULT_DIR = process.env.OBSIDIAN_VAULT || path.join(os.homedir(), 'Documents', 'Blog');
const POSTS_DIR = path.resolve(import.meta.dirname, '../src/content/posts');
const IGNORED_ROOT_FILES = new Set(['welcome.md']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg']);

function slugify(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cleanAssetName(filename) {
  const ext = path.extname(filename).toLowerCase();
  const base = path.basename(filename, path.extname(filename));
  return `${slugify(base) || 'image'}${ext}`;
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { hasFm: false, fmText: '', body: raw };
  return { hasFm: true, fmText: match[1], body: raw.slice(match[0].length) };
}

function hasFmKey(fmText, key) {
  return new RegExp(`^${key}\\s*:`, 'm').test(fmText);
}

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

function isIgnored(name) {
  return name.startsWith('.') || name.startsWith('_');
}

function stripObsidianComments(markdown) {
  // Preserve fenced code blocks and inline code spans while stripping %%...%% comments
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/%%[\s\S]*?%%/g, '')))
    .join('');
}

function buildAssetIndex(dir) {
  const index = new Map();
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (isIgnored(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (IMAGE_EXTS.has(path.extname(entry.name).toLowerCase())) {
        index.set(entry.name.toLowerCase(), full);
      }
    }
  }
  walk(dir);
  return index;
}

function collectNotes(vaultDir) {
  const notes = [];
  for (const entry of fs.readdirSync(vaultDir, { withFileTypes: true })) {
    if (isIgnored(entry.name)) continue;
    const full = path.join(vaultDir, entry.name);

    if (entry.isDirectory()) {
      const mdFiles = fs
        .readdirSync(full, { withFileTypes: true })
        .filter((f) => f.isFile() && !isIgnored(f.name) && /\.mdx?$/i.test(f.name));
      for (const md of mdFiles) {
        const mdPath = path.join(full, md.name);
        const baseName = path.basename(md.name, path.extname(md.name));
        const slug = mdFiles.length === 1 ? slugify(entry.name) : slugify(baseName);
        notes.push({ mdPath, sourceDir: full, titleFallback: baseName, slug });
      }
    } else if (entry.isFile() && /\.mdx?$/i.test(entry.name)) {
      if (IGNORED_ROOT_FILES.has(entry.name.toLowerCase())) continue;
      const baseName = path.basename(entry.name, path.extname(entry.name));
      notes.push({ mdPath: full, sourceDir: vaultDir, titleFallback: baseName, slug: slugify(baseName) });
    }
  }
  return notes;
}

if (!fs.existsSync(VAULT_DIR)) {
  console.error(`Obsidian vault not found at: ${VAULT_DIR}`);
  console.error('Set OBSIDIAN_VAULT=/path/to/vault to override.');
  process.exit(1);
}

const assetIndex = buildAssetIndex(VAULT_DIR);
const notes = collectNotes(VAULT_DIR);
const syncedSlugs = new Set(notes.map((n) => n.slug));
const titleToSlug = new Map(notes.map((n) => [n.titleFallback.toLowerCase(), n.slug]));

// Clean previously synced folders (never touches manual posts like remote-ssh.md)
for (const entry of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dirPath = path.join(POSTS_DIR, entry.name);
  if (fs.existsSync(path.join(dirPath, '.obsidian-sync')) && !syncedSlugs.has(entry.name)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

let syncedCount = 0;

for (const note of notes) {
  const raw = fs.readFileSync(note.mdPath, 'utf8');
  const stat = fs.statSync(note.mdPath);
  const { hasFm, fmText, body } = parseFrontmatter(raw);

  const targetDir = path.join(POSTS_DIR, note.slug);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, '.obsidian-sync'), '');

  const copiedImages = new Map();

  function copyImage(ref) {
    const cleanRef = ref.trim();
    const localCandidate = path.resolve(note.sourceDir, cleanRef);
    const sourcePath = fs.existsSync(localCandidate)
      ? localCandidate
      : assetIndex.get(path.basename(cleanRef).toLowerCase());
    if (!sourcePath || !fs.existsSync(sourcePath)) return null;

    const destName = cleanAssetName(path.basename(sourcePath));
    if (!copiedImages.has(destName)) {
      fs.copyFileSync(sourcePath, path.join(targetDir, destName));
      copiedImages.set(destName, sourcePath);
    }
    return `./${destName}`;
  }

  // Strip Obsidian %%...%% comments outside code blocks/spans
  let transformed = stripObsidianComments(body);

  // Copy local standard Markdown images: ![alt](relative-image.png)
  transformed = transformed.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (full, alt, href) => {
    if (/^(https?:|\/|data:)/.test(href.trim())) return full;
    const decoded = decodeURIComponent(href.trim());
    const relImg = copyImage(decoded);
    return relImg ? `![${alt}](${relImg})` : full;
  });

  // Convert Obsidian image embeds: ![[file.png]] or ![[file.png|alt text]] or ![[file.png|400]]
  transformed = transformed.replace(/!\[\[([^\]]+)\]\]/g, (full, inner) => {
    const [target, meta] = inner.split('|').map((s) => s.trim());
    const relImg = copyImage(target);
    if (!relImg) return full;
    const alt = meta && !/^\d+(x\d+)?$/.test(meta) ? meta : path.basename(target, path.extname(target));
    return `![${alt}](${relImg})`;
  });

  // Convert relative Markdown note links: [label](../folder/Note.md)
  transformed = transformed.replace(/(?<!!)\[([^\]]+)\]\(([^)]+\.mdx?)\)/gi, (full, label, href) => {
    if (/^(https?:|\/)/.test(href.trim())) return full;
    const decoded = decodeURIComponent(href.trim());
    const baseName = path.basename(decoded, path.extname(decoded)).toLowerCase();
    const linkedSlug = titleToSlug.get(baseName);
    return linkedSlug ? `[${label}](/${linkedSlug}/)` : label;
  });

  // Convert Obsidian wikilinks: [[Note]] or [[Note|Label]]
  transformed = transformed.replace(/(?<!!)\[\[([^\]]+)\]\]/g, (_full, inner) => {
    const [target, label] = inner.split('|').map((s) => s.trim());
    const display = label || target;
    const linkedSlug = titleToSlug.get(target.toLowerCase());
    return linkedSlug ? `[${display}](/${linkedSlug}/)` : display;
  });

  // Ensure Astro-required frontmatter fields exist
  const fmLines = hasFm ? fmText.split(/\r?\n/).filter(Boolean) : [];
  if (!hasFmKey(fmText, 'title')) {
    fmLines.unshift(`title: ${JSON.stringify(note.titleFallback)}`);
  }
  if (!hasFmKey(fmText, 'date')) {
    fmLines.push(`date: ${formatDate(stat.mtime)}`);
  }

  const output = `---\n${fmLines.join('\n')}\n---\n\n${transformed.replace(/^\r?\n+/, '')}`;
  fs.writeFileSync(path.join(targetDir, 'index.md'), output, 'utf8');
  syncedCount += 1;
  console.log(`Synced /${note.slug}/ (${copiedImages.size} image${copiedImages.size === 1 ? '' : 's'})`);
}

console.log(`Done: ${syncedCount} post(s) synced from Obsidian.`);
