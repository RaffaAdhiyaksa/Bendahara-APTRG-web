# Panduan bendahara

## Alur singkat

1. Anggota mengisi form di halaman depan dan mendapat **link status pribadi**. Perangkatnya juga mengingat pengajuan itu, jadi Cek Status langsung menampilkannya.
2. **Bendahara 2** membuka Pengajuan, memeriksa nota dan ACC kapten, lalu menyetujui, meminta revisi, atau menolak.
3. **Bendahara 1** menekan Proses pembayaran, menampilkan rekening, mentransfer lewat aplikasi bank, lalu mencatat buktinya.
4. Tekan **Kabari lewat WhatsApp** di detail transaksi. Pesan dan link statusnya sudah terisi, tinggal tekan Kirim.
5. Kas berkurang saat pembayaran terkonfirmasi. Persetujuan saja belum mengurangi kas.

Aplikasi tidak mentransfer uang. WhatsApp juga tidak terkirim otomatis: anggota tetap menekan Kirim sendiri.

## Siapa boleh apa (awal)

| Hak | B1 | B2 |
| --- | --- | --- |
| Catat transaksi | ya | ya |
| Lihat dan salin rekening, bayar, unggah bukti transfer | ya | tidak |
| Setujui, minta revisi, tolak, putuskan keterlambatan | tidak | ya |
| Rekonsiliasi, mutasi bank, jurnal pembalik | tidak | ya |
| Kas masuk, saldo awal, anggaran, pengaturan | tidak | ya |

Hak bisa diubah di Pengaturan. Aturannya dijaga di database, bukan hanya di tombol.

## Batas pengajuan 5 hari

- Dihitung per tanggal kalender WIB dari tanggal beli. Beli 10 Januari: masih tepat waktu sampai 15 Januari 23.59 WIB, terlambat mulai 16 Januari.
- Yang dipakai adalah jam server saat pengajuan **pertama** masuk. Revisi tidak mengubahnya.
- Pengajuan terlambat tetap diterima dengan alasan. Sanksi hanya ada bila bendahara memutuskannya, dan dicatat terpisah dari nominal reimburse dan kas. Aplikasi tidak punya tarif sanksi bawaan.

## Aturan split

- Satu pembelian dibebankan ke satu sampai tiga tim dan dibagi rata dalam rupiah bulat.
- Sisa rupiah diberikan ke tim pertama menurut ID tim, bukan urutan klik. Contoh Rp100.000 untuk tiga tim: Rp33.334, Rp33.333, Rp33.333.
- Pembulatan terjadi di **total transaksi**, jadi jumlah semua porsi selalu sama dengan total.
- "TUBITAK / TECHNOFEST" adalah satu tim.

## Kas dan anggaran

- **Saldo kas** = saldo awal + pemasukan terverifikasi − pembayaran terkonfirmasi.
- **Saldo tersedia** = saldo kas − tagihan yang sudah disetujui tapi belum dibayar.
- **Anggaran** adalah batas rencana per tim. Mengubahnya tidak mengubah kas.
- Pemasukan baru dihitung setelah diverifikasi terhadap mutasi bank.

Contoh: saldo awal 1.000.000, masuk 200.000, langsung 150.000, disetujui 100.000. Kas 1.050.000, tersedia 950.000. Setelah reimburse dibayar, keduanya 950.000.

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

Unduh CSV dari internet banking, impor di Mutasi bank, cek pemetaan kolom dan pratinjau, lalu konfirmasi.
Baris yang sama tidak masuk dua kali. Yang cocok persis dan hanya punya satu kandidat dicocokkan otomatis; sisanya menunggu keputusan.
Mutasi adalah bukti pembanding dan tidak pernah menambah atau mengurangi kas. PDF dan foto belum didukung.
Otomasi folder "Mutasi BANK" yang lama tidak disentuh.
