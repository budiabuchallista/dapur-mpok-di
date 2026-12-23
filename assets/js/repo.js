// repo.js — repository & logika bisnis (semua akses DB lewat sini)
import * as db from './db.js';
import { uid, nowIso, today } from './util.js';

const activeOnly = db.activeOnly;
const act = rows => (rows || []).filter(activeOnly);

// ================= Makanan =================
export const foods = {
  async list() { return act(await db.all('foods')).sort((a, b) => a.name.localeCompare(b.name, 'id')); },
  async get(id) { return db.get('foods', id); },
  async save(f) {
    const rec = { category: '', unit: 'pcs', active: true, note: '', ...f, id: f.id || uid() };
    if (rec.price != null) delete rec.price;
    await db.put('foods', rec);
    await db.audit('foods', rec.id, f.id ? 'update' : 'create', rec.name);
    return rec;
  },
  async remove(id) { // nonaktif, bukan hapus — historis aman
    const f = await db.get('foods', id); if (!f) return;
    f.active = false; f.deletedAt = nowIso();
    await db.put('foods', f);
    await db.audit('foods', id, 'deactivate', f.name);
  },
  async restore(id) { const f = await db.get('foods', id); if (f) { f.active = true; f.deletedAt = null; await db.put('foods', f); } },
};

// ================= Paket =================
export const packages = {
  async list({ activeOnly: onlyActive = false } = {}) {
    let ps = await db.all('packages');
    if (onlyActive) ps = ps.filter(p => p.active && !p.deletedAt);
    else ps = act(ps);
    ps.sort((a, b) => a.name.localeCompare(b.name, 'id'));
    // lampirkan items
    const items = await db.all('packageItems');
    const foodMap = new Map((await db.all('foods')).map(f => [f.id, f]));
    return ps.map(p => ({
      ...p,
      items: items.filter(i => i.packageId === p.id).map(i => ({
        ...i, food: foodMap.get(i.foodId) || null,
      })),
    }));
  },
  async get(id) { return (await this.list()).find(p => p.id === id); },
  async save(p) {
    const rec = { category: '', price: 0, description: '', color: '#1f8a5b', active: true, ...p, id: p.id || uid() };
    rec.price = Math.max(0, +rec.price || 0);
    const isNew = !p.id;
    let oldPrice = null;
    if (!isNew) { const prev = await db.get('packages', p.id); oldPrice = prev?.price; }
    await db.put('packages', rec);
    await db.audit('packages', rec.id, isNew ? 'create' : 'update', rec.name);
    if (!isNew && oldPrice != null && oldPrice !== rec.price) {
      await db.audit('packages', rec.id, 'price_change', `${oldPrice} -> ${rec.price}`);
    }
    return rec;
  },
  async setPrice(id, price, note = '') {
    const p = await db.get('packages', id); if (!p) return;
    const old = p.price; p.price = Math.max(0, +price || 0);
    await db.put('packages', p);
    await db.audit('packages', id, 'price_change', `${old} -> ${p.price}${note ? ' (' + note + ')' : ''}`);
    return p;
  },
  async remove(id) {
    const p = await db.get('packages', id); if (!p) return;
    p.active = false; p.deletedAt = nowIso();
    await db.put('packages', p);
    await db.audit('packages', id, 'deactivate', p.name);
  },
  async duplicate(id) {
    const p = await this.get(id); if (!p) return null;
    const copy = { ...p, id: uid(), name: p.name + ' (Salinan)', price: p.price };
    delete copy.items; delete copy.createdAt; delete copy.updatedAt; delete copy.deletedAt;
    await db.put('packages', { ...copy, active: true });
    const items = await db.where('packageItems', 'packageId', id);
    await db.putMany('packageItems', items.map(i => ({ packageId: copy.id, foodId: i.foodId, qty: i.qty })));
    await db.audit('packages', copy.id, 'duplicate', p.name);
    return copy;
  },
  // kelola komponen paket
  async setItems(packageId, foodIds) {
    const existing = await db.where('packageItems', 'packageId', packageId);
    const want = new Set(foodIds);
    const txs = [
      ...existing.filter(i => !want.has(i.foodId)).map(i => db.del('packageItems', i.id)),
      ...foodIds.filter(fid => !existing.some(i => i.foodId === fid))
        .map(fid => db.put('packageItems', { packageId, foodId: fid, qty: 1 })),
    ];
    await Promise.all(txs);
  },
  async addItem(packageId, foodId, qty = 1) {
    const ex = await db.where('packageItems', 'packageId', packageId);
    const found = ex.find(i => i.foodId === foodId);
    if (found) { found.qty = Math.max(0.01, +qty || 1); await db.put('packageItems', found); return found; }
    return db.put('packageItems', { packageId, foodId, qty: Math.max(0.01, +qty || 1) });
  },
  async removeItem(packageId, foodId) {
    const ex = await db.where('packageItems', 'packageId', packageId);
    const found = ex.find(i => i.foodId === foodId);
    if (found) await db.del('packageItems', found.id);
  },
};

// ================= Pelanggan & Perantara =================
async function crudStore(storeName, extra = {}) {
  return {
    async list() { return act(await db.all(storeName)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'id')); },
    async get(id) { return db.get(storeName, id); },
    async save(rec) {
      const r = { ...extra, ...rec, id: rec.id || uid() };
      await db.put(storeName, r);
      await db.audit(storeName, r.id, rec.id ? 'update' : 'create', r.name);
      return r;
    },
    async remove(id) { const r = await db.get(storeName, id); if (r) { r.deletedAt = nowIso(); await db.put(storeName, r); } },
    async findOrCreateByName(name, kind) {
      name = (name || '').trim(); if (!name) return null;
      const storeName = kind === 'broker' ? 'brokers' : 'customers';
      const rows = await db.where(storeName, 'name', name);
      const hit = rows.find(r => !r.deletedAt);
      if (hit) return hit;
      return db.put(storeName, { name, phone: '', note: '' });
    },
  };
}
export const customers = await crudStore('customers');
export const brokers = await crudStore('brokers');

// ================= Pesanan =================
function derivePayStatus(paidAmount, total) {
  if (paidAmount >= total && total > 0) return 'lunas';
  if (paidAmount > 0) return 'dp';
  return 'belum_bayar';
}

export const orders = {
  async list(filters = {}) {
    let list = act(await db.all('orders'));
    if (filters.due) list = list.filter(o => o.dueDate === filters.due);
    if (filters.from || filters.to) list = list.filter(o => (!filters.from || o.dueDate >= filters.from) && (!filters.to || o.dueDate <= filters.to));
    if (filters.orderFrom || filters.orderTo) list = list.filter(o => (!filters.orderFrom || o.orderDate >= filters.orderFrom) && (!filters.orderTo || o.orderDate <= filters.orderTo));
    if (filters.workStatus) list = list.filter(o => o.workStatus === filters.workStatus);
    if (filters.paymentStatus) list = list.filter(o => o.paymentStatus === filters.paymentStatus);
    if (filters.customerId) list = list.filter(o => o.customerId === filters.customerId);
    if (filters.brokerId) list = list.filter(o => o.brokerId === filters.brokerId);
    if (filters.q) {
      const q = filters.q.toLowerCase();
      const custs = act(await db.all('customers')).filter(c => (c.name || '').toLowerCase().includes(q));
      const brs = act(await db.all('brokers')).filter(b => (b.name || '').toLowerCase().includes(q));
      const custIds = new Set(custs.map(c => c.id)), brIds = new Set(brs.map(b => b.id));
      const custNames = custs.map(c => c.name.toLowerCase()), brNames = brs.map(b => b.name.toLowerCase());
      list = list.filter(o =>
        custIds.has(o.customerId) || brIds.has(o.brokerId) ||
        (o.legacyCustomerName || '').toLowerCase().includes(q) ||
        (o.legacyBrokerName || '').toLowerCase().includes(q) ||
        custNames.some(n => (o.legacyCustomerName || '').toLowerCase() === n) ||
        brNames.some(n => (o.legacyBrokerName || '').toLowerCase() === n) ||
        (o.note || '').toLowerCase().includes(q));
    }
    if (filters.includeCancelled === false) list = list.filter(o => o.workStatus !== 'dibatalkan');
    list.sort((a, b) => (a.dueDate > b.dueDate ? 1 : a.dueDate < b.dueDate ? -1 : 0) || (a.createdAt < b.createdAt ? 1 : -1));
    return list;
  },

  // bangun orderItems dari pilihan paket + opsional kustomisasi komponen
  async _buildItems(itemsInput) {
    const out = [];
    for (const it of itemsInput) {
      const qty = Math.floor(+it.qty || 0);
      if (qty <= 0) continue;
      let packageName = it.packageName || '', unitPrice = Math.max(0, +it.unitPrice || 0), packageId = it.packageId || null;
      let components = Array.isArray(it.components) ? it.components : null;
      const componentsOverride = !!it.componentsOverride;
      if (packageId) {
        const p = await packages.get(packageId);
        if (p) {
          packageName = p.name; unitPrice = p.price;
          if (!components) {
            const foodMap = new Map((await db.all('foods')).map(f => [f.id, f]));
            components = p.items.map(pi => ({
              foodId: pi.foodId, foodName: (foodMap.get(pi.foodId) || {}).name || pi.foodId,
              qty: (+pi.qty || 1) * qty,
            }));
          }
        }
      }
      if (!packageName) continue;
      out.push({
        orderId: null, packageId, packageName, unitPrice, qty,
        note: it.note || '',
        components: components || [],
        componentsOverride,
      });
    }
    return out;
  },

  async create(input) {
    const items = await this._buildItems(input.items || []);
    if (!items.length) throw new Error('Pilih minimal satu paket');
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const discount = Math.min(Math.max(0, +input.discount || 0), subtotal);
    const total = subtotal - discount;
    const oid = uid();
    const order = {
      id: oid,
      orderDate: input.orderDate || today(),
      dueDate: input.dueDate || input.orderDate || today(),
      customerId: input.customerId || null,
      brokerId: input.brokerId || null,
      legacyCustomerName: input.legacyCustomerName || '',
      legacyBrokerName: input.legacyBrokerName || '',
      note: input.note || '',
      workStatus: input.workStatus || 'menunggu',
      paymentStatus: 'belum_bayar',
      deliveryStatus: input.deliveryStatus || 'belum_diantar',
      paymentMethod: input.paymentMethod || 'cash',
      paidAmount: 0,
      discount, subtotal, total,
      version: 1,
    };
    const pays = (input.payments || []).map(p => ({
      orderId: oid, amount: Math.max(0, +p.amount || 0),
      method: p.method || order.paymentMethod, type: p.type || 'pelunasan',
      note: p.note || '', paidAt: p.paidAt || nowIso(),
    })).filter(p => p.amount > 0);
    const paidAmount = pays.reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0);
    order.paidAmount = Math.max(0, paidAmount);
    order.paymentStatus = derivePayStatus(order.paidAmount, total);
    await db.tx(['orders', 'orderItems', 'payments'], stores => {
      stores.orders.put({ ...order, createdAt: nowIso() });
      items.forEach(i => stores.orderItems.put({ ...i, id: uid(), orderId: oid, createdAt: nowIso() }));
      pays.forEach(p => stores.payments.put({ ...p, id: uid(), createdAt: nowIso() }));
    });
    await this.refreshCustomerStats(input.customerId);
    await this.refreshBrokerStats(input.brokerId);
    await db.audit('orders', oid, 'create', `Total ${total}`);
    return this.get(oid);
  },

  async get(id) {
    const o = await db.get('orders', id);
    if (!o) return null;
    const items = act(await db.where('orderItems', 'orderId', id));
    const pays = (await db.where('payments', 'orderId', id)).sort((a, b) => (a.paidAt > b.paidAt ? 1 : -1));
    const cust = o.customerId ? await db.get('customers', o.customerId) : null;
    const brk = o.brokerId ? await db.get('brokers', o.brokerId) : null;
    return { ...o, items, payments: pays, customer: cust, broker: brk };
  },

  async update(id, patch) {
    const o = await db.get('orders', id);
    if (!o || o.deletedAt) throw new Error('Pesanan tidak ditemukan');
    // field yang boleh diubah
    for (const k of ['orderDate', 'dueDate', 'note', 'deliveryStatus', 'paymentMethod', 'legacyCustomerName', 'legacyBrokerName']) {
      if (patch[k] !== undefined) o[k] = patch[k];
    }
    if (patch.customerId !== undefined || patch.brokerId !== undefined) {
      if (patch.customerId !== undefined) o.customerId = patch.customerId || null;
      if (patch.brokerId !== undefined) o.brokerId = patch.brokerId || null;
    }
    // status
    if (patch.workStatus && ['menunggu', 'diproses', 'siap', 'selesai', 'dibatalkan'].includes(patch.workStatus)) o.workStatus = patch.workStatus;
    // diskon
    if (patch.discount !== undefined) {
      const sub = o.subtotal ?? o.total;
      o.discount = Math.min(Math.max(0, +patch.discount || 0), sub);
      o.total = sub - o.discount;
    }
    // items diganti → hitung ulang (gunakan tx)
    if (Array.isArray(patch.items)) {
      const items = await this._buildItems(patch.items);
      if (!items.length) throw new Error('Pilih minimal satu paket');
      const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
      const discount = Math.min(o.discount || 0, subtotal);
      const oldItems = await db.where('orderItems', 'orderId', id);
      await db.tx(['orderItems', 'orders'], stores => {
        oldItems.forEach(i => stores.orderItems.delete(i.id));
        items.forEach(i => stores.orderItems.put({ ...i, id: uid(), orderId: id, createdAt: nowIso() }));
        const oo = { ...o, subtotal, discount, total: subtotal - discount, version: (o.version || 1) + 1, updatedAt: nowIso() };
        oo.paymentStatus = derivePayStatus(oo.paidAmount, oo.total);
        stores.orders.put(oo);
      });
      await db.audit('orders', id, 'update_items', '');
      return this.get(id);
    }
    o.version = (o.version || 1) + 1;
    o.paymentStatus = derivePayStatus(o.paidAmount, o.total);
    o.updatedAt = nowIso();
    await db.put('orders', o);
    await db.audit('orders', id, 'update', Object.keys(patch).join(','));
    return this.get(id);
  },

  async remove(id) {
    const o = await db.get('orders', id); if (!o) return;
    o.deletedAt = nowIso(); o.updatedAt = nowIso();
    await db.put('orders', o);
    await db.audit('orders', id, 'delete', '');
  },

  async duplicate(id) {
    const o = await this.get(id); if (!o) return null;
    const items = o.items.map(i => ({ packageId: i.packageId, packageName: i.packageName, unitPrice: i.unitPrice, qty: i.qty, note: i.note, components: i.components }));
    return this.create({
      orderDate: today(), dueDate: o.dueDate,
      customerId: o.customerId, brokerId: o.brokerId,
      legacyCustomerName: o.legacyCustomerName, legacyBrokerName: o.legacyBrokerName,
      note: o.note, discount: o.discount, paymentMethod: o.paymentMethod,
      items,
    });
  },

  // pembayaran
  async addPayment(orderId, { amount, method = 'cash', type = 'pelunasan', note = '', paidAt } = {}) {
    amount = Math.max(0, +amount || 0);
    if (amount <= 0) throw new Error('Jumlah pembayaran harus lebih dari 0');
    const o = await db.get('orders', orderId); if (!o) throw new Error('Pesanan tidak ditemukan');
    const pay = await db.put('payments', {
      orderId, amount, method, type: type === 'dp' ? 'dp' : (type === 'refund' ? 'refund' : 'pelunasan'),
      note, paidAt: paidAt || nowIso(),
    });
    await this._recalcPayment(orderId);
    await db.audit('payments', pay.id, 'create', `Order ${orderId} ${amount}`);
    return pay;
  },
  async removePayment(paymentId) {
    const p = await db.get('payments', paymentId); if (!p) return;
    await db.del('payments', paymentId);
    await this._recalcPayment(p.orderId);
    await db.audit('payments', paymentId, 'delete', '');
  },
  async _recalcPayment(orderId) {
    const o = await db.get('orders', orderId); if (!o) return;
    const pays = await db.where('payments', 'orderId', orderId);
    const paid = pays.reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0);
    o.paidAmount = Math.max(0, paid);
    o.paymentStatus = derivePayStatus(o.paidAmount, o.total);
    o.updatedAt = nowIso();
    await db.put('orders', o);
  },

  async refreshCustomerStats(customerId) {
    if (!customerId) return;
    const ords = (await db.where('orders', 'customerId', customerId)).filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan');
    const spent = ords.reduce((s, o) => s + (o.total || 0), 0);
    const c = await db.get('customers', customerId);
    if (c) { c.totalSpent = spent; c.totalOrders = ords.length; await db.put('customers', c); }
  },
  async refreshBrokerStats(brokerId) {
    if (!brokerId) return;
    const ords = (await db.where('orders', 'brokerId', brokerId)).filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan');
    const b = await db.get('brokers', brokerId);
    if (b) { b.totalOrders = ords.length; await db.put('brokers', b); }
  },

  // ringkasan untuk dashboard & laporan
  async summary({ from, to, dueFrom, dueTo } = {}) {
    let list = act(await db.all('orders')).filter(o => o.workStatus !== 'dibatalkan');
    if (from || to) list = list.filter(o => (!from || o.orderDate >= from) && (!to || o.orderDate <= to));
    if (dueFrom || dueTo) list = list.filter(o => (!dueFrom || o.dueDate >= dueFrom) && (!dueTo || o.dueDate <= dueTo));
    const paid = list.filter(o => o.paymentStatus === 'lunas');
    const receivable = list.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
    const cashReceived = list.reduce((s, o) => s + o.paidAmount, 0);
    // porsi = jumlah qty orderItems untuk pesanan terfilter
    let portions = 0;
    for (const o of list) {
      const items = await db.where('orderItems', 'orderId', o.id);
      portions += items.reduce((s, i) => s + (i.qty || 0), 0);
    }
    return {
      orders: list,
      count: list.length,
      portions,
      omzet: list.reduce((s, o) => s + (o.total || 0), 0),
      cashReceived,
      receivable,
      unpaidCount: list.filter(o => o.paymentStatus === 'belum_bayar').length,
      notDelivered: list.filter(o => o.deliveryStatus === 'belum_diantar' && o.dueDate <= today()).length,
      working: list.filter(o => ['menunggu', 'diproses'].includes(o.workStatus)).length,
    };
  },
};

// ================= Produksi =================
// Hitung kebutuhan bahan per tanggal produksi dari pesanan aktif (belum selesai/dibatalkan, belum diantar opsional)
export async function productionRequirements(productionDate, { excludeDelivered = false } = {}) {
  let ords = act(await db.all('orders')).filter(o =>
    o.dueDate === productionDate &&
    !['selesai', 'dibatalkan'].includes(o.workStatus) &&
    (!excludeDelivered || o.deliveryStatus !== 'diantar')
  );
  const foodMap = new Map((await db.all('foods')).map(f => [f.id, f]));
  const need = new Map(); // foodId -> {food, qty}
  for (const o of ords) {
    const items = await db.where('orderItems', 'orderId', o.id);
    for (const it of items) {
      const comps = (Array.isArray(it.components) && (it.components.length || it.componentsOverride))
        ? it.components
        : await componentsFromPackage(it.packageId, it.qty);
      for (const c of comps) {
        if (!c.foodId) continue;
        const per = (c.qty || 0); // qty sudah total per baris
        const cur = need.get(c.foodId) || { food: foodMap.get(c.foodId) || { id: c.foodId, name: c.foodName }, qty: 0 };
        cur.qty += per;
        need.set(c.foodId, cur);
      }
    }
  }
  return [...need.values()].sort((a, b) => (a.food.name || '').localeCompare(b.food.name || '', 'id'));
}

async function componentsFromPackage(packageId, qty) {
  if (!packageId) return [];
  const items = await db.where('packageItems', 'packageId', packageId);
  const foodMap = new Map((await db.all('foods')).map(f => [f.id, f]));
  return items.map(pi => ({
    foodId: pi.foodId,
    foodName: (foodMap.get(pi.foodId) || {}).name || pi.foodId,
    qty: (+pi.qty || 1) * qty,
  }));
}

export const production = {
  // ambil/buat task untuk tanggal; sinkron item requirements
  async getTask(date) {
    let rows = await db.where('productionTasks', 'productionDate', date);
    let task = rows[0];
    if (!task) {
      task = await db.put('productionTasks', { productionDate: date, status: 'belum', note: '' });
    }
    const reqs = await productionRequirements(date, { excludeDelivered: true });
    const existing = await db.where('productionTaskItems', 'taskId', task.id);
    const exMap = new Map(existing.map(i => [i.foodId, i]));
    const writes = [];
    for (const r of reqs) {
      const ex = exMap.get(r.food.id);
      if (ex) {
        if (Math.abs((ex.requiredQty || 0) - r.qty) > 0.0001 && ex.status !== 'selesai') {
          writes.push(db.put('productionTaskItems', { ...ex, requiredQty: r.qty }));
        }
      } else {
        writes.push(db.put('productionTaskItems', {
          taskId: task.id, foodId: r.food.id, foodName: r.food.name,
          requiredQty: r.qty, preparedQty: 0, status: 'belum',
        }));
      }
    }
    // hapus item yang tak lagi dibutuhkan & belum dikerjakan
    for (const ex of existing) {
      if (!reqs.some(r => r.food.id === ex.foodId) && ex.status === 'belum') writes.push(db.del('productionTaskItems', ex.id));
    }
    await Promise.all(writes);
    return this.getFull(task.id);
  },
  async getFull(taskId) {
    const task = await db.get('productionTasks', taskId);
    if (!task) return null;
    const items = await db.where('productionTaskItems', 'taskId', taskId);
    items.sort((a, b) => (a.foodName || '').localeCompare(b.foodName || '', 'id'));
    const done = items.filter(i => i.status === 'selesai').length;
    return { ...task, items, progress: items.length ? Math.round(done / items.length * 100) : 0 };
  },
  async setItemStatus(itemId, status) {
    const it = await db.get('productionTaskItems', itemId); if (!it) return;
    it.status = ['belum', 'disiapkan', 'selesai'].includes(status) ? status : 'belum';
    it.preparedQty = it.status === 'selesai' ? it.requiredQty : (it.status === 'disiapkan' ? it.preparedQty : 0);
    await db.put('productionTaskItems', it);
    await this._syncTaskStatus(it.taskId);
  },
  async resetItem(itemId) {
    const it = await db.get('productionTaskItems', itemId); if (!it) return;
    it.status = 'belum'; it.preparedQty = 0;
    await db.put('productionTaskItems', it);
    await this._syncTaskStatus(it.taskId);
  },
  async _syncTaskStatus(taskId) {
    const full = await this.getFull(taskId);
    if (!full) return;
    let st = 'belum';
    if (full.items.length && full.items.every(i => i.status === 'selesai')) st = 'selesai';
    else if (full.items.some(i => i.status !== 'belum')) st = 'proses';
    if (full.status !== st) { full.status = st; await db.put('productionTasks', full); }
  },
  async upcomingDates(limit = 14) {
    const ords = act(await db.all('orders')).filter(o => o.dueDate >= today() && !['selesai', 'dibatalkan'].includes(o.workStatus));
    return [...new Set(ords.map(o => o.dueDate))].sort().slice(0, limit);
  },
};

// ================= Belanja =================
export const shopping = {
  async list() { return act(await db.all('shoppingItems')).sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1)); },
  async save(x) {
    const rec = {
      category: '', qty: 1, unit: '', price: 0, purchased: false, note: '',
      ...x, id: x.id || uid(),
    };
    rec.qty = Math.max(0, +rec.qty || 0);
    rec.price = Math.max(0, +rec.price || 0);
    const old = x.id ? await db.get('shoppingItems', x.id) : null;
    if (old && old.purchased && !rec.purchased) {
      const hist = await db.where('shoppingHistory', 'name', old.name);
      await db.tx(['shoppingHistory'], stores => hist.filter(h => h.sourceId === old.id).forEach(h => stores.shoppingHistory.delete(h.id)));
    }
    await db.put('shoppingItems', rec);
    if (!old?.purchased && rec.purchased) {
      await db.put('shoppingHistory', {
        sourceId: rec.id, name: rec.name, category: rec.category, qty: rec.qty, unit: rec.unit,
        price: rec.price, purchasedAt: rec.purchasedAt || nowIso(),
      });
    } else if (rec.purchased && old?.purchased) {
      // perbarui snapshot history agar "beli lagi" akurat
      const hist = await db.where('shoppingHistory', 'name', old.name);
      for (const h of hist) if (h.sourceId === rec.id) { h.qty = rec.qty; h.unit = rec.unit; h.price = rec.price; h.name = rec.name; await db.put('shoppingHistory', h); }
    }
    await db.audit('shoppingItems', rec.id, x.id ? 'update' : 'create', rec.name);
    return rec;
  },
  async togglePurchased(id) {
    const x = await db.get('shoppingItems', id); if (!x) return;
    x.purchased = !x.purchased;
    x.purchasedAt = x.purchased ? nowIso() : null;
    await db.put('shoppingItems', x);
    if (x.purchased) {
      await db.put('shoppingHistory', {
        sourceId: x.id, name: x.name, category: x.category, qty: x.qty, unit: x.unit,
        price: x.price, purchasedAt: x.purchasedAt,
      });
    } else {
      const hist = await db.where('shoppingHistory', 'name', x.name);
      for (const h of hist) if (h.sourceId === x.id) await db.del('shoppingHistory', h.id);
    }
    return x;
  },
  async remove(id) {
    const x = await db.get('shoppingItems', id); if (!x) return;
    const hist = await db.where('shoppingHistory', 'name', x.name);
    await db.tx(['shoppingItems', 'shoppingHistory'], stores => {
      stores.shoppingItems.delete(id);
      hist.filter(h => h.sourceId === id).forEach(h => stores.shoppingHistory.delete(h.id));
    });
    await db.audit('shoppingItems', id, 'delete', x.name);
  },
  async clearPurchased() {
    const done = act(await db.all('shoppingItems')).filter(x => x.purchased);
    await Promise.all(done.map(x => this.remove(x.id)));
    return done.length;
  },
  async removeHistory(id) {
    const h = await db.get('shoppingHistory', id); if (!h) return;
    await db.del('shoppingHistory', id);
    await db.audit('shoppingHistory', id, 'delete', h.name);
  },
  async repeatFromHistory(historyId) {
    const h = await db.get('shoppingHistory', historyId); if (!h) return;
    return this.save({ name: h.name, category: h.category, qty: h.qty, unit: h.unit, price: h.price });
  },
  async history() {
    return act(await db.all('shoppingHistory')).sort((a, b) => (a.purchasedAt < b.purchasedAt ? 1 : -1));
  },
};

// ================= Stok =================
export const inventory = {
  async list() { return act(await db.all('inventory')).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'id')); },
  async save(x) {
    const rec = { category: '', unit: 'pcs', qtyOnHand: 0, minStock: 0, ...x, id: x.id || uid() };
    rec.qtyOnHand = Math.max(0, +rec.qtyOnHand || 0);
    await db.put('inventory', rec);
    return rec;
  },
  // mutasi stok: type 'in'|'out'|'adjust'
  async adjust(id, { type = 'in', qty = 0, note = '', refType = '', refId = '' } = {}) {
    qty = Math.abs(+qty || 0);
    if (qty <= 0) throw new Error('Qty harus lebih dari 0');
    const item = await db.get('inventory', id); if (!item) throw new Error('Stok tidak ditemukan');
    const delta = type === 'out' ? -qty : qty;
    const newQty = Math.max(0, (item.qtyOnHand || 0) + delta);
    await db.tx(['inventory', 'inventoryTransactions'], stores => {
      stores.inventory.put({ ...item, qtyOnHand: newQty, updatedAt: nowIso() });
      stores.inventoryTransactions.put({
        inventoryId: id, type, qty, delta, note, refType, refId, at: nowIso(),
        balanceAfter: newQty, id: uid(), createdAt: nowIso(),
      });
    });
    await db.audit('inventory', id, 'adjust', `${type} ${qty} → ${newQty}`);
    return db.get('inventory', id);
  },
  async transactions(id) {
    return (await db.where('inventoryTransactions', 'inventoryId', id)).sort((a, b) => (a.at < b.at ? 1 : -1));
  },
  async allTransactions() {
    return (await db.all('inventoryTransactions')).sort((a, b) => (a.at < b.at ? 1 : -1));
  },
};
