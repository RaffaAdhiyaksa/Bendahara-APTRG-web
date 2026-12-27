# Panduan bendahara

## Alur singkat

1. Anggota mengisi form di halaman depan dan mendapat **link status pribadi**. Perangkatnya juga mengingat pengajuan itu, jadi halaman depan dan Cek Status langsung menampilkannya. Chat ke bendahara dari tanda terima membawa kode dan link status itu, jangan diteruskan ke orang lain.
2. **Bendahara 2** membuka Pengajuan, memeriksa nota dan ACC kapten, lalu menyetujui, meminta revisi, atau menolak.
3. **Bendahara 1** menekan Proses pembayaran, menampilkan rekening, mentransfer lewat aplikasi bank, lalu mencatat buktinya.
4. Tekan **Kabari lewat WhatsApp** di detail transaksi. Pesan dan link statusnya sudah terisi, tinggal tekan Kirim.
5. Kas berkurang saat pembayaran terkonfirmasi. Persetujuan saja belum mengurangi kas.

## Mempercepat pekerjaan harian

- Beranda menampilkan daftar **Siapkan dulu** sampai saldo awal, anggaran, nomor WhatsApp, dan kebijakan telat terisi.
- Di detail transaksi, tekan foto nota untuk membukanya di tempat, bersama daftar barang dan jumlahnya. Tekan fotonya untuk memperbesar, geser dengan tombol panah.
- Tombol **Berikutnya** membawa ke pengajuan setelah yang sedang dibuka, sampai antreannya habis.
- Pengajuan yang menunggu revisi tetap bisa disetujui atau ditolak kalau sudah jelas lewat chat.
- Alamat `/bendahara/transaksi/` ditambah kode (misalnya `RB-2627-0001`) langsung membuka transaksinya.
- Pencarian di Riwayat mencakup kode, pembeli, kebutuhan, dan nama barang. Totalnya tidak menghitung yang ditolak atau dibatalkan.
- Nyalakan **Notifikasi di perangkat ini** dari Beranda atau Pengaturan. Lihat bagian Notifikasi HP.
- **Unduh Excel lengkap seminggu sekali.** Database ini tidak punya cadangan otomatis. Beranda mengingatkan setelah 7 hari, dan hanya unduhan tanpa filter yang dihitung.

## Pembayaran langsung

Dipakai saat bendahara yang membayar ke toko, bukan anggota. Anggota tetap mengisi form yang sama dan memilih **Bendahara (pembayaran langsung)**: nota, barang, tim, dan ACC kapten, tanpa rekening. Kodenya berawalan `PL-`.

1. Bendahara 2 memeriksa dan menyetujuinya seperti reimburse.
2. Bendahara 1 menekan **Catat pembayaran**, lalu mengunggah bukti bayarnya. Nomor referensi boleh kosong karena bisa tunai atau QRIS.
3. Kas baru berkurang setelah bukti bayar dicatat. Batas 5 hari tidak berlaku untuk jenis ini.

Menu **Catat transaksi** tetap ada untuk pembelian yang dicatat bendahara sendiri. Jangan catat di sana kalau anggota sudah mengajukannya, supaya tidak tercatat dua kali. Aplikasi menahan catatan yang mirip sampai ada alasannya.

Aplikasi tidak mentransfer uang. WhatsApp juga tidak terkirim otomatis: anggota tetap menekan Kirim sendiri.

## Siapa boleh apa (awal)

| Hak | B1 | B2 |
| --- | --- | --- |
| Catat transaksi | ya | ya |
| Lihat dan salin rekening, bayar, unggah bukti transfer | ya | tidak |
| Setujui, minta revisi, tolak, putuskan keterlambatan | tidak | ya |
| Rekonsiliasi, mutasi bank, jurnal pembalik | tidak | ya |
| Kas masuk, saldo awal, anggaran, pengaturan | tidak | ya |

Peran ketiga, **Lihat saja**, membuka semua halaman, bukti, dan unduhan Excel tanpa bisa mengubah apa pun. Peran ini tidak melihat rekening penuh, tidak bisa mengambil link status pemohon, dan tidak bisa diberi hak tambahan.

Hak B1 dan B2 bisa diubah di Pengaturan. Aturannya dijaga di database, bukan hanya di tombol.

## Batas pengajuan 5 hari

- Dihitung per tanggal kalender WIB dari tanggal beli. Beli 10 Januari: masih tepat waktu sampai 15 Januari 23.59 WIB, terlambat mulai 16 Januari.
- Yang dipakai adalah jam server saat pengajuan **pertama** masuk. Revisi tidak mengubahnya.
- Pengajuan terlambat tetap diterima dengan alasan. Sanksi hanya ada bila bendahara memutuskannya, dan dicatat terpisah dari nominal reimburse dan kas. Aplikasi tidak punya tarif sanksi bawaan.

## Aturan split

- Satu pembelian boleh dibebankan ke berapa pun tim dan dibagi rata dalam rupiah bulat.
- Sisa rupiah diberikan ke tim pertama menurut ID tim, bukan urutan klik. Contoh Rp100.000 untuk tiga tim: Rp33.334, Rp33.333, Rp33.333.
- Pembulatan terjadi di **total transaksi**, jadi jumlah semua porsi selalu sama dengan total.
- "TUBITAK / TECHNOFEST" adalah satu tim.

## Kas dan anggaran

- **Saldo kas** = saldo awal + pemasukan terverifikasi − pembayaran terkonfirmasi.
- **Saldo tersedia** = saldo kas − tagihan yang sudah disetujui tapi belum dibayar.
- **Anggaran** adalah batas rencana per tim. Mengubahnya tidak mengubah kas.
- Pemasukan baru dihitung setelah diverifikasi terhadap mutasi bank. Kalau uangnya sudah terlihat di rekening saat dicatat, centang pilihannya supaya langsung terverifikasi.
- **Isi semua** di Anggaran per tim mengisi seluruh tim sekaligus dengan satu alasan.
- **Unduh laporan kas** menghasilkan Excel untuk serah terima: ringkasan, buku kas dengan saldo berjalan, pemasukan, dan anggaran.
- Beranda memperkirakan kapan anggaran tiap tim habis dari pembayaran 60 hari terakhir. Perkiraan baru muncul setelah tim itu punya minimal 3 pembayaran dalam rentang 4 minggu, dan tidak mengubah angka apa pun.

Contoh: saldo awal 1.000.000, masuk 200.000, langsung 150.000, disetujui 100.000. Kas 1.050.000, tersedia 950.000. Setelah reimburse dibayar, keduanya 950.000.

## Notifikasi HP

| Siapa | Dikabari saat |
| --- | --- |
| Yang berhak meninjau (awal: B2) | Ada pengajuan atau revisi masuk |
| Yang berhak membayar (awal: B1) | Pengajuan disetujui dan siap dibayar |
| Yang berhak rekonsiliasi (awal: B2) | Catatan pembayaran perlu dicek ulang |
| Anggota | Pengajuannya disetujui, perlu diperbaiki, tidak disetujui, atau dibayar |

- Nyalakan di setiap HP atau laptop yang dipakai. Tindakan sendiri tidak memunculkan notifikasi untuk diri sendiri.
- **iPhone:** buka web di Safari, tekan Bagikan, pilih Tambah ke Layar Utama, buka dari ikonnya, masuk lagi, baru nyalakan.
- Isinya kode, nama, kebutuhan, dan nominal, karena bisa terbaca di layar kunci. Nomor rekening dan catatan tidak ikut.
- Notifikasi bisa terlambat atau hilang kalau HP mati lama. Beranda tetap jadi patokan antrean.
- Keluar dari akun melepas perangkat itu.

## Baca foto nota

Muncul hanya bila sudah diaktifkan di server.

- Anggota menekan **Baca nota** setelah mengunggah foto. Barang, jumlah, dan harganya terisi, lalu anggota memeriksa dan membetulkannya. Yang dikirim tetap isian anggota.
- Di detail transaksi, kotak **Beda dengan foto nota** muncul bila total atau tanggalnya tidak sama. Kalau anggota belum membacakannya, peninjau bisa menekan **Cocokkan dengan foto nota**.
- Hasil bacaan bisa salah, apalagi untuk tulisan tangan. Pakai sebagai pengingat, bukan pengganti membuka notanya. PDF tidak dibaca.
- Fotonya dikirim ke layanan AI hanya saat tombolnya ditekan.

## LPJ

1. Buka **Lainnya > LPJ**, atau tekan **Buat LPJ** di halaman Kas. Pilih rentang tanggal bayar, atau kosongkan untuk satu periode.
2. Tunggu sampai semua bukti siap. Tombolnya baru aktif setelah itu.
3. Tekan **Cetak atau simpan PDF**, lalu pilih tujuan **Simpan sebagai PDF** dan kertas A4.

Isinya ringkasan kas, belanja per tim, daftar transaksi, kolom tanda tangan, dan foto nota bernomor. Angkanya dari buku kas, jadi yang belum dibayar tidak masuk. Pembayaran yang sudah dibatalkan penuh juga tidak masuk.
Bukti transfer tidak disertakan kecuali dicentang, karena memuat rekening penerima. Pakai laptop kalau buktinya ratusan.

## Kalau ada yang tidak beres

| Kejadian | Yang dilakukan |
| --- | --- |
| Transfer mungkin sudah terkirim, tapi ragu | **Jangan transfer lagi.** Cek mutasi bank, lalu catat buktinya. Tanpa nomor referensi, catatan masuk Perlu Rekonsiliasi |
| Nominal, tanggal, atau referensi tidak cocok | B2 membuka Pengajuan > Rekonsiliasi, lalu memilih Terima atau Batalkan catatan dengan alasan |
| Salah catat setelah Dibayar | B2 memilih Buat jurnal pembalik. Catatan lama tidak dihapus |
| Bendahara lain sedang memproses | Hubungi orangnya dulu sebelum Ambil alih |
| Anggota kehilangan link status | Tekan **Kabari lewat WhatsApp** untuk mengirim ulang linknya. Kirim hanya ke nomor pemohon, karena pemegang link bisa merevisi atau membatalkan. Anggota juga bisa melihat status dengan kode dan nomor WA |
| Muncul "Nota yang sama sudah dipakai" | Buka transaksi yang disebut dan bandingkan. Persetujuan baru bisa disimpan dengan alasan |
| Muncul "Nomor rekening diganti saat revisi" | Konfirmasi ke pembeli lewat WhatsApp sebelum mentransfer |

## Mutasi bank

Unduh mutasi berformat CSV dari internet banking, impor di Mutasi bank, cek pemetaan kolom dan pratinjau, lalu konfirmasi.
Baris yang sama tidak masuk dua kali. Yang cocok persis dan hanya punya satu kandidat dicocokkan otomatis; sisanya menunggu keputusan.
Mutasi adalah bukti pembanding dan tidak pernah menambah atau mengurangi kas. PDF dan foto belum didukung.
Otomasi folder "Mutasi BANK" yang lama tidak disentuh.

## Memindahkan data ke spreadsheet

1. Buka Riwayat, pilih filter yang diperlukan, lalu tekan **Unduh Excel**.
2. Tab `Reimburse` dan `Langsung` memakai urutan kolom yang sama dengan spreadsheet 2026/2027. Kolom tambahan (kode, status, tanggal bayar, tautan bukti bayar) ada di sebelah kanan. `Barang` dan `Beban per tim` berisi rinciannya.
3. Salin barisnya ke salinan spreadsheet dulu dan cek hasil rumusnya. Cocokkan kolom Kode supaya baris yang sama tidak tersalin dua kali.

Transaksi yang ditolak atau dibatalkan tidak ikut. Nomor rekening hanya tampil empat angka terakhir. Tautan nota perlu login bendahara, atau akses Drive bila berkasnya sudah tersalin ke sana.

Google Form tetap jadi cadangan bila web tidak bisa dibuka. Satu pembelian cukup diajukan lewat salah satunya.

## Penyimpanan bukti

Foto dikecilkan otomatis sebelum disimpan, dan tulisan kecil di nota tetap terbaca. PDF tidak dikecilkan, jadi batasnya 3 MB. Pemakaian dan perkiraan sisa berkas ada di **Pengaturan > Penyimpanan bukti**. Beranda memberi peringatan mulai 80%. Mulai 95%, unggahan anggota ditolak dulu, sedangkan bendahara masih bisa mengunggah bukti transfer. Pembersihan otomatis jalan tiap malam, dan waktu terakhirnya tampil di tempat yang sama.
