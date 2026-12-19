// pages/backup.js — backup, restore & migrasi data lama
import * as db from '../db.js';
import * as sync from '../sync.js';
import * as migrate from '../migrate.js';
import { setSetting } from '../state.js';
import { today, nowIso, esc } from '../util.js';
import { toast, openModal, confirm, empty, field } from '../ui.js';

export const sub = 'Cadangkan, pulihkan & migrasi data';

export async function render(el) {
  const status = await migrate.migrationStatus();
  const hasLocal = migrate.hasLegacyLocal();
  const counts = {};
  for (const s of db.STORES) counts[s] = (await db.all(s)).length;

  el.innerHTML = `
  <div class="card">
    <h3 class="sec" style="margin-top:0">Backup Database</h3>
    <p class="muted small">Ekspor seluruh data ke file JSON — aman disimpan & dipindah ke perangkat lain.</p>
    <div class="row">
      <button class="btn" id="btn-export">⬇ Unduh Backup (.json)</button>
      <label class="btn sec" style="cursor:pointer">⬆ Pulihkan dari Backup<input type="file" id="imp-file" accept=".json,application/json" hidden></label>
    </div>
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Migrasi Data Lama (v1)</h3>
    <p class="muted small">Data lama dari aplikasi sebelumnya (<code>localStorage</code>, file backup lama, atau Spreadsheet lama) dapat diimpor tanpa menghapus apa pun. Proses ini <b>tidak menghapus</b> data lama.</p>
    <div id="mig-area">
      ${hasLocal ? `<div class="card" style="background:var(--gold-100);border-color:#ecd9a0">
        <b>Data lama ditemukan di perangkat ini.</b>
        <div class="muted small mt" id="mig-preview-local">Memuat preview…</div>
        <div class="row mt"><button class="btn gold" id="btn-mig-local">Impor data lokal lama</button></div>
      </div>` : `<div class="muted small">Tidak ada data lama di localStorage perangkat ini.</div>`}
      <div class="row mt">
        <label class="btn ghost sm" style="cursor:pointer">📁 Impor file backup lama<input type="file" id="mig-file" accept=".json,application/json" hidden></label>
        <button class="btn ghost sm" id="btn-mig-remote">⇣ Coba tarik dari Spreadsheet lama</button>
      </div>
      <div id="mig-result"></div>
    </div>
    ${status ? `<p class="muted small mt">Terakhir migrasi: ${esc(new Date(status.at).toLocaleString('id-ID'))} · sumber: ${esc(status.source)} · ${Object.entries(status.counts || {}).map(([k, v]) => k + ':' + v).join(', ')}</p>` : ''}
  </div>

  <div class="card mt">
    <h3 class="sec" style="margin-top:0">Info Database</h3>
    <div class="muted small">IndexedDB <code>dapur-mpok-di</code> · ${navigator.onLine ? 'online' : 'offline'} · sinkron: ${esc(state_sync_label())}</div>
    <div class="mt" style="columns:2;font-size:13px">
      ${Object.entries(counts).map(([k, v]) => `<div>${k}: <b>${v}</b></div>`).join('')}
    </div>
  </div>

  <div class="card mt" style="border-color:#f0c0bc">
    <h3 class="sec" style="margin-top:0;color:var(--red)">Zona Berbahaya</h3>
    <p class="muted small">Menghapus seluruh database lokal. <b>Backup dulu!</b> Data di Spreadsheet tidak terpengaruh.</p>
    <button class="btn danger sm" id="btn-wipe">Hapus semua data lokal</button>
  </div>`;

  function state_sync_label() { return document.getElementById('sync-label')?.textContent || '-'; }

  // export
  el.querySelector('#btn-export').onclick = async () => {
    const snap = await sync.exportSnapshot();
    snap.app = 'dapur-mpok-di';
    snap.exportedAt = nowIso();
    const blob = new Blob([JSON.stringify(snap, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dapur-mpok-di-backup-${today()}.json`;
    a.click();
    toast('Backup diunduh ✅', 'ok');
  };

  // restore v2
  el.querySelector('#imp-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const snap = JSON.parse(await f.text());
      if (!(await confirm(`Pulihkan backup dari ${snap.exportedAt ? new Date(snap.exportedAt).toLocaleString('id-ID') : 'file'}? Data saat ini akan ditimpa.`, { okText: 'Pulihkan', danger: true }))) return;
      await sync.importSnapshotV2(snap);
      sync.markDirty();
      toast('Backup dipulihkan ✅', 'ok');
      render(el);
    } catch (err) { toast('File tidak valid: ' + err.message, 'err'); }
  };

  // migrasi lokal
  const migLocal = el.querySelector('#btn-mig-local');
  if (migLocal) {
    const S = migrate.readLegacyLocal();
    const prev = el.querySelector('#mig-preview-local');
    sync.legacyToV2(S).then(snap => {
      const c = migrate.previewCounts(snap);
      prev.innerHTML = `Akan diimpor: ${Object.entries(c).filter(([, v]) => v).map(([k, v]) => `<b>${v}</b> ${k}`).join(' · ') || 'tidak ada data'}`;
      migLocal.onclick = async () => {
        if (!(await confirm('Impor data lama ke database baru? Data lama tidak dihapus.', { okText: 'Impor' }))) return;
        try {
          const counts2 = await migrate.runMigration(snap, { source: 'localStorage' });
          sync.markDirty();
          toast('Migrasi selesai ✅', 'ok');
          render(el);
        } catch (e) { toast('Migrasi gagal: ' + e.message, 'err'); }
      };
    });
  }

  // migrasi file
  el.querySelector('#mig-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const S = JSON.parse(await f.text());
      const snap = S.version === 2 ? S : await sync.legacyToV2(S);
      const c = migrate.previewCounts(snap);
      showMigPreview(el, snap, c, `File: ${f.name}`);
    } catch (err) { toast('File tidak bisa dibaca: ' + err.message, 'err'); }
  };

  // migrasi remote lama
  el.querySelector('#btn-mig-remote').onclick = async () => {
    toast('Mengambil data dari Spreadsheet…');
    try {
      const d = await (await fetch(await sync.gasUrl())).json();
      if (!d || d.error) throw new Error(d?.message || 'Respons tidak valid');
      const snap = d.version === 2 ? d : await sync.legacyToV2(d);
      const c = migrate.previewCounts(snap);
      showMigPreview(el, snap, c, 'Google Spreadsheet');
    } catch (e) { toast('Gagal: ' + e.message, 'err'); }
  };

  // wipe
  el.querySelector('#btn-wipe').onclick = async () => {
    if (!(await confirm('HAPUS SELURUH data lokal di perangkat ini? Backup dulu!', { danger: true, okText: 'Ya, hapus semua' }))) return;
    if (!(await confirm('Benar-benar yakin? Tindakan ini tidak dapat dibatalkan.', { danger: true, okText: 'Hapus permanen' }))) return;
    for (const s of db.STORES) await db.clear(s);
    toast('Database lokal dikosongkan', 'ok');
    setTimeout(() => location.reload(), 800);
  };
}

function showMigPreview(el, snap, counts, source) {
  const area = el.querySelector('#mig-result');
  area.innerHTML = `<div class="card mt" style="background:var(--green-50);border-color:#bfe3cf">
    <b>Preview migrasi — ${esc(source)}</b>
    <div class="muted small mt">${Object.entries(counts).filter(([, v]) => v).map(([k, v]) => `<b>${v}</b> ${k}`).join(' · ') || 'tidak ada data'}</div>
    <div class="row mt"><button class="btn gold" id="btn-mig-go">✅ Konfirmasi Impor</button><button class="btn ghost sm" id="btn-mig-no">Batal</button></div>
  </div>`;
  area.querySelector('#btn-mig-no').onclick = () => { area.innerHTML = ''; };
  area.querySelector('#btn-mig-go').onclick = async () => {
    try {
      await migrate.runMigration(snap, { source });
      sync.markDirty();
      toast('Migrasi selesai ✅', 'ok');
      render(el);
    } catch (e) { toast('Migrasi gagal: ' + e.message, 'err'); }
  };
}
