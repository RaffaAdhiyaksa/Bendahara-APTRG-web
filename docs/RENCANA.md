# Rencana APTRG Finance 2026/2027

Satu aplikasi Next.js. Postgres (Supabase) adalah satu-satunya sumber kebenaran untuk data baru.
Semua aturan uang ada di fungsi SQL yang atomik; Next.js memvalidasi, mengenkripsi, dan menampilkan.

1. Migrasi SQL: tabel, constraint, RLS tertutup, fungsi atomik, outbox, audit.
2. Server: sesi unggah, enkripsi rekening, pembatas laju, API tamu dan bendahara.
3. UI tamu: form 3 langkah, tanda terima, cek status, revisi.
4. UI bendahara: antrean, detail, pembayaran, riwayat, kas, mutasi, integrasi, pengaturan.
5. Google: staging Sheets + Drive lewat outbox. Masteran hanya dibaca.
6. Uji unit, integrasi di Postgres asli, E2E di 360/390/768/1366.

## Temuan acuan (dibaca 22 Desember 2026, tanpa mengubah apa pun)

- Repo `WEBSITE-APTRG` tersedia, jadi temanya mengikuti repo itu: merah `#C1121F`, hitam, kanvas `#F7F7F7`,
  Plus Jakarta Sans dan Space Grotesk, navbar kapsul hitam. Tema biru cadangan di spesifikasi tidak dipakai.
- Masteran: locale `in_ID`, zona `Asia/Jakarta`, 7 tab. F9:F19 cocok dengan sebelas tim di spesifikasi.
- `DASHBOARD_PEMBAYARAN_B1!H2` menandai DIBAYAR hanya dengan `COUNTIF` kode. Nominal tidak diperiksa.
- Form langsung, form reimburse, dan form bukti transfer B1 adalah tiga form berbeda. Ketiganya menolak
  akses tanpa login (HTTP 401), sehingga field dipetakan dari header tab respons, bukan dari form.
- Apps Script dan trigger produksi tidak dapat dilihat dari akses yang ada. Jalur tulis ke Masteran tidak dibuat.
