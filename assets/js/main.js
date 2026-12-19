// main.js — bootstrap, router, navigasi
import { state, init, on, emit } from './state.js';
import * as sync from './sync.js';
import { esc } from './util.js';
import { toast } from './ui.js';

const PAGES = [
  ['dashboard', '🏠', 'Dashboard'],
  ['orders', '🧾', 'Pesanan'],
  ['production', '🍳', 'Produksi'],
  ['packages', '📦', 'Paket'],
  ['foods', '🍽️', 'Makanan'],
  ['shopping', '🛒', 'Belanja & Stok'],
  ['customers', '👥', 'Pelanggan'],
  ['reports', '📊', 'Laporan'],
  ['settings', '⚙️', 'Pengaturan'],
  ['backup', '💾', 'Backup'],
];
const BOTTOM = ['dashboard', 'orders', 'production', 'packages', 'shopping', 'more'];

const pageModules = {};
let current = 'dashboard';

function navHtml(active) {
  return PAGES.map(([id, ic, label]) =>
    `<button class="${id === active ? 'on' : ''}" data-page="${id}"><span class="ic">${ic}</span>${label}</button>`
  ).join('');
}
function bottomHtml(active) {
  const items = BOTTOM.map(id => {
    if (id === 'more') return `<button data-page="__more" class="${['settings', 'backup', 'reports', 'customers', 'foods'].includes(active) ? 'on' : ''}"><span class="ic">⋯</span>Lainnya</button>`;
    const p = PAGES.find(x => x[0] === id);
    return `<button data-page="${id}" class="${id === active ? 'on' : ''}"><span class="ic">${p[1]}</span>${p[2]}</button>`;
  }).join('');
  return items;
}

async function loadPage(id) {
  if (!pageModules[id]) {
    pageModules[id] = await import(`./pages/${id}.js`);
  }
  return pageModules[id];
}

export async function go(id, params = {}) {
  if (!PAGES.some(p => p[0] === id)) id = 'dashboard';
  current = id;
  document.getElementById('nav').innerHTML = navHtml(id);
  document.getElementById('bottomnav').innerHTML = bottomHtml(id);
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('scrim').hidden = true;
  const meta = PAGES.find(p => p[0] === id);
  document.getElementById('page-title').textContent = meta[2];
  document.getElementById('page-sub').textContent = '';
  const view = document.getElementById('view');
  view.innerHTML = '<div class="card"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
  try {
    const mod = await loadPage(id);
    document.getElementById('page-sub').textContent = mod.sub || '';
    await mod.render(view, params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card empty"><span class="e-ic">⚠️</span>Gagal memuat halaman: ${esc(e.message || e)}</div>`;
  }
  window.scrollTo(0, 0);
}

// ---- wiring ----
document.getElementById('nav').addEventListener('click', e => {
  const b = e.target.closest('[data-page]');
  if (b) go(b.dataset.page);
});
document.getElementById('bottomnav').addEventListener('click', e => {
  const b = e.target.closest('[data-page]');
  if (!b) return;
  if (b.dataset.page === '__more') {
    // buka menu lebih: pilih halaman non-utama
    const sub = ['reports', 'customers', 'foods', 'settings', 'backup'];
    const items = sub.map(s => { const p = PAGES.find(x => x[0] === s); return `<button class="btn ghost block" style="margin-bottom:8px" data-go="${s}">${p[1]} ${p[2]}</button>`; }).join('');
    const { openModal } = window.__ui || {};
    // fallback sederhana: pakai modal via dynamic import tidak perlu — langsung go ke laporan
    // tampilkan pilihan lewat prompt custom:
    showMore(items);
    return;
  }
  go(b.dataset.page);
});
function showMore(html) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="max-width:340px"><div class="modal-hd"><b>Lainnya</b><button class="icon-btn sm" data-x>✕</button></div><div class="modal-bd">${html}</div></div>`;
  bg.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g) { bg.remove(); go(g.dataset.go); return; }
    if (e.target === bg || e.target.closest('[data-x]')) bg.remove();
  });
  document.getElementById('modal-root').appendChild(bg);
}

document.getElementById('menu-btn').onclick = () => {
  const sb = document.getElementById('sidebar');
  sb.classList.toggle('open');
  document.getElementById('scrim').hidden = !sb.classList.contains('open');
};
document.getElementById('scrim').onclick = () => {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('scrim').hidden = true;
};
document.getElementById('sync-btn').onclick = async () => {
  toast('Menyinkronkan…');
  await sync.pushNow();
  await sync.pullRemote({ force: true });
};

// status sinkronisasi -> UI
function paintSync(s) {
  const dot = document.getElementById('sync-dot');
  const lbl = document.getElementById('sync-label');
  dot.className = 'sync-dot ' + s.status;
  dot.title = s.message || '';
  lbl.textContent = s.message || 'Sinkronisasi nonaktif';
}
on('sync', paintSync);
on('dataChanged', () => { if (current) go(current); });

// helper global untuk halaman
window.APP = {
  go,
  changed() { sync.markDirty(); },
  toast,
};

// ---------- boot ----------
(async () => {
  await init();
  paintSync(state.sync);
  sync.startSyncLoop();
  // cek apakah perlu migrasi data lama
  const migrated = await (await import('./state.js')).getSetting('legacyMigrated', false);
  go('dashboard');
  // auto-tarik pertama kali bila online & ada URL
  setTimeout(() => { if (navigator.onLine !== false) sync.pullRemote(); }, 1500);
})();
