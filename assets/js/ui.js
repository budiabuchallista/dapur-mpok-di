// ui.js — toast, modal, confirm, helpers render
import { esc } from './util.js';

// ---------- Toast ----------
export function toast(msg, type = '') {
  const root = document.getElementById('toast-root');
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  root.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, 2400);
}

// ---------- Modal ----------
export function openModal({ title, body, footer, onClose, wide }) {
  const root = document.getElementById('modal-root');
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" ${wide ? 'style="max-width:820px"' : ''}>
    <div class="modal-hd"><b>${esc(title || '')}</b><button class="icon-btn sm" data-close aria-label="Tutup">✕</button></div>
    <div class="modal-bd">${body || ''}</div>
    ${footer !== undefined ? `<div class="modal-ft">${footer}</div>` : ''}
  </div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  bg.querySelector('[data-close]').onclick = close;
  document.addEventListener('keydown', onKey);
  root.appendChild(bg);
  return { el: bg, close, bodyEl: bg.querySelector('.modal-bd') };
}

export function confirmDialog(message, { title = 'Konfirmasi', okText = 'Ya, lanjutkan', danger = false } = {}) {
  return new Promise(res => {
    const m = openModal({
      title,
      body: `<p style="margin:0;font-size:14px">${esc(message)}</p>`,
      footer: `<button class="btn ghost" data-no>Batal</button><button class="btn ${danger ? 'danger' : ''}" data-yes>${esc(okText)}</button>`,
    });
    m.el.querySelector('[data-no]').onclick = () => { m.close(); res(false); };
    m.el.querySelector('[data-yes]').onclick = () => { m.close(); res(true); };
  });
}
export const confirm = (msg, opt) => confirmDialog(msg, opt);

// ---------- Render helpers ----------
export const skeleton = (rows = 4) => `<div class="card">${'<div class="skel"></div>'.repeat(rows * 2)}</div>`;
export const empty = (icon = '📭', text = 'Belum ada data') => `<div class="empty"><span class="e-ic">${icon}</span>${esc(text)}</div>`;
export const pageHead = (title, sub = '') => `<div class="mb"><h2 class="sec" style="margin:0;font-size:20px;color:var(--tx)">${esc(title)}</h2>${sub ? `<p class="muted small" style="margin:4px 0 0">${esc(sub)}</p>` : ''}</div>`;

// Tabel sederhana dari array objek + definisi kolom [{key,label,render,num}]
export function table(cols, rows, { emptyText = 'Belum ada data', onRow } = {}) {
  if (!rows.length) return empty('📭', emptyText);
  const head = cols.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.label)}</th>`).join('');
  const body = rows.map((r, i) => {
    const tds = cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.render ? c.render(r, i) : esc(r[c.key] ?? '')}</td>`).join('');
    return `<tr ${onRow ? `data-i="${i}" style="cursor:pointer"` : ''}>${tds}</tr>`;
  }).join('');
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// Form field helper (string html)
export const field = (label, inner, hint = '') =>
  `<div class="field"><label>${esc(label)}</label>${inner}${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
export const inp = (name, val = '', attrs = '') =>
  `<input type="text" name="${name}" value="${esc(val)}" ${attrs}>`;

// Ambil nilai form -> objek
export function formData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = v; });
  form.querySelectorAll('[data-num]').forEach(el => { o[el.name] = parseFloat(el.value) || 0; });
  form.querySelectorAll('[data-int]').forEach(el => { o[el.name] = Math.floor(parseFloat(el.value) || 0); });
  form.querySelectorAll('[data-chk]').forEach(el => { o[el.name] = el.checked; });
  return o;
}

// Pilihan status
export function statusSelect(name, map, current) {
  return `<select name="${name}">${Object.entries(map).map(([k, v]) =>
    `<option value="${k}" ${k === current ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`;
}
