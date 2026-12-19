// state.js — state global, settings cache, event bus, status sinkronisasi
import * as db from './db.js';

const listeners = new Map(); // ev -> Set<fn>
export const on = (ev, fn) => {
  if (!listeners.has(ev)) listeners.set(ev, new Set());
  listeners.get(ev).add(fn);
  return () => listeners.get(ev)?.delete(fn);
};
export const emit = (ev, data) => (listeners.get(ev) || []).forEach(fn => { try { fn(data); } catch (_) { } });

export const state = {
  settings: {},
  sync: { status: 'idle', message: '', pending: false },
  dbReady: false,
};

export async function loadSettings() {
  const rows = await db.all('settings');
  state.settings = {};
  for (const r of rows) state.settings[r.key] = r.value;
  return state.settings;
}
export async function getSetting(key, fallback = null) {
  if (key in state.settings) return state.settings[key];
  const v = await db.getSetting(key, fallback);
  state.settings[key] = v;
  return v;
}
export async function setSetting(key, value) {
  state.settings[key] = value;
  await db.setSetting(key, value);
  emit('settings', { key, value });
}

export function setSync(s) {
  state.sync = { ...state.sync, ...s };
  emit('sync', state.sync);
}

export async function init() {
  await db.all('foods'); // pastikan DB terbuka & schema terpasang
  await loadSettings();
  state.dbReady = true;
  emit('ready');
}
