# DEVELOPMENT PLAN — Dapur Mpok Di v2

## Stack

- **Vanilla JS ES Modules** + **IndexedDB** — zero build, jalan langsung di browser & WebView APK.
- Tanpa dependency eksternal; CSS custom (design system sendiri).
- Export Excel via CSV (dibuka Excel) + PDF via `window.print()` stylesheet; JSON untuk backup penuh.

## Struktur Project

```
v2/
  index.html               shell + router mount
  assets/css/app.css       design system
  assets/js/
    main.js                bootstrap, router, nav
    util.js                format rupiah/tanggal, uid, escape, date helpers
    db.js                  IndexedDB wrapper + schema + migrations
    repo.js                repository layer (query & hitung bisnis)
    state.js               app state, settings, sync status store
    sync.js                GAS adapter (push/pull, antrean, retry)
    ui.js                  toast, modal, confirm, tabel, badge, form helpers
    migrate.js             importer data lama (localStorage/file/GAS lama)
    pages/
      dashboard.js
      orders.js            list + form + detail + pembayaran
      production.js
      packages.js
      foods.js
      shopping.js          belanja + stok
      customers.js         pelanggan & perantara
      reports.js
      settings.js          GAS url, tema, migrasi, info
      backup.js            backup/restore/database tools
  assets/gas/Code.gs       Apps Script v2 (template sinkronisasi)
```

## Menu (10 halaman)

Dashboard · Pesanan · Produksi · Paket · Makanan · Belanja & Stok · Pelanggan & Perantara · Laporan Keuangan · Pengaturan · Backup & Database.

## Fase Implementasi

1. **Fondasi** — util, db schema v1, repo, ui kit, router, tema CSS.
2. **Sinkronisasi** — adapter GAS v2 + kompatibilitas baca format lama, status & antrean.
3. **Master data** — Makanan, Paket (+komposisi), Pelanggan, Perantara.
4. **Pesanan** — form (paket per grup, kustomisasi isi, diskon, pelanggan/perantara picker), list (filter tanggal/status/cari), detail + pembayaran (DP/pelunasan), status kerja/antar, duplikasi, soft delete, audit log.
5. **Produksi** — hitung kebutuhan bahan dari pesanan aktif per tanggal produksi; checklist status; progress.
6. **Belanja & Stok** — shopping list + riwayat + stok + transaksi stok.
7. **Dashboard** — kartu metrik, grafik canvas sederhana (tanpa lib), pesanan terbaru, deadline dekat.
8. **Laporan** — periode harian/mingguan/bulanan/tahunan/rentang; per paket/pelanggan/perantara; omzet vs kas; ekspor CSV/PDF.
9. **Backup & Migrasi** — export/import JSON, preview migrasi lama, info database.
10. **Verifikasi** — uji alur utama, validasi, perbaikan.

## Keputusan & Konsekuensi

- **IndexedDB instead of SQLite**: tanpa server/build; skema tetap relasional via FK logis + transaksi. Migrasi path ke SQLite dimungkinkan karena semua akses lewat `repo.js`.
- **Snapshot komponen di orderItems**: pesanan lama kebal perubahan master — konsekuensi: perubahan komposisi paket tidak retroaktif (memenuhi spec).
- **Sync last-write-wins + version per order**: sederhana & cukup untuk 1–2 perangkat; bila multi-perangkat aktif berat, perlu server authoritative (di luar scope).
- **GAS v2**: script baru di `assets/gas/Code.gs`; format lama tetap bisa dibaca saat migrasi. Sinkronisasi entitas baru (pelanggan, pembayaran, stok) hanya bekerja dengan script v2.
