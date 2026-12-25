/* =====================================================================
 * html.js — MBV.Html : échappement et gabarit HTML sûr
 * MicroWave, BLR & VSAT Lab
 *
 * Sans page ni réseau (fonctionne sous Node) : chargé en premier, utilisé
 * par toutes les vues de l’application (interface, documentation, exercices, examen).
 *
 *   esc(v)             texte → HTML (& < > " ' remplacés)
 *   html`…${v}…`       gabarit : chaque valeur est échappée, sauf un fragment
 *                      déjà sûr (résultat d'un autre html`…` ou de brut()) ;
 *                      un tableau est joint (chaque élément traité de même) ;
 *                      false, null et undefined ne donnent rien.
 *   brut(t)            HTML de confiance (texte écrit dans le code, contenu
 *                      des TP et du cours) : à n'utiliser que pour cela.
 *   poser(el, f)       el.innerHTML = f, f obligatoirement un fragment sûr :
 *                      une chaîne ordinaire est affichée comme du texte.
 *
 * Règle (audit du 2026-12-23) : toute nouvelle affectation de innerHTML passe
 * par poser() ; tools/tests.js compte les affectations directes restantes et
 * refuse qu'il y en ait davantage.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  const ENTITES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ENTITES[c]);

  /** Fragment HTML sûr (déjà échappé ou écrit dans le code). */
  class Brut {
    constructor(t) {
      this.t = t;
    }
    toString() {
      return this.t;
    }
  }
  const estBrut = (v) => v instanceof Brut;
  const brut = (t) => (t instanceof Brut ? t : new Brut(t === undefined || t === null ? '' : String(t)));

  function valeur(v) {
    if (v instanceof Brut) return v.t;
    if (Array.isArray(v)) return v.map(valeur).join('');
    if (v === false || v === null || v === undefined) return '';
    return esc(v);
  }
  /** Gabarit étiqueté : html`<b>${nom}</b>` → fragment sûr. */
  function html(chaines, ...vals) {
    let out = chaines[0];
    for (let i = 0; i < vals.length; i++) out += valeur(vals[i]) + chaines[i + 1];
    return new Brut(out);
  }
  /** Joint des fragments (ou des textes, échappés) avec un séparateur de confiance. */
  const joindre = (liste, sep = '') => new Brut(liste.map(valeur).join(valeur(brut(sep))));
  /** Remplace le contenu d'un élément par un fragment sûr. */
  function poser(el, f) {
    if (!el) return el;
    el.innerHTML = valeur(f);
    return el;
  }

  MBV.Html = { esc, html, brut, estBrut, joindre, poser, Brut };
})(typeof window !== 'undefined' ? window : globalThis);
