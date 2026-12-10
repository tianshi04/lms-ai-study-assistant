#!/usr/bin/env node
/**
 * Design System Governance Guard
 * Scans frontend/src for Design System regressions:
 *  1. Legacy `text-warning` (must use `text-warning-text` or `text-warning-foreground`)
 *  2. Legacy Radix `data-[state=...]` / `--radix-*` in `components/ui/` (except Table row selection)
 *  3. Dead `animate-in` / `animate-out` classes in `components/ui/`
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "src");

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "gen" || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, results);
    } else if (entry.isFile() && /\.(tsx?|css)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const violations = [];
const files = walk(ROOT);

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const isUiPrimitive = rel.startsWith("components/ui/");

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    // 1. Disallow raw `text-warning` (allow `text-warning-text` and `text-warning-foreground`)
    if (/\btext-warning\b(?!-)/.test(line)) {
      violations.push(
        `${rel}:${lineNo} — Avoid raw \`text-warning\` (WCAG fail on light surfaces). Use \`text-warning-text\` or \`text-warning-foreground\`.`,
      );
    }

    // 2. Disallow dead animate-in / animate-out plugin utilities across entire frontend/src
    if (/\banimate-(in|out)\b/.test(line)) {
      violations.push(
        `${rel}:${lineNo} — Dead \`animate-in/out\` class (tailwindcss-animate not installed). Use Base UI \`data-[starting-style]\`/\`data-[ending-style]\` or \`animate-fade-in\` / \`animate-scale-up\`.`,
      );
    }

    // 3. Enforce 12px minimum Vietnamese typography floor (allow Badge.tsx numeric counter)
    if (rel !== "components/ui/Badge.tsx" && /text-\[(8|9|10|11)px\]/.test(line)) {
      violations.push(
        `${rel}:${lineNo} — Micro-text below 12px harms Vietnamese diacritic readability. Use \`text-xs\` or \`text-caption\` (12px floor).`,
      );
    }

    if (isUiPrimitive) {
      // 4. Disallow legacy Radix data-[state=...] (except Table.tsx row selection)
      if (rel !== "components/ui/Table.tsx" && /data-\[state=|--radix-/.test(line)) {
        violations.push(
          `${rel}:${lineNo} — Legacy Radix selector detected in Base UI primitive. Use Base UI \`data-[starting-style]\` / \`data-[ending-style]\` / \`data-[checked]\` / \`data-[pressed]\`.`,
        );
      }
    }
  });
}

if (violations.length > 0) {
  console.error(`\nDesign System Guard failed with ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  • ${v}`);
  }
  process.exit(1);
}

console.log(`Design System Guard passed cleanly across ${files.length} files.`);
