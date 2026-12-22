// pages/customers.js — pelanggan & perantara
import * as repo from '../repo.js';
import * as db from '../db.js';
import * as sync from '../sync.js';
import { rp, fdShort, esc, badge, PAY_STATUS, WORK_STATUS } from '../util.js';
import { toast, openModal, confirm, table, empty, field, formData } from '../ui.js';

export const sub = 'Database pelanggan dan perantara';
const changed = () => sync.markDirty();
let tab = 'customer'; // customer | broker

export async function render(el) {
  const [customers, brokers, orders] = await Promise.all([
    repo.customers.list(), repo.brokers.list(), repo.orders.list(),
  ]);
  const active = tab === 'customer' ? customers : brokers;
  const statsOf = rec => {
    const ords = orders.filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan' &&
      (tab === 'customer' ? o.customerId === rec.id : o.brokerId === rec.id));
    const legacy = tab === 'customer' ? rec.name : rec.name;
    const legacyMatch = orders.filter(o => !o.deletedAt &&
      (tab === 'customer' ? (o.legacyCustomerName || '') === legacy : (o.legacyBrokerName || '') === legacy));
    const all = [...ords, ...legacyMatch];
    return { count: all.length, total: all.reduce((s, o) => s + (o.total || 0), 0), paid: all.reduce((s, o) => s + (o.paidAmount || 0), 0) };
  };

  // kelompokkan berdasarkan kategori/grup
  const clGroups = {};
  active.forEach(c => {
    const g = (c.group || '').trim() || 'Lainnya';
    (clGroups[g] = clGroups[g] || []).push(c);
  });
  const gnames = Object.keys(clGroups).sort((a, b) => a === 'Lainnya' ? 1 : b === 'Lainnya' ? -1 : a.localeCompare(b, 'id'));

  el.innerHTML = `
  <div class="seg">
    <button class="${tab === 'customer' ? 'on' : ''}" data-t="customer">Pelanggan (${customers.length})</button>
    <button class="${tab === 'broker' ? 'on' : ''}" data-t="broker">Perantara (${brokers.length})</button>
  </div>
  <div class="row between mb">
    <input type="search" id="f-q" placeholder="Cari nama / telepon…" style="max-width:280px">
    <button class="btn" id="btn-add">＋ ${tab === 'customer' ? 'Pelanggan' : 'Perantara'} Baru</button>
  </div>
  <div class="card" id="clist" style="padding:4px 14px">
    ${active.length ? gnames.map(g => `
      <details class="cl-grp">
        <summary class="cl-grp-hd">${esc(g)} <span class="muted small">${clGroups[g].length}</span></summary>
        ${clGroups[g].map(c => {
          const st = statsOf(c);
          const off = c.active === false || c.deletedAt;
          return `<div class="cl-row" ${off ? 'style="opacity:.55"' : ''}>
            <div class="cl-main">
              <b>${esc(c.name)}</b>
              <span class="muted small">${esc(c.phone || '')}${c.phone && c.address ? ' · ' : ''}${esc(c.address || '')}${c.note ? ' — ' + esc(c.note) : ''}</span>
            </div>
            <div class="cl-stat muted small">${st.count} pesanan<br><b style="color:var(--tx)">${rp(st.total)}</b></div>
            <div class="row" style="gap:4px">
              <button class="btn sm ghost" data-view="${c.id}">Riwayat</button>
              <button class="btn sm ghost" data-edit="${c.id}">Edit</button>
              ${off ? '' : `<button class="btn sm ghost" data-off="${c.id}">Nonaktif</button>`}
            </div>
          </div>`;
        }).join('')}
      </details>`).join('') : empty(tab === 'customer' ? '👤' : '🤝', `Belum ada ${tab === 'customer' ? 'pelanggan' : 'perantara'}`)}
  </div>`;

  el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(el); });
  el.querySelector('#btn-add').onclick = () => editParty(null);
  el.querySelector('#f-q').oninput = e => {
    const q = e.target.value.toLowerCase();
    el.querySelectorAll('#clist .cl-row').forEach(c => c.style.display = c.textContent.toLowerCase().includes(q) ? '' : 'none');
    el.querySelectorAll('#clist .cl-grp').forEach(g => {
      const any = [...g.querySelectorAll('.cl-row')].some(r => r.style.display !== 'none');
      g.style.display = any ? '' : 'none';
      if (q) g.open = any; // saat mencari, buka grup yang punya hasil
    });
  };
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editParty(active.find(c => c.id === b.dataset.edit)));
  el.querySelectorAll('[data-off]').forEach(b => b.onclick = async () => {
    const c = active.find(x => x.id === b.dataset.off);
    if (await confirm(`Nonaktifkan "${c.name}"? Data pesanan lama tetap tersimpan.`, { okText: 'Nonaktifkan' })) {
      const store = tab === 'customer' ? repo.customers : repo.brokers;
      await store.remove(c.id); changed(); toast('Dinonaktifkan', 'ok'); render(el);
    }
  });
  el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => showHistory(b.dataset.view));
}

function editParty(rec) {
  const isCust = tab === 'customer';
  const store = isCust ? repo.customers : repo.brokers;
  const m = openModal({
    title: isCust ? (rec ? 'Edit Pelanggan' : 'Pelanggan Baru') : (rec ? 'Edit Perantara' : 'Perantara Baru'),
    body: `<form id="pf">
      <div class="field"><label>Nama</label><input type="text" name="name" required value="${esc(rec?.name || '')}"></div>
      <div class="frow">
        <div class="field"><label>${isCust ? 'No. WhatsApp' : 'No. Telepon'}</label><input type="tel" name="phone" value="${esc(rec?.phone || '')}"></div>
        <div class="field"><label>Kategori / Grup</label><input type="text" name="group" list="dl-party-grp" value="${esc(rec?.group || '')}" placeholder="mis. Rumah, UM, Langganan"><datalist id="dl-party-grp"></datalist></div>
        ${isCust ? `<div class="field"><label>Alamat</label><input type="text" name="address" value="${esc(rec?.address || '')}"></div>` : ''}
      </div>
      <div class="field"><label>Catatan</label><input type="text" name="note" value="${esc(rec?.note || '')}"></div>
    </form>`,
    footer: `<button class="btn ghost" data-x>Batal</button><button class="btn" data-save>Simpan</button>`,
  });
  // saran kategori yang sudah dipakai
  repo[isCust ? 'customers' : 'brokers'].list().then(list => {
    const dl = m.el.querySelector('#dl-party-grp');
    if (dl) dl.innerHTML = [...new Set(list.map(x => (x.group || '').trim()).filter(Boolean))].map(g => `<option value="${esc(g)}">`).join('');
  });
  m.el.querySelector('[data-x]').onclick = m.close;
  m.el.querySelector('[data-save]').onclick = async () => {
    const fd = formData(m.el.querySelector('#pf'));
    if (!fd.name?.trim()) return toast('Nama wajib diisi', 'err');
    await store.save({ id: rec?.id, name: fd.name.trim(), phone: fd.phone || '', address: fd.address || '', note: fd.note || '', group: (fd.group || '').trim() });
    changed(); toast('Tersimpan ✅', 'ok'); m.close(); render(document.getElementById('view'));
  };
}

async function showHistory(id) {
  const isCust = tab === 'customer';
  const rec = await (isCust ? repo.customers : repo.brokers).get(id);
  if (!rec) return;
  const orders = await repo.orders.list();
  const ords = orders.filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan' &&
    (isCust ? (o.customerId === id || o.legacyCustomerName === rec.name) : (o.brokerId === id || o.legacyBrokerName === rec.name)));
  const items = await db.all('orderItems');
  const cnt = {}; items.forEach(i => cnt[i.orderId] = (cnt[i.orderId] || 0) + i.qty);

  const m = openModal({
    title: `Riwayat — ${rec.name}`,
    wide: true,
    body: `
    <div class="stat mb">
      <div class="sc"><small>Total pesanan</small><b>${ords.length}</b></div>
      <div class="sc gold"><small>Total belanja</small><b>${rp(ords.reduce((s, o) => s + o.total, 0))}</b></div>
      <div class="sc"><small>Sudah dibayar</small><b>${rp(ords.reduce((s, o) => s + o.paidAmount, 0))}</b></div>
      <div class="sc red"><small>Piutang</small><b>${rp(ords.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0))}</b></div>
    </div>
    ${ords.length ? table([
      { label: 'Deadline', render: o => fdShort(o.dueDate) },
      { label: 'Item', render: o => `${cnt[o.id] || 0} porsi` },
      { label: 'Total', num: true, render: o => rp(o.total) },
      { label: 'Bayar', render: o => badge(PAY_STATUS, o.paymentStatus) },
      { label: 'Kerja', render: o => badge(WORK_STATUS, o.workStatus) },
    ], ords.sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1)), { emptyText: 'Belum ada pesanan' }) : empty('🧾', 'Belum ada riwayat pesanan')}`,
    footer: `<button class="btn ghost" data-x>Tutup</button>`,
  });
  m.el.querySelector('[data-x]').onclick = m.close;
}
