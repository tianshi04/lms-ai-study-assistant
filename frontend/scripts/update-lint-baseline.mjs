#!/usr/bin/env node
/**
 * Regenerates `lint/design-system-baseline.json` from the current Oxlint/Outtrue diagnostics
 * and formats it with Oxfmt so the baseline only ever shrinks.
 */

import { execFileSync } from "node:child_process";
import path from "node:path";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "..");
const BASELINE_PATH = "lint/design-system-baseline.json";
const isWin = process.platform === "win32";
const pnpmCmd = isWin ? "pnpm.cmd" : "pnpm";

let lintJson = "";
try {
  lintJson = execFileSync(pnpmCmd, ["exec", "oxlint", "-f", "json", "."], {
    cwd: FRONTEND_DIR,
    env: { ...process.env, OUTTRUE_BASELINE: "off" },
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    shell: isWin,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch (err) {
  // oxlint exits with code 1 when diagnostics exist; stdout still contains the full JSON payload.
  if (err && typeof err === "object" && "stdout" in err && typeof err.stdout === "string") {
    lintJson = err.stdout;
  } else {
    throw err;
  }
}

execFileSync(pnpmCmd, ["exec", "outtrue-baseline", BASELINE_PATH], {
  cwd: FRONTEND_DIR,
  input: lintJson,
  encoding: "utf8",
  shell: isWin,
  stdio: ["pipe", "inherit", "inherit"],
});

execFileSync(pnpmCmd, ["exec", "oxfmt", "--write", BASELINE_PATH], {
  cwd: FRONTEND_DIR,
  shell: isWin,
  stdio: "inherit",
});

console.log(`Updated ${BASELINE_PATH}.`);
