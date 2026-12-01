/*
 * DÉKORA — amorçage (script classique, chargé en tête de page, avant tout le reste)
 * Les scripts historiques de la page sont marqués type="text/x-dekora".
 * __dk.run() les exécute dans l'ordre, une fois les données cloud prêtes.
 * Filet de sécurité : si le module cloud ne répond pas, la page démarre quand même
 * (données locales) au bout de 8 secondes. Désactivé sur l'admin (window.__dk.noFallback).
 */
(function () {
  var dk = window.__dk = window.__dk || { dcl: false, load: false, started: false };
  document.addEventListener('DOMContentLoaded', function () { dk.dcl = true; });
  window.addEventListener('load', function () { dk.load = true; });

  function execAll() {
    if (dk.started) return;
    dk.started = true;
    var list = document.querySelectorAll('script[type="text/x-dekora"]');
    for (var i = 0; i < list.length; i++) {
      var old = list[i], s = document.createElement('script');
      for (var j = 0; j < old.attributes.length; j++) {
        var a = old.attributes[j];
        if (a.name !== 'type') s.setAttribute(a.name, a.value);
      }
      s.text = old.textContent;
      old.parentNode.replaceChild(s, old); // exécution synchrone, dans l'ordre
    }
    // Les écouteurs DOMContentLoaded / load des scripts historiques arrivent après coup :
    document.dispatchEvent(new Event('DOMContentLoaded'));
    if (dk.load) window.dispatchEvent(new Event('load'));
    try { window.dispatchEvent(new CustomEvent('dekora:ready')); } catch (e) {}
  }

  /** Lance les scripts historiques dès que le DOM est prêt. */
  dk.run = function () {
    if (dk.dcl) { execAll(); return; }
    document.addEventListener('DOMContentLoaded', function () { setTimeout(execAll, 0); });
  };

  if (!dk.noFallback) dk.fallbackTimer = setTimeout(function () {
    if (!dk.started) {
      console.warn('[DEKORA] Module cloud indisponible : démarrage en mode local.');
      dk.fallback = true;
      dk.run();
    }
  }, 8000);
})();
