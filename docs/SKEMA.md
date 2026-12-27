# Skema dan keamanan

```mermaid
erDiagram
  periods ||--o{ transactions : berisi
  transactions ||--|| transaction_secrets : "rekening terenkripsi, hash token"
  transactions ||--|{ transaction_items : barang
  transactions ||--|{ transaction_allocations : beban
  teams ||--o{ transaction_allocations : menanggung
  transactions ||--|{ transaction_versions : riwayat
  transactions ||--o{ files : bukti
  upload_sessions ||--o{ files : mengunggah
  files ||--o{ transaction_items : "nota untuk"
  transactions ||--o| late_decisions : sanksi
  transactions ||--o{ payments : dibayar
  payments ||--o{ ledger_entries : jurnal
  incomes ||--o{ ledger_entries : jurnal
  ledger_entries ||--o{ ledger_allocations : "per tim"
  ledger_entries ||--o| ledger_entries : membalik
  periods ||--o{ budgets : pagu
  teams ||--o{ budgets : pagu
  bank_imports ||--|{ bank_mutations : berisi
  bank_mutations |o--o| payments : "bukti cocok"
  bank_mutations |o--o| incomes : "bukti cocok"
  profiles ||--o{ payments : mencatat
```

Tabel pendukung: `settings`, `role_permissions`, `period_counters`, `transaction_files`, `audit_log`, `outbox`, `sync_lock`, `google_connection`, `rate_limits`, `push_subscriptions`.

## Status yang terpisah

- Tinjauan: MENUNGGU, PERLU_REVISI, DISETUJUI, DITOLAK
- Pembayaran: BELUM_DIBAYAR, DIPROSES, PERLU_REKONSILIASI, DIBAYAR
- Sinkronisasi: MENUNGGU, DIKERJAKAN, SELESAI, GAGAL

## Yang dijaga

- Semua tabel memakai RLS. Peran `anon` tidak punya hak apa pun; tamu hanya lewat server. Bendahara membaca dengan sesinya sendiri dan menulis lewat fungsi SQL yang memeriksa hak.
- Total dan pembagian dihitung ulang di database. Jurnal hanya bertambah; koreksi lewat pembalik.
- Nomor rekening dienkripsi AES-256-GCM dengan `ACCOUNT_ENC_KEY`. Setiap pembukaan masuk audit.
- Token link status hanya disimpan sebagai hash dan diturunkan ulang server dari kunci idempotensi saat bendahara mengirim ulang link. Token ada di fragmen URL, jadi tidak masuk log server.
- Perangkat pemohon menyimpan `KODE.TOKEN` di cookie HttpOnly selama 180 hari. Rekening lama dipakai ulang di server; browser hanya melihat empat angka terakhir.
- Kode dan nomor WA hanya membaca status, dibatasi 10 percobaan per kode per jam. Merevisi dan membatalkan butuh link.
- Bucket bukti privat. Tautannya berlaku 60 detik dan hanya untuk bendahara yang masuk.
- Permintaan dari situs lain ditolak, halaman memakai CSP dengan nonce, dan laju masuk, lacak, kirim, serta unggah dibatasi.
- Langganan notifikasi hanya bisa dibaca server. Penerimanya dihitung dari hak akun yang masih aktif, dan server hanya mengirim ke layanan notifikasi resmi browser.
- Hasil baca nota disimpan di `files.reading`. Isinya diperlakukan sebagai data yang belum dipercaya: dirapikan, dibatasi, dan tidak pernah mengubah transaksi sendiri.
- MFA diminta untuk pembayaran, pembukaan rekening, jurnal pembalik, saldo awal, dan pengaturan bila akun memasangnya. Bisa diwajibkan untuk semua di Pengaturan.
- `src/server/payout.ts` hanya kerangka dan simulator. Tidak ada rute yang memakainya.
