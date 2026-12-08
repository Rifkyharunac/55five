import { category, colors, issueDayLabel } from './data.js';
import { INITIAL_BALANCE, STAKE, gapsSinceLastDigit, hourlyBigShare, statistics } from './model.js';

export const $ = (id) => document.getElementById(id);
export function text(id, value) {
  if ($(id).textContent !== String(value)) $(id).textContent = value;
}
const number = (value) => value.toLocaleString('id-ID');
function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}
function cell(row, content) {
  const td = element('td');
  td.append(content);
  row.append(td);
  return td;
}

const SHORT_METHOD = {
  'pola-6': 'pola-6',
  'mayoritas-30': 'M30',
  'mayoritas-all': 'Mall',
  acak: 'acak',
  'arsip-penuh': 'arsip-penuh',
};

function picksDetail(picks) {
  return Object.entries(picks)
    .map(([method, pick]) => `${SHORT_METHOD[method]}: ${pick ?? '–'}`)
    .join(' · ');
}

export function renderSession(session) {
  const primary = session.primary;
  const total = primary.win + primary.lose;
  text('scTotal', number(total));
  text('scWin', `${number(primary.win)} WIN`);
  text('scLose', `${number(primary.lose)} LOSE`);
  text('scRate', total ? `${((100 * primary.win) / total).toFixed(1).replace('.', ',')}%` : '—');
  text('scSaldo', number(INITIAL_BALANCE + STAKE * (primary.win - primary.lose)));
  text(
    'sessionMeta',
    `Satu hasil per prediksi utama · ${number(primary.abstained)} tanpa arah · ${number(primary.missed)} terlewat`,
  );
  $('legacySessionNotice').hidden = !session.rows.some((row) => row.legacy);
  text('sessionCount', `${Math.min(30, session.rows.length)} catatan terbaru`);
  $('sessionEmpty').hidden = session.rows.length > 0;
  const fragment = document.createDocumentFragment();
  for (const entry of session.rows.slice(0, 30)) {
    const tr = element('tr');
    const issue = cell(tr, entry.issue.slice(-5));
    issue.title = entry.issue;
    issue.append(element('small', issueDayLabel(entry.issue)));
    const predictionCell = cell(
      tr,
      entry.legacy ? 'Versi lama' : (entry.decision ?? 'Tidak ada arah'),
    );
    predictionCell.append(
      element(
        'small',
        entry.legacy
          ? 'Tidak masuk ringkasan utama'
          : entry.decision
            ? 'Kesepakatan metode riwayat'
            : 'Kesepakatan belum cukup',
      ),
    );
    const details = element('details');
    details.append(element('summary', 'Lihat metode'));
    details.append(element('small', picksDetail(entry.picks)));
    predictionCell.append(details);
    cell(tr, entry.result === null ? '—' : `${entry.result} · ${category(entry.result)}`);
    let label, status;
    if (entry.legacy) {
      label = 'Arsip lama';
      status = 'missed';
    } else if (entry.decision === null) {
      label = 'Tidak dinilai';
      status = 'missed';
    } else if (entry.status === 'scored') {
      const won = category(entry.result) === entry.decision;
      label = won ? 'WIN' : 'LOSE';
      status = won ? 'win' : 'lose';
    } else {
      label = entry.status === 'pending' ? 'Menunggu' : 'Terlewat';
      status = entry.status;
    }
    const badge = element('span', label, `badge ${status}`);
    if (entry.status === 'missed')
      badge.title = 'Hasil tidak tersedia; tidak dihitung menang atau kalah.';
    cell(tr, badge);
    fragment.append(tr);
  }
  $('sessionBody').replaceChildren(fragment);
  const methodRows = Object.entries(session.methods).map(([method, counts]) => {
    const row = element('tr');
    const total = counts.win + counts.lose;
    cell(row, method);
    cell(row, String(counts.win));
    cell(row, String(counts.lose));
    cell(row, total ? `${((100 * counts.win) / total).toFixed(1)}%` : '—');
    return row;
  });
  $('methodBody').replaceChildren(...methodRows);
}

export function renderHistory(history, storedCount) {
  const fragment = document.createDocumentFragment();
  for (const entry of history) {
    const tr = element('tr');
    cell(tr, entry.p);
    cell(
      tr,
      element('span', String(entry.h), `result-digit ${entry.h % 2 ? 'color-green' : 'color-red'}`),
    );
    cell(tr, category(entry.h));
    cell(tr, colors(entry.h).join(' + '));
    fragment.append(tr);
  }
  $('historyBody').replaceChildren(fragment);
  $('historyEmpty').hidden = history.length > 0;
  $('historyEmpty').querySelector('h3').textContent = storedCount
    ? 'Tidak ada hasil yang cocok'
    : 'Belum ada hasil';
  $('historyEmpty').querySelector('p').textContent = storedCount
    ? 'Coba ubah pencarian atau kategori.'
    : 'Hasil akan tersedia setelah layanan terhubung.';
  text('historyCount', `${history.length} ditampilkan / ${storedCount} tersimpan`);
  $('exportButton').disabled = history.length === 0;
}

export function renderRecent(history) {
  const fragment = document.createDocumentFragment();
  for (const entry of history.slice(0, 10)) {
    const color = entry.h % 2 ? 'green' : 'red';
    const node = element(
      'span',
      String(entry.h),
      `ball ${color}${[0, 5].includes(entry.h) ? ' violet' : ''}`,
    );
    node.title = `${entry.p} · ${category(entry.h)} · ${colors(entry.h).join(' + ')}`;
    node.setAttribute('aria-label', node.title + ` · angka ${entry.h}`);
    fragment.append(node);
  }
  if (!history.length) fragment.append(element('p', 'Menunggu hasil terbaru…', 'muted'));
  $('recentResults').replaceChildren(fragment);
  text('lastResult', history.length ? `${history[0].h} · ${category(history[0].h)}` : '—');
  text(
    'lastResultPeriod',
    history.length ? `Periode ${history[0].p}` : 'Belum ada periode terkonfirmasi.',
  );
}

export function renderStats(history, fullHistory = history) {
  const stats = statistics(history);
  text(
    'statsMeta',
    stats.total
      ? `Berdasarkan ${number(stats.total)} hasil yang tersimpan, terbaru dahulu.`
      : 'Belum ada data untuk dianalisis.',
  );
  const chart = document.createDocumentFragment();
  const max = Math.max(1, ...stats.frequency);
  stats.frequency.forEach((count, digit) => {
    const column = element('div', undefined, 'frequency-column');
    column.setAttribute('aria-label', `Angka ${digit}: ${count} kali`);
    const bar = element('div', undefined, `frequency-bar${digit % 2 ? '' : ' red'}`);
    bar.style.height = `${(count / max) * 115}px`;
    bar.setAttribute('aria-hidden', 'true');
    column.append(
      element('span', String(count), 'frequency-number'),
      bar,
      element('span', String(digit), 'frequency-label'),
    );
    chart.append(column);
  });
  $('frequencyChart').replaceChildren(chart);
  text('bigValue', stats.big);
  text('smallValue', stats.small);
  const percent = stats.total ? Math.round((100 * stats.big) / stats.total) : 0;
  $('sizeRatio').value = percent;
  text(
    'ratioText',
    stats.total ? `${percent}% besar · ${100 - percent}% kecil` : 'Belum ada sampel',
  );
  const share = stats.bigShare;
  const pct = (value) => (100 * value).toFixed(1).replace('.', ',');
  text(
    'ratioInterval',
    share
      ? `Selang kepercayaan 95% untuk porsi besar: ${pct(share.lo)}%–${pct(share.hi)}% · ${
          share.lo <= 0.5 && 0.5 <= share.hi
            ? '50% masih di dalamnya — selisih dari setengah masih selaras dengan noise sampel.'
            : '50% di luar selang — porsi sampel ini menyimpang dari setengah, tapi tetap hanya gambaran sampel, bukan sinyal ronde berikutnya.'
        }`
      : 'Belum ada sampel',
  );
  text('streakValue', stats.total ? `${stats.streak.category} × ${stats.streak.count}` : '—');
  text(
    'streakNote',
    stats.total
      ? `Terpanjang: besar ${stats.maxBig} / kecil ${stats.maxSmall}`
      : 'Belum ada sampel',
  );
  const colorClasses = { Hijau: 'color-green', Merah: 'color-red', Ungu: 'color-violet' };
  $('colorSummary').replaceChildren(
    ...Object.entries(stats.colors).map(([label, count]) =>
      element('span', `${label} · ${count}`, `badge ${colorClasses[label]}`),
    ),
  );
  const colorSharesResult = stats.colorShares;
  const colorShareBody = $('colorShareBody');
  if (colorSharesResult) {
    const fragment = document.createDocumentFragment();
    for (const entry of colorSharesResult.colors) {
      const tr = element('tr');
      cell(tr, entry.color);
      cell(tr, number(entry.count));
      cell(tr, `${pct(entry.share.count / entry.share.total)}%`);
      cell(tr, `${pct(entry.share.lo)}%–${pct(entry.share.hi)}%`);
      cell(tr, `${pct(entry.expected)}%`);
      cell(tr, entry.withinExpected ? 'Sesuai harapan' : 'Di luar selang — hanya gambaran sampel');
      fragment.append(tr);
    }
    colorShareBody.replaceChildren(fragment);
    text(
      'colorShareNote',
      `${number(colorSharesResult.total)} ronde · angka 0 dan 5 masuk dua warna sekaligus, jadi ketiga porsi tidak berjumlah 100%. Selang yang memuat harapan berarti porsi sampel selaras dengan harapan acak — bukan sinyal ronde berikutnya.`,
    );
  } else {
    colorShareBody.replaceChildren();
    text('colorShareNote', 'Belum ada sampel');
  }
  const uniformity = stats.uniformity;
  text('chiValue', uniformity ? uniformity.chi2.toFixed(2).replace('.', ',') : '—');
  text(
    'chiNote',
    uniformity
      ? `${number(uniformity.n)} ronde · df=9 · batas kritis 16,92 (α=5%) → sampel ${
          uniformity.uniform ? 'terlihat merata' : 'menyimpang dari seragam'
        }`
      : 'Belum ada sampel',
  );
  const transition = stats.transitions;
  const shareNextBig = (group) => {
    const total = group.big + group.small;
    return total ? `${((100 * group.big) / total).toFixed(1).replace('.', ',')}%` : '—';
  };
  text(
    'transitionAfterBig',
    transition
      ? `Setelah Besar → Besar ${number(transition.afterBig.big)} · Kecil ${number(transition.afterBig.small)} · Besar berikutnya ${shareNextBig(transition.afterBig)}`
      : 'Belum ada pasangan berurutan',
  );
  text(
    'transitionAfterSmall',
    transition
      ? `Setelah Kecil → Besar ${number(transition.afterSmall.big)} · Kecil ${number(transition.afterSmall.small)} · Besar berikutnya ${shareNextBig(transition.afterSmall)}`
      : 'Belum ada pasangan berurutan',
  );
  text(
    'transitionNote',
    transition
      ? `${number(transition.pairs)} pasangan periode berurutan dalam sampel.`
      : 'Belum ada pasangan periode berurutan dalam sampel.',
  );
  const lengths = stats.streakLengths;
  const lengthBody = $('streakLengthBody');
  if (lengths) {
    const fragment = document.createDocumentFragment();
    for (const bucket of lengths.buckets) {
      const tr = element('tr');
      cell(tr, bucket.label);
      cell(tr, number(bucket.observed));
      cell(tr, bucket.expected.toFixed(1).replace('.', ','));
      fragment.append(tr);
    }
    lengthBody.replaceChildren(fragment);
    text(
      'streakLengthNote',
      `${number(lengths.runs)} rangkaian dalam sampel · terpanjang ${lengths.longest}.`,
    );
  } else {
    lengthBody.replaceChildren();
    text('streakLengthNote', 'Belum ada sampel');
  }
  const runsTestResult = stats.runsTest;
  const pText = (value) => (value < 0.001 ? '< 0,001' : value.toFixed(3).replace('.', ','));
  text(
    'runsValue',
    runsTestResult && runsTestResult.z !== null
      ? `z = ${runsTestResult.z.toFixed(2).replace('.', ',')}`
      : '—',
  );
  text(
    'runsNote',
    runsTestResult
      ? runsTestResult.z === null
        ? `${number(runsTestResult.n)} ronde dalam sampel — hanya satu kategori, uji tidak dapat dihitung.`
        : `${number(runsTestResult.n)} ronde · ${number(runsTestResult.big)} Besar · ${number(runsTestResult.small)} Kecil · ${number(runsTestResult.runs)} rangkaian (harapan ${runsTestResult.expected.toFixed(1).replace('.', ',')}) · p = ${pText(runsTestResult.p)} → urutan ${runsTestResult.random ? 'tidak berbeda nyata dari acak' : 'berbeda nyata dari acak'}`
      : 'Belum ada sampel',
  );
  const gaps = gapsSinceLastDigit(fullHistory);
  const gapsBody = $('gapsBody');
  if (gaps) {
    const fragment = document.createDocumentFragment();
    for (const entry of gaps.digits) {
      const tr = element('tr');
      cell(tr, String(entry.digit));
      cell(
        tr,
        entry.gap === null
          ? entry.broken
            ? 'terputus'
            : 'tidak pernah muncul'
          : number(entry.gap),
      );
      cell(tr, number(gaps.expected));
      fragment.append(tr);
    }
    gapsBody.replaceChildren(fragment);
    const known = gaps.digits.filter((entry) => entry.gap !== null);
    const longest = known.reduce((a, b) => (b.gap > a.gap ? b : a), known[0]);
    const brokenDigits = gaps.digits.filter((entry) => entry.broken).map((entry) => entry.digit);
    text(
      'gapsNote',
      `${number(gaps.total)} ronde · jeda terpanjang saat ini: angka ${longest.digit} (${number(longest.gap)} ronde) · harapan rata-rata 10 ronde per angka${brokenDigits.length ? ` · jeda angka ${brokenDigits.join(', ')} terputus karena jeda arsip` : ''}.`,
    );
  } else {
    gapsBody.replaceChildren();
    text('gapsNote', 'Belum ada sampel');
  }
  const arsip = stats.arsipPenuh;
  const pct2 = (value) => `${(100 * value).toFixed(2).replace('.', ',')}%`;
  if (arsip && arsip.n > 0) {
    text(
      'arsipPenuhVerdict',
      `Verdict ronde berikutnya: ${arsip.verdict ?? 'LEWATI'} · P(Besar) ${pct2(arsip.pBesar)} · P(Kecil) ${pct2(1 - arsip.pBesar)} · N=${number(arsip.n)} · digit terbanyak ${arsip.digit.digit} (${pct2(arsip.digit.posterior)}, info saja)`,
    );
    text(
      'arsipPenuhBacktest',
      arsip.dievaluasi === 0
        ? `Perlu lebih dari 50 ronde untuk walk-forward (sampel saat ini ${number(arsip.n)} ronde).`
        : arsip.sinyal
          ? `Walk-forward ${number(arsip.dievaluasi)} ronde dinilai · ${number(arsip.sinyal)} sinyal · ${number(arsip.menang)} menang · win rate ${pct2(arsip.winRate)} (CI95 ${pct2(arsip.ci95.lo)}–${pct2(arsip.ci95.hi)}) · EV ${arsip.ev >= 0 ? '+' : ''}${pct2(arsip.ev)} · baseline "selalu Besar" ${pct2(arsip.baseline.winRate)}`
          : `Walk-forward ${number(arsip.dievaluasi)} ronde dinilai · 0 sinyal — metode LEWATI di seluruh ronde yang dinilai · baseline "selalu Besar" ${pct2(arsip.baseline.winRate)}`,
    );
    text(
      'arsipPenuhNote',
      arsip.dievaluasi === 0
        ? 'Belum ada ronde yang dinilai.'
        : arsip.sinyal === 0
          ? 'Tidak ada sinyal pada sampel ini.'
          : arsip.ci95.lo <= 0.5 && 0.5 <= arsip.ci95.hi
            ? `Selang kepercayaan 95% memuat 50% — tidak ada bukti edge; EV ${arsip.ev >= 0 ? 'positif' : 'negatif'} ${pct2(Math.abs(arsip.ev))}.`
            : 'Selang kepercayaan 95% tidak memuat 50% pada sampel ini — tetap hanya gambaran sampel, bukan sinyal ronde berikutnya.',
    );
  } else {
    text('arsipPenuhVerdict', 'Belum ada sampel');
    text('arsipPenuhBacktest', 'Belum ada sampel');
    text('arsipPenuhNote', 'Belum ada sampel');
  }
  const hourly = hourlyBigShare(fullHistory);
  const hourlyBody = $('hourlyBody');
  if (hourly) {
    const fragment = document.createDocumentFragment();
    for (const hour of hourly.hours) {
      const tr = element('tr');
      cell(tr, `${String(hour.jam).padStart(2, '0')}:00`);
      cell(tr, hour.n ? number(hour.n) : '—');
      cell(tr, hour.n ? number(hour.big) : '—');
      cell(tr, hour.n ? `${((100 * hour.big) / hour.n).toFixed(1).replace('.', ',')}%` : '—');
      cell(tr, hour.share ? `${pct(hour.share.lo)}%–${pct(hour.share.hi)}%` : '—');
      fragment.append(tr);
    }
    hourlyBody.replaceChildren(fragment);
    const shares = hourly.hours.filter((hour) => hour.n).map((hour) => hour.big / hour.n);
    text(
      'hourlyNote',
      `${number(hourly.total)} ronde · porsi Besar per jam ${pct(Math.min(...shares))}%–${pct(Math.max(...shares))}% · uji homogenitas antar jam: χ²=${hourly.chi2.toFixed(2).replace('.', ',')} (df=23, batas kritis 35,17) → ${
        hourly.homogeneous
          ? 'porsi Besar tidak berbeda nyata antar jam'
          : 'porsi Besar menyimpang antar jam'
      }`,
    );
  } else {
    hourlyBody.replaceChildren();
    text('hourlyNote', 'Belum ada sampel');
  }
}

export function setupTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function select(tab, focus = false) {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      $(item.getAttribute('aria-controls')).hidden = !selected;
    }
    if (focus) tab.focus();
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const next = {
        ArrowRight: (index + 1) % tabs.length,
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (next !== undefined) {
        event.preventDefault();
        select(tabs[next], true);
      }
    });
  });
}
