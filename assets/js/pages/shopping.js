// pages/shopping.js — belanja & stok
import * as repo from '../repo.js';
import * as sync from '../sync.js';
import { rp, esc, num, today, fdShort } from '../util.js';
import { toast, openModal, confirm, table, empty, field, formData } from '../ui.js';

export const sub = 'Daftar belanja, riwayat pembelian & stok';
const changed = () => sync.markDirty();
let tab = 'shop'; // shop | stock
let shopFilter = { q: '', cat: '', showDone: true };

const UNITS = ['kg', 'gr', 'ons', 'liter', 'ml', 'pcs', 'butir', 'ekor', 'ikat', 'bungkus', 'pak', 'botol', 'kaleng', 'dus', 'buah', 'siung'];

export async function render(el) {
  if (tab === 'stock') return renderStock(el);
  return renderShop(el);
}

// ================= BELANJA =================
async function renderShop(el) {
  const [items, history] = await Promise.all([repo.shopping.list(), repo.shopping.history()]);
  const cats = [...new Set(items.map(x => x.category || 'Umum'))];
  const q = shopFilter.q.toLowerCase();
  const list = items.filter(x =>
    (!q || (x.name || '').toLowerCase().includes(q)) &&
    (!shopFilter.cat || (x.category || 'Umum') === shopFilter.cat) &&
    (shopFilter.showDone || !x.purchased));
  const todo = items.filter(x => !x.purchased);
  const done = items.filter(x => x.purchased);
  const est = arr => arr.reduce((s, x) => s + x.qty * x.price, 0);

  el.innerHTML = `
  <div class="seg">
    <button class="${tab === 'shop' ? 'on' : ''}" data-t="shop">Daftar Belanja</button>
    <button class="${tab === 'stock' ? 'on' : ''}" data-t="stock">Stok</button>
  </div>
  <div class="card mb">
    <form id="sf" class="row">
      <input type="text" name="name" placeholder="Nama barang…" style="flex:2;min-width:140px" required>
      <input type="number" name="qty" placeholder="Qty" min="0" step="any" value="1" style="width:80px">
      <select name="unit" style="width:90px">${UNITS.map(u => `<option>${u}</option>`).join('')}</select>
      <input type="number" name="price" placeholder="Harga satuan" min="0" style="width:120px">
      <input type="text" name="category" placeholder="Kategori" style="width:110px">
      <button class="btn" type="submit">＋ Tambah</button>
    </form>
  </div>
  <div class="stat mb">
    <div class="sc"><small>Total estimasi (${items.length} item)</small><b>${rp(est(items))}</b></div>
    <div class="sc gold"><small>Belum dibeli (${todo.length})</small><b>${rp(est(todo))}</b></div>
    <div class="sc"><small>Sudah dibeli (${done.length})</small><b>${rp(est(done))}</b></div>
  </div>
  <div class="card filters">
    <input type="search" id="f-q" placeholder="Cari barang…" value="${esc(shopFilter.q)}" style="min-width:150px">
    <select id="f-cat"><option value="">Semua kategori</option>${cats.map(c => `<option ${shopFilter.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="f-done" ${shopFilter.showDone ? 'checked' : ''}> Tampilkan yang sudah dibeli</label>
    ${done.length ? `<button class="btn sm ghost" id="f-clear">Bersihkan dibeli (${done.length})</button>` : ''}
  </div>
  <div class="card" style="padding:6px 14px" id="shop-list">
    ${list.length ? list.map(x => shopRow(x)).join('') : empty('🛒', 'Daftar belanja kosong')}
  </div>
  <details class="card mt">
    <summary style="cursor:pointer;font-weight:600">📦 Riwayat pembelian (${history.length}) — pilih untuk beli lagi</summary>
    <div class="mt">
      ${history.length ? history.slice(0, 100).map(h => `
        <div class="row between" style="padding:8px 0;border-bottom:1px solid var(--bd);font-size:13px">
          <div><b>${esc(h.name)}</b> <span class="muted small">${num(h.qty)} ${esc(h.unit || '')}${h.price ? ' × ' + rp(h.price) : ''} · ${fdShort((h.purchasedAt || '').slice(0, 10))}</span></div>
          <div class="row" style="gap:8px"><b>${h.price ? rp(h.qty * h.price) : '-'}</b><button class="btn sm ghost" data-repeat="${h.id}">↻ Beli lagi</button><button class="btn sm ghost" data-hdel="${h.id}" title="Hapus riwayat">✕</button></div>
        </div>`).join('') : '<div class="muted small">Belum ada riwayat</div>'}
    </div>
  </details>`;

  el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(el); });
  el.querySelector('#sf').onsubmit = async e => {
    e.preventDefault();
    const fd = formData(e.target);
    if (!fd.name?.trim()) return toast('Isi nama barang', 'err');
    await repo.shopping.save({ name: fd.name.trim(), qty: Math.max(0, +fd.qty || 1), unit: fd.unit, price: Math.max(0, +fd.price || 0), category: (fd.category || '').trim() });
    changed(); toast('Barang ditambahkan ✅', 'ok'); render(el);
  };
  const rerender = () => renderShop(el);
  el.querySelector('#f-q').oninput = e => {
    shopFilter.q = e.target.value;
    const pos = e.target.selectionStart;
    clearTimeout(rerender._t);
    rerender._t = setTimeout(() => {
      renderShop(el).then(() => {
        const inp = el.querySelector('#f-q');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) { } }
      });
    }, 300);
  };
  el.querySelector('#f-cat').onchange = e => { shopFilter.cat = e.target.value; rerender(); };
  el.querySelector('#f-done').onchange = e => { shopFilter.showDone = e.target.checked; rerender(); };
  const clr = el.querySelector('#f-clear');
  if (clr) clr.onclick = async () => {
    if (await confirm(`Hapus ${done.length} item yang sudah dibeli dari daftar? Riwayat tetap tersimpan.`, { okText: 'Bersihkan' })) {
      await repo.shopping.clearPurchased(); changed(); toast('Daftar dibersihkan', 'ok'); render(el);
    }
  };
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editShop(items.find(x => x.id === b.dataset.edit)));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (await confirm('Hapus barang ini?', { danger: true, okText: 'Hapus' })) {
      await repo.shopping.remove(b.dataset.del); changed(); toast('Dihapus', 'ok'); render(el);
    }
  });
  el.querySelectorAll('[data-purch]').forEach(b => b.onclick = async () => {
    await repo.shopping.togglePurchased(b.dataset.purch); changed(); render(el);
  });
  el.querySelectorAll('[data-repeat]').forEach(b => b.onclick = async () => {
    await repo.shopping.repeatFromHistory(b.dataset.repeat); changed(); toast('Ditambahkan ke daftar ✅', 'ok'); render(el);
  });
  el.querySelectorAll('[data-hdel]').forEach(b => b.onclick = async () => {
    const h = history.find(x => x.id === b.dataset.hdel);
    if (await confirm(`Hapus riwayat "${h?.name || ''}"?`, { danger: true, okText: 'Hapus' })) {
      await repo.shopping.removeHistory(b.dataset.hdel); changed(); toast('Riwayat dihapus', 'ok'); render(el);
    }
  });
}

function shopRow(x) {
  const sub = [num(x.qty) + (x.unit ? ' ' + esc(x.unit) : ''), x.price ? '× ' + rp(x.price) : '', x.category ? esc(x.category) : ''].filter(Boolean).join(' · ');
  return `<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--bd);${x.purchased ? 'opacity:.55' : ''}">
    <label class="chk" style="flex:1;min-width:0">
      <input type="checkbox" data-purch="${x.id}" ${x.purchased ? 'checked' : ''}>
      <span style="${x.purchased ? 'text-decoration:line-through' : ''}"><b>${esc(x.name)}</b> <span class="muted small">${sub}</span></span>
    </label>
    <b style="min-width:90px;text-align:right">${x.price ? rp(x.qty * x.price) : '-'}</b>
    <button class="btn sm ghost" data-edit="${x.id}">✏️</button>
    <button class="btn sm ghost" data-del="${x.id}">✕</button>
  </div>`;
}

function editShop(x) {
  const m = openModal({
    title: 'Edit Barang',
    body: `<form id="ef">
      <div class="field"><label>Nama</label><input type="text" name="name" required value="${esc(x.name)}"></div>
      <div class="frow3">
        <div class="field"><label>Qty</label><input type="number" name="qty" min="0" step="any" value="${x.qty}"></div>
        <div class="field"><label>Satuan</label><select name="unit">${UNITS.map(u => `<option ${x.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
        <div class="field"><label>Harga</label><input type="number" name="price" min="0" value="${x.price || ''}"></div>
      </div>
      <div class="field"><label>Kategori</label><input type="text" name="category" value="${esc(x.category || '')}"></div>
      <div class="field"><label class="chk"><input type="checkbox" name="purchased" data-chk ${x.purchased ? 'checked' : ''}> Sudah dibeli</label></div>
    </form>`,
    footer: `<button class="btn ghost" data-x>Batal</button><button class="btn" data-save>Simpan</button>`,
  });
  m.el.querySelector('[data-x]').onclick = m.close;
  m.el.querySelector('[data-save]').onclick = async () => {
    const fd = formData(m.el.querySelector('#ef'));
    await repo.shopping.save({ id: x.id, name: fd.name.trim(), qty: Math.max(0, +fd.qty || 0), unit: fd.unit, price: Math.max(0, +fd.price || 0), category: fd.category || '', purchased: !!fd.purchased });
    changed(); toast('Tersimpan ✅', 'ok'); m.close(); render(document.getElementById('view'));
  };
}

// ================= STOK =================
async function renderStock(el) {
  const [stock, txs] = await Promise.all([repo.inventory.list(), repo.inventory.allTransactions()]);
  el.innerHTML = `
  <div class="seg">
    <button data-t="shop">← Daftar Belanja</button>
    <button class="on">Stok</button>
  </div>
  <div class="card mb">
    <form id="ist" class="row">
      <input type="text" name="name" placeholder="Nama stok…" style="flex:2;min-width:140px" required>
      <input type="number" name="qtyOnHand" placeholder="Stok awal" min="0" step="any" value="0" style="width:100px">
      <select name="unit" style="width:90px">${UNITS.map(u => `<option>${u}</option>`).join('')}</select>
      <input type="text" name="category" placeholder="Kategori" style="width:110px">
      <input type="number" name="minStock" placeholder="Min. stok" min="0" style="width:100px">
      <button class="btn" type="submit">＋ Tambah Stok</button>
    </form>
  </div>
  <div class="card" style="padding:6px 14px">
    <h3 class="sec" style="padding:10px 4px 0;margin:0">Persediaan</h3>
    ${stock.length ? stock.map(s => `
      <div class="row between" style="padding:10px 4px;border-bottom:1px solid var(--bd)">
        <div><b>${esc(s.name)}</b> <span class="muted small">${esc(s.category || '')} · ${esc(s.unit || '')}${s.minStock ? ` · min ${num(s.minStock)}` : ''}</span></div>
        <div class="row" style="gap:8px">
          <b style="font-size:17px;${(s.minStock && s.qtyOnHand <= s.minStock) ? 'color:var(--red)' : 'color:var(--green-700)'}">${num(s.qtyOnHand)} ${esc(s.unit || '')}</b>
          <button class="btn sm sec" data-in="${s.id}">＋ Masuk</button>
          <button class="btn sm ghost" data-out="${s.id}">− Keluar</button>
          <button class="btn sm ghost" data-hist="${s.id}">Riwayat</button>
        </div>
      </div>`).join('') : empty('📦', 'Belum ada data stok')}
  </div>
  <h2 class="sec">Transaksi Stok Terakhir</h2>
  <div class="card" style="padding:6px 14px">
    ${txs.length ? txs.slice(0, 50).map(t => {
      const s = stock.find(x => x.id === t.inventoryId);
      return `<div class="row between" style="padding:8px 4px;border-bottom:1px solid var(--bd);font-size:13px">
        <span>${t.type === 'in' ? '🟢 Masuk' : t.type === 'out' ? '🔴 Keluar' : '⚪ Koreksi'} · <b>${esc(s?.name || '?')}</b> ${t.qty} ${esc(s?.unit || '')}${t.note ? ' · ' + esc(t.note) : ''}</span>
        <span class="muted small">${fdShort((t.at || '').slice(0, 10))} · sisa ${num(t.balanceAfter)}</span>
      </div>`;
    }).join('') : '<div class="muted small">Belum ada transaksi</div>'}
  </div>`;

  el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(el); });
  el.querySelector('#ist').onsubmit = async e => {
    e.preventDefault();
    const fd = formData(e.target);
    if (!fd.name?.trim()) return toast('Isi nama stok', 'err');
    await repo.inventory.save({ name: fd.name.trim(), qtyOnHand: Math.max(0, +fd.qtyOnHand || 0), unit: fd.unit, category: fd.category || '', minStock: Math.max(0, +fd.minStock || 0) });
    changed(); toast('Stok ditambahkan ✅', 'ok'); render(el);
  };
  const openAdj = (id, type) => {
    const s = stock.find(x => x.id === id);
    const m = openModal({
      title: `${type === 'in' ? 'Stok Masuk' : 'Stok Keluar'} — ${s.name}`,
      body: `<form id="af">
        <div class="field"><label>Jumlah (${esc(s.unit || '')})</label><input type="number" name="qty" min="0" step="any" required></div>
        <div class="field"><label>Catatan</label><input type="text" name="note" placeholder="mis. Beli di pasar"></div>
        <div class="muted small">Stok saat ini: ${num(s.qtyOnHand)} ${esc(s.unit || '')}</div>
      </form>`,
      footer: `<button class="btn ghost" data-x>Batal</button><button class="btn" data-save>Simpan</button>`,
    });
    m.el.querySelector('[data-x]').onclick = m.close;
    m.el.querySelector('[data-save]').onclick = async () => {
      const fd = formData(m.el.querySelector('#af'));
      const qty = +fd.qty || 0;
      if (qty <= 0) return toast('Jumlah harus lebih dari 0', 'err');
      try {
        await repo.inventory.adjust(id, { type, qty, note: fd.note || '' });
        changed(); toast('Stok diperbarui ✅', 'ok'); m.close(); render(document.getElementById('view'));
      } catch (e) { toast(e.message, 'err'); }
    };
  };
  el.querySelectorAll('[data-in]').forEach(b => b.onclick = () => openAdj(b.dataset.in, 'in'));
  el.querySelectorAll('[data-out]').forEach(b => b.onclick = () => openAdj(b.dataset.out, 'out'));
  el.querySelectorAll('[data-hist]').forEach(b => b.onclick = async () => {
    const s = stock.find(x => x.id === b.dataset.hist);
    const tx = await repo.inventory.transactions(s.id);
    const m = openModal({
      title: `Riwayat — ${s.name}`,
      body: tx.length ? tx.map(t => `<div class="row between" style="padding:7px 0;border-bottom:1px solid var(--bd);font-size:13px">
        <span>${t.type === 'in' ? 'Masuk' : t.type === 'out' ? 'Keluar' : 'Koreksi'} ${num(t.qty)} ${esc(s.unit || '')}${t.note ? ' · ' + esc(t.note) : ''}</span>
        <span class="muted small">${(t.at || '').slice(0, 16).replace('T', ' ')} → ${num(t.balanceAfter)}</span>
      </div>`).join('') : empty('📦', 'Belum ada transaksi'),
      footer: `<button class="btn ghost" data-x>Tutup</button>`,
    });
    m.el.querySelector('[data-x]').onclick = m.close;
  });
}
