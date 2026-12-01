/*
 * DÉKORA Cloud — noyau commun (boutique + administration)
 * ------------------------------------------------------------------
 * Rôle : initialiser Firebase, exécuter les scripts historiques de la page
 * APRÈS chargement des données cloud, et relier localStorage <-> Firestore.
 *
 * Les scripts historiques de la page (prototype localStorage) sont marqués
 * type="text/x-dekora" : ils ne s'exécutent pas d'eux-mêmes. runLegacyScripts()
 * les lance dans l'ordre une fois les données cloud copiées dans localStorage.
 */
import CONFIG from './firebase-config.js';
import * as fb from './vendor/firebase-sdk-13.4.0.js';

export { fb, CONFIG };

const cfg = CONFIG && CONFIG.firebase || {};
export const enabled = !!(cfg.apiKey && !String(cfg.apiKey).startsWith('REMPLACER') && cfg.projectId);

let app = null, auth = null, db = null, storage = null;
if (enabled) {
  app = fb.initializeApp(cfg);
  auth = fb.getAuth(app);
  try {
    db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) });
  } catch (e) {
    console.warn('[DEKORA] Cache Firestore persistant indisponible, mode mémoire.', e);
    db = fb.initializeFirestore(app, {});
  }
  if (CONFIG.storageEnabled) storage = fb.getStorage(app);
  if (CONFIG.useEmulators) {
    const h = location.hostname || '127.0.0.1';
    fb.connectAuthEmulator(auth, `http://${h}:9099`, { disableWarnings: true });
    fb.connectFirestoreEmulator(db, h, 8080);
    if (storage) fb.connectStorageEmulator(storage, h, 9199);
  }
} else {
  console.info('[DEKORA] Firebase non configuré (js/firebase-config.js) : mode local prototype.');
}
export { app, auth, db, storage };

/* ---------------- localStorage : écriture silencieuse + écoute ---------------- */
const nativeSetItem = Storage.prototype.setItem;
let silent = 0;
const listeners = [];

/** Écrit dans localStorage sans déclencher la synchronisation cloud. */
export function writeLocal(key, value) {
  silent++;
  try { nativeSetItem.call(localStorage, key, typeof value === 'string' ? value : JSON.stringify(value)); }
  finally { silent--; }
}
export function readLocal(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
}
/** Appelle handler(key, newRaw, oldRaw) à chaque écriture localStorage faite par l'application. */
export function onLocalWrite(handler) { listeners.push(handler); }

Storage.prototype.setItem = function (key, value) {
  const isLocal = this === window.localStorage;
  const old = isLocal && !silent && listeners.length ? this.getItem(key) : null;
  nativeSetItem.call(this, key, value);
  if (isLocal && !silent) {
    for (const h of listeners) { try { h(String(key), String(value), old); } catch (e) { console.error('[DEKORA] sync', e); } }
  }
};

/** Prévient les scripts de la page qu'une clé a changé (ils écoutent l'événement "storage"). */
export function notifyPage(key, newValue) {
  try { window.dispatchEvent(new StorageEvent('storage', { key, newValue: newValue == null ? null : String(newValue), storageArea: localStorage })); }
  catch (e) { window.dispatchEvent(new Event('storage')); }
}

/* ---------------- exécution différée des scripts historiques ---------------- */
/** Lance les scripts historiques (voir js/dekora-boot.js). Idempotent. */
export function runLegacyScripts() {
  const dk = window.__dk;
  if (dk && dk.run) dk.run();
  else console.error('[DEKORA] js/dekora-boot.js absent : scripts de la page non lancés.');
}
/** Vrai si la page a dû démarrer sans attendre le cloud (filet de sécurité). */
export function startedWithoutCloud() { return !!(window.__dk && window.__dk.started); }

/** Résout la promesse, ou null après ms millisecondes. */
export function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(r => setTimeout(() => r(null), ms))]);
}

/* ---------------- petit indicateur d'état (non bloquant) ---------------- */
export function statusBadge(text, tone = 'ok', ms = 2600) {
  let el = document.getElementById('dkCloudBadge');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dkCloudBadge';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:100000;padding:10px 14px;border-radius:12px;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.18);transition:opacity .25s;max-width:340px';
    document.body.appendChild(el);
  }
  const tones = { ok: ['#effaf3', '#17643a'], warn: ['#fff6e5', '#7a4b00'], err: ['#fdecec', '#8a1c1c'], info: ['#f3eef8', '#4b145f'] };
  const [bg, fg] = tones[tone] || tones.info;
  el.style.background = bg; el.style.color = fg; el.style.opacity = '1'; el.textContent = text;
  clearTimeout(el._t);
  if (ms) el._t = setTimeout(() => { el.style.opacity = '0'; }, ms);
}

/* ---------------- utilitaires de données ---------------- */
export const TERMINAL_KO = ['Annulée', 'Paiement échoué', 'Échec livraison', 'Retournée', 'Remboursée'];

export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Produits : format commun boutique + admin (sur-ensemble des deux prototypes). */
export function normalizeProducts(items) {
  const list = Array.isArray(items) ? items.filter(p => p && typeof p === 'object') : [];
  let maxId = list.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
  const skus = new Set();
  return list.map((p, i) => {
    const id = Number(p.id) > 0 ? Number(p.id) : ++maxId;
    let sku = String(p.sku || '').trim() || `DK-${String(id).padStart(3, '0')}`;
    while (skus.has(sku)) sku = `${sku}-${i}`;
    skus.add(sku);
    const state = p.state || (p.published === false ? 'Brouillon' : 'Publié');
    return { ...p, id, sku, state, published: state === 'Publié', price: Number(p.price) || 0, stock: Math.max(0, Number(p.stock) || 0) };
  });
}

/** Catégories : objets {name, slug, state} côté cloud/admin. */
export function normalizeCategories(items) {
  const list = (Array.isArray(items) ? items : []).map(c => typeof c === 'string'
    ? { name: c, slug: slugify(c) || 'toutes', state: 'Active' }
    : { name: String(c.name || ''), slug: c.slug || slugify(c.name), state: c.state || 'Active' })
    .filter(c => c.name);
  if (!list.some(c => c.name === 'Toutes')) list.unshift({ name: 'Toutes', slug: 'toutes', state: 'Active' });
  return list;
}
/** Catégories au format attendu par la boutique : liste de libellés, "Toutes" en premier. */
export function categoriesForShop(items) {
  return ['Toutes', ...normalizeCategories(items).filter(c => c.name !== 'Toutes' && c.state !== 'Inactive').map(c => c.name)];
}
