# APTRG Finance 2026/2027

Pengajuan reimburse dan pembelian langsung tanpa akun untuk anggota, dan ruang kerja untuk Bendahara 1 dan Bendahara 2.

Next.js (App Router), TypeScript, Tailwind, Supabase (Postgres, Auth, Storage). Target deploy: Vercel.

| Dokumen | Isi |
| --- | --- |
| [Panduan bendahara](docs/PANDUAN-BENDAHARA.md) | Cara pakai, aturan H+5, aturan split, kas dan anggaran |
| [Integrasi Google](docs/INTEGRASI-GOOGLE.md) | Menghubungkan Sheets dan Drive, mode form B1 |
| [Pemetaan Sheets](docs/PEMETAAN-SHEETS.md) | Kolom staging dan kolom Masteran satu per satu |
| [Deploy dan operasional](docs/DEPLOY.md) | Supabase, Vercel, kuota, cadangan, rollback, retensi |
| [Migrasi dari Google Forms](docs/MIGRASI-FORMS.md) | Checklist pindah dari form lama |
| [Skema dan keamanan](docs/SKEMA.md) | Diagram relasi, status, aturan akses |
| [Hasil uji](docs/HASIL-UJI.md) | Yang lulus, yang disimulasikan, yang belum terbukti |

## Jalankan di komputer sendiri

Butuh Node.js 22 atau lebih baru, Docker Desktop yang sedang berjalan, dan ruang sekitar 5 GB untuk image Supabase.

```powershell
npm install
```
```powershell
npm run db:start
```
```powershell
node scripts/siapkan-env.mjs
```
```powershell
npm run seed:lokal
```
```powershell
npm run dev
```

Buka <http://localhost:3000>. Akun demo `b1.demo` dan `b2.demo`; password lokalnya ada di `scripts/seed-lokal.mjs`.
Semua data seed fiktif, dan skripnya menolak berjalan di luar `localhost`.

## Pemeriksaan

| Perintah | Yang diperiksa | Prasyarat |
| --- | --- | --- |
| `npm run lint`, `npm run typecheck` | Gaya dan tipe | |
| `npm test` | Unit, aturan database, sinkronisasi dengan Google tiruan | `db:start`, `seed:lokal` |
| `npm run build`, lalu `npm run test:e2e` | Alur penuh di 360, 390, 768, dan 1366 px | Google Chrome, `seed:lokal` |

`npm run db:reset` membangun ulang database lokal dari migrasi dan **menghapus data lokal**. Jalankan `npm run seed:lokal` lagi setelahnya.

## Peta kode

- `supabase/migrations/`: tabel, fungsi uang yang atomik, dan aturan akses. Semua perubahan uang terjadi di sini.
- `src/server/`: enkripsi, unggahan, sesi, pembatas laju, Google. Tidak pernah terkirim ke browser.
- `src/lib/`: aturan tampilan dan validasi yang dipakai browser dan server.
- `src/app/`, `src/components/`: halaman dan komponen.
