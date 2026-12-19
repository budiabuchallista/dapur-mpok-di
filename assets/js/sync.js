// sync.js — adapter sinkronisasi Google Apps Script (local-first, antrean, retry)
import * as db from './db.js';
import { state, setSync, setSetting, getSetting, emit } from './state.js';
import { nowIso, hhmm } from './util.js';

const SYNCED_STORES = [
  'foods', 'packages', 'packageItems', 'customers', 'brokers',
  'orders', 'orderItems', 'payments',
  'productionTasks', 'productionTaskItems',
  'shoppingItems', 'shoppingHistory',
  'inventory', 'inventoryTransactions', 'settings',
];
// auditLogs tidak ikut sinkron (tetap lokal per perangkat)

let pushTimer = null;
let pushing = false;
let pulling = false;
let pushChain = Promise.resolve();

export const DEF_URL = 'https://script.google.com/macros/s/AKfycbxhRa52DBYtmmb_X7C2gUnwGP8tt1KiVkFWwX2YOyAyXHu6xPa25F_TkwVnn3NPdZ5OLA/exec';

export async function gasUrl() {
  return (await getSetting('gasUrl', '')) || DEF_URL;
}

// ---------- snapshot ----------
export async function exportSnapshot() {
  const data = {};
  for (const s of SYNCED_STORES) data[s] = await db.all(s);
  return { version: 2, app: 'dapur-mpok-di', exportedAt: nowIso(), data };
}

// Impor snapshot v2 — replace seluruh store (pull) atau merge/upsert (migrasi)
export async function importSnapshotV2(snap, { merge = false } = {}) {
  if (!snap || snap.version !== 2 || !snap.data) throw new Error('Format backup tidak dikenal (bukan v2)');
  const stores = Object.keys(snap.data).filter(s => SYNCED_STORES.includes(s) || s === 'auditLogs');
  if (merge) {
    // mode merge: hanya tambah record yang belum ada — tidak menimpa data lokal lebih baru
    for (const s of stores) {
      const existing = new Set((await db.all(s)).map(r => r.id));
      const recs = (snap.data[s] || [])
        .filter(r => r.id && !existing.has(r.id))
        .map(r => ({ ...r, updatedAt: r.updatedAt || nowIso() }));
      if (recs.length) await db.putMany(s, recs);
    }
  } else {
    await db.tx(stores, txs => {
      for (const s of stores) {
        txs[s].clear();
        for (const rec of snap.data[s] || []) {
          txs[s].put({ ...rec, id: rec.id || ('imp_' + Math.random().toString(36).slice(2)), updatedAt: rec.updatedAt || nowIso() });
        }
      }
    });
  }
  await setSetting('lastImportAt', nowIso());
  emit('dataChanged');
}

// ---------- konversi format LAMA (app v1 / spreadsheet lama) -> v2 ----------
// dinormalisasi longgar; detail pemetaan ada di migrate.js — di sini cukup untuk pull remote lama
export async function legacyToV2(S) {
  const out = { foods: [], packages: [], packageItems: [], customers: [], brokers: [], orders: [], orderItems: [], payments: [], productionTasks: [], productionTaskItems: [], shoppingItems: [], shoppingHistory: [], inventory: [], inventoryTransactions: [], settings: [] };
  const { uid } = await import('./util.js');
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36); };
  const foodIdMap = {}, pkgIdMap = {}, custMap = {}, brkMap = {};
  const detId = (prefix, ...parts) => prefix + '_' + hash(parts.join('|'));

  (S.foods || []).forEach(f => {
    const id = f.id || detId('f', f.name); foodIdMap[f.id || f.name] = id;
    out.foods.push({ id, name: f.name || '', category: '', unit: 'pcs', active: true });
  });
  (S.pk || []).forEach(p => {
    const id = p.id || detId('p', p.name); pkgIdMap[p.name] = id; // nama dipakai sebagai kunci relasi lama
    out.packages.push({ id, name: p.name || '', category: p.group || '', price: Math.max(0, +p.price || 0), color: p.color || '#1f8a5b', active: true });
    (p.items || []).forEach((fid, i) => {
      const realFid = foodIdMap[fid] || fid;
      out.packageItems.push({ id: detId('pi', id, realFid, i), packageId: id, foodId: realFid, qty: 1 });
    });
  });
  const findOrMake = (map, name, isBroker) => {
    name = (name || '').trim(); if (!name) return null;
    if (!map[name]) { const id = detId(isBroker ? 'b' : 'c', name); map[name] = id; out[isBroker ? 'brokers' : 'customers'].push({ id, name, phone: '', note: '' }); }
    return map[name];
  };
  (S.orders || []).forEach(o => {
    const custId = findOrMake(custMap, o.cust, false);
    const brkId = findOrMake(brkMap, o.broker, true);
    const oid = o.id || detId('o', o.date, o.due, o.cust, o.broker, o.total, (o.lines || []).length);
    const total = Math.max(0, +o.total || 0);
    const paid = o.pd ? total : 0;
    out.orders.push({
      id: oid, orderDate: o.date || '', dueDate: o.due || o.date || '',
      customerId: custId, brokerId: brkId,
      legacyCustomerName: o.cust || '', legacyBrokerName: o.broker || '',
      note: o.note || '', workStatus: o.workDone ? 'selesai' : 'menunggu',
      paymentStatus: o.pd ? 'lunas' : 'belum_bayar',
      deliveryStatus: o.dl ? 'diantar' : 'belum_diantar',
      paymentMethod: o.paymentType === 'transfer' ? 'transfer' : 'cash',
      paidAmount: paid, discount: 0, subtotal: total, total, version: 1,
    });
    if (o.pd && total > 0) out.payments.push({ id: detId('pay', oid), orderId: oid, amount: total, method: o.paymentType === 'transfer' ? 'transfer' : 'cash', type: 'pelunasan', note: 'Migrasi', paidAt: nowIso() });
    (o.lines || []).forEach((l, li) => {
      const pkgId = pkgIdMap[l.n] || null;
      out.orderItems.push({
        id: detId('oi', oid, li),
        orderId: oid, packageId: pkgId, packageName: l.n || '',
        unitPrice: Math.max(0, +l.p || 0), qty: Math.max(0, +l.q || 0),
        note: '', components: Array.isArray(l.items) ? l.items.map(fid => ({ foodId: foodIdMap[fid] || fid, foodName: '', qty: 1 })) : [],
      });
    });
  });
  (S.shop || []).forEach((x, i) => out.shoppingItems.push({ id: x.id || detId('s', x.name, i), name: x.name || '', category: '', qty: +x.qty || 1, unit: x.unit || '', price: Math.max(0, +x.price || 0), purchased: !!x.done, purchasedAt: x.done ? nowIso() : null, note: '' }));
  (S.shopHistory || []).forEach((x, i) => out.shoppingHistory.push({ id: x.id || detId('h', x.name, i), sourceId: x.sourceId || '', name: x.name || '', category: '', qty: +x.qty || 1, unit: x.unit || '', price: Math.max(0, +x.price || 0), purchasedAt: x.purchasedAt || nowIso() }));
  // prep lama -> productionTasks/Items
  const prep = S.prep || {};
  for (const [date, foods] of Object.entries(prep)) {
    const tid = detId('pt', date);
    out.productionTasks.push({ id: tid, productionDate: date, status: 'belum', note: 'Migrasi' });
    for (const [fid, v] of Object.entries(foods || {})) {
      const s1 = v && typeof v === 'object' ? !!v.s1 : !!v;
      const s2 = v && typeof v === 'object' ? !!v.s2 : false;
      out.productionTaskItems.push({ id: detId('pti', tid, fid), taskId: tid, foodId: foodIdMap[fid] || fid, foodName: '', requiredQty: 0, preparedQty: 0, status: s2 ? 'selesai' : s1 ? 'disiapkan' : 'belum' });
    }
  }
  if (S.set && S.set.url) out.settings.push({ key: 'gasUrl', value: S.set.url });
  return { version: 2, app: 'dapur-mpok-di', exportedAt: nowIso(), migratedFrom: 'legacy', data: out };
}

// ---------- Format LAMA (kompatibel Apps Script lama) ----------
// Store v2 yang "dimiliki" format lama — saat pull legacy, hanya ini yang ditimpa.
// Store lain (customers, brokers, payments, inventory, dll) tetap lokal.
const LEGACY_OWNED = ['foods', 'packages', 'packageItems', 'orders', 'orderItems', 'shoppingItems', 'shoppingHistory', 'productionTasks', 'productionTaskItems'];

// Konversi snapshot v2 -> payload format lama {foods, pk, orders, shop, shopHistory, prep}
export async function buildLegacyPayload() {
  const [foods, pkgs, pkgItems, orders, orderItems, shop, shopHist, tasks, taskItems, customers, brokers] = await Promise.all([
    db.all('foods'), db.all('packages'), db.all('packageItems'), db.all('orders'), db.all('orderItems'),
    db.all('shoppingItems'), db.all('shoppingHistory'), db.all('productionTasks'), db.all('productionTaskItems'),
    db.all('customers'), db.all('brokers'),
  ]);
  const custMap = new Map(customers.map(c => [c.id, c.name]));
  const brkMap = new Map(brokers.map(b => [b.id, b.name]));
  const pkgFoodMap = {};
  pkgItems.forEach(i => { (pkgFoodMap[i.packageId] = pkgFoodMap[i.packageId] || []).push(i.foodId); });
  const itemsByOrder = {};
  orderItems.forEach(i => { (itemsByOrder[i.orderId] = itemsByOrder[i.orderId] || []).push(i); });

  const legacyOrders = orders
    .filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan')
    .map(o => {
      const lines = (itemsByOrder[o.id] || []).map(it => {
        const line = { n: it.packageName || '', p: Math.max(0, +it.unitPrice || 0), q: Math.max(0, +it.qty || 0) };
        if (it.componentsOverride && Array.isArray(it.components) && it.components.length) {
          line.items = it.components.map(c => c.foodId).filter(Boolean);
        }
        return line;
      });
      return {
        id: o.id,
        date: o.orderDate || '',
        due: o.dueDate || '',
        broker: o.legacyBrokerName || brkMap.get(o.brokerId) || '',
        cust: o.legacyCustomerName || custMap.get(o.customerId) || '',
        note: o.note || '',
        lines,
        total: Math.max(0, +o.total || 0),
        dl: o.deliveryStatus !== 'belum_diantar',
        pd: o.paymentStatus === 'lunas',
        paymentType: o.paymentMethod === 'transfer' ? 'transfer' : 'cash',
      };
    });

  const prep = {};
  const itemsByTask = {};
  taskItems.forEach(i => { (itemsByTask[i.taskId] = itemsByTask[i.taskId] || []).push(i); });
  tasks.forEach(t => {
    if (!t.productionDate) return;
    prep[t.productionDate] = prep[t.productionDate] || {};
    (itemsByTask[t.id] || []).forEach(i => {
      if (i.status && i.status !== 'belum') prep[t.productionDate][i.foodId] = { s1: true, s2: i.status === 'selesai' };
    });
  });

  return {
    foods: foods.filter(f => !f.deletedAt).map(f => ({ id: f.id, name: f.name || '' })),
    pk: pkgs.filter(p => !p.deletedAt && p.active !== false).map(p => ({
      id: p.id, name: p.name || '', price: Math.max(0, +p.price || 0),
      color: p.color || '', group: p.category || '', items: pkgFoodMap[p.id] || [],
    })),
    orders: legacyOrders,
    shop: shop.filter(s => !s.deletedAt).map(s => ({ id: s.id, name: s.name || '', qty: +s.qty || 1, unit: s.unit || '', price: Math.max(0, +s.price || 0), done: !!s.purchased })),
    shopHistory: shopHist.filter(h => !h.deletedAt).map(h => ({ id: h.id, sourceId: h.sourceId || '', name: h.name || '', qty: +h.qty || 1, unit: h.unit || '', price: Math.max(0, +h.price || 0), purchasedAt: h.purchasedAt || '' })),
    prep,
  };
}

// Impor hasil konversi legacy -> hanya store yang "dimiliki" format lama.
// Field yang tidak bisa direpresentasikan format lama (workStatus, paidAmount)
// dipertahankan dari data lokal untuk order dengan id yang sama.
async function importLegacyOwned(snap) {
  // simpan state lokal yang tidak ada di format lama
  const localOrders = await db.all('orders');
  const keep = {};
  localOrders.forEach(o => { keep[o.id] = { workStatus: o.workStatus, paidAmount: o.paidAmount, paymentStatus: o.paymentStatus }; });

  await db.tx(LEGACY_OWNED, stores => {
    for (const s of LEGACY_OWNED) {
      stores[s].clear();
      for (const rec of snap.data[s] || []) {
        stores[s].put({ ...rec, id: rec.id || ('imp_' + Math.random().toString(36).slice(2)), updatedAt: rec.updatedAt || nowIso() });
      }
    }
  });
  for (const [id, k] of Object.entries(keep)) {
    const o = await db.get('orders', id);
    if (o) {
      o.workStatus = k.workStatus || o.workStatus;
      o.paidAmount = k.paidAmount ?? o.paidAmount;
      // format lama hanya tahu lunas/belum — pertahankan status lokal yang lebih detail (DP)
      if (o.paymentStatus !== 'lunas' && k.paymentStatus && k.paymentStatus !== 'belum_bayar') o.paymentStatus = k.paymentStatus;
      o.updatedAt = nowIso();
      await db.put('orders', o);
    }
  }
  await setSetting('lastImportAt', nowIso());
  emit('dataChanged');
}

// Deteksi format remote: 'v2' | 'legacy' | null
async function detectRemoteFormat(url) {
  const d = await httpGetJson(url);
  if (d && d.version === 2 && d.data) return 'v2';
  if (d && (Array.isArray(d.pk) || Array.isArray(d.orders))) return 'legacy';
  return null;
}

// ---------- HTTP ----------
async function httpGetJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text();
    let d; try { d = JSON.parse(text); } catch (_) { throw new Error('Respons bukan JSON valid'); }
    if (d && d.error) throw new Error(d.message || 'Error dari server');
    return d;
  } finally { clearTimeout(t); }
}
async function httpPostJson(url, payload) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(url, {
      method: 'POST', signal: ctl.signal, cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const text = await r.text();
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!/ok/i.test(text)) throw new Error('Respons server tidak sesuai');
    return true;
  } finally { clearTimeout(t); }
}

// ---------- Firebase Realtime Database (REST, tanpa SDK) ----------
// Konfigurasi default project Firebase (apiKey memang dirancang publik untuk web app)
export const FB_DEFAULTS = {
  apiKey: 'AIzaSyC2kWGKdByegCuoUoH6fzuHQYhd5S_kR0Y',
  dbUrl: 'https://dapurmd-4f4a4-default-rtdb.asia-southeast1.firebasedatabase.app',
};
export async function fbConfig() {
  return {
    apiKey: (await getSetting('fbApiKey', '')) || FB_DEFAULTS.apiKey,
    dbUrl: ((await getSetting('fbDbUrl', '')) || FB_DEFAULTS.dbUrl).replace(/\/+$/, ''),
  };
}
export async function syncProvider() {
  const explicit = await getSetting('syncProvider', 'auto');
  if (explicit === 'firebase' || explicit === 'gas') return explicit;
  const cfg = await fbConfig();
  return cfg.dbUrl ? 'firebase' : 'gas';
}

let fbToken = null; // {idToken, refreshToken, expiresAt}
async function fbAuth(cfg) {
  if (!cfg.apiKey) return '';
  const saved = await getSetting('fbAuth', null);
  fbToken = saved && saved.refreshToken ? saved : fbToken;
  const fresh = fbToken && fbToken.expiresAt > Date.now() + 60000;
  if (fresh) return fbToken.idToken;
  try {
    // anonymous sign-in
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    });
    const d = await r.json();
    if (!d.idToken) throw new Error(d.error?.message || 'gagal auth');
    fbToken = { idToken: d.idToken, refreshToken: d.refreshToken, expiresAt: Date.now() + 3600e3 };
    await setSetting('fbAuth', fbToken);
    return fbToken.idToken;
  } catch (e) {
    // anonymous provider nonaktif / offline -> coba tanpa auth
    return '';
  }
}
async function fbRefresh(cfg) {
  if (!fbToken?.refreshToken) return false;
  try {
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${cfg.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(fbToken.refreshToken)}`,
    });
    const d = await r.json();
    if (!d.id_token) return false;
    fbToken = { idToken: d.id_token, refreshToken: d.refresh_token || fbToken.refreshToken, expiresAt: Date.now() + 3600e3 };
    await setSetting('fbAuth', fbToken);
    return true;
  } catch (_) { return false; }
}
async function fbRequest(cfg, method, path, body) {
  let token = await fbAuth(cfg);
  const url = (p, t) => `${cfg.dbUrl}${p}.json${t ? '?auth=' + encodeURIComponent(t) : ''}`;
  const opts = b => ({ method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
  let r = await fetch(url(path, token), opts(body));
  if (r.status === 401 && token) { // token kedaluwarsa -> refresh sekali
    if (await fbRefresh(cfg)) { token = fbToken.idToken; r = await fetch(url(path, token), opts(body)); }
  }
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('HTTP ' + r.status + (t ? ' — ' + t.slice(0, 120) : ''));
  }
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
const FB_PATH = '/dmdi';
async function fbPush() {
  const cfg = await fbConfig();
  if (!cfg.dbUrl) throw new Error('URL Firebase belum diatur');
  const snap = await exportSnapshot();
  await fbRequest(cfg, 'PUT', FB_PATH, snap);
}
async function fbPull() {
  const cfg = await fbConfig();
  if (!cfg.dbUrl) throw new Error('URL Firebase belum diatur');
  const d = await fbRequest(cfg, 'GET', FB_PATH);
  if (!d || !d.data) throw new Error('Data Firebase kosong/belum ada');
  return d;
}

// ---------- Pull ----------
export async function pullRemote({ force = false } = {}) {
  if (pulling) return false;
  const provider = await syncProvider();
  const url = provider === 'firebase' ? (await fbConfig()).dbUrl : await gasUrl();
  if (!url) { setSync({ status: 'off', message: provider === 'firebase' ? 'URL Firebase belum diatur' : 'URL Spreadsheet belum diatur' }); return false; }
  if (navigator.onLine === false) { setSync({ status: 'err', message: 'Tidak ada internet' }); return false; }
  if (!force && state.sync.pending) { setSync({ status: 'busy', message: 'Ada perubahan lokal belum terkirim' }); return false; }
  pulling = true;
  setSync({ status: 'busy', message: 'Mengambil data…' });
  try {
    if (provider === 'firebase') {
      const snap = await fbPull();
      await importSnapshotV2(snap);
      await setSetting('lastSyncAt', nowIso());
      setSync({ status: 'ok', message: 'Tersinkron ' + hhmm(), pending: false });
      return true;
    } else {
      const d = await httpGetJson(url);
      if (d && d.version === 2 && d.data) {
        await setSetting('syncFormat', 'v2');
        await importSnapshotV2(d);
      } else if (d && (Array.isArray(d.pk) || Array.isArray(d.orders))) {
        // format lama -> konversi
        const snap = await legacyToV2(d);
        await setSetting('syncFormat', 'legacy');
        setSync({ status: 'busy', message: 'Mengonversi data lama…' });
        await importLegacyOwned(snap);
      } else throw new Error('Format data remote tidak dikenal');
      await setSetting('lastSyncAt', nowIso());
      await setSetting('gasUrl', url);
      setSync({ status: 'ok', message: 'Tersinkron ' + hhmm(), pending: false });
      return true;
    }
  } catch (e) {
    setSync({ status: 'err', message: 'Gagal menarik: ' + (e.message || 'periksa koneksi') });
    return false;
  } finally { pulling = false; }
}

// ---------- Push ----------
export function markDirty() {
  state.sync.pending = true;
  setSync({ status: 'busy', message: 'Perubahan belum tersinkron', pending: true });
  schedulePush();
}
export function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; pushNow(); }, 900);
}
export async function pushNow() {
  const task = pushChain.catch(() => false).then(async () => {
    const provider = await syncProvider();
    const url = provider === 'firebase' ? (await fbConfig()).dbUrl : await gasUrl();
    const label = provider === 'firebase' ? 'Firebase' : 'Spreadsheet';
    if (!url) { setSync({ status: 'off', message: provider === 'firebase' ? 'URL Firebase belum diatur' : 'URL Spreadsheet belum diatur' }); return false; }
    if (navigator.onLine === false) { setSync({ status: 'err', message: 'Offline — menunggu koneksi' }); return false; }
    if (pushing) return false;
    pushing = true;
    setSync({ status: 'busy', message: 'Menyimpan ke ' + label + '…' });
    try {
      if (provider === 'firebase') {
        await fbPush();
      } else {
        // tentukan format sinkronisasi: pakai setting, atau deteksi dari remote
        let fmt = await getSetting('syncFormat', null);
        if (!fmt) {
          try { fmt = await detectRemoteFormat(url); } catch (_) { fmt = null; }
          fmt = fmt || 'legacy'; // default kompatibel dengan script lama
          await setSetting('syncFormat', fmt);
        }
        if (fmt === 'v2') {
          const snap = await exportSnapshot();
          await httpPostJson(url, { data: snap.data, meta: { version: 2, exportedAt: snap.exportedAt } });
        } else {
          const legacy = await buildLegacyPayload();
          await httpPostJson(url, { data: legacy });
        }
      }
      state.sync.pending = false;
      await setSetting('lastSyncAt', nowIso());
      setSync({ status: 'ok', message: 'Tersimpan ' + hhmm(), pending: false });
      return true;
    } catch (e) {
      setSync({ status: 'err', message: 'Gagal menyimpan: ' + (e.message || 'tidak tersambung') });
      return false;
    } finally { pushing = false; }
  });
  pushChain = task;
  return task;
}

// ---------- loop ----------
export async function ping() {
  const provider = await syncProvider();
  const url = provider === 'firebase' ? (await fbConfig()).dbUrl : await gasUrl();
  if (!url) return setSync({ status: 'off', message: 'URL sinkronisasi belum diatur' });
  if (navigator.onLine === false) return setSync({ status: 'err', message: 'Tidak ada internet' });
  try {
    if (provider === 'firebase') {
      const cfg = await fbConfig();
      const token = await fbAuth(cfg);
      const probe = await fetch(`${cfg.dbUrl}${FB_PATH}.json?shallow=true${token ? '&auth=' + encodeURIComponent(token) : ''}`, { cache: 'no-store' });
      if (!probe.ok) throw new Error('HTTP ' + probe.status);
    } else {
      await fetch(url, { method: 'HEAD', cache: 'no-store' });
    }
  } catch (_) { }
  setSync(state.sync.pending ? { status: 'busy', message: 'Ada perubahan belum tersinkron' } : { status: 'ok', message: 'Terhubung' });
}

// Tes koneksi read-only ke provider aktif — return {ok, msg}
export async function testConnection() {
  const provider = await syncProvider();
  const url = provider === 'firebase' ? (await fbConfig()).dbUrl : await gasUrl();
  if (!url) return { ok: false, msg: provider === 'firebase' ? 'URL Firebase belum diisi' : 'URL Spreadsheet belum diatur' };
  if (navigator.onLine === false) return { ok: false, msg: 'Tidak ada internet' };
  try {
    if (provider === 'firebase') {
      const cfg = await fbConfig();
      const token = await fbAuth(cfg);
      const r = await fetch(`${cfg.dbUrl}${FB_PATH}.json?shallow=true${token ? '&auth=' + encodeURIComponent(token) : ''}`, { cache: 'no-store' });
      if (r.status === 401 || r.status === 403) return { ok: false, msg: 'Tersambung tapi ditolak — periksa Rules database (Anonymous/auth).' };
      if (!r.ok) return { ok: false, msg: 'HTTP ' + r.status };
      return { ok: true, msg: 'Firebase terhubung (' + provider + ')' };
    }
    const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    return r.ok ? { ok: true, msg: 'Spreadsheet merespons' } : { ok: false, msg: 'HTTP ' + r.status };
  } catch (e) {
    return { ok: false, msg: 'Gagal terhubung: ' + (e.message || 'periksa URL/koneksi') };
  }
}

export function startSyncLoop() {
  setInterval(() => { if (!document.hidden) ping(); }, 60000);
  setInterval(() => { if (!document.hidden && !state.sync.pending) pullRemote(); }, 45000);
  window.addEventListener('online', () => { ping(); if (state.sync.pending) pushNow(); });
  window.addEventListener('offline', () => setSync({ status: 'err', message: 'Tidak ada internet' }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !state.sync.pending) pullRemote(); });
}
