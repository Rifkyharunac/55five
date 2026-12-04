// Arsip hasil dalam pecahan mingguan.
//
// Satu file data/riwayat.json tumbuh melewati batas ukuran push (~4,41 MB),
// sehingga arsip dipecah per minggu kalender: data/riwayat/<Senin>.json
// ditambah manifest data/riwayat/index.json { version, shards, count }.
// Tiap pecahan ~20 ribu ronde (~650 KB) dan tidak pernah mendekati batas.
// Entri memakai format compact yang sama seperti sebelumnya: {"p","h"},
// terurut menaik di tiap pecahan dan antar pecahan.
//
// Aturan merge: ADD-ONLY. Entri yang sudah ada di arsip tidak pernah
// ditimpa — bila sumber membawa angka berbeda untuk periode yang sama,
// entri arsip dipertahankan dan konfliknya dicatat. (Jangan memakai
// mergeHistory dari src/model.js untuk ini: ia menimpa dengan yang datang
// belakangan.)
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ARCHIVE_DIR = 'data/riwayat';
export const MANIFEST_FILE = 'index.json';
export const LEGACY_FILE = 'data/riwayat.json';
const SHARD_NAME = /^\d{4}-\d{2}-\d{2}\.json$/;
const PERIOD = /^\d{8,32}$/;

function isValidDate(year, month, day) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31)
    return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function isValidPeriod(value) {
  if (typeof value !== 'string' || !PERIOD.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  return isValidDate(year, month, day);
}

export function isValidDigit(value) {
  return Number.isInteger(value) && value >= 0 && value <= 9;
}

// Senin minggu kalender (UTC) dari tanggal periode YYYYMMDD.
export function weekMonday(period) {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(4, 6));
  const day = Number(period.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function shardNameFor(period) {
  return `${weekMonday(period)}.json`;
}

// Normalisasi satu baris dari berbagai sumber ({p,h} arsip,
// {issueNumber,hasil} penyedia, {period,number} studi) ke {p,h}.
// Mengembalikan null bila tidak valid.
export function normalizeRow(row) {
  if (!row || typeof row !== 'object') return null;
  const p = row.p ?? row.issueNumber ?? row.period;
  const h = row.h ?? row.hasil ?? row.number;
  const period = typeof p === 'number' ? String(p) : p;
  const digit = typeof h === 'string' && /^\d$/.test(h) ? Number(h) : h;
  if (!isValidPeriod(period) || !isValidDigit(digit)) return null;
  return { p: period, h: digit };
}

// Validasi array {p,h}: semua valid, terurut menaik ketat, tanpa duplikat.
export function validateAscending(entries, label) {
  if (!Array.isArray(entries)) throw new Error(`${label} bukan array`);
  let previous = null;
  for (const row of entries) {
    if (!row || !isValidPeriod(row.p) || !isValidDigit(row.h))
      throw new Error(`${label} berisi entri tidak valid: ${JSON.stringify(row)}`);
    if (previous !== null && !(previous < row.p))
      throw new Error(`${label} tidak terurut menaik atau berisi duplikat di ${row.p}`);
    previous = row.p;
  }
}

export function archiveDir(root) {
  return join(root, ARCHIVE_DIR);
}

export function manifestPath(root) {
  return join(archiveDir(root), MANIFEST_FILE);
}

async function readJson(path, label) {
  let raw;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${label} bukan JSON valid: ${path}`);
  }
}

async function writeAtomic(path, content) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, content);
  await rename(temporary, path);
}

function shardMap(entries) {
  const map = new Map();
  for (const row of entries) {
    const name = shardNameFor(row.p);
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(row);
  }
  return new Map([...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Muat arsip dari manifest + pecahan. Melempar bila ada yang tidak konsisten.
export async function loadArchiveFromDir(dir) {
  const manifest = await readJson(join(dir, MANIFEST_FILE), 'Manifest');
  if (manifest === null) throw new Error(`Manifest tidak ditemukan: ${join(dir, MANIFEST_FILE)}`);
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.shards) ||
    manifest.shards.length === 0 ||
    !Number.isInteger(manifest.count) ||
    manifest.count < 0 ||
    !manifest.shards.every((name) => typeof name === 'string' && SHARD_NAME.test(name))
  )
    throw new Error(`Manifest tidak valid: ${join(dir, MANIFEST_FILE)}`);
  const sorted = [...manifest.shards].sort();
  if (JSON.stringify(sorted) !== JSON.stringify(manifest.shards))
    throw new Error('Daftar shard di manifest tidak terurut');
  const entries = [];
  const seen = new Set();
  for (const name of manifest.shards) {
    const rows = await readJson(join(dir, name), `Shard ${name}`);
    if (rows === null) throw new Error(`Shard hilang: ${join(dir, name)}`);
    validateAscending(rows, `Shard ${name}`);
    for (const row of rows) {
      if (shardNameFor(row.p) !== name)
        throw new Error(`Entri ${row.p} tidak termasuk minggu shard ${name}`);
      if (seen.has(row.p)) throw new Error(`Periode ${row.p} duplikat antar shard`);
      seen.add(row.p);
      entries.push(row);
    }
  }
  if (entries.length !== manifest.count)
    throw new Error(
      `Jumlah manifest (${manifest.count}) tidak sama dengan isi shard (${entries.length})`,
    );
  return entries;
}

export async function loadArchive(root) {
  return loadArchiveFromDir(archiveDir(root));
}

// Muat arsip file tunggal lama (data/riwayat.json). Dipakai migrasi dan
// transisi bila manifest belum ada.
export async function loadLegacyArchive(root) {
  const rows = await readJson(join(root, LEGACY_FILE), 'Arsip lama');
  if (rows === null) throw new Error(`Arsip lama tidak ditemukan: ${join(root, LEGACY_FILE)}`);
  validateAscending(rows, 'Arsip lama');
  return rows;
}

// Muat pecahan bila ada, bila tidak arsip file tunggal lama, bila tidak
// ada keduanya mulai dari arsip kosong.
export async function loadArchiveOrLegacy(root) {
  if (existsSync(manifestPath(root))) return loadArchive(root);
  if (existsSync(join(root, LEGACY_FILE))) return loadLegacyArchive(root);
  return [];
}

// Simpan array menaik ke pecahan + manifest. Hanya menulis pecahan yang
// isinya berubah (dan manifest bila berubah). Mengembalikan path relatif
// yang berubah, terurut.
export async function saveArchive(root, entries) {
  validateAscending(entries, 'Arsip');
  const dir = archiveDir(root);
  await mkdir(dir, { recursive: true });
  const wanted = shardMap(entries);
  const changed = [];
  const oldManifest = await readJson(manifestPath(root), 'Manifest');
  const oldNames = new Set(
    Array.isArray(oldManifest?.shards) ? oldManifest.shards : [],
  );
  for (const [name, rows] of wanted) {
    const content = JSON.stringify(rows);
    const path = join(dir, name);
    const existing = existsSync(path) ? await readFile(path, 'utf8') : null;
    if (existing !== content) {
      await writeAtomic(path, content);
      changed.push(`${ARCHIVE_DIR}/${name}`);
    }
  }
  for (const name of oldNames) {
    if (!wanted.has(name)) {
      await rm(join(dir, name), { force: true });
      changed.push(`${ARCHIVE_DIR}/${name} (dihapus)`);
    }
  }
  const manifest = { version: 1, shards: [...wanted.keys()], count: entries.length };
  const manifestContent = JSON.stringify(manifest);
  const existingManifest = existsSync(manifestPath(root))
    ? await readFile(manifestPath(root), 'utf8')
    : null;
  if (existingManifest !== manifestContent) {
    await writeAtomic(manifestPath(root), manifestContent);
    changed.push(`${ARCHIVE_DIR}/${MANIFEST_FILE}`);
  }
  return { changed: changed.sort(), count: entries.length };
}

// Gabung add-only: yang sudah ada menang. Mengembalikan { merged, added,
// conflicts } dengan merged terurut menaik. Baris tidak valid dilewati dan
// dihitung di `skipped`.
export function mergeAddOnly(existing, incoming) {
  const map = new Map(existing.map((row) => [row.p, row.h]));
  const conflicts = [];
  let added = 0;
  let skipped = 0;
  for (const raw of incoming) {
    const row = normalizeRow(raw);
    if (row === null) {
      skipped++;
      continue;
    }
    if (!map.has(row.p)) {
      map.set(row.p, row.h);
      added++;
    } else if (map.get(row.p) !== row.h) {
      conflicts.push({ p: row.p, existing: map.get(row.p), incoming: row.h });
    }
  }
  const merged = [...map.entries()]
    .map(([p, h]) => ({ p, h }))
    .sort((a, b) => (a.p < b.p ? -1 : 1));
  return { merged, added, conflicts, skipped };
}

// Baca satu sumber: JSON array {p,h} (ketat), atau .jsonl studi — tiap
// baris JSON {"period","number"} atau teks "period number" (baris tidak
// valid dilewati dan dihitung).
export async function readInputFile(path) {
  if (path.endsWith('.jsonl')) {
    const raw = await readFile(path, 'utf8');
    const rows = [];
    let skipped = 0;
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let parsed = null;
      if (trimmed.startsWith('{')) {
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          skipped++;
          continue;
        }
      } else {
        const parts = trimmed.split(/[\s,]+/);
        if (parts.length >= 2) parsed = { period: parts[0], number: parts[1] };
      }
      const row = normalizeRow(parsed);
      if (row === null) skipped++;
      else rows.push(row);
    }
    return { rows, skipped };
  }
  const parsed = await readJson(path, `Sumber ${path}`);
  if (parsed === null) throw new Error(`Sumber tidak ditemukan: ${path}`);
  if (!Array.isArray(parsed)) throw new Error(`Sumber bukan array: ${path}`);
  const rows = [];
  for (const raw of parsed) {
    const row = normalizeRow(raw);
    if (row === null) throw new Error(`Sumber berisi entri tidak valid: ${JSON.stringify(raw)}`);
    rows.push(row);
  }
  return { rows, skipped: 0 };
}

function printConflicts(conflicts) {
  if (conflicts.length === 0) return [];
  const lines = conflicts.map(
    (c) => `konflik data: ${c.p} studi=${c.incoming} arsip=${c.existing}`,
  );
  console.log(lines.join('\n'));
  return lines;
}

async function main(argv) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--conflicts-log') flags.conflictsLog = rest[++i];
    else if (rest[i] === '--root') flags.root = rest[++i];
    else positional.push(rest[i]);
  }
  const repoRoot = flags.root || root;

  if (command === 'verify') {
    const entries = await loadArchive(repoRoot);
    const manifest = await readJson(manifestPath(repoRoot), 'Manifest');
    for (const name of manifest.shards) {
      const rows = await readJson(join(archiveDir(repoRoot), name), `Shard ${name}`);
      console.log(`${name}: ${rows.length} ronde`);
    }
    console.log(`Total ${entries.length} ronde, ${manifest.shards.length} shard. Terverifikasi.`);
    return;
  }

  if (command === 'split') {
    const [source] = positional;
    if (!source) throw new Error('Penggunaan: node scripts/archive.mjs split <file-riwayat.json>');
    const { rows } = await readInputFile(source);
    validateAscending(rows, 'Sumber split');
    const { changed, count } = await saveArchive(repoRoot, rows);
    console.log(`Dipecah ${count} ronde ke ${changed.length} file:`);
    for (const path of changed) console.log(`  ${path}`);
    return;
  }

  if (command === 'merge') {
    if (positional.length === 0)
      throw new Error('Penggunaan: node scripts/archive.mjs merge <file...> [--conflicts-log <path>]');
    let existing = await loadArchiveOrLegacy(repoRoot);
    let totalSkipped = 0;
    const allConflicts = [];
    for (const source of positional) {
      const { rows, skipped } = await readInputFile(source);
      totalSkipped += skipped;
      const result = mergeAddOnly(existing, rows);
      existing = result.merged;
      allConflicts.push(...result.conflicts);
      console.log(`${source}: +${result.added} ronde baru (${rows.length} dibaca).`);
    }
    const { changed, count } = await saveArchive(repoRoot, existing);
    if (changed.length === 0) console.log(`Tidak ada ronde baru. Total ${count} ronde.`);
    else {
      console.log(`Total ${count} ronde. Diubah:`);
      for (const path of changed) console.log(`  ${path}`);
    }
    if (totalSkipped > 0) console.log(`Dilewati ${totalSkipped} baris tidak valid.`);
    if (allConflicts.length > 0) {
      const lines = printConflicts(allConflicts);
      if (flags.conflictsLog) await writeFile(flags.conflictsLog, `${lines.join('\n')}\n`);
    }
    return;
  }

  throw new Error('Perintah tidak dikenal. Pakai: merge <file...> | split <file> | verify');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`Gagal: ${error.message}`);
    process.exit(1);
  }
}
