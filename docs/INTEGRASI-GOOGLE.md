# Integrasi Google

**Status: Belum terhubung.** Adapternya sudah jadi dan diuji dengan Google tiruan. Belum pernah dijalankan ke akun Google asli.

Aplikasi ini sumber data. Google menerima salinan ke spreadsheet dan folder privat **yang dibuat aplikasi sendiri**.
Izin `drive.file` membuat aplikasi hanya bisa membuka file buatannya, jadi Masteran dan file lain tidak terjangkau.

## Menghubungkan staging

Langkah 1 sampai 6 dikerjakan pemegang akun Google keuangan, sekali saja. Password dan Client secret tidak perlu dikirim ke siapa pun.

1. **Amankan akunnya.** Ganti password, simpan hanya di pengelolanya, dan aktifkan verifikasi 2 langkah.
2. **Buat project.** Buka [Google Cloud Console](https://console.cloud.google.com/projectcreate) dengan akun itu, beri nama `APTRG Finance`, lalu tekan Create.
3. **Aktifkan dua API.** Buka [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) dan [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), lalu tekan Enable di masing-masing.
4. **Isi layar persetujuan.** Buka [Google Auth Platform](https://console.cloud.google.com/auth/overview), tekan Get started, isi nama aplikasi dan email, lalu pilih **External**. Di Audience, tambahkan akun keuangan sebagai test user.
5. **Buat kuncinya.** Di [Clients](https://console.cloud.google.com/auth/clients), tekan Create client, pilih **Web application**, dan isi Authorized redirect URI `https://aptrg-finance.vercel.app/api/google/callback`. Untuk lokal: `http://localhost:3000/api/google/callback`.
6. **Simpan di server.** Di Vercel > project > Settings > Environment Variables, isi `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_EXPECTED_EMAIL` untuk Production, lalu deploy ulang. Akun Google lain akan ditolak.
7. **Hubungkan.** Masuk sebagai B2, buka Integrasi, lalu Hubungkan Google > Siapkan staging > Pratinjau tanpa menulis > Sinkronkan sekarang.
8. Tekan Cek selisih. Hasilnya harus "Staging sama dengan aplikasi".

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
