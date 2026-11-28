import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Consolidated runner for scripts/verify-step*.mjs.
 * Active static/contract checks run by default.
 * Pass --all to also run historical/superseded and browser-spawning scripts.
 */
const ACTIVE_CHECKS = [
  'verify-step17.mjs',
  'verify-step20.mjs',
  'verify-step21.mjs',
  'verify-step22.mjs',
  'verify-step23.mjs',
  'verify-step24.mjs',
  'verify-step27.mjs',
  'verify-step28.mjs',
];

const includeAll = process.argv.includes('--all');
const scriptsDir = path.resolve(process.cwd(), 'scripts');

const allVerifyScripts = fs
  .readdirSync(scriptsDir)
  .filter((f) => /^verify-step.*\.mjs$/.test(f))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const listToRun = includeAll
  ? allVerifyScripts
  : ACTIVE_CHECKS.filter((f) => fs.existsSync(path.join(scriptsDir, f)));

let passed = 0;
let failed = 0;

for (const script of listToRun) {
  const fullPath = path.join(scriptsDir, script);
  const start = Date.now();
  try {
    execFileSync(process.execPath, [fullPath], { stdio: 'pipe', timeout: 60000 });
    passed++;
    console.log(`PASS  ${script} (${Date.now() - start}ms)`);
  } catch (err) {
    failed++;
    const msg = (err.stderr?.toString() || err.stdout?.toString() || err.message || '')
      .trim()
      .split(/\r?\n/)
      .slice(-3)
      .join(' | ');
    console.error(`FAIL  ${script} (${Date.now() - start}ms): ${msg}`);
  }
}

console.log(`\nverify:all summary — ${passed} passed, ${failed} failed (of ${listToRun.length})`);
if (failed > 0) {
  process.exit(1);
}

