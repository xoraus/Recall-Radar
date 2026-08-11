#!/usr/bin/env node
/**
 * sync-manifest.js
 * Copies the version from root manifest.json → dist/manifest.json.
 * Run automatically via `npm run release` or the pre-commit git hook.
 */

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'manifest.json');
const distPath = path.join(root, 'dist', 'manifest.json');

if (!fs.existsSync(srcPath)) {
  console.error('❌  manifest.json not found at repo root.');
  process.exit(1);
}

if (!fs.existsSync(distPath)) {
  console.error('❌  dist/manifest.json not found. Run `npm run build` first.');
  process.exit(1);
}

const src  = JSON.parse(fs.readFileSync(srcPath,  'utf8'));
const dist = JSON.parse(fs.readFileSync(distPath, 'utf8'));

const srcVer  = `${src.version.major}.${src.version.minor}.${src.version.patch}`;
const distVer = `${dist.version.major}.${dist.version.minor}.${dist.version.patch}`;

if (srcVer === distVer) {
  console.log(`✅  dist/manifest.json already at v${distVer} — nothing to do.`);
  process.exit(0);
}

dist.version = src.version;
fs.writeFileSync(distPath, JSON.stringify(dist, null, 2) + '\n', 'utf8');
console.log(`✅  dist/manifest.json updated: v${distVer} → v${srcVer}`);
