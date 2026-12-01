/*
 * DÉKORA Cloud — Boutique (index.html)
 * ------------------------------------------------------------------
 * 1. Charge le catalogue et les contenus publiés (Firestore) avant de lancer la page.
 * 2. Applique en direct les modifications faites par l'administration.
 * 3. Envoie les commandes, messages de contact, inscriptions newsletter et routines.
 * 4. Remplace le suivi de commande local par un suivi en ligne (collection "tracking").
 * Panier, favoris et compte client restent dans le navigateur (V1).
 */
import {
  fb, enabled, db, writeLocal, readLocal, onLocalWrite, notifyPage, runLegacyScripts,
  withTimeout, statusBadge, normalizeProducts, categoriesForShop, TERMINAL_KO
} from './dekora-cloud.js';

const SITE_KEYS = ['content', 'tips', 'promos', 'category_images', 'settings', 'coupons', 'official_identity_v2'];
const SENT_KEY = 'dekora_cloud_sent_orders';      // références déjà transmises
const PENDING_KEY = 'dekora_cloud_pending_orders'; // commandes en attente d'envoi

const toast = (t) => (typeof window.toast === 'function' ? window.toast(t) : statusBadge(t, 'info'));

/* ---------- 1. Données publiées -> localStorage ---------- */
function applyCatalogDoc(id, data) {
  if (!data) return [];
  const changed = [];
  if (id === 'products' && Array.isArray(data.items)) {
    const v = JSON.stringify(normalizeProducts(data.items));
    if (localStorage.getItem('dekora_products') !== v) { writeLocal('dekora_products', v); changed.push(['dekora_products', v]); }
    writeLocal('dekora_catalog_bootstrapped', '1');
  }
  if (id === 'categories' && Array.isArray(data.items)) {
    const v = JSON.stringify(categoriesForShop(data.items));
    if (localStorage.getItem('dekora_categories') !== v) { writeLocal('dekora_categories', v); changed.push(['dekora_categories', v]); }
    writeLocal('dekora_categories_bootstrapped', '1');
  }
  return changed;
}
function applySiteDoc(id, data) {
  if (!data || !SITE_KEYS.includes(id) || !('value' in data)) return [];
  const key = 'dekora_' + id, v = JSON.stringify(data.value);
  if (localStorage.getItem(key) === v) return [];
  writeLocal(key, v);
  return [[key, v]];
}

async function loadPublished() {
  const [cat, site] = await Promise.all([
    fb.getDocs(fb.collection(db, 'catalog')),
    fb.getDocs(fb.collection(db, 'site'))
  ]);
  const changes = [];
  cat.forEach(d => changes.push(...applyCatalogDoc(d.id, d.data())));
  site.forEach(d => changes.push(...applySiteDoc(d.id, d.data())));
  // Réponse arrivée après le démarrage de la page (réseau lent) : on rafraîchit l'affichage.
  if (window.__dk && window.__dk.started) changes.forEach(([k, v]) => notifyPage(k, v));
  return true;
}

function listenPublished() {
  const push = (changes) => changes.forEach(([k, v]) => notifyPage(k, v));
  fb.onSnapshot(fb.collection(db, 'catalog'), s => s.docChanges().forEach(c => push(applyCatalogDoc(c.doc.id, c.doc.data()))),
    e => console.warn('[DEKORA] écoute catalogue', e));
  fb.onSnapshot(fb.collection(db, 'site'), s => s.docChanges().forEach(c => push(applySiteDoc(c.doc.id, c.doc.data()))),
    e => console.warn('[DEKORA] écoute contenus', e));
}

/* ---------- 2. Commandes ---------- */
const PAYMENTS = ['Mobile Money', 'Espèces à la livraison'];
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

function normalizeOrder(o) {
  const c = o.customer || {};
  const products = readLocal('dekora_products', []) || [];
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 50).map(it => {
    const p = products.find(x => String(x.id) === String(it.id)) || {};
    const unit = Number(it.unitPrice ?? it.price ?? p.price) || 0;
    return { id: Number(it.id) || 0, qty: Math.max(1, Number(it.qty) || 1), name: str(it.name || p.name || 'Article', 200), price: unit, unitPrice: unit };
  });
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const discount = Math.max(0, Number(o.discount) || 0);
  const total = Math.max(0, Number(o.total ?? subtotal - discount) || 0);
  const payment = PAYMENTS.includes(o.payment || o.paymentMethod) ? (o.payment || o.paymentMethod) : 'À définir';
  const order = {
    ref: str(o.ref, 24).toUpperCase(),
    id: Number(o.id) || Date.now(),
    name: str(o.name || c.name, 120),
    email: str(o.email || c.email || o.clientEmail, 160),
    phone: str(o.phone || c.phone, 30),
    commune: str(o.commune || c.commune, 80),
    quartier: str(o.quartier || c.quartier, 120),
    address: str(o.address || c.address, 500),
    payment, items, subtotal, discount, total,
    status: 'Nouvelle',
    createdAt: str(o.createdAt || o.date || new Date().toISOString(), 40),
    source: 'boutique',
    stockApplied: false
  };
  if (window.__dekoraPromo) order.promo = str(window.__dekoraPromo, 40);
  return order;
}

async function sendOrder(raw) {
  const order = normalizeOrder(raw);
  const batch = fb.writeBatch(db);
  batch.set(fb.doc(db, 'orders', order.ref), { ...order, receivedAt: fb.serverTimestamp() });
  batch.set(fb.doc(db, 'tracking', order.ref), { ref: order.ref, status: 'Nouvelle', updatedAt: fb.serverTimestamp() });
  await batch.commit();
  return order.ref;
}

function markSent(ref) {
  const sent = readLocal(SENT_KEY, []);
  if (!sent.includes(ref)) { sent.push(ref); writeLocal(SENT_KEY, sent.slice(-200)); }
  writeLocal(PENDING_KEY, (readLocal(PENDING_KEY, []) || []).filter(o => o.ref !== ref));
}

async function flushOrders(list, { silentOk = false } = {}) {
  for (const o of list) {
    try {
      await sendOrder(o);
      markSent(String(o.ref).toUpperCase());
      if (!silentOk) statusBadge('✓ Commande transmise à DÉKORA', 'ok');
    } catch (e) {
      console.error('[DEKORA] envoi commande', o.ref, e);
      const pend = readLocal(PENDING_KEY, []) || [];
      if (!pend.some(x => x.ref === o.ref)) { pend.push(o); writeLocal(PENDING_KEY, pend.slice(-20)); }
      statusBadge('⚠ Commande enregistrée sur cet appareil, envoi à DÉKORA en attente de connexion. Gardez votre référence.', 'warn', 9000);
    }
  }
}

function watchOrders() {
  onLocalWrite((key, raw, oldRaw) => {
    if (key !== 'dekora_orders') return;
    let now = [], before = [];
    try { now = JSON.parse(raw) || []; before = JSON.parse(oldRaw || '[]') || []; } catch (e) { return; }
    const known = new Set([...before.map(o => o && o.ref), ...(readLocal(SENT_KEY, []) || [])]);
    const fresh = now.filter(o => o && o.ref && !known.has(o.ref) && !known.has(String(o.ref).toUpperCase()));
    if (fresh.length) flushOrders(fresh);
  });
  const pending = readLocal(PENDING_KEY, []) || [];
  if (pending.length) flushOrders(pending, { silentOk: true });
}

/* ---------- 3. Suivi de commande en ligne ---------- */
const STEPS = ['Nouvelle', 'Confirmée', 'En préparation', 'Expédiée', 'En livraison', 'Livrée'];
const STEP_OF = {
  'Nouvelle': 0, 'En attente de paiement': 0, 'Payée': 1, 'Confirmée': 1,
  'Préparation': 2, 'En préparation': 2, 'Prête à expédier': 2,
  'Expédiée': 3, 'En transit': 3, 'En livraison': 4, 'Livrée': 5
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

async function fetchStatus(ref) {
  const snap = await fb.getDoc(fb.doc(db, 'tracking', ref));
  return snap.exists() ? snap.data().status : null;
}

function updateLocalStatus(ref, status) {
  const orders = readLocal('dekora_orders', []) || [];
  let touched = false;
  orders.forEach(o => { if (o && String(o.ref).toUpperCase() === ref && o.status !== status) { o.status = status; touched = true; } });
  if (touched) writeLocal('dekora_orders', orders);
}

function renderTracking(box, ref, status, local) {
  if (!status) {
    box.innerHTML = '<div class="empty">Référence introuvable. Vérifiez le numéro de commande.</div>';
    return;
  }
  const ko = TERMINAL_KO.includes(status);
  const ix = STEP_OF[status] ?? 0;
  const pay = local && (local.payment || local.paymentMethod);
  box.innerHTML = `<div class="form"><h3 style="color:var(--violet)">Commande ${esc(ref)}</h3>
    <p>Statut actuel : <b>${esc(status)}</b></p>${pay ? `<p>Règlement choisi : <b>${esc(pay)}</b></p>` : ''}
    <div class="status">${ko ? `<div class="done">✕ ${esc(status)}</div>` : STEPS.map((s, i) => `<div class="${i <= ix ? 'done' : ''}">${i <= ix ? '✓' : '○'} ${s}</div>`).join('')}</div></div>`;
}

async function cloudTrack() {
  const input = document.querySelector('#trackInput'), box = document.querySelector('#trackResult');
  if (!input || !box) return;
  const ref = input.value.trim().toUpperCase();
  if (!ref) return;
  const local = (readLocal('dekora_orders', []) || []).find(o => o && String(o.ref).toUpperCase() === ref);
  box.innerHTML = '<div class="empty">Recherche de votre commande…</div>';
  try {
    const status = await fetchStatus(ref);
    if (status) updateLocalStatus(ref, status);
    renderTracking(box, ref, status || (local && local.status) || null, local);
  } catch (e) {
    console.warn('[DEKORA] suivi', e);
    renderTracking(box, ref, local ? local.status : null, local);
    if (local) statusBadge('Suivi hors ligne : dernier statut connu sur cet appareil.', 'warn');
  }
}

function installTracking() {
  window.track = cloudTrack;
  const form = document.querySelector('#trackForm');
  if (form) form.onsubmit = (e) => { e.preventDefault(); cloudTrack(); };
  window.openTracking = (ref) => {
    document.querySelectorAll('.dk13-overlay').forEach(m => m.remove());
    const input = document.querySelector('#trackInput');
    if (input) input.value = ref;
    document.querySelector('#suivi')?.scrollIntoView({ behavior: 'smooth' });
    cloudTrack();
  };
}

/** Met à jour les statuts des commandes passées depuis cet appareil (espace client). */
async function refreshMyOrders() {
  const orders = (readLocal('dekora_orders', []) || []).filter(o => o && o.ref).slice(0, 20);
  for (const o of orders) {
    try {
      const ref = String(o.ref).toUpperCase();
      const status = await fetchStatus(ref);
      if (status) updateLocalStatus(ref, status);
    } catch (e) { /* hors ligne : on garde le statut local */ }
  }
}

/* ---------- 4. Formulaires : contact, newsletter, routine ---------- */
function installForms() {
  const contact = document.querySelector('#contactForm');
  if (contact) contact.addEventListener('submit', () => {
    const [name, email] = [...contact.querySelectorAll('input')].map(i => i.value.trim());
    const body = (contact.querySelector('textarea')?.value || '').trim();
    if (!name || !email || !body) return;
    const now = new Date();
    fb.addDoc(fb.collection(db, 'messages'), {
      id: now.getTime(), name: name.slice(0, 120), email: email.slice(0, 160),
      subject: 'Message du site', body: body.slice(0, 5000),
      date: now.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }),
      read: false, createdAt: fb.serverTimestamp(), source: 'boutique'
    }).catch(e => { console.error('[DEKORA] contact', e); statusBadge('⚠ Message non transmis. Réessayez ou écrivez-nous sur WhatsApp.', 'err', 8000); });
  }, true); // phase de capture : avant le reset() du script historique

  const nl = document.querySelector('#newsletter');
  if (nl) nl.addEventListener('submit', () => {
    const email = (nl.querySelector('input[type=email]')?.value || '').trim().toLowerCase();
    if (!/^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(email) || email.length > 160) return;
    fb.setDoc(fb.doc(db, 'newsletter', email), { email, createdAt: fb.serverTimestamp(), source: 'boutique' })
      .catch(e => { if (e && e.code !== 'permission-denied') console.warn('[DEKORA] newsletter', e); }); // déjà inscrit = refus normal
  }, true);

  const routine = document.querySelector('#routineForm');
  if (routine) routine.addEventListener('submit', () => {
    const v = id => (document.getElementById(id)?.value || '').slice(0, 60);
    if (!v('skin') || !v('objective')) return;
    fb.addDoc(fb.collection(db, 'routines'), { skin: v('skin'), goal: v('objective'), frequency: v('freq'), createdAt: fb.serverTimestamp() })
      .catch(e => console.warn('[DEKORA] routine', e));
  }, true);
}

/* ---------- Démarrage ---------- */
async function start() {
  if (!enabled) { runLegacyScripts(); return; }
  const ok = await withTimeout(loadPublished().catch(e => { console.warn('[DEKORA] chargement cloud', e); return false; }), 4000);
  if (!ok) console.warn('[DEKORA] Données cloud lentes ou indisponibles : démarrage avec le cache local.');
  watchOrders();
  runLegacyScripts();
  const after = () => {
    installTracking();
    installForms();
    listenPublished();
    refreshMyOrders();
  };
  if (window.__dk && window.__dk.started && document.readyState !== 'loading') setTimeout(after, 0);
  else window.addEventListener('dekora:ready', () => setTimeout(after, 0), { once: true });
}
start();
