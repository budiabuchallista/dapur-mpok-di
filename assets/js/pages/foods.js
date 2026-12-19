// pages/foods.js — master makanan
import * as repo from '../repo.js';
import * as sync from '../sync.js';
import { esc, num } from '../util.js';
import { toast, openModal, confirm, table, empty, field, formData } from '../ui.js';

export const sub = 'Daftar bahan/isi paket';
const changed = () => sync.markDirty();
const UNITS = ['pcs', 'porsi', 'kg', 'gr', 'liter', 'ml', 'ikat', 'bungkus', 'butir'];

export async function render(el) {
  const foods = await repo.foods.list();
  const cats = [...new Set(foods.map(f => f.category || 'Umum'))];

  el.innerHTML = `
  <div class="row between mb">
    <input type="search" id="f-q" placeholder="Cari makanan…" style="max-width:280px">
    <button class="btn" id="btn-add">＋ Makanan Baru</button>
  </div>
  <div class="card" style="padding:8px 14px">
    ${foods.length ? foods.map(f => `
      <div class="row between" style="padding:9px 0;border-bottom:1px solid var(--bd)">
        <div>
          <b>${esc(f.name)}</b>
          <span class="muted small"> · ${esc(f.category || 'Umum')} · ${esc(f.unit || 'pcs')}${f.note ? ' · ' + esc(f.note) : ''}</span>
          ${f.active === false || f.deletedAt ? ' <span class="badge b-inactive">Nonaktif</span>' : ''}
        </div>
        <div class="row" style="gap:6px">
          <button class="btn sm ghost" data-edit="${f.id}">Edit</button>
          ${f.active !== false && !f.deletedAt ? `<button class="btn sm ghost" data-off="${f.id}">Nonaktif</button>` : ''}
        </div>
      </div>`).join('') : empty('🍽️', 'Belum ada makanan')}
  </div>`;

  el.querySelector('#btn-add').onclick = () => editFood(null);
  el.querySelector('#f-q').oninput = e => {
    const q = e.target.value.toLowerCase();
    el.querySelectorAll('.row.between').forEach(r => r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none');
  };
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editFood(foods.find(f => f.id === b.dataset.edit)));
  el.querySelectorAll('[data-off]').forEach(b => b.onclick = async () => {
    const f = foods.find(x => x.id === b.dataset.off);
    if (await confirm(`Nonaktifkan "${f.name}"? Tidak akan muncul di paket baru; pesanan lama tetap aman.`, { okText: 'Nonaktifkan' })) {
      await repo.foods.remove(f.id); changed(); toast('Makanan dinonaktifkan', 'ok'); render(el);
    }
  });
}

function editFood(f) {
  const isNew = !f;
  const m = openModal({
    title: isNew ? 'Makanan Baru' : 'Edit Makanan',
    body: `<form id="ff">
      <div class="field"><label>Nama Makanan</label><input type="text" name="name" required value="${esc(f?.name || '')}" placeholder="mis. Nasi Uduk, Ayam Goreng"></div>
      <div class="frow">
        <div class="field"><label>Kategori</label><input type="text" name="category" value="${esc(f?.category || '')}" placeholder="mis. Lauk, Sayur, Pendamping"></div>
        <div class="field"><label>Satuan</label><select name="unit">${UNITS.map(u => `<option ${f?.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Catatan</label><input type="text" name="note" value="${esc(f?.note || '')}"></div>
      <div class="field"><label class="chk"><input type="checkbox" name="active" data-chk ${!f || f.active !== false ? 'checked' : ''}> Aktif</label></div>
    </form>`,
    footer: `<button class="btn ghost" data-x>Batal</button><button class="btn" data-save>Simpan</button>`,
  });
  m.el.querySelector('[data-x]').onclick = m.close;
  m.el.querySelector('[data-save]').onclick = async () => {
    const fd = formData(m.el.querySelector('#ff'));
    if (!fd.name?.trim()) return toast('Nama wajib diisi', 'err');
    await repo.foods.save({ id: f?.id, name: fd.name.trim(), category: (fd.category || '').trim(), unit: fd.unit, note: fd.note || '', active: !!fd.active });
    changed(); toast('Tersimpan ✅', 'ok'); m.close(); render(document.getElementById('view'));
  };
}
