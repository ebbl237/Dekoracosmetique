/*
 * DÉKORA Cloud — Back office (admin/index.html)
 * ------------------------------------------------------------------
 * - Accès réservé : compte Firebase Authentication + document admins/{uid}.
 * - Charge catalogue, commandes, messages et routines avant d'afficher le cockpit.
 * - Toute modification faite dans le cockpit est écrite dans Firestore.
 * - Commandes et messages arrivent en temps réel.
 * - Le stock est décrémenté une seule fois par commande (transaction).
 * L'admin utilise ses propres clés locales (dekora_admin_*) pour ne jamais
 * se mélanger avec le panier/les commandes d'un client sur le même navigateur.
 */
import {
  fb, enabled, auth, db, storage, CONFIG, writeLocal, readLocal, onLocalWrite, runLegacyScripts,
  statusBadge, normalizeProducts, normalizeCategories, TERMINAL_KO
} from './dekora-cloud.js';

const K = {
  products: 'dekora_admin_products',
  categories: 'dekora_admin_categories',
  orders: 'dekora_admin_orders',
  messages: 'dekora_admin_messages',
  routines: 'dekora_admin_routines'
};
let me = null;

/* ---------- Accès ---------- */
function waitForUser() {
  return new Promise(resolve => {
    const stop = fb.onAuthStateChanged(auth, u => { stop(); resolve(u); });
  });
}
async function checkAdmin() {
  const user = await waitForUser();
  if (!user) { location.replace('login.html'); return null; }
  let snap = null;
  try { snap = await fb.getDoc(fb.doc(db, 'admins', user.uid)); }
  catch (e) {
    console.error('[DEKORA] vérification admin', e);
    await fb.signOut(auth);
    location.replace('login.html?e=erreur&c=' + encodeURIComponent((e && e.code) || 'inconnue'));
    return null;
  }
  if (!snap.exists()) {
    const uid = user.uid;
    await fb.signOut(auth);
    location.replace('login.html?e=acces&uid=' + encodeURIComponent(uid));
    return null;
  }
  return user;
}

/* ---------- Chargement initial ---------- */
const byCreatedDesc = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

function tsToText(v) {
  if (v && typeof v.toDate === 'function') return v.toDate().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  return v || '';
}
function mapMessage(d) {
  const m = d.data();
  return { ...m, _doc: d.id, id: Number(m.id) || (m.createdAt?.toMillis?.() ?? Date.now()), date: m.date || tsToText(m.createdAt), createdAt: tsToText(m.createdAt), read: !!m.read };
}
function mapRoutine(d) {
  const r = d.data();
  return { skin: r.skin, goal: r.goal, frequency: r.frequency, createdAt: tsToText(r.createdAt) };
}
function mapOrder(d) {
  const o = d.data();
  const { receivedAt, ...rest } = o;
  return { ...rest, ref: o.ref || d.id, id: Number(o.id) || Date.now(), total: Number(o.total) || 0, items: Array.isArray(o.items) ? o.items : [] };
}

async function seedCatalogIfEmpty() {
  const [p, c] = await Promise.all([fb.getDoc(fb.doc(db, 'catalog', 'products')), fb.getDoc(fb.doc(db, 'catalog', 'categories'))]);
  if (p.exists() && c.exists()) return { products: p.data().items || [], categories: c.data().items || [] };
  const seed = await fetch('../data/seed-catalog.json', { cache: 'no-store' }).then(r => r.json());
  const products = p.exists() ? (p.data().items || []) : normalizeProducts(seed.products);
  const categories = c.exists() ? (c.data().items || []) : normalizeCategories(seed.categories);
  if (!p.exists()) await fb.setDoc(fb.doc(db, 'catalog', 'products'), { items: products, updatedAt: fb.serverTimestamp(), updatedBy: me.email || me.uid });
  if (!c.exists()) await fb.setDoc(fb.doc(db, 'catalog', 'categories'), { items: categories, updatedAt: fb.serverTimestamp(), updatedBy: me.email || me.uid });
  statusBadge('Catalogue initial publié dans le cloud', 'ok', 5000);
  return { products, categories };
}

async function loadAll() {
  const { products, categories } = await seedCatalogIfEmpty();
  writeLocal(K.products, normalizeProducts(products));
  writeLocal(K.categories, normalizeCategories(categories));
  const [orders, messages, routines] = await Promise.all([
    fb.getDocs(fb.query(fb.collection(db, 'orders'), fb.orderBy('createdAt', 'desc'), fb.limit(1000))),
    fb.getDocs(fb.query(fb.collection(db, 'messages'), fb.orderBy('createdAt', 'desc'), fb.limit(500))),
    fb.getDocs(fb.query(fb.collection(db, 'routines'), fb.orderBy('createdAt', 'desc'), fb.limit(500)))
  ]);
  writeLocal(K.orders, orders.docs.map(mapOrder).sort(byCreatedDesc));
  writeLocal(K.messages, messages.docs.map(mapMessage));
  writeLocal(K.routines, routines.docs.map(mapRoutine));
}

/* ---------- Cockpit -> Firestore ---------- */
function cloudSaved() { statusBadge('✓ Enregistré dans le cloud', 'ok', 1800); }
function cloudFailed(e) {
  console.error('[DEKORA] écriture cloud', e);
  statusBadge('⚠ Échec de l’enregistrement cloud : ' + (e && e.code === 'permission-denied' ? 'droits insuffisants.' : 'vérifiez la connexion, puis recommencez.'), 'err', 9000);
}
const parse = (raw, d) => { try { return JSON.parse(raw) ?? d; } catch (e) { return d; } };

function watchCockpitWrites() {
  onLocalWrite((key, raw, oldRaw) => {
    if (key === K.products) {
      const items = normalizeProducts(parse(raw, []));
      fb.setDoc(fb.doc(db, 'catalog', 'products'), { items, updatedAt: fb.serverTimestamp(), updatedBy: me.email || me.uid }).then(cloudSaved, cloudFailed);
    }
    if (key === K.categories) {
      const items = normalizeCategories(parse(raw, []));
      fb.setDoc(fb.doc(db, 'catalog', 'categories'), { items, updatedAt: fb.serverTimestamp(), updatedBy: me.email || me.uid }).then(cloudSaved, cloudFailed);
    }
    if (key === K.orders) {
      const before = new Map(parse(oldRaw, []).map(o => [o.ref, o.status]));
      const changed = parse(raw, []).filter(o => o && o.ref && before.has(o.ref) && before.get(o.ref) !== o.status);
      if (!changed.length) return;
      const batch = fb.writeBatch(db);
      changed.forEach(o => {
        batch.update(fb.doc(db, 'orders', o.ref), { status: o.status, statusUpdatedAt: fb.serverTimestamp(), statusUpdatedBy: me.email || me.uid });
        batch.set(fb.doc(db, 'tracking', o.ref), { ref: o.ref, status: o.status, updatedAt: fb.serverTimestamp() });
      });
      batch.commit().then(cloudSaved, cloudFailed);
    }
    if (key === K.messages) {
      const before = new Map(parse(oldRaw, []).map(m => [m._doc, !!m.read]));
      parse(raw, []).filter(m => m && m._doc && before.has(m._doc) && before.get(m._doc) !== !!m.read)
        .forEach(m => fb.updateDoc(fb.doc(db, 'messages', m._doc), { read: !!m.read }).then(cloudSaved, cloudFailed));
    }
  });
}

/* ---------- Temps réel Firestore -> cockpit ---------- */
function activeView() { return document.querySelector('.nav button.active')?.dataset.view || 'dashboard'; }
function modalOpen() { return [...document.querySelectorAll('.overlay')].some(o => o.style.display === 'grid'); }
function refreshIf(views) {
  try {
    const n = (readLocal(K.messages, []) || []).filter(x => !x.read).length;
    const badge = document.getElementById('msgCount'); if (badge) badge.textContent = n;
    if (views.includes(activeView()) && !modalOpen() && typeof window.render === 'function') window.render(activeView());
  } catch (e) { console.warn(e); }
}

function listenLive() {
  let first = { o: true, m: true, p: true, c: true };
  fb.onSnapshot(fb.query(fb.collection(db, 'orders'), fb.orderBy('createdAt', 'desc'), fb.limit(1000)), s => {
    const list = s.docs.map(mapOrder);
    writeLocal(K.orders, list);
    const added = s.docChanges().filter(c => c.type === 'added' && !c.doc.metadata.hasPendingWrites);
    if (!first.o && added.length) statusBadge(`🛍 ${added.length} nouvelle(s) commande(s)`, 'info', 6000);
    first.o = false;
    refreshIf(['orders', 'dashboard', 'finance']);
    applyStockQueue(list);
  }, e => console.warn('[DEKORA] écoute commandes', e));

  fb.onSnapshot(fb.query(fb.collection(db, 'messages'), fb.orderBy('createdAt', 'desc'), fb.limit(500)), s => {
    writeLocal(K.messages, s.docs.map(mapMessage));
    if (!first.m && s.docChanges().some(c => c.type === 'added')) statusBadge('✉ Nouveau message client', 'info', 6000);
    first.m = false;
    refreshIf(['messages']);
  }, e => console.warn('[DEKORA] écoute messages', e));

  fb.onSnapshot(fb.doc(db, 'catalog', 'products'), d => {
    if (d.metadata.hasPendingWrites || !d.exists()) return;
    const v = JSON.stringify(normalizeProducts(d.data().items));
    if (localStorage.getItem(K.products) !== v) { writeLocal(K.products, v); if (!first.p) refreshIf(['products', 'stock', 'categories', 'dashboard']); }
    first.p = false;
  });
  fb.onSnapshot(fb.doc(db, 'catalog', 'categories'), d => {
    if (d.metadata.hasPendingWrites || !d.exists()) return;
    const v = JSON.stringify(normalizeCategories(d.data().items));
    if (localStorage.getItem(K.categories) !== v) { writeLocal(K.categories, v); if (!first.c) refreshIf(['categories', 'products']); }
    first.c = false;
  });
}

/* ---------- Stock : décrément unique par commande ---------- */
const stockDone = new Set();
let stockBusy = false;
async function applyStockQueue(orders) {
  if (stockBusy) return;
  const todo = orders.filter(o => o.stockApplied === false && !TERMINAL_KO.includes(o.status) && !stockDone.has(o.ref));
  if (!todo.length) return;
  stockBusy = true;
  try {
    for (const o of todo) {
      await fb.runTransaction(db, async tx => {
        const oRef = fb.doc(db, 'orders', o.ref), pRef = fb.doc(db, 'catalog', 'products');
        const [os, ps] = [await tx.get(oRef), await tx.get(pRef)];
        if (!os.exists() || os.data().stockApplied !== false || !ps.exists()) return;
        const items = normalizeProducts(ps.data().items);
        for (const line of os.data().items || []) {
          const p = items.find(x => String(x.id) === String(line.id));
          if (p) p.stock = Math.max(0, (Number(p.stock) || 0) - (Number(line.qty) || 0));
        }
        tx.set(pRef, { items, updatedAt: fb.serverTimestamp(), updatedBy: 'stock-auto' });
        tx.update(oRef, { stockApplied: true, stockAppliedAt: fb.serverTimestamp() });
      });
      stockDone.add(o.ref);
    }
  } catch (e) {
    console.warn('[DEKORA] mise à jour du stock', e);
  } finally { stockBusy = false; }
}

/* ---------- Photos produits ---------- */
function installImageUpload() {
  const file = document.getElementById('productImage');
  const url = document.getElementById('productImgUrl');
  const prev = document.getElementById('productImgPreview');
  const hint = document.getElementById('productImageHint');
  if (!file || !url) return;
  url.addEventListener('input', () => { if (prev) { prev.src = /^(https?:|data:|blob:|\/)/.test(url.value) ? url.value : (url.value ? '../' + url.value : ''); prev.style.display = url.value ? 'block' : 'none'; } });
  if (!storage) {
    file.disabled = true;
    if (hint) hint.textContent = 'Téléversement désactivé (Storage requiert le plan Blaze). Collez l’adresse d’une image.';
    return;
  }
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 3 * 1024 * 1024) { statusBadge('Image refusée : format image, 3 Mo maximum.', 'err', 6000); file.value = ''; return; }
    const save = document.querySelector('#productOverlay .btn.primary');
    if (save) save.disabled = true;
    statusBadge('Téléversement de la photo…', 'info', 0);
    try {
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const sku = (document.getElementById('productSku')?.value || 'produit').replace(/[^A-Za-z0-9_-]/g, '');
      const r = fb.storageRef(storage, `public/products/${sku}-${Date.now()}.${ext}`);
      await fb.uploadBytes(r, f, { contentType: f.type, cacheControl: 'public,max-age=31536000' });
      url.value = await fb.getDownloadURL(r);
      if (prev) { prev.src = url.value; prev.style.display = 'block'; }
      statusBadge('✓ Photo prête. Pensez à « Enregistrer ».', 'ok', 4000);
    } catch (e) { cloudFailed(e); }
    finally { if (save) save.disabled = false; }
  });
}

/* ---------- Session ---------- */
function installSession() {
  const out = document.querySelector('.side .logout');
  if (out) out.onclick = async () => { await fb.signOut(auth); location.replace('login.html'); };
  const sub = document.querySelector('.brand p');
  if (sub && me) sub.textContent = 'Connecté : ' + (me.email || 'administrateur');
}

/* ---------- Démarrage ---------- */
function unlock() { document.documentElement.classList.remove('dk-admin-locked'); }

async function start() {
  if (!enabled) {
    statusBadge('Mode local : Firebase n’est pas encore configuré (js/firebase-config.js).', 'warn', 0);
    unlock();
    runLegacyScripts();
    return;
  }
  me = await checkAdmin();
  if (!me) return;
  try {
    await loadAll();
  } catch (e) {
    console.error('[DEKORA] chargement admin', e);
    statusBadge('⚠ Impossible de charger les données cloud. Rechargez la page.', 'err', 0);
    return; // on n'affiche pas un cockpit vide qui pourrait écraser le cloud
  }
  watchCockpitWrites();
  unlock();
  runLegacyScripts();
  window.addEventListener('dekora:ready', () => { installSession(); installImageUpload(); listenLive(); }, { once: true });
  if (window.__dk && window.__dk.started) { installSession(); installImageUpload(); listenLive(); }
}
start();
