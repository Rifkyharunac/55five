# Arsip hasil 55FIVE

Arsip dipecah per minggu kalender di `riwayat/` agar tiap file tetap kecil:
`riwayat/<Senin>.json` berisi hasil observasi minggu itu dalam format JSON
compact `[{"p":"<ID lengkap>","h":0}]`, diurutkan kronologis, dan
`riwayat/index.json` berisi daftar pecahan beserta jumlah total
`{"version":1,"shards":[...],"count":N}`. Angka hasil harus bilangan bulat
0–9 dan ID disimpan sebagai teks.

Dataset awal berasal dari studi pada Oktober 2026 dan terus diperbarui oleh sinkronisasi per jam (`scripts/sync-backend.mjs`). Setiap pengambilan mendapat sekitar 10 hasil terbaru: arsip adalah **sampel dengan celah**, bukan rekaman lengkap setiap ronde. Jumlah dan rentang aktual dapat diperiksa langsung dari file; tidak ada jumlah tetap yang dijanjikan.

Frontend memuat arsip ini ke memori untuk statistik, pola, metode simulasi, dan backtest. Riwayat browser dibatasi 500 hasil dan digabung tanpa duplikasi dengan arsip; kunci browser lama tetap dipertahankan. Data yang tidak valid tidak masuk perhitungan.

Merge bersifat add-only: entri yang sudah ada tidak pernah ditimpa. Bila
sumber membawa angka berbeda untuk periode yang sama, entri arsip
dipertahankan dan konfliknya dicatat (lihat `scripts/archive.mjs`).

Jalankan `node backtest-pola.js data/riwayat` untuk perbandingan walk-forward yang dapat diulang. Hasil backtest adalah evaluasi sampel historis, bukan jaminan ronde mendatang.
