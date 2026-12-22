/**
 * Dapur Mpok Di — Apps Script Sync v2
 * Salin seluruh kode ini ke Extensions > Apps Script, simpan, lalu deploy
 * sebagai Web App (access: Anyone).
 *
 * Setiap store disimpan sebagai sheet dengan HEADER + satu kolom per field
 * (bukan satu sel JSON). Field bertipe object/array ditulis sebagai JSON string.
 * readSheet tetap kompatibel dengan format lama (satu kolom 'json').
 */
const SHEETS = {
  foods: 'Foods', packages: 'Packages', packageItems: 'PackageItems',
  customers: 'Customers', brokers: 'Brokers',
  orders: 'Orders', orderItems: 'OrderItems', payments: 'Payments',
  productionTasks: 'ProductionTasks', productionTaskItems: 'ProductionTaskItems',
  shoppingItems: 'ShoppingItems', shoppingHistory: 'ShoppingHistory',
  inventory: 'Inventory', inventoryTransactions: 'InventoryTransactions',
  settings: 'Settings'
};

function doGet() {
  const ss = SpreadsheetApp.getActive();
  const data = {};
  Object.keys(SHEETS).forEach(function (key) {
    data[key] = readSheet(ss, SHEETS[key]);
  });
  const meta = ss.getSheetByName('_Meta');
  const exportedAt = meta ? findExportedAt(meta) : '';
  return json({ version: 2, app: 'dapur-mpok-di', exportedAt: exportedAt, data: data });
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const data = payload.data || {};
    const ss = SpreadsheetApp.getActive();
    Object.keys(SHEETS).forEach(function (key) {
      if (Array.isArray(data[key])) writeSheet(ss, SHEETS[key], data[key]);
    });
    const meta = ss.getSheetByName('_Meta') || ss.insertSheet('_Meta');
    meta.clearContents();
    meta.getRange(1, 1, 2, 2).setValues([
      ['schema_version', 'exported_at'],
      ['2', (payload.meta && payload.meta.exportedAt) || new Date().toISOString()]
    ]);
    meta.hideSheet();
    return json({ ok: true });
  } catch (err) {
    return json({ error: true, message: String(err) });
  }
}

// Cari nilai timestamp di sheet _Meta: scan semua sel, ambil yang berbentuk ISO datetime.
// Melindungi dari layout sel yang bergeser (mis. header 'exported_at' terbaca).
function findExportedAt(meta) {
  const lastRow = meta.getLastRow();
  const lastCol = meta.getLastColumn();
  if (!lastRow || !lastCol) return '';
  const values = meta.getRange(1, 1, lastRow, lastCol).getValues();
  let best = '';
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < values[i].length; j++) {
      const v = values[i][j];
      if (v instanceof Date) {
        const iso = v.toISOString();
        if (iso > best) best = iso;
      } else {
        const s = String(v || '').trim();
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && s > best) best = s;
      }
    }
  }
  return best;
}

// ---------- baca sheet -> array of objects ----------
function readSheet(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const lastCol = sheet.getLastColumn();
  const head = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });

  // kompatibilitas format lama: satu kolom 'json'
  if (head.length === 1 && head[0].toLowerCase() === 'json') {
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    const out = [];
    for (let i = 0; i < values.length; i++) {
      const raw = values[i][0];
      if (!raw) continue;
      try { out.push(JSON.parse(raw)); } catch (e) { /* baris rusak dilewati */ }
    }
    return out;
  }

  const nrows = sheet.getLastRow() - 1;
  const values = sheet.getRange(2, 1, nrows, lastCol).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    if (!row.some(function (c) { return c !== '' && c !== null && c !== undefined; })) continue;
    const o = {};
    for (let j = 0; j < head.length; j++) {
      if (!head[j]) continue;
      o[head[j]] = parseCell(row[j]);
    }
    out.push(o);
  }
  return out;
}

// string yang tampak seperti JSON object/array -> parse; selain itu apa adanya
// (number/boolean sudah bertipe native dari getValues)
function parseCell(v) {
  if (typeof v !== 'string') return v === null ? '' : v;
  const s = v.trim();
  if ((s.charAt(0) === '{' && s.charAt(s.length - 1) === '}') ||
      (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']')) {
    try { return JSON.parse(s); } catch (e) { /* bukan JSON -> string biasa */ }
  }
  return v;
}

// ---------- tulis array of objects -> sheet berkoloom ----------
function writeSheet(ss, name, rows) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const filter = sheet.getFilter();
  if (filter) filter.remove();
  sheet.clearContents();
  if (!rows.length) {
    sheet.getRange(1, 1).setValue('(kosong)');
    return;
  }

  // kumpulkan semua key, 'id' diutamakan paling kiri
  const seen = {};
  const cols = [];
  rows.forEach(function (r) {
    Object.keys(r || {}).forEach(function (k) {
      if (!seen[k]) { seen[k] = true; cols.push(k); }
    });
  });
  cols.sort(function (a, b) {
    if (a === 'id') return -1;
    if (b === 'id') return 1;
    return 0;
  });

  const values = [cols.slice()];
  rows.forEach(function (r) {
    values.push(cols.map(function (c) { return cellVal(r ? r[c] : undefined); }));
  });
  const range = sheet.getRange(1, 1, values.length, cols.length);
  range.setValues(values);
  sheet.setFrozenRows(1);

  const head = sheet.getRange(1, 1, 1, cols.length);
  head.setBackground('#14663f').setFontColor('#ffffff').setFontWeight('bold');
  // lebar kolom pas, diperkecil untuk kolom tanggal/status
  for (let j = 0; j < cols.length; j++) {
    const key = cols[j];
    if (/At$|Date|Status|Method|Type|active|purchased|deletedAt/i.test(key)) {
      sheet.setColumnWidth(j + 1, 110);
    } else if (key === 'id' || key.length <= 12) {
      sheet.setColumnWidth(j + 1, 130);
    }
  }
}

// object/array -> JSON string; null/undefined -> '' ; primitive -> native
function cellVal(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
