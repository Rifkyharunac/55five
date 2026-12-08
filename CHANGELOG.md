# Changelog

## 8 Desember 2026 — Porsi warna

- Kartu baru **Porsi warna** di tab Statistik: porsi tiap warna (Merah/Hijau/Ungu) beserta selang kepercayaan 95% (Wilson) dan harapan (50%/50%/20%), melengkapi kartu porsi Besar/Kecil. Angka 0 dan 5 masuk dua warna sekaligus, jadi ketiganya dihitung terpisah dan tidak berjumlah 100%.
- Verifikasi arsip live 8 Desember 2026 (148.399 ronde, terakhir 20261208100050164): Merah 49,91% (CI95 49,66%–50,17%), Hijau 50,09% (CI95 49,83%–50,34%) — keduanya selaras dengan harapan 50%; Ungu 20,31% (CI95 20,10%–20,51%) — selang seluruhnya di atas harapan 20%, selisih kecil pada sampel ini. Tetap hanya gambaran sampel; bukan sinyal.

## 4 Desember 2026 — Arsip dipecah per minggu

- Satu file `data/riwayat.json` tumbuh melewati batas ukuran push (~4,41 MB; sync 18:16 dan 20:16 gagal HTTP 413), sehingga arsip dipecah per minggu kalender: `data/riwayat/<Senin>.json` + manifest `data/riwayat/index.json`. Tiap pecahan ~20 ribu ronde (~650 KB); tiap push/sync hanya mengubah pecahan minggu berjalan + manifest. Format entri dan urutan tidak berubah; merge tetap add-only (entri arsip tidak pernah ditimpa, konflik dicatat).
- Frontend memuat manifest lalu semua pecahan paralel; bila manifest belum ada, fallback ke file tunggal lama. Build menyalin seluruh direktori pecahan; sinkronisasi memakai `scripts/sync-backend.mjs` (file workflow GitHub Actions tidak dapat diperbarui lewat API, jadi tetap menunjuk skrip lama). Perilaku `/api/` dan `/api/history` tidak berubah.

## 1 Desember 2026 — Jeda sejak terakhir keluar

- Kartu baru **Jeda sejak terakhir keluar** di tab Statistik: untuk tiap angka 0–9, berapa ronde sejak terakhir muncul (dihitung dari seluruh arsip yang dimuat, dari ronde terbaru ke belakang) vs jeda harapan 10 ronde. Jeda arsip memutus hitungan — angka yang jedanya terputus tidak diberi angka perkiraan — dan jeda panjang tidak menaikkan peluang ronde berikutnya (kekeliruan penjudi). Murni deskriptif.
- Verifikasi arsip live 1 Desember 2026 (128.356 ronde, terakhir 20261201100050197): jeda 0–39 ronde, terpanjang angka 2 (39 ronde); tidak ada jeda yang terputus. Bukan sinyal.

## 24 November 2026 — Uji keacakan urutan

- Kartu baru **Uji keacakan urutan** di tab Statistik: uji Wald–Wolfowitz (runs test) pada urutan Besar/Kecil — menghitung jumlah rangkaian dan membandingkannya dengan harapan pada urutan acak (z dan nilai-p dua sisi), melengkapi kartu transisi dan distribusi panjang rangkaian. Jeda arsip memutus rangkaian; tiap segmen berurutan dihitung terpisah lalu harapan dan variansnya dijumlahkan.
- Verifikasi arsip live 24 November 2026 (107.936 ronde): 54.622 rangkaian vs harapan 54.390,3; z=1,43, p=0,154 — urutan tidak berbeda nyata dari acak. Bukan sinyal.

## 20 November 2026 — Koneksi lebih tahan gangguan sesaat

- Permintaan ke penyedia data kini dicoba ulang sekali bila gagal sesaat (mis. 502/putus koneksi): sebagian besar kegagalan seperti itu selesai dalam <1 detik, jadi percobaan ulang menutup hampir semua gangguan sesaat. Batas total tetap di bawah 12 detik timeout klien (8 + 0,25 + 3 detik), di bawah batas 15 detik fungsi server.
- Status "Koneksi terganggu" baru tampil setelah 2 kegagalan beruntun, bukan pada kegagalan pertama: satu poll yang gagal sesaat tidak lagi membuat pill berkedip. Saat gangguan penyedia benar-benar berlangsung, status tetap berubah ke "Koneksi terganggu" seperti sebelumnya dan pemulihan otomatis tetap jalan.
- Diagnosis 20 November 2026: dari 40 probe ke `/api/` live, 1 gagal cepat dengan 502 (~0,8 dtk) sementara 39 berhasil (~0,65 dtk); probe langsung ke penyedia 10/10 berhasil. Penyedia tidak mati — gangguannya sesaat dan acak, tapi browser melakukan poll tiap ~2 detik sehingga satu kegagalan langsung terlihat sebagai "Koneksi terganggu".

## 17 November 2026 — Besar menurut jam

- Kartu baru **Besar menurut jam** di tab Statistik: porsi Besar per jam (WITA) dengan selang kepercayaan 95% (Wilson) tiap jam + uji homogenitas chi-square antar 24 jam, dihitung dari seluruh arsip yang dimuat (bukan pilihan sampel).
- Verifikasi arsip live 17 November 2026 (87.835 ronde): porsi Besar per jam 48,35% (13:00) sampai 51,37% (23:00); seluruh selang 95% memuat 50%; χ²=31,58 (df=23, batas kritis 35,17) — porsi Besar tidak berbeda nyata antar jam. Jam tidak berpengaruh; bukan sinyal.

## 11 November 2026 — Metode arsip-penuh

- Metode kelima **arsip-penuh** di simulator dan backtest: posterior Laplace dari seluruh arsip yang dimuat, sinyal hanya bila satu sisi melewati ambang impas payout 1,96 (p &gt; 0,5102), selebihnya LEWATI. Tidak ikut memilih prediksi utama.
- Kartu baru **Backtest Arsip-Penuh** di tab Statistik: verdict ronde berikutnya + angka walk-forward (warm-up 50) + baseline "selalu Besar", dihitung live dari arsip yang dimuat.
- Backtest arsip live 11 November 2026 (71.979 ronde): 71.929 dinilai, 3.773 sinyal, 1.906 menang, win rate 50,52% (CI95 48,92%–52,11%), EV −0,99%, baseline "selalu Besar" 50,11%; verdict ronde berikutnya LEWATI (P(Besar) 50,13%). Arsip tidak menunjukkan edge.
- Sesi v3/v4 lama dimigrasikan otomatis (penghitung arsip-penuh mulai dari nol, baris lama abstain untuk metode ini); skor metode lain tidak berubah.

## 16 Oktober 2026 — Prediksi utama

- Satu arah utama per periode, dari kesepakatan minimal dua metode riwayat; acak hanya pembanding. Belum sepakat ditampilkan sebagai Tidak ada arah.
- Ringkasan dan saldo demo menghitung maksimal satu WIN/LOSE per periode. Rincian metode dibuka lewat Lihat metode; perbandingan kinerja bersifat opsional.
- Migrasi sesi v3 ke v4 mempertahankan arsip dan total metode lama. Penghitung utama dimulai dari nol, tanpa menghitung ulang prediksi lama.
- Backtest menguji aturan utama yang sama, di samping empat metode pembanding.

## 2.0.0 — Belum dirilis

### Added

- Dashboard responsif, tema terang/gelap, tampilan ringkas, status koneksi, dan kontrol jeda.
- Riwayat dengan pencarian, filter besar/kecil, pilihan jumlah hasil, serta ekspor CSV sesuai filter.
- Grafik frekuensi lokal yang dapat diakses tanpa CDN dan ringkasan statistik.
- Endpoint `/api/history`, timeout, validasi respons, serta pesan error aman.
- Sesi per tab yang bertahan saat reload, migrasi riwayat lama, dan pemberitahuan penyimpanan gagal.
- Server pengembangan, build statis terpilah, pengujian unit/browser/aksesibilitas, dan CI.
- Tab Pola dan Edukasi, backtest deterministik di worker, serta perbandingan empat metode.
- Selang kepercayaan 95% (Wilson) untuk porsi besar di tab Statistik, agar selisih dari 50% terbaca bersama ketidakpastian sampelnya.
- Distribusi panjang rangkaian Besar/Kecil di tab Statistik: jumlah rangkaian sepanjang 1–8 dan 9+ dibanding harapan pada koin adil, agar rangkaian panjang terbaca sebagai kejadian yang memang diharapkan sesekali, bukan sinyal.
- Arsip upstream digabung dengan hasil live; pencarian, statistik, dan CSV mendukung seluruh arsip.

### Fixed

- Pola-6 tidak lagi menyambung periode arsip yang hilang, memakai hasil lama untuk target yang terputus, atau menghitung contoh bertumpuk sebagai dukungan terpisah.
- Mayoritas seri/kosong abstain; tidak otomatis memilih Besar. Prediksi yang sudah dicatat dan hasil sesi lama tidak ditulis ulang.
- Backtest memakai fungsi empat metode yang sama dengan simulator dan menampilkan jumlah abstain; hasil pola tidak lagi diganti diam-diam oleh mayoritas.

- Koneksi awal gagal kini dicoba ulang; polling tidak bertumpuk dan berhenti saat tab tidak aktif.
- Hasil dicocokkan menggunakan ID periode lengkap, bukan lima digit terakhir.
- Nomor periode tidak lagi dinaikkan berdasarkan jam perangkat.
- Total WIN/LOSE dan saldo tidak berubah akibat pemangkasan baris tampilan.
- Data invalid tidak ditampilkan sebagai hasil; periode tanpa hasil ditandai terlewat.

### Changed

- JavaScript dan CSS dipisah menjadi modul; Node.js 24 menjadi runtime proyek.
- Situs eksternal dimuat hanya saat pengguna membuka panelnya.
- CORS wildcard dihapus; frontend memakai API satu origin.
- Header keamanan diterapkan dan hanya aset publik yang masuk output build.
- Metode pola-6 dan fallback dari main dipertahankan, dengan penghitung per metode dan pencegahan penggunaan hasil masa depan.
- Simulator sesi kini menilai keempat metode (pola-6, mayoritas-30, mayoritas-all, acak) di setiap periode secara paralel; metode tanpa sinyal abstain dan tidak dihitung. "Ronde selesai" menghitung periode yang dinilai, sedangkan WIN/LOSE menghitung seluruh taruhan metode. Format sesi lama (v2) tidak dapat dipulihkan dan sesi dimulai baru.
- Pengumpul arsip terjadwal memakai validasi yang sama dengan API, deduplikasi, dan penulisan atomik.

### Migration

- Jalankan `npm ci`, lalu gunakan Node.js 24 dan konfigurasi Vercel dari repositori.
- Riwayat valid `five55_history_v1` dibaca otomatis; sumber lama tidak dihapus.
- Scorecard lama tidak dapat dipulihkan karena implementasi sebelumnya hanya menyimpannya di DOM.
- UI memberi label eksplisit bahwa prediksi adalah simulasi metode dan saldo berupa poin virtual.
