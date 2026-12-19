// migrate.js — impor data lama (localStorage v1 / file JSON / remote lama)
import * as db from './db.js';
import * as sync from './sync.js';
import { setSetting } from './state.js';
import { today, nowIso } from './util.js';

export const LEGACY_KEY = 'dmdi_v1';

export function readLegacyLocal() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const S = JSON.parse(raw);
    if (!S || typeof S !== 'object') return null;
    return S;
  } catch (_) { return null; }
}

export async function readLegacyFile(file) {
  const text = await file.text();
  const S = JSON.parse(text);
  return S;
}

// preview: hitung entitas yang akan dibuat dari snapshot v2 hasil konversi
export function previewCounts(snap) {
  const d = snap?.data || {};
  const c = {};
  for (const k of ['foods', 'packages', 'packageItems', 'customers', 'brokers', 'orders', 'orderItems', 'payments', 'productionTasks', 'productionTaskItems', 'shoppingItems', 'shoppingHistory']) {
    c[k] = (d[k] || []).length;
  }
  return c;
}

export async function runMigration(snap, { source = 'localStorage' } = {}) {
  if (!snap || snap.version !== 2) throw new Error('Data tidak valid');
  await sync.importSnapshotV2(snap, { merge: true });
  await setSetting('legacyMigrated', { at: nowIso(), source, counts: previewCounts(snap) });
  await db.audit('system', 'migration', 'legacy_import', source);
  return previewCounts(snap);
}

export async function migrationStatus() {
  return db.getSetting('legacyMigrated', null);
}

// apakah masih ada data lama yang belum dimigrasi?
export function hasLegacyLocal() {
  const S = readLegacyLocal();
  if (!S) return false;
  return ['foods', 'pk', 'orders', 'shop', 'shopHistory'].some(k => Array.isArray(S[k]) && S[k].length);
}
