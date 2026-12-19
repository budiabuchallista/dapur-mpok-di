// db.js — IndexedDB wrapper + schema + migrasi berversioning
// Skema didokumentasikan di DATABASE_DESIGN.md
import { uid, nowIso } from './util.js';

export const STORES = [
  'foods', 'packages', 'packageItems', 'customers', 'brokers',
  'orders', 'orderItems', 'payments',
  'productionTasks', 'productionTaskItems',
  'shoppingItems', 'shoppingHistory',
  'inventory', 'inventoryTransactions',
  'settings', 'auditLogs',
];

const INDEXES = {
  foods:              { name: 'name', category: 'category', active: 'active' },
  packages:           { name: 'name', category: 'category', active: 'active' },
  packageItems:       { packageId: 'packageId', foodId: 'foodId' },
  customers:          { name: 'name', phone: 'phone' },
  brokers:            { name: 'name', phone: 'phone' },
  orders:             { dueDate: 'dueDate', orderDate: 'orderDate', customerId: 'customerId', brokerId: 'brokerId', workStatus: 'workStatus', paymentStatus: 'paymentStatus', deliveryStatus: 'deliveryStatus' },
  orderItems:         { orderId: 'orderId', packageId: 'packageId' },
  payments:           { orderId: 'orderId', paidAt: 'paidAt' },
  productionTasks:    { productionDate: 'productionDate' },
  productionTaskItems:{ taskId: 'taskId', foodId: 'foodId' },
  shoppingItems:      { name: 'name', category: 'category', purchased: 'purchased' },
  shoppingHistory:    { name: 'name', purchasedAt: 'purchasedAt' },
  inventory:          { name: 'name', category: 'category' },
  inventoryTransactions: { inventoryId: 'inventoryId', at: 'at', type: 'type' },
  settings:           {},
  auditLogs:          { at: 'at', entity: 'entity' },
};

const DB_NAME = 'dapur-mpok-di';
const DB_VERSION = 2;

let dbp = null;

function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      for (const s of STORES) {
        if (db.objectStoreNames.contains(s)) continue;
        const st = db.createObjectStore(s, { keyPath: 'id' });
        for (const idx of Object.values(INDEXES[s] || {})) {
          try { st.createIndex(idx, idx, { unique: false }); } catch (_) { }
        }
      }
      // unique index untuk settings.key & productionTasks.productionDate
      const utx = e.target.transaction;
      // pastikan index ada juga untuk store yang sudah terlanjur dibuat (upgrade)
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) continue;
        const os = utx.objectStore(s);
        for (const idx of Object.values(INDEXES[s] || {})) {
          try { os.createIndex(idx, idx, { unique: false }); } catch (_) { }
        }
      }
      try { utx.objectStore('settings').createIndex('key', 'key', { unique: true }); } catch (_) { }
      try { utx.objectStore('productionTasks').createIndex('pdate', 'productionDate', { unique: true }); } catch (_) { }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

// API dasar
export async function all(store) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
export async function get(store, id) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).get(id);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function put(store, obj) {
  const db = await openDb();
  const rec = { ...obj, id: obj.id || uid(), updatedAt: nowIso() };
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(rec);
    tx.oncomplete = () => res(rec);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
export async function putMany(store, objs) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const o of objs) os.put({ ...o, id: o.id || uid(), updatedAt: o.updatedAt || nowIso() });
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
export async function del(store, id) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
export async function clear(store) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
// query by index
export async function where(store, index, value) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).index(index).getAll(value);
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
// filter in-memory (untuk query majemuk / relasi)
export async function filter(store, fn) {
  return (await all(store)).filter(fn);
}
// Transaksi multi-store: fn menerima {storeName: objectStore}
export async function tx(storeNames, fn) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const t = db.transaction(storeNames, 'readwrite');
    const stores = {};
    for (const s of storeNames) stores[s] = t.objectStore(s);
    let out;
    try { out = fn(stores); } catch (e) { t.abort(); return rej(e); }
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
// helper request promisified di dalam tx
export const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// ---- Settings helpers ----
export async function getSetting(key, fallback = null) {
  const rows = await where('settings', 'key', key);
  return rows.length ? rows[0].value : fallback;
}
export async function setSetting(key, value) {
  const rows = await where('settings', 'key', key);
  const rec = rows[0] || { id: 'set_' + key, key };
  return put('settings', { ...rec, key, value });
}

// ---- Audit log ----
export async function audit(entity, entityId, action, detail = '') {
  try {
    await put('auditLogs', { entity, entityId, action, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  } catch (_) { }
}

// ---- Soft delete ----
export async function softDelete(store, id) {
  const rec = await get(store, id);
  if (rec) { rec.deletedAt = nowIso(); await put(store, rec); }
  return rec;
}
export const activeOnly = r => !r.deletedAt;

export { uid, nowIso };
