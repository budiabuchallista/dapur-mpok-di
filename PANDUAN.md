# PANDUAN PENGGUNAAN — Dapur Mpok Di v2

## Menjalankan

Buka `v2/index.html` langsung di browser, atau sajikan folder proyek dengan web server statis mana pun (mis. `npx serve`, Apache, atau WebView APK). Tidak perlu instalasi atau build.

## Menu

| Menu | Fungsi |
|---|---|
| Dashboard | Ringkasan harian: pesanan, omzet, piutang, status antar/bayar/kerja, grafik 14 hari, paket terlaris, produksi terdekat |
| Pesanan | Buat/edit/hapus/duplikat pesanan; filter tanggal, status, pelanggan, perantara; pencatatan DP & pelunasan; detail + riwayat perubahan |
| Produksi | Kebutuhan bahan otomatis per tanggal deadline + checklist Belum/Disiapkan/Selesai + progress |
| Paket | Master paket: nama, kategori, harga, warna, komposisi makanan, duplikat, nonaktif |
| Makanan | Master bahan/isi paket |
| Belanja & Stok | Daftar belanja + riwayat beli + stok masuk/keluar + transaksi |
| Pelanggan | Database pelanggan & perantara + riwayat transaksi |
| Laporan | Omzet vs kas diterima vs piutang per harian/mingguan/bulanan/tahunan/rentang; ekspor CSV & PDF |
| Pengaturan | URL Google Spreadsheet, preferensi, status database |
| Backup | Export/import JSON, migrasi data lama, info database |

## Status Pesanan

- **Kerja**: Menunggu → Diproses → Siap → Selesai (atau Dibatalkan)
- **Bayar**: Belum bayar → DP → Lunas (otomatis dari total pembayaran tercatat)
- **Antar**: Belum diantar / Diantar / Diambil langsung

Ketiganya proses berbeda dan dicatat terpisah.

## Sinkronisasi Google Spreadsheet

1. Buka Google Sheets → Ekstensi → Apps Script → tempel `assets/gas/Code.gs` → simpan.
2. Deploy → Manage deployments → Edit → **New version** → Deploy (akses: **Siapa saja**).
3. Salin URL Web App → tempel di **Pengaturan**.

Data tersimpan lokal (IndexedDB) lebih dulu; sinkron berjalan otomatis dengan antrean & retry. Indikator status di sidebar: hijau = tersinkron, biru berkedip = menyimpan, merah = gagal, abu = offline/nonaktif.

**Dua pilihan backend sinkronisasi** (atur di Pengaturan):

1. **Firebase Realtime Database** (disarankan) — isi *Project API Key* dan *Database URL* dari console.firebase.google.com. Login otomatis (anonymous). Semua data tersinkron penuh antar perangkat.
2. **Google Spreadsheet (Apps Script)** — cara lama, tetap didukung sebagai cadangan. Isi URL Web App saja.

Jika keduanya diisi, Firebase dipakai. Data format spreadsheet lama tetap bisa dibaca untuk migrasi.

> Batasan format lama: pembayaran DP parsial, rincian pembayaran, master pelanggan/perantara, dan stok tidak ikut tersinkron ke Spreadsheet (tetap tersimpan lokal per perangkat). Status kerja pesanan juga tidak ada di format lama.

## Migrasi Data Lama

Buka **Backup & Database → Migrasi Data Lama**. Sistem mendeteksi `localStorage` aplikasi lama, file backup JSON lama, atau menarik langsung dari Spreadsheet lama. Selalu ada **preview jumlah data** sebelum impor. Data lama tidak pernah dihapus.

## Backup & Restore

- **Backup**: unduh JSON penuh dari menu Backup.
- **Restore**: unggah file JSON backup → konfirmasi → data diganti.
- **Reset lokal**: Zona Berbahaya (wajib backup dulu).

## Struktur Berkas

```
v2/
  index.html
  assets/css/app.css
  assets/js/        util, db (IndexedDB), repo, state, sync, ui, migrate, pages/*
  assets/gas/Code.gs   template Apps Script
```
