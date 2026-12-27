# Hasil uji

27 Desember 2026, Windows 11, database lokal yang dibangun ulang dari migrasi, build produksi.

| Pemeriksaan | Hasil |
| --- | --- |
| ESLint, TypeScript strict, build | Lulus |
| Unit | 34 dari 34 |
| Aturan database di Postgres asli | 53 dari 53 |
| Sinkronisasi: Supabase lokal asli, Google tiruan | 6 dari 6 |
| E2E di Chrome | 61 dari 61 |
| Cadangan lalu pemulihan ke database lain | Jumlah transaksi, berkas, akun, dan kas sama |

E2E juga mencakup link status pribadi, perangkat lain, pakai ulang rekening, pembatalan, dan batas tebakan nomor WA. Ada tiga alur penuh (reimburse, pembayaran langsung dari anggota, dan catatan bendahara) di 360, 390, 768, dan 1366 px: tanpa geser mendatar, pemeriksaan otomatis WCAG A/AA di setiap halaman, keyboard, input kamera, koneksi lambat, unggahan putus, respons hilang, akses tamu, lintas situs, undangan, MFA, dan impor mutasi.

Bug yang ditemukan lewat uji lalu diperbaiki: tanda terima kosong setelah kirim, tabel melebar di 768 px, Enter tidak melanjutkan form, area sentuh logo terlalu kecil, dan akun ber-MFA tidak bisa memulihkan password.

Audit 25 Desember menemukan 24 bug, sebelas di antaranya dibuktikan dulu dengan tes yang gagal di versi lama. Yang utama: foto nota yang tidak dipilih barang hilang, tombol Kembali HP menghapus isian, sesi unggah habis membuat pengajuan buntu, isian otomatis login tidak terbaca, tombol Berikutnya bolak-balik di dua pengajuan, menambah tim bisa menimpa tim lain, dan total Riwayat ikut menghitung yang ditolak. Penjaganya ada di `tests/e2e/regresi.spec.ts` dan `tests/db/alur.test.ts`.

Ditambah 27 Desember: notifikasi HP, LPJ siap cetak, perkiraan anggaran, dan pembaca nota. Tesnya ada di `tests/e2e/canggih.spec.ts` dan `tests/unit/canggih.test.ts`. LPJ dicetak ke PDF sungguhan dan diperiksa mata, termasuk lampiran invoice PDF. Kirim notifikasi dicoba sekali sampai muncul di Chrome desktop.

## Disimulasikan
- Pembaca nota: server AI tiruan di komputer sendiri. Belum pernah membaca nota asli dengan model asli.
- Google Sheets, Drive, dan Form_Bendahara1: tiruan di memori.
- Kerangka payout: simulator lokal, nonaktif.

## Belum terbukti
- Notifikasi di HP Android dan iPhone sungguhan, dan pengirimannya dari server produksi.
- LPJ dengan ratusan bukti.
- Google asli. Di Supabase cloud dan Vercel baru diuji halaman, unggahan, akses tamu, dan cron; alur lengkap sampai Dibayar belum.
- HP sungguhan, Safari/iOS, Firefox, dan pembaca layar. Kamera diuji lewat atribut input, bukan kamera fisik.
- Format CSV dari bank yang dipakai APTRG. Pengujian memakai contoh buatan.
- Isi Google Forms, Apps Script, dan trigger lama.

## Uji beban lokal (23 Desember 2026)

Database lokal diisi sekitar 2.000 transaksi fiktif: 8.000 barang, 8.000 catatan berkas, dan 7.900 catatan audit. Isinya 23 MB dari jatah 500 MB. Semua halaman bendahara menjawab di bawah 0,1 detik, CSV 0,2 detik, dan Excel 1,3 detik. Angka ini dari komputer pengembang, jadi di internet ditambah waktu jaringan.
