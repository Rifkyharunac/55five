import { issueId, digit, category, colors, compareIssues } from './data.js';
import {
  predictAll,
  METHODS,
  primaryDecision,
  arsipPenuhBacktest,
  arsipPenuhPosterior,
  arsipPenuhDigit,
  sinyalArsipPenuh,
} from './strategy.js';

export const HISTORY_LIMIT = 500;
export const INITIAL_BALANCE = 1000;
export const STAKE = 10;

const PICK_VALUES = ['Besar', 'Kecil', null];

export function newSession() {
  return {
    version: 4,
    primary: { win: 0, lose: 0, abstained: 0, missed: 0 },
    currentIssue: null,
    rows: [],
    rounds: 0,
    win: 0,
    lose: 0,
    missed: 0,
    methods: Object.fromEntries(METHODS.map((method) => [method, { win: 0, lose: 0 }])),
    createdAt: Date.now(),
  };
}

function validPicks(picks) {
  return (
    picks &&
    typeof picks === 'object' &&
    METHODS.every((method) => PICK_VALUES.includes(picks[method]))
  );
}

export function restoreSession(value) {
  // Migrasi: sesi v3/v4 yang tersimpan sebelum 'arsip-penuh' ada tidak punya
  // kunci itu di methods/picks. Isi default (0 / null) agar sesi lama tetap
  // bisa dipulihkan tanpa menghapus riwayat skor — metode ini memang belum
  // ada saat baris-baris itu dibuat, jadi tidak ada prediksi yang hilang.
  if (value && (value.version === 3 || value.version === 4)) {
    const methods = { 'arsip-penuh': { win: 0, lose: 0 }, ...(value.methods ?? {}) };
    const rows = Array.isArray(value.rows)
      ? value.rows.map((row) =>
          row &&
          typeof row === 'object' &&
          row.picks &&
          typeof row.picks === 'object' &&
          !('arsip-penuh' in row.picks)
            ? { ...row, picks: { ...row.picks, 'arsip-penuh': null } }
            : row,
        )
      : value.rows;
    value = { ...value, methods, rows };
  }
  if (
    !value ||
    ![3, 4].includes(value.version) ||
    !Array.isArray(value.rows) ||
    value.rows.length > HISTORY_LIMIT ||
    !['rounds', 'win', 'lose', 'missed'].every(
      (key) => Number.isSafeInteger(value[key]) && value[key] >= 0,
    ) ||
    !Number.isFinite(value.createdAt) ||
    (value.currentIssue !== null &&
      (typeof value.currentIssue !== 'string' || !issueId(value.currentIssue)))
  )
    return newSession();
  const seen = new Set();
  let scored = 0;
  for (const row of value.rows) {
    if (
      !row ||
      typeof row.issue !== 'string' ||
      !issueId(row.issue) ||
      !validPicks(row.picks) ||
      (row.legacy !== undefined && typeof row.legacy !== 'boolean') ||
      (value.version === 4 &&
        row.legacy !== true &&
        (!PICK_VALUES.includes(row.decision) || row.decision !== primaryDecision(row.picks))) ||
      !['pending', 'scored', 'missed'].includes(row.status) ||
      seen.has(row.issue) ||
      !value.currentIssue ||
      compareIssues(row.issue, value.currentIssue) > 0 ||
      (row.status === 'scored' ? digit(row.result) === null : row.result !== null)
    )
      return newSession();
    seen.add(row.issue);
    if (row.status === 'scored') scored++;
  }
  // Totals are cumulative while rows are capped at HISTORY_LIMIT, so only the
  // weaker invariant (cumulative >= retained) can be checked, plus internal
  // consistency: per-method sums match the grand totals and no method can have
  // more than one outcome per scored round.
  if (
    value.rounds < scored ||
    value.missed < value.rows.filter((row) => row.status === 'missed').length ||
    METHODS.some(
      (method) =>
        !value.methods?.[method] ||
        ['win', 'lose'].some(
          (key) =>
            !Number.isSafeInteger(value.methods[method][key]) || value.methods[method][key] < 0,
        ) ||
        value.methods[method].win + value.methods[method].lose > value.rounds,
    ) ||
    ['win', 'lose'].some(
      (key) => METHODS.reduce((sum, method) => sum + value.methods[method][key], 0) !== value[key],
    )
  )
    return newSession();
  const primary =
    value.version === 3 ? { win: 0, lose: 0, abstained: 0, missed: 0 } : value.primary;
  if (
    !primary ||
    !['win', 'lose', 'abstained', 'missed'].every(
      (key) => Number.isSafeInteger(primary[key]) && primary[key] >= 0,
    )
  )
    return newSession();
  const retained = { win: 0, lose: 0, abstained: 0, missed: 0 };
  if (value.version === 4)
    for (const row of value.rows) {
      if (row.legacy) continue;
      if (row.status === 'missed') retained.missed++;
      if (row.status === 'scored') {
        const outcome =
          row.decision === null
            ? 'abstained'
            : category(row.result) === row.decision
              ? 'win'
              : 'lose';
        retained[outcome]++;
      }
    }
  if (
    Object.keys(retained).some((key) => primary[key] < retained[key]) ||
    primary.win + primary.lose + primary.abstained > value.rounds ||
    primary.missed > value.missed
  )
    return newSession();
  return {
    version: 4,
    primary: { ...primary },
    currentIssue: value.currentIssue,
    createdAt: value.createdAt,
    rounds: value.rounds,
    win: value.win,
    lose: value.lose,
    missed: value.missed,
    methods: Object.fromEntries(
      METHODS.map((method) => [
        method,
        { win: value.methods[method].win, lose: value.methods[method].lose },
      ]),
    ),
    rows: value.rows.map((row) => ({
      issue: row.issue,
      ...(value.version === 3 || row.legacy === true
        ? { legacy: true }
        : { decision: row.decision }),
      picks: Object.fromEntries(METHODS.map((method) => [method, row.picks[method]])),
      status: row.status,
      result: row.status === 'scored' ? Number(row.result) : null,
    })),
  };
}

export function advanceSession(state, data, random = Math.random, history = []) {
  const issue = issueId(data?.issue);
  if (!issue || (state.currentIssue && compareIssues(issue, state.currentIssue) < 0)) return false;
  const results = new Map(
    (data.list || [])
      .filter((row) => issueId(row.issueNumber) && digit(row.hasil) !== null)
      .map((row) => [row.issueNumber, Number(row.hasil)]),
  );
  const oldest = [...results.keys()].sort(compareIssues)[0];
  let changed = false;
  for (const row of state.rows) {
    if (row.status !== 'pending') continue;
    if (results.has(row.issue)) {
      row.result = results.get(row.issue);
      const actual = category(row.result);
      for (const method of METHODS) {
        const pick = row.picks[method];
        if (pick === null) continue;
        const outcome = actual === pick ? 'win' : 'lose';
        state[outcome]++;
        state.methods[method][outcome]++;
      }
      if (!row.legacy) {
        const outcome =
          row.decision === null ? 'abstained' : actual === row.decision ? 'win' : 'lose';
        state.primary[outcome]++;
      }
      row.status = 'scored';
      state.rounds++;
      changed = true;
    } else if (oldest && compareIssues(row.issue, oldest) < 0) {
      row.status = 'missed';
      state.missed++;
      if (!row.legacy) state.primary.missed++;
      changed = true;
    }
  }
  if (issue !== state.currentIssue) {
    state.currentIssue = issue;
    changed = true;
  }
  if (
    !state.rows.some((row) => row.issue === issue) &&
    !results.has(issue) &&
    Number.isFinite(data.expiresAt) &&
    data.expiresAt - data.fetchedAt > 3000
  ) {
    const picks = predictAll(
      mergeHistory(history, [], Infinity).filter((row) => compareIssues(row.p, issue) < 0),
      random,
      issue,
    );
    state.rows.unshift({
      issue,
      picks,
      decision: primaryDecision(picks),
      status: 'pending',
      result: null,
    });
    const removed = state.rows.splice(HISTORY_LIMIT);
    state.missed += removed.filter((row) => row.status === 'pending').length;
    state.primary.missed += removed.filter((row) => row.status === 'pending' && !row.legacy).length;
    changed = true;
  }
  return changed;
}

export function mergeHistory(previous = [], incoming = [], limit = HISTORY_LIMIT) {
  const entries = new Map();
  for (const row of [
    ...(Array.isArray(previous) ? previous : []),
    ...(Array.isArray(incoming) ? incoming : []),
  ]) {
    if (!row || typeof row !== 'object') continue;
    const p = issueId(row.p ?? row.issueNumber);
    const h = digit(row.h ?? row.hasil);
    if (p && h !== null) entries.set(p, { p, h });
  }
  return [...entries.values()].sort((a, b) => compareIssues(b.p, a.p)).slice(0, limit);
}

export function filterHistory(
  history,
  { category: selected = '', query = '', limit = HISTORY_LIMIT } = {},
) {
  const count =
    Number(limit) === 0
      ? Infinity
      : [30, 100, 500].includes(Number(limit))
        ? Number(limit)
        : HISTORY_LIMIT;
  return mergeHistory(history, [], Infinity)
    .filter((row) => (!selected || category(row.h) === selected) && row.p.includes(query.trim()))
    .slice(0, count);
}

export function statistics(history) {
  const rows = mergeHistory(history, [], Infinity);
  const stats = {
    total: rows.length,
    big: 0,
    small: 0,
    frequency: Array(10).fill(0),
    colors: { Hijau: 0, Merah: 0, Ungu: 0 },
    streak: { category: null, count: 0 },
    maxBig: 0,
    maxSmall: 0,
  };
  let run = 0,
    previous = null;
  for (const row of rows) {
    stats.frequency[row.h]++;
    const name = category(row.h);
    stats[name === 'Besar' ? 'big' : 'small']++;
    for (const color of colors(row.h)) stats.colors[color]++;
    run = name === previous ? run + 1 : 1;
    previous = name;
    const key = name === 'Besar' ? 'maxBig' : 'maxSmall';
    stats[key] = Math.max(stats[key], run);
  }
  if (rows.length) {
    stats.streak.category = category(rows[0].h);
    for (const row of rows) {
      if (category(row.h) !== stats.streak.category) break;
      stats.streak.count++;
    }
  }
  stats.bigShare = wilsonInterval(stats.big, stats.total);
  stats.uniformity = chiSquareUniform(stats.frequency);
  stats.colorShares = colorShares(rows);
  stats.transitions = transitions(rows);
  stats.streakLengths = streakLengths(rows);
  stats.runsTest = runsTest(rows);
  stats.arsipPenuh = arsipPenuh(rows);
  return stats;
}

// Backtest Arsip-Penuh atas sampel yang sama dengan kartu statistik lain,
// ditambah verdict ronde berikutnya dari seluruh sampel. Murni deskriptif:
// walk-forward menghitung sinyal hanya dari ronde-ronde sebelumnya, dan
// hasilnya menggambarkan sampel yang sudah terjadi — bukan peluang ronde
// berikutnya. Selang kepercayaan memakai wilsonInterval yang sama dengan
// porsi besar di atas.
export function arsipPenuh(history) {
  const rows = mergeHistory(history, [], Infinity);
  const backtest = arsipPenuhBacktest(rows);
  const posterior = arsipPenuhPosterior(rows);
  return {
    ...backtest,
    ci95: wilsonInterval(backtest.menang, backtest.sinyal),
    pBesar: posterior ? posterior.pBesar : null,
    verdict: posterior ? sinyalArsipPenuh(posterior.pBesar) : null,
    digit: arsipPenuhDigit(rows),
  };
}

// Selang kepercayaan Wilson 95% (z = 1,96) untuk suatu proporsi: lebih stabil
// dari aproksimasi normal pada sampel kecil atau proporsi ekstrem. Murni
// deskriptif: menggambarkan ketidakpastian sampel, bukan peluang ronde
// berikutnya.
export function wilsonInterval(count, total) {
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(total) ||
    count < 0 ||
    total <= 0 ||
    count > total
  )
    return null;
  const z = 1.96;
  const z2 = z * z;
  const p = count / total;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denominator;
  return {
    count,
    total,
    lo: Math.max(0, center - half),
    hi: Math.min(1, center + half),
  };
}

// Nilai kritis chi-square df=9 pada alpha=0,05 (tabel baku statistik).
export const CHI_SQUARE_DF9_CRITICAL_95 = 16.919;

// Uji goodness-of-fit: apakah frekuensi angka 0-9 pada sampel terlihat
// merata (distribusi seragam)? Murni deskriptif: hasilnya hanya
// menggambarkan sampel, tidak mengatakan apa pun tentang ronde berikutnya.
export function chiSquareUniform(frequency) {
  const counts = Array.isArray(frequency) ? frequency.slice(0, 10) : [];
  if (counts.length < 10 || counts.some((count) => !Number.isInteger(count) || count < 0))
    return null;
  const n = counts.reduce((sum, count) => sum + count, 0);
  if (n === 0) return null;
  const expected = n / 10;
  const chi2 = counts.reduce((sum, observed) => sum + (observed - expected) ** 2 / expected, 0);
  return {
    n,
    chi2,
    df: 9,
    critical: CHI_SQUARE_DF9_CRITICAL_95,
    uniform: chi2 <= CHI_SQUARE_DF9_CRITICAL_95,
  };
}

// Porsi tiap warna beserta selang kepercayaan Wilson 95%: Merah dan Hijau
// masing-masing diharapkan 50% (angka genap/ganjil), Ungu 20% (angka 0 dan
// 5). Angka 0 dan 5 masuk dua warna sekaligus (Merah/Ungu, Hijau/Ungu),
// jadi ketiganya dihitung terpisah dan tidak berjumlah 100%. Murni
// deskriptif: selang yang memuat harapan berarti porsi sampel selaras
// dengan harapan acak — bukan sinyal ronde berikutnya.
export const COLOR_SHARE_EXPECTED = { Merah: 0.5, Hijau: 0.5, Ungu: 0.2 };

export function colorShares(history) {
  const rows = mergeHistory(history, [], Infinity);
  if (!rows.length) return null;
  const counts = { Merah: 0, Hijau: 0, Ungu: 0 };
  for (const row of rows) for (const color of colors(row.h)) counts[color]++;
  return {
    total: rows.length,
    colors: ['Merah', 'Hijau', 'Ungu'].map((color) => {
      const expected = COLOR_SHARE_EXPECTED[color];
      const share = wilsonInterval(counts[color], rows.length);
      return {
        color,
        count: counts[color],
        share,
        expected,
        withinExpected: share ? share.lo <= expected && expected <= share.hi : null,
      };
    }),
  };
}

// Transisi kategori antar periode yang benar-benar berurutan: nomor periode
// diakhiri urutan harian 5 digit, jadi pasangan hanya dihitung bila awalan
// periode sama dan 5 digit terakhirnya berselisih tepat 1. Jeda arsip
// dilewati — pasangan yang tidak bersebelahan bukan transisi. Murni
// deskriptif: menguji apakah hasil sebelumnya mengubah porsi hasil
// berikutnya dalam sampel, bukan memprediksi ronde berikutnya.
export function transitions(history) {
  const rows = mergeHistory(history, [], Infinity).reverse();
  const counts = {
    pairs: 0,
    afterBig: { big: 0, small: 0 },
    afterSmall: { big: 0, small: 0 },
  };
  for (let i = 1; i < rows.length; i++) {
    const previous = rows[i - 1];
    const current = rows[i];
    if (
      previous.p.length !== current.p.length ||
      previous.p.slice(0, -5) !== current.p.slice(0, -5) ||
      Number(current.p.slice(-5)) - Number(previous.p.slice(-5)) !== 1
    )
      continue;
    counts.pairs++;
    const from = category(previous.h) === 'Besar' ? 'afterBig' : 'afterSmall';
    counts[from][category(current.h) === 'Besar' ? 'big' : 'small']++;
  }
  return counts.pairs ? counts : null;
}

// Distribusi panjang rangkaian Besar/Kecil: berapa rangkaian sepanjang 1,
// 2, …, 8, dan 9+ yang muncul dalam sampel, dibanding harapan pada koin
// adil (rangkaian sepanjang k muncul kira-kira setengah dari rangkaian
// sepanjang k−1). Rangkaian hanya berlanjut pada periode yang benar-benar
// berurutan — jeda arsip memutus rangkaian, seperti pada transisi. Murni
// deskriptif: rangkaian panjang memang jarang tapi tetap muncul, dan itu
// bukan sinyal ronde berikutnya.
export function streakLengths(history) {
  const rows = mergeHistory(history, [], Infinity).reverse();
  const buckets = Array.from({ length: 9 }, (_, i) => ({
    length: i + 1,
    label: i === 8 ? '9+' : String(i + 1),
    observed: 0,
    expected: 0,
  }));
  let runs = 0;
  let longest = 0;
  let run = 0;
  let previous = null;
  const closeRun = () => {
    if (run === 0) return;
    buckets[Math.min(run, 9) - 1].observed++;
    runs++;
    longest = Math.max(longest, run);
    run = 0;
  };
  for (const row of rows) {
    const name = category(row.h);
    const continues =
      previous &&
      previous.p.length === row.p.length &&
      previous.p.slice(0, -5) === row.p.slice(0, -5) &&
      Number(row.p.slice(-5)) - Number(previous.p.slice(-5)) === 1 &&
      category(previous.h) === name;
    if (continues) run++;
    else {
      closeRun();
      run = 1;
    }
    previous = row;
  }
  closeRun();
  if (!runs) return null;
  for (const bucket of buckets) {
    // P(rangkaian sepanjang tepat k) = (1/2)^k; P(panjang ≥ 9) = (1/2)^8.
    bucket.expected = runs * 2 ** -(bucket.length === 9 ? 8 : bucket.length);
  }
  return { runs, longest, buckets };
}

// Fungsi distribusi kumulatif normal baku Φ(x) (aproksimasi
// Abramowitz–Stegun 7.1.26, galat < 1,5e-7) — dipakai untuk nilai-p uji runs.
export function normalCdf(x) {
  if (!Number.isFinite(x)) return NaN;
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const density = Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);
  const poly =
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const prob = density * poly;
  return x >= 0 ? 1 - prob : prob;
}

// Uji keacakan urutan Wald–Wolfowitz (runs test) pada rangkaian Besar/Kecil:
// apakah urutan hasil terlihat acak, atau terlalu sering berganti (rangkaian
// terlalu banyak) / terlalu menggumpal (rangkaian terlalu sedikit)?
// Rangkaian hanya berlanjut pada periode yang benar-benar berurutan — jeda
// arsip memutus rangkaian, seperti pada transisi dan streakLengths. Tiap
// segmen berurutan dihitung terpisah, lalu harapan dan variansnya
// dijumlahkan. Nilai-p memakai aproksimasi normal (normalCdf). Murni
// deskriptif: menguji keacakan urutan pada sampel yang ada, bukan
// memprediksi ronde berikutnya.
export function runsTest(history) {
  const rows = mergeHistory(history, [], Infinity).reverse();
  let runs = 0;
  let big = 0;
  let small = 0;
  let expected = 0;
  let variance = 0;
  let segments = 0;
  let segBig = 0;
  let segSmall = 0;
  let segRuns = 0;
  let previous = null;
  const closeSegment = () => {
    if (segBig + segSmall === 0) return;
    segments++;
    big += segBig;
    small += segSmall;
    runs += segRuns;
    if (segBig > 0 && segSmall > 0) {
      const n = segBig + segSmall;
      expected += (2 * segBig * segSmall) / n + 1;
      variance += (2 * segBig * segSmall * (2 * segBig * segSmall - n)) / (n * n * (n - 1));
    } else {
      // Segmen satu kategori: tepat 1 rangkaian, tanpa varians.
      expected += 1;
    }
    segBig = 0;
    segSmall = 0;
    segRuns = 0;
  };
  for (const row of rows) {
    const name = category(row.h);
    const continues =
      previous &&
      previous.p.length === row.p.length &&
      previous.p.slice(0, -5) === row.p.slice(0, -5) &&
      Number(row.p.slice(-5)) - Number(previous.p.slice(-5)) === 1;
    if (!continues) closeSegment();
    if (name === 'Besar') segBig++;
    else segSmall++;
    if (!continues || category(previous.h) !== name) segRuns++;
    previous = row;
  }
  closeSegment();
  if (!segments) return null;
  const n = big + small;
  const z = variance > 0 ? (runs - expected) / Math.sqrt(variance) : null;
  const p = z === null ? null : 2 * (1 - normalCdf(Math.abs(z)));
  return {
    n,
    big,
    small,
    segments,
    runs,
    expected,
    variance,
    z,
    p,
    random: p === null ? null : p >= 0.05,
  };
}

// Jeda sejak terakhir keluar per angka 0–9: berapa ronde sejak tiap angka
// terakhir muncul, dihitung dari ronde terbaru ke belakang. Jeda arsip
// memutus hitungan: bila urutan periode tidak bersebelahan sebelum angka itu
// ditemukan, jedanya tidak diketahui (bukan nol dan bukan perkiraan) — angka
// itu mungkin saja muncul di ronde yang hilang dari arsip. Murni deskriptif:
// jeda panjang tidak menaikkan peluang ronde berikutnya (kekeliruan penjudi);
// tiap ronde tetap acak dan independen.
export function gapsSinceLastDigit(history) {
  const rows = mergeHistory(history, [], Infinity);
  if (!rows.length) return null;
  const found = new Map();
  let broken = false;
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) {
      const previous = rows[i - 1];
      const current = rows[i];
      if (
        previous.p.length !== current.p.length ||
        previous.p.slice(0, -5) !== current.p.slice(0, -5) ||
        Number(previous.p.slice(-5)) - Number(current.p.slice(-5)) !== 1
      ) {
        broken = true;
        break;
      }
    }
    if (!found.has(rows[i].h)) found.set(rows[i].h, i);
    if (found.size === 10) break;
  }
  return {
    total: rows.length,
    latest: rows[0].p,
    expected: 10,
    digits: Array.from({ length: 10 }, (_, digit) => ({
      digit,
      gap: found.has(digit) ? found.get(digit) : null,
      broken: !found.has(digit) && broken,
    })),
  };
}

// Nomor periode: YYYYMMDD + "1000" + 5 digit urutan harian 50001–52880
// (2880 ronde per hari, 120 ronde per jam). Urutan harian dimulai pukul
// 00:00 UTC (= 08:00 WITA) — diverifikasi terhadap serverTime /api/ live
// 17 Nov 2026: issue 50161 pada 01:20 UTC = ronde ke-161 hari itu.
export const ROUNDS_PER_HOUR = 120;
export const HOURS_PER_DAY = 24;

// Nilai kritis chi-square df=23 pada alpha=0,05 (tabel baku statistik).
export const CHI_SQUARE_DF23_CRITICAL_95 = 35.172;

// Jam (WITA) suatu ronde dari nomor periodenya, atau null bila nomor
// periode tidak mengikuti pola urutan harian 50001–52880.
export function hourOfPeriod(period) {
  if (typeof period !== 'string' || period.length < 5) return null;
  const counter = Number(period.slice(-5));
  if (!Number.isInteger(counter) || counter < 50001 || counter > 52880) return null;
  const utcHour = Math.floor((counter - 50001) / ROUNDS_PER_HOUR);
  return (utcHour + 8) % HOURS_PER_DAY;
}

// Porsi Besar per jam (WITA) beserta uji homogenitas chi-square antar
// 24 jam: apakah porsi Besar berbeda nyata menurut jam? Murni deskriptif:
// menguji keyakinan "jam hoki" pada sampel yang ada, bukan memprediksi
// ronde berikutnya. Jam yang tidak punya ronde dilewati pada uji.
export function hourlyBigShare(history) {
  const rows = mergeHistory(history, [], Infinity);
  const hours = Array.from({ length: HOURS_PER_DAY }, (_, jam) => ({
    jam,
    n: 0,
    big: 0,
    share: null,
  }));
  let total = 0;
  let big = 0;
  for (const row of rows) {
    const jam = hourOfPeriod(row.p);
    if (jam === null) continue;
    hours[jam].n++;
    total++;
    if (category(row.h) === 'Besar') {
      hours[jam].big++;
      big++;
    }
  }
  if (!total) return null;
  for (const hour of hours) hour.share = wilsonInterval(hour.big, hour.n);
  let chi2 = 0;
  for (const hour of hours) {
    if (!hour.n) continue;
    const expectedBig = (big * hour.n) / total;
    const expectedSmall = ((total - big) * hour.n) / total;
    if (expectedBig > 0) chi2 += (hour.big - expectedBig) ** 2 / expectedBig;
    if (expectedSmall > 0) chi2 += (hour.n - hour.big - expectedSmall) ** 2 / expectedSmall;
  }
  return {
    total,
    big,
    hours,
    chi2,
    df: 23,
    critical: CHI_SQUARE_DF23_CRITICAL_95,
    homogeneous: chi2 <= CHI_SQUARE_DF23_CRITICAL_95,
  };
}

export function historyCsv(history) {
  const rows = [
    ['Periode', 'Angka', 'Kategori', 'Warna'],
    ...mergeHistory(history, [], Infinity).map((row) => [
      row.p,
      row.h,
      category(row.h),
      colors(row.h).join(' + '),
    ]),
  ];
  return (
    '\uFEFF' +
    rows
      .map((row) => row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
  );
}
