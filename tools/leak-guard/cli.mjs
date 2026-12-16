#!/usr/bin/env node
// Block CipSoft assets and secrets from entering git.
//   --staged  check files staged for commit (pre-commit hook)
//   --all     check every tracked file (CI)
import { execFileSync } from 'node:child_process';
import { openSync, readSync, closeSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectFile } from './lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const mode = process.argv.includes('--staged') ? 'staged' : 'all';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

const files = (mode === 'staged'
  ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
  : git('ls-files', '-z')
).split('\0').filter(Boolean);

function probe(rel) {
  const p = join(root, rel);
  if (!existsSync(p)) return null;
  const head = Buffer.alloc(4096);
  const fd = openSync(p, 'r');
  const n = readSync(fd, head, 0, head.length, 0);
  closeSync(fd);
  return { size: statSync(p).size, head: head.subarray(0, n) };
}

const violations = files.flatMap((f) => { const info = probe(f); return info ? inspectFile(f, info) : []; });
for (const v of violations) console.error(`leak-guard: ${v.path}: ${v.rule}: ${v.detail}`);
if (violations.length) {
  console.error(`\nleak-guard blocked ${violations.length} problem(s). Keep private assets and secrets outside Git.`);
  process.exit(1);
}
console.log(`leak-guard: ${files.length} ${mode} file(s) clean`);
