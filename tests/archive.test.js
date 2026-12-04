import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadArchive,
  loadArchiveFromDir,
  mergeAddOnly,
  readInputFile,
  saveArchive,
  shardNameFor,
  validateAscending,
  weekMonday,
} from '../scripts/archive.mjs';

const script = fileURLToPath(new URL('../scripts/archive.mjs', import.meta.url));

// Periode sintetis 17 digit: YYYYMMDD + 10005 + urutan 4 digit.
function period(date, n) {
  return `${date}10005${String(n).padStart(4, '0')}`;
}

function syntheticArchive() {
  const rows = [];
  for (const date of ['20261005', '20261007', '20261011', '20261012', '20261019']) {
    for (let i = 1; i <= 10; i++) rows.push({ p: period(date, i), h: i % 10 });
  }
  return rows.sort((a, b) => (a.p < b.p ? -1 : 1));
}

async function tempRoot() {
  return mkdtemp(join(tmpdir(), 'archive-test-'));
}

test('weekMonday: Senin minggu kalender dari tanggal periode', () => {
  assert.equal(weekMonday('20261008'), '2026-10-05'); // Kamis
  assert.equal(weekMonday('20261005'), '2026-10-05'); // Senin
  assert.equal(weekMonday('20261011'), '2026-10-05'); // Minggu
  assert.equal(weekMonday('20261012'), '2026-10-12'); // Senin berikutnya
  assert.equal(weekMonday('20270101'), '2026-12-28'); // Jumat awal tahun
  assert.equal(shardNameFor('20261008100050772'), '2026-10-05.json');
});

test('round-trip split->load identik, manifest benar', async () => {
  const root = await tempRoot();
  const archive = syntheticArchive();
  const saved = await saveArchive(root, archive);
  assert.equal(saved.count, 50);
  assert.deepEqual(saved.changed, [
    'data/riwayat/2026-10-05.json',
    'data/riwayat/2026-10-12.json',
    'data/riwayat/2026-10-19.json',
    'data/riwayat/index.json',
  ]);
  const loaded = await loadArchive(root);
  assert.deepEqual(loaded, archive);
  const manifest = JSON.parse(
    await readFile(join(root, 'data/riwayat/index.json'), 'utf8'),
  );
  assert.equal(manifest.version, 1);
  assert.equal(manifest.count, 50);
  assert.deepEqual(manifest.shards, [
    '2026-10-05.json',
    '2026-10-12.json',
    '2026-10-19.json',
  ]);
});

test('saveArchive kedua tanpa perubahan tidak menulis apa pun', async () => {
  const root = await tempRoot();
  const archive = syntheticArchive();
  await saveArchive(root, archive);
  const second = await saveArchive(root, archive);
  assert.deepEqual(second.changed, []);
  assert.equal(second.count, 50);
});

test('saveArchive hanya menulis shard yang berubah', async () => {
  const root = await tempRoot();
  const archive = syntheticArchive();
  await saveArchive(root, archive);
  const extended = [...archive, { p: period('20261019', 11), h: 7 }];
  const saved = await saveArchive(root, extended);
  assert.deepEqual(saved.changed, [
    'data/riwayat/2026-10-19.json',
    'data/riwayat/index.json',
  ]);
  assert.deepEqual(await loadArchive(root), extended);
});

test('mergeAddOnly: arsip menang, konflik dicatat, baris baru ditambah', () => {
  const existing = [
    { p: '20261014100051675', h: 3 },
    { p: '20261014100051676', h: 4 },
  ];
  const incoming = [
    { p: '20261014100051675', h: 9 }, // konflik: studi=9, arsip=3
    { p: '20261014100051676', h: 4 }, // sama: bukan konflik
    { issueNumber: '20261014100051677', hasil: 2 }, // format penyedia
    { p: 'bad', h: 1 }, // tidak valid: dilewati
  ];
  const { merged, added, conflicts, skipped } = mergeAddOnly(existing, incoming);
  assert.equal(added, 1);
  assert.equal(skipped, 1);
  assert.deepEqual(conflicts, [{ p: '20261014100051675', existing: 3, incoming: 9 }]);
  assert.deepEqual(merged, [
    { p: '20261014100051675', h: 3 },
    { p: '20261014100051676', h: 4 },
    { p: '20261014100051677', h: 2 },
  ]);
});

test('verify menangkap count manifest yang dimanipulasi', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const manifestPath = join(root, 'data/riwayat/index.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.count = 999;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(() => loadArchive(root), /tidak sama dengan isi shard/);
});

test('verify menangkap duplikat antar shard', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const dir = join(root, 'data/riwayat');
  const shardA = JSON.parse(await readFile(join(dir, '2026-10-05.json'), 'utf8'));
  const shardB = JSON.parse(await readFile(join(dir, '2026-10-12.json'), 'utf8'));
  shardB.unshift(shardA[0]);
  shardB.sort((a, b) => (a.p < b.p ? -1 : 1));
  await writeFile(join(dir, '2026-10-12.json'), JSON.stringify(shardB));
  const manifestPath = join(dir, 'index.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.count += 1;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(() => loadArchive(root), /duplikat antar shard|tidak termasuk minggu/);
});

test('verify menangkap shard yang tidak menaik', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const path = join(root, 'data/riwayat/2026-10-05.json');
  const rows = JSON.parse(await readFile(path, 'utf8'));
  rows.reverse();
  await writeFile(path, JSON.stringify(rows));
  await assert.rejects(() => loadArchive(root), /tidak terurut menaik/);
});

test('validateAscending menolak periode tidak valid dan duplikat', () => {
  assert.throws(() => validateAscending([{ p: '20261301100050001', h: 1 }], 'x'), /tidak valid/);
  assert.throws(
    () =>
      validateAscending(
        [
          { p: '20261005100050001', h: 1 },
          { p: '20261005100050001', h: 1 },
        ],
        'x',
      ),
    /duplikat/,
  );
});

test('readInputFile menerima .jsonl studi', async () => {
  const root = await tempRoot();
  const path = join(root, 'studi.jsonl');
  await writeFile(
    path,
    [
      '{"period": "20261008100050821", "number": 1, "size": "Kecil"}',
      '20261008100050820 3',
      'baris rusak',
      '',
      '{"period": "20261008100050819", "number": 6}',
    ].join('\n'),
  );
  const { rows, skipped } = await readInputFile(path);
  assert.equal(rows.length, 3);
  assert.equal(skipped, 1);
  assert.deepEqual(rows[0], { p: '20261008100050821', h: 1 });
});

test('CLI verify lolos pada arsip sehat', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const result = spawnSync(process.execPath, [script, 'verify', '--root', root], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Total 50 ronde, 3 shard\. Terverifikasi\./);
});

test('CLI verify gagal pada arsip rusak', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const manifestPath = join(root, 'data/riwayat/index.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.count = 1;
  await writeFile(manifestPath, JSON.stringify(manifest));
  const result = spawnSync(process.execPath, [script, 'verify', '--root', root], {
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Gagal/);
});

test('loadArchiveFromDir dipakai backtest-pola.js untuk direktori pecahan', async () => {
  const root = await tempRoot();
  await saveArchive(root, syntheticArchive());
  const loaded = await loadArchiveFromDir(join(root, 'data/riwayat'));
  assert.equal(loaded.length, 50);
});
