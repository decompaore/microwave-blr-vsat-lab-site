/* =====================================================================
 * app.js — Interface interactive SVG
 * MicroWave, BLR & VSAT Lab
 *
 * Contenu :
 *   1. Constantes de l'interface (catalogue et géométrie : projet.js)
 *   2. État de l'application, historique (annuler / rétablir)
 *   4. Moteur de simulation : FH, BLR, VSAT → état des liens → réseau IP
 *   5. Rendu SVG du canevas (segment spatial / terrestre, liens, faisceaux)
 *   6. Interactions (glisser-déposer, outils, zoom, clavier)
 *   7. Inspecteur : paramètres, bilan pas à pas, profil Fresnel, réseau
 *   8. Console, journal, flux de trafic, animation des paquets
 *   9. Fichiers (JSON), export SVG, TP & documentation, API pour labs.js
 *
 * Dépend de : radio_physics.js, sat_physics.js, ip_network.js, projet.js (et
 * labs.js si présent). Script classique : fonctionne en double-clic (file://).
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const U = MBV.Util;
  const RP = MBV.RadioPhysics;
  const SP = MBV.SatPhysics;
  const NET = MBV.IpNetwork;
  if (!U || !RP || !SP || !NET || !MBV.Projet || !MBV.Moteur) {
    document.body.innerHTML = '<div class="noscript">Fichiers moteurs manquants (radio_physics.js, sat_physics.js, ip_network.js, projet.js, moteur.js).</div>';
    return;
  }

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const fmt = U.fmt;
  const esc = MBV.Html.esc; // html.js (échappement commun)
  const { html, brut, joindre, poser } = MBV.Html; // gabarit sûr : toute nouvelle vue passe par html`…` et poser()

  /* ------------------------------------------------------------------
   * 1. CONSTANTES
   * ------------------------------------------------------------------ */
  const PROJET = MBV.Projet;
  const { GRID, HORIZON_Y, GROUND_MIN_Y, ORBIT_Y, REF, TOWER_MIN_M, TOWER_MAX_M, SITE_TYPES, MOUNTABLE, D2D_TERMINALS, ENDPOINT_TYPES, RADIO_MEDIA, CATALOG, MEDIUM_LABEL, CLS_LABEL, num, emptyTopology } = PROJET;
  const { C_KM_MS, RECETTE_TOL, D2D_MEDIA } = MBV.Moteur;
  /** Version de l'application (edition.js) : enseignant (complète) ou élève (paquet sans corrigés). */
  const TEACHER = !(MBV.Edition && MBV.Edition.role === 'eleve');
  /** Porte d'entrée du code de l'enseignant (ui/enseignant/) : edition.js ; null dans les paquets élève et examen. */
  const enseignant = MBV.Edition.enseignant;
  const MAST_PX_PER_M = 0.9; // longueur du mât dessiné au-dessus d'un pylône (px par mètre)
  const OBST_PX_PER_M = 0.35; // jauge de hauteur d'un obstacle (px par mètre)
  const FLOOR_PX = 4; // jauge d'un immeuble (px par étage)
  const D2 = MBV.D2D;
  /** Niveau d'affichage des calculs (Bac Pro, Licence, Master / ingénieur). */
  const LEVEL_RANK = { bac: 0, licence: 1, master: 2 };

  /* ------------------------------------------------------------------
   * 2. ÉTAT
   * ------------------------------------------------------------------ */
  const S = {
    topo: emptyTopology(),
    view: { x: 40, y: 10, k: 1 },
    mode: 'design',
    tool: 'select',
    armedType: null,
    selection: null, // { kind: 'node' | 'link', id }
    selectedFlow: null,
    pending: null,
    analysis: null,
    engine: null,
    prevLinkStatus: new Map(),
    history: [],
    future: [],
    anim: true,
    packets: [],
    lastSpawn: new Map(),
    flowPolylines: new Map(),
    budgetDir: 'ab',
    satDir: 'fwd',
    lab: null,
    labStep: 0,
    stormTimer: null,
    pointer: null,
    stats: {},
    actTab: 'tp',
    examActive: false,
    locked: false, // examen pratique : topologie verrouillée (réglages et interventions seulement)
    sim: { t: 0, playing: false, speed: 60, lastRecompute: 0 },
    suivi: { track: {}, hist: {}, vis: {} }, // satellites défilants
    renderQueued: false,
    compteurs: { calculs: 0, rendus: 0 }, // essais du recalcul ciblé (etat.js)
  };

  /** Modèle du projet ouvert (projet.js) : relit l'état courant à chaque appel. */
  const etatProjet = {
    get topo() {
      return S.topo;
    },
    get t() {
      return S.sim.t;
    },
    fhTx: [],
    get prevLinkStatus() {
      return S.prevLinkStatus;
    },
    get reseau() {
      return S.engine;
    },
    set reseau(r) {
      S.engine = r;
    },
    get analyse() {
      return S.analysis;
    },
    set analyse(a) {
      S.analysis = a;
    },
    get suivi() {
      return S.suivi;
    },
    /** Événements du moteur : journal et compteurs des tutoriels / TP. */
    evenement(ev) {
      if (ev.type === 'coverageGap' || ev.type === 'handover') stat(ev.type);
      log(ev.texte, ev.niveau);
    },
    get cable() {
      return $('#link-medium').value;
    },
  };
  const M = PROJET.modele(etatProjet);
  const { kmPerPx, nodeById, linkById, catOf, sizeOf, isEndpoint, isSite, ensureDefaults, nextName, nextIp, clampPos, nodeName, siteOf, anchorOf, onRoute, routeKmAt, routePos, routeEnd, siteHeightM, groundOf, heightOf, distKm, bearingDeg, geoOf, neighbors, neighborOfType, radioLinksOf, decideMedium, obstaclesOnPath } = M;
  /** Moteur de simulation (moteur.js) du projet ouvert. */
  const MOT = MBV.Moteur.creer(etatProjet, M);
  const { worst, rain, climate, interferenceOn, HALF_TXT, endName, failed, PN, hw, deadHw, cableCut, isDead, faultOf, isHidden, revealedIssue, downState, computeFh, computeBlr, recetteCfg, recetteOn, recetteDelta, recetteVsat, linkName, computeSatellite, constellationOf, satHist, clockTxt, isD2dTerm, d2dProfileOf, d2dConstellation, d2dMoving, d2dTermParams, ntnChip, computeFeeders, computeD2d, coreThreshold, rateTxt, fhLinkOfNode, faultCtx, healthSignature, worse, tirerPannes, recetteRows, recetteVerdict, recetteTol } = MOT;

  /** Compte une action de l'utilisateur (vérifiée par les tutoriels). */
  function stat(key) {
    S.stats[key] = (S.stats[key] || 0) + 1;
    if (S.lab) setTimeout(evaluateLab, 0);
  }

  /* --- Historique --- */
  const serialize = () => PROJET.ecrire(S.topo);
  /** Topologie verrouillée (examen pratique) : affiche un message et renvoie true. */
  function lockedMsg() {
    if (!S.locked) return false;
    toast('Examen pratique : la topologie est verrouillée. Seuls les réglages et les interventions sont permis.', 'warn');
    return true;
  }
  function pushHistory() {
    S.history.push(JSON.stringify(serialize()));
    if (S.history.length > 60) S.history.shift();
    S.future = [];
  }
  function undo() {
    if (lockedMsg()) return;
    if (!S.history.length) return toast('Rien à annuler.', 'info');
    stat('undo');
    S.future.push(JSON.stringify(serialize()));
    loadTopology(JSON.parse(S.history.pop()), { keepView: true, silent: true });
  }
  function redo() {
    if (lockedMsg()) return;
    if (!S.future.length) return toast('Rien à rétablir.', 'info');
    S.history.push(JSON.stringify(serialize()));
    loadTopology(JSON.parse(S.future.pop()), { keepView: true, silent: true });
  }

  /* ------------------------------------------------------------------
   * 4. MOTEUR DE SIMULATION
   * ------------------------------------------------------------------ */
  /** Fréquences d'émission / réception d'une ODU (ou Full-Outdoor), lues dans l'état du bond. */
  function fhTxInfo(rf) {
    for (const l of S.topo.links) {
      const st = l.state;
      if (!st || st.kind !== 'fh' || !st.freq) continue;
      for (const k of ['A', 'B']) {
        if (st.ends[k].rf !== rf) continue;
        const q = st.freq[k];
        const o = st.freq[k === 'A' ? 'B' : 'A'];
        return `émission ${fmt(q.txGHz * 1000, 0)} MHz (demi-bande ${HALF_TXT[q.half]}, canal ${q.ch}) · réception ${fmt(o.txGHz * 1000, 0)} MHz`;
      }
    }
    return 'raccordez l’équipement à un bond FH valide';
  }

  /** Liaison tardive : fonctions rendues par un module appelé plus bas (dépendances circulaires), rangées après son appel. */
  const tard = {};
  /* --- console, journal, flux et ping : ui/console.js --- */
  const { log, toast, term, showConsoleTab, runPing, openFlowDialog, renderFlowsTable, updateStatusBar } = MBV.Ui.console({ tard, S, $, $$, html, poser, esc, fmt, activateInspectorTab, changer, CLS_LABEL, computeAll, nodeById, nodeName, num, openDialog, pushHistory, RADIO_MEDIA, stat, TEACHER, U });
  /* --- Documentation (docs.js : guide, instruments, fiches ; labs.js : cours) : ui/documentation.js --- */
  const { docState, openDocs, formationResume, renderDocsNav } = MBV.Ui.documentation({ $, $$, html, brut, poser, log, openModal, stat });
  /* --- Pannes du mode Dépannage (pannes.js) : ui/depannage.js --- */
  const { appelerFaultBar, vpos, hasMovingSat, setClock, updateClockUi, randomFaults, journalAdd, hopOf, recordMeasure, intervene, interventionBox, ledsFor, ledsHtml, pannesEnseignant } = MBV.Ui.depannage({ tard, enseignant, S, $, html, poser, esc, cableCut, changer, clockTxt, D2, faultCtx, faultOf, fhLinkOfNode, healthSignature, hw, isD2dTerm, isDead, linkName, log, neighborOfType, neighbors, nodeById, num, onRoute, PN, pushHistory, RADIO_MEDIA, routePos, stat, tirerPannes, toast, worse });
  Object.assign(tard, { appelerFaultBar, journalAdd });
  /* --- Recette réaliste : écarts de terrain reproductibles (graine), fiche et rapport de recette : ui/recette.js --- */
  const { ensureRecette, recetteFicheHtml, bindRecetteFiche, recetteRapportHtml } = MBV.Ui.recette({ tard, enseignant, S, $, $$, esc, fmt, changer, journalAdd, log, num, pushHistory, RECETTE_TOL, recetteCfg, recetteOn, recetteRows, recetteTol, recetteVerdict, stat, toast });
  /** Recalcule tous les liens puis la couche réseau (moteur.js). */
  function computeAll() {
    S.compteurs.calculs++;
    MOT.computeAll();
    S.flowPolylines.clear();
  }

  /* Relief réel : met en mémoire les tuiles des sites et des bonds (lues sur le poste), puis recalcule. */
  const terrainEtat = { cle: '', manquantes: '' };
  function terrainPreparer(pourFond) {
    const T = MBV.Terrain;
    const profils = S.topo.settings.relief === 'reel';
    if ((!profils && !fond.points.length) || !T || !T.Stock.disponible()) return Promise.resolve(null);
    const pts = fond.points.concat(couvPoints());
    if (profils) {
      for (const n of S.topo.nodes) if (isSite(n) || (n.props && n.props.groundM !== undefined)) pts.push(geoOf(n));
      for (const l of S.topo.links) {
        if (l.medium !== 'fh' && l.medium !== 'blr') continue;
        const a = nodeById(l.a);
        const b = nodeById(l.b);
        if (a && b) pts.push(...T.pointsDuTrajet(geoOf(a), geoOf(b)));
      }
    }
    const cle = [...new Set(pts.map((q) => T.nomCase(q.lat, q.lon)))].sort().join(',') + '|' + T.magasin.version;
    if (cle === terrainEtat.cle) return Promise.resolve(null);
    terrainEtat.cle = cle;
    return T.preparer(pts)
      .then((r) => {
        const m = r.manquantes.join(', ');
        if (m && m !== terrainEtat.manquantes && profils) log(`Relief réel : aucune tuile d’altitudes pour ${m} (réglages du projet → Gérer les altitudes…).`, 'warn');
        terrainEtat.manquantes = m;
        terrainEtat.cle = cle.replace(/\|\d+$/, '|' + T.magasin.version);
        if (r.chargees && !pourFond) changer('terrain', { keepInspector: true });
        else if (r.chargees && profils) changer('altitudes', { keepInspector: true });
        return r;
      })
      .catch((e) => log('Relief réel : ' + e.message + '.', 'error'));
  }
  /* Modèles UIT : met en mémoire les cartes UIT gardées sur le poste (une fois, puis après chaque import ou suppression), puis recalcule. */
  const uitEtat = { prete: false, encours: false };
  function uitPreparer() {
    const C = MBV.CartesUIT;
    if (S.topo.settings.modeles !== 'uit' || !C || !C.Stock.disponible() || uitEtat.prete || uitEtat.encours) return;
    uitEtat.encours = true;
    const avant = C.magasin.version();
    C.preparer()
      .then(() => {
        uitEtat.prete = true;
        uitEtat.encours = false;
        if (C.magasin.version() !== avant) changer('cartes', { keepInspector: true });
      })
      .catch((e) => {
        uitEtat.prete = true;
        uitEtat.encours = false;
        log('Cartes UIT : ' + e.message + '.', 'error');
      });
  }
  /* Catalogue constructeur : met en mémoire les antennes gardées sur le poste (une fois, puis après chaque import ou suppression). */
  const catEtat = { prete: false, encours: false };
  function catPreparer() {
    const K = MBV.Catalogue;
    if (!K || !K.Stock.disponible() || catEtat.prete || catEtat.encours) return;
    catEtat.encours = true;
    const avant = K.magasin.version();
    K.preparer()
      .then(() => {
        catEtat.prete = true;
        catEtat.encours = false;
        if (K.magasin.version() !== avant) changer('catalogue', { keepInspector: true });
      })
      .catch((e) => {
        catEtat.prete = true;
        catEtat.encours = false;
        log('Catalogue : ' + e.message + '.', 'error');
      });
  }
  function catChangees() {
    catEtat.prete = false;
    changer('catalogue', { keepInspector: true });
  }
  /** Après un import ou une suppression de carte UIT : relire les cartes et recalculer. */
  function uitChangees() {
    uitEtat.prete = false;
    if (S.topo.settings.modeles === 'uit') changer('cartes', { keepInspector: true });
  }
  /** Point d'entrée : recalcule et redessine tout. */
  /*
   * Mises à jour (refonte, étape 3) : un changement est annoncé à ETAT par un motif (etat.js) ; chaque vue est
   * abonnée à une étape et appelée dans l'ordre des étapes. changer(motif) et differer(motif) annoncent ce qui a
   * changé ; la fonction update annonce « reseau » (API, sans précision).
   */
  const ETAT = MBV.Etat.creer({ planifier: (cb) => requestAnimationFrame(cb) });
  ETAT.abonner('preparer', 'projet', () => {
    M.projeterSites();
    // Format 5 : antennes et fiches radio choisies copiées dans le projet (la copie du projet fait foi)
    if (MBV.Catalogue && MBV.Catalogue.completer) MBV.Catalogue.completer(S.topo);
    terrainPreparer();
    uitPreparer();
    catPreparer();
    planifierFond();
  });
  ETAT.abonner('calculer', 'moteur', () => computeAll());
  ETAT.abonner('canevas', 'canevas', () => render());
  ETAT.abonner('inspecteur', 'inspecteur', (o) => (o.keepInspector ? renderInspector({ keepProps: true }) : renderInspector()));
  ETAT.abonner('flux', 'flux', () => renderFlowsTable());
  ETAT.abonner('barre', 'barre', () => updateStatusBar());
  ETAT.abonner('activite', 'activite', () => evaluateLab());
  ETAT.abonner('session', 'session', () => scheduleSessionSave());
  /*
   * Fenêtres et zones abonnées (refonte, étape 3, 4e partie) : une vue dont le contenu dépend du réseau s'abonne à
   * l'étape « fenetres » quand elle s'affiche (suivreFenetre) et se désabonne quand elle disparaît : fenêtre fermée
   * (attribut hidden posé, quel que soit le moyen), corps de la boîte de dialogue remplacé, zone retirée de la page.
   * Seules y figurent les vues ouvertes (API.etatInterface().abonnes).
   */
  const FENETRES = new Map(); // nom → { el, lacher }
  function lacherFenetre(nom) {
    const f = FENETRES.get(nom);
    if (!f) return;
    FENETRES.delete(nom);
    f.lacher();
  }
  /** Retire les abonnements des vues contenues dans el (fenêtre fermée, corps remplacé). */
  function lacherFenetresDans(el) {
    for (const [nom, f] of [...FENETRES]) if (el.contains(f.el)) lacherFenetre(nom);
  }
  const visibleDansPage = (el) => el.isConnected && !el.closest('[hidden]');
  /** Abonne la vue el (nom unique) : fn(detail, motif) à chaque changement tant qu'elle est affichée. */
  function suivreFenetre(nom, el, fn) {
    lacherFenetre(nom);
    if (!el) return;
    const lacher = ETAT.abonner('fenetres', nom, (detail, motif) => {
      if (!visibleDansPage(el)) return lacherFenetre(nom);
      fn(detail, motif);
    });
    FENETRES.set(nom, { el, lacher });
  }
  const fenetreSuivie = (nom) => FENETRES.has(nom) && visibleDansPage(FENETRES.get(nom).el);
  /** Fermeture d'une fenêtre (bouton, Échap, clic à côté, code) : ses vues se désabonnent aussitôt. */
  function surveillerFermetures() {
    const obs = new MutationObserver((liste) => {
      for (const m of liste) if (m.target.hidden) lacherFenetresDans(m.target);
    });
    $$('.modal').forEach((m) => obs.observe(m, { attributes: true, attributeFilter: ['hidden'] }));
  }
  /** Annonce ce qui a changé (motif de etat.js) et met l'interface à jour aussitôt. */
  function changer(motif, opts = {}) {
    ETAT.changer(motif, opts);
  }
  /** Même chose à l'image suivante (déplacements, curseurs, champs en cours de saisie) : changements regroupés. */
  function differer(motif, opts = {}) {
    ETAT.differer(motif, opts);
  }
  /** Mise à jour sans motif précis (API des TP et des essais : A().update()). */
  function update(opts = {}) {
    ETAT.changer('reseau', opts);
  }

  /* ------------------------------------------------------------------
   * 5. RENDU SVG DU CANEVAS
   * ------------------------------------------------------------------ */
  const svg = $('#canvas');
  const wrap = $('#canvas-wrap');
  const L = {
    defs: $('#canvas-defs'),
    viewport: $('#viewport'),
    bg: $('#layer-background'),
    grid: $('#layer-grid'),
    links: $('#layer-links'),
    beams: $('#layer-beams'),
    nodes: $('#layer-nodes'),
    packets: $('#layer-packets'),
    overlay: $('#layer-overlay'),
  };

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function clear(g) {
    while (g.firstChild) g.removeChild(g.firstChild);
  }

  function initDefs() {
    clear(L.defs);
    const gs = el('linearGradient', { id: 'grad-space', x1: 0, y1: 0, x2: 0, y2: 1 }, L.defs);
    el('stop', { offset: '0%', 'stop-color': cssVar('--sky-0', '#02040b') }, gs);
    el('stop', { offset: '75%', 'stop-color': cssVar('--sky-1', '#0a1033') }, gs);
    el('stop', { offset: '100%', 'stop-color': cssVar('--sky-2', '#16245a') }, gs);
    const ge = el('linearGradient', { id: 'grad-earth', x1: 0, y1: 0, x2: 0, y2: 1 }, L.defs);
    el('stop', { offset: '0%', 'stop-color': cssVar('--ground-0', '#10203a') }, ge);
    el('stop', { offset: '8%', 'stop-color': cssVar('--ground-1', '#0c1626') }, ge);
    el('stop', { offset: '100%', 'stop-color': cssVar('--ground-2', '#0a1320') }, ge);
    const pat = el('pattern', { id: 'pat-rain', width: 14, height: 14, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(15)' }, L.defs);
    el('line', { x1: 7, y1: 0, x2: 7, y2: 8, stroke: cssVar('--rain-stroke', '#93c5fd'), 'stroke-width': 1.2, 'stroke-linecap': 'round' }, pat);
  }

  /* --- Ergonomie : thème, panneaux redimensionnables, session restaurée --- */
  const cssVar = (name, def) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || def;
  };
  const lsGetE = (k) => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };
  const lsSetE = (k, v) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {
      /* stockage indisponible : réglage non mémorisé */
    }
  };
  /* --- ergonomie : thème, panneaux redimensionnables, session : ui/session.js --- */
  const { currentTheme, applyTheme, initResizers, LS_SESSION, scheduleSessionSave, saveSession, restoreSession } = MBV.Ui.session({ tard, S, $, $$, applyView, changer, initDefs, loadTopology, log, lsGetE, lsSetE, PROJET, serialize, stat });
  function visibleWorld() {
    const r = wrap.getBoundingClientRect();
    const k = S.view.k;
    return { x0: -S.view.x / k, y0: -S.view.y / k, x1: (r.width - S.view.x) / k, y1: (r.height - S.view.y) / k, w: r.width, h: r.height };
  }

  function renderBackground() {
    clear(L.bg);
    clear(L.grid);
    const v = visibleWorld();
    const pad = 200;
    const x0 = v.x0 - pad;
    const x1 = v.x1 + pad;
    const y0 = Math.min(v.y0 - pad, 0);
    const y1 = v.y1 + pad;
    if (y0 < HORIZON_Y) el('rect', { class: 'bg-space', x: x0, y: y0, width: x1 - x0, height: HORIZON_Y - y0 }, L.bg);
    el('rect', { class: 'bg-earth', x: x0, y: HORIZON_Y, width: x1 - x0, height: Math.max(0, y1 - HORIZON_Y) }, L.bg);
    if (tuiles.g && tuiles.g.firstChild) L.bg.appendChild(tuiles.g);
    if (fond.img && fondActif()) el('image', { id: 'fond-carte', href: fond.img.href, x: fond.img.x, y: fond.img.y, width: fond.img.w, height: fond.img.h, preserveAspectRatio: 'none', opacity: U.clamp(num(S.topo.settings.fond.opacite, 0.6), 0.1, 1), style: 'image-rendering:auto;pointer-events:none' }, L.bg);
    // Étoiles déterministes par tuile de 200 px
    const tile = 200;
    const stars = el('g', { class: 'stars' }, L.bg);
    for (let tx = Math.floor(x0 / tile); tx <= Math.ceil(x1 / tile); tx++) {
      for (let ty = Math.floor(y0 / tile); ty * tile < HORIZON_Y - 20; ty++) {
        let seed = (tx * 73856093) ^ (ty * 19349663);
        for (let i = 0; i < 7; i++) {
          seed = (seed * 1103515245 + 12345) & 0x7fffffff;
          const sx = tx * tile + (seed % tile);
          seed = (seed * 1103515245 + 12345) & 0x7fffffff;
          const sy = ty * tile + (seed % tile);
          if (sy > HORIZON_Y - 15) continue;
          el('circle', { class: 'star', cx: sx, cy: sy, r: (seed % 3) * 0.35 + 0.4, opacity: 0.25 + (seed % 5) * 0.12 }, stars);
        }
      }
    }
    // Orbites
    const orbitTxt = { GEO: 'GEO · 35 786 km', MEO: 'MEO · 8 062 km', LEO: 'LEO · 550 km' };
    for (const [o, y] of Object.entries(ORBIT_Y)) {
      el('line', { class: 'orbit-line', x1: x0, y1: y, x2: x1, y2: y }, L.bg);
      const t = el('text', { class: 'orbit-label', x: v.x0 + 12 / S.view.k, y: y - 6 }, L.bg);
      t.textContent = orbitTxt[o];
    }
    el('line', { class: 'bg-horizon', x1: x0, y1: HORIZON_Y, x2: x1, y2: HORIZON_Y }, L.bg);
    const ls = el('text', { class: 'bg-zone-label', x: v.x1 - 14 / S.view.k, y: 26, 'text-anchor': 'end' }, L.bg);
    ls.textContent = 'Segment spatial';
    const le = el('text', { class: 'bg-zone-label earth', x: v.x1 - 14 / S.view.k, y: HORIZON_Y + 22, 'text-anchor': 'end' }, L.bg);
    le.textContent = 'Segment terrestre (vue en plan)';
    if (S.topo.settings.fond && S.topo.settings.fond.quadrillage) le.setAttribute('y', Math.max(HORIZON_Y, v.y0) + 34 / S.view.k);
    // Grille (sol uniquement)
    const gx0 = Math.floor(x0 / GRID) * GRID;
    const gy0 = HORIZON_Y;
    for (let x = gx0; x <= x1; x += GRID) {
      el('line', { class: Math.round(x / GRID) % 5 === 0 ? 'grid-major' : 'grid-minor', x1: x, y1: gy0, x2: x, y2: y1 }, L.grid);
    }
    for (let y = gy0; y <= y1; y += GRID) {
      el('line', { class: Math.round((y - gy0) / GRID) % 5 === 0 ? 'grid-major' : 'grid-minor', x1: x0, y1: y, x2: x1, y2: y }, L.grid);
    }
    dessinerQuadrillage(v);
    dessinerEchelle(v);
    dessinerCouverture(); // carte de couverture (sous le quadrillage), puis mesures en roulant affichées
    dessinerParcours();
    // Pluie
    const r = rain();
    if (r > 0 && S.mode === 'weather') {
      el('rect', { x: x0, y: HORIZON_Y, width: x1 - x0, height: Math.max(0, y1 - HORIZON_Y), fill: 'url(#pat-rain)', opacity: Math.min(0.75, 0.1 + r / 130), 'pointer-events': 'none' }, L.grid);
    }
  }

  /** Vue du canevas : transformation, zoom affiché, fond, tuiles et règle redessinés. */
  function applyView() {
    L.viewport.setAttribute('transform', `translate(${S.view.x} ${S.view.y}) scale(${S.view.k})`);
    $('#zoom-value').textContent = Math.round(S.view.k * 100) + ' %';
    renderBackground();
    planifierFond();
    planifierTuiles();
    renderRegle();
  }

  /* --- Panneaux de l’inspecteur (onglets) : communs à l’inspecteur et aux bilans --- */
  const ipaneProps = $('#ipane-props');
  const ipaneBudget = $('#ipane-budget');
  const ipaneProfile = $('#ipane-profile');
  const ipaneNetwork = $('#ipane-network');
  /* --- Outils communs des fenêtres de fichiers (révisions, vérification, mesures, exports) --- */
  /** Téléchargement d'un texte (CSV, JSON) et nom de fichier tiré du titre du projet : communs à toute l'interface. */
  function telechargerTexte(nom, texte, type = 'text/csv') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texte], { type }));
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }
  const nomFichierProjet = () => (S.topo.settings.title || 'topologie').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  /** Date et heure lisibles d’un horodatage ISO (révisions, visas, vérification). */
  const revDate = (iso) => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—';
  };
  /** Chiffrement du navigateur (signatures ECDSA), absent hors contexte sécurisé. */
  const sigSubtle = () => (window.crypto && window.crypto.subtle) || null;
  /** Extension d’un nom de fichier, en minuscules (imports : cartes, sites, mesures). */
  const extDe = (n) => String(n).split('.').pop().toLowerCase();
  /* --- Niveau des calculs (Bac Pro, Licence, Master) : commun aux bilans, au Direct-to-Device et aux antennes actives --- */
  const LEVEL_LABEL = { bac: 'Bac Pro', licence: 'Licence', master: 'Master / Ingé.' };
  function calcLevel() {
    const v = lsGetE('mbv-niveau');
    return LEVEL_RANK[v] !== undefined ? v : 'master';
  }
  const levelVisible = (s) => !s.niveau || LEVEL_RANK[s.niveau] <= LEVEL_RANK[calcLevel()];
  function levelSwitch(onChange) {
    const d = document.createElement('div');
    d.className = 'level-switch';
    poser(d, html`<label>Niveau des calculs</label><select class="level-select">${Object.entries(LEVEL_LABEL).map(([k, t]) => html`<option value="${k}"${k === calcLevel() ? ' selected' : ''}>${t}</option>`)}</select><span class="small-muted">Bac Pro : bilan essentiel · Licence : G/T, RSRP, empreinte · Master / ingénieur : modèles 3GPP complets</span>`);
    d.querySelector('select').addEventListener('change', (e) => {
      lsSetE('mbv-niveau', e.target.value);
      stat('levelChange');
      onChange();
    });
    return d;
  }
  /* --- Dessin du réseau : sites, liaisons, faisceaux, empreintes D2D, paquets animés : ui/canevas.js --- */
  const { polar, render, scheduleRender, vlanColor, animLoop } = MBV.Ui.canevas({ S, $, fmt, anchorOf, applyView, CATALOG, catOf, changer, clear, D2, d2dMoving, el, failed, faultOf, groundOf, hasMovingSat, heightOf, isEndpoint, isHidden, isSite, kmPerPx, L, linkName, MEDIUM_LABEL, MOT, nodeById, num, OBST_PX_PER_M, onRoute, RADIO_MEDIA, rain, routeEnd, RP, siteHeightM, siteOf, sizeOf, TOWER_MAX_M, TOWER_MIN_M, U, updateClockUi, vpos, FLOOR_PX, MAST_PX_PER_M, tard });
  Object.assign(tard, { render });
  /* --- Mesures de terrain (phase 5) : relevés RSL ponctuels des bonds FH, comparés au calcul : ui/mesures.js --- */
  const { mesResume, openMesures, dessinerParcours, dtResume, activerRecalage, openParcours, mesuresBilanHtml, jrnResume, openJournaux } = MBV.Ui.mesures({ S, $, $$, html, brut, joindre, poser, fmt, applyView, nomFichierProjet, telechargerTexte, changer, el, extDe, L, log, M, MOT, openDialog, pushHistory, renderBackground, stat, toast, U, visibleWorld, wrap, tard });
  const { dessinerCouverture, couvPoints, couvEtat, couvAffichee } = MBV.Ui.couverture({ S, $, html, poser, fmt, el, ETAT, HORIZON_Y, L, log, M, MOT, renderBackground, stat, suivreFenetre, terrainPreparer, toast }); // carte de couverture : ui/couverture.js
  /* --- Bilan de liaison : ui/bilans.js --- */
  const { stepsHtml, kpi, renderBudget, profilVerdict, renderProfile, profileChartSvg, renderNetworkPane } = MBV.Ui.bilans({ S, $, $$, html, brut, joindre, poser, esc, fmt, bindRecetteFiche, C_KM_MS, changer, climate, clockTxt, computeAll, constellationOf, coreThreshold, D2, d2dMoving, d2dProfileOf, d2dTermParams, distKm, HALF_TXT, ipaneBudget, ipaneNetwork, ipaneProfile, isEndpoint, LEVEL_LABEL, levelSwitch, levelVisible, linkById, linkName, M, mesuresBilanHtml, MOT, nodeName, num, openJournaux, openMesures, polar, pushHistory, RADIO_MEDIA, radioLinksOf, rateTxt, recetteFicheHtml, render, RP, siteOf, stat, SVGNS, TOWER_MAX_M, TOWER_MIN_M, U, updateStatusBar, vlanColor, tard });
  Object.assign(tard, { renderNetworkPane, renderBudget });
  /* --- carte du canevas : quadrillage, échelle, coordonnées, règle, fond de carte, tuiles OSM : ui/carte.js --- */
  const { angleCourt, dessinerQuadrillage, dessinerEchelle, carteUi, majCoords, changerFormatCoord, regleClic, renderRegle, fond, fondActif, planifierFond, fondEtatTexte, rendreFond, OSM_CLE, OSM_URL_CLE, tuiles, osmUrl, planifierTuiles, viderTuiles } = MBV.Ui.carte({ tard, S, $, html, brut, poser, fmt, anchorOf, clear, currentTheme, el, fenetreSuivie, geoOf, groundOf, HORIZON_Y, kmPerPx, kpi, L, log, lsGetE, lsSetE, M, MOT, nodeById, num, openDialog, profileChartSvg, profilVerdict, renderBackground, RP, siteHeightM, siteOf, stat, suivreFenetre, terrainPreparer, toast, U, visibleWorld });
  /* --- interactions du canevas : ui/interactions.js --- */
  const { deleteNode, deleteLink, select, setTool, setMode, setRain, toggleStorm, fitView, initCanvasEvents, anchorFromWorld, initPalette, initKeyboard, zoomCenter } = MBV.Ui.interactions({ tard, S, $, $$, fmt, applyView, carteUi, CATALOG, changer, changerFormatCoord, clampPos, closeModals, decideMedium, differer, ensureDefaults, FLOOR_PX, GROUND_MIN_Y, HORIZON_Y, isEndpoint, isSite, kmPerPx, linkById, linkName, lockedMsg, log, M, majCoords, MAST_PX_PER_M, MEDIUM_LABEL, MOUNTABLE, nextIp, nodeById, num, OBST_PX_PER_M, openFlowDialog, ORBIT_Y, pushHistory, redo, regleClic, render, renderRegle, runPing, saveFile, scheduleRender, siteHeightM, siteOf, sizeOf, stat, svg, TEACHER, toast, TOWER_MAX_M, TOWER_MIN_M, U, undo, wrap });
  Object.assign(tard, { setMode, anchorFromWorld });
  /* --- champs de l'inspecteur (équipements, liaisons, antennes actives) : ui/champs.js --- */
  const { fieldsFor, periodTxt, geoTxt, linkFieldsFor, antenneCfg } = MBV.Ui.champs({ S, fmt, clockTxt, constellationOf, D2, d2dConstellation, fhTxInfo, geoOf, isEndpoint, linkName, M, MOT, neighborOfType, NET, num, PROJET, radioLinksOf, routeKmAt, RP, siteHeightM, SP, TOWER_MAX_M, TOWER_MIN_M, U, tard });
  Object.assign(tard, { antenneCfg, geoTxt, periodTxt });
  /* --- inspecteur : formulaires, propriétés et réglages du projet : ui/inspecteur.js --- */
  const { setTowerHeight, setBuildingFloors, aimTransform, mountMaxHeight, mountHint, renderInspector, primaryRadioLink, issuesBlock } = MBV.Ui.inspecteur({ S, $, $$, html, brut, poser, esc, fmt, activerRecalage, CATALOG, changer, clampPos, climate, deleteLink, deleteNode, differer, dtResume, fieldsFor, fondActif, fondEtatTexte, geoOf, interventionBox, ipaneProps, isD2dTerm, isEndpoint, isSite, journalAdd, jrnResume, ledsHtml, linkById, linkFieldsFor, linkName, log, lsGetE, lsSetE, MEDIUM_LABEL, mesResume, MOUNTABLE, neighborOfType, neighbors, nodeById, num, openJournaux, openMesures, openParcours, OSM_CLE, OSM_URL_CLE, osmUrl, planifierTuiles, PN, PROJET, pushHistory, RADIO_MEDIA, radioLinksOf, REF, render, renderBackground, renderBudget, renderNetworkPane, renderProfile, RP, setTool, siteHeightM, siteOf, stat, suivreFenetre, toast, TOWER_MAX_M, TOWER_MIN_M, tuiles, U, updateStatusBar, viderTuiles, vpos, tard, pannesEnseignant, });
  Object.assign(tard, { aimTransform, renderInspector, issuesBlock, mountMaxHeight, setTowerHeight, mountHint, primaryRadioLink, setBuildingFloors });
  /* --- Altitudes du terrain (MNT, terrain.js) : tuiles gardées sur ce poste : ui/altitudes.js --- */
  const { terrainResume, openTerrain } = MBV.Ui.altitudes({ S, $, $$, html, poser, esc, fmt, changer, fond, geoOf, HORIZON_Y, isSite, log, lsGetE, lsSetE, M, num, openDialog, openDocs, REF, stat, terrainEtat, toast, visibleWorld });
  Object.assign(tard, { openTerrain, terrainResume });
  /* --- catalogues constructeurs (phase 4) : ui/catalogues.js --- */
  const { catResume, openCatalogues, catTelecharger } = MBV.Ui.catalogues({ S, $, $$, html, joindre, poser, fmt, catChangees, changer, log, openDialog, openDocs, pushHistory, stat, toast });
  Object.assign(tard, { catResume, openCatalogues });
  const MIMO = MBV.Mimo;
  /* --- Antennes actives Massive MIMO (mimo.js) : consultation du diagramme, sans effet sur le projet : ui/mimo.js --- */
  const { openMimo, openEmf, openMimoPour } = MBV.Ui.mimo({ $, html, brut, poser, esc, fmt, antenneCfg, kpi, levelSwitch, levelVisible, MIMO, MOT, openDialog, openDocs, radioLinksOf, stat, stepsHtml, U });
  Object.assign(tard, { openEmf, openMimoPour, openMimo });
  /* --- Cartes numériques de l'UIT-R (cartes-uit.js) : gardées sur ce poste : ui/cartes-uit.js --- */
  const { uitResume, openCartesUit } = MBV.Ui.cartesUit({ S, $, $$, html, poser, fmt, log, num, openDialog, openDocs, REF, stat, toast, uitChangees });
  Object.assign(tard, { openCartesUit, uitResume });
  /* --- Fond de carte : réglages et cartes importées (gardées sur ce poste) : ui/fond.js --- */
  const { reglerFond, remplirChoixCartes, openCartes } = MBV.Ui.fond({ S, $, $$, html, poser, fmt, applyView, changer, extDe, fond, HORIZON_Y, log, M, openDialog, PROJET, pushHistory, renderBackground, stat, U, visibleWorld, wrap });
  Object.assign(tard, { openCartes, reglerFond, remplirChoixCartes });
  /* --- Sites en coordonnées réelles : import et export CSV : ui/sites.js --- */
  const { importerSites, exporterSites } = MBV.Ui.sites({ S, html, changer, ensureDefaults, extDe, fitView, geoTxt, GRID, GROUND_MIN_Y, HORIZON_Y, kmPerPx, lockedMsg, log, M, num, openDialog, PROJET, pushHistory, setTowerHeight, toast, TOWER_MAX_M, TOWER_MIN_M, U });
  Object.assign(tard, { exporterSites, importerSites });
  /* --- Vérification d'un projet reçu (phase 6, étape 5) : ui/verifier.js --- */
  const { openVerifier, verifLancer, verifDernier } = MBV.Ui.verifier({ S, $, html, joindre, poser, PROJET, log, toast, stat, openDialog, serialize, revDate, sigSubtle });
  Object.assign(tard, { openVerifier });
  /* --- Révisions du projet (phase 6, étape 1) : indices A, B, …, projet tel que conçu et résultats figés (projet.js, moteur.js) : ui/revisions.js --- */
  const { revisions, SIG_ETAT, verifierSignatures, revSignaturesApresChargement, planifierRevResume, revResume, openRevisions } = MBV.Ui.revisions({ S, $, $$, html, joindre, poser, fmt, changer, loadTopology, lockedMsg, log, nomFichierProjet, openDialog, openVerifier, PROJET, pushHistory, revDate, serialize, sigSubtle, stat, enseignant, telechargerTexte, toast });
  Object.assign(tard, { openRevisions, planifierRevResume, revResume });
  /* ------------------------------------------------------------------
   * 9. FICHIERS, EXPORT, MODALES, TP, DOCUMENTATION
   * ------------------------------------------------------------------ */
  function loadTopology(json, opts = {}) {
    const lu = opts.lu || PROJET.lire(json, { cable: $('#link-medium').value });
    for (const m of lu.ignores) console.warn('Lien ignoré :', m);
    S.topo = lu.topo;
    S.selection = null;
    S.selectedFlow = null;
    S.pending = null;
    S.packets = [];
    S.analysis = null;
    S.prevLinkStatus.clear();
    S.suivi = { track: {}, hist: {}, vis: {} };
    S.sim.t = 0;
    setClock(false);
    updateClockUi();
    setRain(num(S.topo.settings.rainMmH, 0), { silent: true });
    $('#scale-select').value = String(S.topo.settings.scaleKm);
    if (!$('#scale-select').value) {
      const o = document.createElement('option');
      o.value = String(S.topo.settings.scaleKm);
      o.textContent = `1 carreau = ${fmt(num(S.topo.settings.scaleKm), 2)} km`;
      $('#scale-select').appendChild(o);
      $('#scale-select').value = String(S.topo.settings.scaleKm);
    }
    if (!opts.keepView) fitView();
    // Calcul, dessin, inspecteur, flux, barre d'état et activité (sans préparation ni session : laissées à l'appelant)
    changer('chargement', { nouveau: !opts.keepView });
    if (!opts.silent) log(`Topologie « ${S.topo.settings.title} » chargée (${S.topo.nodes.length} équipements, ${S.topo.links.length} liens).`, 'ok');
    if (!opts.silent) revSignaturesApresChargement();
  }

  function newTopology() {
    if (lockedMsg()) return;
    if (S.topo.nodes.length && !confirm('Créer une nouvelle topologie vide ? Les modifications non sauvegardées seront perdues.')) return;
    pushHistory();
    closeLab();
    loadTopology({ nodes: [], links: [], flows: [], settings: { title: 'Topologie sans titre', scaleKm: 2 } });
    lsSetE(LS_SESSION, null);
    S.view = { x: 40, y: 10, k: 1 };
    applyView();
  }
  function saveFile() {
    const data = PROJET.enregistrer(S.topo);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (S.topo.settings.title || 'topologie').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    const eq = data.equipements;
    log('Topologie sauvegardée : ' + a.download + (eq ? ` (avec ${eq.antennes.length} antenne(s) et ${eq.radios.length} fiche(s) radio des constructeurs)` : S.topo.settings.sansEquipements && MBV.Catalogue && MBV.Catalogue.equipementsDe(S.topo) ? ' (sans les équipements des constructeurs, à importer sur le poste qui l’ouvrira)' : ''), 'ok');
    stat('save');
  }
  /** Après ouverture d'un fichier : ce qui a été écarté, corrigé, ou calculé avec un autre moteur. */
  function signalerLecture(lu) {
    const notes = lu.avertissements.concat(lu.ignores.map((m) => 'Lien refusé : ' + m));
    for (const m of notes) log(m, 'warn');
    if (lu.version < PROJET.VERSION) log(`Fichier d’une version antérieure (format ${lu.version}) : converti au format ${PROJET.VERSION}. Les résultats sont recalculés par le moteur ${MBV.Moteur.VERSION}.`, 'info');
    else if (lu.moteur && lu.moteur !== MBV.Moteur.VERSION) log(`Fichier enregistré avec le moteur ${lu.moteur} : résultats recalculés par le moteur ${MBV.Moteur.VERSION}, ils peuvent différer.`, 'info');
    if (!lu.recent && !notes.length) return;
    const li = notes.slice(0, 12).map((m) => `<li>${esc(m)}</li>`).join('') + (notes.length > 12 ? `<li>… et ${notes.length - 12} autre(s), voir le journal.</li>` : '');
    const intro = lu.recent ? `<p>Ce fichier vient d’une version plus récente de l’application (format ${lu.version}, cette version lit le format ${PROJET.VERSION}). Certains réglages peuvent manquer : <b>n’enregistrez pas par-dessus l’original</b>.</p>` : '<p>Le fichier a été ouvert, mais certains éléments ont été écartés ou corrigés. Gardez une copie de l’original.</p>';
    openDialog('Fichier ouvert avec réserves', intro + (li ? `<ul>${li}</ul>` : ''), [{ label: 'Fermer', cls: 'btn-accent' }]);
  }
  function openFile(file) {
    if (lockedMsg()) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        let json = null;
        try {
          json = JSON.parse(r.result);
        } catch (err) {
          json = null; // message donné par PROJET.ouvrir
        }
        if (json && MBV.Exam && typeof MBV.Exam.openJson === 'function' && MBV.Exam.openJson(json)) return;
        // Lecture complète AVANT de toucher au projet en cours : un fichier refusé ne change rien
        const lu = PROJET.ouvrir(r.result, { cable: $('#link-medium').value });
        pushHistory();
        closeLab();
        try {
          loadTopology(null, { lu });
        } catch (err) {
          loadTopology(JSON.parse(S.history.pop()), { silent: true }); // projet en cours rétabli
          throw err;
        }
        toast('Topologie ouverte : ' + file.name, 'ok');
        signalerLecture(lu);
      } catch (err) {
        toast('Ouverture impossible : ' + err.message, 'error');
        log('Erreur à l’ouverture de ' + file.name + ' : ' + err.message, 'error');
      }
    };
    r.readAsText(file, 'utf-8');
  }

  /** Export SVG autonome (styles calculés intégrés, icônes incluses). */
  /** Image SVG autonome du canevas tel qu'affiché (styles calculés intégrés, icônes incluses). */
  /* --- exports du canevas : SVG et image de la carte : ui/exports.js --- */
  const { svgString, exportSvg, libelleSourceMnt, imageCarte, exportCartePng } = MBV.Ui.exports({ S, fmt, angleCourt, applyTheme, applyView, carteUi, couvAffichee, currentTheme, fitView, fond, fondActif, HORIZON_Y, kmPerPx, log, MAST_PX_PER_M, num, renderBackground, rendreFond, stat, svg, SVGNS, toast, U, wrap });
  /* --- Export vers Google Earth (kml.js) : ui/google-earth.js --- */
  const { openGoogleEarth, exportGoogleEarth } = MBV.Ui.googleEarth({ S, $, enseignant, catTelecharger, computeAll, couvAffichee, log, MOT, openDialog, serialize, stat, toast });
  /* --- Vue 3D du relief (vue3d.js, Google Earth partie B) : ui/vue3d.js --- */
  const { v3d, openVue3d, v3dDessinerMaintenant, exportVue3dPng, imageVue3d, v3dClic, v3dBrancher } = MBV.Ui.vue3d({ S, $, html, poser, fmt, activateInspectorTab, closeModals, computeAll, geoOf, groundOf, HORIZON_Y, isSite, libelleSourceMnt, log, M, MOT, openModal, render, renderInspector, select, stat, suivreFenetre, toast, visibleWorld });
  /* --- Dossier technique du projet (version enseignant, ui/enseignant/) ; null ailleurs --- */
  const DOSSIER = enseignant('dossier', { S, $, $$, html, poser, fmt, antenneCfg, applyTheme, CATALOG, changer, climate, closeModals, CLS_LABEL, computeAll, currentTheme, d2dProfileOf, distKm, faultOf, fitView, geoOf, groundOf, heightOf, HORIZON_Y, imageCarte, imageVue3d, kmPerPx, loadTopology, log, MEDIUM_LABEL, MOT, nodeById, num, openModal, PN, PROJET, recetteCfg, recetteRows, recetteTol, recetteVerdict, revDate, revisions, saveFile, serialize, SIG_ETAT, siteHeightM, siteOf, stat, svgString, toast, verifierSignatures });
  /* --- Modales --- */
  function openModal(id) {
    $('#' + id).hidden = false;
  }
  function closeModals() {
    $$('.modal').forEach((m) => (m.hidden = true));
  }
  function openDialog(title, bodyHtml, buttons) {
    lacherFenetresDans($('#modal-dialog'));
    $('#dialog-title').textContent = title;
    // Corps écrit par l'application : fragment html`…`, ou ancienne chaîne HTML (déjà échappée par l'appelant)
    poser($('#dialog-body'), brut(bodyHtml));
    const foot = $('#dialog-foot');
    poser(foot, '');
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.label;
      btn.onclick = () => {
        $('#modal-dialog').hidden = true;
        if (b.action) b.action();
      };
      foot.appendChild(btn);
    }
    openModal('modal-dialog');
    const first = $('#dialog-body input');
    if (first) first.focus();
  }
  /* --- Activités : tutoriels, TP, exercices : ui/activites.js --- */
  const { labsList, findActivity, isTutorial, openLabs, studentSheetHtml, printStudentSheets, hasAnswerKeys, startLab, startExample, closeLab, renderCoach, evaluateLab, initCoach, codeEnseignant } = MBV.Ui.activites({ enseignant, tard, S, $, $$, html, brut, poser, esc, closeModals, loadTopology, lockedMsg, log, openDialog, openModal, pushHistory, randomFaults, setMode, stat, TEACHER, toast, U });
  Object.assign(tard, { evaluateLab, findActivity, renderCoach });
  Object.assign(tard, { codeEnseignant });
  /* ------------------------------------------------------------------
   * 10. API PUBLIQUE (utilisée par labs.js pour vérifier les objectifs)
   * ------------------------------------------------------------------ */
  const API = {
    fmt,
    node(q) {
      return S.topo.nodes.find((n) => n.id === q || n.name === q) || null;
    },
    nodes(type) {
      return type ? S.topo.nodes.filter((n) => n.type === type) : S.topo.nodes.slice();
    },
    links(medium) {
      return medium ? S.topo.links.filter((l) => l.medium === medium) : S.topo.links.slice();
    },
    /** Lien entre deux équipements (ou leurs sites) désignés par nom ou id. */
    link(qa, qb) {
      const match = (id, q) => {
        const n = nodeById(id);
        if (!n) return false;
        const s = siteOf(n);
        return n.id === q || n.name === q || (s && (s.id === q || s.name === q));
      };
      return S.topo.links.find((l) => (match(l.a, qa) && match(l.b, qb)) || (match(l.a, qb) && match(l.b, qa))) || null;
    },
    siteOf,
    heightOf,
    rain,
    setRain(v) {
      setRain(v);
    },
    mode: () => S.mode,
    analysis: () => S.analysis,
    settings: () => S.topo.settings,
    topo: () => S.topo,
    /** État du fond de carte (contrôles des tests) : message, courbes de niveau tracées. */
    /** Quadrillage tracé (genre, pas, zone UTM, nombre de lignes) et longueur de l'échelle graphique (contrôles des tests). */
    quadrillage: () => (S.quadrillage ? Object.assign({}, S.quadrillage) : null),
    echelleKm: () => S.echelleKm,
    /** Image PNG de la carte (contrôles des tests) : { png, largeur, hauteur, systeme, sources, legende }. */
    imageCarte: (o) => imageCarte(o),
    /** Export Google Earth sans téléchargement : { nom, donnees, texte } (options : conception, fresnel, etiquettes, format). */
    googleEarth: (o) => exportGoogleEarth(Object.assign({}, o, { telecharger: false })),
    /** État de la vue 3D (essais) : webgl, emprise, maillage (n, plage, manquants, sansRelief, exageration, courbure), caméra, message, source. */
    vue3d: () => ({
      webgl: !!v3d.rendu,
      pret: !!v3d.pret,
      ouverte: !$('#modal-3d').hidden,
      emprise: v3d.emprise,
      maillage: v3d.maillage && { n: v3d.maillage.n, pasM: v3d.maillage.pasM, plage: v3d.maillage.plage, manquants: v3d.maillage.manquants, sansRelief: v3d.maillage.sansRelief, exageration: v3d.maillage.exageration, courbure: v3d.maillage.courbure },
      camera: v3d.camera,
      message: v3d.message,
      source: v3d.source,
      reseau: v3d.scene && { opaques: v3d.scene.opaques.length, transparents: v3d.scene.transparents.length, etiquettes: v3d.scene.etiquettes.map((e) => e.texte), cliquables: v3d.scene.cliquables.map((c) => ({ genre: c.genre, id: c.id || null, nom: c.nom, statut: c.statut || null })) },
      noms: [...$$('#v3d-etiquettes span')].map((s) => s.textContent),
      bulle: $('#v3d-bulle').hidden ? '' : $('#v3d-bulle').textContent,
      survol: !!v3d.survol,
    }),
    /** Position à l'écran (px CSS, relatifs à la page) d'un point d'un élément cliquable de la vue 3D (fraction t de sa ligne). */
    vue3dEcran(nom, t = 0.5) {
      if (!v3d.scene || !v3d.mvp) return null;
      const c = v3d.scene.cliquables.find((x) => x.nom === nom);
      if (!c) return null;
      const cv = $('#v3d-canvas');
      const r = cv.getBoundingClientRect();
      const dpr = cv.width / Math.max(1, r.width);
      const p = c.points[Math.min(c.points.length - 1, Math.round(t * (c.points.length - 1)))];
      const q = MBV.Vue3D.projeter(v3d.mvp, p, cv.width, cv.height);
      return q.devant ? { x: r.left + q.x / dpr, y: r.top + q.y / dpr } : null;
    },
    vue3dClic: (x, y) => v3dClic(x, y),
    /** Survol en cours : { nom, t } ou null. */
    vue3dSurvol: () => (v3d.survol ? { nom: v3d.survol.nom, t: v3d.survol.t } : null),
    vue3dImage: () => exportVue3dPng(),
    imageVue3d: (o) => imageVue3d(o),
    /** Dessine tout de suite et rend la couleur du pixel (x, y) du canevas 3D (fractions de la largeur et de la hauteur). */
    vue3dPixel(fx, fy) {
      if (!v3d.rendu) return null;
      v3dDessinerMaintenant();
      const cv = $('#v3d-canvas');
      return v3d.rendu.pixel(fx * (cv.width - 1), fy * (cv.height - 1));
    },
    /** Mises à jour de l'interface (refonte, étape 3) : calculs du moteur, rendus du canevas, derniers motifs. */
    etatInterface: () => ({ calculs: S.compteurs.calculs, rendus: S.compteurs.rendus, journal: ETAT.journal(), abonnes: ETAT.abonnes() }),
    couverture: () => couvEtat(), fondEtat: () => ({ legende: fond.legende && { zMin: fond.legende.zMin, zMax: fond.legende.zMax, graduations: fond.legende.graduations.map((g) => g.z), visible: !$('#fond-legende').hidden }, message: fond.message, courbes: fond.courbes && Object.assign({}, fond.courbes), image: !!fond.img }),
    /** Comparaisons des mesures de terrain du projet (moteur) : parcours en roulant et journaux de supervision. */
    parcoursCalc: (id) => {
      const p = ((S.topo.mesures && S.topo.mesures.parcours) || []).find((x) => x.id === id);
      return p ? MOT.comparaisonParcours(p) : null;
    },
    journalCalc: (id) => {
      const j = ((S.topo.mesures && S.topo.mesures.journaux) || []).find((x) => x.id === id);
      return j ? MOT.comparaisonJournal(j) : null;
    },
    /* --- Pannes (mode Dépannage) --- */
    faultCtx: () => faultCtx(),
    injectFault(q, type, hidden = true) {
      const o = API.node(q) || S.topo.links.find((l) => l.id === q) || (Array.isArray(q) ? API.link(q[0], q[1]) : null);
      if (!o) return null;
      const f = PN().inject(o, type, faultCtx(), Math.random, hidden);
      changer('pannes', { keepInspector: true });
      return f;
    },
    randomFaults: (n, opts) => randomFaults(n, opts),
    repairFault(o) {
      const r = PN().repair(o);
      changer('pannes', { keepInspector: true });
      return r;
    },
    listFaults: () => PN().listFaults(S.topo),
    journal: () => (S.journal || []).slice(),
    /* --- Examen pratique de dépannage --- */
    setMode: (m) => setMode(m),
    setLocked(on) {
      S.locked = !!on;
      document.body.classList.toggle('topo-locked', S.locked);
      if (S.locked) setTool('select');
      renderInspector();
    },
    isLocked: () => S.locked,
    journalSet(list) {
      S.journal = (list || []).slice();
    },
    /** État des pannes d'une liste (sujet) dans la topologie courante : réparée / corrigée ou non. */
    faultStatus(list) {
      const ctx = faultCtx();
      return (list || []).map((f) => {
        const o = nodeById(f.id) || S.topo.links.find((l) => l.id === f.id);
        const cur = o && faultOf(o);
        let repaired;
        if (!o) repaired = false;
        else if (!cur || cur.type !== f.type) repaired = true;
        else repaired = cur.kind === 'cfg' ? PN().fixed(o, ctx) : false;
        return Object.assign({}, f, { repaired });
      });
    },
    /** Services (flux) de la topologie courante. */
    flowStatus() {
      // Calcul direct : lecture des services (API), aussi sur un réseau temporaire (rejeu d'examen)
      computeAll();
      return (S.analysis ? S.analysis.flows : []).map((f) => ({ name: f.name, status: f.status }));
    },
    /** Services rendus quand toutes les pannes sont réparées (la topologie courante n'est pas modifiée). */
    healthyFlows() {
      const list = PN().listFaults(S.topo);
      const backup = list.map((x) => ({ o: x.obj, props: JSON.parse(JSON.stringify(x.obj.props)) }));
      list.forEach((x) => PN().repair(x.obj));
      // Calcul direct : réseau réparé temporaire, puis réseau rétabli (rien n'est redessiné)
      computeAll();
      const flows = (S.analysis ? S.analysis.flows : []).map((f) => ({ name: f.name, status: f.status }));
      backup.forEach((b) => (b.o.props = b.props));
      // Calcul direct : résultats du réseau rétabli (comme avant l'appel)
      computeAll();
      return flows;
    },
    /** Ping entre deux terminaux (comme l'outil Ping). */
    ping(qa, qb) {
      const a = API.node(qa);
      const b = API.node(qb);
      if (a && b) runPing(a, b);
    },
    intervene(q, action) {
      const o = API.node(q) || S.topo.links.find((l) => l.id === q);
      if (o) intervene(o, action);
    },
    leds: (q) => ledsFor(API.node(q)),
    healthSignature: () => healthSignature(),
    climate: () => climate(),
    flow(q) {
      return S.analysis ? S.analysis.flows.find((f) => f.id === q || f.name === q) || null : null;
    },
    lastPing: () => S.lastPing || null,
    /** Compteurs d'actions : save, exportSvg, tab_props/budget/profile/network, mode_*, zoom, fit, undo, flowSelected. */
    stats: () => Object.assign({}, S.stats),
    /** Distance (km) entre deux équipements (centres de leurs sites). */
    distanceKm(a, b) {
      const na = typeof a === 'string' ? API.node(a) : a;
      const nb = typeof b === 'string' ? API.node(b) : b;
      return na && nb ? distKm(na, nb) : 0;
    },
    /** Équipements voisins d'un équipement (optionnellement par type de lien). */
    neighbors(n, media) {
      const node = typeof n === 'string' ? API.node(n) : n;
      return node ? neighbors(node, media).map((x) => x.node) : [];
    },
    isTutorial: () => isTutorial(S.lab),
    /* --- Horloge de simulation (satellites défilants) --- */
    simTime: () => S.sim.t,
    /** Réseau utilisé par un terminal mobile : 'satellite', 'terrestre' ou 'aucun' (et le lien actif). */
    d2dAccess(q) {
      const n = API.node(q);
      if (!n) return { access: 'aucun', link: null };
      const l = S.topo.links.filter((x) => (x.medium === 'd2d' || x.medium === 'cell') && (x.a === n.id || x.b === n.id)).find((x) => x.state && x.state.up);
      return { access: l ? (l.medium === 'd2d' ? 'satellite' : 'terrestre') : 'aucun', link: l || null, state: l ? l.state : null };
    },
    routeKm: (q) => (API.node(q) && onRoute(API.node(q)) ? routeKmAt(API.node(q)) : null),
    setSimTime(t) {
      S.sim.t = Math.max(0, num(t, 0));
      updateClockUi();
      changer('temps', { keepInspector: true });
    },
    /** Fait avancer l'horloge de dt secondes par pas (comme si elle tournait). */
    advanceClock(dt, step = 5) {
      const end = S.sim.t + num(dt, 0);
      while (S.sim.t < end) {
        S.sim.t = Math.min(end, S.sim.t + step);
        // Calcul direct : pas intermédiaires de l'horloge (suivi des satellites) ; la fin annonce « temps »
        computeAll();
      }
      updateClockUi();
      changer('temps', { keepInspector: true });
    },
    playClock: (on) => setClock(on !== false),
    /** Statistiques d'un satellite défilant : handovers, trous, RTT et élévations extrêmes, Doppler maximal. */
    satHistory(q) {
      const n = API.node(q);
      return n ? Object.assign({ handovers: 0, gaps: 0 }, S.suivi.hist[n.id] || {}) : null;
    },
    /** Sélectionne un équipement (nom ou id) et ouvre un onglet de l'inspecteur. */
    focusNode(qn, tab) {
      const n = API.node(qn);
      if (!n) return false;
      closeModals();
      select({ kind: 'node', id: n.id });
      render();
      renderInspector();
      if (tab) activateInspectorTab(tab);
      return true;
    },
    /** Sélectionne une liaison (désignée par ses équipements ou sites) et ouvre un onglet de l'inspecteur. */
    focusLink(qa, qb, tab) {
      const l = API.link(qa, qb);
      if (!l) return false;
      closeModals();
      select({ kind: 'link', id: l.id });
      render();
      renderInspector();
      if (tab) activateInspectorTab(tab);
      return true;
    },
    closeModals,
    /* --- Mode examen (utilisé par exam.js) --- */
    examActive: () => S.examActive,
    /** Active / désactive les restrictions d'examen (vérifications, exercices, corrigé, documentation). */
    setExamActive(on, opts = {}) {
      S.examActive = !!on;
      if (on) S.teacher = false;
      planifierTuiles(); // fond en ligne : arrêté pendant un examen
      document.body.classList.toggle('exam-mode', S.examActive);
      const docs = $('#btn-docs');
      docs.disabled = S.examActive && opts.docAllowed === false;
      if (!docs.dataset.titre) docs.dataset.titre = docs.title;
      docs.title = docs.disabled ? 'Documentation non autorisée pendant cet examen' : docs.dataset.titre;
      evaluateLab();
    },
    /** Identifiant du TP chargé (ou null). */
    currentLabId: () => (S.topo.settings && S.topo.settings.labId) || null,
    /** Évalue les vérifications automatiques d'un TP sur la topologie courante (null si ce TP n'est pas chargé). */
    evaluateSteps(labId, opts = {}) {
      const lab = findActivity(labId);
      if (!lab || !S.topo.settings || S.topo.settings.labId !== labId) return null;
      const steps = lab.steps.map((st) => {
        if (typeof st.check !== 'function') return false;
        try {
          const r = st.check(API);
          return typeof r === 'boolean' ? r : !!(r && r.ok);
        } catch (err) {
          return false;
        }
      });
      return { steps, topology: opts.topology === false ? null : serialize() };
    },
    findActivity,
    hasAnswerKeys: () => hasAnswerKeys(),
    /** Version de l'application : true pour la version enseignant. */
    isTeacherEdition: () => TEACHER,
    /** Vérifie le code enseignant (insensible à la casse) ; toujours faux dans la version élève. */
    checkTeacherCode: (code) => !!codeEnseignant && codeEnseignant.codeOk(code),
    /** Imprime les fiches élèves des TP désignés (identifiants ou objets). */
    printStudentSheets: (ids) => printStudentSheets((ids || []).map((x) => (typeof x === 'string' ? findActivity(x) : x)).filter(Boolean)),
    studentSheetHtml: (id) => {
      const lab = typeof id === 'string' ? findActivity(id) : id;
      return lab ? studentSheetHtml(lab) : '';
    },
    selection: () => S.selection,
    settings: () => S.topo.settings,
    log,
    toast,
    update: () => update(),
    load: (json) => loadTopology(json),
    /** Fiche de recette : lignes (calcul, réel, mesure saisie) et conclusions. */
    recetteRows: () => recetteRows().map((r) => Object.assign({}, r, { tol: recetteTol(), verdict: recetteVerdict(r, recetteTol()) })),
    recetteOn: () => recetteOn(),
    recetteSet(cfg) {
      Object.assign(ensureRecette(), cfg || {});
      changer('reglage');
    },
    recetteRapportHtml: (who) => recetteRapportHtml(who),
    theme: () => currentTheme(),
    setTheme: (t) => applyTheme(t),
    saveSession: () => saveSession(),
    /** Charge une topologie sans recadrer la vue ni l'annoncer (sujets individuels). */
    loadQuiet: (json) => loadTopology(json, { keepView: true, silent: true }),
    /** Fenêtre d'information (titre, HTML) avec un bouton Fermer. */
    dialog: (title, html) => openDialog(title, html, [{ label: 'Fermer', cls: 'btn-accent' }]),
    serialize,
    startLab,
    startExample,
    openLabs,
    openDocs,
    catalog: CATALOG,
    HORIZON_Y,
    ORBIT_Y,
    GRID,
  };
  Object.assign(tard, { API });
  /** Version enseignant : correction des copies par recalcul, dossier technique, vérification (ui/enseignant/api.js) ; null ailleurs. */
  const apiEnseignant = enseignant('api', { API, DOSSIER, S, $, computeAll, fieldsFor, findActivity, hopOf, linkFieldsFor, loadTopology, nodeById, PN, revisions, serialize, verifDernier, verifierSignatures, verifLancer });
  if (apiEnseignant) Object.assign(API, apiEnseignant.methodes);
  MBV.App = API;

  /* ------------------------------------------------------------------
   * 11. INITIALISATION
   * ------------------------------------------------------------------ */
  function activateInspectorTab(name) {
    stat('tab_' + name);
    if (name === 'budget' || name === 'profile') recordMeasure();
    $$('.itab').forEach((t) => t.classList.toggle('active', t.dataset.itab === name));
    $$('.ipane').forEach((p) => p.classList.toggle('active', p.id === 'ipane-' + name));
  }

  function initUi() {
    $('#btn-new').addEventListener('click', newTopology);
    $('#btn-open').addEventListener('click', () => $('#file-input').click());
    $('#file-input').addEventListener('change', (e) => {
      if (e.target.files[0]) openFile(e.target.files[0]);
      e.target.value = '';
    });
    $('#btn-save').addEventListener('click', saveFile);
    $('#btn-export-svg').addEventListener('click', exportSvg);
    $('#btn-export-png').addEventListener('click', exportCartePng);
    $('#btn-google-earth').addEventListener('click', openGoogleEarth);
    $('#btn-vue3d').addEventListener('click', openVue3d);
    v3dBrancher();
    $$('.mode-btn').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    $('#rain-slider').addEventListener('input', (e) => setRain(e.target.value));
    $('#btn-labs').addEventListener('click', () => openLabs(S.lab ? S.lab.id : undefined));
    $('#btn-docs').addEventListener('click', () => openDocs());
    $('#btn-theme').addEventListener('click', () => applyTheme(currentTheme() === 'light' ? 'dark' : 'light'));
    $('#btn-exam').addEventListener('click', () => openLabs(undefined, 'exam'));
    $('#docs-search').addEventListener('input', (e) => {
      docState.q = e.target.value;
      renderDocsNav();
    });
    $$('[data-close]').forEach((b) => b.addEventListener('click', () => ($('#' + b.dataset.close).hidden = true)));
    surveillerFermetures();
    $$('.modal').forEach((m) =>
      m.addEventListener('pointerdown', (e) => {
        if (e.target === m) m.hidden = true;
      })
    );
    $$('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    $('#btn-zoom-in').addEventListener('click', () => zoomCenter(1.2));
    $('#btn-zoom-out').addEventListener('click', () => zoomCenter(1 / 1.2));
    $('#btn-zoom-fit').addEventListener('click', () => fitView(true));
    $('#btn-storm').addEventListener('click', toggleStorm);
    $('#btn-clock').addEventListener('click', () => {
      setClock(!S.sim.playing);
      log(S.sim.playing ? `▶ Horloge de simulation lancée (×${S.sim.speed}).` : `⏸ Horloge arrêtée à T+${clockTxt(S.sim.t)}.`, 'info');
    });
    $('#clock-speed').addEventListener('change', (e) => (S.sim.speed = num(e.target.value, 60)));
    $('#btn-anim').addEventListener('click', () => {
      S.anim = !S.anim;
      document.body.classList.toggle('anim-off', !S.anim);
      $('#btn-anim use').setAttribute('href', S.anim ? '#ico-pause' : '#ico-play');
      if (!S.anim) S.packets = [];
    });
    $('#scale-select').addEventListener('change', (e) => {
      pushHistory();
      S.topo.settings.scaleKm = num(e.target.value, 2);
      log(`Échelle : 1 carreau = ${fmt(S.topo.settings.scaleKm, 2)} km (les distances radio sont recalculées).`, 'info');
      changer('projet');
    });
    $$('.ctab').forEach((t) => t.addEventListener('click', () => showConsoleTab(t.dataset.ctab)));
    $$('.itab').forEach((t) => t.addEventListener('click', () => activateInspectorTab(t.dataset.itab)));
    $('#btn-console-clear').addEventListener('click', () => {
      const active = $('.ctab.active').dataset.ctab;
      if (active === 'log') poser($('#log-list'), '');
      if (active === 'term') $('#terminal').textContent = '';
    });
    $('#btn-console-toggle').addEventListener('click', () => {
      const c = $('#console');
      c.classList.toggle('collapsed');
      $('#btn-console-toggle').textContent = c.classList.contains('collapsed') ? '▴' : '▾';
      setTimeout(applyView, 220);
    });
    window.addEventListener('beforeunload', (e) => {
      if (S.history.length) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  function init() {
    initDefs();
    initUi();
    initPalette();
    initCanvasEvents();
    initKeyboard();
    initCoach();
    setTool('select');
    setMode('design');
    setRain(0, { silent: true });
    initResizers();
    changer('projet');
    applyView();
    log('Bienvenue dans MicroWave, BLR & VSAT Lab. Glissez des équipements sur le canevas ou ouvrez un TP.', 'info');
    formationResume();
    restoreSession();
    if (labsList().length) log(`${labsList().length} TP disponibles : bouton « Travaux Pratiques (TP) ».`, 'info');
    document.body.classList.add(TEACHER ? 'ed-enseignant' : 'ed-eleve');
    if (!TEACHER) {
      const mb = $('.mode-btn[data-mode="diag"]');
      mb.textContent = 'Dépannage';
      mb.title = 'Mesurer, localiser et réparer les pannes : voyants, interventions, outil « Panne »';
    }
    if (pannesEnseignant) pannesEnseignant.init();
    $('#st-edition').textContent = TEACHER ? 'Version enseignant' : 'Version apprenant';
    if (apiEnseignant) apiEnseignant.init();
    $('#st-edition').title = TEACHER ? 'Version complète : corrigés des TP (code enseignant), création et correction des examens. Ne pas distribuer aux apprenants.' : 'Version apprenant : sans corrigés des TP ni outils de l’examinateur.';
    requestAnimationFrame(animLoop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
