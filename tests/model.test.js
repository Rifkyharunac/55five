import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newSession,
  advanceSession,
  restoreSession,
  mergeHistory,
  statistics,
  filterHistory,
  historyCsv,
  chiSquareUniform,
  wilsonInterval,
  colorShares,
  hourlyBigShare,
  hourOfPeriod,
  transitions,
  streakLengths,
  runsTest,
  gapsSinceLastDigit,
  normalCdf,
} from '../src/model.js';

const id = (n) => `2026101410005${String(n).padStart(4, '0')}`;
const snapshot = (issue, list = []) => ({ issue, list, fetchedAt: 1000, expiresAt: 20000 });
const result = (issueNumber, hasil) => ({ issueNumber, hasil, number: String(hasil) });

test('matches full issue IDs, never another day with the same suffix', () => {
  const state = newSession();
  advanceSession(state, snapshot(id(1)), () => 0.9);
  advanceSession(state, snapshot(id(2), [result('20261015100050001', 8)]));
  assert.equal(state.win, 0);
});
test('keeps cumulative totals after the visible and retained row limits, and reload', () => {
  const state = newSession();
  for (let i = 1; i <= 550; i++) {
    advanceSession(state, snapshot(id(i), i > 1 ? [result(id(i - 1), 8)] : []), () => 0.9);
  }
  // Empty history: only the explicitly random baseline predicts; all data methods abstain.
  assert.equal(state.win, 549);
  assert.equal(state.lose, 0);
  assert.equal(state.rounds, 549);
  assert.equal(state.methods['mayoritas-all'].win, 0);
  assert.equal(state.methods.acak.win, 549);
  assert.equal(state.primary.abstained, 549);
  assert.equal(state.primary.win, 0);
  assert.equal(state.methods['pola-6'].win + state.methods['pola-6'].lose, 0);
  assert.equal(state.rows.length, 500);
  const restored = restoreSession(JSON.parse(JSON.stringify(state)));
  advanceSession(restored, snapshot(id(550), [result(id(549), 8)]));
  assert.equal(restored.win, 549);
  assert.equal(restored.lose, 0);
  assert.equal(restored.rounds, 549);
  assert.equal(restored.primary.abstained, 549);
});
test('settles each prediction once and ignores older snapshots', () => {
  const state = newSession();
  advanceSession(state, snapshot(id(2)), () => 0.1);
  advanceSession(state, snapshot(id(3), [result(id(2), 9)]), () => 0.1);
  advanceSession(state, snapshot(id(1), [result(id(2), 9)]));
  assert.equal(state.currentIssue, id(3));
  // Only acak predicted Kecil (lose); no data-driven majority was invented.
  assert.equal(state.win, 0);
  assert.equal(state.lose, 1);
  assert.equal(state.rounds, 1);
  assert.equal(state.rows.length, 2);
});
test('scores all five methods independently on every round', () => {
  const state = newSession();
  const past = Array.from({ length: 40 }, (_, i) => ({ p: id(i + 1), h: 8 }));
  advanceSession(state, snapshot(id(41)), () => 0.9, past);
  assert.deepEqual(state.rows[0].picks, {
    'pola-6': 'Besar',
    'mayoritas-30': 'Besar',
    'mayoritas-all': 'Besar',
    acak: 'Besar',
    // Posterior seluruh arsip: (40 + 0,5) / 41 ≈ 0,9878 > 0,5102.
    'arsip-penuh': 'Besar',
  });
  advanceSession(state, snapshot(id(42), [result(id(41), 3)]), () => 0.9, past);
  assert.equal(state.rounds, 1);
  assert.equal(state.win, 0);
  assert.equal(state.lose, 5);
  for (const method of ['pola-6', 'mayoritas-30', 'mayoritas-all', 'acak', 'arsip-penuh']) {
    assert.equal(state.methods[method].lose, 1);
  }
  const restored = restoreSession(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.rounds, 1);
  assert.equal(restored.lose, 5);
});
test('restores v4 sessions stored before arsip-penuh without losing history', () => {
  const state = newSession();
  const past = Array.from({ length: 40 }, (_, i) => ({ p: id(i + 1), h: 8 }));
  advanceSession(state, snapshot(id(41)), () => 0.9, past);
  // Sesi lama: tidak ada kunci 'arsip-penuh' di methods maupun picks.
  const legacy = JSON.parse(JSON.stringify(state));
  delete legacy.methods['arsip-penuh'];
  for (const row of legacy.rows) delete row.picks['arsip-penuh'];
  const restored = restoreSession(legacy);
  assert.equal(restored.rows.length, 1);
  assert.equal(restored.rows[0].picks['arsip-penuh'], null);
  assert.deepEqual(restored.methods['arsip-penuh'], { win: 0, lose: 0 });
  assert.equal(restored.methods['pola-6'].win + restored.methods['pola-6'].lose, 0);
  assert.equal(restored.win, 0);
  assert.equal(restored.lose, 0);
  // Setelah migrasi, metode baru dinilai normal pada ronde berikutnya.
  // Baris lama yang dimigrasikan tidak punya prediksi arsip-penuh (metode
  // belum ada saat baris itu dibuat) → tidak dinilai untuk metode ini.
  advanceSession(restored, snapshot(id(42), [result(id(41), 8)]), () => 0.9, past);
  assert.equal(restored.methods['arsip-penuh'].win, 0);
  assert.equal(restored.methods['arsip-penuh'].lose, 0);
  // Baris baru id(42) dibuat setelah migrasi dengan prediksi lengkap.
  assert.equal(restored.rows[0].picks['arsip-penuh'], 'Besar');
  advanceSession(restored, snapshot(id(43), [result(id(42), 8)]), () => 0.9, past);
  assert.equal(restored.methods['arsip-penuh'].win, 1);
  assert.equal(restoreSession(JSON.parse(JSON.stringify(restored))).methods['arsip-penuh'].win, 1);
});
test('abstaining methods are not counted as wins or losses', () => {
  const state = newSession();
  advanceSession(state, snapshot(id(1)), () => 0.9);
  assert.equal(state.rows[0].picks['pola-6'], null);
  assert.equal(state.rows[0].picks['mayoritas-30'], null);
  advanceSession(state, snapshot(id(2), [result(id(1), 8)]));
  assert.equal(state.methods['pola-6'].win + state.methods['pola-6'].lose, 0);
  assert.equal(state.methods['mayoritas-30'].win + state.methods['mayoritas-30'].lose, 0);
  assert.equal(state.win, 1);
  assert.equal(state.lose, 0);
});
test('does not create predictions without reliable remaining time', () => {
  const state = newSession();
  advanceSession(state, { ...snapshot(id(1)), expiresAt: null });
  advanceSession(state, { ...snapshot(id(2)), expiresAt: 2000 });
  assert.equal(state.rows.length, 0);
});
test('marks gaps as missed without counting them as wins or losses', () => {
  const state = newSession();
  advanceSession(state, snapshot(id(1)), () => 0.1);
  advanceSession(state, snapshot(id(20), [result(id(19), 1), result(id(10), 5)]));
  assert.equal(state.rows.find((row) => row.issue === id(1)).status, 'missed');
  assert.equal(state.missed, 1);
  assert.equal(state.win + state.lose, 0);
});
test('migrates valid legacy history and discards malformed or out-of-range entries', () => {
  const merged = mergeHistory(
    [
      { p: id(1), h: 2 },
      { p: '<script>', h: 1 },
      { p: id(3), h: 99 },
    ],
    [result(id(2), 8), result(id(1), 3), { issueNumber: id(4), hasil: '2abc' }],
  );
  assert.deepEqual(merged, [
    { p: id(2), h: 8 },
    { p: id(1), h: 3 },
  ]);
});
test('restores malformed sessions to a valid empty state', () => {
  for (const value of [null, [], { version: 2, rows: [], win: -10 }, { version: 2, rows: 'bad' }]) {
    assert.equal(restoreSession(value).rows.length, 0);
    assert.equal(restoreSession(value).win, 0);
  }
});

test('numeric IDs in corrupt session storage cannot crash restoration', () => {
  const state = {
    ...newSession(),
    currentIssue: 20261014,
    rows: [{ issue: 20261014, prediction: 'Besar', status: 'pending', result: null }],
  };
  assert.doesNotThrow(() => restoreSession(state));
  assert.equal(restoreSession(state).rows.length, 0);
});
test('filters and statistics agree, including overlapping violet color membership', () => {
  const history = [0, 5, 7, 3, 2].map((h, i) => ({ p: id(i + 1), h }));
  const stats = statistics(history);
  assert.equal(stats.total, 5);
  assert.equal(stats.big, 2);
  assert.deepEqual(stats.colors, { Hijau: 3, Merah: 2, Ungu: 2 });
  assert.equal(
    stats.frequency.reduce((sum, n) => sum + n, 0),
    5,
  );
  assert.equal(filterHistory(history, { category: 'Besar', query: '', limit: 100 }).length, 2);
  assert.equal(filterHistory(history, { query: id(1), limit: 100 }).length, 1);
});
test('CSV exports full safe issue IDs and correct category with no invalid rows', () => {
  const csv = historyCsv([
    { p: id(1), h: 5 },
    { p: '=1+1', h: 2 },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes(id(1)));
  assert.ok(csv.includes('Besar'));
  assert.ok(!csv.includes('=1+1'));
});

test('archive filtering and CSV can include more than the local 500-result limit', () => {
  const archive = Array.from({ length: 800 }, (_, i) => ({ p: id(i), h: i % 10 }));
  const filtered = filterHistory(archive, { limit: 0 });
  assert.equal(filtered.length, 800);
  assert.equal(filterHistory(archive, { query: id(1), limit: 30 })[0].p, id(1));
  assert.equal(historyCsv(filtered).split('\r\n').length, 801);
  assert.equal(statistics(archive).total, 800);
});

test('chiSquareUniform mengukur penyimpangan frekuensi dari seragam', () => {
  const uniform = chiSquareUniform(Array(10).fill(100));
  assert.equal(uniform.n, 1000);
  assert.equal(uniform.df, 9);
  assert.equal(uniform.chi2, 0);
  assert.equal(uniform.uniform, true);
  // 500 ronde semuanya angka 0: ekspektasi 50 per angka.
  // chi2 = (450^2/50) + 9*(50^2/50) = 4050 + 450 = 4500.
  const skewed = chiSquareUniform([500, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(skewed.chi2, 4500);
  assert.equal(skewed.uniform, false);
  assert.equal(chiSquareUniform(Array(10).fill(0)), null);
  assert.equal(chiSquareUniform([1, 2, 3]), null);
});

test('wilsonInterval memberi selang kepercayaan 95% untuk porsi besar', () => {
  // 500 dari 1000: selang Wilson 95% ≈ 46,91%–53,09%, memuat 50%.
  const even = wilsonInterval(500, 1000);
  assert.ok(Math.abs(even.lo - 0.4691) < 0.001);
  assert.ok(Math.abs(even.hi - 0.5309) < 0.001);
  assert.ok(even.lo <= 0.5 && 0.5 <= even.hi);
  // 5 dari 5: batas bawah di atas 50% tapi tidak pernah melebihi 100%.
  const all = wilsonInterval(5, 5);
  assert.ok(all.lo > 0.5 && all.hi <= 1);
  assert.equal(wilsonInterval(0, 0), null);
  assert.equal(wilsonInterval(3, 2), null);
  assert.equal(wilsonInterval(-1, 10), null);
  // statistics melampirkan selang untuk porsi besar pada sampel yang sama.
  const stats = statistics(Array.from({ length: 20 }, (_, i) => ({ p: id(i + 1), h: i % 10 })));
  assert.equal(stats.big, 10);
  assert.ok(stats.bigShare.lo < 0.5 && 0.5 < stats.bigShare.hi);
});

test('colorShares menghitung porsi tiap warna dengan selang Wilson', () => {
  // 10 ronde angka 0–9 masing-masing sekali: Merah 5, Hijau 5, Ungu 2.
  const history = Array.from({ length: 10 }, (_, i) => ({ p: id(i + 1), h: i }));
  const shares = colorShares(history);
  assert.equal(shares.total, 10);
  assert.deepEqual(
    shares.colors.map((entry) => [entry.color, entry.count, entry.expected]),
    [
      ['Merah', 5, 0.5],
      ['Hijau', 5, 0.5],
      ['Ungu', 2, 0.2],
    ],
  );
  // Angka 0 masuk Merah sekaligus Ungu; angka 5 masuk Hijau sekaligus Ungu.
  assert.equal(shares.colors[0].share.count, 5);
  assert.equal(shares.colors[2].share.count, 2);
  // Sampel seimbang: ketiga selang memuat harapan.
  for (const entry of shares.colors) {
    assert.ok(entry.share.lo <= entry.expected && entry.expected <= entry.share.hi);
    assert.equal(entry.withinExpected, true);
  }
  // 10 ronde semuanya angka 8 (Merah saja): selang Merah 72,2%–100% tidak
  // memuat 50%; selang Hijau 0%–27,8% tidak memuat 50%; selang Ungu
  // 0%–27,8% masih memuat 20%.
  const skewed = colorShares(Array.from({ length: 10 }, (_, i) => ({ p: id(i + 1), h: 8 })));
  assert.equal(skewed.colors[0].count, 10);
  assert.equal(skewed.colors[0].withinExpected, false);
  assert.equal(skewed.colors[1].count, 0);
  assert.equal(skewed.colors[1].withinExpected, false);
  assert.equal(skewed.colors[2].count, 0);
  assert.equal(skewed.colors[2].withinExpected, true);
  assert.equal(colorShares([]), null);
  // statistics melampirkan porsi warna pada sampel yang sama.
  assert.equal(statistics(history).colorShares.total, 10);
  assert.equal(statistics([]).colorShares, null);
});

test('statistics melampirkan hasil uji sebaran angka', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ p: id(i + 1), h: i % 10 }));
  const stats = statistics(history);
  assert.ok(stats.uniformity);
  assert.equal(stats.uniformity.n, 20);
  assert.equal(stats.uniformity.chi2, 0);
});

test('statistics melampirkan backtest arsip-penuh dan verdict sampel', () => {
  const values = [...Array(50).fill(8), 8, 1, 8, 1, 8];
  const history = values.map((h, i) => ({ p: id(i + 1), h }));
  const stats = statistics(history);
  const arsip = stats.arsipPenuh;
  assert.equal(arsip.n, 55);
  assert.equal(arsip.dievaluasi, 5);
  assert.equal(arsip.sinyal, 5);
  assert.equal(arsip.menang, 3);
  assert.equal(arsip.kalah, 2);
  assert.equal(arsip.winRate, 0.6);
  assert.ok(Math.abs(arsip.ev - 0.176) < 1e-12);
  assert.deepEqual(arsip.baseline, { menang: 3, winRate: 0.6 });
  // Selang Wilson 95% untuk 3 dari 5 ≈ 23,07%–88,24%.
  assert.ok(Math.abs(arsip.ci95.lo - 0.23072) < 0.001);
  assert.ok(Math.abs(arsip.ci95.hi - 0.88238) < 0.001);
  assert.equal(arsip.verdict, 'Besar');
  assert.ok(Math.abs(arsip.pBesar - 53.5 / 56) < 1e-12);
  assert.deepEqual(arsip.digit, { digit: 8, posterior: 53.5 / 60 });
  // Sampel kosong: tidak ada verdict, tidak ada sinyal, tanpa crash.
  const empty = statistics([]).arsipPenuh;
  assert.equal(empty.n, 0);
  assert.equal(empty.sinyal, 0);
  assert.equal(empty.verdict, null);
  assert.equal(empty.ci95, null);
});

test('transitions hanya menghitung pasangan periode berurutan', () => {
  const history = [
    { p: id(1), h: 8 },
    { p: id(2), h: 3 },
    { p: id(3), h: 9 },
    { p: id(4), h: 2 },
  ];
  assert.deepEqual(transitions(history), {
    pairs: 3,
    afterBig: { big: 0, small: 2 },
    afterSmall: { big: 1, small: 0 },
  });
  // Jeda (id 2 dilewati) dan ganti hari bukan transisi.
  assert.equal(
    transitions([
      { p: id(1), h: 8 },
      { p: id(3), h: 9 },
    ]),
    null,
  );
  assert.equal(
    transitions([
      { p: id(1), h: 8 },
      { p: '20261015100050002', h: 9 },
    ]),
    null,
  );
  assert.equal(transitions([]), null);
  // statistics melampirkan transisi pada sampel yang sama.
  assert.equal(statistics(history).transitions.pairs, 3);
});

test('streakLengths menghitung distribusi panjang rangkaian vs harapan koin adil', () => {
  // B,K,B,K: empat rangkaian panjang 1; harapan tiap panjang k = 4 / 2^k.
  const alternating = streakLengths([
    { p: id(1), h: 8 },
    { p: id(2), h: 3 },
    { p: id(3), h: 9 },
    { p: id(4), h: 2 },
  ]);
  assert.equal(alternating.runs, 4);
  assert.equal(alternating.longest, 1);
  assert.equal(alternating.buckets[0].observed, 4);
  assert.equal(alternating.buckets[0].expected, 2);
  assert.equal(alternating.buckets[1].observed, 0);
  assert.equal(alternating.buckets[1].expected, 1);
  // B,B,B,K: satu rangkaian panjang 3 dan satu panjang 1.
  const run = streakLengths([
    { p: id(1), h: 8 },
    { p: id(2), h: 9 },
    { p: id(3), h: 7 },
    { p: id(4), h: 2 },
  ]);
  assert.equal(run.runs, 2);
  assert.equal(run.longest, 3);
  assert.equal(run.buckets[0].observed, 1);
  assert.equal(run.buckets[2].observed, 1);
  assert.equal(run.buckets[2].expected, 0.25);
  assert.equal(run.buckets[8].label, '9+');
  assert.equal(run.buckets[8].expected, 2 * 2 ** -8);
  // Jeda (id 2 dilewati) memutus rangkaian: dua rangkaian panjang 1, bukan satu panjang 2.
  const gapped = streakLengths([
    { p: id(1), h: 8 },
    { p: id(3), h: 9 },
  ]);
  assert.equal(gapped.runs, 2);
  assert.equal(gapped.longest, 1);
  assert.equal(streakLengths([]), null);
  // statistics melampirkan distribusi pada sampel yang sama.
  const stats = statistics([
    { p: id(1), h: 8 },
    { p: id(2), h: 9 },
    { p: id(3), h: 7 },
    { p: id(4), h: 2 },
  ]);
  assert.equal(stats.streakLengths.runs, 2);
  assert.equal(stats.streakLengths.longest, 3);
});

test('runsTest menguji keacakan urutan Besar/Kecil (Wald–Wolfowitz)', () => {
  // B,K,B,K,B,K: 6 rangkaian; harapan 4; varians 1,2; z = 2/√1,2 ≈ 1,8257; p ≈ 0,0679.
  const alternating = runsTest([
    { p: id(1), h: 8 },
    { p: id(2), h: 3 },
    { p: id(3), h: 9 },
    { p: id(4), h: 2 },
    { p: id(5), h: 7 },
    { p: id(6), h: 4 },
  ]);
  assert.equal(alternating.n, 6);
  assert.equal(alternating.big, 3);
  assert.equal(alternating.small, 3);
  assert.equal(alternating.segments, 1);
  assert.equal(alternating.runs, 6);
  assert.equal(alternating.expected, 4);
  assert.ok(Math.abs(alternating.variance - 1.2) < 1e-12);
  assert.ok(Math.abs(alternating.z - 1.8257) < 0.0001);
  assert.ok(Math.abs(alternating.p - 0.0679) < 0.0001);
  assert.equal(alternating.random, true);
  // B,B,B,K,K,K: 2 rangkaian; z berlawanan tanda, p sama.
  const clustered = runsTest([
    { p: id(1), h: 8 },
    { p: id(2), h: 9 },
    { p: id(3), h: 7 },
    { p: id(4), h: 2 },
    { p: id(5), h: 4 },
    { p: id(6), h: 0 },
  ]);
  assert.equal(clustered.runs, 2);
  assert.ok(Math.abs(clustered.z + 1.8257) < 0.0001);
  assert.ok(Math.abs(clustered.p - alternating.p) < 1e-9);
  assert.equal(clustered.random, true);
  // Satu kategori: z dan p null, uji tidak dapat dihitung.
  const single = runsTest([
    { p: id(1), h: 8 },
    { p: id(2), h: 9 },
  ]);
  assert.equal(single.runs, 1);
  assert.equal(single.expected, 1);
  assert.equal(single.variance, 0);
  assert.equal(single.z, null);
  assert.equal(single.p, null);
  assert.equal(single.random, null);
  // Jeda (id 3 dilewati) memutus segmen: dua segmen B,K — harapan dan
  // varians dijumlahkan per segmen.
  const gapped = runsTest([
    { p: id(1), h: 8 },
    { p: id(2), h: 3 },
    { p: id(4), h: 9 },
    { p: id(5), h: 2 },
  ]);
  assert.equal(gapped.segments, 2);
  assert.equal(gapped.runs, 4);
  assert.equal(gapped.expected, 4);
  assert.equal(gapped.variance, 0);
  assert.equal(gapped.z, null);
  // normalCdf: nilai baku.
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-9);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 0.001);
  assert.ok(Math.abs(normalCdf(-1.96) - 0.025) < 0.001);
  assert.equal(runsTest([]), null);
  // statistics melampirkan uji runs pada sampel yang sama.
  const stats = statistics([
    { p: id(1), h: 8 },
    { p: id(2), h: 9 },
    { p: id(3), h: 7 },
    { p: id(4), h: 2 },
  ]);
  assert.equal(stats.runsTest.runs, 2);
  assert.equal(stats.runsTest.segments, 1);
});

test('gapsSinceLastDigit menghitung jeda sejak tiap angka terakhir keluar', () => {
  // 0 muncul di ronde terakhir (jeda 0), 7 satu ronde sebelumnya (jeda 1),
  // 5 dua ronde sebelumnya (jeda 2); angka lain belum pernah muncul.
  const gaps = gapsSinceLastDigit([
    { p: id(1), h: 5 },
    { p: id(2), h: 5 },
    { p: id(3), h: 7 },
    { p: id(4), h: 0 },
  ]);
  assert.equal(gaps.total, 4);
  assert.equal(gaps.latest, id(4));
  assert.equal(gaps.expected, 10);
  assert.equal(gaps.digits[0].gap, 0);
  assert.equal(gaps.digits[0].broken, false);
  assert.equal(gaps.digits[7].gap, 1);
  assert.equal(gaps.digits[5].gap, 2);
  assert.equal(gaps.digits[1].gap, null);
  assert.equal(gaps.digits[1].broken, false);
  // Jeda arsip memutus hitungan: angka 5 belum ditemukan sebelum jeda,
  // jadi jedanya tidak diketahui (bukan perkiraan).
  const gapped = gapsSinceLastDigit([
    { p: id(1), h: 5 },
    { p: id(3), h: 7 },
  ]);
  assert.equal(gapped.digits[7].gap, 0);
  assert.equal(gapped.digits[5].gap, null);
  assert.equal(gapped.digits[5].broken, true);
  assert.equal(gapsSinceLastDigit([]), null);
});

test('hourOfPeriod memetakan nomor periode ke jam WITA', () => {
  // Urutan harian 50001 = 00:00 UTC = 08:00 WITA; 120 ronde per jam.
  assert.equal(hourOfPeriod(id(1)), 8);
  assert.equal(hourOfPeriod(id(120)), 8);
  assert.equal(hourOfPeriod(id(121)), 9);
  assert.equal(hourOfPeriod(id(2880)), 7);
  assert.equal(hourOfPeriod('20261014100050000'), null);
  assert.equal(hourOfPeriod('20261014100052881'), null);
  assert.equal(hourOfPeriod('bukan-periode'), null);
  assert.equal(hourOfPeriod(null), null);
});

test('hourlyBigShare menghitung porsi Besar per jam dan uji homogenitas', () => {
  // Jam 08: 120 ronde Besar semua; jam 09: 120 ronde Kecil semua.
  const history = [];
  for (let i = 1; i <= 120; i++) history.push({ p: id(i), h: 8 });
  for (let i = 121; i <= 240; i++) history.push({ p: id(i), h: 2 });
  const hourly = hourlyBigShare(history);
  assert.equal(hourly.total, 240);
  assert.equal(hourly.big, 120);
  assert.equal(hourly.hours[8].n, 120);
  assert.equal(hourly.hours[8].big, 120);
  assert.equal(hourly.hours[9].n, 120);
  assert.equal(hourly.hours[9].big, 0);
  assert.equal(hourly.hours[10].n, 0);
  assert.equal(hourly.hours[10].share, null);
  assert.ok(hourly.hours[8].share.lo > 0.9);
  assert.equal(hourly.df, 23);
  assert.equal(hourly.homogeneous, false);
  // Selang tiap jam memuat porsi jam itu.
  assert.ok(hourly.hours[9].share.hi < 0.1);
  // Sampel seimbang sempurna di semua jam: homogen.
  const balanced = [];
  for (let i = 1; i <= 2880; i++) balanced.push({ p: id(i), h: i % 2 ? 8 : 2 });
  const even = hourlyBigShare(balanced);
  assert.equal(even.total, 2880);
  assert.equal(even.big, 1440);
  assert.equal(even.chi2, 0);
  assert.equal(even.homogeneous, true);
  // Periode tak valid dilewati; riwayat kosong/tak valid mengembalikan null.
  assert.equal(hourlyBigShare([]), null);
  assert.equal(hourlyBigShare([{ p: 'bukan-periode', h: 8 }]), null);
  assert.equal(hourlyBigShare([{ p: id(1), h: 8 }]).total, 1);
});
