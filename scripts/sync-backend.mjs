// Sinkronisasi arsip dari penyedia (dipakai cron per jam).
// Arsip dipecah per minggu (data/riwayat/<Senin>.json + index.json); merge
// add-only — entri arsip tidak pernah ditimpa (lihat scripts/archive.mjs).
//
// Catatan: .github/workflows/update-riwayat.mjs adalah padanan file ini untuk
// workflow GitHub Actions, tetapi file workflow tidak dapat diperbarui lewat
// API (izin Workflows tidak ada), jadi sinkronisasi memakai skrip ini.
import { fileURLToPath } from 'node:url';
import { provider } from '../server/provider.js';
import { loadArchiveOrLegacy, mergeAddOnly, saveArchive } from './archive.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const previous = await loadArchiveOrLegacy(root);
const { list } = await provider.history();
const { merged, added, conflicts } = mergeAddOnly(previous, list);
if (conflicts.length > 0) {
  for (const c of conflicts)
    console.log(`konflik data: ${c.p} penyedia=${c.incoming} arsip=${c.existing}`);
}
if (added === 0) {
  console.log('Tidak ada ronde baru.');
} else {
  const { changed } = await saveArchive(root, merged);
  console.log(`Ditambah ${added} ronde, total ${merged.length}.`);
  console.log(`Diubah: ${changed.join(', ')}`);
}
