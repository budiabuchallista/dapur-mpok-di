# AUDIT — Dapur Mpok Di (Aplikasi Lama)

Tanggal audit: 2026-12-19
File yang diaudit: `index.html` (±2.200 baris, single-file app)

## 1. Gambaran Umum

Aplikasi manajemen operasional usaha nasi uduk & nasi kuning. Single HTML file berisi CSS (~1.400 baris), markup minimal, dan seluruh logika JavaScript (~790 baris) tanpa build step — berjalan langsung di browser/WebView.

## 2. Struktur Data Lama (localStorage key `dmdi_v1`)

Satu objek JSON `S`:

| Field | Struktur | Keterangan |
|---|---|---|
| `foods` | `[{id, name}]` | Daftar makanan/isi paket (hanya nama) |
| `pk` | `[{id, name, items:[foodId], price, color, group?}]` | Paket; `items` = array ID makanan; `group` opsional untuk pengelompokan di form pesanan |
| `orders` | `[{id, date, due, broker, cust, note, lines, total, dl, pd, workDone, paymentType}]` | `date`=tgl order, `due`=deadline/ambil, `broker`=perantara (teks bebas), `cust`=pemesan (teks bebas), `lines=[{n: NAMA paket, p: harga snapshot, q: qty, items?: [foodId override]}]`, `dl`=sudah diantar, `pd`=sudah dibayar, `workDone`=checkbox kerja, `paymentType`='cash'\|'transfer' |
| `shop` | `[{id, name, qty, unit, price, done}]` | Daftar belanja aktif |
| `shopHistory` | `[{id, sourceId, name, qty, unit, price, purchasedAt}]` | Riwayat pembelian (snapshot saat dicentang) |
| `prep` | `{deadline: {foodId: {s1,s2} \| bool}}` | Checklist produksi 2 tahap per tanggal deadline |
| `set` | `{theme:'auto', url}` | URL Web App Apps Script |

Catatan penting: relasi paket→makanan memakai ID, tetapi **relasi pesanan→paket memakai NAMA** (`line.n`), dan `line.items` menyimpan override isi per porsi. Harga `p` di-snapshot per baris — bagus untuk historis.

## 3. Fitur Lama (Wajib Dipertahankan)

1. **Dashboard/Utama** — dua mode: "Ringkasan" (per deadline: paket×qty + rincian pesanan + checkbox "Selesai dikerjakan" + status antar/bayar) dan "Rincian Paket" (checklist bahan 2 tahap per deadline, bisa reset).
2. **Pesanan baru** — tanggal order, deadline, perantara (datalist), pemesan, catatan; pilih paket per grup kategori dengan counter qty; kustomisasi isi per porsi; total otomatis.
3. **List pesanan** — filter kalender deadline + cari nama customer; grup per perantara dengan jumlah pesanan/paket dan total bayar/belum; toggle antar/bayar; tipe pembayaran cash/transfer; edit hanya jika `!dl && !pd`; hapus dengan confirm.
4. **Rekap** — per tanggal deadline / semua mendatang; total box per paket; rincian per perantara; salin teks + kirim WhatsApp.
5. **Paket & Makanan** — CRUD makanan; CRUD paket (nama, grup, warna, harga, komposisi checkbox); hapus makanan membersihkan dari semua paket.
6. **Belanja** — tambah barang (nama/qty/satuan/harga), edit inline, centang=selesai→snapshot ke riwayat, beli lagi dari riwayat, bersihkan yang sudah dibeli.
7. **Laporan** — harian/bulanan/semua berdasarkan deadline; omzet, pesanan, porsi, belum bayar, belum antar; rekap per paket & per perantara.
8. **Sinkronisasi GAS** — lihat §5.
9. **Cadangan** — export JSON unduhan.

## 4. Bug & Masalah yang Ditemukan

- Relasi pesanan↔paket lewat **nama** → rename paket merusak pesanan lama (sudah ada workaround "preserved lines" yang rapuh).
- `dTotal()` vs `orderTotal()` tidak konsisten saat edit (total bisa stale).
- Tidak ada validasi negatif pada beberapa input harga (`+this.value||0` menelan negatif → price bisa negatif).
- `delFood` menghapus makanan dari semua paket tanpa memperingatkan dampak ke pesanan.
- Sync last-write-wins penuh: satu perangkat bisa menimpa perubahan perangkat lain; tidak ada versioning/konflik.
- `prep` checklist tidak terikat ke status pesanan; pesanan batal/dihapus tetap terhitung di rekap produksi.
- Tidak ada pelanggan/perantara master, pembayaran/DP, stok, audit trail, atau status pesanan formal.
- Edit pesanan hanya bisa sebelum diantar DAN dibayar — terlalu ketat.
- Tema (`S.set.theme`) ada di data tapi tidak ada UI untuk menggantinya.

## 5. Mekanisme Sync Lama (Google Apps Script)

- Endpoint default hardcode: `AKfycbxhRa52DBYtmmb_X7C2gUnwGP8tt1KiVkFWwX2YOyAyXHu6xPa25F_TkwVnn3NPdZ5OLA`.
- `GET` → JSON `{foods, pk, orders, shop, shopHistory, prep}`; mendukung skema lama `Data!A1` JSON.
- `POST {data:{...}, rows:[...]}` → menulis 9 sheet ternormalisasi + `_Meta`; arsipkan sheet `Data` lama.
- Klien: push debounce 400ms setelah tiap `save()`; `pushNow` berantai via promise; verifikasi belanja dengan GET ulang; pull polling 10 detik (ditunda saat mengetik/hidden); indikator status via dot di header.

## 6. Daftar Fitur yang Dipertahankan di v2

Semua fitur §3 dipertahankan, ditambah: status pesanan formal, status pembayaran (Belum bayar/DP/Lunas) + pencatatan pembayaran, master pelanggan & perantara, modul produksi dengan kebutuhan bahan otomatis, stok & transaksi, laporan keuangan (omzet vs kas diterima), ekspor Excel/CSV/PDF, audit log, backup/restore, migrasi data lama dengan preview.
