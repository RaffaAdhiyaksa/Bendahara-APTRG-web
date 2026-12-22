# Pemetaan Sheets

## Staging (dibuat dan ditulis aplikasi)

Kolom A selalu ID tetap. Nominal dan jumlah berupa angka, tanggal berformat `YYYY-MM-DD`, waktu dalam UTC. Jangan mengubah header.

| Tab | Kolom berurutan |
| --- | --- |
| Pengajuan | id, kode, jenis, periode, versi, pembeli, kebutuhan, tim, tanggal_beli, diajukan_utc, terlambat, total, status_tinjau, status_bayar, bank, rekening_tersamar, penerima, sumber_dana, diperbarui_utc |
| Barang | id, kode, versi, aktif, urutan, nama, jumlah, satuan, harga_satuan, subtotal, nota_drive_id |
| Alokasi | id, kode, versi, aktif, tim_id, tim, nominal |
| Pembayaran | id, kode, metode, nominal, tanggal_bayar, referensi, status, masalah, bukti_drive |
| Berkas | id, kode, jenis, nama_asli, drive_id, md5, salinan_terverifikasi |
| Pemasukan | id, periode, nominal, tanggal_masuk, sumber, referensi, status |

Rekening penuh tidak pernah ditulis ke Sheets. Versi lama barang dan alokasi tetap ada dengan `aktif = FALSE`; saring `aktif = TRUE` sebelum menjumlahkan.

## Masteran (acuan, header dibaca 22 Desember 2026)

Tidak ada kolom yang ditulis aplikasi. Kolom "Padanan" menunjukkan asal nilainya bila nanti jalur impor disetujui.

| Tab dan kolom | Header | Padanan di staging | Catatan |
| --- | --- | --- | --- |
| Reimburse A | Cap waktu | Pengajuan.diajukan_utc | Ubah ke WIB |
| Reimburse B | Nama Pembeli | Pengajuan.pembeli | |
| Reimburse C | Kebutuhan / Tim Lomba | Pengajuan.tim | Kebutuhan bebas ada di `kebutuhan`; form lama menggabungkannya |
| Reimburse D | Tanggal Pembelian | Pengajuan.tanggal_beli | |
| Reimburse E | Nama Barang & Jumlah barang | Barang.nama, jumlah, satuan | Digabung menjadi satu teks |
| Reimburse F | Nominal Harga (Rp) | Pengajuan.total | |
| Reimburse G | BUKTI NOTA YANG BAIK DAN BENAR | tidak ada | Diduga gambar panduan di form. Konfirmasi ke pemilik |
| Reimburse H | Rekening Tujuan | Pengajuan.bank, penerima | Rekening penuh hanya ada di aplikasi |
| Reimburse I | BUKTI NOTA | Berkas (NOTA).drive_id | |
| Reimburse J | INVOICE | Berkas (INVOICE).drive_id | |
| Salinan dari Langsung A sampai F | sama dengan Reimburse A sampai F | sama | Hanya jenis LANGSUNG |
| Salinan dari Langsung G, H | BUKTI NOTA YANG BAIK DAN BENAR, BUKTI NOTA | tidak ada, Berkas (NOTA).drive_id | Namanya "Salinan", jadi sumber aslinya perlu dikonfirmasi |
| PEMBAYARAN_LANGSUNG_MIRROR A:H | salinan pembelian langsung | tidak dipetakan | Jangan diimpor: akan terhitung dua kali |
| DASHBOARD_PEMBAYARAN_B1 A sampai G | KODE, SUMBER, TANGGAL, NAMA PEMBELI, TIM / DIVISI, NOMINAL, REKENING TUJUAN | Pengajuan | Hasil rumus. Jangan ditimpa |
| DASHBOARD_PEMBAYARAN_B1 H | STATUS BAYAR | Pengajuan.status_bayar | Rumus lama hanya mengecek kode |
| DASHBOARD_PEMBAYARAN_B1 I, J | AKSI B1 (UPLOAD TF), KETERANGAN | tidak ada | Tautan form resmi, dipakai lagi oleh mode form B1 |
| Form_Bendahara1 A | Cap waktu | dibaca | Kunci anti-ganda bersama kode |
| Form_Bendahara1 B | Kode Pengajuan | dibaca | Dicocokkan dengan Pengajuan.kode |
| Form_Bendahara1 C | Nama Pembeli | dibaca | Dibandingkan dengan pembeli |
| Form_Bendahara1 D | Nominal Ditransfer (Rp) | dibaca | Dibandingkan dengan total |
| Form_Bendahara1 E | Tanggal Transfer | dibaca | |
| Form_Bendahara1 F | BUKTIKAN SUDAH TF | dibaca | Tautan bukti, wajib ada |
| Form_Bendahara1 G | Catatan Transfer (Opsional) | dibaca | |
| BEBAN_SPLIT_MASTER A sampai F | KODE, SUMBER, TIM_SPLIT, NOMINAL_SPLIT, STATUS_BAYAR, TIM_ASLI | Alokasi | Hasil perhitungan lama. Hanya untuk dibandingkan |
| MASTER_BENDAHARA | saldo, pagu, dan realisasi per tim | tidak dipetakan | Rumus. Tidak pernah ditulis |

Kode aplikasi berbentuk `RB-2627-0001` dan `PL-2627-0001`, sehingga tidak bertabrakan dengan kode lama.
