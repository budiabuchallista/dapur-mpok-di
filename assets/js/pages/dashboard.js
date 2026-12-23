// pages/dashboard.js
import * as repo from '../repo.js';
import * as db from '../db.js';
import { today, addDays, rp, fdShort, esc, badge, WORK_STATUS, PAY_STATUS, DELIV_STATUS, daysBetween } from '../util.js';
import { table, empty } from '../ui.js';

export const sub = 'Ringkasan operasional hari ini';

function barChart(canvas, labels, values, { color = '#1f8a5b' } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 600, H = 160;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);
  const pad = { l: 34, r: 8, t: 10, b: 22 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = Math.max(1, ...values);
  // grid
  ctx.strokeStyle = '#eee'; ctx.fillStyle = '#999'; ctx.font = '10px sans-serif';
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + ih - (ih * i / 3);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
    ctx.fillText(rp(max * i / 3).replace('Rp ', ''), 2, y + 3);
  }
  const bw = Math.max(6, iw / values.length - 4);
  values.forEach((v, i) => {
    const x = pad.l + (iw / values.length) * i + 2;
    const h = (v / max) * ih;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, pad.t + ih - h, bw, h, [4, 4, 0, 0]); else ctx.rect(x, pad.t + ih - h, bw, h);
    ctx.fill();
    if (labels.length <= 14) {
      ctx.fillStyle = '#777'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(labels[i], x + bw / 2, H - 8);
    }
  });
}

export async function render(el) {
  const t = today();
  const [allOrds, customers, brokers] = await Promise.all([
    repo.orders.list(), repo.customers.list(), repo.brokers.list(),
  ]);
  const ords = allOrds.filter(o => o.workStatus !== 'dibatalkan');
  const custMap = new Map(customers.map(c => [c.id, c.name]));
  const brkMap = new Map(brokers.map(b => [b.id, b.name]));
  const party = o => o.legacyCustomerName || custMap.get(o.customerId) || o.legacyBrokerName || brkMap.get(o.brokerId) || '-';
  const items = await db.all('orderItems');
  const qtyOf = oid => items.filter(i => i.orderId === oid).reduce((s, i) => s + i.qty, 0);

  const todayOrds = ords.filter(o => o.dueDate === t);
  const upcoming = ords.filter(o => o.dueDate > t);
  const omzetToday = todayOrds.reduce((s, o) => s + o.total, 0);
  const paidToday = (await db.all('payments')).filter(p => (p.paidAt || '').slice(0, 10) === t).reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0);
  const piutang = ords.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
  const notDelivered = ords.filter(o => o.deliveryStatus === 'belum_diantar' && o.dueDate <= t).length;
  const notWorked = ords.filter(o => ['menunggu', 'diproses'].includes(o.workStatus) && o.dueDate <= addDays(t, 1)).length;
  const portionsToday = todayOrds.reduce((s, o) => s + qtyOf(o.id), 0);

  // jadwal produksi terdekat
  const prodDates = await repo.production.upcomingDates(5);
  const nextProd = prodDates[0];
  let nextProdInfo = '';
  if (nextProd) {
    const reqs = await repo.productionRequirements(nextProd);
    const totalNeed = reqs.reduce((s, r) => s + r.qty, 0);
    nextProdInfo = `${fdShort(nextProd)} — ${totalNeed} porsi bahan dari ${reqs.length} jenis makanan`;
  }

  // grafik omzet 14 hari (berdasar dueDate)
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const omzetByDay = days.map(d => ords.filter(o => o.dueDate === d).reduce((s, o) => s + o.total, 0));
  const cntByDay = days.map(d => ords.filter(o => o.dueDate === d).length);

  // paket terlaris (30 hari ke depan)
  const monthLater = addDays(t, 30);
  const pkgQty = {};
  for (const it of items) {
    const o = ords.find(x => x.id === it.orderId);
    if (!o || o.dueDate > monthLater) continue;
    pkgQty[it.packageName] = (pkgQty[it.packageName] || 0) + it.qty;
  }
  const topPkg = Object.entries(pkgQty).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // pesanan terbaru & yang perlu dikerjakan
  const recent = [...ords].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 8);
  const todo = ords.filter(o => o.dueDate <= addDays(t, 2) && o.workStatus !== 'selesai' && o.workStatus !== 'dibatalkan').slice(0, 8);

  el.innerHTML = `
  <div class="stat mb">
    <div class="sc link" id="sc-today" title="Lihat pesanan hari ini" style="cursor:pointer"><small>Pesanan hari ini →</small><b>${todayOrds.length}</b></div>
    <div class="sc link" id="sc-upcoming" title="Lihat pesanan mendatang" style="cursor:pointer"><small>Pesanan mendatang →</small><b>${upcoming.length}</b></div>
    <div class="sc gold"><small>Omzet hari ini</small><b>${rp(omzetToday)}</b></div>
    <div class="sc"><small>Pembayaran diterima hari ini</small><b>${rp(paidToday)}</b></div>
    <div class="sc red link" id="sc-piutang" title="Lihat pesanan piutang" style="cursor:pointer"><small>Total piutang →</small><b>${rp(piutang)}</b></div>
    <div class="sc link" id="sc-nodeliv" title="Lihat pesanan belum diantar" style="cursor:pointer"><small>Belum diantar (lewat deadline) →</small><b>${notDelivered}</b></div>
    <div class="sc link" id="sc-notworked" title="Lihat pesanan belum selesai dikerjakan" style="cursor:pointer"><small>Belum selesai dikerjakan →</small><b>${notWorked}</b></div>
    <div class="sc"><small>Porsi produksi hari ini</small><b>${portionsToday}</b></div>
  </div>
  <div class="grid c2 mb">
    <div class="card">
      <h3 class="sec" style="margin-top:0">Omzet 14 hari terakhir</h3>
      <canvas id="cv-omzet" style="width:100%;height:160px"></canvas>
    </div>
    <div class="card">
      <h3 class="sec" style="margin-top:0">Jumlah pesanan 14 hari</h3>
      <canvas id="cv-cnt" style="width:100%;height:160px"></canvas>
    </div>
  </div>
  <div class="grid c2">
    <div class="card">
      <h3 class="sec" style="margin-top:0">Paket terlaris (30 hari)</h3>
      ${topPkg.length ? topPkg.map(([n, q], i) => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--bd)"><span>${i + 1}. ${esc(n)}</span><b>${q} porsi</b></div>`).join('') : empty('📦', 'Belum ada pesanan')}
    </div>
    <div class="card">
      <h3 class="sec" style="margin-top:0">Produksi terdekat</h3>
      ${nextProdInfo ? `<p style="margin:0 0 10px">📅 ${esc(nextProdInfo)}</p><a class="btn sec sm" href="#" onclick="window.APP.go('production');return false">Buka Produksi →</a>` : empty('🍳', 'Belum ada jadwal produksi')}
      <h3 class="sec">Perlu dikerjakan</h3>
      ${todo.length ? todo.map(o => `<div class="row between" style="padding:7px 0;border-bottom:1px solid var(--bd);font-size:13px">
        <span>${esc(party(o) === '-' ? 'Pesanan' : party(o))} <span class="muted">· ${fdShort(o.dueDate)}</span></span>
        <span>${badge(WORK_STATUS, o.workStatus)} ${badge(PAY_STATUS, o.paymentStatus)}</span>
      </div>`).join('') : empty('✅', 'Semua beres')}
    </div>
  </div>
  <h2 class="sec">Pesanan terbaru</h2>
  ${table([
    { label: 'Pelanggan/Perantara', render: o => esc(party(o)) },
    { label: 'Deadline', render: o => fdShort(o.dueDate) },
    { label: 'Total', num: true, render: o => rp(o.total) },
    { label: 'Bayar', render: o => badge(PAY_STATUS, o.paymentStatus) },
    { label: 'Kerja', render: o => badge(WORK_STATUS, o.workStatus) },
    { label: 'Antar', render: o => badge(DELIV_STATUS, o.deliveryStatus) },
  ], recent, { emptyText: 'Belum ada pesanan', onRow: true })}`;

  el.querySelector('#sc-today').onclick = () => window.APP.go('orders', { due: t });
  el.querySelector('#sc-piutang').onclick = () => window.APP.go('orders', { pay: 'piutang' });
  el.querySelector('#sc-upcoming').onclick = () => window.APP.go('orders', { quick: 'upcoming' });
  el.querySelector('#sc-nodeliv').onclick = () => window.APP.go('orders', { quick: 'belum_diantar' });
  el.querySelector('#sc-notworked').onclick = () => window.APP.go('orders', { quick: 'belum_dikerjakan' });

  // gambar grafik setelah DOM masuk
  requestAnimationFrame(() => {
    const c1 = document.getElementById('cv-omzet');
    const c2 = document.getElementById('cv-cnt');
    if (c1) barChart(c1, days.map(d => d.slice(8)), omzetByDay, { color: '#1f8a5b' });
    if (c2) barChart(c2, days.map(d => d.slice(8)), cntByDay, { color: '#f5b301' });
  });
}
