// pages/settings.js — pengaturan aplikasi & sinkronisasi
import * as sync from '../sync.js';
import * as db from '../db.js';
import { state, setSetting, getSetting } from '../state.js';
import { esc, hhmm, today } from '../util.js';
import { toast, confirm, field, formData, openModal } from '../ui.js';

export const sub = 'Sinkronisasi, preferensi & info aplikasi';

export async function render(el) {
  const url = await sync.gasUrl();
  const lastSync = await getSetting('lastSyncAt', null);
  const migrated = await getSetting('legacyMigrated', null);
  const fb = await sync.fbConfig();
  const provider = await sync.syncProvider();

  el.innerHTML = `
  <div class="card">
    <h3 class="sec" style="margin-top:0">Sinkronisasi Firebase <span class="badge ${provider === 'firebase' ? 'green' : 'gray'}">${provider === 'firebase' ? 'aktif' : 'nonaktif'}</span></h3>
    <div class="field"><label>Project API Key</label>
      <input type="text" id="fb-key" value="${esc(fb.apiKey)}" placeholder="AIza..." autocomplete="off"></div>
    <div class="field"><label>Database URL</label>
      <input type="url" id="fb-url" value="${esc(fb.dbUrl)}" placeholder="https://proyek-anda-default-rtdb.asia-southeast1.firebasedatabase.app" autocomplete="off"></div>
    <div class="row">
      <button class="btn" id="btn-fb-test">Tes koneksi Firebase</button>
      <button class="btn ghost" id="btn-fb-clear">Nonaktifkan</button>
    </div>
    <p class="muted small mt">Isi kedua kolom di atas untuk memakai Firebase sebagai backend. Login dilakukan otomatis (anonymous) — aktifkan <b>Anonymous</b> di Firebase Authentication, atau buka Rules database untuk <code>"$uid": { ".read": true, ".write": true }</code> pada path <code>/dmdi</code>.</p>
    <details class="mt">
      <summary style="cursor:pointer;color:var(--green-700);font-weight:600">Cara membuat project Firebase (langkah demi langkah)</summary>
      <ol class="muted small" style="padding-left:18px">
        <li>Buka <b>console.firebase.google.com</b> → <b>Tambah project</b> → beri nama (mis. <code>dapur-mpok-di</code>) → matikan Google Analytics → Buat.</li>
        <li>Di menu kiri: <b>Build → Realtime Database</b> → Buat Database → lokasi <b>asia-southeast1</b> → mulai dalam <b>mode terkunci</b>.</li>
        <li>Buka tab <b>Rules</b> → ubah menjadi:<br><code>{ "rules": { ".read": true, ".write": true } }</code> → Publish. (Mode sederhana untuk satu pemilik usaha; data tidak bersifat rahasia kartu.)</li>
        <li>Buka <b>Project settings ⚙ → General</b> → gulir ke <b>Your apps</b> → ikon <code>&lt;/&gt;</code> (Web) → daftarkan → salin <b>apiKey</b> dan <b>databaseURL</b> ke kolom di atas.</li>
        <li>Klik <b>Tes koneksi Firebase</b> — bila berhasil, sinkronisasi otomatis memakai Firebase.</li>
      </ol>
    </details>
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Sinkronisasi Google Spreadsheet <span class="badge ${provider === 'gas' ? 'green' : 'gray'}">${provider === 'gas' ? 'aktif' : 'cadangan'}</span></h3>
    <div class="field"><label>Alamat Web App (Apps Script)</label>
      <input type="url" id="gas-url" value="${esc(url)}" placeholder="https://script.google.com/macros/s/.../exec"></div>
    <div class="row">
      <button class="btn" id="btn-pull">⬇ Ambil data</button>
      <button class="btn sec" id="btn-push">⬆ Kirim data</button>
      <button class="btn ghost" id="btn-test">Tes koneksi</button>
    </div>
    <p class="muted small mt" id="sync-msg">Terakhir sinkron: ${lastSync ? esc(lastSync.slice(0, 16).replace('T', ' ')) : 'belum pernah'}</p>
    <p class="muted small">Data disimpan lokal di perangkat (IndexedDB) terlebih dahulu, lalu dikirim ke layanan sinkronisasi yang aktif (Firebase bila diisi, jika tidak Google Spreadsheet). Saat offline, perubahan tetap aman dan terkirim otomatis saat koneksi kembali.</p>
    <details class="mt">
      <summary style="cursor:pointer;color:var(--green-700);font-weight:600">Cara menyambungkan / Perbarui script</summary>
      <ol class="muted small" style="padding-left:18px">
        <li>Buka Google Sheets → Ekstensi → Apps Script.</li>
        <li>Salin kode dari menu <b>Backup & Database → Template Apps Script</b> (atau tombol di bawah), tempel, simpan.</li>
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
    <p class="muted small" style="margin:0">Dapur Mpok Di v2 · Nasi Uduk & Nasi Kuning · Data tersimpan lokal + sinkron Firebase / Google Spreadsheet.</p>
    ${migrated ? `<p class="muted small" style="margin:8px 0 0">Migrasi data lama: ${esc(new Date(migrated.at).toLocaleString('id-ID'))} dari ${esc(migrated.source)}</p>` : ''}
  </div>`;

  const saveFb = async () => {
    await setSetting('fbApiKey', el.querySelector('#fb-key').value.trim());
    await setSetting('fbDbUrl', el.querySelector('#fb-url').value.trim());
    await setSetting('syncProvider', 'auto');
    toast('Konfigurasi Firebase disimpan', 'ok');
    render(el);
  };
  el.querySelector('#fb-key').onchange = saveFb;
  el.querySelector('#fb-url').onchange = saveFb;
  el.querySelector('#btn-fb-test').onclick = async () => {
    await saveFb();
    toast('Menguji Firebase…');
    const r = await sync.testConnection();
    toast(r.msg, r.ok ? 'ok' : 'err');
  };
  el.querySelector('#btn-fb-clear').onclick = async () => {
    if (await confirm('Nonaktifkan Firebase? Sinkronisasi kembali ke Google Spreadsheet.', { okText: 'Nonaktifkan' })) {
      await setSetting('fbDbUrl', '');
      await setSetting('syncProvider', 'gas');
      toast('Firebase dinonaktifkan', 'ok');
      render(el);
    }
  };
  el.querySelector('#gas-url').onchange = async e => {
    const u = e.target.value.trim();
    await setSetting('gasUrl', u);
    toast('URL disimpan — menyambung…');
    await sync.ping();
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
