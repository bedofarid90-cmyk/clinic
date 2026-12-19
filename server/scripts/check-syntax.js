'use strict';

/**
 * Syntax-checks all JavaScript files under server/src and server/scripts using Node's VM parser.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOTS = [
  path.join(__dirname, '..', 'src'),
  path.join(__dirname, '..', 'scripts'),
  path.join(__dirname, '..', 'tests'),
];

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.name.endsWith('.js')) acc.push(full);
  }
  return acc;
}

const files = ROOTS.flatMap((dir) => walk(dir));
for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}
console.log(`[Check] Syntax OK for ${files.length} server JavaScript files.`);
