// pages/reports.js — laporan keuangan
import * as repo from '../repo.js';
import * as db from '../db.js';
import { today, rp, fd, fdShort, esc, num, monthOf } from '../util.js';
import { toast, openModal, table, empty, field } from '../ui.js';

export const sub = 'Omzet, pembayaran & rekap per periode';

let R = { mode: 'month', date: today(), from: '', to: '', group: 'package', basis: 'due', sort: 'due' };

function periodRange() {
  const t = today();
  if (R.mode === 'day') return { from: R.date || t, to: R.date || t, label: fd(R.date || t) };
  if (R.mode === 'week') {
    const d = new Date((R.date || t) + 'T00:00');
    const dow = (d.getDay() + 6) % 7; // Senin=0
    const start = new Date(d); start.setDate(d.getDate() - dow);
    const end = new Date(start); end.setDate(start.getDate() + 6);
    const iso = x => x.toISOString().slice(0, 10);
    return { from: iso(start), to: iso(end), label: fd(iso(start)) + ' s/d ' + fd(iso(end)) };
  }
  if (R.mode === 'month') {
    const m = monthOf(R.date || t);
    const from = m + '-01';
    const to = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).toISOString().slice(0, 10);
    return { from, to, label: new Date(from + 'T00:00').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }) };
  }
  if (R.mode === 'year') {
    const y = (R.date || t).slice(0, 4);
    return { from: y + '-01-01', to: y + '-12-31', label: 'Tahun ' + y };
  }
  return { from: R.from, to: R.to, label: (R.from || '…') + ' s/d ' + (R.to || '…') };
}

export async function render(el) {
  const { from, to, label } = periodRange();
  const [orders, items, customers, brokers, payments] = await Promise.all([
    repo.orders.list(), db.all('orderItems'), repo.customers.list(), repo.brokers.list(), db.all('payments'),
  ]);
  const key = R.basis === 'due' ? 'dueDate' : 'orderDate';
  const ords = orders.filter(o => !o.deletedAt && o.workStatus !== 'dibatalkan' &&
    (!from || o[key] >= from) && (!to || o[key] <= to));
  const pays = payments.filter(p => !from || (p.paidAt || '').slice(0, 10) >= from).filter(p => !to || (p.paidAt || '').slice(0, 10) <= to);
  const sorter = { due: (a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0), total: (a, b) => b.total - a.total, newest: (a, b) => (a.createdAt < b.createdAt ? 1 : -1) }[R.sort] || ((a, b) => 0);
  ords.sort(sorter);

  const omzet = ords.reduce((s, o) => s + o.total, 0);
  const cashIn = pays.reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0);
  const piutang = ords.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
  const porsi = items.filter(i => ords.some(o => o.id === i.orderId)).reduce((s, i) => s + i.qty, 0);

  // grup
  const groups = {};
  for (const o of ords) {
    let gkey, gname;
    if (R.group === 'package') {
      // per paket: pecah per item
      for (const it of items.filter(i => i.orderId === o.id)) {
        groups[it.packageName] = groups[it.packageName] || { qty: 0, total: 0 };
        groups[it.packageName].qty += it.qty;
        groups[it.packageName].total += it.unitPrice * it.qty;
      }
      continue;
    } else if (R.group === 'customer') {
      gkey = o.customerId || ('legacy:' + (o.legacyCustomerName || ''));
      gname = o.customer?.name || o.legacyCustomerName || customers.find(c => c.id === o.customerId)?.name || '(Langsung)';
    } else {
      gkey = o.brokerId || ('legacy:' + (o.legacyBrokerName || ''));
      gname = o.broker?.name || o.legacyBrokerName || brokers.find(b => b.id === o.brokerId)?.name || '(Tanpa perantara)';
    }
    groups[gkey] = groups[gkey] || { name: gname, qty: 0, total: 0 };
    groups[gkey].qty += items.filter(i => i.orderId === o.id).reduce((s, i) => s + i.qty, 0);
    groups[gkey].total += o.total;
  }
  const groupRows = Object.values(groups).sort((a, b) => b.total - a.total);

  // rekap pembayaran per metode
  const payByMethod = {};
  pays.forEach(p => { const m = p.method || 'cash'; payByMethod[m] = (payByMethod[m] || 0) + (p.type === 'refund' ? -p.amount : p.amount); });

  el.innerHTML = `
  <div class="card mb">
    <div class="row between">
      <div class="seg" style="margin:0">
        ${[['day', 'Harian'], ['week', 'Mingguan'], ['month', 'Bulanan'], ['year', 'Tahunan'], ['range', 'Rentang']].map(([k, l]) =>
          `<button class="${R.mode === k ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}
      </div>
      <span class="muted small">Urut:</span>
      <select id="r-sort" style="width:auto">
        <option value="due" ${R.sort === 'due' ? 'selected' : ''}>Deadline</option>
        <option value="total" ${R.sort === 'total' ? 'selected' : ''}>Total terbesar</option>
        <option value="newest" ${R.sort === 'newest' ? 'selected' : ''}>Terbaru</option>
      </select>
      <button class="btn sm ghost" id="btn-csv">⬇ CSV</button>
      <button class="btn sm ghost" id="btn-pdf">🖨 PDF</button>
    </div>
    <div class="row mt">
      ${R.mode === 'day' ? `<input type="date" id="r-date" value="${R.date}" style="width:auto">` : ''}
      ${R.mode === 'month' ? `<input type="month" id="r-date" value="${(R.date || today()).slice(0, 7)}" style="width:auto">` : ''}
      ${['week', 'year'].includes(R.mode) ? `<input type="date" id="r-date" value="${R.date}" style="width:auto">` : ''}
      ${R.mode === 'range' ? `<input type="date" id="r-from" value="${R.from}"><span>sd</span><input type="date" id="r-to" value="${R.to}">` : ''}
      <span class="muted small">Berdasarkan:</span>
      <select id="r-basis" style="width:auto"><option value="due" ${R.basis === 'due' ? 'selected' : ''}>Tanggal ambil</option><option value="order" ${R.basis === 'order' ? 'selected' : ''}>Tanggal order</option></select>
    </div>
  </div>

  <div class="stat mb">
    <div class="sc gold"><small>Omzet (${label})</small><b>${rp(omzet)}</b></div>
    <div class="sc"><small>Kas diterima periode ini</small><b>${rp(cashIn)}</b></div>
    <div class="sc red"><small>Piutang outstanding</small><b>${rp(piutang)}</b></div>
    <div class="sc"><small>Pesanan</small><b>${ords.length}</b></div>
    <div class="sc"><small>Total porsi</small><b>${num(porsi)}</b></div>
  </div>

  <div class="grid c2">
    <div class="card">
      <div class="row between"><h3 class="sec" style="margin:0">Rekap per ${R.group === 'package' ? 'Paket' : R.group === 'customer' ? 'Pelanggan' : 'Perantara'}</h3>
        <select id="r-group" style="width:auto">
          <option value="package" ${R.group === 'package' ? 'selected' : ''}>Paket</option>
          <option value="customer" ${R.group === 'customer' ? 'selected' : ''}>Pelanggan</option>
          <option value="broker" ${R.group === 'broker' ? 'selected' : ''}>Perantara</option>
        </select></div>
      <div class="mt">
        ${groupRows.length ? groupRows.map(g => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--bd);font-size:13.5px">
          <span>${esc(g.name || '(tanpa nama)')} <span class="muted small">· ${num(g.qty)} porsi</span></span><b>${rp(g.total)}</b>
        </div>`).join('') : empty('📊', 'Belum ada data pada periode ini')}
      </div>
    </div>
    <div class="card">
      <h3 class="sec" style="margin-top:0">Pembayaran per Metode</h3>
      ${Object.keys(payByMethod).length ? Object.entries(payByMethod).map(([m, v]) => `
        <div class="row between" style="padding:8px 0;border-bottom:1px solid var(--bd)"><span>${m === 'transfer' ? 'Transfer' : 'Cash'}</span><b>${rp(v)}</b></div>`).join('')
        : '<div class="muted small">Belum ada pembayaran pada periode ini</div>'}
      <h3 class="sec">Catatan</h3>
      <p class="muted small" style="margin:0">Omzet = total tagihan pesanan pada periode. Kas diterima = pembayaran yang benar-benar tercatat. Piutang = sisa tagihan yang belum lunas.</p>
    </div>
  </div>`;

  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { R.mode = b.dataset.mode; render(el); });
  const bindDate = () => {
    const d = el.querySelector('#r-date'); if (d) d.onchange = e => { R.date = e.target.value; render(el); };
    const f = el.querySelector('#r-from'), t = el.querySelector('#r-to');
    if (f) f.onchange = e => { R.from = e.target.value; render(el); };
    if (t) t.onchange = e => { R.to = e.target.value; render(el); };
  };
  bindDate();
  const gb = el.querySelector('#r-basis'); if (gb) gb.onchange = e => { R.basis = e.target.value; render(el); };
  const gg = el.querySelector('#r-group'); if (gg) gg.onchange = e => { R.group = e.target.value; render(el); };
  const gs = el.querySelector('#r-sort'); if (gs) gs.onchange = e => { R.sort = e.target.value; render(el); };
  el.querySelector('#btn-csv').onclick = () => exportCsv(ords, items, from, to, label);
  el.querySelector('#btn-pdf').onclick = () => exportPdf(ords, items, from, to, label, groupRows, payByMethod);
}

function exportCsv(ords, items, from, to, label) {
  const header = ['No', 'Pelanggan', 'Perantara', 'Order', 'Deadline', 'Item', 'Qty', 'Harga', 'Subtotal Item', 'Diskon', 'Total', 'Terbayar', 'Sisa', 'Status Bayar', 'Status Kerja'];
  const rows = [];
  ords.forEach((o, i) => {
    const its = items.filter(x => x.orderId === o.id);
    if (!its.length) its.push({ packageName: '-', qty: 0, unitPrice: 0 });
    its.forEach((it, j) => rows.push([
      j === 0 ? i + 1 : '',
      o.customer?.name || o.legacyCustomerName || '',
      o.broker?.name || o.legacyBrokerName || '',
      o.orderDate || '', o.dueDate || '',
      it.packageName, it.qty, it.unitPrice, it.unitPrice * it.qty,
      j === 0 ? o.discount : '', j === 0 ? o.total : '', j === 0 ? o.paidAmount : '',
      j === 0 ? Math.max(0, o.total - o.paidAmount) : '',
      j === 0 ? o.paymentStatus : '', j === 0 ? o.workStatus : '',
    ]));
  });
  const csv = [header, ...rows].map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `laporan-${(from || 'all')}_${(to || '')}.csv`;
  a.click();
  toast('CSV diunduh ✅', 'ok');
}

function exportPdf(ords, items, from, to, label, groupRows, payByMethod) {
  const rowsHtml = ords.map((o, i) => {
    const its = items.filter(x => x.orderId === o.id);
    const itemText = its.map(it => `${it.qty}× ${it.packageName}`).join(', ') || '-';
    return `<tr><td>${i + 1}</td><td>${esc(o.customer?.name || o.legacyCustomerName || '-')}</td><td>${esc(o.broker?.name || o.legacyBrokerName || '-')}</td><td>${o.orderDate || ''}</td><td>${o.dueDate || ''}</td><td>${esc(itemText)}</td><td class="r">${rp(o.total)}</td><td class="r">${rp(o.paidAmount)}</td><td class="r">${rp(Math.max(0, o.total - o.paidAmount))}</td></tr>`;
  }).join('');
  const grpRows = (groupRows || []).map(g => `<tr><td>${esc(g.name || '(tanpa nama)')}</td><td class="r">${num(g.qty)}</td><td class="r">${rp(g.total)}</td></tr>`).join('');
  const payRows = Object.entries(payByMethod || {}).map(([m, v]) => `<tr><td>${m === 'transfer' ? 'Transfer' : 'Cash'}</td><td class="r">${rp(v)}</td></tr>`).join('');
  const omzet = ords.reduce((s, o) => s + o.total, 0);
  const cashIn = Object.values(payByMethod || {}).reduce((s, v) => s + v, 0);
  const piutang = ords.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Laporan ${esc(label)}</title>
<style>body{font:12px/1.5 system-ui,sans-serif;color:#222;padding:24px}h1{font-size:18px}h2{font-size:14px;margin-top:18px}.meta{color:#666;font-size:11px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:left;font-size:11px}td.r,th.r{text-align:right}.sum{display:flex;gap:24px;margin:10px 0;font-size:13px}.sum b{font-size:15px}@media print{button{display:none}}</style></head><body>
<h1>Laporan Keuangan — Dapur Mpok Di</h1>
<div class="meta">Periode: ${esc(label)} (${from || '-'} s/d ${to || '-'}) · Dicetak: ${new Date().toLocaleString('id-ID')} · Sumber: tanggal ${R.basis === 'due' ? 'ambil/antar' : 'order'}</div>
<div class="sum"><span>Omzet: <b>${rp(omzet)}</b></span><span>Kas diterima: <b>${rp(cashIn)}</b></span><span>Piutang: <b>${rp(piutang)}</b></span><span>Pesanan: <b>${ords.length}</b></span></div>
<h2>Rekap per ${R.group === 'package' ? 'Paket' : R.group === 'customer' ? 'Pelanggan' : 'Perantara'}</h2>
<table><tr><th>Nama</th><th class="r">Porsi</th><th class="r">Total</th></tr>${grpRows || '<tr><td colspan="3">Tidak ada data</td></tr>'}</table>
<h2>Pembayaran per Metode</h2>
<table><tr><th>Metode</th><th class="r">Jumlah</th></tr>${payRows || '<tr><td colspan="2">Tidak ada data</td></tr>'}</table>
<h2>Detail Pesanan</h2>
<table><tr><th>No</th><th>Pelanggan</th><th>Perantara</th><th>Order</th><th>Deadline</th><th>Item</th><th class="r">Total</th><th class="r">Terbayar</th><th class="r">Sisa</th></tr>${rowsHtml || '<tr><td colspan="9">Tidak ada data</td></tr>'}</table>
<script>window.onload=()=>window.print()</script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) return toast('Popup diblokir — izinkan popup untuk mencetak', 'err');
  w.document.write(html);
  w.document.close();
}
