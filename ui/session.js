/* =====================================================================
 * ui/session.js — ergonomie : thème, panneaux redimensionnables, session
 * MicroWave, BLR & VSAT Lab
 *
 * Thème clair ou sombre (mbv-theme), tailles des panneaux (mbv-layout), session restaurée (mbv-session-v1,
 * jamais pendant un examen).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.session = function (ctx) {
  const { tard, S, $, $$, applyView, changer, initDefs, loadTopology, log, lsGetE, lsSetE, PROJET, serialize, stat } = ctx;
  const findActivity = (...a) => tard.findActivity(...a); // liaison tardive : ui/activites.js
  const render = (...a) => tard.render(...a); // liaison tardive : ui/canevas.js
  const renderCoach = (...a) => tard.renderCoach(...a); // liaison tardive : ui/activites.js
  const renderInspector = (...a) => tard.renderInspector(...a); // liaison tardive : ui/inspecteur.js
  const setMode = (...a) => tard.setMode(...a); // liaison tardive : ui/interactions.js
  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  function applyTheme(t, opts = {}) {
    if (t === 'light') document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    if (!opts.temporary) lsSetE('mbv-theme', t === 'light' ? 'light' : null);
    initDefs();
    render();
    if (!opts.temporary) {
      renderInspector({ keepProps: true });
      stat('theme_' + t);
    }
  }
  /** Poignées de redimensionnement : boîte à outils, inspecteur, console. */
  const LAYOUT_VARS = { left: '--left-w', right: '--right-w', console: '--console-h' };
  const LAYOUT_LIMITS = { left: [180, 480], right: [300, 720], console: [90, 520] };
  function initResizers() {
    let saved = {};
    try {
      saved = JSON.parse(lsGetE('mbv-layout') || '{}') || {};
    } catch (e) {
      saved = {};
    }
    for (const [k, v] of Object.entries(saved)) if (LAYOUT_VARS[k] && Number.isFinite(v)) document.documentElement.style.setProperty(LAYOUT_VARS[k], v + 'px');
    const save = () => {
      const o = {};
      for (const [k, name] of Object.entries(LAYOUT_VARS)) {
        const v = document.documentElement.style.getPropertyValue(name);
        if (v) o[k] = parseFloat(v);
      }
      lsSetE('mbv-layout', Object.keys(o).length ? JSON.stringify(o) : null);
    };
    $$('.resizer').forEach((h) => {
      const k = h.dataset.resize;
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          h.setPointerCapture(e.pointerId);
        } catch (err) {
          /* pointeur non capturable (événement simulé) : le glisser fonctionne quand même */
        }
        h.classList.add('dragging');
        document.body.classList.add('resizing');
        const start = { x: e.clientX, y: e.clientY, w: $('#toolbox').offsetWidth, r: $('#inspector').offsetWidth, c: $('#console').offsetHeight };
        const move = (ev) => {
          const [lo, hi] = LAYOUT_LIMITS[k];
          const val = k === 'left' ? start.w + ev.clientX - start.x : k === 'right' ? start.r - (ev.clientX - start.x) : start.c - (ev.clientY - start.y);
          document.documentElement.style.setProperty(LAYOUT_VARS[k], Math.round(Math.max(lo, Math.min(hi, val))) + 'px');
          applyView();
        };
        const up = () => {
          h.classList.remove('dragging');
          document.body.classList.remove('resizing');
          h.removeEventListener('pointermove', move);
          h.removeEventListener('pointerup', up);
          save();
          applyView();
        };
        h.addEventListener('pointermove', move);
        h.addEventListener('pointerup', up);
      });
      h.addEventListener('dblclick', () => {
        document.documentElement.style.removeProperty(LAYOUT_VARS[k]);
        save();
        applyView();
      });
    });
  }
  /* Session : la topologie, la vue, le mode et le TP en cours sont mémorisés sur le poste et restaurés à l'ouverture. */
  const LS_SESSION = 'mbv-session-v1';
  let sessionTimer = null;
  function scheduleSessionSave() {
    if (S.examActive || S.restoringSession || S.carteTemporaire) return;
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(saveSession, 700);
  }
  function saveSession() {
    if (S.examActive || S.carteTemporaire) return;
    if (!S.topo.nodes.length) {
      lsSetE(LS_SESSION, null);
      return;
    }
    const data = { savedAt: Date.now(), topo: serialize(), view: S.view, mode: S.mode, labId: S.lab ? S.lab.id : null, labStep: S.labStep || 0 };
    lsSetE(LS_SESSION, JSON.stringify(data));
  }
  /** Session abîmée : mise de côté (elle ne doit ni bloquer l'ouverture, ni être écrasée). */
  function sessionIllisible(err) {
    lsSetE(LS_SESSION + '-illisible', lsGetE(LS_SESSION));
    lsSetE(LS_SESSION, null);
    log('La dernière session n’a pas pu être restaurée : ' + err.message, 'warn');
  }
  /** Restaure la dernière session (sauf examen en cours, repris par exam.js). */
  function restoreSession() {
    if (lsGetE('mbv-examen-en-cours-v1')) return false;
    let d = null;
    try {
      d = JSON.parse(lsGetE(LS_SESSION) || 'null');
    } catch (e) {
      sessionIllisible(e);
      return false;
    }
    if (!d || !d.topo || !Array.isArray(d.topo.nodes) || !d.topo.nodes.length) return false;
    let lu = null;
    try {
      lu = PROJET.lire(d.topo, { cable: $('#link-medium').value });
    } catch (e) {
      sessionIllisible(e);
      return false;
    }
    S.restoringSession = true;
    try {
      loadTopology(null, { silent: true, lu });
      if (d.view && Number.isFinite(d.view.k)) S.view = d.view;
      setMode(d.mode || 'design');
      const lab = d.labId ? findActivity(d.labId) : null;
      if (lab) {
        S.lab = lab;
        S.labStep = Math.min(Math.max(0, d.labStep || 0), lab.steps.length - 1);
        $('#lab-coach').hidden = false;
        renderCoach();
      }
    } finally {
      S.restoringSession = false;
    }
    changer('projet');
    applyView();
    const when = new Date(d.savedAt || Date.now()).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    log(`↺ Session restaurée (${when}) : « ${S.topo.settings.title || 'Topologie sans titre'} ». « Nouveau » pour repartir d’une page blanche.`, 'info');
    return true;
  }

  return { currentTheme, applyTheme, initResizers, LS_SESSION, scheduleSessionSave, saveSession, restoreSession };
  };
})(window);
