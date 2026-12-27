# Deploy dan operasional

## 1. Supabase

1. Buat project (region Singapura) dan simpan password database di pengelola password.
2. Terapkan migrasi. Tanpa `--remote`, CLI versi ini menulis ke database lokal. Perintah kedua hanya menampilkan rencananya.
```powershell
npx supabase link --project-ref REF_PROJECT
```
```powershell
npx supabase db push --remote=REF_PROJECT --dry-run
```
```powershell
npx supabase db push --remote=REF_PROJECT
```
3. Terapkan pengaturan Auth (pendaftaran ditutup, MFA TOTP aktif, password minimal 12): `npx supabase config diff --remote=REF_PROJECT`, periksa, lalu `npx supabase config push --remote=REF_PROJECT`.
4. Jangan jalankan seed di sini. Skripnya memang menolak.

## 2. Vercel

1. Impor repo privat, lalu isi environment **Production** sesuai `.env.example`. `APP_URL` harus alamat `https://` final.
2. Buat tiga kunci baru, jangan pakai kunci lokal. Jalankan sekali untuk tiap kunci:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
3. Simpan salinan `ACCOUNT_ENC_KEY` di pengelola password. **Bila hilang, semua nomor rekening tersimpan tidak bisa dibuka.** Mengganti `TOKEN_SECRET` mematikan link status lama; kirim ulang lewat Kabari lewat WhatsApp.
4. Untuk Preview, pakai project Supabase terpisah. Jangan arahkan Preview ke data asli.

### Notifikasi HP

Buat sepasang kunci, lalu isi `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY` di Production. Jangan diganti lagi, karena semua perangkat harus menyalakan ulang notifikasinya.
```powershell
npx web-push generate-vapid-keys
```

### Pembaca nota (opsional)

Selama `NOTA_AI_MODEL` kosong, tombolnya tidak muncul dan tidak ada foto yang dikirim.

1. Minta persetujuan pengurus dulu: foto nota dikirim ke Vercel AI Gateway dan penyedia modelnya. Aplikasi hanya memakai penyedia yang tidak melatih model dengan data itu.
2. Aktifkan AI Gateway di dashboard Vercel dan pasang batas belanja di sana. Kredit gratis bulanan dan syaratnya ada di [halaman harga](https://vercel.com/docs/ai-gateway/pricing).
3. Isi `NOTA_AI_MODEL` di Production, misalnya `anthropic/claude-haiku-5.5`, lalu deploy ulang. `AI_GATEWAY_API_KEY` tidak perlu di Vercel.
4. Coba dengan 5 sampai 10 nota asli dan bandingkan hasilnya sebelum diumumkan. Pembacaannya baru diuji dengan server tiruan.

Batasnya 60 foto per jam per alamat dan 300 foto per hari. Hasil baca disimpan, jadi foto yang sama tidak dibayar dua kali.

## 3. Akun

Salin `.env.example` ke `.env.produksi` (diabaikan Git) dan isi `APP_URL`, `SUPABASE_URL`, serta `SUPABASE_SERVICE_ROLE_KEY` produksi. Biarkan `.env.local` tetap menunjuk ke database lokal. Hapus `.env.produksi` setelah selesai.
```powershell
node --env-file=.env.produksi scripts/undang-akun.mjs --username NAMA --email EMAIL --nama "Nama Lengkap" --peran B1
```
Untuk akun yang hanya melihat, pakai `--peran LIHAT`. Kirim tautannya langsung ke pemilik akun. Tautan sekali pakai dan kedaluwarsa. Menjalankan perintah dengan `--username` saja membuat tautan pemulihan password.
Setelah itu setiap bendahara mengaktifkan MFA di Pengaturan, B2 mengisi nomor WhatsApp yang sudah disetujui pemiliknya, lalu mewajibkan MFA.

Menonaktifkan akun (SQL editor): `update public.profiles set active = false where username = 'NAMA';`

## 4. Uji sebelum dipakai

Buat satu reimburse dan satu pembelian langsung bernominal kecil dengan nama UJI, selesaikan sampai Dibayar, lalu balik jurnalnya. Cek dari HP Android dan iPhone sungguhan, termasuk kamera.

## Batas paket gratis (dicek 22 Desember 2026)

| Layanan | Batas | Dampak |
| --- | --- | --- |
| [Supabase Free](https://supabase.com/docs/guides/platform/billing-on-supabase) | Database 500 MB, Storage 1 GB, egress 5 GB per bulan | Foto disimpan sebagai WebP dengan sisi panjang sekitar 2.000 px, PDF maksimal 3 MB. Dengan perkiraan aman 300 KB per berkas, 1 GB cukup untuk sekitar 3.400 berkas. Pemakaian sebenarnya ada di Pengaturan, dan Beranda memberi peringatan mulai 80% |
| [Supabase Free](https://supabase.com/pricing) | Project berhenti setelah 1 minggu tanpa aktivitas, tanpa cadangan otomatis | Cron harian membuat aktivitas, tetapi tetap pantau. Cadangan wajib manual |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 100 GB transfer, 1 juta panggilan fungsi, 4 jam CPU aktif per bulan | Cukup untuk pemakaian tim |
| Vercel Hobby | Ditujukan untuk pemakaian pribadi nonkomersial | Cek ketentuannya untuk organisasi kampus sebelum dipakai resmi |

Angka penyedia bisa berubah. Lihat pemakaian di dashboard masing-masing sebulan sekali.

## Cadangan

Seminggu sekali dan sebelum setiap migrasi. Butuh Docker dan Git Bash.
```bash
SUPABASE_DB_URL="postgresql://..." bash scripts/cadangkan.sh
node --env-file=.env.produksi scripts/cadangkan-berkas.mjs
```
Hasilnya di `backup/`, diabaikan Git, dan berisi data pribadi. Simpan di tempat terenkripsi, terpisah dari `ACCOUNT_ENC_KEY`.

Latihan pemulihan sebulan sekali ke database sementara di komputer lokal:
```bash
bash scripts/uji-pulih.sh backup/NAMA.dump
```
Bandingkan jumlah transaksi dan kas dengan Beranda. Baris "total tidak sama dengan alokasi" harus 0.

## Rollback

- **Aplikasi:** Vercel > Deployments > pilih versi sebelumnya > Promote. Data tidak berubah.
- **Database:** jangan mengedit migrasi yang sudah diterapkan. Tulis migrasi baru yang memperbaiki. Bila data rusak, pulihkan cadangan ke project baru, periksa, baru arahkan aplikasi ke sana.
- **Google:** tekan Putuskan Google. Aplikasi tetap berjalan dan perubahan menunggu di antrean.

## Retensi

| Data | Lama simpan | Cara |
| --- | --- | --- |
| Unggahan yang tidak jadi dikirim atau tidak tercatat | 24 jam | Otomatis, cron harian |
| Salinan sementara di Storage | 7 hari setelah salinan Drive cocok | Otomatis, hanya bila Drive terhubung |
| Penghitung laju | 48 jam | Otomatis |
| Transaksi, jurnal, audit, bukti | Usulan: periode berjalan + 1 tahun | Manual, setelah disetujui pengurus dan dicadangkan |

## Ganti periode

Periode adalah data, bukan kode. Di SQL editor, dalam satu transaksi: nonaktifkan yang lama, lalu tambahkan yang baru. Lihat baris awal tabel `periods` di `supabase/migrations/20261222000001_skema.sql` untuk kolomnya. Isi saldo awal dan anggaran periode baru dari halaman Kas.
