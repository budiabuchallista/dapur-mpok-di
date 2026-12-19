/**
 * Dapur Mpok Di — Apps Script Sync v2
 * Salin seluruh kode ini ke Extensions > Apps Script, simpan, lalu deploy
 * sebagai Web App (access: Anyone). Setiap store disimpan sebagai sheet
 * dengan satu baris JSON per record.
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
  const exportedAt = meta ? String(meta.getRange('B1').getValue() || '') : '';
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

function readSheet(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const raw = values[i][0];
    if (!raw) continue;
    try { out.push(JSON.parse(raw)); } catch (e) { /* baris rusak dilewati */ }
  }
  return out;
}

function writeSheet(ss, name, rows) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const filter = sheet.getFilter();
  if (filter) filter.remove();
  sheet.clearContents();
  const values = [['json']].concat(rows.map(function (r) { return [JSON.stringify(r)]; }));
  const range = sheet.getRange(1, 1, values.length, 1);
  range.setNumberFormat('@');
  range.setValues(values);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1).setBackground('#14663f').setFontColor('#ffffff').setFontWeight('bold');
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
