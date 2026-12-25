import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const stylesDir = path.resolve(import.meta.dirname, "../src/site/styles");
const outDir = path.resolve(import.meta.dirname, "../dist/styles");
const sassBin = path.resolve(import.meta.dirname, "../node_modules/.bin/sass");

fs.mkdirSync(outDir, { recursive: true });

// Only compile the massive 544 KB obsidian-base.scss when a community THEME is configured
const files = ["digital-garden-base.scss", "custom-style.scss"];
if (process.env.THEME && process.env.THEME.trim()) {
  files.unshift("obsidian-base.scss");
} else {
  files.unshift("style.scss");
}

const args = [
  "--style",
  "compressed",
  "--no-source-map",
  ...files.map((f) => `${path.join(stylesDir, f)}:${path.join(outDir, f.replace(/\.scss$/, ".css"))}`),
];

execFileSync(sassBin, args, { stdio: "inherit" });
