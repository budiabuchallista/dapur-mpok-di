// pages/production.js — kebutuhan bahan & checklist produksi
import * as repo from '../repo.js';
import * as db from '../db.js';
import * as sync from '../sync.js';
import { today, addDays, rp, fd, fdShort, esc, num } from '../util.js';
import { toast, confirm, empty } from '../ui.js';

export const sub = 'Siapkan bahan sesuai pesanan per tanggal ambil';

let selDate = today();

export async function render(el) {
  const dates = await repo.production.upcomingDates(21);
  // sertakan hari ini & tanggal yang punya task
  const allDates = [...new Set([today(), ...dates])].sort();
  if (!allDates.includes(selDate)) selDate = allDates[0] || today();

  const task = await repo.production.getTask(selDate);
  const [ordList, customers, brokers] = await Promise.all([
    repo.orders.list({ due: selDate }), repo.customers.list(), repo.brokers.list(),
  ]);
  const ords = ordList.filter(o => o.workStatus !== 'dibatalkan');
  const custMap = new Map(customers.map(c => [c.id, c.name]));
  const brkMap = new Map(brokers.map(b => [b.id, b.name]));
  const party = o => o.legacyCustomerName || custMap.get(o.customerId) || o.legacyBrokerName || brkMap.get(o.brokerId) || 'Pesanan';
  const items = await db.all('orderItems');
  const qtyMap = {};
  items.forEach(i => qtyMap[i.orderId] = (qtyMap[i.orderId] || 0) + i.qty);
  const totalPorsi = ords.reduce((s, o) => s + (qtyMap[o.id] || 0), 0);

  el.innerHTML = `
  <div class="card mb">
    <div class="row between">
      <div>
        <label class="muted small">Tanggal Produksi / Deadline</label>
        <select id="p-date" style="width:auto;min-width:200px;font-weight:700">${allDates.map(d => `<option value="${d}" ${d === selDate ? 'selected' : ''}>${fd(d)}</option>`).join('')}</select>
      </div>
      <div class="right">
        <div class="muted small">Pesanan</div><b style="font-size:20px">${ords.length}</b>
        <div class="muted small">Total porsi</div><b style="font-size:20px;color:var(--green-700)">${totalPorsi}</b>
      </div>
    </div>
    <div class="mt"><div class="row between small"><span>Progress produksi</span><b>${task.progress}%</b></div><div class="pbar"><i style="width:${task.progress}%"></i></div></div>
  </div>

  <div class="card">
    <h3 class="sec" style="margin-top:0">Kebutuhan Bahan</h3>
    ${task.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Bahan</th><th class="num">Kebutuhan</th><th class="num">Disiapkan</th><th>Status</th><th></th></tr></thead><tbody>
      ${task.items.map(it => `
      <tr>
        <td><b>${esc(it.foodName || (it.foodId || ''))}</b></td>
        <td class="num">${num(it.requiredQty)}</td>
        <td class="num">${num(it.preparedQty || 0)}</td>
        <td>${statusBadge(it.status)}</td>
        <td class="right" style="white-space:nowrap">
          <button class="btn sm ${it.status === 'disiapkan' ? 'gold' : 'ghost'}" data-st="${it.id}" data-v="disiapkan">Disiapkan</button>
          <button class="btn sm ${it.status === 'selesai' ? '' : 'sec'}" data-st="${it.id}" data-v="selesai">Selesai</button>
          <button class="btn sm ghost" data-rst="${it.id}" title="Reset">↺</button>
        </td>
      </tr>`).join('')}
    </tbody></table></div>` : empty('🍳', 'Tidak ada kebutuhan bahan — belum ada pesanan untuk tanggal ini')}
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Daftar Pesanan (${ords.length})</h3>
    ${ords.length ? ords.map(o => `<div class="row between" data-oid="${o.id}" title="Klik untuk buka detail & edit pesanan" style="padding:8px 0;border-bottom:1px solid var(--bd);font-size:13.5px;cursor:pointer">
      <span>${esc(party(o))} <span class="muted small">· ${qtyMap[o.id] || 0} porsi</span></span>
      <span>${workBadge(o.workStatus)} ${payBadge(o.paymentStatus)}</span>
    </div>`).join('') : '<div class="muted small">Tidak ada pesanan</div>'}
  </div>`;

  el.querySelectorAll('[data-oid]').forEach(d => d.onclick = () => window.APP.go('orders', { order: d.dataset.oid }));
  el.querySelector('#p-date').onchange = e => { selDate = e.target.value; render(el); };
  el.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
    await repo.production.setItemStatus(b.dataset.st, b.dataset.v);
    sync.markDirty(); render(el);
  });
  el.querySelectorAll('[data-rst]').forEach(b => b.onclick = async () => {
    if (await confirm('Reset status bahan ini?', { okText: 'Reset' })) {
      await repo.production.resetItem(b.dataset.rst); sync.markDirty(); render(el);
    }
  });
}

function workBadge(st) {
  const m = { menunggu: ['b-wait', 'Menunggu'], diproses: ['b-proc', 'Diproses'], siap: ['b-ready', 'Siap'], selesai: ['b-done', 'Selesai'], dibatalkan: ['b-cancel', 'Batal'] };
  const [c, l] = m[st] || m.menunggu;
  return `<span class="badge ${c}">${l}</span>`;
}
function payBadge(st) {
  const m = { belum_bayar: ['b-unpaid', 'Belum bayar'], dp: ['b-dp', 'DP'], lunas: ['b-paid', 'Lunas'] };
  const [c, l] = m[st] || m.belum_bayar;
  return `<span class="badge ${c}">${l}</span>`;
}
function statusBadge(s) {
  const m = { belum: ['b-cancel', 'Belum'], disiapkan: ['b-dp', 'Disiapkan'], selesai: ['b-done', 'Selesai'] };
  const [c, l] = m[s] || m.belum;
  return `<span class="badge ${c}">${l}</span>`;
}
