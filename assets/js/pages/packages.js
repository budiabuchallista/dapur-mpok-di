// pages/packages.js — master paket & komposisi
import * as repo from '../repo.js';
import * as db from '../db.js';
import * as sync from '../sync.js';
import { rp, esc, num, uid, pkgGroupName, pkgGroups } from '../util.js';
import { toast, openModal, confirm, empty, field, formData } from '../ui.js';

export const sub = 'Kelola paket, harga & komposisi bahan';

const COLORS = ['#1f8a5b', '#f5b301', '#e8590c', '#d6453d', '#d6336c', '#7048e8', '#1c7ed6', '#0c8599', '#2f9e44', '#7950f2', '#1098ad', '#c2255c'];
const changed = () => sync.markDirty();

export async function render(el) {
  const [pkgs, foods] = await Promise.all([repo.packages.list(), repo.foods.list()]);
  const groups = pkgGroups(pkgs);

  el.innerHTML = `
  <div class="row between mb">
    <div class="muted small">${pkgs.filter(p => p.active && !p.deletedAt).length} paket aktif · ${foods.filter(f => f.active && !f.deletedAt).length} makanan aktif</div>
    <button class="btn" id="btn-add">＋ Paket Baru</button>
  </div>
  ${pkgs.length ? groups.map(g => `
    <h2 class="sec">${g.color ? `<span style="display:inline-block;width:13px;height:13px;border-radius:4px;background:${esc(g.color)};margin-right:8px;vertical-align:-1px"></span>` : ''}${esc(g.name)}</h2>
    <div class="pkg-grid">
      ${g.list.map(p => packageCard(p, foods)).join('')}
    </div>`).join('') : empty('📦', 'Belum ada paket — klik "Paket Baru" untuk mulai')}
  <div id="modal-root-inline"></div>`;

  el.querySelector('#btn-add').onclick = () => editPackage(null, foods);
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editPackage(pkgs.find(p => p.id === b.dataset.edit), foods));
  el.querySelectorAll('[data-dup]').forEach(b => b.onclick = async () => { await repo.packages.duplicate(b.dataset.dup); changed(); toast('Paket diduplikasi ✅', 'ok'); render(el); });
  el.querySelectorAll('[data-off]').forEach(b => b.onclick = async () => {
    const p = pkgs.find(x => x.id === b.dataset.off);
    if (await confirm(`Nonaktifkan paket "${p.name}"? Pesanan lama tetap aman.`, { okText: 'Nonaktifkan' })) {
      await repo.packages.remove(p.id); changed(); toast('Paket dinonaktifkan', 'ok'); render(el);
    }
  });
}

function packageCard(p, foods) {
  const active = p.active && !p.deletedAt;
  const comps = p.items.map(i => i.food?.name || '?').join(', ');
  return `<div class="card pkg-tint" style="--pc:${esc(p.color || '#1f8a5b')};border-left:5px solid ${esc(p.color || '#1f8a5b')};${active ? '' : 'opacity:.55'}">
    <div class="row between">
      <b style="font-size:16px">${esc(p.name)}</b>
      <b style="font-size:18px;color:var(--green-700)">${rp(p.price)}</b>
    </div>
    <div class="muted small" style="margin-top:2px">${esc(pkgGroupName(p))}${p.category ? '' : ' <i>(otomatis)</i>'}</div>
    ${p.description ? `<div class="muted small mb">${esc(p.description)}</div>` : ''}
    <div class="muted small" style="min-height:40px">${comps ? 'Isi: ' + esc(comps) : '<i>Belum ada komponen</i>'}</div>
    <div class="row between mt">
      <div class="row">
        <button class="btn sm sec" data-edit="${p.id}">Edit</button>
        <button class="btn sm ghost" data-dup="${p.id}">Duplikat</button>
        ${active ? `<button class="btn sm ghost" data-off="${p.id}">Nonaktifkan</button>` : ''}
      </div>
      <span class="badge ${active ? 'b-active' : 'b-inactive'}">${active ? 'Aktif' : 'Nonaktif'}</span>
    </div>
  </div>`;
}

async function editPackage(p, foods) {
  const isNew = !p;
  let priceLog = '';
  if (p) {
    const logs = (await db.where('auditLogs', 'entity', 'packages')).filter(l => l.entityId === p.id && l.action === 'price_change').slice(-8).reverse();
    if (logs.length) priceLog = `<details class="mt"><summary class="muted small" style="cursor:pointer">Riwayat perubahan harga</summary>${logs.map(l => `<div class="muted small" style="padding:3px 0">${(l.at || '').slice(0, 16).replace('T', ' ')} — ${esc(l.detail || '')}</div>`).join('')}</details>`;
  }
  const m = openModal({
    title: isNew ? 'Paket Baru' : 'Edit Paket',
    wide: true,
    body: `<form id="pf">
      <div class="frow">
        <div class="field"><label>Nama Paket</label><input type="text" name="name" required value="${esc(p?.name || '')}" placeholder="mis. Paket Nasi Uduk + Ayam"></div>
        <div class="field"><label>Kategori / Grup</label><input type="text" name="category" value="${esc(p?.category || '')}" placeholder="mis. Nasi Uduk, Nasi Kuning, Hemat"><div class="hint">Kosongkan untuk grup otomatis dari nama (mis. "${esc(pkgGroupName({ name: p?.name || 'Nama paket' }))}")</div></div>
      </div>
      <div class="frow">
        <div class="field"><label>Harga Jual (Rp)</label><input type="number" name="price" min="0" value="${p?.price ?? ''}" placeholder="15000"></div>
        <div class="field"><label>Warna</label>
          <input type="hidden" name="color" id="pf-color" value="${esc(p?.color || '')}">
          <div class="row" id="pf-sw" style="gap:8px;flex-wrap:wrap;align-items:center">
            ${COLORS.map(c => `<button type="button" class="pf-sw" data-c="${c}" title="${c}" style="width:32px;height:32px;border-radius:8px;background:${c};border:3px solid transparent;cursor:pointer;padding:0"></button>`).join('')}
            <input type="color" id="pf-custom" value="${/^#[0-9a-f]{6}$/i.test(p?.color || '') ? p.color : '#1f8a5b'}" style="width:56px;height:38px;padding:2px" title="Pilih warna lain">
          </div>
          <div class="hint">Paket dengan warna sama dikelompokkan menjadi satu. Kosong/hijau = grup otomatis dari nama paket.</div>
        </div>
      </div>
      <div class="field"><label>Deskripsi</label><input type="text" name="description" value="${esc(p?.description || '')}" placeholder="opsional"></div>
      <div class="field"><label>Status</label><label class="chk"><input type="checkbox" name="active" data-chk ${!p || p.active ? 'checked' : ''}> Aktif (tampil saat pesanan)</label></div>
      <h3 class="sec">Komponen Makanan</h3>
      <div class="row" style="gap:6px">
        ${foods.filter(f => f.active !== false && !f.deletedAt).map(f => `
          <label class="chk" style="background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:6px 10px;font-size:12.5px">
            <input type="checkbox" name="food_${f.id}" data-chk ${p?.items?.some(i => i.foodId === f.id) ? 'checked' : ''}> ${esc(f.name)}
          </label>`).join('') || '<span class="muted small">Belum ada makanan — buat di menu Makanan</span>'}
      </div>
      <div class="field mt"><label>Qty per porsi (opsional, default 1)</label><div id="qty-rows" class="muted small">Atur lewat Edit setelah simpan bila perlu qty khusus.</div></div>
      ${priceLog}
    </form>`,
    footer: `<button class="btn ghost" data-x>Batal</button><button class="btn" data-save>Simpan</button>`,
  });
  m.el.querySelector('[data-x]').onclick = m.close;
  const colorInp = m.el.querySelector('#pf-color');
  const customInp = m.el.querySelector('#pf-custom');
  const swBtns = [...m.el.querySelectorAll('.pf-sw')];
  const paint = v => swBtns.forEach(b => {
    const on = b.dataset.c === v;
    b.style.borderColor = on ? 'var(--tx)' : 'transparent';
    b.style.boxShadow = on ? '0 0 0 2px var(--card), 0 0 0 4px var(--tx)' : 'none';
  });
  paint(colorInp.value);
  swBtns.forEach(b => b.onclick = () => { colorInp.value = b.dataset.c; customInp.value = b.dataset.c; paint(b.dataset.c); });
  customInp.oninput = () => { colorInp.value = customInp.value; paint(customInp.value); };
  m.el.querySelector('[data-save]').onclick = async () => {
    const fd = formData(m.el.querySelector('#pf'));
    if (!fd.name?.trim()) return toast('Nama paket wajib diisi', 'err');
    const foodIds = foods.map(f => f.id).filter(fid => fd['food_' + fid]);
    try {
      const rec = await repo.packages.save({
        id: p?.id, name: fd.name.trim(), category: (fd.category || '').trim(),
        price: Math.max(0, +fd.price || 0), color: fd.color || '#1f8a5b',
        description: fd.description || '', active: !!fd.active,
      });
      await repo.packages.setItems(rec.id, foodIds);
      changed(); toast(isNew ? 'Paket dibuat ✅' : 'Paket disimpan ✅', 'ok');
      m.close(); render(document.getElementById('view'));
    } catch (e) { toast(e.message || 'Gagal menyimpan', 'err'); }
  };
}
