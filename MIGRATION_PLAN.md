# MIGRATION PLAN — Data Lama → v2

## Sumber Data Lama

1. `localStorage['dmdi_v1']` → objek `S` (format lama, lihat AUDIT.md §2).
2. Google Spreadsheet lama via endpoint Apps Script (format `{foods, pk, orders, shop, shopHistory, prep}` atau sheet ternormalisasi lama).
3. File backup JSON hasil export lama (struktur sama dengan `S`).

## Prinsip

- **Non-destruktif**: data lama tidak pernah dihapus. `localStorage['dmdi_v1']` tetap utuh setelah migrasi; app lama (`index.html` root) tetap berfungsi.
- **Preview dulu**: halaman Backup & Database menampilkan ringkasan jumlah data yang akan diimpor sebelum konfirmasi.
- **Idempotent**: setiap record lama mendapat `legacyId`; re-run migrasi melewati record yang sudah ada (tidak duplikat).
- **Validasi**: record cacat (nama kosong, harga negatif) tetap diimpor dengan nilai aman + dicatat di log migrasi.

## Pemetaan

| Lama | Baru |
|---|---|
| `foods[{id,name}]` | `foods` (+category='', unit='pcs', active=true) |
| `pk[{id,name,price,color,group,items}]` | `packages` (+category=group) + `packageItems` per foodId (qty=1) |
| `orders[]` | `orders` + `orderItems` per `lines[]` |
| `order.broker`/`cust` (teks) | lookup/buat `brokers`/`customers` berdasarkan nama; simpan `legacyBrokerName`/`legacyCustomerName` di orders sebagai fallback |
| `order.lines[].n` (nama paket) | `orderItems.packageName` snapshot + `packageId` bila nama masih cocok dengan paket aktif |
| `order.lines[].p/q/items` | `orderItems.unitPrice/qty/components` (items→components snapshot) |
| `order.dl` | `deliveryStatus`: true→'diantar', false→'belum_diantar' |
| `order.pd` | `paymentStatus`: true→'lunas' + insert `payments` (type pelunasan, amount=total, method=paymentType) |
| `order.workDone` | `workStatus`: true→'selesai', false→'menunggu' |
| `order.paymentType` | `paymentMethod` default + payments.method |
| `order.total` | `orders.total` (diverifikasi = Σ line.p×q; selisih → catatan audit) |
| `shop[]` | `shoppingItems` (purchased=done) |
| `shopHistory[]` | `shoppingHistory` |
| `prep{date:{foodId:{s1,s2}}}` | `productionTasks` per tanggal + `productionTaskItems` (s1→'disiapkan', s2→'selesai') |
| `set.url/theme` | `settings` |

## Langkah Migrasi (di UI Backup & Database)

1. Deteksi sumber: localStorage `dmdi_v1`, file JSON upload, atau tarik dari Spreadsheet lama.
2. Tampilkan **preview**: jumlah per entitas, contoh 5 record, daftar peringatan.
3. Pengguna konfirmasi → impor dalam transaksi per entitas; hasil ditampilkan (sukses/gagal per baris).
4. Setelah sukses: tombol "Tandai migrasi selesai" mengubah flag `settings.migrationDone`; data lama tetap ada.
5. Opsi "Pulihkan dari backup v2" untuk file JSON hasil export baru.

## Rollback

- DB v2 tersimpan di IndexedDB `dapur-mpok-di` — hapus database via Pengaturan untuk kembali ke keadaan bersih; app lama tidak terpengaruh.
- Export JSON v2 bersifat portabel; restore memvalidasi versi schema sebelum impor.
