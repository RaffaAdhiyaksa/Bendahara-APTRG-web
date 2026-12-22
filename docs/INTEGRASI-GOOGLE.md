# Integrasi Google

**Status: Belum terhubung.** Adapternya sudah jadi dan diuji dengan Google tiruan. Belum pernah dijalankan ke akun Google asli.

Aplikasi ini sumber data. Google menerima salinan ke spreadsheet dan folder privat **yang dibuat aplikasi sendiri**.
Izin `drive.file` membuat aplikasi hanya bisa membuka file buatannya, jadi Masteran dan file lain tidak terjangkau.

## Menghubungkan staging

1. Pastikan password akun Google keuangan kuat, hanya diketahui pengelolanya, dan verifikasi 2 langkah aktif.
2. Masuk ke [Google Cloud Console](https://console.cloud.google.com/) dengan akun itu, buat project, lalu aktifkan **Google Sheets API** dan **Google Drive API**.
3. Isi OAuth consent screen (External). Daftarkan akun keuangan sebagai test user.
4. Buat OAuth Client ID bertipe **Web application** dengan redirect URI `https://DOMAIN/api/google/callback`. Untuk lokal: `http://localhost:3000/api/google/callback`.
5. Isi `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_EXPECTED_EMAIL` di environment server. Akun lain akan ditolak.
6. Masuk sebagai B2, buka Integrasi, lalu Hubungkan Google > Siapkan staging > Pratinjau tanpa menulis > Sinkronkan sekarang.
7. Tekan Cek selisih. Hasilnya harus "Staging sama dengan aplikasi".

> Selama consent screen berstatus **Testing**, izinnya [kedaluwarsa setelah 7 hari](https://developers.google.com/identity/protocols/oauth2).
> Setelah uji selesai, ubah ke **In production** lalu hubungkan ulang, karena token lama tetap membawa batas 7 hari.

## Cara kerjanya

- Setiap perubahan masuk antrean di database dalam transaksi yang sama. Google mati tidak menghilangkan pengajuan.
- Antrean dikerjakan setelah pengajuan masuk, lewat tombol Sinkronkan sekarang, dan sekali sehari oleh cron.
- Kegagalan dicoba lagi dengan jeda yang makin panjang, lalu berstatus Gagal sampai tombol ditekan lagi.
- Baris ditulis per ID tetap di kolom A, jadi mengulang tidak menggandakan. Teks ditulis mentah, sehingga `=RUMUS()` dari pengguna tidak dijalankan.
- Sinkronisasi berhenti bila tujuan dibagikan lewat link atau header staging berubah.
- Bukti masuk `APTRG Finance/{periode}/{jenis}/{kode}/`. Salinan sementara baru dihapus 7 hari setelah MD5 di Drive terbukti cocok.

## Masteran: Menunggu integrasi

Tidak ada kode yang menulis ke Masteran. Menulis lewat Sheets API tidak memicu proses *on form submit*, sedangkan script dan trigger lama tidak bisa diperiksa dari akses yang ada.
Sebelum jalurnya dibuat, pemilik Masteran perlu memastikan daftar trigger, asal tab Mirror, dan pembuat kode `RB-`/`PL-`.

### Mode form B1 (opsional)

Untuk transaksi yang dipilih "Proses lewat form B1", bukti diisi di Google Form resmi lalu dibaca aplikasi.

1. Isi `GOOGLE_MASTERAN_ID`, lalu B2 menekan Beri izin baca Masteran. Izin ini (`spreadsheets.readonly`) dapat membaca semua spreadsheet akun, tetapi kode hanya membaca tab `Form_Bendahara1`.
2. Aktifkan mode form B1 di Pengaturan.
3. Setelah form diisi, tekan Baca hasil form B1. Nominal, tanggal, penerima, dan bukti diperiksa; yang tidak cocok masuk rekonsiliasi.

Satu transaksi hanya memakai satu mode. Jangan catat buktinya di dua tempat.

> `DASHBOARD_PEMBAYARAN_B1!H2` menandai DIBAYAR hanya karena kodenya muncul di respons form, walau nominalnya salah. Aplikasi ini tidak mengikuti aturan itu.
