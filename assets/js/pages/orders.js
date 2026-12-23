// pages/orders.js — manajemen pesanan
import * as repo from '../repo.js';
import * as db from '../db.js';
import * as sync from '../sync.js';
import { today, tmr, rp, fd, fdShort, esc, badge, WORK_STATUS, PAY_STATUS, DELIV_STATUS, uid, nowIso, num, pkgGroups } from '../util.js';
import { toast, openModal, confirm, table, field, empty, statusSelect, formData } from '../ui.js';

export const sub = 'Kelola pesanan masuk & statusnya';

let view = 'list'; // list | form
let F = null;       // state form
let LF = { q: '', due: '', work: '', pay: '', cust: '', brk: '', sort: 'due', quick: '' };
let detailId = null;
let calMonth = '';  // 'YYYY-MM' bulan yang sedang ditampilkan kalender

const changed = () => { sync.markDirty(); };

// ============ LIST ============
async function renderList(el) {
  const piutangMode = LF.pay === 'piutang';
  const [orders, customers, brokers, allRaw] = await Promise.all([
    repo.orders.list({
      q: LF.q || undefined,
      due: LF.due || undefined,
      workStatus: LF.work || undefined,
      paymentStatus: piutangMode ? undefined : (LF.pay || undefined),
      customerId: LF.cust || undefined,
      brokerId: LF.brk || undefined,
    }),
    repo.customers.list(), repo.brokers.list(), db.all('orders'),
  ]);
  const custName = id => (customers.find(c => c.id === id) || {}).name || '';
  const brkName = id => (brokers.find(b => b.id === id) || {}).name || '';
  const party = o => o.legacyCustomerName || custName(o.customerId) || o.legacyBrokerName || brkName(o.brokerId) || '-';
  const sorter = {
    due: (a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0),
    newest: (a, b) => (a.createdAt < b.createdAt ? 1 : -1),
    total: (a, b) => b.total - a.total,
    name: (a, b) => party(a).localeCompare(party(b), 'id'),
  }[LF.sort] || ((a, b) => 0);
  // mode piutang: semua pesanan dengan sisa tagihan > 0 (bukan status bayar tersimpan)
  // mode quick (dari dashboard): 'upcoming' = deadline masa depan, 'belum_diantar' = lewat deadline & belum diantar
  const t = today();
  let base = orders;
  if (piutangMode) base = orders.filter(o => o.workStatus !== 'dibatalkan' && (o.total || 0) - (o.paidAmount || 0) > 0);
  else if (LF.quick === 'upcoming') base = orders.filter(o => o.workStatus !== 'dibatalkan' && o.dueDate > t);
  else if (LF.quick === 'belum_diantar') base = orders.filter(o => o.workStatus !== 'dibatalkan' && o.deliveryStatus === 'belum_diantar' && o.dueDate <= t);
  else if (LF.quick === 'belum_dikerjakan') base = orders.filter(o => o.workStatus !== 'dibatalkan' && ['menunggu', 'diproses'].includes(o.workStatus) && o.dueDate <= tmr());
  base.sort(sorter);
  // default: sembunyikan pesanan selesai/dibatalkan — bisa dilihat lewat filter status kerja.
  // mode khusus (piutang/quick): pesanan selesai tetap ditampilkan — sering kasusnya
  // piutang/pengantaran justru sudah lewat deadline; hanya yang dibatalkan disembunyikan.
  // filter tanggal (klik kalender): pesanan selesai tetap ditampilkan; hanya dibatalkan yang disembunyikan.
  const special = piutangMode || !!LF.quick;
  const visible = LF.work ? base
    : LF.due ? base.filter(o => o.workStatus !== 'dibatalkan')
    : special ? base
    : base.filter(o => !['selesai', 'dibatalkan'].includes(o.workStatus));
  const hiddenDone = base.length - visible.length;
  const piutangSum = piutangMode ? base.reduce((s, o) => s + Math.max(0, (o.total || 0) - (o.paidAmount || 0)), 0) : 0;

  // kalender: status per dueDate (semua pesanan non-batal, lampau & mendatang)
  // merah = semua belum diproses | kuning = ada yang belum selesai | hijau = semua selesai dikerjakan
  const calByDate = {};
  allRaw.forEach(o => {
    if (o.dueDate && !o.deletedAt && o.workStatus !== 'dibatalkan') {
      (calByDate[o.dueDate] = calByDate[o.dueDate] || []).push(o);
    }
  });
  const calCounts = {};
  Object.entries(calByDate).forEach(([d, os]) => {
    let st = 'yellow';
    if (os.every(o => o.workStatus === 'menunggu')) st = 'red';
    else if (os.every(o => o.workStatus === 'selesai')) st = 'green';
    calCounts[d] = { n: os.length, st };
  });
  if (!calMonth) calMonth = (LF.due || today()).slice(0, 7);

  el.innerHTML = `
  <div class="row between mb">
    <div></div>
    <button class="btn" id="btn-new">＋ Pesanan Baru</button>
  </div>
  <div class="card filters">
    <input type="search" id="f-q" placeholder="Cari nama…" value="${esc(LF.q)}" style="min-width:160px">
    <input type="date" id="f-due" value="${esc(LF.due)}" title="Filter deadline">
    <select id="f-work"><option value="">Semua status kerja</option>${Object.entries(WORK_STATUS).map(([k, v]) => `<option value="${k}" ${LF.work === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="f-pay"><option value="">Semua status bayar</option><option value="piutang" ${LF.pay === 'piutang' ? 'selected' : ''}>Piutang (belum lunas)</option>${Object.entries(PAY_STATUS).map(([k, v]) => `<option value="${k}" ${LF.pay === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="f-cust"><option value="">Semua pelanggan</option>${customers.map(c => `<option value="${c.id}" ${LF.cust === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <select id="f-brk"><option value="">Semua perantara</option>${brokers.map(b => `<option value="${b.id}" ${LF.brk === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
    <select id="f-sort" title="Urutkan">
      <option value="due" ${LF.sort === 'due' ? 'selected' : ''}>Deadline</option>
      <option value="newest" ${LF.sort === 'newest' ? 'selected' : ''}>Terbaru</option>
      <option value="total" ${LF.sort === 'total' ? 'selected' : ''}>Total terbesar</option>
      <option value="name" ${LF.sort === 'name' ? 'selected' : ''}>Nama</option>
    </select>
    <button class="btn ghost sm" id="f-reset">Reset</button>
  </div>
  ${calendarHtml(calCounts)}
  ${piutangMode ? `<p class="mb" style="margin-top:-6px"><span class="badge b-unpaid">Piutang</span> <b>${base.length} pesanan</b> · sisa tagihan <b>${rp(piutangSum)}</b></p>` : ''}
  ${LF.quick === 'upcoming' ? `<p class="mb" style="margin-top:-6px"><span class="badge b-proc">Mendatang</span> <b>${base.length} pesanan</b> · deadline setelah hari ini</p>` : ''}
  ${LF.quick === 'belum_diantar' ? `<p class="mb" style="margin-top:-6px"><span class="badge b-notdel">Belum diantar</span> <b>${base.length} pesanan</b> · lewat deadline dan belum diantar</p>` : ''}
  ${LF.quick === 'belum_dikerjakan' ? `<p class="mb" style="margin-top:-6px"><span class="badge b-proc">Belum dikerjakan</span> <b>${base.length} pesanan</b> · deadline hari ini/besok dan belum selesai</p>` : ''}
  ${hiddenDone ? `<p class="muted small mb" style="margin-top:-6px">${hiddenDone} pesanan ${piutangMode || LF.due ? 'dibatalkan' : 'selesai/dibatalkan'} disembunyikan — pilih status kerja untuk melihatnya.</p>` : ''}
  <div id="order-list"></div>`;

  const listEl = el.querySelector('#order-list');
  if (!visible.length) { listEl.innerHTML = empty('🧾', 'Tidak ada pesanan sesuai filter'); }
  else {
    // kelompokkan: pesanan belum lunas -> tanggal deadline (level atas);
    // pesanan lunas -> perantara -> tanggal deadline (bisa dilipat)
    const unpaidOf = o => (o.total || 0) - (o.paidAmount || 0) > 0;
    const unpaidOrds = visible.filter(unpaidOf);
    const paidOrds = visible.filter(o => !unpaidOf(o));
    const brkOf = o => o.legacyBrokerName || brkName(o.brokerId) || o.legacyCustomerName || custName(o.customerId) || 'Lainnya';
    const byBrk = {};
    paidOrds.forEach(o => { const k = brkOf(o); (byBrk[k] = byBrk[k] || []).push(o); });
    const byDateTop = {};
    unpaidOrds.forEach(o => { const d = o.dueDate || '-'; (byDateTop[d] = byDateTop[d] || []).push(o); });
    const allItems = await db.all('orderItems');
    const cnt = {};
    allItems.forEach(i => cnt[i.orderId] = (cnt[i.orderId] || 0) + i.qty);

    const badgeBtn = (map, key, act, oid) => {
      const m = map[key] || { label: key || '-', cls: 'b-cancel' };
      return `<button class="badge ${m.cls} badge-btn" data-act="${act}" data-oid="${oid}" title="Ubah status">${esc(m.label)}</button>`;
    };
    const rowHtml = o => `<tr data-oid="${o.id}" style="cursor:pointer">
      <td><b>${esc(party(o))}</b>${o.note ? `<br><span class="muted small">${esc(o.note)}</span>` : ''}</td>
      <td class="num">${cnt[o.id] || 0} porsi</td>
      <td>${fdShort(o.orderDate)}</td>
      <td class="num"><b>${rp(o.total)}</b></td>
      <td>${badgeBtn(PAY_STATUS, o.paymentStatus, 'pay', o.id)}</td>
      <td>${badgeBtn(WORK_STATUS, o.workStatus, 'work', o.id)}</td>
      <td>${badgeBtn(DELIV_STATUS, o.deliveryStatus, 'deliv', o.id)}</td>
    </tr>`;

    const tblHtml = dOrds => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Pelanggan</th><th class="num">Item</th><th>Order</th><th class="num">Total</th><th>Bayar</th><th>Kerja</th><th>Antar</th></tr></thead>
      <tbody>${dOrds.map(rowHtml).join('')}</tbody></table></div>`;
    const dateGroupHtml = (d, dOrds, sumOf, datesLen) => `<details class="grp-sub" ${datesLen === 1 ? 'open' : ''}>
      <summary><b>${d === '-' ? 'Tanpa tanggal' : fd(d)}</b><span class="muted small">${dOrds.length} pesanan · ${rp(dOrds.reduce((s, o) => s + sumOf(o), 0))}</span></summary>
      ${tblHtml(dOrds)}
    </details>`;
    const brkKeys = Object.keys(byBrk).sort((a, b) => {
      if (a === 'Lainnya') return 1; if (b === 'Lainnya') return -1;
      return a.localeCompare(b, 'id');
    });
    const topDates = Object.keys(byDateTop).sort();
    const unpaidHtml = topDates.map(d => {
      const dOrds = byDateTop[d];
      return `<details class="grp card" open>
        <summary class="grp-hd"><b>${d === '-' ? 'Tanpa tanggal' : fd(d)}</b><span class="muted small">${dOrds.length} pesanan · sisa ${rp(dOrds.reduce((s, o) => s + Math.max(0, (o.total || 0) - (o.paidAmount || 0)), 0))}</span></summary>
        <div class="grp-bd">${tblHtml(dOrds)}</div>
      </details>`;
    }).join('');
    const paidHtml = brkKeys.map(bk => {
      const ords = byBrk[bk];
      const brkTotal = ords.reduce((s, o) => s + o.total, 0);
      const byDate = {};
      ords.forEach(o => { const d = o.dueDate || '-'; (byDate[d] = byDate[d] || []).push(o); });
      const dates = Object.keys(byDate).sort();
      return `<details class="grp card" open>
        <summary class="grp-hd"><b>${esc(bk)}</b><span class="muted small">${ords.length} pesanan · ${rp(brkTotal)}</span></summary>
        <div class="grp-bd">
        ${dates.map(d => dateGroupHtml(d, byDate[d], o => o.total, dates.length)).join('')}
        </div>
      </details>`;
    }).join('');
    listEl.innerHTML =
      (unpaidHtml ? `<h2 class="sec">Belum Lunas</h2>${unpaidHtml}` : '') +
      (paidHtml ? `${unpaidHtml ? '<h2 class="sec">Lunas</h2>' : ''}${paidHtml}` : '');
    listEl.querySelectorAll('tr[data-oid]').forEach(tr => tr.onclick = () => openDetail(tr.dataset.oid));
    listEl.querySelectorAll('.badge-btn').forEach(b => b.onclick = e => {
      e.stopPropagation();
      openStatusPicker(b.dataset.act, b.dataset.oid);
    });
  }

  el.querySelector('#btn-new').onclick = () => openForm();
  const rerenderKeepFocus = () => {
    const ae = document.activeElement;
    const isSearch = ae && ae.id === 'f-q';
    const pos = isSearch ? ae.selectionStart : null;
    renderList(el).then(() => {
      if (isSearch) {
        const inp = el.querySelector('#f-q');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) { } }
      }
    });
  };
  const bind = (id, key, ev = 'change') => el.querySelector(id)[ev === 'input' ? 'oninput' : 'onchange'] = e => { LF[key] = e.target.value; if (ev === 'input') { clearTimeout(bind._t); bind._t = setTimeout(rerenderKeepFocus, 350); } else renderList(el); };
  bind('#f-q', 'q', 'input'); bind('#f-due', 'due'); bind('#f-work', 'work'); bind('#f-pay', 'pay'); bind('#f-cust', 'cust'); bind('#f-brk', 'brk'); bind('#f-sort', 'sort');
  el.querySelector('#f-reset').onclick = () => { LF = { q: '', due: '', work: '', pay: '', cust: '', brk: '', sort: 'due', quick: '' }; renderList(el); };

  // kalender
  el.querySelector('#cal-prev').onclick = () => { calMonth = shiftMonth(calMonth, -1); renderList(el); };
  el.querySelector('#cal-next').onclick = () => { calMonth = shiftMonth(calMonth, 1); renderList(el); };
  el.querySelector('.cal').onclick = e => {
    const b = e.target.closest('.cal-d'); if (!b) return;
    const d = b.dataset.cal;
    LF.due = (LF.due === d) ? '' : d; // klik tanggal terpilih lagi = hapus filter
    renderList(el);
  };
}

// Kalender bulan dengan penanda tanggal yang punya pesanan
function calendarHtml(counts) {
  const [y, m] = calMonth.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const startDow = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Senin = 0
  const t = today();
  const mm = String(m).padStart(2, '0');
  let cells = '';
  for (let i = 0; i < startDow; i++) cells += '<span></span>';
  for (let d = 1; d <= dim; d++) {
    const ds = `${y}-${mm}-${String(d).padStart(2, '0')}`;
    const s = counts[ds];
    const n = s ? s.n : 0;
    const stLbl = { red: 'belum diproses', yellow: 'ada yang belum selesai', green: 'semua selesai' }[s ? s.st : ''] || 'Tidak ada pesanan';
    cells += `<button type="button" class="cal-d${s ? ' st-' + s.st : ''}${ds === LF.due ? ' sel' : ''}${ds === t ? ' today' : ''}" data-cal="${ds}" title="${n ? n + ' pesanan — ' + stLbl : 'Tidak ada pesanan'}"><i>${d}</i>${n ? `<b>${n > 99 ? '99+' : n}</b><u class="cal-bar"></u>` : ''}</button>`;
  }
  const title = new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  return `<div class="card cal-card">
    <div class="row between cal-hd">
      <button type="button" class="icon-btn sm" id="cal-prev" title="Bulan sebelumnya">‹</button>
      <b style="text-transform:capitalize">${title}</b>
      <button type="button" class="icon-btn sm" id="cal-next" title="Bulan berikutnya">›</button>
    </div>
    <div class="cal">
      ${['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(w => `<span class="cal-wd">${w}</span>`).join('')}
      ${cells}
    </div>
  </div>`;
}

function shiftMonth(mm, delta) {
  const [y, m] = mm.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Popup cepat ubah status langsung dari list (tanpa buka detail)
async function openStatusPicker(act, oid) {
  if (act === 'pay') return openDetail(oid); // pembayaran butuh detail (jumlah/tipe)
  const o = await repo.orders.get(oid);
  if (!o) return;
  const isWork = act === 'work';
  const map = isWork ? WORK_STATUS : DELIV_STATUS;
  const field = isWork ? 'workStatus' : 'deliveryStatus';
  const cur = o[field];
  const m = openModal({
    title: isWork ? 'Ubah Status Kerja' : 'Ubah Status Antar',
    body: `<div style="display:flex;flex-direction:column;gap:8px">${Object.entries(map).map(([k, v]) =>
      `<button class="btn ${k === cur ? 'on' : 'ghost'}" data-s="${k}" style="justify-content:flex-start">${v.label}</button>`).join('')}</div>`,
    footer: `<button class="btn ghost" data-x>Tutup</button>`,
  });
  m.el.querySelector('[data-x]').onclick = m.close;
  m.el.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => {
    await repo.orders.update(oid, { [field]: b.dataset.s });
    changed(); toast('Status diperbarui', 'ok');
    m.close();
    if (view === 'list') renderList(document.getElementById('view'));
  });
}

// ============ FORM ============
async function openForm(orderId = null) {
  view = 'form';
  const [pkgs, foods, customers, brokers] = await Promise.all([
    repo.packages.list({ activeOnly: true }), repo.foods.list(), repo.customers.list(), repo.brokers.list(),
  ]);
  const editing = orderId ? await repo.orders.get(orderId) : null;
  F = {
    id: editing?.id || null,
    orderDate: editing?.orderDate || today(),
    dueDate: editing?.dueDate || tmr(),
    customerId: editing?.customerId || '',
    brokerId: editing?.brokerId || '',
    customerName: editing?.customer?.name || editing?.legacyCustomerName || '',
    brokerName: editing?.broker?.name || editing?.legacyBrokerName || '',
    legacyCustomerName: editing?.legacyCustomerName || '',
    legacyBrokerName: editing?.legacyBrokerName || '',
    note: editing?.note || '',
    discount: editing?.discount || 0,
    paymentMethod: editing?.paymentMethod || 'cash',
    deliveryStatus: editing?.deliveryStatus || 'belum_diantar',
    qty: {}, components: {},
  };
  if (editing) {
    for (const it of editing.items) {
      if (it.packageId) {
        F.qty[it.packageId] = (F.qty[it.packageId] || 0) + it.qty;
        if (it.componentsOverride) {
          F.components[it.packageId] = it.components || [];
          F._override = F._override || {};
          F._override[it.packageId] = true;
        } else {
          F.components[it.packageId] = null;
        }
      }
    }
    // sertakan paket yang sudah nonaktif tapi masih ada di pesanan ini
    const have = new Set(pkgs.map(p => p.id));
    for (const it of editing.items) {
      if (it.packageId && !have.has(it.packageId)) {
        const p = await repo.packages.get(it.packageId);
        if (p) { pkgs.push({ ...p, _inactive: true }); have.add(p.id); }
      }
    }
  }
  renderForm(document.getElementById('view'), { pkgs, foods, customers, brokers, editing });
}

// components = total qty per food untuk satu baris (lineQty porsi)
function pkgComponentsFor(pkg, lineQty, selectedFoodIds, foods) {
  const itemQty = new Map((pkg.items || []).map(i => [i.foodId, +i.qty || 1]));
  const foodName = new Map((foods || []).map(f => [f.id, f.name]));
  const ids = selectedFoodIds ?? [...itemQty.keys()];
  const out = [];
  for (const fid of ids) {
    const per = itemQty.get(fid) ?? 1;
    const name = foodName.get(fid) || (pkg.items.find(i => i.foodId === fid)?.food?.name) || fid;
    out.push({ foodId: fid, foodName: name, qty: per * lineQty });
  }
  return out;
}

function renderForm(el, ctx) {
  const { pkgs, foods, customers, brokers, editing } = ctx;
  const groups = pkgGroups(pkgs);

  el.innerHTML = `
  <div class="card">
    <h3 class="sec" style="margin-top:0">${editing ? 'Edit Pesanan' : 'Pesanan Baru'}</h3>
    <form id="of">
      <div class="frow">
        <div class="field"><label>Tanggal Order</label><input type="date" name="orderDate" value="${F.orderDate}" required></div>
        <div class="field"><label>Tanggal Ambil/Antar</label><input type="date" name="dueDate" value="${F.dueDate}" required></div>
      </div>
      <div class="frow">
        <div class="field"><label>Perantara</label>
          <input type="text" name="brokerName" data-suggest="broker" value="${esc(F.brokerName || '')}" placeholder="Ketik nama perantara" autocomplete="off">
          <div class="suggest" data-sg="broker" hidden></div>
          ${F.legacyBrokerName && !F.brokerId ? `<div class="hint">Data lama: ${esc(F.legacyBrokerName)}</div>` : ''}
        </div>
        <div class="field"><label>Pelanggan</label>
          <input type="text" name="customerName" data-suggest="customer" value="${esc(F.customerName || '')}" placeholder="Ketik nama pelanggan" autocomplete="off">
          <div class="suggest" data-sg="customer" hidden></div>
          ${F.legacyCustomerName && !F.customerId ? `<div class="hint">Data lama: ${esc(F.legacyCustomerName)}</div>` : ''}
        </div>
      </div>
      <div class="field"><label>Catatan</label><input type="text" name="note" value="${esc(F.note)}" placeholder="contoh: Ayamnya paha bawah"></div>
      <div class="field"><label>Diskon (Rp)</label><input type="number" name="discount" min="0" value="${F.discount || ''}" placeholder="0"></div>
    </form>
  </div>

  <div class="sticky-total">
    <div class="sticky-inner">
    <div class="card" style="padding:10px 14px">
      <div class="row between">
        <span class="muted small">Subtotal <b id="f-sub" style="color:var(--tx)">${rp(subtotal())}</b></span>
        <span class="muted small">Diskon <b id="f-disc" style="color:var(--tx)">- ${rp(F.discount || 0)}</b></span>
        <span>Total <b id="f-total" style="font-size:18px;color:var(--green-700)">${rp(total())}</b></span>
      </div>
    </div>
    <div class="row mt">
      <button class="btn ghost" id="f-back">← Kembali</button>
      <button class="btn lg" id="f-save" style="flex:1">${editing ? 'Simpan Perubahan' : 'Simpan Pesanan'}</button>
    </div>
    </div>
  </div>

  <h2 class="sec">Pilih Paket</h2>
  <div id="pkg-groups"></div>
  <div id="pkg-custom"></div>`;

  function subtotal() {
    return pkgs.reduce((s, p) => s + (F.qty[p.id] || 0) * p.price, 0);
  }
  function total() { return Math.max(0, subtotal() - (+F.discount || 0)); }
  function refreshTotals() {
    const sub = el.querySelector('#f-sub'), tt = el.querySelector('#f-total'), ds = el.querySelector('#f-disc');
    if (sub) sub.textContent = rp(subtotal());
    if (tt) tt.textContent = rp(total());
    if (ds) ds.textContent = '- ' + rp(F.discount || 0);
    renderCustom();
  }

  // render grup paket
  const gg = el.querySelector('#pkg-groups');
  gg.innerHTML = groups.map((g, gi) => `
    <details class="card" ${groups.length === 1 ? 'open' : ''} style="padding:10px 14px">
      <summary style="cursor:pointer;font-weight:700;color:var(--green-700)">${g.color ? `<span style="display:inline-block;width:12px;height:12px;border-radius:4px;background:${esc(g.color)};margin-right:8px;vertical-align:-1px"></span>` : ''}${esc(g.name)} <span class="muted small" id="cnt-${gi}"></span></summary>
      <div class="grid c2 mt">
        ${g.list.map(p => `
        <div class="card pkg-card${F.qty[p.id] ? ' sel' : ''}" data-pkg="${p.id}" style="--pc:${esc(p.color || '#1f8a5b')};padding:12px;border-left:5px solid ${esc(p.color || '#1f8a5b')};cursor:pointer">
          <div class="row between"><b>${esc(p.name)}</b><b style="color:var(--green-700)">${rp(p.price)}</b></div>
          <div class="muted small mt" style="min-height:32px">${p.items.map(i => esc(i.food?.name || '')).filter(Boolean).join(', ') || 'Tanpa rincian'}</div>
          <div class="row mt" style="gap:8px">
            <button type="button" class="btn ghost sm" data-dec="${p.id}">−</button>
            <input type="number" min="0" step="1" inputmode="numeric" value="${F.qty[p.id] || 0}" data-qty="${p.id}" style="width:70px;text-align:center;padding:6px">
            <button type="button" class="btn ghost sm" data-inc="${p.id}">＋</button>
            <button type="button" class="btn ghost sm pkg-clear" data-clear="${p.id}" ${F.qty[p.id] ? '' : 'hidden'} title="Hapus paket ini dari pesanan">✕</button>
          </div>
        </div>`).join('')}
      </div>
    </details>`).join('') || empty('📦', 'Belum ada paket aktif — buat di menu Paket');

  // update counter per grup
  function refreshGroupCounts() {
    groups.forEach((g, gi) => {
      const n = g.list.reduce((s, p) => s + (F.qty[p.id] || 0), 0);
      const elc = gg.querySelector(`#cnt-${gi}`);
      if (elc) elc.textContent = n ? `· ${n} porsi` : '';
    });
  }

  function syncPkgCard(id) {
    const card = gg.querySelector(`.pkg-card[data-pkg="${CSS.escape(id)}"]`);
    if (!card) return;
    const q = F.qty[id] || 0;
    const inp = card.querySelector('[data-qty]');
    if (inp && +inp.value !== q) inp.value = q;
    card.classList.toggle('sel', q > 0);
    const clr = card.querySelector('[data-clear]');
    if (clr) clr.hidden = q <= 0;
  }

  gg.addEventListener('click', e => {
    const b = e.target.closest('[data-inc],[data-dec],[data-clear]');
    if (b) {
      const id = b.dataset.inc || b.dataset.dec || b.dataset.clear;
      if (b.hasAttribute('data-clear')) F.qty[id] = 0;
      else {
        const d = b.dataset.inc ? 1 : -1;
        F.qty[id] = Math.max(0, (F.qty[id] || 0) + d);
      }
      syncPkgCard(id); refreshTotals(); refreshGroupCounts();
      return;
    }
    // klik kartu paket = tambah 1 porsi (input & tombol tidak ikut)
    const card = e.target.closest('.pkg-card');
    if (card && !e.target.closest('input,button,a,select,textarea,label')) {
      const id = card.dataset.pkg;
      F.qty[id] = (F.qty[id] || 0) + 1;
      syncPkgCard(id); refreshTotals(); refreshGroupCounts();
    }
  });
  gg.addEventListener('input', e => {
    const inp = e.target.closest('[data-qty]');
    if (!inp) return;
    const id = inp.dataset.qty;
    F.qty[id] = Math.max(0, Math.floor(+inp.value || 0));
    syncPkgCard(id); refreshTotals(); refreshGroupCounts();
  });

  // kustomisasi isi per paket terpilih
  const custEl = el.querySelector('#pkg-custom');
  function renderCustom() {
    const sel = pkgs.filter(p => (F.qty[p.id] || 0) > 0);
    if (!sel.length) { custEl.innerHTML = ''; return; }
    custEl.innerHTML = `<h2 class="sec">Sesuaikan Isi Paket</h2><div class="card">
      <p class="muted small" style="margin-top:0">Kosongkan centang untuk isi khusus per pesanan. Perubahan tidak mengubah harga.</p>
      ${sel.map(p => {
        const cur = F.components[p.id]; // null = ikut paket default
        const checked = cur === null || cur === undefined ? new Set(p.items.map(i => i.foodId)) : new Set(cur.map(c => c.foodId));
        return `<div style="border-top:1px solid var(--bd);padding-top:10px;margin-top:10px">
          <b>${esc(p.name)}</b> <span class="muted small">· ${F.qty[p.id]} porsi${p._inactive ? ' · nonaktif' : ''}</span>
          <div class="row mt" style="gap:6px">
            ${foods.map(f => `<label class="chk" style="background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:6px 10px;font-size:12.5px"><input type="checkbox" data-cust="${p.id}" data-food="${f.id}" ${checked.has(f.id) ? 'checked' : ''}> ${esc(f.name)}</label>`).join('')}
          </div>
        </div>`;
      }).join('')}
    </div>`;
    custEl.querySelectorAll('[data-cust]').forEach(cb => {
      cb.onchange = () => {
        const pid = cb.dataset.cust, fid = cb.dataset.food;
        const pkg = pkgs.find(p => p.id === pid);
        // bangun set terpilih dari checkbox saat ini
        const set = new Set([...custEl.querySelectorAll(`[data-cust="${pid}"]:checked`)].map(x => x.dataset.food));
        F.components[pid] = pkgComponentsFor(pkg, F.qty[pid] || 1, set, foods);
        F._override = F._override || {};
        F._override[pid] = true;
      };
    });
    // inisialisasi components null -> default null (ikuti paket)
  }
  renderCustom();
  refreshGroupCounts();

  // saran nama perantara/pelanggan + hapus nama dari daftar
  bindSuggest(el, 'broker', brokers, customers);
  bindSuggest(el, 'customer', customers, brokers);

  el.querySelector('#f-back').onclick = () => { view = 'list'; renderList(el); };
  el.querySelector('#f-save').onclick = async () => {
    const fd2 = formData(el.querySelector('#of'));
    const items = pkgs.filter(p => (F.qty[p.id] || 0) > 0).map(p => {
      const isOverride = !!F._override?.[p.id];
      let components;
      if (isOverride) {
        const set = new Set([...el.querySelectorAll(`#pkg-custom [data-cust="${p.id}"]:checked`)].map(x => x.dataset.food));
        components = pkgComponentsFor(p, F.qty[p.id], set, foods);
      } else {
        components = pkgComponentsFor(p, F.qty[p.id], null, foods);
      }
      return { packageId: p.id, qty: F.qty[p.id], components, componentsOverride: isOverride };
    });
    if (!items.length) return toast('Pilih minimal satu paket', 'err');
    // resolve nama perantara/pelanggan: cocokkan ke master, kalau tidak ada simpan sebagai nama legacy
    const brkName = (fd2.brokerName || '').trim();
    const custName = (fd2.customerName || '').trim();
    const findByName = (arr, n) => n ? arr.find(x => (x.name || '').trim().toLowerCase() === n.toLowerCase()) : null;
    const brkMatch = findByName(brokers, brkName);
    const custMatch = findByName(customers, custName);
    const payload = {
      orderDate: fd2.orderDate, dueDate: fd2.dueDate,
      customerId: custMatch?.id || null, brokerId: brkMatch?.id || null,
      legacyCustomerName: custName, legacyBrokerName: brkName,
      note: fd2.note || '', discount: Math.max(0, +fd2.discount || 0),
      items,
    };
    try {
      if (editing) await repo.orders.update(editing.id, payload);
      else await repo.orders.create(payload);
      changed();
      toast(editing ? 'Pesanan diperbarui ✅' : 'Pesanan tersimpan ✅', 'ok');
      view = 'list'; renderList(el);
    } catch (e) { toast(e.message || 'Gagal menyimpan', 'err'); }
  };
  refreshTotals();
}

// Saran nama (perantara/pelanggan) — dropdown custom dengan tombol hapus per nama
function bindSuggest(el, kind, items) {
  const input = el.querySelector(`input[data-suggest="${kind}"]`);
  const box = el.querySelector(`.suggest[data-sg="${kind}"]`);
  if (!input || !box) return;
  const label = kind === 'broker' ? 'perantara' : 'pelanggan';
  const store = kind === 'broker' ? repo.brokers : repo.customers;

  const render = () => {
    const q = input.value.trim().toLowerCase();
    const list = items.filter(x => !q || (x.name || '').toLowerCase().includes(q));
    box.innerHTML = list.length
      ? list.map(x => `<div class="sg-item" data-v="${esc(x.name)}" data-id="${x.id}"><span>${esc(x.name)}</span><button type="button" class="sg-del" title="Hapus dari daftar">✕</button></div>`).join('')
      : '<div class="sg-empty">Tidak ada nama</div>';
    box.hidden = false;
  };
  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  document.addEventListener('click', e => {
    if (e.target !== input && !box.contains(e.target)) box.hidden = true;
  });
  box.addEventListener('click', async e => {
    const del = e.target.closest('.sg-del');
    if (del) {
      e.preventDefault(); e.stopPropagation();
      const item = del.closest('.sg-item');
      const name = item.dataset.v;
      if (await confirm(`Hapus "${name}" dari daftar ${label}? Nama tetap tersimpan di pesanan lama.`, { okText: 'Hapus', danger: true })) {
        await store.remove(item.dataset.id);
        const i = items.findIndex(x => x.id === item.dataset.id);
        if (i >= 0) items.splice(i, 1);
        changed(); render(); toast('Dihapus dari daftar ✅', 'ok');
      }
      return;
    }
    const it = e.target.closest('.sg-item');
    if (it) { input.value = it.dataset.v; box.hidden = true; input.focus(); }
  });
}

// ============ DETAIL ============
async function openDetail(id) {
  const o = await repo.orders.get(id);
  if (!o) return;
  const foods = await repo.foods.list();
  const foodName = fid => (foods.find(f => f.id === fid) || {}).name || fid;
  const custName = o.customer?.name || o.legacyCustomerName || '';
  const brkName = o.broker?.name || o.legacyBrokerName || '';
  const logs = (await db.where('auditLogs', 'entity', 'orders')).filter(l => l.entityId === id).slice(-10).reverse();

  const m = openModal({
    title: `Pesanan #${id.slice(-6)}`,
    wide: true,
    body: `
    <div class="row between mb">
      <div>${badge(WORK_STATUS, o.workStatus)} ${badge(PAY_STATUS, o.paymentStatus)} ${badge(DELIV_STATUS, o.deliveryStatus)}</div>
      <span class="muted small">v${o.version || 1}</span>
    </div>
    <div class="grid c2 mb">
      <div><div class="muted small">Perantara</div><b>${esc(brkName || '-')}</b></div>
      <div><div class="muted small">Pelanggan</div><b>${esc(custName || '-')}</b></div>
      <div><div class="muted small">Tanggal Order</div>${fd(o.orderDate)}</div>
      <div><div class="muted small">Deadline</div>${fd(o.dueDate)}</div>
      <div><div class="muted small">Metode Bayar</div>${o.paymentMethod === 'transfer' ? 'Transfer' : 'Cash'}</div>
      <div><div class="muted small">Dibuat</div><span class="small muted">${(o.createdAt || '').slice(0, 16).replace('T', ' ')}</span></div>
    </div>
    ${o.note ? `<div class="card" style="background:var(--gold-100);border-color:#ecd9a0"><b>Catatan:</b> ${esc(o.note)}</div>` : ''}
    <h3 class="sec">Item Pesanan</h3>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead><tbody>
      ${o.items.map(it => `<tr>
        <td><b>${esc(it.packageName)}</b>${it.components?.length ? `<br><span class="muted small">Isi: ${it.components.map(c => esc(foodName(c.foodId)) + ' ' + c.qty).join(', ')}</span>` : ''}${it.note ? `<br><span class="muted small">${esc(it.note)}</span>` : ''}</td>
        <td class="num">${it.qty}</td><td class="num">${rp(it.unitPrice)}</td><td class="num"><b>${rp(it.unitPrice * it.qty)}</b></td>
      </tr>`).join('')}
    </tbody></table></div>
    <div class="row between mt"><span>Subtotal</span><b>${rp(o.subtotal)}</b></div>
    ${o.discount ? `<div class="row between"><span>Diskon</span><b>− ${rp(o.discount)}</b></div>` : ''}
    <div class="row between"><b>Total</b><b style="font-size:18px;color:var(--green-700)">${rp(o.total)}</b></div>
    <div class="row between mt"><span>Terbayar</span><b>${rp(o.paidAmount)}</b></div>
    <h3 class="sec">Pembayaran</h3>
    <div id="pay-list">${o.payments.length ? o.payments.map(p => `
      <div class="row between" style="padding:7px 0;border-bottom:1px solid var(--bd);font-size:13px">
        <span>${p.type === 'dp' ? 'DP' : p.type === 'refund' ? 'Refund' : 'Pelunasan'} · ${p.method === 'transfer' ? 'Transfer' : 'Cash'} ${p.note ? '· ' + esc(p.note) : ''}<br><span class="muted small">${(p.paidAt || '').slice(0, 16).replace('T', ' ')}</span></span>
        <span class="row" style="gap:6px"><b class="${p.type === 'refund' ? '' : ''}">${p.type === 'refund' ? '−' : ''}${rp(p.amount)}</b><button class="icon-btn sm" data-delpay="${p.id}" title="Hapus">✕</button></span>
      </div>`).join('') : '<div class="muted small">Belum ada pembayaran tercatat</div>'}</div>
    ${o.paymentStatus !== 'lunas' ? `<div class="row mt" style="flex-wrap:wrap;align-items:center">
      <span class="muted small">Sisa tagihan: <b>${rp(Math.max(0, o.total - o.paidAmount))}</b></span>
      <button class="btn sm gold" data-paymethod="cash">✓ Lunasi Cash</button>
      <button class="btn sm sec" data-paymethod="transfer">✓ Lunasi Transfer</button>
    </div>` : ''}
    <h3 class="sec">Status Kerja</h3>
    <div class="row" style="flex-wrap:wrap;gap:8px" id="st-work-grp">
      ${Object.entries(WORK_STATUS).map(([k, v]) => `<button class="btn sm ${o.workStatus === k ? 'on' : 'ghost'}" data-w="${k}">${v.label}</button>`).join('')}
    </div>
    <h3 class="sec">Status Antar</h3>
    <div class="row" style="flex-wrap:wrap;gap:8px" id="st-deliv-grp">
      ${Object.entries(DELIV_STATUS).map(([k, v]) => `<button class="btn sm ${o.deliveryStatus === k ? 'on' : 'ghost'}" data-d="${k}">${v.label}</button>`).join('')}
    </div>
    ${logs.length ? `<h3 class="sec">Riwayat Perubahan</h3>${logs.map(l => `<div class="muted small" style="padding:4px 0">${(l.at || '').slice(0, 16).replace('T', ' ')} — ${esc(l.action)} ${esc(l.detail || '')}</div>`).join('')}` : ''}
    `,
    footer: `
      <button class="btn ghost" data-act="close">Tutup</button>
      <button class="btn ghost" data-act="dup">Duplikat</button>
      <button class="btn sec" data-act="edit">Edit Pesanan</button>
      <button class="btn danger" data-act="del">Hapus</button>`,
  });

  m.el.querySelector('[data-act="close"]').onclick = m.close;
  m.el.querySelector('[data-act="edit"]').onclick = async () => { m.close(); openForm(id); };
  m.el.querySelector('[data-act="dup"]').onclick = async () => {
    await repo.orders.duplicate(id); changed(); toast('Pesanan diduplikasi ✅', 'ok'); m.close(); renderList(document.getElementById('view'));
  };
  m.el.querySelector('[data-act="del"]').onclick = async () => {
    if (await confirm('Hapus pesanan ini? Tindakan tidak dapat dibatalkan.', { danger: true, okText: 'Hapus' })) {
      await repo.orders.remove(id); changed(); toast('Pesanan dihapus', 'ok'); m.close(); renderList(document.getElementById('view'));
    }
  };
  // status sebagai tombol — klik langsung simpan
  const setStatus = async patch => {
    await repo.orders.update(id, patch);
    changed(); toast('Status diperbarui', 'ok');
    if (view === 'list') renderList(document.getElementById('view'));
    m.close(); openDetail(id);
  };
  m.el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => {
    if (b.classList.contains('on')) return;
    setStatus({ workStatus: b.dataset.w });
  });
  m.el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    if (b.classList.contains('on')) return;
    setStatus({ deliveryStatus: b.dataset.d });
  });
  m.el.querySelectorAll('[data-paymethod]').forEach(b => b.onclick = async () => {
    const sisa = Math.max(0, o.total - o.paidAmount);
    if (sisa <= 0) return toast('Tidak ada sisa tagihan', 'err');
    await repo.orders.addPayment(id, { amount: sisa, type: 'pelunasan', method: b.dataset.paymethod });
    changed(); toast('Pembayaran dicatat ✅', 'ok'); m.close(); openDetail(id);
  });
  m.el.querySelectorAll('[data-delpay]').forEach(b => b.onclick = async () => {
    if (await confirm('Hapus catatan pembayaran ini?', { danger: true })) {
      await repo.orders.removePayment(b.dataset.delpay); changed(); toast('Dihapus', 'ok'); m.close(); openDetail(id);
    }
  });
}

// ============ ROUTER ============
export async function render(el, params = {}) {
  if (params.quick !== undefined) {
    view = 'list';
    LF = { q: '', due: '', work: '', pay: '', cust: '', brk: '', sort: 'due', quick: params.quick || '' };
  } else if (params.pay !== undefined) {
    view = 'list';
    LF = { q: '', due: '', work: '', pay: params.pay || '', cust: '', brk: '', sort: 'due', quick: '' };
  } else if (params.due !== undefined) {
    view = 'list';
    LF = { q: '', due: params.due || '', work: '', pay: '', cust: '', brk: '', sort: 'due', quick: '' };
    calMonth = (params.due || today()).slice(0, 7);
  }
  if (params.order) view = 'list'; // dibuka dari halaman lain — pastikan mode list
  if (view === 'form') return renderForm(el, await formCtx());
  await renderList(el);
  // dibuka dari halaman lain (mis. Produksi) — langsung tampilkan detail pesanan
  if (params.order) openDetail(params.order);
}
async function formCtx() {
  const [pkgs, foods, customers, brokers] = await Promise.all([
    repo.packages.list({ activeOnly: true }), repo.foods.list(), repo.customers.list(), repo.brokers.list(),
  ]);
  const editing = F?.id ? await repo.orders.get(F.id) : null;
  return { pkgs, foods, customers, brokers, editing };
}
