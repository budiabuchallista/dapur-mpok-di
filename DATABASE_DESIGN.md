# DATABASE DESIGN — Dapur Mpok Di v2

## 1. Keputusan Teknologi

**IndexedDB (native browser API) via wrapper promise tipis — BUKAN SQLite/PostgreSQL.**

Alasan:
- Environment deployment adalah APK/WebView + file statis; tidak ada Node.js, Python, atau server yang tersedia di mesin pengembang.
- Aplikasi harus tetap *zero-build* dan *local-first*: data harus aman saat offline, tanpa instalasi server.
- IndexedDB mendukung transaksi multi-store, index, dan versioning schema (`onupgradeneeded`) — setara kebutuhan SQLite untuk skala data UKM ini (ribuan baris).
- PostgreSQL/SQLite server-side akan memerlukan hosting, kredensial, dan konektivitas — melanggar prinsip local-first dan menambah biaya/kompleksitas.
- Wrapper `db.js` (~250 baris) menyediakan API `getAll/store/get/put/delete/where` sehingga kode repository tetap bersih dan mudah diganti ke SQLite nanti bila deployment berubah.

Konsekuensi: tidak ada SQL join; relasi di-resolve di layer repository/service dengan index lookup. Semua operasi multi-entitas dibungkus `db.tx([...stores])`.

## 2. Skema (DB `dapur-mpok-di`, version 1)

Semua record punya `id` (string uid), `createdAt`, `updatedAt` (ISO), dan `deletedAt` (soft delete, null = aktif).

| Store | Key | Index | Isi |
|---|---|---|---|
| `foods` | id | name, category, active | id, name, category, unit, active, note |
| `packages` | id | name, category, active | id, name, category, price, description, color, active |
| `packageItems` | id | packageId, foodId | packageId→packages, foodId→foods, qty (porsi per paket, default 1) |
| `customers` | id | name, phone | name, phone, address, note, totalSpent (cache) |
| `brokers` | id | name, phone | name, phone, note, totalOrders (cache) |
| `orders` | id | dueDate, orderDate, customerId, brokerId, workStatus, paymentStatus | lihat §3 |
| `orderItems` | id | orderId, packageId | snapshot: packageName, unitPrice, qty, components[] (snapshot makanan) |
| `payments` | id | orderId, paidAt | orderId, amount, method(cash/transfer/lainnya), type(dp/pelunasan/refund), note, paidAt |
| `productionTasks` | id | productionDate (unique) | productionDate, status, note |
| `productionTaskItems` | id | taskId, foodId | taskId, foodId, requiredQty, preparedQty, status(belum/disiapkan/selesai) |
| `shoppingItems` | id | name, category, purchased | name, category, qty, unit, price, purchased, purchasedAt, note |
| `shoppingHistory` | id | name, purchasedAt | snapshot belanja yang sudah dibeli |
| `inventory` | id | name, category | name, category, unit, qtyOnHand, minStock |
| `inventoryTransactions` | id | inventoryId, at, type | inventoryId, type(in/out/adjust), qty, note, at, refType, refId |
| `settings` | key | — | key-value (url GAS, tema, dll) |
| `auditLogs` | id | at, entity | entity, entityId, action, detail(JSON), at |

## 3. Model Pesanan (orders)

```
orders: {
  id, orderDate, dueDate, customerId?, brokerId?,
  workStatus: 'menunggu'|'diproses'|'siap'|'selesai'|'dibatalkan',
  paymentStatus: 'belum_bayar'|'dp'|'lunas',
  deliveryStatus: 'belum_diantar'|'diantar'|'diambil_langsung',
  paidAmount, paymentMethod, discount, note,
  subtotal, total, version, createdAt, updatedAt, deletedAt
}
orderItems: { id, orderId, packageId?, packageName, unitPrice, qty, note,
              components: [{foodId, foodName, qty}] }  // snapshot — tak berubah walau master berubah
payments: { id, orderId, amount, method, type, note, paidAt }
```

Subtotal/total dihitung server-side (repository) dan disimpan; detail pesanan dan rekap membaca field yang sama → mustahil beda.

## 4. Aturan Integritas

- `packageItems.packageId/foodId` → FK logis ke packages/foods; penghapusan master memakai **soft delete / nonaktif**, bukan hard delete, agar historis pesanan aman.
- `orderItems.components` dan `packageName`/`unitPrice` adalah **snapshot** — perubahan paket/makanan tidak mengubah pesanan lama.
- `orders.paymentStatus` diturunkan dari `payments` + `paidAmount` (lunas bila paidAmount ≥ total; DP bila 0 < paidAmount < total).
- Unique: `productionTasks.productionDate`; `settings.key`.
- Index pada semua FK dan kolom filter (dueDate, workStatus, paymentStatus, category, purchased).
- Migrasi schema berversioning via `db.migrate(version, fn)`.

## 5. Sinkronisasi

- **Local-first**: semua tulis → IndexedDB lokal dulu (transaksi), lalu antre sync.
- **GAS adapter**: payload JSON snapshot penuh per entitas (bukan per-baris), endpoint sama dengan app lama tetapi script v2 (lihat `assets/gas/Code.gs`). Kompatibel-baca dengan format lama `{foods, pk, orders, shop, shopHistory, prep}`.
- **Status**: indikator idle/syncing/error/offline + antrean `pendingSync` di settings; retry exponential + manual retry.
- **Konflik**: last-write-wins per entitas dengan `updatedAt`; `version` counter per order mencegah edit balapan. Dokumentasikan keterbatasan pada DEVELOPMENT_PLAN.
- **Backup**: export seluruh DB → JSON (download) + restore dengan validasi struktur.
