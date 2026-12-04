// Walk-forward comparison; each prediction only sees earlier observations.
import { readFile, stat } from 'node:fs/promises';
import { backtest } from './src/experiments.js';
import { loadArchiveFromDir } from './scripts/archive.mjs';

const target = process.argv[2] || 'data/riwayat.json';
let input;
if ((await stat(target)).isDirectory()) {
  // Direktori pecahan arsip, mis. data/riwayat (berisi index.json).
  input = await loadArchiveFromDir(target);
} else {
  input = JSON.parse(await readFile(target, 'utf8'));
}
if (!Array.isArray(input)) throw new Error('Dataset must be an array');
console.log(JSON.stringify(backtest(input), null, 2));
