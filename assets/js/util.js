// util.js — helpers format & umum
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const today = () => iso(new Date());
export const tmr = () => iso(new Date(Date.now() + 864e5));
export function iso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
export const nowIso = () => new Date().toISOString();

export const rp = n => 'Rp ' + (Math.round(+n || 0)).toLocaleString('id-ID');
export const num = n => (+n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });

export function fd(d) { // Senin, 19 Des 2026
  if (!d) return '-';
  const dt = new Date(d + 'T00:00');
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}
export function fdShort(d) {
  if (!d) return '-';
  const dt = new Date(d + 'T00:00');
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fMonth(d) {
  const dt = new Date((d || today()) + '-01T00:00');
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}
export const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
export const addDays = (d, n) => iso(new Date(new Date(d + 'T00:00').getTime() + n * 864e5));
export const monthOf = d => (d || '').slice(0, 7);
export const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
export const hhmm = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

// Status labels
export const WORK_STATUS = {
  menunggu:   { label: 'Menunggu',   cls: 'b-wait' },
  diproses:   { label: 'Diproses',   cls: 'b-proc' },
  siap:       { label: 'Siap',       cls: 'b-ready' },
  selesai:    { label: 'Selesai',    cls: 'b-done' },
  dibatalkan: { label: 'Dibatalkan', cls: 'b-cancel' },
};
export const PAY_STATUS = {
  belum_bayar: { label: 'Belum bayar', cls: 'b-unpaid' },
  dp:          { label: 'DP',          cls: 'b-dp' },
  lunas:       { label: 'Lunas',       cls: 'b-paid' },
};
export const DELIV_STATUS = {
  belum_diantar:   { label: 'Belum diantar', cls: 'b-notdel' },
  diantar:         { label: 'Diantar',       cls: 'b-deliv' },
  diambil_langsung:{ label: 'Diambil langsung', cls: 'b-deliv' },
};
export const badge = (map, key) => { const m = map[key] || { label: key || '-', cls: 'b-cancel' }; return `<span class="badge ${m.cls}">${esc(m.label)}</span>`; };

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const uniq = a => [...new Set(a)];

// Nama grup/kategori paket — pakai category bila diisi, jika tidak tebak dari nama (sama seperti aplikasi lama)
export function pkgGroupName(p) {
  if (p?.category && String(p.category).trim()) return String(p.category).trim();
  const n = String(p?.name || '').trim();
  const l = n.toLowerCase();
  if (l.includes('nasduk') || l.includes('nasi uduk')) return l.includes('jumat') ? 'Nasi Uduk Jumat' : 'Nasi Uduk';
  if (l.includes('naskun') || l.includes('nasi kuning')) return l.includes('jumat') ? 'Nasi Kuning Jumat' : 'Nasi Kuning';
  const base = n.replace(/\s*(paket\s*)?\d+\s*$/i, '').trim();
  return base || n || 'Lainnya';
}

// Kelompokkan paket untuk tampilan: paket dengan warna pilihan yang sama masuk
// satu grup; paket tanpa warna pilihan (kosong/default hijau) tetap dikelompokkan
// berdasarkan nama/jenis seperti sebelumnya.
export function pkgGroups(pkgs) {
  const groups = {};
  pkgs.forEach(p => {
    const c = String(p?.color || '').toLowerCase();
    const k = c && c !== '#1f8a5b' ? 'c:' + c : 'n:' + pkgGroupName(p);
    (groups[k] = groups[k] || { key: k, color: k.startsWith('c:') ? c : null, list: [] }).list.push(p);
  });
  const out = Object.values(groups).map(g => {
    const names = [...new Set(g.list.map(pkgGroupName))];
    g.name = names.length === 1 ? names[0] : names.join(' · ');
    return g;
  });
  out.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'id'));
  return out;
}
