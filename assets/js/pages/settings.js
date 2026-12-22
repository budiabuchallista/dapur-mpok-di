// pages/settings.js — pengaturan aplikasi & sinkronisasi
import * as sync from '../sync.js';
import * as db from '../db.js';
import { setSetting, getSetting } from '../state.js';
import { esc } from '../util.js';
import { toast, confirm } from '../ui.js';

export const sub = 'Sinkronisasi spreadsheet, preferensi & info aplikasi';

export async function render(el) {
  const url = await sync.gasUrl();
  const lastSync = await getSetting('lastSyncAt', null);
  const migrated = await getSetting('legacyMigrated', null);

  el.innerHTML = `
  <div class="card">
    <h3 class="sec" style="margin-top:0">Sinkronisasi Google Spreadsheet <span class="badge green">aktif</span></h3>
    <div class="field"><label>Alamat Web App (Apps Script)</label>
      <input type="url" id="gas-url" value="${esc(url)}" placeholder="https://script.google.com/macros/s/.../exec"></div>
    <div class="row">
      <button class="btn" id="btn-geturl">🔗 Ambil link dari server</button>
      <button class="btn sec" id="btn-pull">⬇ Ambil data</button>
      <button class="btn sec" id="btn-push">⬆ Kirim data</button>
      <button class="btn ghost" id="btn-test">Tes koneksi</button>
    </div>
    <p class="muted small mt" id="sync-msg">Terakhir sinkron: ${lastSync ? esc(lastSync.slice(0, 16).replace('T', ' ')) : 'belum pernah'}</p>
    <p class="muted small">Alamat Web App yang diisi di sini <b>ikut tersinkron</b> ke semua perangkat. Isi sekali di perangkat admin, lalu di client cukup tekan <b>Ambil link dari server</b> — tidak perlu menyalin link satu per satu. Data disimpan lokal di perangkat (IndexedDB) terlebih dahulu, lalu dikirim ke Google Spreadsheet. Saat offline, perubahan tetap aman dan terkirim otomatis saat koneksi kembali.</p>
    <details class="mt">
      <summary style="cursor:pointer;color:var(--green-700);font-weight:600">Cara menyambungkan / Perbarui script</summary>
      <ol class="muted small" style="padding-left:18px">
        <li>Buka Google Sheets → Ekstensi → Apps Script.</li>
        <li>Salin kode Apps Script (tombol <b>Salin template kode Apps Script</b> di bawah), tempel di editor, simpan.</li>
        <li>Deploy → Manage deployments → Edit → <b>New version</b> → Deploy (akses: <b>Siapa saja</b>).</li>
        <li>Salin URL Web App ke kolom di atas.</li>
      </ol>
      <button class="btn sm ghost mt" id="btn-gascode">Salin template kode Apps Script</button>
    </details>
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Preferensi</h3>
    <div class="field"><label>Format tampilan tanggal</label>
      <select id="datefmt" style="width:auto">
        <option value="id" ${await getSetting('dateFormat', 'id') === 'id' ? 'selected' : ''}>Indonesia (19 Des 2026)</option>
        <option value="iso" ${await getSetting('dateFormat') === 'iso' ? 'selected' : ''}>ISO (2026-12-19)</option>
      </select></div>
    <button class="btn sec sm" id="btn-savepref">Simpan preferensi</button>
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Status Database Lokal</h3>
    <div id="dbinfo" class="muted small">Memuat…</div>
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Tentang</h3>
    <p class="muted small" style="margin:0">Dapur Mpok Di v2 · Nasi Uduk & Nasi Kuning · Data tersimpan lokal + sinkron Google Spreadsheet.</p>
    ${migrated ? `<p class="muted small" style="margin:8px 0 0">Migrasi data lama: ${esc(new Date(migrated.at).toLocaleString('id-ID'))} dari ${esc(migrated.source)}</p>` : ''}
  </div>`;

  el.querySelector('#gas-url').onchange = async e => {
    const u = e.target.value.trim();
    await setSetting('gasUrl', u);
    toast('URL disimpan — menyambung…');
    await sync.ping();
    render(el);
  };
  el.querySelector('#btn-geturl').onclick = async () => {
    toast('Mengambil link dari server…');
    const ok = await sync.pullRemote({ force: true });
    if (ok) {
      const u = await sync.gasUrl();
      el.querySelector('#gas-url').value = u;
      toast('Link diambil ✅', 'ok');
    } else {
      toast('Gagal mengambil link — periksa koneksi', 'err');
    }
    render(el);
  };
  el.querySelector('#btn-push').onclick = async () => {
    toast('Mengirim…');
    const ok = await sync.pushNow();
    toast(ok ? 'Terkirim ✅' : 'Gagal — periksa koneksi/URL', ok ? 'ok' : 'err');
    render(el);
  };
  el.querySelector('#btn-pull').onclick = async () => {
    if (await confirm('Data di perangkat akan ditimpa dengan data dari server sinkronisasi. Lanjutkan?', { okText: 'Tarik data' })) {
      const ok = await sync.pullRemote({ force: true });
      toast(ok ? 'Data ditarik ✅' : 'Gagal menarik data', ok ? 'ok' : 'err');
      render(el);
    }
  };
  el.querySelector('#btn-test').onclick = async () => {
    toast('Menguji…');
    const ok = await sync.pullRemote({ force: true });
    toast(ok ? 'Koneksi OK ✅' : 'Gagal terhubung', ok ? 'ok' : 'err');
  };
  el.querySelector('#btn-savepref').onclick = async () => {
    await setSetting('dateFormat', el.querySelector('#datefmt').value);
    toast('Preferensi disimpan', 'ok');
  };
  el.querySelector('#btn-gascode').onclick = async () => {
    try {
      const code = await (await fetch('assets/gas/Code.gs')).text();
      await navigator.clipboard.writeText(code);
      toast('Kode disalin ✅', 'ok');
    } catch (e) {
      toast('Gagal menyalin — buka file assets/gas/Code.gs manual', 'err');
    }
  };

  // info database
  const counts = {};
  for (const s of ['foods', 'packages', 'orders', 'orderItems', 'customers', 'brokers', 'payments', 'shoppingItems', 'inventory', 'auditLogs']) {
    counts[s] = (await db.all(s)).length;
  }
  el.querySelector('#dbinfo').innerHTML =
    `Penyimpanan: IndexedDB (<code>dapur-mpok-di</code>) · online: ${navigator.onLine ? 'ya' : 'tidak'}<br>` +
    Object.entries(counts).map(([k, v]) => `${k}: <b>${v}</b>`).join(' · ');
}
