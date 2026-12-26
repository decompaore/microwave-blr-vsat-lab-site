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

  /* --- Pannes du mode Dépannage (pannes.js) --- */
  let faultBarHook = () => {};
  /** Position affichée d'un équipement (un satellite défilant est décalé le long de son orbite). */
  function vpos(n) {
    if (onRoute(n)) {
      const r = routePos(n);
      return { x: r.x, y: r.y };
    }
    return (n.type === 'satellite' || n.type === 'd2dSat') && S.suivi.vis[n.id] ? { x: n.x + S.suivi.vis[n.id], y: n.y } : { x: n.x, y: n.y };
  }
  function hasMovingSat() {
    return S.topo.nodes.some((n) => onRoute(n) || (n.type === 'satellite' && n.props.orbit !== 'GEO' && n.props.motion === 'moving') || (n.type === 'd2dSat' && n.props.motion === 'moving' && D2.getProfile(n.props.profile).orbit !== 'GEO'));
  }
  function setClock(playing) {
    S.sim.playing = playing;
    $('#btn-clock use').setAttribute('href', playing ? '#ico-pause' : '#ico-play');
    $('#btn-clock').classList.toggle('active', playing);
    if (playing) stat('clockStart');
  }
  function updateClockUi() {
    $('#clock-time').textContent = 'T+' + clockTxt(S.sim.t);
  }

  /** Tire au hasard n pannes (moteur.js), puis redessine. */
  function randomFaults(n, opts = {}) {
    const done = tirerPannes(n, opts);
    changer('pannes', { keepInspector: true });
    return done;
  }

  

  /* --- Mode Dépannage : journal, interventions, voyants --- */
  /** Journal d'intervention (mesures, interventions) : sert aussi à l'examen pratique. */
  function journalAdd(e) {
    S.journal = S.journal || [];
    S.journal.push(Object.assign({ t: Date.now() }, e));
  }
  /** Liaison radio concernée par un objet (équipement de la chaîne ou câble). */
  function hopOf(o) {
    if (!o) return null;
    if (o.medium) {
      if (RADIO_MEDIA.includes(o.medium)) return o;
      const c = faultCtx();
      return c.fhLinkOfCable(o) || (c.vsatOfCable(o) || {}).link || o;
    }
    const c = faultCtx();
    if (isD2dTerm(o) || ['gnodeb', 'ntnGateway', 'd2dSat'].includes(o.type)) return primaryRadioLink(o);
    return fhLinkOfNode(o) || (c.vsatOf(o) || {}).link || c.blrLinkOf(o) || null;
  }
  /** Mesure enregistrée : bilan ou profil d'une liaison ouvert. */
  function recordMeasure() {
    const sel = S.selection;
    if (!sel) return;
    const o = sel.kind === 'link' ? S.topo.links.find((l) => l.id === sel.id) : nodeById(sel.id);
    const hop = hopOf(o) || o;
    if (hop) journalAdd({ kind: 'mesure', target: hop.id, name: hop.medium ? linkName(hop) : hop.name });
  }
  function intervene(o, action) {
    pushHistory();
    const hop = hopOf(o);
    const measured = (S.journal || []).some((j) => (j.kind === 'mesure' && (!hop || j.target === hop.id || j.target === o.id)) || j.kind === 'ping');
    const r = PN().intervene(o, action);
    const name = o.name || linkName(o);
    journalAdd({ kind: 'intervention', target: o.id, name, action, hit: r.hit, measured });
    stat('intervention');
    log(`🔧 Intervention sur « ${name} » : ${PN().INTERVENTIONS[action].verb}. Contrôlez le résultat par une mesure.`, 'info');
    changer('pannes');
  }
  /** Encadré « Intervention » de l'inspecteur (mode Dépannage). */
  function interventionBox(o) {
    const list = PN().interventionsFor(o);
    const box = document.createElement('div');
    box.className = 'fault-box intervention-box';
    poser(box, html`<h4>Intervention sur site</h4><p class="small-muted">${
      list.length ? 'Intervenez seulement après avoir localisé le défaut par la mesure : un déplacement inutile coûte cher (et compte dans l’examen pratique).' : 'Aucune intervention matérielle possible : vérifiez les réglages.'
    }</p>`);
    const row = document.createElement('div');
    row.className = 'btn-row';
    for (const it of list) {
      const b = document.createElement('button');
      b.className = 'btn btn-xs';
      b.textContent = '🔧 ' + it.label;
      b.dataset.intervene = it.id;
      b.onclick = () => intervene(o, it.id);
      row.appendChild(b);
    }
    box.appendChild(row);
    return box;
  }
  /** Voyants d'un équipement (symptômes observables, jamais le nom d'une panne). */
  function ledsFor(n) {
    const links = S.topo.links.filter((l) => l.a === n.id || l.b === n.id);
    const hop = hopOf(n);
    const hs = hop && hop.state ? hop.state.status : null;
    const sig = (s) => (s === 'optimal' ? 'on' : s === 'degraded' ? 'warn' : 'err');
    const leds = [];
    let power = !isDead(n);
    if (n.type === 'odu') {
      const idu = neighborOfType(n, 'idu', ['if']);
      const cable = neighbors(n, ['if']).find((x) => x.node.type === 'idu');
      if ((idu && isDead(idu)) || (cable && cableCut(cable.link))) power = false;
    }
    leds.push({ label: 'Alim.', cls: power ? 'on' : 'off' });
    if (!power) return leds.concat([{ label: 'Signal', cls: 'off' }, { label: 'Alarme', cls: 'off' }]);
    if (['odu', 'idu', 'fullOutdoor', 'antenna', 'blrCpe'].includes(n.type) && hs) {
      leds.push({ label: 'Signal reçu', cls: sig(hs) });
      leds.push({ label: 'Alarme', cls: hs === 'optimal' ? 'off' : hs === 'degraded' ? 'warn' : 'err' });
    }
    if (n.type === 'vsatModem' && hop && hop.state) {
      leds.push({ label: 'Rx (verrouillage)', cls: hop.state.fwdCap > 0 ? 'on' : 'err' });
      leds.push({ label: 'Tx', cls: hop.state.retCap > 0 ? 'on' : 'err' });
    }
    if (isD2dTerm(n)) {
      const a = links.find((l) => (l.medium === 'd2d' || l.medium === 'cell') && l.state && l.state.up);
      leds.push({ label: a ? (a.medium === 'd2d' ? 'Réseau SAT' : 'Réseau 4G') : 'Aucun réseau', cls: a ? (a.state.status === 'optimal' ? 'on' : 'warn') : 'err' });
    }
    if (n.type === 'gnodeb' && links.some((l) => l.medium === 'cell')) leds.push({ label: 'Émission cellule', cls: hw(n).cellOff ? 'err' : 'on' });
    // Panneau actif : alarme matérielle générique des voies radio (une carte éteinte se signale, une dérive de phase non)
    if ((n.type === 'gnodeb' || n.type === 'blrBts') && antenneCfg(n)) leds.push({ label: 'Voies radio (AAU)', cls: (hw(n).trxHs || []).length ? 'warn' : 'on' });
    if (n.type === 'ntnGateway') {
      const fd = links.filter((l) => l.medium === 'feeder');
      const up = fd.filter((l) => l.state && l.state.up);
      if (fd.length) leds.push({ label: 'Poursuite satellite', cls: up.length === fd.length ? (up.every((l) => l.state.status === 'optimal') ? 'on' : 'warn') : 'err' });
    }
    const wired = links.filter((l) => ['ethernet', 'fiber'].includes(l.medium));
    if (wired.length) {
      const up = wired.filter((l) => l.state && l.state.up).length;
      leds.push({ label: `Ports ${up}/${wired.length}`, cls: up === wired.length ? 'on' : up ? 'warn' : 'err' });
    }
    return leds;
  }
  function ledsHtml(n) {
    const leds = ledsFor(n);
    return `<div class="leds" title="Voyants de l’équipement (vert : normal, orange : dégradé, rouge : alarme, gris : éteint)">${leds.map((l) => `<span class="led ${l.cls}"><i></i>${esc(l.label)}</span>`).join('')}</div>`;
  }


  /* --- Recette réaliste : écarts de terrain reproductibles (graine), fiche et rapport de recette --- */
  function ensureRecette() {
    if (!S.topo.settings.recette) S.topo.settings.recette = { actif: false, seed: Math.floor(Math.random() * 1e9), tol: RECETTE_TOL, mesures: {} };
    const rc = S.topo.settings.recette;
    rc.mesures = rc.mesures || {};
    return rc;
  }
  const parseDb = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim().replace(/\s/g, '').replace(',', '.').replace('−', '-');
    return t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : NaN;
  };
  /** Fiche de recette (onglet Bilan de liaison, sans sélection). */
  function recetteFicheHtml() {
    const rows = recetteRows();
    const tol = recetteTol();
    let h = `<div class="section recette"><div class="section-title">Fiche de recette</div>`;
    if (!rows.length) return h + '<p class="small-muted">Aucune liaison radio à réceptionner.</p></div>';
    h += recetteOn()
      ? `<p class="small-muted">Mode <b>recette réaliste</b> : comme sur le terrain, chaque liaison réelle s’écarte un peu du calcul (tolérances des émetteurs, gains réels des antennes, connecteurs, propagation). Sélectionnez chaque liaison, relevez la valeur <b>mesurée</b> sur l’équipement de réception (onglet Bilan de liaison), saisissez-la ci-dessous puis concluez. Écart toléré : ± ${fmt(tol, 1)} dB.</p>`
      : `<p class="small-muted">Saisissez la valeur relevée sur l’équipement de réception (onglet Bilan de liaison de chaque liaison) : l’écart avec le calcul et la conclusion s’affichent. Écart toléré : ± ${fmt(tol, 1)} dB.</p>`;
    let teacherCol = '';
    
    h += `<table class="data-table recette-table"><thead><tr><th>Liaison · grandeur</th><th>Calcul</th><th>Mesure</th><th>Écart</th>${teacherCol}</tr></thead><tbody>`;
    rows.forEach((r) => {
      const v = recetteVerdict(r, tol);
      let realTd = '';
      
      h += `<tr><td>${esc(r.link)}<br><small>${esc(r.what)}</small></td><td class="num">${r.calc === null ? '—' : fmt(r.calc, 1) + ' ' + r.unit}</td><td><input type="text" inputmode="decimal" class="rec-in" data-recette="${esc(r.key)}" value="${r.mesure === null ? '' : fmt(r.mesure, 1)}" placeholder="—" aria-label="Mesure ${esc(r.what)}"></td><td class="num st-${v.code}">${v.ecart === null ? '' : (v.ecart > 0 ? '+' : '') + fmt(v.ecart, 1) + ' dB'}<br><small>${esc(v.txt)}</small></td>${realTd}</tr>`;
    });
    h += '</tbody></table>';
    
    h += `<div class="btn-row"><button class="btn btn-xs" id="rec-rapport" title="Rapport de recette imprimable">🖨 Rapport de recette</button></div></div>`;
    return h;
  }
  function bindRecetteFiche(host) {
    $$('[data-recette]', host).forEach((inp) =>
      inp.addEventListener('change', () => {
        const v = parseDb(inp.value);
        if (Number.isNaN(v)) {
          toast('Valeur non reconnue : saisissez un nombre (ex. −42,5).', 'warn');
          return;
        }
        const rc = ensureRecette();
        if (v === null) delete rc.mesures[inp.dataset.recette];
        else rc.mesures[inp.dataset.recette] = Math.round(v * 10) / 10;
        if (S.locked || S.mode === 'diag') journalAdd({ kind: 'recette', target: inp.dataset.recette, value: v });
        stat('recetteSaisie');
        renderBudget(null);
      })
    );
    const b = (id, fn) => {
      const el = $(id, host);
      if (el) el.addEventListener('click', fn);
    };
    b('#rec-rapport', openRecetteRapport);
    
  }
  /** Rapport de recette : document HTML imprimable (nouvelle fenêtre). */
  function recetteRapportHtml(technicien) {
    const rows = recetteRows();
    const tol = recetteTol();
    const vs = rows.map((r) => recetteVerdict(r, tol));
    const done = vs.filter((v) => v.code !== 'nc').length;
    const ko = vs.filter((v) => v.code === 'los' || v.code === 'weak').length;
    const concl = !rows.length ? 'Aucune liaison radio.' : done < rows.length ? `Recette incomplète : ${rows.length - done} mesure(s) manquante(s).` : ko ? `Recette NON CONFORME : ${ko} écart(s) hors tolérance à traiter avant la réception des travaux.` : 'Recette CONFORME : toutes les mesures sont dans la tolérance.';
    const title = S.topo.settings.title || 'Réseau';
    const body = `<h1>Rapport de recette radio</h1>
      <p class="small">Réseau : <b>${esc(title)}</b> · ${esc(new Date().toLocaleString('fr-FR'))} · Technicien : ${technicien ? esc(technicien) : '..............................'}${recetteOn() ? ' · mesures sur le réseau réel (recette réaliste)' : ''}</p>
      <p class="small">Méthode : chaque valeur mesurée sur l’équipement de réception (RSL lu sur l’IDU / l’AGC de l’ODU, Es/N0 lu sur le modem satellite), par ciel clair, est comparée au calcul du bilan de liaison. Écart toléré : ± ${fmt(tol, 1)} dB.</p>
      <table><tr><th>Liaison</th><th>Grandeur</th><th class="num">Calcul</th><th class="num">Mesure</th><th class="num">Écart</th><th>Conclusion</th></tr>
      ${rows.map((r, i) => `<tr><td>${esc(r.link)}</td><td>${esc(r.what)}</td><td class="num">${r.calc === null ? '—' : fmt(r.calc, 1) + ' ' + r.unit}</td><td class="num">${r.mesure === null ? '' : fmt(r.mesure, 1) + ' ' + r.unit}</td><td class="num">${vs[i].ecart === null ? '' : (vs[i].ecart > 0 ? '+' : '') + fmt(vs[i].ecart, 1) + ' dB'}</td><td class="st-${vs[i].code}">${esc(vs[i].code === 'nc' ? '' : vs[i].txt)}</td></tr>`).join('')}</table>
      <p class="concl"><b>${esc(concl)}</b></p>
      <p class="visas">Visa du technicien : ........................ Visa du responsable de la recette : ........................ Date : ............</p>`;
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport de recette — ${esc(title)}</title><style>
      @page { size: A4; margin: 14mm 12mm; } body { font: 12px/1.45 system-ui, "Segoe UI", sans-serif; color: #111; max-width: 190mm; margin: 0 auto; padding: 10mm 0; background: #fff; }
      h1 { font-size: 20px; color: #0e7490; border-bottom: 2px solid #0e7490; padding-bottom: 4px; } table { border-collapse: collapse; width: 100%; margin: 8px 0; }
      td, th { border: 1px solid #c4ccd6; padding: 4px 6px; text-align: left; vertical-align: top; } th { background: #eef4f8; } .num { text-align: right; white-space: nowrap; }
      .small { font-size: 11px; color: #374151; } .st-ok { color: #15803d; } .st-weak { color: #b45309; } .st-los { color: #b91c1c; } .concl { font-size: 13px; margin-top: 10px; } .visas { margin-top: 12mm; }
      </style></head><body>${body}<p class="small">MicroWave, BLR &amp; VSAT Lab</p></body></html>`;
  }
  function openRecetteRapport() {
    let who = '';
    try {
      who = localStorage.getItem('mbv-auteur') || '';
    } catch (e) {
      /* stockage indisponible */
    }
    const html = recetteRapportHtml(S.examActive ? '' : who);
    const w = window.open('', '_blank');
    if (!w) return toast('Fenêtre bloquée par le navigateur : autorisez les fenêtres surgissantes.', 'error');
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
    if (S.locked || S.mode === 'diag') journalAdd({ kind: 'recette', target: 'rapport' });
    stat('recetteRapport');
  }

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
    const pts = fond.points.slice();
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
    // Mesures en roulant affichées (points du parcours choisi)
    dessinerParcours();
    // Pluie
    const r = rain();
    if (r > 0 && S.mode === 'weather') {
      el('rect', { x: x0, y: HORIZON_Y, width: x1 - x0, height: Math.max(0, y1 - HORIZON_Y), fill: 'url(#pat-rain)', opacity: Math.min(0.75, 0.1 + r / 130), 'pointer-events': 'none' }, L.grid);
    }
  }

  /* ------------------------------------------------------------------
   * Carte façon Pathloss (étape 3) : quadrillage gradué (latitude / longitude
   * ou UTM), échelle graphique adaptée au zoom, flèche du nord.
   * Réglage d'affichage settings.fond.quadrillage ('geo' | 'utm').
   * ------------------------------------------------------------------ */
  const PAS_GEO = [10, 5, 2, 1, 30 / 60, 15 / 60, 10 / 60, 5 / 60, 2 / 60, 1 / 60, 30 / 3600, 15 / 3600, 10 / 3600, 5 / 3600, 2 / 3600, 1 / 3600];
  const PAS_UTM_KM = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];
  const ECART_MIN_PX = 90; // écart minimal entre deux lignes du quadrillage à l'écran
  /** Angle court pour le quadrillage, précision selon le pas : 12°N, 12°15'N, 12°15'30"N. */
  function angleCourt(v, axe, pas) {
    const h = axe === 'lat' ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E';
    const s = Math.round(Math.abs(v) * 3600);
    const d = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (pas >= 1 - 1e-9) return `${d}°${h}`;
    if (pas >= 1 / 60 - 1e-9) return `${d}°${String(m).padStart(2, '0')}'${h}`;
    return `${d}°${String(m).padStart(2, '0')}'${String(sec).padStart(2, '0')}"${h}`;
  }
  const metresUtm = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  /** Lignes et cotes du quadrillage géographique ou UTM sur la partie « sol » visible. Rend { lignes, pas } (contrôles). */
  function dessinerQuadrillage(v) {
    const f = S.topo.settings.fond;
    const q = (f && f.quadrillage) || carteUi.quadForce;
    S.quadrillage = null;
    if (!q) return null;
    const k = S.view.k;
    const yh = Math.max(v.y0, HORIZON_Y);
    if (!(v.y1 > yh + 1)) return null;
    const g = el('g', { class: 'quadrillage quadrillage-' + q }, L.grid);
    const pxParKm = k / kmPerPx();
    // Cotes : ni sur la ligne de cotes du haut (latitudes), ni dans le coin, ni sous la légende du bas
    const cote = (x, y, t, ancre) => {
      if (ancre === 'start' && (y < yh + 30 / k || y > v.y1 - 50 / k)) return;
      if (ancre === 'middle' && (x < v.x0 + 60 / k || x > v.x1 - 40 / k)) return;
      const e = el('text', { class: 'quadrillage-texte', x, y, 'font-size': 11 / k, 'stroke-width': 3 / k, 'text-anchor': ancre }, g);
      e.textContent = t;
    };
    const ligne = (pts) => el('polyline', { class: 'quadrillage-ligne', points: pts.map((p) => `${p.x},${p.y}`).join(' ') }, g);
    const haut = yh + 14 / k;
    const gauche = v.x0 + 4 / k;
    let n = 0;
    if (q === 'geo') {
      const coins = [M.geoDuPlan(v.x0, yh), M.geoDuPlan(v.x1, yh), M.geoDuPlan(v.x0, v.y1), M.geoDuPlan(v.x1, v.y1)];
      const lat0 = Math.min(...coins.map((c) => c.lat));
      const lat1 = Math.max(...coins.map((c) => c.lat));
      const lon0 = Math.min(...coins.map((c) => c.lon));
      const lon1 = Math.max(...coins.map((c) => c.lon));
      const cosm = Math.cos(U.deg2rad((lat0 + lat1) / 2));
      const pas = PAS_GEO.slice().reverse().find((p) => p * 111.32 * cosm * pxParKm >= ECART_MIN_PX) || PAS_GEO[0];
      const lonM = (lon0 + lon1) / 2;
      for (let la = Math.ceil(lat0 / pas - 1e-9) * pas; la <= lat1 + 1e-12 && n < 200; la += pas, n++) {
        const y = M.planDe(la, lonM).y;
        if (y < yh) continue;
        ligne([{ x: v.x0, y }, { x: v.x1, y }]);
        cote(gauche, y - 3 / k, angleCourt(la, 'lat', pas), 'start');
      }
      for (let lo = Math.ceil(lon0 / pas - 1e-9) * pas; lo <= lon1 + 1e-12 && n < 400; lo += pas, n++) {
        const pts = [];
        for (let i = 0; i <= 12; i++) pts.push(M.planDe(lat1 - ((lat1 - lat0) * i) / 12, lo));
        ligne(pts);
        cote(M.planDe(M.geoDuPlan(0, haut).lat, lo).x, haut, angleCourt(lo, 'lon', pas), 'middle');
      }
      S.quadrillage = { genre: 'geo', pas, lignes: n };
    } else {
      const P = MBV.Projet;
      const c = M.geoDuPlan((v.x0 + v.x1) / 2, (yh + v.y1) / 2);
      const u0 = P.utm(c.lat, c.lon);
      if (!u0) return null;
      const bords = [];
      for (let i = 0; i <= 4; i++) for (const y of [yh, v.y1]) bords.push(M.geoDuPlan(v.x0 + ((v.x1 - v.x0) * i) / 4, y));
      for (let j = 1; j < 4; j++) for (const x of [v.x0, v.x1]) bords.push(M.geoDuPlan(x, yh + ((v.y1 - yh) * j) / 4));
      const us = bords.map((b) => P.utm(b.lat, b.lon, u0.zone)).filter(Boolean);
      const e0 = Math.min(...us.map((u) => u.est));
      const e1 = Math.max(...us.map((u) => u.est));
      const n0 = Math.min(...us.map((u) => u.nord));
      const n1 = Math.max(...us.map((u) => u.nord));
      const pasKm = PAS_UTM_KM.slice().reverse().find((p) => p * pxParKm >= ECART_MIN_PX) || PAS_UTM_KM[0];
      const pas = pasKm * 1000;
      const versPlan = (e, nn) => {
        const gg = P.utmVersGeo(u0.zone, u0.hemisphere, e, nn);
        return M.planDe(gg.lat, gg.lon);
      };
      for (let e = Math.ceil(e0 / pas) * pas; e <= e1 && n < 200; e += pas, n++) {
        const pts = [];
        for (let i = 0; i <= 12; i++) pts.push(versPlan(e, n1 - ((n1 - n0) * i) / 12));
        ligne(pts);
        cote(pts[0].x + ((pts[1].x - pts[0].x) * (haut - pts[0].y)) / (pts[1].y - pts[0].y || 1), haut, metresUtm(e) + ' E', 'middle');
      }
      for (let nn = Math.ceil(n0 / pas) * pas; nn <= n1 && n < 400; nn += pas, n++) {
        const pts = [];
        for (let i = 0; i <= 12; i++) pts.push(versPlan(e0 + ((e1 - e0) * i) / 12, nn));
        ligne(pts);
        cote(gauche, pts[0].y + ((pts[1].y - pts[0].y) * (gauche - pts[0].x)) / (pts[1].x - pts[0].x || 1) - 3 / k, metresUtm(nn) + ' N', 'start');
      }
      const z = el('text', { class: 'quadrillage-texte quadrillage-zone', x: gauche, y: haut + 16 / k, 'font-size': 11 / k, 'stroke-width': 3 / k }, g);
      z.textContent = `UTM ${u0.zone}${u0.bande} · WGS 84 · ${pasKm < 1 ? fmt(pasKm * 1000, 0) + ' m' : fmt(pasKm, 0) + ' km'}`;
      S.quadrillage = { genre: 'utm', zone: u0.zone, pas, lignes: n };
    }
    return S.quadrillage;
  }
  /** Échelle graphique (longueur ronde d'environ 150 px, 4 segments alternés) et flèche du nord, en bas à droite. */
  function dessinerEchelle(v) {
    const k = S.view.k;
    const kmEcran = kmPerPx() / k; // km par pixel d'écran
    const brut = kmEcran * 150;
    const p10 = Math.pow(10, Math.floor(Math.log10(brut)));
    const km = [1, 2, 5, 10].map((m) => m * p10).filter((x) => x <= brut).pop() || p10;
    const w = km / kmPerPx();
    const sb = el('g', { class: 'scale-bar' }, L.grid);
    const bx = v.x1 - w - 30 / k;
    const by = v.y1 - (carteUi.enImage ? 16 : 62) / k; // au-dessus de la légende des liens (absente de l'image de la carte)
    const hh = 5 / k;
    for (let i = 0; i < 4; i++) el('rect', { class: i % 2 ? 'scale-blanc' : 'scale-noir', x: bx + (w * i) / 4, y: by - hh, width: w / 4, height: hh }, sb);
    el('rect', { class: 'scale-cadre', x: bx, y: by - hh, width: w, height: hh }, sb);
    const t0 = el('text', { x: bx, y: by - 9 / k, 'text-anchor': 'middle', 'font-size': 11 / k }, sb);
    t0.textContent = '0';
    const t1 = el('text', { x: bx + w, y: by - 9 / k, 'text-anchor': 'middle', 'font-size': 11 / k }, sb);
    t1.textContent = km < 1 ? fmt(km * 1000, 0) + ' m' : fmt(km, km < 10 && km % 1 ? 1 : 0) + ' km';
    S.echelleKm = km;
    // Flèche du nord (le plan est orienté au nord)
    const nx = bx - 26 / k;
    const ny = by - 4 / k;
    const fn = el('g', { class: 'fleche-nord' }, sb);
    el('polygon', { points: `${nx},${ny - 22 / k} ${nx - 6 / k},${ny} ${nx},${ny - 5 / k} ${nx + 6 / k},${ny}` }, fn);
    const tn = el('text', { x: nx, y: ny - 25 / k, 'text-anchor': 'middle', 'font-size': 11 / k }, fn);
    tn.textContent = 'N';
  }

  function applyView() {
    L.viewport.setAttribute('transform', `translate(${S.view.x} ${S.view.y}) scale(${S.view.k})`);
    $('#zoom-value').textContent = Math.round(S.view.k * 100) + ' %';
    renderBackground();
    planifierFond();
    planifierTuiles();
    renderRegle();
  }

  /* ------------------------------------------------------------------
   * Carte façon Pathloss (étape 1) : coordonnées et altitude sous la souris
   * (barre d'état), outil Règle et profil rapide entre deux points.
   * Affichage seulement : aucun réglage du projet, aucun calcul modifié.
   * ------------------------------------------------------------------ */
  const FORMATS_COORD = ['dms', 'dec', 'utm', 'plan'];
  const FORMAT_LIBELLE = { dms: 'degrés, minutes, secondes', dec: 'degrés décimaux', utm: 'UTM (WGS 84)', plan: 'plan (km)' };
  const carteUi = { format: FORMATS_COORD.includes(lsGetE('mbv-coord-format')) ? lsGetE('mbv-coord-format') : 'dms', w: null, essais: new Set(), regle: null, param: { hA: 30, hB: 30, fGHz: 8, k: 4 / 3 } };
  /** Altitude du terrain en un point (tuiles du poste) ; met en mémoire la tuile du point si besoin, puis rafraîchit. */
  function altitudeCurseur(g) {
    const T = MBV.Terrain;
    if (!T) return null;
    const z = T.altitude(g.lat, g.lon);
    if (z !== null) return z;
    const c = T.nomCase(g.lat, g.lon);
    if (!carteUi.essais.has(c) && T.Stock.disponible()) {
      carteUi.essais.add(c);
      T.preparer([g])
        .then((r) => {
          if (r && r.chargees) {
            majCoords();
            if (carteUi.regle && carteUi.regle.fixe) majProfilRapide();
          }
        })
        .catch(() => {});
    }
    return null;
  }
  /** Site (ou équipement au sol) sélectionné : origine de la distance affichée sous la souris. */
  function siteSelectionne() {
    const sel = S.selection;
    if (!sel || sel.kind !== 'node') return null;
    const n = nodeById(sel.id);
    if (!n) return null;
    const s = siteOf(n) || n;
    return anchorOf(s).y >= HORIZON_Y ? s : null;
  }
  const texteCoordUi = (g, format) => MBV.Projet.texteCoord(g.lat, g.lon, format === 'plan' ? 'dms' : format);
  function majCoords() {
    const zone = $('#st-coords');
    const w = carteUi.w;
    if (!zone || !w) return;
    zone.title = `Coordonnées sous la souris (${FORMAT_LIBELLE[carteUi.format]}) : cliquez pour changer de format`;
    if (carteUi.format === 'plan') {
      const a = anchorFromWorld(w);
      zone.textContent = `x = ${fmt(a.x, 2)} km · y = ${fmt(a.y, 2)} km`;
      return;
    }
    if (w.y < HORIZON_Y) {
      zone.textContent = 'Segment spatial : pas de coordonnées terrestres';
      return;
    }
    const g = M.geoDuPlan(w.x, w.y);
    let t = texteCoordUi(g, carteUi.format);
    const z = altitudeCurseur(g);
    if (z !== null) t += ` · alt. ${fmt(z, 0)} m`;
    const s = siteSelectionne();
    if (s) {
      const r = MBV.Projet.geodesique(geoOf(s), g);
      t += ` · ${s.name} → ${fmt(r.km, r.km < 10 ? 2 : 1)} km, az. ${fmt(r.azimutDeg, 1)}°`;
    }
    zone.textContent = t;
  }
  function changerFormatCoord() {
    carteUi.format = FORMATS_COORD[(FORMATS_COORD.indexOf(carteUi.format) + 1) % FORMATS_COORD.length];
    lsSetE('mbv-coord-format', carteUi.format);
    stat('coord_' + carteUi.format);
    if (!carteUi.w) $('#st-coords').textContent = `Coordonnées : ${FORMAT_LIBELLE[carteUi.format]}`;
    majCoords();
    if (carteUi.regle && carteUi.regle.fixe && fenetreSuivie('profil-rapide')) majProfilRapide();
  }

  /** Point de la règle : un site cliqué est accroché (position, sol et hauteur). */
  function pointRegle(w, target) {
    const n = target && target.dataset.node ? nodeById(target.dataset.node) : null;
    const s = n ? siteOf(n) || n : null;
    if (s && anchorOf(s).y >= HORIZON_Y) {
      const a = anchorOf(s);
      return { x: a.x, y: a.y, site: s };
    }
    return { x: w.x, y: w.y, site: null };
  }
  function regleClic(w, target) {
    const p = pointRegle(w, target);
    if (p.y < HORIZON_Y) return toast('Règle : placez les points sur le sol, sous l’horizon.', 'warn');
    if (!carteUi.regle || carteUi.regle.fixe) carteUi.regle = { a: p, b: null, fixe: false };
    else if (Math.hypot(p.x - carteUi.regle.a.x, p.y - carteUi.regle.a.y) * kmPerPx() < 0.05) return toast('Règle : choisissez un second point plus éloigné (50 m au moins).', 'warn');
    else {
      carteUi.regle.b = p;
      carteUi.regle.fixe = true;
      stat('regle');
      ouvrirProfilRapide();
    }
    renderRegle();
  }
  function renderRegle() {
    const g = $('#layer-regle');
    if (!g) return;
    clear(g);
    const r = carteUi.regle;
    if (S.tool !== 'regle' || !r || !r.b) {
      if (S.tool === 'regle' && r) el('circle', { class: 'regle-point', cx: r.a.x, cy: r.a.y, r: 5 / S.view.k }, g);
      return;
    }
    const ga = M.geoDuPlan(r.a.x, r.a.y);
    const gb = M.geoDuPlan(r.b.x, r.b.y);
    const geo = MBV.Projet.geodesique(ga, gb);
    const k = S.view.k;
    el('line', { class: 'regle-ligne', x1: r.a.x, y1: r.a.y, x2: r.b.x, y2: r.b.y }, g);
    for (const p of [r.a, r.b]) el('circle', { class: 'regle-point', cx: p.x, cy: p.y, r: 5 / k }, g);
    const t = el('text', { class: 'regle-texte', x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 - 8 / k, 'font-size': 12 / k, 'stroke-width': 3 / k, 'text-anchor': 'middle' }, g);
    t.textContent = `${fmt(geo.km, geo.km < 10 ? 2 : 1)} km · az. ${fmt(geo.azimutDeg, 1)}° / ${fmt(geo.azimutRetourDeg, 1)}°`;
  }
  /** Paramètres par défaut d'un point de la règle : hauteur du site accroché, sinon celle de la dernière mesure. */
  function regleDefauts() {
    const r = carteUi.regle;
    const h = (p, d) => (p.site && p.site.type === 'tower' ? siteHeightM(p.site) : p.site && p.site.type === 'building' ? siteHeightM(p.site) + 3 : d);
    carteUi.param.hA = h(r.a, carteUi.param.hA);
    carteUi.param.hB = h(r.b, carteUi.param.hB);
  }
  function ouvrirProfilRapide() {
    regleDefauts();
    const P = carteUi.param;
    const kOpts = [
      [4 / 3, '4/3 (standard)'],
      [1, '1'],
      [2 / 3, '2/3 (minimal)'],
      [0.5, '0,5'],
    ]
      .map(([v, t]) => `<option value="${v}"${Math.abs(v - P.k) < 1e-9 ? ' selected' : ''}>${t}</option>`)
      .join('');
    openDialog(
      'Profil rapide entre deux points (règle)',
      `<div class="profil-rapide">
      <div id="pr-points"></div>
      <div class="pr-champs"><label>Hauteur A<span><input type="number" id="pr-ha" min="0" max="300" step="1" value="${P.hA}"> m</span></label>
      <label>Hauteur B<span><input type="number" id="pr-hb" min="0" max="300" step="1" value="${P.hB}"> m</span></label>
      <label>Fréquence<span><input type="number" id="pr-f" min="0.1" max="90" step="0.1" value="${P.fGHz}"> GHz</span></label>
      <label>Facteur k<span><select id="pr-k">${kOpts}</select></span></label></div>
      <div id="pr-res"></div>
      <p class="small-muted">Calcul indicatif : aucun bond n’est créé. Hauteurs au-dessus du sol ; un site cliqué donne sa position, son sol et sa hauteur. Pour un bilan complet, posez deux pylônes à ces points et reliez leurs antennes.</p></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    for (const id of ['#pr-ha', '#pr-hb', '#pr-f', '#pr-k']) $(id).addEventListener(id === '#pr-k' ? 'change' : 'input', majProfilRapide);
    // Altitudes arrivées, sites accrochés déplacés ou réglés : profil recalculé tant que la fenêtre est ouverte
    suivreFenetre('profil-rapide', $('#pr-res'), () => majProfilRapide());
    majProfilRapide();
  }
  function majProfilRapide() {
    const r = carteUi.regle;
    const res = $('#pr-res');
    if (!r || !r.b || !res) return;
    const P = carteUi.param;
    const lire = (id, d, min, max) => {
      const v = num($(id).value, NaN);
      return Number.isFinite(v) && v >= min && v <= max ? v : d;
    };
    P.hA = lire('#pr-ha', P.hA, 0, 300);
    P.hB = lire('#pr-hb', P.hB, 0, 300);
    P.fGHz = lire('#pr-f', P.fGHz, 0.1, 90);
    P.k = lire('#pr-k', P.k, 0.3, 10);
    // Sans tuile d'altitudes : altitude du sol des sites accrochés (sinon 0 m)
    const sol = (p) => (p.site ? groundOf(p.site) : 0);
    const q = MOT.profilRapide(r.a, r.b, { hA: P.hA, hB: P.hB, fGHz: P.fGHz, k: P.k, solA: sol(r.a), solB: sol(r.b) });
    const pr = q.profil;
    const nom = (p, d) => (p.site ? p.site.name : d);
    const nA = nom(r.a, 'Point A');
    const nB = nom(r.b, 'Point B');
    const f = carteUi.format;
    const ligne = (p, g, z, n) => html`<tr><td>${n}</td><td>${texteCoordUi(g, f)}</td><td class="num">${fmt(z, 0)} m</td></tr>`;
    poser($('#pr-points'), [
      html`<table class="data-table"><thead><tr><th>Point</th><th>Coordonnées</th><th>Sol</th></tr></thead><tbody>${ligne(r.a, q.ga, pr.points[0].ground - (pr.points[0].obstacle || 0), nA)}${ligne(r.b, q.gb, pr.points[pr.points.length - 1].ground - (pr.points[pr.points.length - 1].obstacle || 0), nB)}</tbody></table>`,
      html`<div class="small-muted" id="pr-geo">Distance géodésique (WGS 84) : ${fmt(q.geo.km, 3)} km · azimut A → B : ${fmt(q.geo.azimutDeg, 2)}° ; B → A : ${fmt(q.geo.azimutRetourDeg, 2)}°</div>`,
    ]);
    const source = q.source
      ? html`Relief réel : ${q.source}${pr.points.some((x) => x.obstacle > 0.5) ? ' ; immeubles et forêts dessinés ajoutés' : ''}.`
      : html`Aucune tuile d’altitudes sur ${q.manquantes.length ? 'la case ' + q.manquantes.join(', ') : 'ce trajet'} : sol plat entre les deux points, obstacles dessinés (réglages du projet → Gérer les altitudes…).`;
    const v = profilVerdict(pr);
    poser(res, html`<div class="small-muted" id="pr-source">${source}</div><div class="chart-box">${brut(profileChartSvg(pr, nA, nB))}</div><div class="verdict ${v[0]}" id="pr-verdict">${v[1]}</div><div class="kpi-grid">${kpi('Dégagement minimal', fmt(pr.minRatio * 100, 0), '% F1')}${kpi('Rayon F1 (milieu)', fmt(RP.fresnelRadiusM(pr.distanceKm / 2, pr.distanceKm / 2, pr.fGHz), 1), 'm')}${kpi('Renflement (milieu)', fmt(RP.earthBulgeM(pr.distanceKm / 2, pr.distanceKm / 2, P.k), 1), 'm')}${kpi('Perte de diffraction', fmt(pr.diffractionLossDb, 1), 'dB')}</div>`);
  }

  /* ------------------------------------------------------------------
   * Fond de carte hors ligne (carte.js) : relief ombré et / ou carte importée,
   * calculé pour la zone visible quand la vue ne bouge plus.
   * ------------------------------------------------------------------ */
  const fond = { img: null, cle: '', minuteur: 0, points: [], cartes: new Map(), paquets: new Map(), message: '', courbes: null, legende: null };
  function fondActif() {
    const f = S.topo.settings.fond;
    return !!(f && (f.relief || f.carte || f.vecteurs || f.courbes) && MBV.Carte);
  }
  function planifierFond() {
    clearTimeout(fond.minuteur);
    if (!fondActif()) {
      fond.points = [];
      if (fond.img) {
        fond.img = null;
        fond.cle = '';
        renderBackground();
      }
      majLegendeAltitudes();
      return;
    }
    fond.minuteur = setTimeout(() => rendreFond().catch((e) => log('Fond de carte : ' + e.message + '.', 'error')), 200);
  }
  /** Carte importée décodée en mémoire (2 au plus). */
  async function carteEnMemoire(id) {
    if (fond.cartes.has(id)) return fond.cartes.get(id);
    const c = await MBV.Terrain.Stock.chargerCarte(id);
    if (!c) return null;
    const bmp = await createImageBitmap(new Blob([c.octets], { type: c.type }));
    const cv = document.createElement('canvas');
    cv.width = bmp.width;
    cv.height = bmp.height;
    const cx = cv.getContext('2d');
    cx.drawImage(bmp, 0, 0);
    const m = { emprise: c.emprise, largeur: bmp.width, hauteur: bmp.height, pixels: cx.getImageData(0, 0, bmp.width, bmp.height).data, nom: c.nom };
    if (fond.cartes.size >= 2) fond.cartes.delete(fond.cartes.keys().next().value);
    fond.cartes.set(id, m);
    return m;
  }
  /** Paquet de carte vectorielle (OSM) lu en mémoire (2 au plus). */
  async function paquetEnMemoire(id) {
    if (fond.paquets.has(id)) return fond.paquets.get(id);
    const c = await MBV.Terrain.Stock.chargerVecteurs(id);
    if (!c) return null;
    const p = await MBV.Carte.ouvrirPaquet(c.octets, c.nom);
    if (fond.paquets.size >= 2) fond.paquets.delete(fond.paquets.keys().next().value);
    fond.paquets.set(id, p);
    return p;
  }
  /** Légende des altitudes (coin bas gauche du canevas) : dégradé de la palette et graduations de la vue. */
  function majLegendeAltitudes() {
    const box = $('#fond-legende');
    if (!box) return;
    const l = fondActif() && fond.img ? fond.legende : null;
    box.hidden = !l;
    if (!l) return poser(box, '');
    const f = S.topo.settings.fond || {};
    const deg = `linear-gradient(to top, ${l.arrets.map((a) => `${a.couleur} ${fmt(a.t * 100, 1).replace(',', '.')}%`).join(', ')})`;
    poser(box, html`<div class="fl-titre">Altitudes (m)</div><div class="fl-corps"><div class="fl-barre" style="background:${deg}"></div><div class="fl-grad">${l.graduations.map((g) => html`<span style="bottom:${(g.t * 100).toFixed(1)}%">${fmt(g.z, 0)}</span>`)}</div></div><div class="fl-pied">${(f.palette ? MBV.Carte.PALETTE_LIBELLE[f.palette].replace(/ \(.*\)$/, '') : 'Hypsométrique')} · ${fmt(l.zMin, 0)} à ${fmt(l.zMax, 0)} m</div>`);
  }
  /** Texte d'état du fond : message éventuel, puis équidistance des courbes de niveau tracées. */
  function fondEtatTexte() {
    const c = fond.courbes;
    const t = c && c.n ? `Courbes de niveau : équidistance ${c.equidistance} m${c.auto ? ' (automatique)' : ''}, maîtresses cotées tous les ${c.equidistance * MBV.Carte.MAITRESSE} m ; altitudes de ${fmt(c.zMin, 0)} à ${fmt(c.zMax, 0)} m dans la zone.` : '';
    return [fond.message, t].filter(Boolean).join(' ');
  }
  async function rendreFond() {
    if (!fondActif()) return;
    const f = S.topo.settings.fond;
    const v = visibleWorld();
    const mx = (v.x1 - v.x0) * 0.15;
    const my = (v.y1 - v.y0) * 0.15;
    const x0 = v.x0 - mx;
    const x1 = v.x1 + mx;
    const y0 = Math.max(HORIZON_Y, v.y0 - my);
    const y1 = v.y1 + my;
    if (!(y1 > y0 + 1) || !(x1 > x0 + 1)) return;
    const W = Math.max(32, Math.min(1200, Math.round(v.w * 0.75)));
    const H = Math.max(16, Math.min(1200, Math.round((W * (y1 - y0)) / (x1 - x0))));
    const geoDe = (i, j) => M.geoDuPlan(x0 + ((i + 0.5) * (x1 - x0)) / W, y0 + ((j + 0.5) * (y1 - y0)) / H);
    const T = MBV.Terrain;
    // Relief ombré et / ou courbes de niveau : tuiles des cases visibles (9 au plus, sinon zoomer)
    let altitudes = (!!f.relief || !!f.courbes) && !!T && T.Stock.disponible();
    fond.message = '';
    if (altitudes) {
      const a = geoDe(0, 0);
      const b = geoDe(W - 1, H - 1);
      const nCases = (Math.floor(a.lat) - Math.floor(b.lat) + 1) * (Math.floor(b.lon) - Math.floor(a.lon) + 1);
      if (nCases > 9) {
        altitudes = false;
        fond.points = [];
        fond.message = `Zone trop vaste pour ${f.relief ? 'le relief ombré' : 'les courbes de niveau'} : zoomez (9 cases de 1° au plus).`;
      } else {
        const pts = [];
        for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) pts.push(geoDe(((W - 1) * i) / 8, ((H - 1) * j) / 8));
        fond.points = pts;
        await terrainPreparer(true);
      }
    } else fond.points = [];
    const carte = f.carte ? await carteEnMemoire(f.carte) : null;
    if (f.carte && !carte) fond.message = 'Carte de fond introuvable sur ce poste (importée sur un autre poste ?).';
    let paquet = null;
    if (f.vecteurs) {
      try {
        paquet = await paquetEnMemoire(f.vecteurs);
      } catch (e) {
        fond.message = e.message + '.';
      }
      if (!paquet && !fond.message) fond.message = 'Paquet de carte introuvable sur ce poste (importé sur un autre poste ?).';
    }
    const relief = altitudes && !!f.relief;
    const courbes = altitudes && !!f.courbes;
    const st = S.topo.settings;
    const cle = [x0, x1, y0, y1, W, H, !!relief, relief ? `${f.palette || ''}/${f.ombrage === undefined ? '' : f.ombrage}` : '', courbes ? f.courbes : '', courbes ? currentTheme() : '', f.carte || '', paquet ? f.vecteurs : '', st.refLat, st.refLon, st.scaleKm, T ? T.magasin.version : 0].join('|');
    if (cle === fond.cle) return;
    fond.courbes = null;
    fond.legende = null;
    const r = relief || courbes || carte || !paquet ? MBV.Carte.rendre({ largeur: W, hauteur: H, geoDe, metresParPixel: ((x1 - x0) / W) * kmPerPx() * 1000, altitude: altitudes ? (la, lo) => T.altitude(la, lo) : null, relief, garderAltitudes: courbes, carte, palette: f.palette, exageration: f.ombrage === undefined ? MBV.Carte.OMBRAGE_DEFAUT : f.ombrage }) : { couverts: 0 };
    // Courbes de niveau et paquet vectoriel : dessinés plus finement que le relief (2 fois au plus), par-dessus
    const kv = paquet || courbes ? Math.max(1, Math.min(2, 2400 / W)) : 1;
    const W2 = Math.round(W * kv);
    const H2 = Math.round(H * kv);
    const cv = document.createElement('canvas');
    cv.width = W2;
    cv.height = H2;
    const cx = cv.getContext('2d');
    if (r.couverts) {
      if (kv === 1) cx.putImageData(new ImageData(r.pixels, W, H), 0, 0);
      else {
        const tmp = document.createElement('canvas');
        tmp.width = W;
        tmp.height = H;
        tmp.getContext('2d').putImageData(new ImageData(r.pixels, W, H), 0, 0);
        cx.drawImage(tmp, 0, 0, W2, H2);
      }
    }
    // Légende des altitudes du relief ombré (couleurs de la palette sur la plage de la vue)
    if (relief && r.plage && !carte) fond.legende = MBV.Carte.legende(f.palette, r.plage);
    let nCourbes = 0;
    if (courbes && r.altitudes) {
      const A = r.altitudes;
      const C = MBV.Carte.courbesNiveau(A.z, A.nx, A.ny, f.courbes === true ? 'auto' : f.courbes);
      if (C.niveaux.length) {
        // Sur le relief ombré ou un fond clair : brun ; seules sur le fond sombre : sable clair
        const clair = !!r.couverts || currentTheme() === 'light';
        const d = MBV.Carte.dessinerCourbes(cx, C, { versPixel: (gx, gy) => ({ x: (gx - 0.5) * kv, y: (gy - 0.5) * kv }), couleur: clair ? '#5a3712' : '#e2c792', halo: clair ? 'rgba(255,255,255,0.8)' : 'rgba(8,14,28,0.85)' });
        nCourbes = d.courbes;
      }
      if (C.equidistance) fond.courbes = { equidistance: C.equidistance, zMin: C.zMin, zMax: C.zMax, n: nCourbes, auto: f.courbes === true };
    }
    let nVect = 0;
    if (paquet) {
      const a = M.geoDuPlan(x0, y0);
      const b = M.geoDuPlan(x1, y1);
      const c = M.geoDuPlan(x0, y1);
      const d = M.geoDuPlan(x1, y0);
      const n = MBV.Carte.dessinerVecteurs(cx, paquet, {
        largeur: W2,
        hauteur: H2,
        versPixel: (la, lo) => {
          const p = M.planDe(la, lo);
          return { x: ((p.x - x0) / (x1 - x0)) * W2, y: ((p.y - y0) / (y1 - y0)) * H2 };
        },
        metresParPixel: (kmPerPx() * 1000) / S.view.k,
        vue: { nord: a.lat, sud: b.lat, ouest: Math.min(a.lon, c.lon), est: Math.max(b.lon, d.lon) },
        fondClair: !r.couverts,
        echelle: W2 / ((x1 - x0) * S.view.k),
      });
      nVect = n.lignes + n.surfaces + n.lieux;
      if (!nVect && !fond.message) fond.message = 'Le paquet de carte ne couvre pas la zone visible (ou rien à cette échelle).';
    }
    fond.cle = cle;
    fond.img = r.couverts || nVect || nCourbes ? { href: cv.toDataURL('image/png'), x: x0, y: y0, w: x1 - x0, h: y1 - y0, couverts: r.couverts + nVect + nCourbes } : null;
    if (!r.couverts && !nVect && !nCourbes && !fond.message) fond.message = fond.courbes ? 'Courbes de niveau : aucune courbe dans la zone visible (terrain plat ?).' : altitudes ? 'Aucune altitude importée dans la zone visible.' : 'La carte importée est hors de la zone visible.';
    majAttribution();
    majLegendeAltitudes();
    renderBackground();
    const m = $('#fond-etat');
    if (m) m.textContent = fondEtatTexte();
  }

  /* ------------------------------------------------------------------
   * Fond OpenStreetMap EN LIGNE : désactivé par défaut, réglage de ce poste
   * (jamais enregistré dans le projet), absent pendant un examen. Tuiles
   * affichées à la demande, 2 requêtes à la fois au plus, sans téléchargement
   * préalable ni mise en cache par l'application (politique d'usage OSM).
   * ------------------------------------------------------------------ */
  const OSM_CLE = 'mbv-osm-en-ligne';
  const OSM_URL_CLE = 'mbv-osm-url';
  const tuiles = { g: null, el: new Map(), file: [], enCours: 0, minuteur: 0, message: '', erreurs: 0 };
  function osmUrl() {
    try {
      return MBV.Carte.controlerUrlTuiles(lsGetE(OSM_URL_CLE) || MBV.Carte.URL_TUILES_OSM);
    } catch (e) {
      return MBV.Carte.URL_TUILES_OSM;
    }
  }
  const osmActif = () => !!MBV.Carte && lsGetE(OSM_CLE) === '1' && !S.examActive;
  function planifierTuiles() {
    clearTimeout(tuiles.minuteur);
    if (!osmActif()) return viderTuiles();
    tuiles.minuteur = setTimeout(majTuiles, 250);
  }
  function viderTuiles() {
    for (const t of tuiles.el.values()) t.abandon = true;
    tuiles.el.clear();
    tuiles.file = [];
    tuiles.enCours = 0;
    tuiles.message = '';
    if (tuiles.g) tuiles.g.remove();
    tuiles.g = null;
    majAttribution();
  }
  function retirerTuile(k, t) {
    if (t.charge === 'en-cours') tuiles.enCours--;
    t.abandon = true;
    t.node.remove();
    tuiles.el.delete(k);
  }
  function majTuiles() {
    if (!osmActif()) return viderTuiles();
    const C = MBV.Carte;
    const v = visibleWorld();
    const y0 = Math.max(HORIZON_Y, v.y0);
    tuiles.message = '';
    let liste = [];
    if (v.y1 > y0 + 1) {
      const a = M.geoDuPlan(v.x0, y0);
      const b = M.geoDuPlan(v.x1, v.y1);
      const e = { nord: Math.min(85, a.lat), sud: Math.max(-85, b.lat), ouest: Math.max(-180, Math.min(a.lon, M.geoDuPlan(v.x0, v.y1).lon)), est: Math.min(180, Math.max(b.lon, M.geoDuPlan(v.x1, y0).lon)) };
      const z = C.zoomPour((kmPerPx() * 1000) / S.view.k, (e.nord + e.sud) / 2);
      liste = e.nord > e.sud && e.est > e.ouest ? C.tuilesDe(e, z) : [];
      if (!liste) {
        liste = [];
        tuiles.message = 'Zone trop vaste pour le fond en ligne : zoomez.';
      }
    }
    const voulues = new Set(liste.map((t) => `${t.z}/${t.x}/${t.y}`));
    for (const [k, t] of [...tuiles.el]) if (!voulues.has(k)) retirerTuile(k, t);
    if (!tuiles.g) tuiles.g = el('g', { id: 'fond-osm', style: 'pointer-events:none' });
    const modele = osmUrl();
    for (const t of liste) {
      const k = `${t.z}/${t.x}/${t.y}`;
      if (tuiles.el.has(k)) continue;
      const nw = C.coinTuile(t.x, t.y, t.z);
      const se = C.coinTuile(t.x + 1, t.y + 1, t.z);
      const p1 = M.planDe(nw.lat, nw.lon);
      const p2 = M.planDe(se.lat, se.lon);
      const o = { node: el('image', { class: 'tuile-osm', 'data-tuile': k, x: p1.x, y: p1.y, width: Math.max(0.01, p2.x - p1.x), height: Math.max(0.01, p2.y - p1.y), preserveAspectRatio: 'none' }, tuiles.g), url: C.urlTuile(modele, t.z, t.x, t.y), charge: 'attente' };
      tuiles.el.set(k, o);
      tuiles.file.push(o);
    }
    tuiles.file = tuiles.file.filter((t) => !t.abandon);
    if (tuiles.g.firstChild && tuiles.g.parentNode !== L.bg) renderBackground();
    lancerTuiles();
    majAttribution();
    const m = $('#osm-etat');
    if (m) m.textContent = tuiles.message;
  }
  /** Lance les tuiles en attente, PARALLELE_TUILES à la fois au plus. */
  function lancerTuiles() {
    while (tuiles.enCours < MBV.Carte.PARALLELE_TUILES && tuiles.file.length) {
      const t = tuiles.file.shift();
      if (t.abandon) continue;
      t.charge = 'en-cours';
      tuiles.enCours++;
      const fin = (ok) => {
        if (t.abandon || t.charge !== 'en-cours') return;
        t.charge = ok ? 'ok' : 'erreur';
        if (!ok) tuiles.erreurs++;
        tuiles.enCours--;
        lancerTuiles();
      };
      t.node.addEventListener('load', () => fin(true), { once: true });
      t.node.addEventListener('error', () => fin(false), { once: true });
      t.node.setAttribute('href', t.url);
    }
  }
  /** Mention de la source sous la carte (paquet OSM affiché ou fond en ligne). */
  function majAttribution() {
    const d = $('#carte-attribution');
    if (!d) return;
    const f = S.topo.settings.fond || {};
    const textes = [];
    const p = f.vecteurs && fond.img && fondActif() ? fond.paquets.get(f.vecteurs) : null;
    if (p) textes.push(`Carte « ${p.nom} » : ${p.attribution}${p.dateDonnees ? ', données du ' + p.dateDonnees.slice(0, 10).split('-').reverse().join('/') : ''}`);
    if (osmActif() && tuiles.el.size) textes.push(`Fond en ligne : ${MBV.Carte.ATTRIBUTION_OSM}${osmUrl() !== MBV.Carte.URL_TUILES_OSM ? ' (' + osmUrl().replace(/^https?:\/\/([^/]+).*$/, '$1') + ')' : ''}`);
    d.textContent = textes.join(' · ');
    d.hidden = !textes.length;
  }

  function nodeSubLabel(n) {
    const p = n.props;
    switch (n.type) {
      case 'tower':
        return `${fmt(p.heightM, 0)} m · alt. ${fmt(groundOf(n), 0)} m`;
      case 'building':
        return `R+${p.floors} · ${fmt(siteHeightM(n), 0)} m`;
      case 'obstacle':
        return `${fmt(p.heightM, 0)} m · Ø ${fmt(p.widthKm, 1)} km`;
      case 'odu':
        return `${RP.getFhBand(p.band).id} GHz · ${fmt(p.txPowerDbm, 0)} dBm${p.radioId ? ' · ' + String(p.radioId).replace(/^.*\//, '') : ''}`;
      case 'fullOutdoor':
        return `${RP.getFhBand(p.band).id} GHz · ${fmt(p.diameterM, 1)} m`;
      case 'antenna':
        return p.catalogueId ? `${String(p.catalogueId).replace(/@.*$/, '').replace(/^.*\//, '')} · ${p.polarization} · ${fmt(heightOf(n), 0)} m` : `Ø ${fmt(p.diameterM, 1)} m · ${p.polarization} · ${fmt(heightOf(n), 0)} m`;
      case 'idu':
        return `${p.acm ? 'ACM' : 'Fixe'} ${p.maxMod}${p.xpic ? ' · XPIC' : ''}`;
      case 'blrBts':
        return `${p.band} GHz · ${p.sectorDeg}° · az ${fmt(p.azimuthDeg, 0)}°`;
      case 'blrCpe':
        return `${p.install === 'indoor' ? 'Indoor' : 'Outdoor'}${num(p.accessVlan) ? ' · VLAN ' + p.accessVlan : ''}`;
      case 'satellite':
        return `${p.orbit} · ${p.band}${p.orbit === 'GEO' ? ' · ' + fmt(p.lonDeg, 1) + '°' : ''}`;
      case 'hub':
        return `Ø ${fmt(p.dishM, 1)} m · ${p.hpaW} W`;
      case 'vsatAntenna':
        return `Ø ${fmt(p.dishM, 2)} m`;
      case 'buc':
        return `${p.powerW} W`;
      case 'lnb':
        return `NF ${fmt(p.nfDb, 1)} dB`;
      case 'vsatModem':
        return `DVB-S2X${num(p.accessVlan) ? ' · VLAN ' + p.accessVlan : ''}`;
      case 'router':
        return (p.mpls ? 'MPLS' : 'IP') + (p.loopback ? ' · ' + p.loopback : '');
      case 'd2dSat': {
        const pr = D2.getProfile(p.profile);
        const g = pr.orbit === 'GEO' ? 'GEO' : d2dMoving(n) ? 'LEO défilant' : `LEO · El ${fmt(num(p.elevationDeg, 50), 0)}°`;
        return `${pr.short} · ${D2.getBand(p.band || pr.band).id} · ${g}`;
      }
      case 'ntnGateway':
        return 'Feeder' + (p.localRain ? ' · pluie locale' : '');
      case 'mobileCore':
        return 'EPC / 5GC' + (p.ntnAgreement === false ? '' : ' · NTN');
      case 'ue':
      case 'iotDevice':
      case 'vehicle': {
        const acc = S.topo.links.filter((l) => (l.medium === 'd2d' || l.medium === 'cell') && (l.a === n.id || l.b === n.id)).find((l) => l.state && l.state.up);
        const via = acc ? (acc.medium === 'd2d' ? '📡 satellite' : '📶 4G terrestre') : 'pas de réseau';
        return via + (p.ip ? ' · ' + p.ip : '');
      }
      case 'switch':
        return [p.erps ? 'ERPS' : '', p.rplOwner ? 'RPL owner' : '', p.l3 ? 'L3' : '', p.vlans && p.vlans !== 'all' ? 'VLAN ' + p.vlans : ''].filter(Boolean).join(' · ') || 'L2';
      default:
        if (isEndpoint(n)) {
          const v = S.engine ? S.engine.endpointVlan(n.id) : num(p.vlan);
          return (p.ip || '') + (v ? ' · VLAN ' + v : '');
        }
        return '';
    }
  }

  function renderNodes() {
    clear(L.nodes);
    const storm = new Set(S.analysis ? S.analysis.stormNodes : []);
    const order = [...S.topo.nodes].sort((a, b) => (isSite(b) ? 1 : 0) - (isSite(a) ? 1 : 0));
    for (const n of order) {
      const sz = sizeOf(n);
      const cls = ['node', 'cat-' + catOf(n)];
      if (S.selection && S.selection.kind === 'node' && S.selection.id === n.id) cls.push('selected');
      if (S.pending && S.pending.id === n.id) cls.push('link-source');
      if (storm.has(n.id)) cls.push('storm');
      const vp = vpos(n);
      const g = el('g', { class: cls.join(' '), 'data-node': n.id, transform: `translate(${vp.x} ${vp.y})` }, L.nodes);
      if (n.type === 'obstacle') {
        const r = Math.max(18, (num(n.props.widthKm, 2) / 2) / kmPerPx());
        el('circle', { class: 'obstacle-shape', r, cx: 0, cy: 0 }, g);
        // Poignée d'emprise (largeur) sur le bord du disque
        const wg = el('g', { class: 'height-handle width-handle', 'data-handle': n.id, 'data-hkind': 'width', transform: `translate(${r + 30} 0)` }, g);
        el('rect', { class: 'hh-bg', x: -22, y: -9, width: 44, height: 18, rx: 9 }, wg);
        el('path', { class: 'hh-arrow', d: 'M-26 -4 L-30 0 L-26 4 M26 -4 L30 0 L26 4' }, wg);
        const wt = el('text', { class: 'hh-text', x: 0, y: 0 }, wg);
        wt.textContent = fmt(num(n.props.widthKm, 2), num(n.props.widthKm, 2) < 1 ? 2 : 1) + ' km';
        el('title', null, wg).textContent = 'Tirer vers la gauche ou la droite pour régler la largeur (emprise) de l’obstacle';
      }
      if (n.type === 'obstacle' || n.type === 'building') {
        // Jauge et poignée de hauteur (obstacle : mètres ; immeuble : nombre d'étages)
        const bld = n.type === 'building';
        const val = bld ? num(n.props.floors, 8) : num(n.props.heightM, 60);
        const base = -sz / 2;
        const top = base - 6 - (bld ? val * FLOOR_PX : val * OBST_PX_PER_M);
        el('line', { class: 'tower-mast obstacle-mast', x1: 0, y1: base, x2: 0, y2: top }, g);
        const hg = el('g', { class: 'height-handle', 'data-handle': n.id, 'data-hkind': bld ? 'floors' : 'obst', transform: `translate(0 ${top})` }, g);
        el('rect', { class: 'hh-bg', x: -19, y: -9, width: 38, height: 18, rx: 9 }, hg);
        el('path', { class: 'hh-arrow', d: 'M-4 -12 L0 -16 L4 -12 M-4 12 L0 16 L4 12' }, hg);
        const ht = el('text', { class: 'hh-text', x: 0, y: 0 }, hg);
        ht.textContent = bld ? 'R+' + val : fmt(val, 0) + ' m';
        el('title', null, hg).textContent = bld ? 'Tirer vers le haut ou le bas pour régler le nombre d’étages (R+0 à R+60)' : 'Tirer vers le haut ou le bas pour régler la hauteur de l’obstacle (5 à 400 m)';
      }
      if (n.type === 'blrBts') {
        const R = 130;
        const az = num(n.props.azimuthDeg, 0);
        // Antenne active : zone balayée par les faisceaux du panneau (± 60°)
        const actif = !!antenneCfg(n);
        const half = actif ? 60 : num(n.props.sectorDeg, 90) / 2;
        const p1 = polar(R, az - half);
        const p2 = polar(R, az + half);
        el('path', { class: actif ? 'sector-wedge panneau-actif' : 'sector-wedge', d: `M0 0 L${p1.x} ${p1.y} A${R} ${R} 0 0 1 ${p2.x} ${p2.y} Z` }, g);
      }
      if (n.type === 'tower') {
        // Mât gradué + poignée de réglage de la hauteur (à tirer à la souris)
        const hM = num(n.props.heightM, 40);
        const base = -sz / 2;
        const top = base - 6 - hM * MAST_PX_PER_M;
        el('line', { class: 'tower-mast', x1: 0, y1: base, x2: 0, y2: top }, g);
        for (let m = 10; m < hM; m += 10) {
          const yy = base - 6 - m * MAST_PX_PER_M;
          el('line', { class: 'mast-tick', x1: m % 50 === 0 ? -5 : -3, y1: yy, x2: m % 50 === 0 ? 5 : 3, y2: yy }, g);
        }
        const hg = el('g', { class: 'height-handle', 'data-handle': n.id, transform: `translate(0 ${top})` }, g);
        el('rect', { class: 'hh-bg', x: -19, y: -9, width: 38, height: 18, rx: 9 }, hg);
        el('path', { class: 'hh-arrow', d: 'M-4 -12 L0 -16 L4 -12 M-4 12 L0 16 L4 12' }, hg);
        const ht = el('text', { class: 'hh-text', x: 0, y: 0 }, hg);
        ht.textContent = fmt(hM, 0) + ' m';
        const htt = el('title', null, hg);
        htt.textContent = `Tirer vers le haut ou le bas pour régler la hauteur du pylône (${TOWER_MIN_M} à ${TOWER_MAX_M} m)`;
      }
      el('rect', { class: 'node-bg', x: -sz / 2, y: -sz / 2, width: sz, height: sz, rx: n.type === 'satellite' || n.type === 'd2dSat' ? sz / 2 : 9 }, g);
      const ic = sz * 0.64;
      const ico = el('use', { class: 'node-icon', href: '#' + iconId(n), x: -ic / 2, y: -ic / 2, width: ic, height: ic }, g);
      const aim = aimTransform(n);
      if (aim) ico.setAttribute('transform', aim);
      const t = el('text', { class: 'node-label', x: 0, y: sz / 2 + 13 }, g);
      t.textContent = n.name;
      const sub = nodeSubLabel(n);
      if (sub) {
        const s2 = el('text', { class: 'node-sub', x: 0, y: sz / 2 + 25 }, g);
        s2.textContent = sub;
      }
      if (faultOf(n) && !isHidden(n)) {
        const t = el('text', { class: 'fault-mark', x: -sz / 2 + 2, y: -sz / 2 + 6 }, g);
        t.textContent = '⚠';
      }
      if (failed(n)) {
        el('circle', { class: 'node-badge-bg', cx: sz / 2 - 2, cy: -sz / 2 + 2, r: 8, fill: '#ef4444' }, g);
        const b = el('text', { class: 'node-badge', x: sz / 2 - 2, y: -sz / 2 + 5.5, 'text-anchor': 'middle', fill: '#fff' }, g);
        b.textContent = '✕';
      }
      const ttl = el('title', null, g);
      ttl.textContent = `${n.name} (${CATALOG[n.type] ? CATALOG[n.type].label : n.type})`;
    }
  }
  /** Icône d'un équipement (un obstacle prend l'icône de sa nature : relief, bâtiment, forêt). */
  function iconId(n) {
    if (n.type === 'obstacle') return n.props.kind === 'forest' ? 'ico-forest' : n.props.kind === 'building' ? 'ico-building' : 'ico-obstacle';
    return 'ico-' + n.type;
  }
  function polar(r, azDeg) {
    const a = U.deg2rad(azDeg);
    return { x: r * Math.sin(a), y: -r * Math.cos(a) };
  }

  function renderLinks() {
    clear(L.links);
    clear(L.beams);
    clear(L.overlay);
    // Trajets des terminaux mobiles
    for (const n of S.topo.nodes.filter(onRoute)) {
      const e = routeEnd(n);
      el('line', { class: 'route-line', x1: n.x, y1: n.y, x2: e.x, y2: e.y }, L.links);
      el('circle', { class: 'route-end', cx: e.x, cy: e.y, r: 4 }, L.links);
      el('circle', { class: 'route-end', cx: n.x, cy: n.y, r: 4 }, L.links);
      const t = el('text', { class: 'route-label', x: e.x, y: e.y - 8 }, L.links);
      t.textContent = `arrivée · ${fmt(num(n.props.routeKm, 0), 0)} km`;
    }
    // Lignes de fixation équipement → site
    for (const n of S.topo.nodes) {
      const s = siteOf(n);
      if (s) el('line', { class: 'mount-line', x1: s.x, y1: s.y, x2: n.x, y2: n.y }, L.links);
    }
    renderFaisceaux();
    const blocked = new Set(S.analysis ? S.analysis.blockedLinks : []);
    for (const l of S.topo.links) {
      const na = nodeById(l.a);
      const nb = nodeById(l.b);
      if (!na || !nb) continue;
      const a = vpos(na);
      const b = vpos(nb);
      const st = l.state || {};
      const cls = ['link', 'link-' + l.medium];
      if (RADIO_MEDIA.includes(l.medium)) cls.push('st-' + (st.status || 'down'));
      if (st.cut) cls.push('cut');
      if (st.standby) cls.push('standby');
      if (blocked.has(l.id)) cls.push('blocked');
      if (l.props && l.props.backup) cls.push('backup');
      if (S.selection && S.selection.kind === 'link' && S.selection.id === l.id) cls.push('selected');
      if (!RADIO_MEDIA.includes(l.medium) && st.up === false && !st.cut) cls.push('cut');
      const g = el('g', { class: cls.join(' '), 'data-link': l.id }, L.links);
      el('line', { class: 'link-hit', x1: a.x, y1: a.y, x2: b.x, y2: b.y }, g);
      el('line', { class: 'link-line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }, g);
      const ttl = el('title', null, g);
      ttl.textContent = `${linkName(l)} — ${MEDIUM_LABEL[l.medium] || l.medium}`;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (RADIO_MEDIA.includes(l.medium)) {
        if (st.up && !st.cut) el('line', { class: 'beam st-' + st.status, x1: a.x, y1: a.y, x2: b.x, y2: b.y }, L.beams);
        if (st.label) {
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const off = 11;
          const lx = mx + Math.sin(ang) * off * -1;
          const ly = my + Math.cos(ang) * off;
          const t = el('text', { class: 'link-label st-' + (st.status || 'down'), x: lx, y: ly }, L.overlay);
          t.textContent = S.mode === 'weather' && st.up && rain() > 0 ? st.label + weatherSuffix(st) : st.label;
        }
      } else if (l.props && l.props.backup) {
        const t = el('text', { class: 'link-label', x: mx, y: my - 7 }, L.overlay);
        t.textContent = 'SECOURS';
      }
      if (faultOf(l) && !isHidden(l)) {
        const t = el('text', { class: 'fault-mark', x: mx, y: my - 9 }, L.overlay);
        t.textContent = '⚠';
      }
      if (st.cut || (st.up === false && !RADIO_MEDIA.includes(l.medium))) {
        el('line', { class: 'cut-mark', x1: mx - 6, y1: my - 6, x2: mx + 6, y2: my + 6 }, L.overlay);
        el('line', { class: 'cut-mark', x1: mx + 6, y1: my - 6, x2: mx - 6, y2: my + 6 }, L.overlay);
      } else if (blocked.has(l.id)) {
        el('circle', { class: 'blocked-mark', cx: mx, cy: my, r: 11 }, L.overlay);
        const t = el('text', { class: 'blocked-text', x: mx, y: my }, L.overlay);
        t.textContent = 'RPL';
      }
    }
    renderD2dFootprints();
    // Chemin du flux sélectionné
    if (S.selectedFlow && S.analysis) {
      const f = S.analysis.flows.find((x) => x.id === S.selectedFlow);
      if (f && f.path) {
        const pts = f.path.nodes.map((id) => nodeById(id)).filter(Boolean).map((n) => n.x + ',' + n.y).join(' ');
        el('polyline', { class: 'flow-path', points: pts, stroke: vlanColor(f.vlan || 1) }, L.links);
      }
    }
    // Lien en cours de création
    if (S.pending && S.pointer) {
      el('line', { class: 'temp-link', x1: S.pending.x, y1: S.pending.y, x2: S.pointer.x, y2: S.pointer.y }, L.overlay);
    }
  }
  /**
   * Faisceaux des antennes actives (Massive MIMO) : un pétale par terminal servi, de l'ouverture à 3 dB, coloré
   * par groupe MU-MIMO (gris : un terminal à la fois). Projet tel que conçu (MOT.faisceauxActifs).
   */
  function renderFaisceaux() {
    for (const f of MOT.faisceauxActifs()) {
      const a = vpos(f.station);
      const b = vpos(f.terminal);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const R = Math.hypot(dx, dy) * 1.08;
      if (R < 4) continue;
      const az = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const w = f.ouvertureDeg / 2;
      const p1 = polar(R, az - w);
      const p2 = polar(R, az + w);
      const g = f.groupe === null ? 'gx' : 'g' + (f.groupe % 4);
      const path = el('path', { class: `mimo-faisceau ${g}`, d: `M${a.x} ${a.y} L${(a.x + p1.x).toFixed(1)} ${(a.y + p1.y).toFixed(1)} A${R.toFixed(1)} ${R.toFixed(1)} 0 0 1 ${(a.x + p2.x).toFixed(1)} ${(a.y + p2.y).toFixed(1)} Z` }, L.beams);
      el('title', null, path).textContent = `Faisceau ${f.station.name} → ${f.terminal.name} · ${fmt(f.gainDbi, 1)} dBi · ouverture ${fmt(f.ouvertureDeg, 1)}° · ${f.groupe === null ? 'un terminal à la fois' : `groupe MU-MIMO ${f.groupe + 1} / ${f.groupes}`}`;
    }
  }
  /** Empreinte au sol du faisceau d'un satellite D2D (cône vers les terminaux servis). */
  function renderD2dFootprints() {
    for (const sat of S.topo.nodes.filter((n) => n.type === 'd2dSat')) {
      const ls = S.topo.links.filter((l) => l.medium === 'd2d' && (l.a === sat.id || l.b === sat.id) && l.state && l.state.result);
      if (!ls.length) continue;
      const terms = ls.map((l) => nodeById(l.a === sat.id ? l.b : l.a)).filter(Boolean);
      const r0 = ls[0].state.result;
      if (!r0.geometry.visible) continue;
      const cx = terms.reduce((a, t) => a + anchorOf(t).x, 0) / terms.length;
      const gy = Math.max(...terms.map((t) => anchorOf(t).y)) + 40;
      const wKm = Math.min(r0.sat.footprintKm, r0.profile.beamDiameterKm * 3);
      const half = U.clamp(wKm / kmPerPx() / 2, 60, 2400);
      const sp = vpos(sat);
      const g = el('g', { class: 'd2d-footprint' }, L.beams);
      el('path', { class: 'fp-cone', d: `M${sp.x - 6} ${sp.y + 12} L${cx - half} ${gy} L${cx + half} ${gy} L${sp.x + 6} ${sp.y + 12} Z` }, g);
      el('line', { class: 'fp-ground', x1: cx - half, y1: gy, x2: cx + half, y2: gy }, g);
      const t = el('text', { class: 'fp-label', x: cx, y: gy + 14 }, g);
      t.textContent = `Empreinte du faisceau ≈ ${fmt(r0.sat.footprintKm, 0)} km${half >= 2400 ? ' (dépasse le plan)' : ''}`;
    }
  }
  function weatherSuffix(st) {
    if (st.kind === 'fh') return ` · pluie −${fmt(Math.max(st.budgets.ab.rain, st.budgets.ba.rain), 1)} dB`;
    if (st.kind === 'blr') return ` · pluie −${fmt(st.budgets.dl.rain, 1)} dB`;
    if (st.kind === 'vsat' && st.result) return ` · pluie −${fmt(st.result.rain.remoteDown, 1)}/${fmt(st.result.rain.remoteUp, 1)} dB`;
    return '';
  }

  function render() {
    S.compteurs.rendus++;
    document.body.classList.toggle('has-moving-sat', hasMovingSat());
    applyView();
    renderLinks();
    renderNodes();
    $('#canvas-hint').classList.toggle('hidden', S.topo.nodes.length > 0);
  }
  function scheduleRender() {
    if (S.renderQueued) return;
    S.renderQueued = true;
    requestAnimationFrame(() => {
      S.renderQueued = false;
      render();
    });
  }

  /* --- Paquets animés --- */
  function vlanColor(v) {
    if (!v) return '#e2e8f0';
    const h = (num(v) * 137.508) % 360;
    return `hsl(${h}, 80%, 62%)`;
  }
  function flowPolyline(f) {
    if (S.flowPolylines.has(f.id)) return S.flowPolylines.get(f.id);
    const pts = f.path.nodes.map((id) => nodeById(id)).filter(Boolean).map((n) => vpos(n));
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segs.push({ a: pts[i], b: pts[i + 1], len, start: total, hdr: f.headers[i] });
      total += len;
    }
    const poly = { segs, total };
    S.flowPolylines.set(f.id, poly);
    return poly;
  }
  let lastTs = 0;
  function animLoop(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    clear(L.packets);
    if (S.sim.playing) {
      S.sim.t += dt * S.sim.speed;
      updateClockUi();
      if (ts - S.sim.lastRecompute > 250) {
        S.sim.lastRecompute = ts;
        if (hasMovingSat()) changer('temps', { keepInspector: true });
      }
    }
    if (S.anim && S.analysis && !document.hidden) {
      const speed = 170;
      for (const f of S.analysis.flows) {
        if (!(f.status === 'ok' || f.status === 'congested') || !f.path || f.path.nodes.length < 2) continue;
        const last = S.lastSpawn.get(f.id) || 0;
        const interval = f.cls === 'voice' ? 450 : f.cls === 'video' ? 600 : 800;
        if (ts - last > interval) {
          S.packets.push({ flow: f.id, d: 0 });
          S.lastSpawn.set(f.id, ts);
        }
      }
      const alive = [];
      for (const p of S.packets) {
        const f = S.analysis.flows.find((x) => x.id === p.flow);
        if (!f || !f.path) continue;
        const poly = flowPolyline(f);
        p.d += speed * dt;
        if (p.d > poly.total) continue;
        alive.push(p);
        const seg = poly.segs.find((s) => p.d >= s.start && p.d <= s.start + s.len) || poly.segs[poly.segs.length - 1];
        if (!seg) continue;
        const t = seg.len ? (p.d - seg.start) / seg.len : 0;
        const x = seg.a.x + (seg.b.x - seg.a.x) * t;
        const y = seg.a.y + (seg.b.y - seg.a.y) * t;
        const hdr = seg.hdr || {};
        const isMpls = hdr.mpls !== undefined;
        const color = isMpls ? '#f472b6' : vlanColor(hdr.vlan);
        const label = isMpls ? (hdr.mpls ? String(hdr.mpls) : 'M') : hdr.vlan ? String(hdr.vlan) : '';
        const r = label ? Math.max(7, label.length * 3 + 2) : 4.5;
        el('circle', { class: 'packet', cx: x, cy: y, r, fill: color, opacity: f.status === 'congested' ? 0.6 : 1 }, L.packets);
        if (label) {
          const tx = el('text', { class: 'packet-tag', x, y, fill: '#0a0f1c' }, L.packets);
          tx.textContent = label;
        }
      }
      S.packets = alive.slice(-250);
    }
    requestAnimationFrame(animLoop);
  }

  /* ------------------------------------------------------------------
   * 6. INTERACTIONS
   * ------------------------------------------------------------------ */
  function toWorld(evt) {
    const r = svg.getBoundingClientRect();
    return { x: (evt.clientX - r.left - S.view.x) / S.view.k, y: (evt.clientY - r.top - S.view.y) / S.view.k };
  }
  function findSiteAt(p, excludeId) {
    let best = null;
    let bd = 40;
    for (const n of S.topo.nodes) {
      if (n.type !== 'tower' && n.type !== 'building') continue;
      if (n.id === excludeId) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }
  function mountOn(n, site) {
    n.props.siteId = site.id;
    const kids = S.topo.nodes.filter((x) => x.props && x.props.siteId === site.id && x.id !== n.id).length;
    const ang = U.deg2rad(-50 + kids * 48);
    n.x = site.x + 78 * Math.cos(ang);
    n.y = site.y + 78 * Math.sin(ang);
    if (n.y < GROUND_MIN_Y) n.y = GROUND_MIN_Y;
    const hs = siteHeightM(site);
    if (n.props.heightM !== undefined || ['antenna', 'fullOutdoor', 'blrBts', 'blrCpe'].includes(n.type)) {
      n.props.heightM = site.type === 'tower' ? Math.max(5, hs - 2) : hs + 3;
    }
    toast(`« ${n.name} » fixé sur « ${site.name} » (hauteur ${fmt(n.props.heightM || hs, 0)} m).`, 'ok');
  }

  /** Variantes de la boîte à outils : « obstacle:forest » → obstacle de nature forêt. */
  const PALETTE_VARIANTS = {
    'obstacle:hill': { label: 'Relief / Colline', props: { kind: 'hill' } },
    'obstacle:forest': { label: 'Arbres / Forêt', props: { kind: 'forest', heightM: 18, widthKm: 1.5 } },
    'obstacle:building': { label: 'Bâtiment haut', props: { kind: 'building', heightM: 45, widthKm: 0.3 } },
  };
  const paletteLabel = (t) => (PALETTE_VARIANTS[t] ? PALETTE_VARIANTS[t].label : CATALOG[t] ? CATALOG[t].label : t);
  function addNode(paletteType, pos) {
    if (lockedMsg()) return;
    const variant = PALETTE_VARIANTS[paletteType];
    const type = String(paletteType).split(':')[0];
    if (!CATALOG[type]) return;
    pushHistory();
    const n = ensureDefaults({ id: U.uid('n'), type, name: '', x: pos.x, y: pos.y, props: variant ? Object.assign({}, variant.props) : {} });
    if (variant) {
      const base = variant.label.split(' / ').pop();
      let k = 1;
      while (S.topo.nodes.some((x) => x.name === `${base} ${k}`)) k++;
      n.name = `${base} ${k}`;
    }
    if (isEndpoint(n)) n.props.ip = nextIp();
    if (type === 'router' || type === 'mobileCore') n.props.loopback = '10.255.0.' + (S.topo.nodes.filter((x) => x.type === 'router').length + 1);
    clampPos(n);
    S.topo.nodes.push(n);
    if (MOUNTABLE.includes(type)) {
      const site = findSiteAt(pos);
      if (site) mountOn(n, site);
    }
    if (type === 'satellite' || type === 'd2dSat') {
      const r = wrap.getBoundingClientRect();
      if (S.view.y + ORBIT_Y.GEO * S.view.k < 0 || S.view.y + ORBIT_Y.GEO * S.view.k > r.height) toast('Satellite placé sur son orbite (bande spatiale en haut du canevas).', 'info');
    }
    select({ kind: 'node', id: n.id });
    changer('structure');
  }

  function createLink(na, nb) {
    if (lockedMsg()) return;
    if (na.id === nb.id) return;
    if (S.topo.links.some((l) => (l.a === na.id && l.b === nb.id) || (l.a === nb.id && l.b === na.id))) {
      toast('Ces deux équipements sont déjà reliés.', 'warn');
      return;
    }
    const d = decideMedium(na, nb);
    if (d.error) {
      toast(d.error, 'error');
      log('Raccordement refusé : ' + d.error, 'warn');
      return;
    }
    pushHistory();
    const l = { id: U.uid('l'), a: na.id, b: nb.id, medium: d.medium, props: {} };
    if (d.medium === 'fh') l.props.protection = '1+0';
    S.topo.links.push(l);
    log(`Nouveau lien : ${MEDIUM_LABEL[d.medium]} ${na.name} ↔ ${nb.name}.`, 'info');
    select({ kind: 'link', id: l.id });
    changer('structure');
  }

  function deleteNode(id) {
    if (lockedMsg()) return;
    pushHistory();
    S.topo.nodes = S.topo.nodes.filter((n) => n.id !== id);
    S.topo.links = S.topo.links.filter((l) => l.a !== id && l.b !== id);
    S.topo.flows = S.topo.flows.filter((f) => f.src !== id && f.dst !== id);
    for (const n of S.topo.nodes) if (n.props.siteId === id) delete n.props.siteId;
    if (S.selection && S.selection.id === id) S.selection = null;
    changer('structure');
  }
  function deleteLink(id) {
    if (lockedMsg()) return;
    pushHistory();
    S.topo.links = S.topo.links.filter((l) => l.id !== id);
    if (S.selection && S.selection.id === id) S.selection = null;
    changer('structure');
  }
  function deleteSelection() {
    if (!S.selection) return;
    if (S.selection.kind === 'node') deleteNode(S.selection.id);
    else deleteLink(S.selection.id);
  }

  function select(sel) {
    S.selection = sel;
    S.budgetDir = 'ab';
  }

  function setTool(tool) {
    if (S.locked && ['link', 'delete', 'cut', 'flow'].includes(tool)) {
      lockedMsg();
      tool = 'select';
    }
    S.tool = tool;
    S.pending = null;
    if (tool !== 'regle') carteUi.regle = null;
    renderRegle();
    $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    svg.setAttribute('class', 'tool-' + tool);
    const hints = {
      link: 'Outil Lier : cliquez sur un premier équipement puis sur le second.',
      flow: 'Outil Flux : cliquez sur le terminal source puis sur le terminal destination.',
      ping: 'Outil Ping : cliquez sur le terminal source puis sur la destination.',
      cut: 'Outil Panne : cliquez sur un lien pour le couper/rétablir, ou sur un équipement pour simuler une panne.',
      delete: 'Outil Supprimer : cliquez sur un élément pour le supprimer.',
      regle: 'Outil Règle : cliquez sur un premier point puis sur le second (un site cliqué est accroché) : distance, azimut et profil rapide. Échap pour quitter.',
    };
    if (hints[tool]) toast(hints[tool], 'info');
    render();
  }

  function setMode(mode) {
    S.mode = mode;
    document.body.dataset.mode = mode;
    $$('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
      b.setAttribute('aria-checked', b.dataset.mode === mode ? 'true' : 'false');
    });
    const labels = { design: 'Conception RF/IP', weather: 'Météo & Propagation', diag: TEACHER ? 'Diagnostic / Pannes' : 'Dépannage' };
    $('#st-mode').textContent = 'Mode : ' + labels[mode];
    stat('mode_' + mode);
    if (mode !== 'diag' && S.tool === 'cut') setTool('select');
    if (mode === 'diag') log(TEACHER ? 'Mode Diagnostic : outil « Panne » (C), pannes cachées (🎲 barre d’outils, ou encadré « Pannes » de l’inspecteur), voyants et interventions dans l’inspecteur.' : 'Mode Dépannage : sélectionnez un équipement ou un câble pour voir ses voyants et les interventions possibles ; outil « Panne » (C).', 'info');
    if (mode === 'weather') log('Mode Météo & Propagation : réglez la pluie (curseur) ou lancez « Simuler un orage ».', 'info');
    render();
    renderInspector();
  }

  function setRain(v, opts = {}) {
    v = Math.round(U.clamp(num(v), 0, 100));
    S.topo.settings.rainMmH = v;
    $('#rain-slider').value = v;
    $('#rain-value').textContent = v + ' mm/h';
    const d = $('#rain-desc');
    let txt = 'Ciel clair';
    if (v > 0) txt = 'Bruine';
    if (v >= 5) txt = 'Pluie faible';
    if (v >= 15) txt = 'Pluie modérée';
    if (v >= 30) txt = 'Forte pluie';
    if (v >= 60) txt = 'Orage tropical';
    d.textContent = txt;
    d.className = 'rain-desc' + (v >= 60 ? ' storm' : v >= 30 ? ' heavy' : '');
    if (!opts.silent) differer('pluie', { keepInspector: true });
  }

  function toggleStorm() {
    const btn = $('#btn-storm');
    if (S.stormTimer) {
      clearInterval(S.stormTimer);
      S.stormTimer = null;
      btn.classList.remove('running');
      log('Simulation d’orage interrompue.', 'info');
      return;
    }
    btn.classList.add('running');
    log('⛈ Passage d’un orage tropical : 0 → 100 → 0 mm/h en 20 s.', 'info');
    let t = 0;
    S.stormTimer = setInterval(() => {
      t += 0.2;
      const v = t <= 10 ? t * 10 : Math.max(0, 200 - t * 10);
      setRain(v);
      if (t >= 20) {
        clearInterval(S.stormTimer);
        S.stormTimer = null;
        btn.classList.remove('running');
        log('Fin de l’orage.', 'ok');
      }
    }, 200);
  }

  function zoomAt(factor, cx, cy) {
    const k = U.clamp(S.view.k * factor, 0.15, 3);
    const f = k / S.view.k;
    S.view.x = cx - (cx - S.view.x) * f;
    S.view.y = cy - (cy - S.view.y) * f;
    S.view.k = k;
    S.flowPolylines.clear();
    applyView();
    stat('zoom');
  }
  function fitView(fromUser) {
    if (fromUser === true) stat('fit');
    const r = wrap.getBoundingClientRect();
    if (!S.topo.nodes.length) {
      S.view = { x: 40, y: 10, k: 1 };
      return applyView();
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of S.topo.nodes) {
      const ext = n.type === 'obstacle' ? Math.max(30, num(n.props.widthKm, 2) / 2 / kmPerPx()) : 60;
      x0 = Math.min(x0, n.x - ext);
      x1 = Math.max(x1, n.x + ext);
      y0 = Math.min(y0, n.y - (n.type === 'tower' ? Math.max(ext, sizeOf(n) / 2 + 20 + num(n.props.heightM, 40) * MAST_PX_PER_M) : ext));
      y1 = Math.max(y1, n.y + ext);
    }
    y0 = Math.min(y0, S.topo.nodes.some((n) => n.type === 'satellite' || n.type === 'd2dSat') ? 20 : HORIZON_Y - 40);
    const k = U.clamp(Math.min(r.width / (x1 - x0), r.height / (y1 - y0)), 0.15, 1.6);
    S.view.k = k;
    S.view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k;
    S.view.y = (r.height - (y1 - y0) * k) / 2 - y0 * k;
    applyView();
  }

  function initCanvasEvents() {
    let drag = null;
    const stc = $('#st-coords');
    stc.addEventListener('click', changerFormatCoord);
    stc.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        changerFormatCoord();
      }
    });
    svg.addEventListener('pointerdown', (e) => {
      const target = e.target.closest('[data-node],[data-link]');
      const w = toWorld(e);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (err) {
        /* événement synthétique sans pointeur actif */
      }
      if (S.tool === 'regle' && e.button === 0 && !S.armedType) {
        regleClic(w, target);
        return;
      }
      // Poignée de hauteur d'un pylône (outil Sélection)
      const handle = e.target.closest('[data-handle]');
      if (handle && e.button === 0 && S.tool === 'select') {
        const n = nodeById(handle.dataset.handle);
        if (n && !S.locked) {
          pushHistory();
          const hk = handle.dataset.hkind || 'tower';
          const h0 = hk === 'floors' ? num(n.props.floors, 8) : hk === 'width' ? num(n.props.widthKm, 2) : num(n.props.heightM, hk === 'obst' ? 60 : 40);
          drag = { kind: 'height', hk, node: n, sy: e.clientY, wx0: w.x, h0, moved: false };
          select({ kind: 'node', id: n.id });
          svg.classList.add('resizing');
          renderInspector();
          render();
          return;
        }
      }
      if (e.button === 1 || e.button === 2 || (!target && !S.armedType)) {
        if (!target && S.pending && e.button === 0) {
          S.pending = null;
          render();
        }
        if (!target && S.tool === 'select' && e.button === 0) {
          S.selection = null;
          S.selectedFlow = null;
          renderInspector();
          render();
        }
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y };
        svg.classList.add('panning');
        return;
      }
      if (!target && S.armedType) {
        addNode(S.armedType, w);
        disarm();
        return;
      }
      if (target.dataset.node) {
        const n = nodeById(target.dataset.node);
        handleNodeClick(n, e, w, (d) => (drag = d));
      } else if (target.dataset.link) {
        handleLinkClick(linkById(target.dataset.link));
      }
    });
    svg.addEventListener('pointermove', (e) => {
      const w = toWorld(e);
      carteUi.w = w;
      majCoords();
      if (S.tool === 'regle' && carteUi.regle && !carteUi.regle.fixe) {
        carteUi.regle.b = { x: w.x, y: w.y, site: null };
        renderRegle();
      }
      if (S.pending) {
        S.pointer = w;
        scheduleRender();
      }
      if (!drag) return;
      if (drag.kind === 'pan') {
        S.view.x = drag.vx + (e.clientX - drag.sx);
        S.view.y = drag.vy + (e.clientY - drag.sy);
        applyView();
      } else if (drag.kind === 'height') {
        const n = drag.node;
        let changed = false;
        if (drag.hk === 'width') {
          // Déplacement relatif depuis le clic : le disque a un rayon minimal (18 px), une position
          // absolue ferait sauter la largeur d'un obstacle étroit dès le premier mouvement.
          const dr = Math.abs(w.x - n.x) - Math.abs(drag.wx0 - n.x);
          const v = U.clamp(Math.round((drag.h0 + 2 * dr * kmPerPx()) * 20) / 20, 0.05, 20);
          if (v !== num(n.props.widthKm)) {
            n.props.widthKm = v;
            changed = true;
          }
        } else if (drag.hk === 'obst') {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * OBST_PX_PER_M)), 5, 400);
          if (v !== num(n.props.heightM)) {
            n.props.heightM = v;
            changed = true;
          }
        } else if (drag.hk === 'floors') {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * FLOOR_PX)), 0, 60);
          if (v !== num(n.props.floors)) {
            setBuildingFloors(n, v);
            changed = true;
          }
        } else {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * MAST_PX_PER_M)), TOWER_MIN_M, TOWER_MAX_M);
          if (v !== num(n.props.heightM)) {
            setTowerHeight(n, v);
            changed = true;
          }
        }
        if (changed) {
          drag.moved = true;
          differer('position', { keepInspector: true });
        }
      } else if (drag.kind === 'node') {
        const n = drag.node;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
        if (!drag.moved) {
          pushHistory();
          drag.moved = true;
        }
        const nx = w.x - drag.ox;
        const ny = w.y - drag.oy;
        const dx = nx - n.x;
        const dy = ny - n.y;
        n.x = nx;
        n.y = ny;
        clampPos(n);
        if (M.enCoordonnees(n)) {
          // Site en coordonnées réelles : le déplacer change ses coordonnées
          const g = M.geoDuPlan(n.x, n.y);
          n.props.lat = Math.round(g.lat * 1e6) / 1e6;
          n.props.lon = Math.round(g.lon * 1e6) / 1e6;
        }
        if (isSite(n)) {
          for (const c of S.topo.nodes) {
            if (c.props.siteId === n.id) {
              c.x += n.x - (nx - dx);
              c.y += n.y - (ny - dy);
            }
          }
        }
        S.flowPolylines.clear();
        differer('position', { keepInspector: true });
      }
    });
    const end = (e) => {
      if (drag && drag.kind === 'height') {
        if (drag.moved) {
          const p = drag.node.props;
          const msg = { width: `largeur ${fmt(drag.h0, 2)} → ${fmt(num(p.widthKm), 2)} km`, obst: `hauteur ${fmt(drag.h0, 0)} → ${fmt(num(p.heightM), 0)} m`, floors: `R+${drag.h0} → R+${num(p.floors)}`, tower: `hauteur ${fmt(drag.h0, 0)} m → ${fmt(num(p.heightM), 0)} m` }[drag.hk || 'tower'];
          log(`${(CATALOG[drag.node.type] || {}).label || 'Élément'} « ${drag.node.name} » : ${msg}.`, 'info');
          changer('reglage');
        } else S.history.pop(); // simple clic sur la poignée : rien à annuler
      }
      if (drag && drag.kind === 'node' && drag.moved) {
        const n = drag.node;
        if (MOUNTABLE.includes(n.type)) {
          const site = findSiteAt(n, null);
          const cur = siteOf(n);
          if (site && (!cur || cur.id !== site.id)) mountOn(n, site);
          else if (cur && Math.hypot(n.x - cur.x, n.y - cur.y) > 130) {
            delete n.props.siteId;
            toast(`« ${n.name} » détaché de « ${cur.name} ».`, 'info');
          }
        }
        changer('position');
      }
      drag = null;
      svg.classList.remove('panning');
      svg.classList.remove('resizing');
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* déjà relâché */
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false }
    );
    // Glisser-déposer depuis la palette
    svg.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      svg.classList.add('drop-target');
    });
    svg.addEventListener('dragleave', () => svg.classList.remove('drop-target'));
    svg.addEventListener('drop', (e) => {
      e.preventDefault();
      svg.classList.remove('drop-target');
      const type = e.dataTransfer.getData('text/plain');
      if (CATALOG[String(type).split(':')[0]]) addNode(type, toWorld(e));
    });
    window.addEventListener('resize', () => applyView());
  }
  function anchorFromWorld(w) {
    return { x: w.x * kmPerPx(), y: (w.y - HORIZON_Y) * kmPerPx() };
  }

  function handleNodeClick(n, e, w, setDrag) {
    switch (S.tool) {
      case 'select':
        select({ kind: 'node', id: n.id });
        renderInspector();
        render();
        if (!S.locked) setDrag({ kind: 'node', node: n, ox: w.x - n.x, oy: w.y - n.y, sx: e.clientX, sy: e.clientY, moved: false });
        break;
      case 'link':
        if (!S.pending) {
          S.pending = n;
          render();
        } else {
          const a = S.pending;
          S.pending = null;
          createLink(a, n);
          render();
        }
        break;
      case 'flow':
      case 'ping':
        if (!isEndpoint(n)) {
          toast('Choisissez un terminal : BTS/gNodeB, site rural, agence, PC, serveur ou Internet.', 'warn');
          return;
        }
        if (!S.pending) {
          S.pending = n;
          render();
        } else {
          const a = S.pending;
          S.pending = null;
          if (a.id === n.id) return render();
          if (S.tool === 'flow') openFlowDialog(a, n);
          else runPing(a, n);
          render();
        }
        break;
      case 'cut':
        pushHistory();
        n.props.failed = !n.props.failed;
        log(n.props.failed ? `⚠ Panne simulée sur « ${n.name} ».` : `✔ « ${n.name} » réparé.`, n.props.failed ? 'warn' : 'ok');
        changer('pannes');
        break;
      case 'delete':
        deleteNode(n.id);
        break;
      default:
        break;
    }
  }
  function handleLinkClick(l) {
    if (!l) return;
    switch (S.tool) {
      case 'cut':
        pushHistory();
        l.props.cut = !l.props.cut;
        log(l.props.cut ? `✂ Lien « ${linkName(l)} » coupé.` : `✔ Lien « ${linkName(l)} » rétabli.`, l.props.cut ? 'warn' : 'ok');
        changer('pannes');
        break;
      case 'delete':
        deleteLink(l.id);
        break;
      default:
        select({ kind: 'link', id: l.id });
        renderInspector();
        render();
        break;
    }
  }

  function initPalette() {
    $$('.pal-item').forEach((it) => {
      it.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', it.dataset.type);
        e.dataTransfer.effectAllowed = 'copy';
      });
      it.addEventListener('click', () => {
        if (S.armedType === it.dataset.type) return disarm();
        disarm();
        S.armedType = it.dataset.type;
        it.classList.add('armed');
        toast(`Cliquez sur le canevas pour placer : ${paletteLabel(it.dataset.type)}.`, 'info');
      });
    });
    $('#palette-search').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$('.pal-item').forEach((it) => it.classList.toggle('hidden', q && !it.textContent.toLowerCase().includes(q)));
      $$('.pal-group').forEach((g) => {
        if (q) g.open = true;
      });
    });
  }
  function disarm() {
    S.armedType = null;
    $$('.pal-item.armed').forEach((x) => x.classList.remove('armed'));
  }

  function initKeyboard() {
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && S.examActive && MBV.Exam && MBV.Exam.active && MBV.Exam.active()) {
        e.preventDefault();
        MBV.Exam.submitAsk();
        return;
      }
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if ($$('.modal').some((m) => !m.hidden)) {
        if (e.key === 'Escape') closeModals();
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (ctrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return redo();
      }
      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        return saveFile();
      }
      if (ctrl) return;
      switch (e.key) {
        case 'v':
        case 'V':
          setTool('select');
          break;
        case 'l':
        case 'L':
          setTool('link');
          break;
        case 'f':
        case 'F':
          setTool('flow');
          break;
        case 'p':
        case 'P':
          setTool('ping');
          break;
        case 'r':
        case 'R':
          setTool('regle');
          break;
        case 'c':
        case 'C':
          if (S.mode === 'diag') setTool('cut');
          break;
        case 'Delete':
        case 'Backspace':
          deleteSelection();
          break;
        case 'Escape':
          S.pending = null;
          disarm();
          setTool('select');
          break;
        case '+':
        case '=':
          zoomCenter(1.2);
          break;
        case '-':
          zoomCenter(1 / 1.2);
          break;
        case '0':
          fitView(true);
          break;
        default:
          break;
      }
    });
  }
  function zoomCenter(f) {
    const r = wrap.getBoundingClientRect();
    zoomAt(f, r.width / 2, r.height / 2);
  }

  /* ------------------------------------------------------------------
   * 7. INSPECTEUR
   * ------------------------------------------------------------------ */
  const ipaneProps = $('#ipane-props');
  const ipaneBudget = $('#ipane-budget');
  const ipaneProfile = $('#ipane-profile');
  const ipaneNetwork = $('#ipane-network');

  const opt = (arr) => arr.map((v) => (Array.isArray(v) ? v : [v, String(v)]));
  const fhBandOpts = () => RP.FH_BANDS.map((b) => [b.id, b.label]);
  const blrBandOpts = () => RP.BLR_BANDS.map((b) => [b.id, b.label]);
  const fhModOpts = (radio) => {
    // Fiche radio du constructeur : modulations de la fiche au-delà de la table générique (2048QAM, 4096QAM…)
    const o = RP.FH_MODULATIONS.map((m) => [m.id, m.id]);
    const K = MBV.Catalogue;
    if (radio && K) for (const l of Object.values(radio.canaux)) for (const m of l) if (!o.some(([id]) => K.canonMod(id) === K.canonMod(m.id))) o.push([m.id, m.id + ' (fiche radio)']);
    return o;
  };
  /** Fiche radio de l'ODU d'une IDU, ou d'une Full-Outdoor (null si aucune). */
  const ficheRadioDe = (rf) => (rf && rf.props.radioId && MBV.Catalogue && MBV.Catalogue.trouverPour(S.topo, 'radio', rf.props.radioId)) || null;
  /** Champs « Fiche radio » d'une ODU ou d'une Full-Outdoor. */
  function radioFields(n, band) {
    const p = n.props;
    const K = MBV.Catalogue;
    const rs = K && K.magasin ? K.magasin.radios.filter((r) => r.couvre(band.f)).sort((x, y) => x.id.localeCompare(y.id)) : [];
    const r = ficheRadioDe(n);
    const o = [['', 'Générique (seuils et débits du simulateur)']].concat(rs.map((x) => [x.id, `${x.fabricant ? x.fabricant + ' ' : ''}${x.modele}`]));
    if (p.radioId && !rs.some((x) => x.id === p.radioId)) o.push([p.radioId, `${p.radioId} (${!r ? 'absente de ce poste' : !r.couvre(band.f) ? 'hors de la bande' : 'copie du projet'})`]);
    const mods = r ? r.canal(num(p.channelMHz, 28)) : null;
    return [
      { key: 'radioId', label: 'Fiche radio (catalogue constructeur)', kind: 'select', options: o, hint: rs.length || p.radioId ? 'Seuils de réception, puissance d’émission et débit de chaque modulation d’après la fiche du constructeur. La puissance réglée est celle de la modulation maximale.' : 'Aucune fiche radio de ce poste pour cette bande (réglages du projet → Gérer les catalogues…).' },
      ...(r ? [{ kind: 'info', label: 'Fiche radio', value: () => (mods ? `${mods.length} modulations (${mods[0].id} → ${mods[mods.length - 1].id}) · seuil ${mods[0].id} ${fmt(mods[0].seuilDbm, 1)} dBm${Number.isFinite(mods[0].ptxDbm) ? ' · puissance max ' + fmt(mods[0].ptxDbm, 1) + ' dBm' : ''}` : `canal de ${num(p.channelMHz, 28)} MHz absent de la fiche (canaux ${r.largeurs().join(', ')} MHz)`) }] : []),
    ];
  }
  const blrModOpts = () => RP.BLR_MODULATIONS.map((m) => [m.id, m.id]);
  const modcodOpts = () => SP.MODCODS.map((m) => [m.id, m.id]);
  const polOpts = [['V', 'Verticale (V)'], ['H', 'Horizontale (H)'], ['V+H', 'Double V+H (XPIC)']];

  /** Schéma des champs de l'inspecteur selon le type d'équipement. */
  function fieldsFor(n) {
    const F = [];
    const p = n.props;
    const ipFields = () => [
      { key: 'ip', label: 'Adresse IP', kind: 'text', placeholder: '10.0.0.10' },
      { key: 'prefix', label: 'Masque (préfixe /n)', kind: 'number', min: 8, max: 30, step: 1, hint: '/24 = 255.255.255.0' },
      { key: 'gateway', label: 'Passerelle', kind: 'text', placeholder: '10.0.0.1' },
      { key: 'vlan', label: 'VLAN (802.1Q)', kind: 'number', min: 0, max: 4094, step: 1, hint: '0 = non tagué (le VLAN d’accès du CPE / modem s’applique)' },
      { kind: 'info', label: 'VLAN effectif', value: () => (S.engine ? S.engine.endpointVlan(n.id) || 'non tagué' : '—') },
    ];
    switch (n.type) {
      case 'tower':
        F.push(
          { key: 'heightM', label: 'Hauteur du pylône', kind: 'range', min: TOWER_MIN_M, max: TOWER_MAX_M, step: 1, unit: 'm', hint: `Réglable de ${TOWER_MIN_M} à ${TOWER_MAX_M} m (poignée sur le canevas, curseur ou saisie). Les antennes fixées au sommet suivent.` },
          { key: 'coordMode', label: 'Position', kind: 'select', options: [['plan', 'Sur le plan (origine + échelle)'], ['manual', 'Coordonnées réelles (lat. / long.)']], hint: 'Coordonnées réelles : le site est placé sur le plan d’après sa latitude et sa longitude ; entre deux sites ainsi placés, distance et azimut sont géodésiques (WGS 84).' },
          { key: 'lat', label: 'Latitude', kind: 'text', placeholder: '12,3653 ou 12°21\'55" N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'text', placeholder: '−1,5124 ou 1°30\'45" W', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Coordonnées', value: () => geoTxtDms(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du sol', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Équipements fixés', value: () => S.topo.nodes.filter((x) => x.props.siteId === n.id).map((x) => x.name).join(', ') || 'aucun' }
        );
        break;
      case 'building':
        F.push(
          { key: 'floors', label: 'Étages (R+N)', kind: 'range', min: 0, max: 60, step: 1 },
          { key: 'coordMode', label: 'Position', kind: 'select', options: [['plan', 'Sur le plan (origine + échelle)'], ['manual', 'Coordonnées réelles (lat. / long.)']], hint: 'Coordonnées réelles : le site est placé sur le plan d’après sa latitude et sa longitude ; entre deux sites ainsi placés, distance et azimut sont géodésiques (WGS 84).' },
          { key: 'lat', label: 'Latitude', kind: 'text', placeholder: '12,3653 ou 12°21\'55" N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'text', placeholder: '−1,5124 ou 1°30\'45" W', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Coordonnées', value: () => geoTxtDms(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du sol', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Hauteur de l’immeuble', value: () => fmt(siteHeightM(n), 0) + ' m' }
        );
        break;
      case 'obstacle':
        F.push(
          { key: 'kind', label: 'Nature', kind: 'select', options: [['hill', 'Colline / relief'], ['building', 'Bâtiment haut'], ['forest', 'Forêt']] },
          { key: 'heightM', label: 'Hauteur au-dessus du sol', kind: 'range', min: 5, max: 400, step: 1, unit: 'm' },
          { key: 'widthKm', label: 'Largeur (emprise)', kind: 'number', min: 0.05, max: 20, step: 0.05, unit: 'km' }
        );
        break;
      case 'idu':
        F.push(
          { kind: 'info', label: 'Ports', value: () => '4 × GbE RJ45 + 2 × 10 GbE SFP+' },
          { key: 'acm', label: 'Modulation adaptative (ACM)', kind: 'check' },
          { key: 'maxMod', label: p.acm ? 'Modulation maximale' : 'Modulation fixe', kind: 'select', options: fhModOpts(ficheRadioDe(neighborOfType(n, 'odu', ['if']))) },
          { key: 'xpic', label: 'XPIC (annuleur de polarisation croisée)', kind: 'check', hint: 'Nécessaire si les antennes sont en double polarisation V+H.' },
          ...(S.topo.settings.modeles === 'uit' ? [{ key: 'signatureKn', label: 'Signature normalisée Kn (M + NM)', kind: 'number', min: 0, max: 10, step: 0.01, hint: 'Fiche du constructeur (UIT-R F.1093) : évanouissements sélectifs de la P.530-19 § 5.1. Vide ou 0 : non comptés.' }] : []),
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text', placeholder: 'all ou 100,200,300' }
        );
        break;
      case 'odu': {
        const band = RP.getFhBand(p.band);
        F.push(
          { key: 'band', label: 'Bande de fréquence', kind: 'select', options: fhBandOpts() },
          { key: 'txPowerDbm', label: 'Puissance d’émission Tx', kind: 'range', min: -10, max: band.txMax, step: 1, unit: 'dBm' },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          { key: 'lossDb', label: 'Pertes de branchement', kind: 'number', min: 0, max: 6, step: 0.1, unit: 'dB' },
          ...radioFields(n, band),
          ...freqPlanFields(n),
          { kind: 'info', label: 'Puissance max de la bande', value: () => band.txMax + ' dBm' },
          { kind: 'info', label: 'Portée typique', value: () => band.typicalHopKm }
        );
        break;
      }
      case 'fullOutdoor': {
        const band = RP.getFhBand(p.band);
        F.push(
          { key: 'band', label: 'Bande de fréquence', kind: 'select', options: fhBandOpts() },
          { key: 'txPowerDbm', label: 'Puissance d’émission Tx', kind: 'range', min: -10, max: band.txMax, step: 1, unit: 'dBm' },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          ...radioFields(n, band),
          ...freqPlanFields(n),
          { key: 'diameterM', label: 'Antenne intégrée', kind: 'select', options: opt([0.3, 0.6, 0.9]).map(([v]) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'polarization', label: 'Polarisation', kind: 'select', options: polOpts },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'acm', label: 'Modulation adaptative (ACM)', kind: 'check' },
          { key: 'maxMod', label: p.acm ? 'Modulation maximale' : 'Modulation fixe', kind: 'select', options: fhModOpts(ficheRadioDe(n)) },
          { key: 'xpic', label: 'XPIC', kind: 'check' },
          ...(S.topo.settings.modeles === 'uit' ? [{ key: 'signatureKn', label: 'Signature normalisée Kn (M + NM)', kind: 'number', min: 0, max: 10, step: 0.01, hint: 'Fiche du constructeur (UIT-R F.1093) : évanouissements sélectifs de la P.530-19 § 5.1. Vide ou 0 : non comptés.' }] : []),
          { key: 'uplink', label: 'Sortie réseau', kind: 'select', options: [['rj45', 'RJ45 PoE++ (2,5 GbE)'], ['fiber', 'Fibre SFP+ (10 GbE)']] },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' },
          { kind: 'info', label: 'Gain d’antenne', value: () => fmt(RP.dishGainDbi(num(p.diameterM, 0.6), band.f), 1) + ' dBi' },
          { key: 'azErrDeg', label: 'Dépointage azimut', kind: 'range', min: -5, max: 5, step: 0.1, unit: '°', diag: true }
        );
        break;
      }
      case 'antenna': {
        const odu = neighborOfType(n, 'odu', ['if']);
        const band = odu ? RP.getFhBand(odu.props.band) : null;
        // Catalogue constructeur : antennes du poste dont la bande couvre celle de l'ODU (± 10 %)
        const K = MBV.Catalogue;
        const dansBande = (a) => !band || (band.f * 1000 >= a.fMinMHz * 0.9 && band.f * 1000 <= a.fMaxMHz * 1.1);
        const cats = K && K.magasin ? K.magasin.antennes.filter(dansBande).sort((x, y) => x.id.localeCompare(y.id)) : [];
        // Copie du projet d'abord (format 5), puis catalogue du poste
        const cat = p.catalogueId && K && K.trouverPour ? K.trouverPour(S.topo, 'antenne', p.catalogueId) : null;
        const optsCat = [['', 'Générique (gain d’après le diamètre, UIT-R F.699)']].concat(cats.map((a) => [a.id, `${a.fabricant ? a.fabricant + ' ' : ''}${a.modele} — ${fmt(a.gainDbi, 1)} dBi`]));
        if (p.catalogueId && !cats.some((a) => a.id === p.catalogueId)) optsCat.push([p.catalogueId, `${p.catalogueId} (${!cat ? 'absente de ce poste' : !dansBande(cat) ? 'hors de la bande de l’ODU' : 'copie du projet'})`]);
        F.push(
          { key: 'catalogueId', label: 'Modèle (catalogue constructeur)', kind: 'select', options: optsCat, hint: cats.length || p.catalogueId ? 'Gain réel du fichier du constructeur, diagramme pour le dépointage, les interférences et la XPD.' : 'Aucune antenne du catalogue de ce poste pour cette bande (réglages du projet → Gérer les catalogues…).' },
          { key: 'diameterM', label: cat ? 'Diamètre (non utilisé : antenne du catalogue)' : 'Diamètre', kind: 'select', options: RP.FH_DISH_SIZES.map((v) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'polarization', label: 'Polarisation', kind: 'select', options: polOpts },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { kind: 'info', label: 'Gain', value: () => (band ? (cat ? fmt(cat.gainDbi + 20 * Math.log10((band.f * 1000) / cat.fMHz), 1) + ' dBi à ' + fmt(band.f, 1) + ' GHz (catalogue : ' + fmt(cat.gainDbi, 1) + ' dBi à ' + fmt(cat.fMHz / 1000, 3) + ' GHz)' : fmt(RP.dishGainDbi(num(p.diameterM, 0.6), band.f), 1) + ' dBi à ' + fmt(band.f, 1) + ' GHz') : 'raccordez une ODU') },
          { kind: 'info', label: 'Ouverture à −3 dB', value: () => (cat && Number.isFinite(cat.ouvertureH) ? fmt(cat.ouvertureH, 2) + '° (catalogue)' : band ? fmt(RP.dishBeamwidthDeg(num(p.diameterM, 0.6), band.f), 2) + '°' : '—') },
          { key: 'azErrDeg', label: 'Dépointage azimut', kind: 'range', min: -5, max: 5, step: 0.1, unit: '°', diag: true }
        );
        break;
      }
      case 'blrBts': {
        const band = RP.getBlrBand(p.band);
        F.push(
          { key: 'band', label: 'Bande', kind: 'select', options: blrBandOpts() },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          { key: 'antenne', label: 'Antenne de la station', kind: 'select', defaut: 'passive', options: antenneOpts(band.f), hint: antenneOpts(band.f).length > 1 ? 'Passive : antenne de secteur. Active (Massive MIMO) : un faisceau formé vers chaque CPE.' : 'Pas d’antenne active dans cette bande (3,5 ou 26 GHz seulement).' },
          { key: 'txPowerDbm', label: 'Puissance Tx', kind: 'range', min: 0, max: band.txMax, step: 1, unit: 'dBm', when: () => !antenneCfg(n) },
          { key: 'sectorDeg', label: 'Ouverture du secteur', kind: 'select', options: [['60', '60°'], ['90', '90°'], ['120', '120°']], when: () => !antenneCfg(n) },
          { key: 'azimuthDeg', label: antenneCfg(n) ? 'Azimut du panneau' : 'Azimut du secteur', kind: 'range', min: 0, max: 359, step: 1, unit: '°' },
          ...antenneActiveFields(n, false),
          emfField(n),
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'acm', label: 'Modulation adaptative', kind: 'check' },
          { key: 'maxMod', label: 'MCS maximal', kind: 'select', options: blrModOpts() },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' },
          { kind: 'info', label: 'Gain du secteur', value: () => fmt(RP.sectorGainDbi(num(p.sectorDeg, 90)), 1) + ' dBi', when: () => !antenneCfg(n) },
          { kind: 'info', label: 'CPE raccordés', value: () => radioLinksOf(n).length }
        );
        break;
      }
      case 'blrCpe':
        F.push(
          { key: 'install', label: 'Installation', kind: 'select', options: [['outdoor', 'Outdoor (antenne directive en façade)'], ['indoor', 'Indoor (derrière une fenêtre / un mur)']] },
          { key: 'txPowerDbm', label: 'Puissance Tx', kind: 'range', min: 0, max: 27, step: 1, unit: 'dBm' },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'wallLossDb', label: 'Pertes de mur', kind: 'number', min: 0, max: 30, step: 1, unit: 'dB', when: () => p.install === 'indoor' },
          { key: 'accessVlan', label: 'VLAN d’accès (port client)', kind: 'number', min: 0, max: 4094, step: 1, hint: 'Le CPE tague le trafic de l’abonné avec ce VLAN (0 = aucun).' },
          { key: 'azErrDeg', label: 'Dépointage', kind: 'range', min: -30, max: 30, step: 1, unit: '°', diag: true }
        );
        break;
      case 'satellite': {
        const orbit = SP.getOrbit(p.orbit);
        const band = SP.getBand(p.band);
        F.push(
          { key: 'orbit', label: 'Orbite', kind: 'select', options: Object.values(SP.ORBITS).map((o) => [o.id, o.label]) },
          { key: 'band', label: 'Bande', kind: 'select', options: Object.values(SP.BANDS).map((b) => [b.id, b.label]) },
          { key: 'lonDeg', label: 'Position orbitale', kind: 'number', min: -180, max: 180, step: 0.5, unit: '° E', when: () => p.orbit === 'GEO', hint: 'Longitude du satellite géostationnaire (négatif = Ouest).' },
          { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Position figée (élévation fixe)'], ['moving', 'Défilement réel (horloge de simulation)']], when: () => p.orbit !== 'GEO', hint: 'En défilement, lancez l’horloge (▶) dans la barre d’outils du canevas.' },
          { key: 'elevationDeg', label: 'Élévation de passage', kind: 'range', min: 10, max: 90, step: 1, unit: '°', when: () => p.orbit !== 'GEO' && p.motion !== 'moving', hint: 'Élévation du satellite servant vue depuis les stations.' },
          { key: 'satsPerPlane', label: 'Satellites par plan orbital', kind: 'number', min: 1, max: 120, step: 1, when: () => p.orbit !== 'GEO' && p.motion === 'moving', hint: 'Trop peu de satellites → trous de couverture.' },
          { key: 'passMaxElevDeg', label: 'Élévation maximale des passages', kind: 'range', min: 30, max: 90, step: 1, unit: '°', when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { kind: 'info', label: 'Écart / visibilité d’un satellite', value: () => { const c = constellationOf(n, S.sim.t); return `un passage toutes les ${fmt(c.spacingMin, 1)} min · visible ${fmt(c.passDurationMin, 1)} min`; }, when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { kind: 'info', label: 'Satellite servant (T+' + clockTxt(S.sim.t) + ')', value: () => { const c = constellationOf(n, S.sim.t); return c.serving ? `n° ${c.serving.index} · El ${fmt(c.serving.el, 1)}° · ${fmt(c.serving.slantKm, 0)} km` : 'aucun : trou de couverture'; }, when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { key: 'outputBackoffDb', label: 'Recul de sortie (OBO)', kind: 'number', min: 0, max: 6, step: 0.5, unit: 'dB' },
          { kind: 'info', label: 'Altitude', value: () => orbit.altitudeKm.toLocaleString('fr-FR') + ' km' },
          { kind: 'info', label: 'Période orbitale', value: () => periodTxt(SP.orbitalPeriodMin(orbit.altitudeKm)) },
          { kind: 'info', label: 'Vitesse', value: () => fmt(SP.orbitalSpeedKmS(orbit.altitudeKm), 2) + ' km/s' },
          { kind: 'info', label: 'Fréquences ↑ / ↓', value: () => fmt(band.upGHz, 2) + ' / ' + fmt(band.downGHz, 2) + ' GHz' },
          { kind: 'info', label: 'PIRE / G/T satellite', value: () => fmt(band.satEirpDbw + orbit.eirpOffset, 0) + ' dBW / ' + fmt(band.satGtDbK + orbit.gtOffset, 0) + ' dB/K' },
          { kind: 'info', label: 'Polarisation', value: () => band.polarization },
          { kind: 'info', label: 'Remarque', value: () => orbit.description }
        );
        break;
      }
      case 'hub':
        F.push(
          { key: 'dishM', label: 'Antenne du Hub', kind: 'select', options: SP.HUB_DISHES.map((v) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'hpaW', label: 'Amplificateur HPA/SSPA', kind: 'select', options: SP.HPA_POWERS.map((v) => [String(v), v + ' W']) },
          { key: 'lnbNfDb', label: 'Facteur de bruit LNB', kind: 'number', min: 0.3, max: 3, step: 0.1, unit: 'dB' },
          { key: 'fwdSymbolRate', label: 'Débit symbole voie aller', kind: 'number', min: 1, max: 200, step: 1, unit: 'Msymb/s' },
          { key: 'fwdMaxModcod', label: 'MODCOD max voie aller', kind: 'select', options: modcodOpts() },
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Position', value: () => geoTxt(geoOf(n)) },
          { key: 'localRain', label: 'Subit la pluie locale', kind: 'check', hint: 'Par défaut le téléport est supposé hors de l’orage.' },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'vsatAntenna': {
        const lk = radioLinksOf(n)[0];
        const st = lk && lk.state;
        F.push(
          { key: 'dishM', label: 'Diamètre', kind: 'select', options: SP.VSAT_DISHES.map((v) => [String(v), fmt(v, 2) + ' m']) },
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Position', value: () => geoTxt(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du site', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Pointage calculé (Az / El / Skew)', value: () => (st && st.ideal ? `${fmt(st.ideal.azimuth, 1)}° / ${fmt(st.ideal.elevation, 1)}° / ${fmt(st.ideal.skew, 1)}°` : st && st.sat ? 'satellite défilant : poursuite automatique' : 'reliez l’antenne à un satellite GEO') },
          { key: 'autoPoint', label: 'Pointage automatique (parfait)', kind: 'check', hint: 'Décochez pour saisir vous-même l’azimut, l’élévation et le skew calculés.' },
          { key: 'azimuthDeg', label: 'Azimut réglé', kind: 'number', min: 0, max: 359.9, step: 0.1, unit: '°', when: () => p.autoPoint === false },
          { key: 'elevationDeg', label: 'Élévation réglée', kind: 'number', min: 0, max: 90, step: 0.1, unit: '°', when: () => p.autoPoint === false },
          { key: 'skewDeg', label: 'Skew (polarisation) réglé', kind: 'number', min: -90, max: 90, step: 0.5, unit: '°', when: () => p.autoPoint === false }
        );
        break;
      }
      case 'buc':
        F.push(
          { key: 'powerW', label: 'Puissance du BUC', kind: 'select', options: SP.BUC_POWERS.map((v) => [String(v), v + ' W (' + fmt(U.wattToDbw(v), 1) + ' dBW)']) },
          { kind: 'info', label: 'Rôle', value: () => 'Convertit la FI (bande L) du modem en fréquence montante et l’amplifie.' }
        );
        break;
      case 'lnb':
        F.push(
          { key: 'nfDb', label: 'Facteur de bruit (NF)', kind: 'number', min: 0.3, max: 3, step: 0.1, unit: 'dB' },
          { kind: 'info', label: 'Température de bruit', value: () => fmt(SP.lnbNoiseTempK(num(p.nfDb, 0.8)), 0) + ' K' },
          { kind: 'info', label: 'Rôle', value: () => 'Amplifie le signal descendant très faible et le convertit en bande L vers le modem.' }
        );
        break;
      case 'vsatModem':
        F.push(
          { key: 'acm', label: 'ACM (DVB-S2X)', kind: 'check' },
          { key: 'retSymbolRate', label: 'Débit symbole voie retour', kind: 'number', min: 0.25, max: 30, step: 0.25, unit: 'Msymb/s' },
          { key: 'retMaxModcod', label: 'MODCOD max voie retour', kind: 'select', options: modcodOpts() },
          { key: 'accessVlan', label: 'VLAN d’accès (port LAN)', kind: 'number', min: 0, max: 4094, step: 1 },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'router':
        F.push(
          { key: 'loopback', label: 'Adresse loopback', kind: 'text' },
          { key: 'mpls', label: 'MPLS (LDP) activé', kind: 'check' },
          { key: 'frr', label: 'MPLS Fast Reroute', kind: 'check', when: () => p.mpls !== false },
          { key: 'interVlan', label: 'Routage inter-VLAN', kind: 'check', hint: 'Décocher pour isoler les VLAN (clients séparés).' },
          { key: 'vlans', label: 'VLAN (sous-interfaces)', kind: 'text', placeholder: 'all ou 100,200' }
        );
        break;
      case 'switch':
        F.push(
          { key: 'vlans', label: 'VLAN autorisés (trunk)', kind: 'text', placeholder: 'all ou 100,200,300' },
          { key: 'erps', label: 'ERPS G.8032 (anneau)', kind: 'check' },
          { key: 'rplOwner', label: 'Propriétaire du RPL', kind: 'check', when: () => !!p.erps },
          { key: 'l3', label: 'Fonctions L3 (routage)', kind: 'check' }
        );
        break;
      case 'd2dSat': {
        const pr = D2.getProfile(p.profile);
        const band = D2.getBand(p.band || pr.band);
        const leo = pr.orbit !== 'GEO';
        F.push(
          { key: 'profile', label: 'Système', kind: 'select', options: Object.values(D2.PROFILES).map((x) => [x.id, x.label]) },
          { kind: 'info', label: 'Principe', value: () => pr.description },
          { key: 'band', label: 'Bande de fréquences', kind: 'select', options: [['', 'Bande du système (' + D2.getBand(pr.band).label + ')']].concat(Object.values(D2.BANDS).map((b) => [b.id, b.label + (b.family === 'MNO' ? ' · opérateur' : ' · MSS')])), hint: 'Bande « opérateur » : spectre terrestre de l’opérateur mobile réutilisé depuis l’espace. Bande MSS : spectre réservé au satellite.' },
          { key: 'channelMHz', label: 'Largeur du canal', kind: 'select', options: [['0', 'Canal du système (' + fmt(pr.channelMHz, pr.channelMHz < 1 ? 1 : 0) + ' MHz)'], ['0.2', '200 kHz (NB-IoT)'], ['1.4', '1,4 MHz (LTE-M)'], ['3', '3 MHz'], ['5', '5 MHz'], ['10', '10 MHz'], ['20', '20 MHz']] },
          { key: 'beamPowerW', label: 'Puissance par faisceau', kind: 'number', min: 0, max: 200, step: 0.5, unit: 'W', hint: '0 = valeur du système (' + fmt(pr.beamPowerW, 1) + ' W).' },
          { key: 'reuse', label: 'Réutilisation de fréquence', kind: 'select', options: [['0', 'Celle du système (' + pr.reuse + ')'], ['1', '1 (toutes les fréquences dans chaque faisceau)'], ['3', '3 faisceaux'], ['4', '4 faisceaux'], ['7', '7 faisceaux']], hint: 'Plus la réutilisation est faible, plus la capacité est grande… et le brouillage entre faisceaux fort.' },
          { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Position figée (élévation fixe)'], ['moving', 'Défilement réel (horloge de simulation)']], when: () => leo, hint: 'En défilement, lancez l’horloge (▶) dans la barre d’outils du canevas.' },
          { key: 'elevationDeg', label: 'Élévation du satellite servant', kind: 'range', min: 5, max: 90, step: 1, unit: '°', when: () => leo && p.motion !== 'moving', hint: `Élévation minimale du système : ${pr.minElevationDeg}°.` },
          { key: 'satsPerPlane', label: 'Satellites par plan orbital', kind: 'number', min: 0, max: 120, step: 1, when: () => leo && p.motion === 'moving', hint: '0 = valeur par défaut du système. Trop peu de satellites → trous de couverture.' },
          { key: 'passMaxElevDeg', label: 'Élévation maximale des passages', kind: 'range', min: 30, max: 90, step: 1, unit: '°', when: () => leo && p.motion === 'moving' },
          { kind: 'info', label: 'Satellite servant (T+' + clockTxt(S.sim.t) + ')', value: () => { const c = d2dConstellation(n, S.sim.t); return c.serving ? `n° ${c.serving.index} · El ${fmt(c.serving.el, 1)}° · ${fmt(c.serving.slantKm, 0)} km` : 'aucun : trou de couverture'; }, when: () => leo && p.motion === 'moving' },
          { key: 'satsTotal', label: 'Satellites de la constellation', kind: 'number', min: 0, max: 20000, step: 1, when: () => leo, hint: `0 = ${pr.satsTotal} (valeur du système). Sert à la disponibilité et à la revisite.` },
          { key: 'backgroundUsers', label: 'Autres utilisateurs actifs dans le faisceau', kind: 'number', min: 0, max: 5000, step: 1, hint: 'Abonnés simulés qui partagent la capacité du faisceau avec les terminaux du canevas.' },
          { kind: 'info', label: 'Altitude · période', value: () => fmt(pr.altitudeKm, 0) + ' km · ' + periodTxt(SP.orbitalPeriodMin(pr.altitudeKm)) },
          { kind: 'info', label: 'Fréquences ↑ / ↓', value: () => fmt(band.ulMHz, 1) + ' / ' + fmt(band.dlMHz, 1) + ' MHz' },
          { kind: 'info', label: 'Antenne du satellite', value: () => `${pr.antenna === 'reseau' ? 'réseau actif' : 'réflecteur'} ${fmt(D2.apertureM2(pr), 1)} m² · ${fmt(D2.apertureGainDbi(D2.apertureM2(pr), band.dlMHz, pr.efficiency), 1)} dBi` },
          { kind: 'info', label: 'Charge utile', value: () => (pr.payload === 'regeneratif' ? 'régénérative (station de base à bord)' : 'transparente (« bent-pipe », station de base au sol)') },
          { kind: 'info', label: 'Terminaux compatibles', value: () => pr.ueCompat }
        );
        break;
      }
      case 'ntnGateway':
        F.push(
          { kind: 'info', label: 'Rôle', value: () => 'Station sol du système satellite : reçoit la liaison de connexion (feeder, bande Ka ou C) et la remet au cœur mobile de l’opérateur.' },
          { key: 'groundM', label: 'Altitude du site', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { key: 'localRain', label: 'Subit la pluie locale', kind: 'check', hint: 'Un orage sur la station sol coupe le feeder en bande Ka : avec une charge utile transparente, tous les terminaux perdent le service.' },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'mobileCore':
        F.push(
          { kind: 'info', label: 'Rôle', value: () => 'Cœur de réseau de l’opérateur mobile (EPC 4G / 5GC) : authentification des abonnés, mobilité, passerelle vers Internet.' },
          { key: 'ntnAgreement', label: 'Accord avec l’opérateur satellite', kind: 'check', hint: 'Sans accord (itinérance satellite), les abonnés sont refusés sur la cellule satellite : urgences seulement.' },
          { key: 'thresholdDbm', label: 'Seuil de bascule vers le satellite', kind: 'range', min: -130, max: -95, step: 1, unit: 'dBm', hint: 'En dessous de ce RSRP terrestre, le terminal cherche la cellule satellite. Le réseau terrestre reste prioritaire.' },
          { key: 'loopback', label: 'Adresse loopback', kind: 'text' },
          { key: 'interVlan', label: 'Routage inter-VLAN', kind: 'check' },
          { key: 'vlans', label: 'VLAN (sous-interfaces)', kind: 'text', placeholder: 'all ou 100,200' }
        );
        break;
      case 'ue':
      case 'iotDevice':
      case 'vehicle': {
        const envOpts = Object.values(D2.ENVIRONMENTS).map((e) => [e.id, e.label]);
        if (n.type === 'ue') F.push({ key: 'terminal', label: 'Terminal', kind: 'select', options: [['smartphone', D2.TERMINALS.smartphone.label], ['smartphoneHpue', D2.TERMINALS.smartphoneHpue.label]] }, { key: 'environment', label: 'Où se trouve le terminal', kind: 'select', options: envOpts });
        if (n.type === 'vehicle') F.push({ key: 'antenna', label: 'Antenne', kind: 'select', options: [['toit', 'Antenne de toit (module télématique)'], ['interieur', 'Smartphone dans l’habitacle']] });
        if (n.type === 'iotDevice') F.push({ key: 'environment', label: 'Emplacement du capteur', kind: 'select', options: envOpts });
        if (S.topo.settings.modeles === 'uit')
          F.push(
            { key: 'zone', label: 'Zone (3GPP TR 38.811)', kind: 'select', options: Object.entries(D2.ZONES).map(([k, v]) => [k, v]), hint: 'Probabilité de visibilité directe, ombrage et encombrement des tableaux 6.6.1 et 6.6.2 (bandes S et Ka).' },
            { key: 'batiment', label: 'Bâtiment (terminal à l’intérieur)', kind: 'select', options: [['traditionnel', 'Traditionnel'], ['thermique', 'Haute efficacité thermique (vitrage métallisé, isolation)']], hint: 'Pénétration dans le bâtiment UIT-R P.2109 (médiane), à la place de la valeur forfaitaire.' }
          );
        F.push(
          { key: 'ntnChip', label: 'Puce NTN 3GPP (Rel-17)', kind: 'check', hint: 'Indispensable pour les systèmes NB-NTN / NR-NTN (précompensation GNSS). Un smartphone 4G classique ne fonctionne qu’avec le Direct-to-Cell LTE.' },
          { key: 'simNtn', label: 'Abonnement autorisé sur le satellite', kind: 'check' },
          { key: 'los', label: 'Vue dégagée du ciel (visibilité directe)', kind: 'check', hint: 'Décoché : masquage par la végétation ou les bâtiments (perte d’encombrement TR 38.811).' },
          { key: 'beamPos', label: 'Position dans le faisceau', kind: 'range', min: 0, max: 1.5, step: 0.05, hint: '0 = centre du faisceau, 1 = bord à −3 dB, au-delà : hors faisceau.' }
        );
        if (n.type !== 'iotDevice') F.push({ key: 'ulRb', label: 'Blocs de ressources montants', kind: 'number', min: 0, max: 100, step: 1, hint: '0 = 1 bloc pour le bilan ; la capacité utilise l’allocation optimale calculée.' });
        if (n.type === 'iotDevice')
          F.push(
            { key: 'ulTonesKHz', label: 'Sous-porteuse montante NB-IoT', kind: 'select', options: [['3.75', '3,75 kHz (1 tonalité)'], ['15', '15 kHz (1 tonalité)']] },
            { key: 'reportsPerDay', label: 'Messages par jour', kind: 'number', min: 1, max: 1440, step: 1 },
            { key: 'payloadBytes', label: 'Taille d’un message', kind: 'number', min: 1, max: 1600, step: 1, unit: 'octets' },
            { key: 'capacityMAh', label: 'Capacité de la pile', kind: 'number', min: 100, max: 40000, step: 100, unit: 'mAh' },
            { key: 'gnssFixS', label: 'Durée du point GNSS avant émission', kind: 'number', min: 0, max: 60, step: 0.5, unit: 's' },
            { key: 'rai', label: 'Libération immédiate (RAI)', kind: 'check', hint: 'Release Assistance Indication : le module repasse en veille sans attendre la fin de la connexion.' },
            { key: 'ephemerisAgeS', label: 'Âge des éphémérides', kind: 'number', min: 0, max: 86400, step: 10, unit: 's', hint: 'Des éphémérides anciennes faussent la précompensation Doppler.' }
          );
        if (n.type !== 'iotDevice' || p.motion === 'route')
          F.push(
            { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Immobile'], ['route', 'Sur un trajet (horloge de simulation)']], hint: 'Le terminal fait l’aller-retour sur le trajet ; lancez l’horloge (▶) dans la barre du canevas.' },
            { key: 'routeKm', label: 'Longueur du trajet', kind: 'number', min: 1, max: 2000, step: 1, unit: 'km', when: () => p.motion === 'route' },
            { key: 'routeHeadingDeg', label: 'Direction du trajet', kind: 'range', min: 0, max: 359, step: 1, unit: '°', when: () => p.motion === 'route', hint: '0° = Nord (haut du plan), 90° = Est.' },
            { key: 'speedKmh', label: 'Vitesse', kind: 'number', min: 1, max: 1000, step: 1, unit: 'km/h', when: () => p.motion === 'route' },
            { kind: 'info', label: 'Position sur le trajet (T+' + clockTxt(S.sim.t) + ')', value: () => { const r = routeKmAt(n); return `${fmt(r.s, 1)} km sur ${fmt(r.L, 0)} km (${r.back ? 'retour' : 'aller'})`; }, when: () => p.motion === 'route' }
          );
        F.push(
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Réseau utilisé', value: () => { const a = S.topo.links.filter((l) => (l.medium === 'd2d' || l.medium === 'cell') && (l.a === n.id || l.b === n.id)).find((l) => l.state && l.state.up); return a ? (a.medium === 'd2d' ? 'satellite (' + a.state.label + ')' : 'cellule terrestre (' + a.state.label + ')') : 'aucun'; } },
          ...ipFields()
        );
        break;
      }
      default:
        if (n.type === 'gnodeb') {
          const actif = () => !!antenneCfg(n);
          F.push(
            { key: 'antenne', label: 'Antenne de la cellule', kind: 'select', defaut: 'passive', options: antenneOpts(), hint: 'Passive : antenne de secteur, cellule 4G LTE. Active (Massive MIMO) : cellule 5G NR, un faisceau formé vers chaque terminal (3GPP TR 38.901).' },
            { key: 'cellBand', label: 'Bande de la cellule 4G', kind: 'select', options: Object.values(D2.BANDS).filter((b) => b.family === 'MNO').map((b) => [b.id, b.label]), hint: 'Utilisé quand des terminaux mobiles (smartphone, capteur, véhicule) sont reliés à cette station.', when: () => !actif() },
            { key: 'cellTxDbm', label: 'Puissance d’émission', kind: 'number', min: 20, max: 49, step: 1, unit: 'dBm', when: () => !actif() },
            { key: 'cellGainDbi', label: 'Gain de l’antenne sectorielle', kind: 'number', min: 0, max: 21, step: 0.5, unit: 'dBi', when: () => !actif() },
            { key: 'cellHeightM', label: 'Hauteur de l’antenne', kind: 'number', min: 10, max: 150, step: 1, unit: 'm' },
            { key: 'cellChannelMHz', label: 'Largeur du canal', kind: 'select', options: [['5', '5 MHz'], ['10', '10 MHz'], ['15', '15 MHz'], ['20', '20 MHz']], when: () => !actif() },
            ...antenneActiveFields(n, true),
            emfField(n),
            { key: 'terrain', label: 'Environnement', kind: 'select', options: [['rural', 'Rural dégagé'], ['suburbain', 'Suburbain'], ['urbain', 'Urbain']], hint: actif() ? 'Modèle de propagation du 3GPP TR 38.901 : urbain et suburbain → UMa, rural → RMa.' : undefined }
          );
        }
        if (isEndpoint(n)) F.push(...ipFields());
    }
    // Relief réel : l'altitude du sol vient des tuiles importées (la valeur saisie ne sert que hors tuiles)
    const ig = F.findIndex((x) => x.key === 'groundM');
    if (ig >= 0) {
      const mnt = () => (M.reliefReel() ? M.altitudeMnt(n) : null);
      const f0 = F[ig];
      F[ig] = Object.assign({}, f0, { when: () => mnt() === null && (!f0.when || f0.when()), hint: M.reliefReel() ? 'Aucune tuile d’altitudes à cet endroit : la valeur saisie est utilisée.' : f0.hint });
      F.splice(ig + 1, 0, { kind: 'info', label: f0.label + ' (relief réel)', value: () => fmt(mnt(), 0) + ' m, lue dans le MNT', when: () => mnt() !== null });
    }
    F.push({ key: 'failed', label: 'Simuler une panne', kind: 'check', diag: true });
    return F;
  }
  function periodTxt(min) {
    if (min > 120) {
      const h = Math.floor(min / 60);
      const m = Math.round(min - h * 60);
      return `${h} h ${String(m).padStart(2, '0')} min`;
    }
    return fmt(min, 1) + ' min';
  }
  function geoTxt(g) {
    return `${fmt(Math.abs(g.lat), 3)}° ${g.lat >= 0 ? 'N' : 'S'}, ${fmt(Math.abs(g.lon), 3)}° ${g.lon >= 0 ? 'E' : 'O'}`;
  }
  /** Coordonnées en degrés, minutes, secondes et en degrés décimaux. */
  function geoTxtDms(g) {
    return `${PROJET.angleDms(g.lat, 'lat')}, ${PROJET.angleDms(g.lon, 'lon')} (${fmt(g.lat, 5)} ; ${fmt(g.lon, 5)})`;
  }

  function freqPlanFields(n) {
    const chans = [];
    for (let c = 1; c <= Math.max(RP.fhChannelCount(n.props.band, num(n.props.channelMHz, 28)), Math.round(num(n.props.channelNo, 1))); c++) chans.push([String(c), 'Canal ' + c]);
    return [
      { key: 'channelNo', label: 'Canal (plan de fréquences)', kind: 'select', options: chans, hint: 'Les deux extrémités d’un bond utilisent le même numéro de canal.' },
      { key: 'txHalf', label: 'Demi-bande d’émission', kind: 'select', options: [['auto', 'Automatique (opposée à l’autre extrémité)'], ['low', 'Basse (émet en bas, reçoit en haut)'], ['high', 'Haute (émet en haut, reçoit en bas)']], hint: 'Règle du site : toutes les ODU d’un même pylône émettent dans la même demi-bande.' },
      { kind: 'info', label: 'Fréquences', value: () => fhTxInfo(n) },
    ];
  }

  function linkFieldsFor(l) {
    if ((l.medium === 'ethernet' || l.medium === 'fiber') && !l.props.capacityMbps) l.props.capacityMbps = NET.WIRED_CAPACITY[l.medium];
    if (l.medium === 'fh' && !l.props.protection) l.props.protection = '1+0';
    const F = [{ key: 'name', label: 'Nom du lien', kind: 'text', placeholder: linkName(l) }];
    if (l.medium === 'ethernet' || l.medium === 'fiber') {
      F.push({ key: 'capacityMbps', label: 'Débit du port', kind: 'select', options: l.medium === 'fiber' ? [['1000', '1 GbE'], ['10000', '10 GbE'], ['100000', '100 GbE']] : [['100', '100 Mbit/s'], ['1000', '1 GbE'], ['2500', '2,5 GbE'], ['10000', '10 GbE']] });
    }
    if (l.medium === 'fh') {
      if (l.props.sdSpacingM === undefined) l.props.sdSpacingM = 10;
      if (l.props.sdDiamM === undefined) l.props.sdDiamM = '0';
      const sd = () => l.props.protection === '1+1 SD';
      F.push(
        { key: 'protection', label: 'Configuration', kind: 'select', options: [['1+0', '1+0 (sans protection)'], ['1+1', '1+1 HSB (protection matérielle)'], ['1+1 SD', '1+1 HSB + diversité d’espace (SD)'], ['1+1 FD', '1+1 HSB + diversité de fréquence (FD)']] },
        { key: 'fdSpacingMHz', label: 'Écart entre les deux fréquences (Δf)', kind: 'range', min: 28, max: 1000, step: 1, unit: 'MHz', when: () => l.props.protection === '1+1 FD', hint: 'Seconde paire de canaux de la même bande. Amélioration calculée en modèles UIT-R complets (P.530-19 § 6.2.5.2 : au-delà de 500 MHz, plus de gain).' },
        { key: 'sdSpacingM', label: 'Écart vertical des antennes (S)', kind: 'range', min: 2, max: 30, step: 1, unit: 'm', when: sd, hint: 'À chaque extrémité, l’antenne de diversité est fixée S mètres sous l’antenne principale.' },
        { key: 'sdDiamM', label: 'Antenne de diversité', kind: 'select', options: [['0', 'Identique à l’antenne principale']].concat(RP.FH_DISH_SIZES.map((v) => [String(v), 'Ø ' + fmt(v, 1) + ' m'])), when: sd }
      );
    }
    if (!['if', 'coax'].includes(l.medium)) {
      F.push({ key: 'backup', label: 'Lien de secours (backup)', kind: 'check', hint: 'Utilisé uniquement si le chemin principal est coupé.' });
      F.push({ key: 'rpl', label: 'Lien RPL (anneau ERPS)', kind: 'check', hint: 'Lien bloqué en temps normal pour éviter la boucle.' });
    }
    F.push({ key: 'cut', label: 'Lien coupé', kind: 'check', diag: true });
    return F;
  }

  /* --- Antennes actives (Massive MIMO) dans l'inspecteur --- */
  /** Configuration de l'antenne active d'une gNodeB ou d'une BTS BLR (null : antenne passive ou bande incompatible). */
  function antenneCfg(n) {
    const band = n.type === 'blrBts' ? RP.getBlrBand(n.props.band).f : undefined;
    return MOT.antenneActive(n, band);
  }
  /** Choix d'antenne : passive, puis les panneaux de la bande (fGHz absente : tous, gNodeB). */
  function antenneOpts(fGHz) {
    const o = [['passive', fGHz === undefined ? 'Passive (antenne de secteur, 4G LTE)' : 'Passive (antenne de secteur)']];
    for (const c of MBV.Mimo.CONFIGS) if (fGHz === undefined || Math.abs(c.fGHz - fGHz) <= 1) o.push([c.id, `Active ${c.id === 'mmw-384' ? '384 éléments (26 GHz)' : c.id}${fGHz === undefined ? (c.fGHz > 7.125 ? ' — 5G NR n258, 26 GHz' : ' — 5G NR n78, 3,5 GHz') : ''}`]);
    return o;
  }
  /** Réglages d'une antenne active (affichés seulement si elle est choisie). */
  function antenneActiveFields(n, gnodeb) {
    const p = n.props;
    const aa = () => antenneCfg(n);
    const base = () => MBV.Mimo.CONFIGS.find((c) => c.id === p.antenne) || MBV.Mimo.CONFIGS[2];
    const F = [];
    if (gnodeb) F.push({ key: 'azimuthDeg', label: 'Azimut du premier panneau', kind: 'range', min: 0, max: 359, step: 1, unit: '°', defaut: 0, when: () => !!aa(), hint: 'Site à trois panneaux : azimut du premier (0° = Nord, haut du plan) ; les deux autres à + 120° et + 240°. Chaque terminal est servi par le panneau le plus proche (± 60°).' });
    F.push(
      { key: 'inclinaisonElecDeg', label: 'Inclinaison électrique', kind: 'number', min: -15, max: 30, step: 0.5, unit: '°', defaut: base().inclinaisonElecDeg, when: () => !!aa(), hint: 'Vers le bas. Fixe le pointage vertical des sous-réseaux et des faisceaux SSB.' },
      { key: 'inclinaisonMecaDeg', label: 'Inclinaison mécanique', kind: 'number', min: -15, max: 30, step: 0.5, unit: '°', defaut: 0, when: () => !!aa() },
      { key: 'puissanceW', label: 'Puissance totale des émetteurs', kind: 'number', min: 0.01, max: 1000, step: 1, unit: 'W', defaut: base().puissanceW, when: () => !!aa() }
    );
    if (gnodeb) {
      const B = () => MBV.Mimo.bandeNrDe(aa().cfg);
      F.push({ key: 'nrCanalMHz', label: 'Largeur du canal 5G', kind: 'select', defaut: () => String(B().defautMHz), options: [], when: () => !!aa() });
      const f = F[F.length - 1];
      Object.defineProperty(f, 'options', { get: () => (aa() ? Object.keys(B().nrb).map((m) => [m, `${m} MHz (${B().nrb[m]} blocs à ${B().scsKHz} kHz)`]) : []) });
      Object.defineProperty(f, 'defaut', { get: () => (aa() ? String(B().defautMHz) : '') });
      F.push({ kind: 'info', label: 'Bande 5G', value: () => B().label, when: () => !!aa() });
    }
    // MU-MIMO (étape 3) : précodage, couches simultanées ; contamination des pilotes (gNodeB, niveau master)
    const hyb = () => aa() && aa().cfg.mode === 'hybride';
    const nPorts = () => (aa() ? aa().cfg.trxV * aa().cfg.trxH : 1);
    F.push(
      { key: 'muMimo', label: 'Précodage MU-MIMO', kind: 'select', defaut: 'zf', options: Object.entries(MBV.Mimo.PRECODAGES).map(([v, t]) => [v, t]), when: () => !!aa() && !hyb(), hint: 'ZF : faisceaux qui s’annulent mutuellement (perte de gain si les terminaux sont proches en direction). MRT : faisceau maximal vers chacun, brouillage entre faisceaux. Aucun : un terminal à la fois.' },
      { key: 'couchesMax', label: 'Couches simultanées (max.)', kind: 'number', min: 1, max: 64, step: 1, defaut: () => String(aa() ? MBV.Mimo.couchesDefaut(aa().cfg) : ''), when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun', hint: 'Terminaux servis ensemble ; au-delà, des groupes se partagent le temps. Borné au nombre de ports par polarisation.' },
      { kind: 'info', label: 'MU-MIMO', value: () => 'Antenne hybride : un faisceau analogique à la fois (terminaux servis à tour de rôle).', when: () => !!hyb() }
    );
    Object.defineProperty(F[F.length - 2], 'max', { get: () => nPorts() });
    Object.defineProperty(F[F.length - 2], 'defaut', { get: () => (aa() ? String(MBV.Mimo.couchesDefaut(aa().cfg)) : '') });
    if (gnodeb)
      F.push(
        { key: 'pilotesCellules', label: 'Cellules voisines sur les mêmes pilotes', kind: 'number', min: 0, max: 6, step: 1, defaut: 0, when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun', hint: 'Master : réutilisation des séquences SRS dans les cellules voisines (contamination des pilotes). 0 : pilotes orthogonaux.' },
        { key: 'pilotesEcartDb', label: 'Écart des terminaux voisins', kind: 'number', min: 0, max: 40, step: 0.5, unit: 'dB', defaut: 10, when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun' && num(n.props.pilotesCellules, 0) > 0, hint: 'Les terminaux des cellules voisines qui ont la même séquence sont reçus Δ dB plus faibles que le terminal servi.' }
      );
    F.push(
      { kind: 'info', label: 'Gain du panneau (axe)', value: () => { const a = aa(); return `${fmt(MBV.Mimo.gainAxeDbi(a.cfg), 1)} dBi · ${a.cfg.nTrx}T${a.cfg.nTrx}R · ${a.cfg.ne * a.cfg.pol} éléments`; }, when: () => !!aa() },
      { kind: 'button', label: 'Diagramme du panneau', texte: 'Voir le diagramme et les faisceaux…', id: 'mimo-voir', action: () => openMimoPour(n), when: () => !!aa() }
    );
    return F;
  }
  /** Bouton de l'inspecteur : périmètre de sécurité (exposition aux champs électromagnétiques) de la station. */
  function emfField(n) {
    return { kind: 'button', label: 'Exposition (champs EM)', texte: 'Périmètre de sécurité…', id: 'emf-voir', action: () => openEmf(n) };
  }
  // Réglages de la fenêtre d'exposition (état de l'interface, jamais enregistré)
  const emfUi = { fpr: null };
  /**
   * Fenêtre « Périmètre de sécurité » : ICNIRP 2020, IEC 62232 (méthode de l'enveloppe des faisceaux).
   * Calcul sur la station telle que conçue (MOT.expositionDe : jamais de panne). Consultation seulement.
   */
  function openEmf(n) {
    stat('emf');
    emfUi.fpr = null;
    const actif = !!antenneCfg(n);
    openDialog(
      `Périmètre de sécurité : ${n.name}`,
      `<div class="mnt mimo emf">
      <p>Autour d’une antenne d’émission, la <b>densité de puissance</b> S (W/m²) décroît comme 1/d². Le <b>périmètre de sécurité</b> est la zone où S dépasse le <b>niveau de référence</b> de l’ICNIRP 2020 : accès interdit au public (balisage), intervention des techniciens après coupure ou réduction de la puissance. ${actif ? 'Antenne active : la norme IEC 62232 prend l’<b>enveloppe</b> de tous les faisceaux que le panneau peut former, puis un <b>facteur de puissance réelle</b> (un faisceau ne reste pas sur le même point pendant les 6 à 30 minutes de la moyenne).' : 'Antenne passive : puissance maximale permanente.'} Cette fenêtre ne modifie pas le projet. <a href="#" id="emf-aide">Comprendre le calcul</a></p>
      ${actif ? `<div class="mimo-ligne"><label class="inline"><input type="radio" name="emf-fpr" value="defaut" checked> Puissance réelle (F_PR = ${fmt(MBV.Mimo.F_PR_DEFAUT, 2)}, IEC 62232)</label><label class="inline"><input type="radio" name="emf-fpr" value="1"> Puissance maximale théorique (F_PR = 1)</label></div>` : ''}
      <div id="emf-niveau"></div>
      <div id="emf-kpi"></div>
      <div class="inline mimo-graphes" id="emf-graphes"></div>
      <div id="emf-etapes"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    $('#emf-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('fiche-mimo', 'emf-mimo');
    });
    $('#emf-niveau').appendChild(levelSwitch(() => emfAfficher(n)));
    for (const r of document.querySelectorAll('input[name="emf-fpr"]'))
      r.addEventListener('change', () => {
        emfUi.fpr = r.value === '1' ? 1 : null;
        stat('emf_fpr');
        emfAfficher(n);
      });
    emfAfficher(n);
  }
  function emfAfficher(n) {
    const box = $('#emf-graphes');
    if (!box) return;
    const e = MOT.expositionDe(n, emfUi.fpr === null ? undefined : emfUi.fpr);
    if (!e) return;
    poser($('#emf-kpi'), html`<div class="kpi-grid">${kpi('Distance de conformité (public)', fmt(e.distances.public, 1), 'm')}${kpi('Distance (travailleurs)', fmt(e.distances.travailleurs, 1), 'm')}${kpi('PIRE maximale', fmt(10 * Math.log10(e.pireW * 1000), 1), 'dBm')}${kpi('Exposition max. au sol', fmt(e.solMaxPct, e.solMaxPct < 1 ? 2 : 1), '% de la limite', e.solMaxPct < 100 ? 'ok' : 'err')}</div>`);
    poser(box, brut(emfDessus(e) + emfSol(e)));
    poser($('#emf-etapes'), stepsHtml(e.etapes.filter(levelVisible)));
  }
  /** Vue de dessus des contours de conformité (public, travailleurs), panneau à gauche, axe vers la droite. */
  function emfDessus(e) {
    const W = 360;
    const H = 230;
    const pts = e.contours.dessus;
    const R = Math.max(1, ...pts.public.map((q) => q.r)) * 1.1;
    const ech = Math.min((W - 50) / R, (H - 40) / 2 / R);
    const ox = 30;
    const oy = H / 2 + 6;
    const poly = (L, cls) => `<polygon class="${cls}" points="${[{ angle: 0, r: 0 }, ...L].map((q) => `${(ox + q.r * Math.cos(q.angle * Math.PI / 180) * ech).toFixed(1)},${(oy + q.r * Math.sin(q.angle * Math.PI / 180) * ech).toFixed(1)}`).join(' ')}"/>`;
    // Graduation : 1, 2 ou 5 × 10^n mètres
    const pas = MBV.Carte && MBV.Carte.pasRond ? MBV.Carte.pasRond(R / 4) : Math.pow(10, Math.floor(Math.log10(R / 4)));
    let grille = '';
    for (let x = pas; x <= R; x += pas) grille += `<line class="dt-grille" x1="${(ox + x * ech).toFixed(1)}" x2="${(ox + x * ech).toFixed(1)}" y1="18" y2="${H - 14}"/><text x="${(ox + x * ech).toFixed(1)}" y="${H - 3}" text-anchor="middle">${fmt(x, x < 1 ? 1 : 0)} m</text>`;
    const b = e.boite.public;
    const boite = `<rect class="emf-boite" x="${ox}" y="${(oy - b.demiLargeur * ech).toFixed(1)}" width="${(b.profondeur * ech).toFixed(1)}" height="${(2 * b.demiLargeur * ech).toFixed(1)}"/>`;
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="8" y="11" class="mimo-titre">Vue de dessus (à la hauteur du maximum)</text>${grille}${poly(pts.public, 'emf-public')}${boite}${poly(pts.travailleurs, 'emf-trav')}<rect class="emf-panneau" x="${ox - 4}" y="${oy - 8}" width="4" height="16"/><text x="${W - 8}" y="30" text-anchor="end" class="emf-l-pub">public</text><text x="${W - 8}" y="42" text-anchor="end" class="emf-l-trav">travailleurs</text></svg>`;
  }
  /** Exposition au sol (1,5 m) le long de l'axe, en % du niveau de référence du public (échelle logarithmique). */
  function emfSol(e) {
    const W = 360;
    const H = 230;
    const g = { l: 40, r: 8, t: 18, b: 26 };
    const lx = (x) => g.l + ((Math.log10(x) - Math.log10(2)) / (Math.log10(2000) - Math.log10(2))) * (W - g.l - g.r);
    const top = Math.max(100, Math.pow(10, Math.ceil(Math.log10(Math.max(e.solMaxPct, 1e-3)))));
    const bas = top / 1e4;
    const ly = (v) => g.t + ((Math.log10(top) - Math.log10(Math.max(bas, Math.min(top, v)))) / 4) * (H - g.t - g.b);
    let grille = '';
    for (let v = top; v >= bas * 0.999; v /= 10) grille += `<line class="dt-grille" x1="${g.l}" x2="${W - g.r}" y1="${ly(v).toFixed(1)}" y2="${ly(v).toFixed(1)}"/><text x="${g.l - 4}" y="${(ly(v) + 3).toFixed(1)}" text-anchor="end">${v >= 1 ? fmt(v, 0) : String(+v.toPrecision(1)).replace('.', ',')} %</text>`;
    for (const x of [2, 10, 100, 1000]) grille += `<line class="dt-grille" y1="${g.t}" y2="${H - g.b}" x1="${lx(x).toFixed(1)}" x2="${lx(x).toFixed(1)}"/><text x="${lx(x).toFixed(1)}" y="${H - g.b + 12}" text-anchor="middle">${fmt(x, 0)} m</text>`;
    const ligne = `<polyline class="mimo-diag" fill="none" points="${e.sol.map((q) => `${lx(q.x).toFixed(1)},${ly(q.pct).toFixed(1)}`).join(' ')}"/>`;
    const limite = `<line class="mimo-maxi" x1="${g.l}" x2="${W - g.r}" y1="${ly(100).toFixed(1)}" y2="${ly(100).toFixed(1)}"/>`;
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="${g.l}" y="11" class="mimo-titre">Exposition au sol (public, antenne à ${fmt(e.hauteurM, 0)} m)</text>${grille}${limite}${ligne}<text x="${W - g.r}" y="${H - 3}" text-anchor="end">distance au pied du pylône</text></svg>`;
  }
  /** Fenêtre des antennes actives réglée comme le panneau de l'équipement, faisceau vers son premier terminal. */
  function openMimoPour(n) {
    const a = antenneCfg(n);
    if (!a) return;
    mimoUi.id = a.cfg.id;
    mimoUi.tiltE = a.cfg.inclinaisonElecDeg;
    mimoUi.tiltM = a.reglage.inclinaisonMecaDeg;
    mimoUi.puissanceW = a.puissanceW;
    mimoUi.pertesDb = null;
    const l = radioLinksOf(n).find((x) => x.state && x.state.up && ((x.state.mimo && x.state.mimo.direction) || (x.state.cell && x.state.cell.direction)));
    const dir = l ? (l.state.mimo ? l.state.mimo.direction : l.state.cell.direction) : null;
    mimoUi.pointe = !!dir;
    if (dir) {
      mimoUi.az = U.clamp(Math.round(dir.azDeg), -60, 60);
      mimoUi.el = U.clamp(Math.round(dir.elDeg * 2) / 2, -30, 10);
    }
    openMimo();
  }
  function renderForm(container, target, fields, onChange) {
    const visible = fields.filter((f) => (!f.diag || (S.mode === 'diag' && !S.locked)) && (!f.when || f.when()));
    for (const f of visible) {
      const row = document.createElement('div');
      row.className = 'field' + (f.kind === 'info' ? ' readonly' : '');
      const lab = document.createElement('label');
      lab.textContent = f.label;
      row.appendChild(lab);
      if (f.kind === 'info') {
        const v = document.createElement('div');
        v.className = 'val';
        v.textContent = f.value();
        row.appendChild(v);
      } else if (f.kind === 'button') {
        const b = document.createElement('button');
        b.className = 'btn btn-xs';
        b.type = 'button';
        b.textContent = f.texte;
        if (f.id) b.id = f.id;
        b.addEventListener('click', f.action);
        row.appendChild(b);
      } else if (f.kind === 'check') {
        const box = document.createElement('div');
        box.className = 'inline';
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = !!target[f.key];
        c.addEventListener('change', () => onChange(f, c.checked, true));
        box.appendChild(c);
        row.appendChild(box);
      } else if (f.kind === 'select') {
        const s = document.createElement('select');
        for (const [v, t] of f.options) {
          const o = document.createElement('option');
          o.value = v;
          o.textContent = t;
          s.appendChild(o);
        }
        s.value = String(target[f.key] === undefined ? (f.defaut !== undefined ? (typeof f.defaut === 'function' ? f.defaut() : f.defaut) : '') : target[f.key]);
        s.addEventListener('change', () => onChange(f, s.value, true));
        row.appendChild(s);
      } else if (f.kind === 'range') {
        const box = document.createElement('div');
        box.className = 'inline';
        const r = document.createElement('input');
        r.type = 'range';
        r.min = f.min;
        r.max = f.max;
        r.step = f.step;
        r.value = num(target[f.key], f.defaut !== undefined ? f.defaut : f.min);
        // Saisie numérique synchronisée avec le curseur
        const nb = document.createElement('input');
        nb.type = 'number';
        nb.className = 'range-num';
        nb.min = f.min;
        nb.max = f.max;
        nb.step = f.step;
        nb.value = num(target[f.key], f.defaut !== undefined ? f.defaut : f.min);
        r.addEventListener('input', () => {
          nb.value = r.value;
          onChange(f, num(r.value), false);
        });
        r.addEventListener('change', () => onChange(f, num(r.value), true));
        nb.addEventListener('change', () => {
          const v = U.clamp(num(nb.value, num(target[f.key], f.min)), num(f.min), num(f.max));
          nb.value = v;
          r.value = v;
          onChange(f, v, true);
        });
        box.appendChild(r);
        box.appendChild(nb);
        if (f.unit) {
          const u = document.createElement('span');
          u.className = 'unit';
          u.textContent = f.unit;
          box.appendChild(u);
        }
        row.appendChild(box);
      } else {
        const box = document.createElement('div');
        box.className = 'inline';
        const i = document.createElement('input');
        i.type = f.kind === 'number' ? 'number' : 'text';
        if (f.kind === 'number') {
          i.min = f.min;
          i.max = f.max;
          i.step = f.step;
        }
        if (f.placeholder) i.placeholder = f.placeholder;
        i.value = target[f.key] === undefined ? (f.defaut !== undefined ? f.defaut : '') : target[f.key];
        i.addEventListener('change', () => {
          let v = i.value;
          if (f.kind === 'number') {
            v = U.clamp(num(v, num(target[f.key])), f.min, f.max);
            i.value = v;
          }
          onChange(f, v, true);
        });
        box.appendChild(i);
        if (f.unit) {
          const u = document.createElement('span');
          u.className = 'unit';
          u.textContent = f.unit;
          box.appendChild(u);
        }
        row.appendChild(box);
      }
      if (f.hint) {
        const h = document.createElement('div');
        h.className = 'hint';
        h.textContent = f.hint;
        row.appendChild(h);
      }
      container.appendChild(row);
    }
  }

  /** Règle la hauteur d'un pylône (TOWER_MIN_M à TOWER_MAX_M) ; les équipements fixés au sommet suivent. */
  function setTowerHeight(tower, value) {
    const v = U.clamp(Math.round(num(value, 40)), TOWER_MIN_M, TOWER_MAX_M);
    const old = num(tower.props.heightM, 40);
    for (const k of S.topo.nodes) {
      if (k.props.siteId === tower.id && k.props.heightM !== undefined && num(k.props.heightM) >= old - 2.01) k.props.heightM = Math.max(5, v - 2);
    }
    tower.props.heightM = v;
  }
  /** Nombre d'étages d'un immeuble : les équipements du toit suivent la terrasse. */
  function setBuildingFloors(b, floors) {
    const old = siteHeightM(b);
    b.props.floors = U.clamp(Math.round(num(floors, 8)), 0, 60);
    const dh = siteHeightM(b) - old;
    for (const k of S.topo.nodes) if (k.props.siteId === b.id && k.props.heightM !== undefined && num(k.props.heightM) >= old - 0.01) k.props.heightM = Math.max(1, num(k.props.heightM) + dh);
  }
  /**
   * Orientation de l'icône d'une antenne directive vers son correspondant (antenne FH ou Full-Outdoor
   * vers l'autre extrémité du bond, CPE vers sa station de base) : l'icône « regarde » vers la droite ;
   * vers la gauche, elle est retournée (miroir) plutôt que mise à l'envers.
   */
  function aimTransform(n) {
    if (!['antenna', 'fullOutdoor', 'blrCpe'].includes(n.type)) return null;
    const media = n.type === 'blrCpe' ? ['blr'] : ['fh'];
    const peer = neighbors(n, media)[0];
    if (!peer) return null;
    const a = vpos(n);
    const b = vpos(peer.node);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 1) return null;
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    return dx >= 0 ? `rotate(${deg.toFixed(1)})` : `rotate(${(deg - 180).toFixed(1)}) scale(-1 1)`;
  }
  /** Hauteur max de fixation d'un équipement selon son support. */
  function mountMaxHeight(n) {
    const s = siteOf(n);
    if (s && s.type === 'tower') return siteHeightM(s);
    if (s && s.type === 'building') return siteHeightM(s) + 10;
    return TOWER_MAX_M + 10;
  }
  function mountHint(n) {
    const s = siteOf(n);
    if (s && s.type === 'tower') return `Limitée à la hauteur du pylône « ${s.name} » (${fmt(siteHeightM(s), 0)} m) : pour monter plus haut, augmentez la hauteur du pylône (max ${TOWER_MAX_M} m).`;
    if (s && s.type === 'building') return `Mât sur le toit de « ${s.name} » (toit à ${fmt(siteHeightM(s), 0)} m, mât de 10 m max).`;
    return 'Équipement non fixé : hauteur au-dessus du sol.';
  }

  let historyArmed = false;
  function onNodeFieldChange(n, f, value, committed) {
    if (S.locked && committed !== false) journalAdd({ kind: 'config', target: n.id, name: n.name, key: f.key });
    if (!historyArmed) {
      pushHistory();
      historyArmed = true;
    }
    if (committed) historyArmed = false;
    const numericSelect = ['diameterM', 'dishM', 'hpaW', 'powerW', 'sectorDeg'];
    if (f.kind === 'select' && numericSelect.includes(f.key)) value = num(value);
    if (f.key === 'channelMHz' || f.key === 'nrCanalMHz' || f.key === 'couchesMax') value = num(value);
    if (f.key === 'muMimo') stat('mimo_precodage');
    if (f.key === 'pilotesCellules' && num(value, 0) > 0) stat('mimo_pilotes');
    if (f.key === 'prefix' || f.key === 'vlan' || f.key === 'accessVlan') value = Math.round(num(value));
    if (n.type === 'tower' && f.key === 'heightM') {
      setTowerHeight(n, value);
      value = n.props.heightM;
    }
    if (isSite(n) && f.key === 'coordMode' && value === 'manual' && n.props.coordMode !== 'manual') {
      // Passage en coordonnées réelles : on part de la position actuelle sur le plan
      const g = geoOf(n);
      n.props.lat = Math.round(g.lat * 1e6) / 1e6;
      n.props.lon = Math.round(g.lon * 1e6) / 1e6;
    }
    if (isSite(n) && (f.key === 'lat' || f.key === 'lon')) {
      const v = PROJET.lireAngle(value, f.key);
      if (v === null) {
        if (committed) toast(`${f.key === 'lat' ? 'Latitude' : 'Longitude'} illisible : degrés décimaux (12,3653) ou degrés, minutes, secondes (12°21'55" N).`, 'error');
        return;
      }
      value = Math.round(v * 1e7) / 1e7;
    }
    n.props[f.key] = value;
    // Antenne active (Massive MIMO) : retour à l'antenne passive = réglages retirés (fichier et calcul historiques) ;
    // autre panneau : inclinaison électrique, puissance et canal de la nouvelle configuration
    if (f.key === 'antenne' && (n.type === 'gnodeb' || n.type === 'blrBts')) {
      for (const k of ['inclinaisonElecDeg', 'puissanceW', 'nrCanalMHz', 'couchesMax']) delete n.props[k];
      if (value === 'passive' || !value) {
        delete n.props.antenne;
        for (const k of ['inclinaisonMecaDeg', 'muMimo', 'pilotesCellules', 'pilotesEcartDb']) delete n.props[k];
        if (n.type === 'gnodeb') delete n.props.azimuthDeg;
      } else stat('mimo_antenne');
    }
    // Cohérences
    if (n.type === 'odu' || n.type === 'fullOutdoor') {
      const band = RP.getFhBand(n.props.band);
      if (!band.channels.includes(num(n.props.channelMHz))) n.props.channelMHz = band.channels.includes(28) ? 28 : band.channels[0];
      if (n.props.txPowerDbm > band.txMax) n.props.txPowerDbm = band.txMax;
    }
    if (n.type === 'blrBts') {
      const band = RP.getBlrBand(n.props.band);
      if (!band.channels.includes(num(n.props.channelMHz))) n.props.channelMHz = band.channels[0];
      if (n.props.txPowerDbm > band.txMax) n.props.txPowerDbm = band.txMax;
      const ca = n.props.antenne && MBV.Mimo.CONFIGS.find((c) => c.id === n.props.antenne);
      if (ca && Math.abs(ca.fGHz - band.f) > 1) {
        for (const k of ['antenne', 'inclinaisonElecDeg', 'inclinaisonMecaDeg', 'puissanceW', 'muMimo', 'couchesMax', 'pilotesCellules', 'pilotesEcartDb']) delete n.props[k];
        toast(`L’antenne active ${ca.id} ne convient pas à la bande ${fmt(band.f, 1)} GHz : antenne de secteur rétablie.`, 'info');
      }
    }
    if (n.type === 'satellite') {
      clampPos(n);
      if (['orbit', 'satsPerPlane', 'motion', 'passMaxElevDeg'].includes(f.key)) {
        delete S.suivi.hist[n.id];
        delete S.suivi.track[n.id];
      }
    }
    if (n.type === 'd2dSat') {
      if (['reuse', 'satsPerPlane'].includes(f.key)) n.props[f.key] = num(value);
      clampPos(n);
      if (['profile', 'satsPerPlane', 'motion', 'passMaxElevDeg'].includes(f.key)) {
        delete S.suivi.hist[n.id];
        delete S.suivi.track[n.id];
        delete S.suivi.vis[n.id];
      }
    }
    if (f.key === 'ulTonesKHz') n.props.ulTonesKHz = num(value);
    if (n.type === 'gnodeb' && f.key === 'cellChannelMHz') n.props.cellChannelMHz = num(value);
    if (n.type === 'vsatAntenna' && f.key === 'autoPoint' && value === false) {
      // Pré-remplit les champs de pointage avec des valeurs arrondies (à corriger par l'élève)
      const lk = radioLinksOf(n)[0];
      if (lk && lk.state && lk.state.ideal && !n.props.azimuthDeg && !n.props.elevationDeg) {
        n.props.azimuthDeg = Math.round(lk.state.ideal.azimuth);
        n.props.elevationDeg = Math.round(lk.state.ideal.elevation);
        n.props.skewDeg = 0;
      }
    }
    if (f.key === 'failed') log(value ? `⚠ Panne simulée sur « ${n.name} ».` : `✔ « ${n.name} » réparé.`, value ? 'warn' : 'ok');
    // Champ dont dépend l'affichage d'autres champs : inspecteur redessiné
    if (committed && (f.kind === 'select' || f.kind === 'check' || f.key === 'pilotesCellules')) changer('reglage');
    else differer('reglage', { keepInspector: true });
  }
  function onLinkFieldChange(l, f, value, committed) {
    if (S.locked && committed !== false) journalAdd({ kind: 'config', target: l.id, name: linkName(l), key: f.key });
    if (!historyArmed) {
      pushHistory();
      historyArmed = true;
    }
    if (committed) historyArmed = false;
    if (f.key === 'capacityMbps' || f.key === 'sdSpacingM') value = num(value);
    l.props[f.key] = value;
    if (f.key === 'cut') log(value ? `✂ Lien « ${linkName(l)} » coupé.` : `✔ Lien « ${linkName(l)} » rétabli.`, value ? 'warn' : 'ok');
    changer('reglage');
  }

  function renderInspector(opts = {}) {
    const sel = S.selection;
    const title = $('#insp-title');
    const sub = $('#insp-subtitle');
    let node = null;
    let link = null;
    if (sel && sel.kind === 'node') node = nodeById(sel.id);
    if (sel && sel.kind === 'link') link = linkById(sel.id);
    if (!node && !link) {
      S.selection = null;
      title.textContent = 'Inspecteur';
      sub.textContent = 'Aucune sélection';
      if (!opts.keepProps) {
        poser(ipaneProps, html`<div class="empty-state"><svg><use href="#ico-select"/></svg><p>Sélectionnez un équipement ou un lien sur le canevas pour afficher et modifier ses paramètres.</p></div>${brut(projectSettingsHtml())}`);
        bindProjectSettings();
      }
    } else if (node) {
      title.textContent = node.name;
      sub.textContent = (CATALOG[node.type] ? CATALOG[node.type].label : node.type) + (siteOf(node) ? ' · sur ' + siteOf(node).name : '');
      if (!opts.keepProps) renderNodeProps(node);
      else refreshInfoFields();
    } else {
      title.textContent = linkName(link);
      sub.textContent = MEDIUM_LABEL[link.medium] || link.medium;
      if (!opts.keepProps) renderLinkProps(link);
    }
    const rl = node ? primaryRadioLink(node) : link && RADIO_MEDIA.includes(link.medium) ? link : null;
    renderBudget(rl, node);
    renderProfile(rl);
    renderNetworkPane();
    $$('.itab').forEach((t) => {
      if (t.dataset.itab === 'budget' || t.dataset.itab === 'profile') t.classList.toggle('has-data', !!rl);
    });
  }
  function primaryRadioLink(n) {
    if (['antenna', 'fullOutdoor', 'blrBts', 'blrCpe', 'vsatAntenna', 'hub', 'satellite'].includes(n.type)) return radioLinksOf(n)[0] || null;
    if (isD2dTerm(n)) {
      const ls = radioLinksOf(n);
      return ls.find((l) => l.state && l.state.up) || ls.find((l) => l.medium === 'd2d') || ls[0] || null;
    }
    if (n.type === 'd2dSat') return radioLinksOf(n).find((l) => l.medium === 'd2d') || radioLinksOf(n)[0] || null;
    if (n.type === 'ntnGateway' || n.type === 'gnodeb') return radioLinksOf(n)[0] || null;
    if (n.type === 'odu') {
      const ant = neighborOfType(n, 'antenna', ['if']);
      return ant ? radioLinksOf(ant)[0] || null : null;
    }
    if (n.type === 'idu') {
      const odu = neighborOfType(n, 'odu', ['if']);
      const ant = odu ? neighborOfType(odu, 'antenna', ['if']) : null;
      return ant ? radioLinksOf(ant)[0] || null : null;
    }
    if (n.type === 'buc' || n.type === 'lnb') {
      const ant = neighborOfType(n, 'vsatAntenna', ['coax']);
      return ant ? radioLinksOf(ant)[0] || null : null;
    }
    if (n.type === 'vsatModem') {
      for (const c of neighbors(n, ['coax'])) {
        const ant = neighborOfType(c.node, 'vsatAntenna', ['coax']);
        if (ant && radioLinksOf(ant)[0]) return radioLinksOf(ant)[0];
      }
    }
    if (isSite(n)) {
      const kid = S.topo.nodes.find((x) => x.props.siteId === n.id && radioLinksOf(x).length);
      return kid ? radioLinksOf(kid)[0] : null;
    }
    return null;
  }

  function renderNodeProps(n) {
    poser(ipaneProps, '');
    const site = siteOf(n);
    if (site) {
      const m = document.createElement('div');
      m.className = 'mount-info';
      poser(m, html`<span>Fixé sur <b>${(site.name)}</b> (${site.type === 'tower' ? 'pylône ' + fmt(siteHeightM(site), 0) + ' m' : 'immeuble ' + fmt(siteHeightM(site), 0) + ' m'})</span>`);
      const b = document.createElement('button');
      b.className = 'btn btn-xs';
      b.textContent = 'Détacher';
      b.onclick = () => {
        pushHistory();
        delete n.props.siteId;
        n.x += 60;
        changer('position');
      };
      m.appendChild(b);
      ipaneProps.appendChild(m);
    } else if (MOUNTABLE.includes(n.type)) {
      const m = document.createElement('div');
      m.className = 'small-muted';
      m.style.marginBottom = '10px';
      m.textContent = 'Astuce : glissez cet équipement sur un pylône ou un immeuble pour l’y fixer.';
      ipaneProps.appendChild(m);
    }
    const sec = document.createElement('div');
    sec.className = 'section';
    poser(sec, html`<div class="section-title">Identification</div>`);
    renderForm(sec, n, [{ key: 'name', label: 'Nom', kind: 'text' }], (f, v) => {
      pushHistory();
      n.name = String(v).trim() || n.name;
      changer('reglage');
    });
    ipaneProps.appendChild(sec);
    const sec2 = document.createElement('div');
    sec2.className = 'section';
    poser(sec2, html`<div class="section-title">Paramètres</div>`);
    sec2.dataset.infoHost = '1';
    renderForm(sec2, n.props, fieldsFor(n), (f, v, c) => onNodeFieldChange(n, f, v, c));
    ipaneProps.appendChild(sec2);
    // Problèmes détectés sur les liens de l'équipement
    const issues = [];
    for (const l of S.topo.links.filter((x) => x.a === n.id || x.b === n.id)) for (const i of (l.state && l.state.issues) || []) issues.push(i);
    if (issues.length) ipaneProps.appendChild(issuesBlock(issues));
    if (S.mode === 'diag' && !isSite(n) && n.type !== 'satellite' && n.type !== 'd2dSat') {
      const lw = document.createElement('div');
      lw.className = 'section';
      poser(lw, html`<div class="section-title">Voyants</div>${brut(ledsHtml(n))}`);
      ipaneProps.appendChild(lw);
      if (PN().interventionsFor(n).length) ipaneProps.appendChild(interventionBox(n));
    }
    
    const actions = document.createElement('div');
    actions.className = 'btn-row';
    const del = document.createElement('button');
    del.className = 'btn btn-xs btn-danger';
    del.textContent = 'Supprimer';
    del.onclick = () => deleteNode(n.id);
    actions.appendChild(del);
    if (isEndpoint(n)) {
      const pf = document.createElement('button');
      pf.className = 'btn btn-xs';
      pf.textContent = 'Ping depuis ce terminal…';
      pf.onclick = () => {
        setTool('ping');
        S.pending = n;
        render();
      };
      actions.appendChild(pf);
    }
    ipaneProps.appendChild(actions);
  }
  function refreshInfoFields() {
    // Mise à jour légère : on ne reconstruit pas le formulaire pendant une saisie
    const n = S.selection && nodeById(S.selection.id);
    if (!n) return;
    const host = ipaneProps.querySelector('[data-info-host]');
    if (!host) return;
    const infos = fieldsFor(n).filter((f) => f.kind === 'info' && (!f.when || f.when()));
    const rows = host.querySelectorAll('.field.readonly .val');
    infos.forEach((f, i) => {
      if (rows[i]) rows[i].textContent = f.value();
    });
  }
  function issuesBlock(issues) {
    const ul = document.createElement('ul');
    ul.className = 'issue-list';
    const seen = new Set();
    for (const i of issues) {
      if (seen.has(i.text)) continue;
      seen.add(i.text);
      const li = document.createElement('li');
      li.className = i.level || 'warn';
      li.textContent = i.text;
      ul.appendChild(li);
    }
    return ul;
  }

  function renderLinkProps(l) {
    poser(ipaneProps, '');
    const st = l.state || {};
    const head = document.createElement('div');
    head.className = 'section';
    const a = nodeById(l.a);
    const b = nodeById(l.b);
    poser(head, html`<div class="section-title">Liaison</div>
      <div class="field readonly"><label>Type</label><div class="val">${(MEDIUM_LABEL[l.medium] || l.medium)}</div></div>
      <div class="field readonly"><label>Extrémités</label><div class="val">${(a.name)} ↔ ${(b.name)}</div></div>
      ${RADIO_MEDIA.includes(l.medium) ? html`<div class="field readonly"><label>État</label><div class="val"><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span></div></div>` : html`<div class="field readonly"><label>État</label><div class="val"><span class="status-pill ${st.up ? 'ok' : 'err'}">${st.up ? 'En service' : 'Hors service'}</span></div></div>`}
      ${st.distanceKm ? html`<div class="field readonly"><label>Distance</label><div class="val">${fmt(st.distanceKm, 2)} km</div></div>` : ''}
      <div class="field readonly"><label>Débit disponible</label><div class="val">${fmt(st.capacityMbps || 0, 1)} Mbit/s${st.capacityDir && Math.abs(st.capacityDir.ab - st.capacityDir.ba) > 0.5 ? ` (${fmt(st.capacityDir.ab, 1)} / ${fmt(st.capacityDir.ba, 1)})` : ''}</div></div>`);
    ipaneProps.appendChild(head);
    const load = S.analysis && S.analysis.linkLoads[l.id];
    if (load) {
      const u = document.createElement('div');
      u.className = 'section';
      const pct = Math.min(100, load.utilisation * 100);
      poser(u, html`<div class="section-title">Charge</div><div class="gauge ${pct > 95 ? 'err' : pct > 75 ? 'warn' : ''}"><span style="width:${pct}%"></span></div><div class="small-muted" style="margin-top:4px">${fmt(load.utilisation * 100, 0)} % · ${fmt(load.ab, 1)} Mbit/s →, ${fmt(load.ba, 1)} Mbit/s ←</div>`);
      ipaneProps.appendChild(u);
    }
    const sec = document.createElement('div');
    sec.className = 'section';
    poser(sec, html`<div class="section-title">Paramètres</div>`);
    renderForm(sec, l.props, linkFieldsFor(l), (f, v, c) => onLinkFieldChange(l, f, v, c));
    ipaneProps.appendChild(sec);
    if (st.issues && st.issues.length) ipaneProps.appendChild(issuesBlock(st.issues));
    if (S.mode === 'diag' && PN().interventionsFor(l).length) ipaneProps.appendChild(interventionBox(l));
    
    const actions = document.createElement('div');
    actions.className = 'btn-row';
    const del = document.createElement('button');
    del.className = 'btn btn-xs btn-danger';
    del.textContent = 'Supprimer le lien';
    del.onclick = () => deleteLink(l.id);
    actions.appendChild(del);
    if (S.mode === 'diag') {
      const cut = document.createElement('button');
      cut.className = 'btn btn-xs';
      cut.textContent = l.props.cut ? 'Rétablir le lien' : 'Couper le lien';
      cut.onclick = () => handleLinkClickTool(l);
      actions.appendChild(cut);
    }
    ipaneProps.appendChild(actions);
  }
  function handleLinkClickTool(l) {
    pushHistory();
    l.props.cut = !l.props.cut;
    log(l.props.cut ? `✂ Lien « ${linkName(l)} » coupé.` : `✔ Lien « ${linkName(l)} » rétabli.`, l.props.cut ? 'warn' : 'ok');
    changer('pannes');
  }

  function projectSettingsHtml() {
    const st = S.topo.settings;
    let teacherHtml = '';
    
    return html`<div class="section" style="margin-top:6px"><div class="section-title">Projet</div>
      <div class="field"><label>Titre</label><input type="text" id="set-title" value="${(st.title)}"></div>
      <div class="field"><label>Origine du plan (lat.)</label><div class="inline"><input type="number" id="set-lat" step="0.01" value="${num(st.refLat, REF.lat)}"><span class="unit">° N</span></div></div>
      <div class="field"><label>Origine du plan (long.)</label><div class="inline"><input type="number" id="set-lon" step="0.01" value="${num(st.refLon, REF.lon)}"><span class="unit">° E</span></div></div>
      <div class="hint small-muted">L’origine (x = 0, horizon) sert à calculer les coordonnées des stations VSAT placées sur le plan. Par défaut : Ouagadougou.</div></div>
      <div class="section"><div class="section-title">Révisions du projet</div>
      <div class="small-muted" id="rev-resume">…</div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-revisions" title="Figer l’état du projet sous un indice (A, B, …) avec ses résultats, comparer, restaurer">Révisions…</button><button class="btn btn-xs" id="set-verifier" title="Contrôler un projet reçu sans l’ouvrir : intégrité des indices, signatures des visas, recalcul des résultats figés, empreinte d’un dossier imprimé">Vérifier un projet reçu…</button></div></div>
      ${brut(propagationSettingsHtml())}
      <div class="section"><div class="section-title">Mesures de terrain</div>
      <div class="small-muted" id="mes-resume">…</div>
      <div class="small-muted" id="dt-resume">…</div>
      <div class="small-muted" id="jrn-resume">…</div>
      <div class="inline" style="margin-top:4px"><input type="checkbox" id="set-recale" ${st.modeleRecale ? 'checked' : ''}><label for="set-recale" class="small-muted">utiliser les modèles recalés sur les mesures en roulant</label></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-mesures" title="Importer ou saisir des relevés RSL des bonds FH (CSV, Excel), les comparer au calcul">Relevés RSL…</button><button class="btn btn-xs" id="set-parcours" title="Importer des mesures en roulant (drive test) d’une cellule 4G ou d’une station BLR, les voir sur le plan, les comparer au calcul">Mesures en roulant…</button><button class="btn btn-xs" id="set-journaux" title="Importer l’historique du niveau reçu d’un bond FH (compteurs du NMS, échantillons), le comparer à la distribution des évanouissements de la P.530">Journaux de supervision…</button></div></div>
      <div class="section"><div class="section-title">Altitudes du terrain (MNT)</div>
      <div class="field"><label>Relief du terrain</label><select id="set-relief"><option value="dessine" ${st.relief === 'reel' ? '' : 'selected'}>Dessiné sur le plan (sol plat, obstacles)</option><option value="reel" ${st.relief === 'reel' ? 'selected' : ''}>Réel (altitudes importées, MNT)</option></select></div>
      <div class="small-muted" id="mnt-resume">…</div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-sites-import" title="Créer ou placer des pylônes et immeubles d’après un fichier CSV ou Excel (nom ; latitude ; longitude ; altitude ; hauteur ; type) ou les repères d’un fichier Google Earth (.kml, .kmz)">Importer des sites…</button><input type="file" id="sites-file" accept=".csv,.txt,.xlsx,.kml,.kmz" hidden><button class="btn btn-xs" id="set-sites-export" title="Enregistrer les pylônes et immeubles du projet avec leurs coordonnées (CSV)">Exporter les sites</button></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-mnt" title="Importer des tuiles SRTM ou Copernicus, les supprimer, lire l’altitude d’un point">Gérer les altitudes…</button></div></div>
      <div class="section"><div class="section-title">Fond de carte (hors ligne)</div>
      <div class="field"><label>Relief ombré</label><div class="inline"><input type="checkbox" id="set-fond-relief" ${st.fond && st.fond.relief ? 'checked' : ''}><span class="small-muted">teintes et ombrage d’après les altitudes importées</span></div></div>
      <div class="field"><label>Palette du relief</label><select id="set-fond-palette">${(MBV.Carte ? MBV.Carte.PALETTES : []).map((p) => html`<option value="${p}" ${((st.fond && st.fond.palette) || 'hypsometrique') === p ? 'selected' : ''}>${(MBV.Carte.PALETTE_LIBELLE[p])}</option>`)}</select></div>
      <div class="field"><label>Ombrage</label><div class="inline"><input type="range" id="set-fond-ombrage" min="0" max="${MBV.Carte ? MBV.Carte.OMBRAGE_MAX : 10}" step="0.5" value="${st.fond && st.fond.ombrage !== undefined ? st.fond.ombrage : MBV.Carte ? MBV.Carte.OMBRAGE_DEFAUT : 3}" title="Exagération verticale de l’ombrage : 0 = teintes seules, 3 par défaut"><span class="unit" id="set-fond-ombrage-v">${fmt(st.fond && st.fond.ombrage !== undefined ? st.fond.ombrage : MBV.Carte ? MBV.Carte.OMBRAGE_DEFAUT : 3, 1)}</span></div></div>
      <div class="field"><label>Carte importée</label><select id="set-fond-carte"><option value="">Aucune</option></select></div>
      <div class="field"><label>Carte routière (paquet OSM)</label><select id="set-fond-vecteurs"><option value="">Aucune</option></select></div>
      <div class="field"><label>Opacité du fond</label><div class="inline"><input type="range" id="set-fond-opacite" min="0.1" max="1" step="0.05" value="${num(st.fond && st.fond.opacite, 0.6)}"></div></div>
      <div class="field"><label>Quadrillage</label><select id="set-fond-quadrillage" title="Lignes et cotes de coordonnées sur le plan : latitude / longitude ou UTM (WGS 84)"><option value="" ${st.fond && st.fond.quadrillage ? '' : 'selected'}>Aucun</option><option value="geo" ${st.fond && st.fond.quadrillage === 'geo' ? 'selected' : ''}>Latitude / longitude</option><option value="utm" ${st.fond && st.fond.quadrillage === 'utm' ? 'selected' : ''}>UTM (km)</option></select></div>
      <div class="field"><label>Courbes de niveau</label><select id="set-fond-courbes" title="Courbes de niveau d’après les altitudes importées ; une courbe sur ${MBV.Carte ? MBV.Carte.MAITRESSE : 5} (maîtresse) est épaissie et cotée">${brut(courbesOptions(st.fond && st.fond.courbes))}</select></div>
      <div class="small-muted" id="fond-etat">${(fondActif() ? fondEtatTexte() : '')}</div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-cartes" title="Importer un paquet de carte OpenStreetMap (.mbvcarte) ou une carte géoréférencée (image + .pgw / .jgw / .wld, .kml ou .kmz), les supprimer">Gérer les cartes…</button></div></div>
      ${brut(osmSettingsHtml())}
      ${brut(teacherHtml)}
      <div class="section"><div class="section-title">Raccourcis clavier</div>
      <div class="small-muted">V sélection · L lier · F flux · P ping · C panne (Diagnostic) · Suppr supprimer · Ctrl+Z / Ctrl+Y annuler / rétablir · Ctrl+S sauvegarder · + / − / 0 zoom · Échap annuler · molette = zoom · glisser le fond = déplacer la vue</div></div>`;
  }
  function courbesOptions(v) {
    const eq = MBV.Carte ? MBV.Carte.EQUIDISTANCES : [];
    return [['', 'Aucune'], ['auto', 'Automatiques (selon le relief visible)'], ...eq.map((e) => [String(e), `Tous les ${e} m`])].map(([k, t]) => `<option value="${k}" ${(v === true ? 'auto' : v === undefined ? '' : String(v)) === k ? 'selected' : ''}>${t}</option>`).join('');
  }
  function osmSettingsHtml() {
    if (S.examActive) return `<div class="section"><div class="section-title">Fond OpenStreetMap en ligne</div><div class="small-muted">Indisponible pendant un examen.</div></div>`;
    const on = lsGetE(OSM_CLE) === '1';
    return `<div class="section"><div class="section-title">Fond OpenStreetMap en ligne (ce poste)</div>
      <div class="field"><label>Fond en ligne</label><div class="inline"><input type="checkbox" id="set-osm" ${on ? 'checked' : ''}><span class="small-muted">afficher les tuiles d’un serveur de cartes</span></div></div>
      <div class="hint small-muted"><b>Envoi réseau :</b> cette option demande les tuiles de la zone affichée à un serveur externe (qui voit votre adresse IP et la zone consultée). Désactivée par défaut, gardée sur ce poste seulement (jamais dans le projet), absente pendant un examen. Hors connexion : utilisez un paquet de carte.</div>
      <div class="field"><label>Adresse des tuiles</label><input type="text" id="set-osm-url" value="${esc(lsGetE(OSM_URL_CLE) || MBV.Carte.URL_TUILES_OSM)}" spellcheck="false"></div>
      <div class="small-muted" id="osm-etat">${esc(on ? tuiles.message : '')}</div></div>`;
  }
  function propagationSettingsHtml() {
    const st = S.topo.settings;
    const cl = climate();
    const obj = [99.9, 99.95, 99.99, 99.995, 99.999];
    return `<div class="section"><div class="section-title">Propagation et plan de fréquences</div>
      <div class="field"><label>Modèles de propagation</label><select id="set-modeles"><option value="pedagogique" ${st.modeles === 'uit' ? '' : 'selected'}>Pédagogiques (climat choisi ci-dessous)</option><option value="uit" ${st.modeles === 'uit' ? 'selected' : ''}>UIT-R complets (cartes numériques importées)</option></select></div>
      ${st.modeles === 'uit' ? `<div class="hint small-muted">Bonds FH : R0,01 (P.837), trajets multiples P.530-19 (log K, dN75), gaz P.676-13 raie par raie (vapeur d’eau P.836, température P.1510), lus au centre de chaque bond. Carte absente : valeur du climat ci-dessous ou atmosphère de référence (avertissement).</div>` : ''}
      <div class="field"><label>Climat (disponibilité UIT-R P.530)</label><select id="set-climate">${RP.CLIMATES.map((c) => `<option value="${c.id}" ${c.id === cl.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
      ${
        cl.id === 'custom'
          ? `<div class="field"><label>Gradient de réfractivité dN1</label><div class="inline"><input type="number" id="set-dn1" step="10" value="${cl.dN1}"><span class="unit">N/km</span></div></div>
      <div class="field"><label>Intensité de pluie R0,01</label><div class="inline"><input type="number" id="set-r001" step="5" value="${cl.r001}"><span class="unit">mm/h</span></div></div>`
          : `<div class="hint small-muted">dN1 = ${cl.dN1} N/km · R0,01 = ${cl.r001} mm/h (valeurs indicatives).</div>`
      }
      <div class="field"><label>Objectif de disponibilité</label><select id="set-objective">${obj.map((v) => `<option value="${v}" ${v === cl.objective ? 'selected' : ''}>${fmt(v, 3)} % (${RP.downtimeText(((100 - v) / 100) * 365.25 * 86400)} de coupure / an)</option>`).join('')}</select></div>
      <div class="field"><label>Interférences entre bonds FH</label><div class="inline"><input type="checkbox" id="set-interf" ${st.interference ? 'checked' : ''}><span class="small-muted">calculer le brouillage (plan de fréquences)</span></div></div>
      <div class="small-muted" id="uit-resume">…</div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-uit" title="Importer les cartes numériques des recommandations UIT-R (pluie, hauteur de pluie, réfractivité…), les supprimer, lire leur valeur en un point">Gérer les cartes UIT…</button></div>
      <div class="small-muted" id="cat-resume" style="margin-top:8px">…</div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-catalogue" title="Importer, consulter, modifier, dupliquer, exporter ou supprimer les antennes (.msi, NSMA) et les fiches radio (.csv, .json) des constructeurs ; équipements copiés dans le projet">Gérer les catalogues…</button></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs" id="set-mimo" title="Consulter le diagramme d’une antenne active Massive MIMO (8T8R, 32T32R, 64T64R, 26 GHz) : gain, faisceau pointé, lobes, faisceaux SSB, livre de codes ; ne modifie pas le projet">Antennes actives (Massive MIMO)…</button></div>
      <div class="field" style="margin-top:6px"><label>Équipements dans le fichier</label><div class="inline"><input type="checkbox" id="set-sans-equip" ${st.sansEquipements ? 'checked' : ''}><span class="small-muted">enregistrer le projet <b>sans</b> les antennes et fiches radio des constructeurs (à rouvrir sur un poste qui les a)</span></div></div></div>`;
  }
  function bindProjectSettings() {
    const t = $('#set-title');
    if (!t) return;
    // Résumé des révisions : suivi tant que les réglages du projet sont affichés
    if ($('#rev-resume')) {
      suivreFenetre('revisions', $('#rev-resume'), planifierRevResume);
      planifierRevResume();
    }
    const set = (k, v) => {
      pushHistory();
      S.topo.settings[k] = v;
      changer('reglage');
    };
    
    $('#set-climate').addEventListener('change', (e) => {
      stat('climate_' + e.target.value);
      set('climate', e.target.value);
    });
    $('#set-objective').addEventListener('change', (e) => set('availObjective', num(e.target.value, 99.99)));
    $('#set-modeles').addEventListener('change', (e) => {
      const uit = e.target.value === 'uit';
      stat('modeles_' + (uit ? 'uit' : 'pedagogique'));
      set('modeles', uit ? 'uit' : 'pedagogique');
      log(uit ? 'Modèles UIT-R complets : pluie R0,01, trajets multiples P.530-19 et gaz P.676-13 lus dans les cartes numériques importées sur ce poste, au centre de chaque bond FH.' : 'Modèles pédagogiques : valeurs indicatives du climat choisi.', 'info');
    });
    $('#set-interf').addEventListener('change', (e) => {
      set('interference', e.target.checked);
      log(e.target.checked ? 'Calcul des interférences activé : chaque récepteur FH tient compte des autres émetteurs.' : 'Calcul des interférences désactivé.', 'info');
    });
    if ($('#set-dn1')) $('#set-dn1').addEventListener('change', (e) => set('dN1', num(e.target.value, -300)));
    if ($('#set-r001')) $('#set-r001').addEventListener('change', (e) => set('r001', num(e.target.value, 90)));
    t.addEventListener('change', () => {
      S.topo.settings.title = t.value.trim() || 'Topologie sans titre';
      updateStatusBar();
    });
    $('#set-mnt').addEventListener('click', openTerrain);
    $('#set-fond-relief').addEventListener('change', (e) => reglerFond('relief', e.target.checked || undefined));
    $('#set-fond-palette').addEventListener('change', (e) => reglerFond('palette', e.target.value === 'hypsometrique' ? undefined : e.target.value));
    $('#set-fond-ombrage').addEventListener('input', (e) => ($('#set-fond-ombrage-v').textContent = fmt(Number(e.target.value), 1)));
    $('#set-fond-ombrage').addEventListener('change', (e) => {
      const v = Number(e.target.value);
      reglerFond('ombrage', v === MBV.Carte.OMBRAGE_DEFAUT ? undefined : v);
    });
    $('#set-fond-quadrillage').addEventListener('change', (e) => reglerFond('quadrillage', e.target.value || undefined));
    $('#set-fond-courbes').addEventListener('change', (e) => reglerFond('courbes', e.target.value === '' ? undefined : e.target.value === 'auto' ? true : Number(e.target.value)));
    $('#set-fond-carte').addEventListener('change', (e) => reglerFond('carte', e.target.value || undefined));
    $('#set-fond-opacite').addEventListener('input', (e) => {
      if (!S.topo.settings.fond) return;
      S.topo.settings.fond.opacite = num(e.target.value, 0.6);
      renderBackground();
    });
    $('#set-fond-vecteurs').addEventListener('change', (e) => reglerFond('vecteurs', e.target.value || undefined));
    $('#set-cartes').addEventListener('click', openCartes);
    remplirChoixCartes();
    if ($('#set-osm')) {
      $('#set-osm').addEventListener('change', (e) => {
        lsSetE(OSM_CLE, e.target.checked ? '1' : null);
        stat(e.target.checked ? 'osm_en_ligne' : 'osm_hors_ligne');
        log(e.target.checked ? `Fond OpenStreetMap en ligne activé sur ce poste : tuiles demandées à ${osmUrl().replace(/^https?:\/\/([^/]+).*$/, '$1')}.` : 'Fond OpenStreetMap en ligne désactivé : plus aucune tuile demandée.', 'info');
        planifierTuiles();
      });
      $('#set-osm-url').addEventListener('change', (e) => {
        const v = e.target.value.trim();
        try {
          if (v && v !== MBV.Carte.URL_TUILES_OSM) lsSetE(OSM_URL_CLE, MBV.Carte.controlerUrlTuiles(v));
          else lsSetE(OSM_URL_CLE, null);
          $('#osm-etat').textContent = '';
          viderTuiles();
          planifierTuiles();
        } catch (err) {
          $('#osm-etat').textContent = 'Refusée : ' + err.message + '.';
          e.target.value = osmUrl();
        }
      });
    }
    $('#set-sites-import').addEventListener('click', () => $('#sites-file').click());
    $('#sites-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importerSites(f);
    });
    $('#set-sites-export').addEventListener('click', exporterSites);
    $('#set-relief').addEventListener('change', (e) => {
      const reel = e.target.value === 'reel';
      set('relief', reel ? 'reel' : 'dessine');
      log(reel ? 'Relief réel : les profils FH et BLR suivent les altitudes importées (MNT), diffraction UIT-R P.526 (delta-Bullington). Les collines dessinées sont ignorées ; immeubles et forêts restent.' : 'Relief dessiné : sol plat entre les sites, obstacles du plan.', 'info');
    });
    terrainResume();
    $('#set-uit').addEventListener('click', openCartesUit);
    uitResume();
    $('#set-catalogue').addEventListener('click', openCatalogues);
    $('#set-mimo').addEventListener('click', openMimo);
    $('#set-revisions').addEventListener('click', openRevisions);
    $('#set-verifier').addEventListener('click', () => openVerifier());
    revResume();
    $('#set-mesures').addEventListener('click', () => openMesures());
    $('#set-parcours').addEventListener('click', openParcours);
    $('#set-journaux').addEventListener('click', () => openJournaux());
    mesResume();
    dtResume();
    jrnResume();
    $('#set-recale').addEventListener('change', (e) => activerRecalage(e.target.checked));
    $('#set-sans-equip').addEventListener('change', (e) => {
      if (e.target.checked) S.topo.settings.sansEquipements = true;
      else delete S.topo.settings.sansEquipements;
      log(e.target.checked ? 'Le fichier du projet sera enregistré sans les antennes ni les fiches radio des constructeurs : il faudra les importer sur le poste qui l’ouvrira.' : 'Le fichier du projet contiendra une copie des antennes et des fiches radio utilisées.', 'info');
    });
    catResume();
    $('#set-lat').addEventListener('change', (e) => {
      S.topo.settings.refLat = num(e.target.value, REF.lat);
      changer('reglage');
    });
    $('#set-lon').addEventListener('change', (e) => {
      S.topo.settings.refLon = num(e.target.value, REF.lon);
      changer('reglage');
    });
  }

  /* --- Altitudes du terrain (MNT, terrain.js) : tuiles gardées sur ce poste --- */
  const TERRAIN = MBV.Terrain;
  const casesTexte = (l) => {
    const c = [...new Set(l.flatMap((f) => f.cases))].sort();
    return c.slice(0, 8).join(', ') + (c.length > 8 ? ` … (${c.length} cases)` : '');
  };
  async function terrainResume() {
    const el = $('#mnt-resume');
    if (!el) return;
    if (!TERRAIN || !TERRAIN.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder des altitudes sur le poste.';
      return;
    }
    try {
      const l = await TERRAIN.Stock.liste();
      el.textContent = l.length ? `${l.length} tuile(s) d’altitudes sur ce poste : ${casesTexte(l)}.` : 'Aucune tuile d’altitudes sur ce poste. Importez des tuiles SRTM ou Copernicus : elles restent sur ce poste et servent hors connexion.';
    } catch (e) {
      el.textContent = 'Altitudes indisponibles : ' + e.message + '.';
    }
  }
  function openTerrain() {
    const st = S.topo.settings;
    openDialog(
      'Altitudes du terrain (MNT)',
      `<div class="mnt">
      <p>Importez des <b>tuiles d’altitudes</b> de 1° × 1° : <b>SRTM</b> (<code>.hgt</code>, <code>.hgt.gz</code>, <code>.zip</code>) ou <b>Copernicus GLO-30</b> (GeoTIFF <code>.tif</code>). Elles restent <b>sur ce poste</b>, dans le navigateur, sans aucun envoi, et servent hors connexion. <a href="#" id="mnt-aide">Où trouver les tuiles ?</a></p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="mnt-import">Importer des tuiles…</button><input type="file" id="mnt-file" multiple accept=".hgt,.gz,.zip,.tif,.tiff" hidden><span class="small-muted" id="mnt-etat"></span></div>
      <div id="mnt-liste" style="margin:10px 0"></div>
      ${mntEnLigneHtml()}
      <div class="section-title">Altitude d’un point</div>
      <div class="inline"><label>Lat.</label><input type="number" id="mnt-lat" step="0.0001" value="${num(st.refLat, REF.lat)}" style="width:110px"><span class="unit">° N</span><label>Long.</label><input type="number" id="mnt-lon" step="0.0001" value="${num(st.refLon, REF.lon)}" style="width:110px"><span class="unit">° E</span><button class="btn btn-xs" id="mnt-lire">Lire l’altitude</button></div>
      <div id="mnt-res" class="small-muted" style="margin-top:6px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: terrainResume }]
    );
    $('#mnt-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'mnt');
    });
    $('#mnt-import').addEventListener('click', () => $('#mnt-file').click());
    $('#mnt-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerTuiles(files);
    });
    $('#mnt-lire').addEventListener('click', lireAltitude);
    brancherMntEnLigne();
    terrainListe();
  }
  /* --- Téléchargement facultatif des tuiles d'altitudes (carte façon Pathloss, étape 4) ---
   * Réglage du poste (jamais dans le projet), désactivé par défaut, absent pendant un examen ;
   * seulement sur demande (bouton), cases des sites du projet et de la zone visible. */
  const MNT_CLE = 'mbv-mnt-en-ligne';
  const MNT_URL_CLE = 'mbv-mnt-url';
  const mntEnLigneActif = () => !!TERRAIN && lsGetE(MNT_CLE) === '1' && !S.examActive;
  function mntUrl() {
    try {
      return TERRAIN.controlerUrlMnt(lsGetE(MNT_URL_CLE) || TERRAIN.URL_MNT_EN_LIGNE);
    } catch (e) {
      return TERRAIN.URL_MNT_EN_LIGNE;
    }
  }
  function mntEnLigneHtml() {
    if (!TERRAIN || !TERRAIN.Stock.disponible()) return '';
    if (S.examActive) return `<div class="section-title">Téléchargement en ligne</div><p class="small-muted">Indisponible pendant un examen.</p>`;
    const on = lsGetE(MNT_CLE) === '1';
    return `<div class="section-title">Téléchargement en ligne (ce poste)</div>
      <div class="inline"><input type="checkbox" id="mnt-enligne" ${on ? 'checked' : ''}><label for="mnt-enligne">Autoriser le téléchargement des tuiles manquantes</label></div>
      <p class="hint small-muted"><b>Envoi réseau :</b> chaque case manquante est demandée à un serveur externe (qui voit votre adresse IP et la case demandée), seulement quand vous cliquez sur le bouton ; de 2 à 10 Mo par case. Désactivé par défaut, gardé sur ce poste seulement (jamais dans le projet), absent pendant un examen. Source par défaut : <i>Terrain Tiles</i> (AWS Open Data, d’après SRTM, NASA), 30 m.</p>
      <div class="field"><label>Adresse des tuiles</label><input type="text" id="mnt-url" value="${esc(lsGetE(MNT_URL_CLE) || TERRAIN.URL_MNT_EN_LIGNE)}" spellcheck="false" ${on ? '' : 'disabled'}></div>
      <div class="inline"><button class="btn btn-xs" id="mnt-telecharger" ${on ? '' : 'disabled'} title="Télécharger les cases de 1° des sites du projet et de la zone visible qui n’ont pas de tuile sur ce poste (${TERRAIN.MAX_CASES_EN_LIGNE} au plus)">Télécharger les cases manquantes</button><span class="small-muted" id="mnt-cases"></span></div>`;
  }
  /** Cases de 1° utiles et absentes du poste : sites du projet, puis zone visible (au plus 9 cases de vue). */
  async function casesManquantes() {
    const pts = [];
    for (const n of S.topo.nodes) if (isSite(n)) pts.push(geoOf(n));
    const v = visibleWorld();
    const y0 = Math.max(v.y0, HORIZON_Y);
    if (v.y1 > y0) {
      const cs = [];
      for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) cs.push(M.geoDuPlan(v.x0 + ((v.x1 - v.x0) * i) / 4, y0 + ((v.y1 - y0) * j) / 4));
      if (new Set(cs.map((g) => TERRAIN.nomCase(g.lat, g.lon))).size <= 9) pts.push(...cs);
    }
    const fiches = await TERRAIN.Stock.liste();
    const presentes = new Set(fiches.flatMap((f) => f.cases));
    return [...new Set(pts.filter((g) => Number.isFinite(g.lat) && Math.abs(g.lat) < 60).map((g) => TERRAIN.nomCase(g.lat, g.lon)))].filter((c) => !presentes.has(c) && c !== TERRAIN.EXERCICE.case);
  }
  function brancherMntEnLigne() {
    const cb = $('#mnt-enligne');
    if (!cb) return;
    const majCases = async () => {
      const el = $('#mnt-cases');
      if (!el || !mntEnLigneActif()) return el && (el.textContent = '');
      try {
        const c = await casesManquantes();
        el.textContent = c.length ? `${c.length} case(s) manquante(s) : ${c.slice(0, 12).join(', ')}${c.length > 12 ? '…' : ''}` : 'Aucune case manquante pour les sites et la zone visible.';
        $('#mnt-telecharger').disabled = !c.length;
      } catch (e) {
        el.textContent = e.message;
      }
    };
    cb.addEventListener('change', () => {
      lsSetE(MNT_CLE, cb.checked ? '1' : '');
      $('#mnt-url').disabled = !cb.checked;
      $('#mnt-telecharger').disabled = !cb.checked;
      majCases();
    });
    $('#mnt-url').addEventListener('change', (e) => {
      const v = e.target.value.trim();
      try {
        if (v && v !== TERRAIN.URL_MNT_EN_LIGNE) TERRAIN.controlerUrlMnt(v);
        lsSetE(MNT_URL_CLE, v && v !== TERRAIN.URL_MNT_EN_LIGNE ? v : '');
        $('#mnt-etat').textContent = '';
      } catch (err) {
        $('#mnt-etat').textContent = err.message.replace(/^./, (c) => c.toUpperCase()) + '.';
        e.target.value = mntUrl();
      }
    });
    $('#mnt-telecharger').addEventListener('click', telechargerCases);
    majCases();
  }
  async function telechargerCases() {
    if (!mntEnLigneActif()) return;
    const etat = $('#mnt-etat');
    const dire = (t) => etat && (etat.textContent = t);
    const bouton = $('#mnt-telecharger');
    const c = (await casesManquantes()).slice(0, TERRAIN.MAX_CASES_EN_LIGNE);
    if (!c.length) return dire('Aucune case manquante.');
    stat('mnt_telecharger');
    if (bouton) bouton.disabled = true;
    let n = 0;
    const erreurs = [];
    for (const nom of c) {
      if (!mntEnLigneActif()) break; // examen commencé ou option retirée
      dire(`Téléchargement de ${nom} (${n + erreurs.length + 1}/${c.length})…`);
      try {
        const tuiles = await TERRAIN.telecharger(nom, { url: mntUrl() });
        for (const t of tuiles) {
          t.importe = new Date().toISOString();
          await TERRAIN.Stock.enregistrer(t);
          TERRAIN.magasin.retirer(t.id);
          log(`Altitudes : tuile ${t.id} ${t.origine} (${fmt(t.min, 0)} à ${fmt(t.max, 0)} m).`, 'ok');
        }
        n++;
      } catch (e) {
        erreurs.push(e.message);
        log('Altitudes : ' + e.message + '.', 'warn');
      }
    }
    dire((n ? `${n} case(s) téléchargée(s).` : '') + (erreurs.length ? ` Non téléchargé : ${erreurs.join(' ; ')}.` : ''));
    if (n) toast(`${n} case(s) d’altitudes téléchargée(s).`, 'ok');
    terrainListe();
    brancherCasesApres();
    if (n) {
      terrainEtat.cle = '';
      fond.cle = '';
      changer('terrain', { keepInspector: true });
    }
  }
  function brancherCasesApres() {
    const b = $('#mnt-telecharger');
    if (b) b.disabled = false;
    const cb = $('#mnt-enligne');
    if (cb) cb.dispatchEvent(new Event('change'));
  }
  async function terrainListe() {
    const box = $('#mnt-liste');
    if (!box) return;
    if (!TERRAIN || !TERRAIN.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des altitudes sur le poste.</p>`);
      $('#mnt-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await TERRAIN.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune tuile sur ce poste.</p>`);
      return;
    }
    const mo = (o) => fmt(o / 1048576, 1) + ' Mo';
    poser(box, html`<table class="data-table mnt-table"><thead><tr><th>Case</th><th>Source</th><th>Résolution</th><th>Altitudes</th><th>Taille</th><th>Importée le</th><th></th></tr></thead><tbody>${l
      .map(
        (f) => html`<tr data-id="${(f.id)}"><td>${(f.nom)}</td><td>${(f.source)}${f.origine ? html`<div class="small-muted">${(f.origine)}</div>` : ''}</td><td class="num">${f.resolutionM} m</td><td class="num">${fmt(f.min, 0)} à ${fmt(f.max, 0)} m${f.vides ? html` <span title="points sans donnée">(${f.vides} vides)</span>` : ''}</td><td class="num">${mo(f.octets)}</td><td>${(f.importe ? new Date(f.importe).toLocaleDateString('fr-FR') : '')}</td><td><button class="btn btn-xs btn-ghost mnt-suppr" title="Supprimer cette tuile du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} tuile(s), ${mo(l.reduce((a, f) => a + f.octets, 0))}. Si plusieurs tuiles couvrent un point, la plus fine est lue, puis Copernicus avant SRTM.</div>`);
    $$('.mnt-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la tuile « ${id} » de ce poste ?`)) return;
        try {
          await TERRAIN.Stock.supprimer(id);
          TERRAIN.magasin.retirer(id);
          log(`Altitudes : tuile ${id} supprimée de ce poste.`, 'info');
          terrainEtat.cle = '';
          changer('terrain', { keepInspector: true });
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        terrainListe();
      })
    );
  }
  async function importerTuiles(files) {
    const etat = $('#mnt-etat');
    const dire = (t) => etat && (etat.textContent = t);
    let n = 0;
    const erreurs = [];
    for (const f of files) {
      dire(`Lecture de ${f.name}…`);
      try {
        const tuiles = await TERRAIN.lire(f.name, await f.arrayBuffer());
        for (const t of tuiles) {
          t.importe = new Date().toISOString();
          t.fichier = f.name;
          await TERRAIN.Stock.enregistrer(t);
          TERRAIN.magasin.retirer(t.id); // relue depuis le poste à la prochaine utilisation
          log(`Altitudes : tuile ${t.id} importée (${f.name}, ${fmt(t.min, 0)} à ${fmt(t.max, 0)} m${t.vides ? `, ${t.vides} point(s) sans donnée` : ''}).`, 'ok');
          n++;
        }
      } catch (e) {
        erreurs.push(e.message);
        log('Altitudes : ' + e.message + '.', 'error');
      }
    }
    dire((n ? `${n} tuile(s) importée(s).` : '') + (erreurs.length ? ` Refusé : ${erreurs.join(' ; ')}.` : ''));
    if (erreurs.length) toast(`${erreurs.length} fichier(s) refusé(s) : voir le journal.`, 'error');
    else if (n) toast(`${n} tuile(s) d’altitudes importée(s).`, 'ok');
    terrainListe();
    if (n) {
      terrainEtat.cle = '';
      changer('terrain', { keepInspector: true });
    }
  }
  async function lireAltitude() {
    const res = $('#mnt-res');
    const lat = num($('#mnt-lat').value, NaN);
    const lon = num($('#mnt-lon').value, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      res.textContent = 'Saisissez une latitude (−90 à 90) et une longitude (−180 à 180) en degrés décimaux.';
      return;
    }
    try {
      const p = await TERRAIN.preparer([{ lat, lon }]);
      const r = TERRAIN.interroger(lat, lon);
      if (r) poser(res, html`Altitude : <b>${fmt(r.altitudeM, 1)} m</b> <span class="small-muted">(${(r.tuile)})</span>`);
      else if (p.manquantes.length) res.textContent = `Aucune tuile pour la case ${p.manquantes.join(', ')} : importez-la.`;
      else res.textContent = 'Pas d’altitude en ce point : maille sans donnée dans les tuiles importées.';
    } catch (e) {
      res.textContent = 'Lecture impossible : ' + e.message + '.';
    }
  }

  /* --- Cartes numériques de l'UIT-R (cartes-uit.js) : gardées sur ce poste --- */
  const CUIT = MBV.CartesUIT;
  const pasUit = (x) => String(+Math.abs(x).toFixed(4)).replace('.', ','); // pas de grille sans zéros inutiles : 0,125 ; 1,5
  /* ------------------------------------------------------------------
   * Catalogues constructeurs (catalogue.js) : antennes importées sur le poste
   * ------------------------------------------------------------------ */
  const CAT = MBV.Catalogue;
  async function catResume() {
    const el = $('#cat-resume');
    if (!el) return;
    if (!CAT || !CAT.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder un catalogue sur le poste.';
      return;
    }
    try {
      const l = await CAT.Stock.liste();
      const r = await CAT.Stock.radios.liste();
      const fab = [...new Set(l.concat(r).map((a) => a.fabricant || '?'))].slice(0, 4).join(', ');
      el.textContent = l.length || r.length ? `Catalogue du poste : ${l.length} antenne(s)${r.length ? ` et ${r.length} fiche(s) radio` : ''} (${fab}).` : 'Aucune antenne de constructeur sur ce poste.';
    } catch (e) {
      el.textContent = 'Catalogue indisponible : ' + e.message + '.';
    }
  }
  function openCatalogues() {
    openDialog(
      'Catalogues constructeurs : antennes et radios',
      `<div class="mnt">
      <p>Importez les <b>fichiers d’antennes</b> fournis par les constructeurs : format Planet <code>.msi</code> (ou <code>.pln</code>), format NSMA <code>.ant</code> / <code>.nsm</code>, ou une <b>archive .zip</b> qui en contient plusieurs. Le simulateur lit le gain, la fréquence, les ouvertures et les <b>diagrammes de rayonnement</b> (copolarisation et polarisation croisée). <a href="#" id="cat-aide">Où trouver ces fichiers ?</a></p>
      <p>Les <b>fiches radio</b> (seuil de réception à TEB 10⁻⁶, puissance d’émission et débit pour chaque largeur de canal et chaque modulation ; Kn et XPIF) s’importent en <code>.csv</code> ou <code>.json</code> : remplissez le <a href="#" id="cat-modele">modèle de fiche (CSV)</a> avec la documentation du constructeur. Tous ces fichiers restent <b>sur ce poste</b>, sans aucun envoi.</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="cat-import">Importer des antennes ou des fiches radio…</button><button class="btn btn-xs btn-ghost" id="cat-demo" title="Trois antennes et deux fiches radio fabriquées par le simulateur (valeurs typiques, pas celles d’un constructeur), pour s’exercer">Ajouter le catalogue de démonstration</button><input type="file" id="cat-file" multiple accept=".msi,.pln,.ant,.nsm,.adf,.txt,.zip,.csv,.json" hidden><span class="small-muted" id="cat-etat"></span></div>
      <div class="section-title" style="margin-top:10px">Équipements du projet</div>
      <div id="eq-projet" style="margin:6px 0 10px"></div>
      <div class="section-title" style="margin-top:10px">Antennes</div>
      <div id="cat-liste" style="margin:6px 0 10px"></div>
      <div id="cat-diag"></div>
      <div class="section-title" style="margin-top:10px">Fiches radio</div>
      <div id="rad-liste" style="margin:6px 0 10px"></div>
      <div id="rad-detail"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: catResume }]
    );
    $('#cat-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'catalogue');
    });
    $('#cat-modele').addEventListener('click', (e) => {
      e.preventDefault();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + CAT.MODELE_CSV], { type: 'text/csv' }));
      a.download = 'modele-fiche-radio.csv';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 500);
      log('Catalogue : modèle de fiche radio enregistré (modele-fiche-radio.csv).', 'info');
    });
    $('#cat-import').addEventListener('click', () => $('#cat-file').click());
    $('#cat-demo').addEventListener('click', () => ajouterDemo());
    $('#cat-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCatalogue(files);
    });
    catRafraichir();
  }
  /**
   * Catalogue de démonstration (phase 4, étape 6) : antennes et fiches radio fabriquées par le simulateur,
   * enregistrées sur le poste (une version déjà présente et modifiée n'est pas écrasée).
   */
  async function ajouterDemo() {
    const etat = $('#cat-etat');
    if (!CAT || !CAT.Stock.disponible()) return toast('Ce navigateur ne permet pas de garder un catalogue sur le poste.', 'warn');
    try {
      const D = CAT.demonstration();
      const dejaA = await CAT.Stock.liste();
      const dejaR = await CAT.Stock.radios.liste();
      let n = 0;
      for (const a of D.antennes)
        if (!dejaA.some((x) => x.id === a.id)) {
          await CAT.Stock.enregistrer(a);
          CAT.magasin.ajouter(a);
          n++;
        }
      for (const r of D.radios)
        if (!dejaR.some((x) => x.id === r.id)) {
          await CAT.Stock.radios.enregistrer(r);
          CAT.magasin.ajouterRadio(r);
          n++;
        }
      stat('cat_demo');
      const txt = n ? `Catalogue de démonstration : ${n} équipement(s) ajouté(s) sur ce poste (valeurs typiques, pas celles d’un constructeur).` : 'Catalogue de démonstration déjà présent sur ce poste.';
      if (etat) etat.textContent = txt;
      log(txt, 'ok');
      catChangees();
      catRafraichir();
    } catch (e) {
      if (etat) etat.textContent = e.message;
    }
  }
  /** Relit les trois listes de la fenêtre des catalogues. */
  function catRafraichir() {
    catListe();
    radListe();
    eqProjet();
  }
  /** Enregistre un texte dans un fichier téléchargé. */
  function catTelecharger(nom, texte, type) {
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
  const genreTxt = (g) => (g === 'antenne' ? 'antenne' : 'fiche radio');
  /**
   * Après la modification d'un équipement du poste : si le projet en garde une copie différente,
   * proposer de la remplacer (sinon le calcul garde la copie du projet).
   */
  function proposerMajProjet(genre, x) {
    const p = CAT.duProjet(S.topo, genre, x.id);
    if (!p || CAT.empreinte(p) === CAT.empreinte(x)) return;
    if (!confirm(`Le projet en cours garde sa propre copie de cette ${genreTxt(genre)} (« ${x.id} »). Remplacer aussi la copie du projet par la version modifiée ?\n\nSinon, le calcul du projet continue d’utiliser sa copie.`)) return;
    pushHistory();
    CAT.garderDansProjet(S.topo, genre, x);
    log(`Projet : copie de la ${genreTxt(genre)} « ${x.id} » mise à jour depuis le catalogue du poste.`, 'ok');
  }
  /** Enregistre sur le poste un équipement modifié ou dupliqué, puis recalcule. */
  async function catGarder(genre, x, quoi) {
    if (genre === 'antenne') {
      await CAT.Stock.enregistrer(x);
      CAT.magasin.ajouter(x);
    } else {
      await CAT.Stock.radios.enregistrer(x);
      CAT.magasin.ajouterRadio(x);
    }
    log(`Catalogue : ${genreTxt(genre)} « ${x.id} » ${quoi}.`, 'ok');
    proposerMajProjet(genre, x);
    catChangees();
    catRafraichir();
  }
  /** Duplique un équipement du poste sous un autre nom de modèle. */
  async function catDupliquer(genre, x) {
    const nom = prompt(`Nom du nouveau modèle (copie de « ${x.modele} ») :`, x.modele + ' (copie)');
    if (nom === null) return;
    try {
      const c = CAT.dupliquer(x, nom);
      const deja = genre === 'antenne' ? await CAT.Stock.liste() : await CAT.Stock.radios.liste();
      if (deja.some((y) => y.id === c.id)) throw new Error(`« ${c.id} » existe déjà sur ce poste`);
      await catGarder(genre, c, `créée (copie de « ${x.id} »)`);
    } catch (e) {
      toast('Duplication impossible : ' + e.message, 'error');
    }
  }
  /**
   * Équipements utilisés par le projet en cours, comparés au catalogue du poste : copie identique,
   * différente (le calcul utilise celle du projet), ou absente du poste (projet reçu d'un autre poste).
   */
  function eqProjet() {
    const box = $('#eq-projet');
    if (!box || !CAT) return;
    CAT.completer(S.topo);
    const l = CAT.etatEquipements(S.topo);
    const sans = S.topo.settings.sansEquipements ? html` <b>Réglage du projet : fichier enregistré sans ces équipements.</b>` : '';
    if (!l.length) {
      poser(box, html`<p class="small-muted">Le projet n’utilise aucune antenne ni fiche radio de constructeur.${sans}</p>`);
      return;
    }
    const ETAT = {
      identique: 'identique à celle du poste',
      differente: html`<span class="t-warn">différente de celle du poste</span> (le calcul utilise celle du projet)`,
      'absente-poste': html`<span class="t-warn">absente de ce poste</span> (copie du projet utilisée)`,
      'poste-seul': 'sur le poste, copiée à l’enregistrement',
      manquante: html`<span class="t-err">absente du projet et du poste</span> : modèle générique`,
    };
    poser(box, html`<table class="data-table mnt-table eq-table"><thead><tr><th>Type</th><th>Équipement</th><th>Copie du projet</th><th></th></tr></thead><tbody>${l
      .map((e) => {
        const b = [];
        if (e.etat === 'differente') b.push(html`<button class="btn btn-xs eq-reprendre" title="Remplacer la copie du projet par la version du poste (les résultats peuvent changer)">Reprendre celle du poste</button>`, html`<button class="btn btn-xs btn-ghost eq-poste" title="Remplacer la version du poste par la copie du projet">Copier sur le poste</button>`);
        if (e.etat === 'absente-poste') b.push(html`<button class="btn btn-xs eq-poste" title="Ajouter cet équipement au catalogue de ce poste, pour d’autres projets">Ajouter au poste</button>`);
        return html`<tr data-id="${(e.id)}" data-genre="${e.genre}" class="eq-ligne"><td>${e.genre === 'antenne' ? 'Antenne' : 'Fiche radio'}</td><td>${(e.id)}</td><td>${ETAT[e.etat]}</td><td>${joindre(b, ' ')}</td></tr>`;
      })
      }</tbody></table><div class="small-muted">Le fichier du projet garde une copie de ces équipements : il donne les mêmes résultats sur tous les postes, sans import.${sans}</div>`);
    const de = (b) => {
      const tr = b.closest('tr');
      return l.find((x) => x.id === tr.dataset.id && x.genre === tr.dataset.genre);
    };
    $$('.eq-reprendre', box).forEach((b) =>
      b.addEventListener('click', () => {
        const e = de(b);
        pushHistory();
        CAT.garderDansProjet(S.topo, e.genre, e.poste);
        log(`Projet : copie de la ${genreTxt(e.genre)} « ${e.id} » remplacée par celle du poste.`, 'ok');
        changer('catalogue', { keepInspector: true });
        eqProjet();
      })
    );
    $$('.eq-poste', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const e = de(b);
        if (e.poste && !confirm(`Remplacer la ${genreTxt(e.genre)} « ${e.id} » du poste par la copie du projet ?`)) return;
        try {
          await catGarder(e.genre, e.projet, e.poste ? 'remplacée sur le poste par la copie du projet' : 'ajoutée au poste depuis le projet');
        } catch (err) {
          toast('Enregistrement impossible : ' + err.message, 'error');
        }
      })
    );
  }
  /** Liste des fiches radio du poste ; clic : tableau des modulations. */
  async function radListe() {
    const box = $('#rad-liste');
    if (!box || !CAT || !CAT.Stock.disponible()) return;
    let l;
    try {
      l = await CAT.Stock.radios.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune fiche radio sur ce poste.</p>`);
      poser($('#rad-detail'), '');
      return;
    }
    const rs = l.map((f) => {
      try {
        return CAT.radioDeFiche(f);
      } catch (e) {
        return new CAT.Radio(f);
      }
    });
    const bandes = (r) => (r.bandes.length ? r.bandes.map((b) => `${fmt(b.minGHz, 3)} – ${fmt(b.maxGHz, 3)}`).join(', ') : 'toutes');
    poser(box, html`<table class="data-table mnt-table rad-table"><thead><tr><th>Fabricant</th><th>Modèle</th><th>Bandes (GHz)</th><th>Canaux (MHz)</th><th>Modulations</th><th>XPIF</th><th></th></tr></thead><tbody>${rs
      .map((r) => {
        const ms = [...new Set(Object.values(r.canaux).flat().map((m) => m.id))];
        return html`<tr data-id="${(r.id)}" class="rad-ligne" title="Afficher les seuils"><td>${(r.fabricant || '—')}</td><td>${(r.modele)}</td><td class="num">${bandes(r)}</td><td class="num">${r.largeurs().join(', ')}</td><td>${(ms[0])} → ${(ms[ms.length - 1])} (${ms.length})</td><td class="num">${Number.isFinite(r.xpifDb) ? fmt(r.xpifDb, 0) + ' dB' : '—'}</td><td class="cat-actions"><button class="btn btn-xs btn-ghost rad-modif" title="Modifier les seuils, puissances, débits, Kn, bandes et XPIF">Modifier</button><button class="btn btn-xs btn-ghost rad-dupl" title="Créer une copie sous un autre nom de modèle">Dupliquer</button><button class="btn btn-xs btn-ghost rad-export" title="Enregistrer cette fiche en CSV (format du modèle)">Exporter</button><button class="btn btn-xs btn-ghost rad-suppr" title="Supprimer cette fiche du poste">Supprimer</button></td></tr>`;
      })
      }</tbody></table><div class="small-muted">Total : ${rs.length} fiche(s). Cliquez sur une ligne pour voir ses seuils. Pour l’utiliser dans un bond, choisissez-la dans les paramètres de l’ODU ou de la Full-Outdoor (« Fiche radio »).</div>`);
    $$('.rad-ligne', box).forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.cat-actions')) return;
        const r = rs.find((x) => x.id === tr.dataset.id);
        if (r) radDetail(r);
      })
    );
    const radDe = (b) => rs.find((x) => x.id === b.closest('tr').dataset.id);
    $$('.rad-modif', box).forEach((b) => b.addEventListener('click', () => radModifier(radDe(b))));
    $$('.rad-dupl', box).forEach((b) => b.addEventListener('click', () => catDupliquer('radio', radDe(b))));
    $$('.rad-export', box).forEach((b) =>
      b.addEventListener('click', () => {
        const r = radDe(b);
        const nom = `${r.fabricant ? r.fabricant + '-' : ''}${r.modele}`.replace(/[^\p{L}\p{N}_.-]+/gu, '_') + '.csv';
        catTelecharger(nom, '\uFEFF' + CAT.ecrireRadiosCsv([r]), 'text/csv');
        log(`Catalogue : fiche radio « ${r.id} » exportée (${nom}).`, 'info');
      })
    );
    $$('.rad-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la fiche radio « ${id} » de ce poste ?`)) return;
        try {
          await CAT.Stock.radios.supprimer(id);
          CAT.magasin.retirerRadio(id);
          log(`Catalogue : fiche radio ${id} supprimée de ce poste.`, 'info');
          catChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        radListe();
        eqProjet();
      })
    );
  }
  /** Lecture d'un nombre saisi (virgule admise) ; vide → undefined. */
  const nbSaisi = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim();
    return t === '' ? undefined : Number(t.replace(/\s/g, '').replace(',', '.'));
  };
  const nbAff = (x) => (Number.isFinite(x) ? String(x).replace('.', ',') : '');
  /** Formulaire de modification d'une fiche radio du poste (mêmes contrôles qu'à l'import). */
  function radModifier(r) {
    const box = $('#rad-detail');
    if (!box || !r) return;
    const bandesTxt = r.bandes.map((b) => `${nbAff(b.minGHz)} – ${nbAff(b.maxGHz)}`).join(' ; ');
    poser(box, [html`<div class="section-title">Modifier la fiche radio : ${(r.id)}</div>
      <div class="rad-form">
      <div class="field"><label>Fabricant</label><input type="text" class="rad-f-fab" value="${(r.fabricant || '')}"></div>
      <div class="field"><label>Modèle</label><input type="text" class="rad-f-mod" value="${(r.modele)}"></div>
      <div class="field"><label>Bandes (GHz)</label><input type="text" class="rad-f-bandes" value="${(bandesTxt)}" placeholder="7,125 – 8,5 ; 10,7 – 11,7 (vide : toutes)"></div>
      <div class="field"><label>XPIF</label><div class="inline"><input type="text" class="rad-f-xpif" value="${nbAff(r.xpifDb)}" placeholder="vide : valeur du simulateur"><span class="unit">dB</span></div></div>`,
      r
        .largeurs()
        .map(
          (c) => html`<div class="calc-group-title">Canal de ${c} MHz</div><table class="data-table rad-seuils rad-edit" data-canal="${c}"><thead><tr><th>Modulation</th><th>Seuil (dBm)</th><th>Puissance max (dBm)</th><th>Débit (Mbit/s)</th><th>Kn</th><th title="Gain système publié (puissance − seuil) : contrôle à ± 0,5 dB">Gain système (dB)</th></tr></thead><tbody>${r
            .canal(c)
            .map((m) => html`<tr data-mod="${(m.id)}" data-bits="${m.bits}"><td>${(m.id)}</td>${['seuilDbm', 'ptxDbm', 'debitMbps', 'kn', 'gainSysDb'].map((k) => html`<td><input type="text" class="rad-v" data-k="${k}" value="${nbAff(m[k])}" size="7"></td>`)}</tr>`)
            }</tbody></table>`
        ),
      html`<div class="inline" style="margin-top:8px"><button class="btn btn-xs btn-accent rad-f-ok">Enregistrer</button><button class="btn btn-xs btn-ghost rad-f-annuler">Annuler</button><span class="small-muted rad-f-etat"></span></div>
      <p class="small-muted">L’identifiant « ${(r.id)} » est conservé (les projets qui utilisent cette fiche la retrouvent). Pour ajouter ou retirer une modulation ou un canal : exportez la fiche en CSV, modifiez-la dans un tableur, puis importez-la de nouveau.</p></div>`]);
    $('.rad-f-annuler', box).addEventListener('click', () => radDetail(r));
    $('.rad-f-ok', box).addEventListener('click', async () => {
      const etat = $('.rad-f-etat', box);
      try {
        const bandes = [];
        for (const t of $('.rad-f-bandes', box).value.split(/[;\n]/).map((x) => x.trim()).filter(Boolean)) {
          const m = /^([\d.,]+)\s*[-–—à]\s*([\d.,]+)$/.exec(t);
          if (!m) throw new Error(`bande « ${t} » illisible (attendu : 7,125 – 8,5)`);
          bandes.push({ minGHz: nbSaisi(m[1]), maxGHz: nbSaisi(m[2]) });
        }
        const canaux = {};
        $$('.rad-edit', box).forEach((tb) => {
          canaux[tb.dataset.canal] = $$('tr[data-mod]', tb).map((tr) => {
            const m = { id: tr.dataset.mod, bits: Number(tr.dataset.bits) };
            $$('.rad-v', tr).forEach((i) => {
              const v = nbSaisi(i.value);
              if (v !== undefined) m[i.dataset.k] = v;
            });
            return m;
          });
        });
        const x = nbSaisi($('.rad-f-xpif', box).value);
        const n = CAT.modifierRadio(r, { fabricant: $('.rad-f-fab', box).value.trim() || undefined, modele: $('.rad-f-mod', box).value.trim(), bandes, xpifDb: x, canaux });
        await catGarder('radio', n, 'modifiée');
        radDetail(n);
      } catch (e) {
        etat.textContent = 'Refusé : ' + e.message.replace(/^fiche « [^»]*» : /, '') + '.';
      }
    });
  }
  /** Seuils, puissances et débits d'une fiche radio, par largeur de canal. */
  function radDetail(r) {
    const box = $('#rad-detail');
    if (!box) return;
    const v = (x, d, u) => (Number.isFinite(x) ? fmt(x, d) + u : '—');
    const sg = (x) => (Number.isFinite(x) ? (x > 0 ? '+' : '') + fmt(x, 1) + ' dB' : '—');
    // Contrôle ± 0,5 dB du gain système publié (phase 4, étape 5) et comparaison indicative au modèle générique
    stat('rad_detail');
    const ctl = CAT.controleGainSysteme(r);
    const tol = fmt(CAT.TOLERANCE_DB, 1);
    const avecGs = ctl.n > 0;
    poser(box, [html`<div class="section-title">Fiche radio : ${r.fabricant || ''} ${r.modele}</div>`,
      html`<p class="small-muted rad-controle">${avecGs ? (ctl.ko ? html`<span class="t-warn">Gain système de la documentation : ${ctl.ko} écart(s) de plus de ${tol} dB avec puissance − seuil sur ${ctl.n}</span> (écart max ${fmt(ctl.ecartMax, 2)} dB) : vérifiez la saisie.` : html`<span class="t-ok">Gain système de la documentation conforme à ± ${tol} dB</span> (${ctl.n} modulations, écart max ${fmt(ctl.ecartMax, 2)} dB).`) : `Gain système non fourni : ajoutez la colonne gain_systeme_db pour contrôler la saisie à ± ${tol} dB.`}</p>`,
      r
        .largeurs()
        .map((c) => {
          const g = CAT.comparerGenerique(r, c);
          const gl = (m) => (g ? g.lignes.find((x) => x.id === m.id) : null) || {};
          return html`<div class="calc-group-title">Canal de ${c} MHz</div><table class="data-table rad-seuils" data-canal="${c}"><thead><tr><th>Modulation</th><th>Seuil (TEB ${(String(r.ber || '1e-6').replace('1e-', '10⁻'))})</th><th>Puissance max</th><th>Débit</th><th>Kn</th>${avecGs ? html`<th title="Gain système publié (puissance − seuil)">Gain système</th><th title="Puissance − seuil − gain système publié">Contrôle</th>` : ''}<th title="Seuil générique du simulateur, même canal">Seuil générique</th><th title="Seuil de la fiche − seuil générique (à titre indicatif)">Fiche − générique</th></tr></thead><tbody>${r
            .canal(c)
            .map((m) => {
              const e = Number.isFinite(m.gainSysDb) && Number.isFinite(m.ptxDbm) ? m.ptxDbm - m.seuilDbm - m.gainSysDb : null;
              const x = gl(m);
              return html`<tr data-mod="${(m.id)}"><td>${(m.id)}</td><td class="num">${v(m.seuilDbm, 1, ' dBm')}</td><td class="num">${v(m.ptxDbm, 1, ' dBm')}</td><td class="num">${v(m.debitMbps, 0, ' Mbit/s')}</td><td class="num">${v(m.kn, 3, '')}</td>${avecGs ? html`<td class="num">${v(m.gainSysDb, 1, ' dB')}</td><td class="num rad-ctl ${e === null ? '' : Math.abs(e) <= CAT.TOLERANCE_DB + 1e-9 ? 't-ok' : 't-warn'}">${e === null ? '—' : sg(e)}</td>` : ''}<td class="num">${v(x.seuilGenerique, 1, ' dBm')}</td><td class="num">${sg(x.ecart)}</td></tr>`;
            })
            }</tbody></table>${g ? html`<div class="small-muted">Seuils génériques : bruit du ${(g.bande || 'récepteur')} (NF ${fmt(g.nfDb, 1)} dB) + C/N requis du simulateur. Écart à titre indicatif : le calcul utilise toujours la fiche.</div>` : ''}`;
        }),
      html`<p class="small-muted">Fichier : ${(r.fichier || '—')} (${(r.format === 'json' ? 'JSON' : 'CSV')})${Number.isFinite(r.xpifDb) ? ` · XPIF ${fmt(r.xpifDb, 1)} dB` : ''}${r.origine ? ' · ' + (r.origine) : ''}${r.modifie ? ' · modifiée le ' + (new Date(r.modifie).toLocaleDateString('fr-FR')) : ''}${(r.notes || []).length ? html`<br>Remarques : ${joindre(r.notes, ' ; ')}` : ''}</p>`]);
  }
  async function catListe() {
    const box = $('#cat-liste');
    if (!box) return;
    if (!CAT || !CAT.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder un catalogue sur le poste.</p>`);
      $('#cat-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await CAT.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune antenne sur ce poste.</p>`);
      poser($('#cat-diag'), '');
      return;
    }
    const ghz = (a) => (a.fMinMHz && a.fMaxMHz && a.fMaxMHz > a.fMinMHz ? `${fmt(a.fMinMHz / 1000, 2)} – ${fmt(a.fMaxMHz / 1000, 2)}` : fmt(a.fMHz / 1000, 3));
    poser(box, html`<table class="data-table mnt-table cat-table"><thead><tr><th>Fabricant</th><th>Modèle</th><th>Fréquence (GHz)</th><th>Gain</th><th>Ouverture H / V</th><th>Avant / arrière</th><th>Pol.</th><th>Diagrammes</th><th></th></tr></thead><tbody>${l
      .map(
        (a) =>
          html`<tr data-id="${(a.id)}" class="cat-ligne" title="Afficher le diagramme"><td>${(a.fabricant || '—')}</td><td>${(a.modele)}</td><td class="num">${ghz(a)}</td><td class="num">${fmt(a.gainDbi, 1)} dBi</td><td class="num">${Number.isFinite(a.ouvertureH) ? fmt(a.ouvertureH, 1) : '—'} / ${Number.isFinite(a.ouvertureV) ? fmt(a.ouvertureV, 1) : '—'} °</td><td class="num">${Number.isFinite(a.avantArriere) ? fmt(a.avantArriere, 0) + ' dB' : '—'}</td><td>${(a.polarisation || '—')}</td><td>${(Object.keys(a.diagrammes || {}).join(', '))}</td><td class="cat-actions"><button class="btn btn-xs btn-ghost cat-modif" title="Modifier le fabricant, le modèle, le gain, les fréquences, la polarisation">Modifier</button><button class="btn btn-xs btn-ghost cat-dupl" title="Créer une copie sous un autre nom de modèle">Dupliquer</button><button class="btn btn-xs btn-ghost cat-export" title="Enregistrer le fichier de l’antenne (.msi, ou NSMA .ant si elle a des coupes de polarisation croisée)">Exporter</button><button class="btn btn-xs btn-ghost cat-suppr" title="Supprimer cette antenne du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} antenne(s). Cliquez sur une ligne pour voir son diagramme. Pour l’utiliser dans un bond, choisissez-la dans les paramètres de l’antenne (« Modèle »).</div>`);
    $$('.cat-ligne', box).forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.cat-actions')) return;
        const f = l.find((x) => x.id === tr.dataset.id);
        if (f) catDiagramme(new CAT.Antenne(f));
      })
    );
    const antDe = (b) => new CAT.Antenne(l.find((x) => x.id === b.closest('tr').dataset.id));
    $$('.cat-modif', box).forEach((b) => b.addEventListener('click', () => catModifier(antDe(b))));
    $$('.cat-dupl', box).forEach((b) => b.addEventListener('click', () => catDupliquer('antenne', antDe(b))));
    $$('.cat-export', box).forEach((b) =>
      b.addEventListener('click', () => {
        const x = CAT.exporterAntenne(antDe(b));
        catTelecharger(x.nom, x.texte, 'text/plain');
        log(`Catalogue : antenne exportée (${x.nom}, format ${x.format === 'msi' ? 'Planet .msi' : 'NSMA'}).`, 'info');
      })
    );
    $$('.cat-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer l’antenne « ${id} » de ce poste ?`)) return;
        try {
          await CAT.Stock.supprimer(id);
          CAT.magasin.retirer(id);
          log(`Catalogue : antenne ${id} supprimée de ce poste.`, 'info');
          catChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        catListe();
        eqProjet();
      })
    );
  }
  /** Formulaire de modification d'une antenne du poste (les diagrammes ne changent pas). */
  function catModifier(a) {
    const box = $('#cat-diag');
    if (!box || !a) return;
    const ch = (cls, lab, v, unit, ph) => html`<div class="field"><label>${lab}</label><div class="inline"><input type="text" class="${cls}" value="${(v)}"${ph ? html` placeholder="${ph}"` : ''}>${unit ? html`<span class="unit">${unit}</span>` : ''}</div></div>`;
    poser(box, html`<div class="section-title">Modifier l’antenne : ${(a.id)}</div><div class="cat-form">
      ${ch('cat-f-fab', 'Fabricant', a.fabricant || '')}${ch('cat-f-mod', 'Modèle', a.modele)}${ch('cat-f-gain', 'Gain maximal', nbAff(a.gainDbi), 'dBi')}
      ${ch('cat-f-f', 'Fréquence du diagramme', nbAff(a.fMHz), 'MHz')}${ch('cat-f-fmin', 'Fréquence basse', nbAff(a.fMinMHz), 'MHz')}${ch('cat-f-fmax', 'Fréquence haute', nbAff(a.fMaxMHz), 'MHz')}
      ${ch('cat-f-pol', 'Polarisation', a.polarisation || '', '', 'V, H, double…')}${ch('cat-f-com', 'Commentaire', a.commentaire || '')}
      <div class="inline" style="margin-top:8px"><button class="btn btn-xs btn-accent cat-f-ok">Enregistrer</button><button class="btn btn-xs btn-ghost cat-f-annuler">Annuler</button><span class="small-muted cat-f-etat"></span></div>
      <p class="small-muted">L’identifiant « ${(a.id)} » est conservé. Les diagrammes de rayonnement ne se modifient pas ici : importez de nouveau le fichier du constructeur.</p></div>`);
    $('.cat-f-annuler', box).addEventListener('click', () => catDiagramme(a));
    $('.cat-f-ok', box).addEventListener('click', async () => {
      try {
        const v = (c) => $('.' + c, box).value;
        const n = CAT.modifierAntenne(a, { fabricant: v('cat-f-fab').trim(), modele: v('cat-f-mod').trim(), gainDbi: nbSaisi(v('cat-f-gain')), fMHz: nbSaisi(v('cat-f-f')), fMinMHz: nbSaisi(v('cat-f-fmin')), fMaxMHz: nbSaisi(v('cat-f-fmax')), polarisation: v('cat-f-pol').trim(), commentaire: v('cat-f-com').trim() });
        await catGarder('antenne', n, 'modifiée');
        catDiagramme(n);
      } catch (e) {
        $('.cat-f-etat', box).textContent = 'Refusé : ' + e.message.replace(/^antenne « [^»]*» : /, '') + '.';
      }
    });
  }
  /** Diagramme polaire (0 à −40 dB) de la coupe horizontale : copolarisation, et polarisation croisée si le fichier la donne. */
  function catDiagramme(a) {
    const box = $('#cat-diag');
    if (!box) return;
    const R = 120;
    const cx = 140;
    const cy = 140;
    const DYN = 40;
    const coupes = [
      [a.diagrammes.H ? 'H' : a.diagrammes.HH ? 'HH' : a.diagrammes.VV ? 'VV' : null, 'copolarisation', '#0e7490', ''],
      [a.diagrammes.HV ? 'HV' : a.diagrammes.VH ? 'VH' : null, 'polarisation croisée', '#d97706', '4 3'],
    ].filter((c) => c[0]);
    const trace = ([c, , coul, tir]) => {
      const pts = [];
      for (let ang = 0; ang <= 360; ang += 0.5) {
        const at = Math.min(DYN, a.attenuation(c, ang));
        const r = R * (1 - at / DYN);
        const th = ((ang - 90) * Math.PI) / 180;
        pts.push(`${(cx + r * Math.cos(th)).toFixed(1)},${(cy + r * Math.sin(th)).toFixed(1)}`);
      }
      return html`<polyline points="${pts.join(' ')}" fill="none" stroke="${coul}" stroke-width="1.6"${tir ? ` stroke-dasharray="${tir}"` : ''}/>`;
    };
    const cercles = [0, 10, 20, 30].map((d) => html`<circle cx="${cx}" cy="${cy}" r="${(R * (1 - d / DYN)).toFixed(1)}" fill="none" stroke="#94a3b8" stroke-width="0.6"/><text x="${cx + 3}" y="${(cy - R * (1 - d / DYN) + 10).toFixed(1)}" font-size="9" fill="#64748b">−${d} dB</text>`);
    const rayons = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((g) => {
      const th = ((g - 90) * Math.PI) / 180;
      return html`<line x1="${cx}" y1="${cy}" x2="${(cx + R * Math.cos(th)).toFixed(1)}" y2="${(cy + R * Math.sin(th)).toFixed(1)}" stroke="#cbd5e1" stroke-width="0.5"/><text x="${(cx + (R + 11) * Math.cos(th) - 8).toFixed(1)}" y="${(cy + (R + 11) * Math.sin(th) + 3).toFixed(1)}" font-size="9" fill="#64748b">${g}°</text>`;
    });
    const at = (ang) => a.attenuation(coupes[0][0], ang);
    poser(box, html`<div class="section-title">Diagramme horizontal : ${(a.fabricant || '')} ${(a.modele)}</div>
      <div class="inline" style="align-items:flex-start;gap:16px"><svg class="cat-polaire" viewBox="0 0 280 280" width="280" height="280" style="background:#fff;border-radius:6px">${cercles}${rayons}${coupes.map(trace)}</svg>
      <div class="small-muted">${coupes.map(([c, l, coul, tir]) => html`<div><span style="display:inline-block;width:22px;border-top:2px ${tir ? 'dashed' : 'solid'} ${coul};vertical-align:middle"></span> ${(l)} (coupe ${(c)})</div>`)}
      <p>Gain maximal : <b>${fmt(a.gainDbi, 1)} dBi</b> à ${fmt(a.fMHz / 1000, 3)} GHz (parabole équivalente : Ø ≈ ${fmt(a.diametreEquivalentM(), 2)} m).<br>Affaiblissement à 5° : ${fmt(at(5), 1)} dB ; à 30° : ${fmt(at(30), 1)} dB ; à 180° : ${fmt(at(180), 1)} dB.${a.diagrammes.HV || a.diagrammes.VH ? html`<br>Polarisation croisée dans l’axe : ${fmt(a.attenuation(a.diagrammes.HV ? 'HV' : 'VH', 0), 1)} dB (XPD de l’antenne).` : ''}</p>
      <p>Fichier : ${(a.fichier || '—')} (${(a.format === 'nsma' ? 'NSMA' : 'Planet .msi')})${a.commentaire ? ' — ' + (a.commentaire) : ''}${a.origine ? ' · ' + (a.origine) : ''}${a.modifie ? ' · modifiée le ' + (new Date(a.modifie).toLocaleDateString('fr-FR')) : ''}</p></div></div>`);
  }
  async function importerCatalogue(files) {
    const etat = $('#cat-etat');
    const dire = (t) => etat && (etat.textContent = t);
    dire('Lecture…');
    let n = 0;
    try {
      const { antennes, radios, ignores } = await CAT.lire(await Promise.all(files.map(async (f) => ({ nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) }))));
      for (const a of antennes) {
        a.importe = new Date().toISOString();
        await CAT.Stock.enregistrer(a);
        CAT.magasin.retirer(a.id);
        log(`Catalogue : antenne ${a.fabricant || ''} ${a.modele} importée (${fmt(a.gainDbi, 1)} dBi à ${fmt(a.fMHz / 1000, 3)} GHz, diagrammes ${Object.keys(a.diagrammes).join(', ')}).`, 'ok');
        n++;
      }
      let nr = 0;
      for (const r of radios) {
        r.importe = new Date().toISOString();
        await CAT.Stock.radios.enregistrer(r);
        CAT.magasin.retirerRadio(r.id);
        log(`Catalogue : fiche radio ${r.fabricant || ''} ${r.modele} importée (canaux ${r.largeurs().join(', ')} MHz${(r.notes || []).length ? ' ; ' + r.notes.join(' ; ') : ''}).`, 'ok');
        nr++;
      }
      for (const x of ignores) log(`Catalogue : ${x}.`, 'info');
      const quoi = nr ? `${n} antenne(s) et ${nr} fiche(s) radio importée(s)` : `${n} antenne(s) importée(s)`;
      dire(`${quoi}.${ignores.length ? ` ${ignores.length} fichier(s) non lu(s) : voir le journal.` : ''}`);
      toast(`${quoi}.`, 'ok');
      if (n || nr) catChangees();
    } catch (e) {
      dire('Refusé : ' + e.message + '.');
      log('Catalogue : ' + e.message + '.', 'error');
      toast('Import refusé : voir le journal.', 'error');
    }
    catRafraichir();
  }
  /* --- Antennes actives Massive MIMO (mimo.js) : consultation du diagramme, sans effet sur le projet --- */
  const MIMO = MBV.Mimo;
  /** État de la fenêtre (interface seulement, jamais enregistré dans le projet). */
  const mimoUi = { id: '64T64R', perso: { mode: 'fixe', trxV: 2, trxH: 4, kV: 4, kH: 1, pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5 }, tiltE: null, tiltM: 0, puissanceW: null, pertesDb: null, pointe: true, az: 20, el: -8, ssb: true, codes: false, minuterie: null };
  /** Configuration de la fenêtre (valeurs par défaut de la configuration type, sauf réglage saisi). */
  function mimoConfig() {
    const base = mimoUi.id === 'personnalisee' ? Object.assign({ id: 'personnalisee', puissanceW: 100, pertesDb: 2, inclinaisonElecDeg: 6 }, mimoUi.perso) : MIMO.CONFIGS.find((c) => c.id === mimoUi.id);
    const o = Object.assign({}, base);
    if (Number.isFinite(mimoUi.tiltE)) o.inclinaisonElecDeg = mimoUi.tiltE;
    if (Number.isFinite(mimoUi.puissanceW)) o.puissanceW = mimoUi.puissanceW;
    if (Number.isFinite(mimoUi.pertesDb)) o.pertesDb = mimoUi.pertesDb;
    if (mimoUi.id === 'personnalisee') delete o.libelle;
    return MIMO.config(o);
  }
  function openMimo() {
    stat('mimo');
    const champ = (id, lib, val, attrs, unite) => `<div class="field"><label for="${id}">${lib}</label><div class="inline"><input type="number" id="${id}" value="${val}" ${attrs}>${unite ? `<span class="unit">${unite}</span>` : ''}</div></div>`;
    openDialog(
      'Antennes actives : Massive MIMO',
      `<div class="mnt mimo">
      <p>Une antenne <b>active</b> (AAU) réunit des dizaines d’<b>émetteurs-récepteurs</b> (TRX), chacun relié à un petit groupe d’éléments rayonnants. En réglant la <b>phase</b> de chaque voie, la station <b>forme un faisceau</b> étroit vers chaque terminal (formation de faisceau, « beamforming »). Élément rayonnant : 3GPP TR 38.901 (8 dBi, ouvertures de 65°). Cette fenêtre sert à <b>consulter</b> le diagramme : elle ne modifie pas le projet. <a href="#" id="mimo-aide">Comprendre les réglages</a></p>
      <div class="mimo-reglages">
        <div class="field"><label for="mimo-config">Panneau</label><select id="mimo-config">${MIMO.CONFIGS.map((c) => `<option value="${c.id}"${c.id === mimoUi.id ? ' selected' : ''}>${esc(c.libelle)}</option>`).join('')}<option value="personnalisee"${mimoUi.id === 'personnalisee' ? ' selected' : ''}>Personnalisé…</option></select></div>
        <div id="mimo-perso"></div>
        <div class="mimo-ligne">${champ('mimo-tilte', 'Inclinaison électrique', '', 'step="1" min="-15" max="30"', '°')}${champ('mimo-tiltm', 'Inclinaison mécanique', mimoUi.tiltM, 'step="1" min="-15" max="30"', '°')}${champ('mimo-pw', 'Puissance totale', '', 'step="any" min="0.01" max="1000"', 'W')}${champ('mimo-pertes', 'Pertes', '', 'step="0.5" min="0" max="10"', 'dB')}</div>
        <div class="mimo-ligne"><label class="inline"><input type="checkbox" id="mimo-pointe"${mimoUi.pointe ? ' checked' : ''}> Faisceau pointé vers</label>
          <label class="inline">azimut <input type="range" id="mimo-az" min="-60" max="60" step="1" value="${mimoUi.az}"> <b id="mimo-az-v"></b></label>
          <label class="inline">élévation <input type="range" id="mimo-el" min="-30" max="10" step="0.5" value="${mimoUi.el}"> <b id="mimo-el-v"></b></label></div>
        <div class="mimo-ligne"><label class="inline"><input type="checkbox" id="mimo-ssb"${mimoUi.ssb ? ' checked' : ''}> Faisceaux de balayage SSB (enveloppe)</label><label class="inline"><input type="checkbox" id="mimo-codes"${mimoUi.codes ? ' checked' : ''}> Livre de codes de type I (faisceau quantifié)</label></div>
      </div>
      <div id="mimo-niveau"></div>
      <div id="mimo-etat" class="small-muted"></div>
      <div class="inline mimo-graphes" id="mimo-graphes"></div>
      <div id="mimo-resultats"></div>
      <div id="mimo-etapes"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    $('#mimo-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('fiche-mimo', 'principe-mimo');
    });
    $('#mimo-niveau').appendChild(levelSwitch(() => mimoPlanifier(true)));
    const val = (id) => parseFloat(String($('#' + id).value).replace(',', '.'));
    const remplirDefauts = () => {
      let k = null;
      try {
        k = mimoConfig();
      } catch (e) {
        k = null;
      }
      if (!k) return;
      $('#mimo-tilte').value = k.inclinaisonElecDeg;
      $('#mimo-pw').value = k.puissanceW;
      $('#mimo-pertes').value = k.pertesDb;
    };
    const perso = () => {
      const box = $('#mimo-perso');
      if (mimoUi.id !== 'personnalisee') {
        poser(box, '');
        return;
      }
      const p = mimoUi.perso;
      // Champs numériques et listes écrits dans le code (valeurs : nombres saisis)
      poser(box, brut(`<div class="mimo-ligne">${champ('mimo-p-trxv', 'Rangées de ports', p.trxV, 'step="1" min="1" max="8"')}${champ('mimo-p-trxh', 'Colonnes de ports', p.trxH, 'step="1" min="1" max="16"')}${champ('mimo-p-kv', 'Éléments par port (vertical)', p.kV, 'step="1" min="1" max="16"')}${champ('mimo-p-kh', 'Éléments par port (horizontal)', p.kH, 'step="1" min="1" max="8"')}</div>
        <div class="mimo-ligne">${champ('mimo-p-dh', 'Pas horizontal dH', p.dH, 'step="0.05" min="0.3" max="1.5"', 'λ')}${champ('mimo-p-dv', 'Pas vertical dV', p.dV, 'step="0.05" min="0.3" max="1.5"', 'λ')}${champ('mimo-p-f', 'Fréquence', p.fGHz, 'step="0.1" min="0.4" max="100"', 'GHz')}
        <div class="field"><label for="mimo-p-mode">Formation de faisceau</label><select id="mimo-p-mode"><option value="fixe"${p.mode === 'fixe' ? ' selected' : ''}>numérique entre ports (sous-réseau fixe)</option><option value="hybride"${p.mode === 'hybride' ? ' selected' : ''}>hybride (déphaseur par élément)</option></select></div></div>`));
      for (const [id, k, ent] of [['mimo-p-trxv', 'trxV', 1], ['mimo-p-trxh', 'trxH', 1], ['mimo-p-kv', 'kV', 1], ['mimo-p-kh', 'kH', 1], ['mimo-p-dh', 'dH'], ['mimo-p-dv', 'dV'], ['mimo-p-f', 'fGHz']])
        $('#' + id).addEventListener('input', () => {
          const v = val(id);
          p[k] = ent ? Math.round(v) : v;
          mimoPlanifier();
        });
      $('#mimo-p-mode').addEventListener('change', (e) => {
        p.mode = e.target.value;
        mimoPlanifier();
      });
    };
    $('#mimo-config').addEventListener('change', (e) => {
      mimoUi.id = e.target.value;
      mimoUi.tiltE = mimoUi.puissanceW = mimoUi.pertesDb = null;
      perso();
      remplirDefauts();
      stat('mimo_config');
      mimoPlanifier(true);
    });
    for (const [id, k] of [['mimo-tilte', 'tiltE'], ['mimo-tiltm', 'tiltM'], ['mimo-pw', 'puissanceW'], ['mimo-pertes', 'pertesDb']])
      $('#' + id).addEventListener('input', () => {
        const v = val(id);
        mimoUi[k] = Number.isFinite(v) ? v : k === 'tiltM' ? 0 : null;
        mimoPlanifier();
      });
    for (const [id, k] of [['mimo-az', 'az'], ['mimo-el', 'el']])
      $('#' + id).addEventListener('input', () => {
        mimoUi[k] = val(id);
        if (!mimoUi.pointe) {
          mimoUi.pointe = true;
          $('#mimo-pointe').checked = true;
        }
        stat('mimo_pointage');
        mimoPlanifier();
      });
    for (const [id, k] of [['mimo-pointe', 'pointe'], ['mimo-ssb', 'ssb'], ['mimo-codes', 'codes']])
      $('#' + id).addEventListener('change', (e) => {
        mimoUi[k] = e.target.checked;
        mimoPlanifier(true);
      });
    perso();
    remplirDefauts();
    mimoPlanifier(true);
  }
  /** Recalcul regroupé (les curseurs envoient beaucoup d'événements). */
  function mimoPlanifier(tout) {
    clearTimeout(mimoUi.minuterie);
    mimoUi.minuterie = setTimeout(() => mimoAfficher(), tout ? 0 : 40);
  }
  /** Coupe cartésienne (gain en dBi selon l'angle), 40 dB de dynamique. */
  function mimoGraphe(titre, pts, { xMin, xMax, gTop, vise, maxi, ssb, code, axe }) {
    const W = 360;
    const H = 210;
    const g = { l: 36, r: 8, t: 18, b: 26 };
    const DYN = 40;
    const X = (a) => g.l + ((a - xMin) / (xMax - xMin)) * (W - g.l - g.r);
    const Y = (v) => g.t + ((gTop - Math.max(gTop - DYN, Math.min(gTop, v))) / DYN) * (H - g.t - g.b);
    const ligne = (p, cls) => `<polyline class="${cls}" fill="none" points="${p
      .filter((q) => q.angle >= xMin - 1e-9 && q.angle <= xMax + 1e-9)
      .map((q) => `${X(q.angle).toFixed(1)},${Y(q.gainDbi).toFixed(1)}`)
      .join(' ')}"/>`;
    let grille = '';
    for (let v = gTop; v >= gTop - DYN; v -= 10) grille += `<line class="dt-grille" x1="${g.l}" x2="${W - g.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${g.l - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    const pasX = xMax - xMin > 120 ? 30 : 15;
    for (let a = Math.ceil(xMin / pasX) * pasX; a <= xMax; a += pasX) grille += `<line class="dt-grille" y1="${g.t}" y2="${H - g.b}" x1="${X(a)}" x2="${X(a)}"/><text x="${X(a)}" y="${H - g.b + 12}" text-anchor="middle">${a}°</text>`;
    const marque = (a, cls) => (a >= xMin && a <= xMax ? `<line class="${cls}" y1="${g.t}" y2="${H - g.b}" x1="${X(a)}" x2="${X(a)}"/>` : '');
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="${g.l}" y="11" class="mimo-titre">${esc(titre)}</text>${grille}<text x="${W - g.r}" y="${H - 3}" text-anchor="end">${esc(axe)}</text>${marque(vise, 'mimo-vise')}${maxi !== null ? marque(maxi, 'mimo-maxi') : ''}${ssb ? ligne(ssb, 'mimo-ssb') : ''}${code ? ligne(code, 'mimo-code') : ''}${ligne(pts, 'mimo-diag')}</svg>`;
  }
  function mimoAfficher() {
    const box = $('#mimo-graphes');
    if (!box || $('#modal-dialog').hidden) return;
    $('#mimo-az-v').textContent = fmt(mimoUi.az, 0) + '°';
    $('#mimo-el-v').textContent = fmt(mimoUi.el, 1) + '°';
    const etat = $('#mimo-etat');
    let k;
    try {
      k = mimoConfig();
    } catch (e) {
      poser(etat, html`<span class="t-err">${e.message}.</span>`);
      for (const el of [box, $('#mimo-resultats'), $('#mimo-etapes')]) poser(el, '');
      return;
    }
    const reglage = { inclinaisonMecaDeg: mimoUi.tiltM, puissanceW: k.puissanceW };
    if (mimoUi.pointe) reglage.pointage = { azDeg: mimoUi.az, elDeg: mimoUi.el };
    const r = MIMO.caracteristiques(k, reglage);
    const vise = r.vise;
    // Enveloppe SSB et faisceau du livre de codes : coupes par la direction visée
    let ssbH = null;
    let ssbV = null;
    let codeH = null;
    let codeV = null;
    let mb = null;
    if (mimoUi.ssb) {
      const fs = MIMO.faisceauxSsb(k, reglage);
      const ws = fs.map((f) => MIMO.poids(k, Object.assign({}, reglage, { pointage: f })));
      const env = (dir) => MIMO.enveloppeSsb(k, dir, reglage, fs, ws).gainDbi;
      ssbH = [];
      for (let a = -90; a <= 90; a += 0.5) ssbH.push({ angle: a, gainDbi: env({ azDeg: a, elDeg: r.max.elDeg }) });
      ssbV = [];
      for (let e = -45; e <= 30; e += 0.5) ssbV.push({ angle: e, gainDbi: env({ azDeg: r.max.azDeg, elDeg: e }) });
    }
    if (mimoUi.codes && mimoUi.pointe) {
      mb = MIMO.meilleurFaisceau(k, vise, reglage);
      const rc = Object.assign({}, reglage, { numerique: { u: mb.u, v: mb.v } });
      if (k.mode === 'hybride') rc.analogique = { u: mb.u, v: mb.v };
      delete rc.pointage;
      const wc = MIMO.poids(k, rc);
      codeH = MIMO.coupe(k, rc, 'H', { elDeg: r.max.elDeg, pas: 0.5 }, wc).filter((p) => p.angle >= -90 && p.angle <= 90);
      codeV = MIMO.coupe(k, rc, 'V', { azDeg: r.max.azDeg, pas: 0.5 }, wc);
    }
    const gTop = Math.ceil((r.max.gainDbi + 1) / 5) * 5;
    poser(box, [
      brut(mimoGraphe(`Coupe horizontale (élévation ${fmt(r.max.elDeg, 1)}°)`, r.coupeH, { xMin: -90, xMax: 90, gTop, vise: vise.azDeg, maxi: r.faisceauForme ? null : r.max.azDeg, ssb: ssbH, code: codeH, axe: 'azimut' })),
      brut(mimoGraphe(`Coupe verticale (azimut ${fmt(r.max.azDeg, 1)}°)`, r.coupeV, { xMin: -45, xMax: 30, gTop, vise: vise.elDeg, maxi: r.faisceauForme ? null : r.max.elDeg, ssb: ssbV, code: codeV, axe: 'élévation' })),
      html`<div class="small-muted mimo-legende"><div><span class="mimo-l mimo-l-diag"></span> faisceau de trafic</div>${ssbH ? html`<div><span class="mimo-l mimo-l-ssb"></span> enveloppe des faisceaux SSB</div>` : ''}${codeH ? html`<div><span class="mimo-l mimo-l-code"></span> faisceau du livre de codes</div>` : ''}<div><span class="mimo-l mimo-l-vise"></span> direction visée</div>${r.faisceauForme ? '' : html`<div><span class="mimo-l mimo-l-maxi"></span> maximum du diagramme</div>`}</div>`,
    ]);
    const pDbm = 10 * Math.log10(k.puissanceW * 1000);
    const lobe = [r.lobeH, r.lobeV].filter(Boolean).sort((a, b) => b.relatifDb - a.relatifDb)[0];
    const verdict = !r.faisceauForme
      ? html`<span class="t-err">Faisceau non formé dans la direction visée : le maximum part à ${fmt(r.ecartDeg, 1)}° (lobe de réseau).</span>`
      : r.lobeReseau
        ? html`<span class="t-warn">Faisceau formé, mais un lobe de réseau à ${fmt(lobe.relatifDb, 1)} dB disperse la puissance.</span>`
        : html`<span class="t-ok">Faisceau formé dans la direction visée.</span>`;
    poser(etat, html`${k.nTrx + 'T' + k.nTrx + 'R'} · ${k.ne * k.pol} éléments (${k.lignes} × ${k.colonnes} × ${k.pol}) · ${fmt(k.fGHz, 1)} GHz · panneau de ${fmt(k.colonnes * k.dH * k.lambdaM * 100, 0)} × ${fmt(k.lignes * k.dV * k.lambdaM * 100, 0)} cm · ${verdict}`);
    const lignes = [
      ['Gain dans l’axe électrique', `${fmt(r.gainAxe, 1)} dBi`],
      ['Gain vers la direction visée', `${fmt(r.gainVise, 1)} dBi (perte de pointage ${fmt(r.pertePointageDb, 2)} dB)`],
      ['PIRE du faisceau', `${fmt(pDbm + r.gainVise, 1)} dBm (${fmt(k.puissanceW, k.puissanceW < 10 ? 2 : 0)} W + ${fmt(r.gainVise, 1)} dBi)`],
      ['Maximum du diagramme', `${fmt(r.max.gainDbi, 1)} dBi à ${fmt(r.max.azDeg, 1)}° / ${fmt(r.max.elDeg, 1)}°`],
      ['Ouvertures à 3 dB (H × V)', `${fmt(r.ouvertureH, 1)}° × ${fmt(r.ouvertureV, 1)}°`],
      ['Plus fort lobe secondaire', lobe ? `${fmt(lobe.relatifDb, 1)} dB` : '—'],
    ];
    if (mb) lignes.push(['Livre de codes de type I', `${mb.total} faisceaux (${mb.nombre} visibles) ; meilleur l = ${mb.l}, m = ${mb.m} : ${fmt(mb.gainDbi, 1)} dBi, perte de quantification ${fmt(mb.perteQuantifDb, 2)} dB`]);
    if (ssbH) lignes.push(['Faisceaux SSB', `${MIMO.faisceauxSsb(k, reglage).length} faisceaux de balayage ; gain vers la visée ${fmt(MIMO.enveloppeSsb(k, vise, reglage).gainDbi, 1)} dBi`]);
    poser($('#mimo-resultats'), html`<table class="data-table mimo-table"><tbody>${lignes.map(([a, b]) => html`<tr><td>${a}</td><td class="num">${b}</td></tr>`)}</tbody></table>`);
    poser($('#mimo-etapes'), stepsHtml(r.etapes.filter(levelVisible)));
  }
  async function uitResume() {
    const el = $('#uit-resume');
    if (!el) return;
    if (!CUIT || !CUIT.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder des cartes UIT sur le poste.';
      return;
    }
    try {
      const l = await CUIT.Stock.liste();
      el.textContent = l.length ? `${l.length} carte(s) UIT sur ce poste : ${l.slice(0, 6).map((f) => f.id).join(', ')}${l.length > 6 ? ' …' : ''}.` : 'Aucune carte UIT sur ce poste.';
    } catch (e) {
      el.textContent = 'Cartes UIT indisponibles : ' + e.message + '.';
    }
  }
  function openCartesUit() {
    const st = S.topo.settings;
    openDialog(
      'Cartes numériques de l’UIT-R',
      `<div class="mnt">
      <p>Les recommandations de propagation de l’UIT-R fournissent des <b>cartes mondiales</b> : intensité de pluie R0,01 (P.837), hauteur de pluie (P.839), réfractivité (P.453), facteurs des trajets multiples (P.530)… Importez l’<b>archive .zip</b> d’une recommandation telle que l’UIT la publie, ou ses fichiers texte (valeurs + <code>LAT</code> + <code>LON</code>, sélectionnés ensemble). Les cartes restent <b>sur ce poste</b>, sans aucun envoi, et servent hors connexion. <a href="#" id="uit-aide">Où trouver les cartes ?</a></p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="uit-import">Importer des cartes…</button><input type="file" id="uit-file" multiple accept=".zip,.txt,.csv" hidden><span class="small-muted" id="uit-etat"></span></div>
      <div id="uit-liste" style="margin:10px 0"></div>
      <div class="section-title">Valeur en un point</div>
      <div class="inline"><label>Lat.</label><input type="number" id="uit-lat" step="0.0001" value="${num(st.refLat, REF.lat)}" style="width:110px"><span class="unit">° N</span><label>Long.</label><input type="number" id="uit-lon" step="0.0001" value="${num(st.refLon, REF.lon)}" style="width:110px"><span class="unit">° E</span><button class="btn btn-xs" id="uit-lire">Lire les valeurs</button></div>
      <div id="uit-res" class="small-muted" style="margin-top:6px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: uitResume }]
    );
    $('#uit-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'uit');
    });
    $('#uit-import').addEventListener('click', () => $('#uit-file').click());
    $('#uit-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCartesUit(files);
    });
    $('#uit-lire').addEventListener('click', lireCartesUit);
    uitListe();
  }
  async function uitListe() {
    const box = $('#uit-liste');
    if (!box) return;
    if (!CUIT || !CUIT.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des cartes sur le poste.</p>`);
      $('#uit-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await CUIT.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune carte sur ce poste.</p>`);
      return;
    }
    const mo = (o) => fmt(o / 1048576, 1) + ' Mo';
    poser(box, html`<table class="data-table mnt-table"><thead><tr><th>Carte</th><th>Contenu</th><th>Grille</th><th>Valeurs</th><th>Taille</th><th>Importée le</th><th></th></tr></thead><tbody>${l
      .map(
        (f) => html`<tr data-id="${(f.id)}"><td>${(f.id)}</td><td>${(f.libelle)}</td><td class="num">${pasUit(f.dlat)}° × ${pasUit(f.dlon)}°</td><td class="num">${fmt(f.min, 2)} à ${fmt(f.max, 2)}${f.unite ? ' ' + (f.unite) : ''}</td><td class="num">${mo(f.octets)}</td><td>${(f.importe ? new Date(f.importe).toLocaleDateString('fr-FR') : '')}</td><td><button class="btn btn-xs btn-ghost uit-suppr" title="Supprimer cette carte du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} carte(s), ${mo(l.reduce((a, f) => a + f.octets, 0))}. Interpolation selon l’UIT-R P.1144. Si deux versions d’une recommandation sont présentes, la plus récente est lue.</div>`);
    $$('.uit-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la carte « ${id} » de ce poste ?`)) return;
        try {
          await CUIT.Stock.supprimer(id);
          CUIT.magasin.retirer(id);
          log(`Cartes UIT : carte ${id} supprimée de ce poste.`, 'info');
          uitChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        uitListe();
      })
    );
  }
  async function importerCartesUit(files) {
    const etat = $('#uit-etat');
    const dire = (t) => etat && (etat.textContent = t);
    // Chaque archive est lue à part ; les fichiers texte sélectionnés ensemble forment un groupe
    const groupes = files.filter((f) => /\.zip$/i.test(f.name)).map((f) => [f]);
    const textes = files.filter((f) => !/\.zip$/i.test(f.name));
    if (textes.length) groupes.push(textes);
    let n = 0;
    const erreurs = [];
    for (const g of groupes) {
      const noms = g.map((f) => f.name).join(', ');
      dire(`Lecture de ${noms}…`);
      try {
        const { cartes, ignores } = await CUIT.lire(await Promise.all(g.map(async (f) => ({ nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) }))));
        for (const c of cartes) {
          c.importe = new Date().toISOString();
          c.fichier = noms;
          await CUIT.Stock.enregistrer(c);
          CUIT.magasin.retirer(c.id); // relue depuis le poste à la prochaine utilisation
          log(`Cartes UIT : ${c.id} importée (${c.libelle}, grille ${pasUit(c.dlat)}°, ${fmt(c.min, 2)} à ${fmt(c.max, 2)}${c.unite ? ' ' + c.unite : ''}).`, 'ok');
          n++;
        }
        for (const x of ignores) log(`Cartes UIT : ${x}.`, 'info');
      } catch (e) {
        erreurs.push(e.message);
        log('Cartes UIT : ' + e.message + '.', 'error');
      }
    }
    dire((n ? `${n} carte(s) importée(s).` : '') + (erreurs.length ? ` Refusé : ${erreurs.join(' ; ')}.` : ''));
    if (erreurs.length) toast(`${erreurs.length} import(s) refusé(s) : voir le journal.`, 'error');
    else if (n) toast(`${n} carte(s) UIT importée(s).`, 'ok');
    if (n) uitChangees();
    uitListe();
  }
  async function lireCartesUit() {
    stat('uit_lire');
    const res = $('#uit-res');
    const lat = num($('#uit-lat').value, NaN);
    const lon = num($('#uit-lon').value, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      res.textContent = 'Saisissez une latitude (−90 à 90) et une longitude (−180 à 180) en degrés décimaux.';
      return;
    }
    try {
      await CUIT.preparer();
      const l = CUIT.magasin.cartes.slice().sort((a, b) => a.id.localeCompare(b.id));
      if (!l.length) {
        res.textContent = 'Aucune carte sur ce poste : importez-en d’abord.';
        return;
      }
      poser(res, html`<table class="data-table"><tbody>${l
        .map((c) => {
          const v = c.valeur(lat, lon);
          return html`<tr><td>${(c.id)}</td><td>${(c.libelle)}</td><td class="num"><b>${v === null ? 'hors de la carte' : fmt(v, 3) + (c.unite ? ' ' + (c.unite) : '')}</b></td><td class="small-muted">${(CUIT.INTERPOLATIONS[c.interp] || c.interp)}</td></tr>`;
        })
        }</tbody></table>`);
    } catch (e) {
      res.textContent = 'Lecture impossible : ' + e.message + '.';
    }
  }

  /* --- Fond de carte : réglages et cartes importées (gardées sur ce poste) --- */
  function reglerFond(k, v) {
    pushHistory();
    const f = Object.assign({}, S.topo.settings.fond || {});
    if (v === undefined) delete f[k];
    else f[k] = v;
    // Opacité seule : sans objet ; palette et ombrage gardés (choisis avant de cocher le relief)
    if (!Object.keys(f).some((c) => c !== 'opacite')) delete S.topo.settings.fond;
    else S.topo.settings.fond = f;
    fond.cle = '';
    changer('fond', { keepInspector: true });
    renderBackground();
  }
  async function remplirChoixCartes() {
    if (!$('#set-fond-carte') || !MBV.Terrain || !MBV.Terrain.Stock.disponible()) return;
    const remplir = (sel, l, cur) => {
      if (sel) poser(sel, [html`<option value="">Aucune</option>`, l.map((c) => html`<option value="${(c.id)}" ${c.id === cur ? 'selected' : ''}>${(c.nom)}</option>`), cur && !l.some((c) => c.id === cur) ? html`<option value="${(cur)}" selected>(absente de ce poste)</option>` : '']);
    };
    try {
      const f = S.topo.settings.fond || {};
      remplir($('#set-fond-carte'), await MBV.Terrain.Stock.listeCartes(), f.carte || '');
      remplir($('#set-fond-vecteurs'), await MBV.Terrain.Stock.listeVecteurs(), f.vecteurs || '');
    } catch (e) {
      /* stockage indisponible : choix « Aucune » seulement */
    }
  }
  const empriseTxt = (e) => `${fmt(e.nord, 4)}° N → ${fmt(e.sud, 4)}° · ${fmt(e.ouest, 4)}° → ${fmt(e.est, 4)}° E`;
  function openCartes() {
    openDialog(
      'Cartes de fond (hors ligne)',
      `<div class="mnt">
      <p><b>Paquet de carte OpenStreetMap</b> (<code>.mbvcarte</code>) : routes, pistes, cours d’eau, zones bâties, forêts, limites et localités d’une région, préparé une fois par l’enseignant avec <code>node tools/carte-region.js</code> (voir le guide) et copié sur les postes. Dessiné sous le réseau, hors connexion, avec la mention « © les contributeurs d’OpenStreetMap ».</p>
      <p>Ou une <b>carte géoréférencée</b> en degrés (WGS 84) : image <code>.png</code> ou <code>.jpg</code> avec son fichier de géoréférencement (<code>.pgw</code>, <code>.jgw</code>, <code>.wld</code> : sélectionnez les deux fichiers ensemble, export QGIS « Enregistrer comme image »), superposition Google Earth <code>.kmz</code> (ou <code>.kml</code> + image), ou image seule (emprise à saisir). La carte reste <b>sur ce poste</b> et s’affiche sous le réseau, hors connexion. Vérifiez que vous avez le droit d’utiliser la carte (licence, mention de la source).</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="cartes-import">Importer une carte…</button><input type="file" id="cartes-file" multiple accept=".mbvcarte,.png,.jpg,.jpeg,.pgw,.jgw,.pngw,.jpgw,.wld,.kml,.kmz" hidden><span class="small-muted" id="cartes-etat"></span></div>
      <div id="cartes-emprise"></div>
      <div id="paquets-liste" style="margin:10px 0"></div>
      <div id="cartes-liste" style="margin:10px 0"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: remplirChoixCartes }]
    );
    $('#cartes-import').addEventListener('click', () => $('#cartes-file').click());
    $('#cartes-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCartes(files);
    });
    cartesListe();
  }
  async function cartesListe() {
    const box = $('#cartes-liste');
    if (!box) return;
    if (!MBV.Terrain || !MBV.Terrain.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des cartes sur le poste.</p>`);
      $('#cartes-import').disabled = true;
      return;
    }
    paquetsListe();
    const l = await MBV.Terrain.Stock.listeCartes();
    const cur = (S.topo.settings.fond || {}).carte;
    poser(box, l.length
      ? html`<table class="data-table cartes-table"><thead><tr><th>Carte</th><th>Emprise</th><th>Pixels</th><th>Taille</th><th></th></tr></thead><tbody>${l
          .map((c) => html`<tr data-id="${(c.id)}"><td>${(c.nom)}${c.id === cur ? html` <b>(affichée)</b>` : ''}</td><td class="small-muted">${(empriseTxt(c.emprise))}</td><td class="num">${c.largeur} × ${c.hauteur}</td><td class="num">${fmt(c.taille / 1048576, 1)} Mo</td><td><button class="btn btn-xs carte-voir">Afficher</button> <button class="btn btn-xs btn-ghost carte-suppr">Supprimer</button></td></tr>`)
          }</tbody></table>`
      : html`<p class="small-muted">Aucune carte sur ce poste.</p>`);
    $$('.carte-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        reglerFond('carte', b.closest('tr').dataset.id);
        cartesListe();
      })
    );
    $$('.carte-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        const nom = b.closest('tr').cells[0].textContent;
        if (!confirm(`Supprimer la carte « ${nom} » de ce poste ?`)) return;
        await MBV.Terrain.Stock.supprimerCarte(id);
        fond.cartes.delete(id);
        if ((S.topo.settings.fond || {}).carte === id) reglerFond('carte', undefined);
        log(`Fond de carte : « ${nom} » supprimée de ce poste.`, 'info');
        cartesListe();
      })
    );
  }
  /** Paquets de carte OpenStreetMap gardés sur ce poste. */
  async function paquetsListe() {
    const box = $('#paquets-liste');
    if (!box) return;
    const l = await MBV.Terrain.Stock.listeVecteurs();
    const cur = (S.topo.settings.fond || {}).vecteurs;
    const date = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
    poser(box, l.length
      ? html`<table class="data-table cartes-table"><thead><tr><th>Paquet de carte (OpenStreetMap)</th><th>Emprise</th><th>Données du</th><th>Taille</th><th></th></tr></thead><tbody>${l
          .map((c) => html`<tr data-id="${(c.id)}"><td>${(c.nom)}${c.id === cur ? html` <b>(affiché)</b>` : ''}</td><td class="small-muted">${(empriseTxt(c.emprise))}</td><td class="num">${date(c.dateDonnees)}</td><td class="num">${fmt(c.taille / 1048576, 1)} Mo</td><td><button class="btn btn-xs paquet-voir">Afficher</button> <button class="btn btn-xs btn-ghost paquet-suppr">Supprimer</button></td></tr>`)
          }</tbody></table>`
      : html`<p class="small-muted">Aucun paquet de carte OpenStreetMap sur ce poste.</p>`);
    $$('.paquet-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        reglerFond('vecteurs', b.closest('tr').dataset.id);
        voirEmprise(l.find((c) => c.id === b.closest('tr').dataset.id));
        paquetsListe();
      })
    );
    $$('.paquet-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        const nom = b.closest('tr').cells[0].textContent;
        if (!confirm(`Supprimer le paquet de carte « ${nom} » de ce poste ?`)) return;
        await MBV.Terrain.Stock.supprimerVecteurs(id);
        fond.paquets.delete(id);
        if ((S.topo.settings.fond || {}).vecteurs === id) reglerFond('vecteurs', undefined);
        log(`Fond de carte : paquet « ${nom} » supprimé de ce poste.`, 'info');
        paquetsListe();
      })
    );
  }
  /** Garde un paquet de carte (.mbvcarte) sur le poste après l'avoir relu entièrement. */
  async function importerPaquet(f) {
    const octets = new Uint8Array(await f.arrayBuffer());
    const p = await MBV.Carte.ouvrirPaquet(octets, f.name);
    const deja = (await MBV.Terrain.Stock.listeVecteurs()).find((c) => c.nom === p.nom && c.dateDonnees === p.dateDonnees && c.taille === octets.byteLength);
    const id = deja ? deja.id : 'paquet-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await MBV.Terrain.Stock.enregistrerVecteurs({ id, nom: p.nom, emprise: p.emprise, attribution: p.attribution, dateDonnees: p.dateDonnees, extrait: p.extrait, octets: octets.buffer, importe: new Date().toISOString() });
    fond.paquets.delete(id);
    stat('carte_paquet');
    log(`Fond de carte : paquet « ${p.nom} » importé (${p.lignes.length.toLocaleString('fr-FR')} lignes, ${p.surfaces.length.toLocaleString('fr-FR')} surfaces, ${p.lieux.length.toLocaleString('fr-FR')} localités ; ${empriseTxt(p.emprise)}).`, 'ok');
    return { id, emprise: p.emprise };
  }
  /** Montre une emprise si elle est loin de la vue : origine du plan déplacée seulement si le projet n'a aucun site en coordonnées réelles. */
  function voirEmprise(e) {
    if (!e) return;
    const v = visibleWorld();
    const c = M.planDe((e.nord + e.sud) / 2, (e.est + e.ouest) / 2);
    if (c.x > v.x0 && c.x < v.x1 && c.y > v.y0 && c.y < v.y1) return;
    const a = M.planDe(e.nord, e.ouest);
    const b = M.planDe(e.sud, e.est);
    if (a.y < HORIZON_Y - 1 && !S.topo.nodes.some((n) => M.enCoordonnees(n))) {
      log('La carte est au nord de l’origine du plan : déplacez l’origine du plan (réglages du projet) ou importez des sites en coordonnées réelles pour la voir.', 'warn');
      return;
    }
    const r = wrap.getBoundingClientRect();
    const k = U.clamp(Math.min(r.width / Math.max(1, b.x - a.x), r.height / Math.max(1, b.y - a.y)) * 0.9, 0.05, 4);
    S.view.k = k;
    S.view.x = r.width / 2 - k * c.x;
    S.view.y = r.height / 2 - k * c.y;
    applyView();
  }
  const TYPES_IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
  const extDe = (n) => String(n).split('.').pop().toLowerCase();
  /** Garde une carte (image + emprise) sur le poste et l'affiche. */
  async function enregistrerCarte(nom, octets, type, emprise, wf) {
    const bmp = await createImageBitmap(new Blob([octets], { type }));
    if (bmp.width * bmp.height > MBV.Carte.MAX_PIXELS_CARTE) throw new Error(`${nom} : image trop grande (${Math.round((bmp.width * bmp.height) / 1e6)} millions de pixels, 50 au plus)`);
    const e = wf ? MBV.Carte.lireWorldFile(wf, bmp.width, bmp.height, nom) : MBV.Carte.controlerEmprise(emprise, nom);
    const id = 'carte-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await MBV.Terrain.Stock.enregistrerCarte({ id, nom, emprise: e, largeur: bmp.width, hauteur: bmp.height, type, octets, importe: new Date().toISOString() });
    log(`Fond de carte : « ${nom} » importée (${bmp.width} × ${bmp.height} pixels, ${empriseTxt(e)}).`, 'ok');
    return id;
  }
  async function importerCartes(files) {
    const etat = $('#cartes-etat');
    const dire = (t) => etat && (etat.textContent = t);
    const erreurs = [];
    let derniere = null;
    let paquetOk = false;
    const images = files.filter((f) => TYPES_IMAGE[extDe(f.name)]);
    const base = (n) => n.replace(/\.[^.]+$/, '').toLowerCase();
    const utilisees = new Set();
    for (const f of files) {
      const x = extDe(f.name);
      try {
        if (x === 'mbvcarte') {
          dire(`Lecture de ${f.name}…`);
          const r = await importerPaquet(f);
          reglerFond('vecteurs', r.id);
          voirEmprise(r.emprise);
          paquetOk = true;
          continue;
        }
        if (x === 'kmz') {
          dire(`Lecture de ${f.name}…`);
          const zip = await MBV.Terrain.lireZip(f.name, await f.arrayBuffer());
          const kml = zip.find((z) => /\.kml$/i.test(z.nom));
          if (!kml) throw new Error(`${f.name} : aucun fichier .kml dans l’archive`);
          const k = MBV.Carte.lireKml(new TextDecoder().decode(kml.donnees), f.name);
          const img = zip.find((z) => k.image && z.nom.replace(/^\.\//, '') === k.image.replace(/^\.\//, ''));
          if (!img || !TYPES_IMAGE[extDe(img.nom)]) throw new Error(`${f.name} : image de la superposition absente ou d’un format non lu (.png / .jpg)`);
          derniere = await enregistrerCarte(k.nom || f.name.replace(/\.kmz$/i, ''), img.donnees.slice().buffer, TYPES_IMAGE[extDe(img.nom)], k.emprise);
        } else if (x === 'kml') {
          const k = MBV.Carte.lireKml(await f.text(), f.name);
          const nomImg = (k.image || '').split('/').pop().toLowerCase();
          const img = images.find((i) => i.name.toLowerCase() === nomImg);
          if (!img) throw new Error(`${f.name} : sélectionnez aussi l’image « ${k.image || '?'} » avec le fichier .kml`);
          utilisees.add(img);
          derniere = await enregistrerCarte(k.nom || base(img.name), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], k.emprise);
        } else if (!TYPES_IMAGE[x] && !['pgw', 'jgw', 'pngw', 'jpgw', 'wld', 'tfw'].includes(x)) throw new Error(`${f.name} : format non reconnu (paquet .mbvcarte, image .png / .jpg avec .pgw / .jgw / .wld, .kml ou .kmz)`);
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    // Images avec leur fichier de géoréférencement (même nom), ou seules : emprise à saisir
    const seules = [];
    for (const img of images) {
      if (utilisees.has(img)) continue;
      const wf = files.find((f) => ['pgw', 'jgw', 'pngw', 'jpgw', 'wld', 'tfw'].includes(extDe(f.name)) && base(f.name) === base(img.name));
      try {
        if (wf) derniere = await enregistrerCarte(base(img.name), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], null, await wf.text());
        else seules.push(img);
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    for (const m of erreurs) log('Fond de carte : ' + m + '.', 'error');
    dire(erreurs.length ? 'Refusé : ' + erreurs.join(' ; ') + '.' : derniere ? 'Carte importée et affichée.' : paquetOk ? 'Paquet de carte importé et affiché.' : '');
    if (derniere) reglerFond('carte', derniere);
    if (seules.length) demanderEmprise(seules[0]);
    cartesListe();
  }
  /** Image sans géoréférencement : emprise saisie (degrés décimaux ou DMS). */
  function demanderEmprise(img) {
    const box = $('#cartes-emprise');
    if (!box) return;
    poser(box, html`<div class="section"><div class="section-title">Emprise de « ${(img.name)} »</div><p class="small-muted">Pas de fichier de géoréférencement : saisissez les bords de l’image (degrés décimaux, ouest et sud en négatif, ou DMS).</p>
      <div class="inline"><label>Nord</label><input type="text" id="emp-n" style="width:110px"><label>Sud</label><input type="text" id="emp-s" style="width:110px"></div>
      <div class="inline" style="margin-top:4px"><label>Ouest</label><input type="text" id="emp-o" style="width:110px"><label>Est</label><input type="text" id="emp-e" style="width:110px"><button class="btn btn-xs btn-accent" id="emp-ok">Enregistrer la carte</button></div></div>`);
    $('#emp-ok').addEventListener('click', async () => {
      const L = (id, a) => PROJET.lireAngle($('#' + id).value, a);
      try {
        const id = await enregistrerCarte(img.name.replace(/\.[^.]+$/, ''), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], { nord: L('emp-n', 'lat'), sud: L('emp-s', 'lat'), ouest: L('emp-o', 'lon'), est: L('emp-e', 'lon') });
        poser(box, '');
        reglerFond('carte', id);
        $('#cartes-etat').textContent = 'Carte importée et affichée.';
        cartesListe();
      } catch (e) {
        $('#cartes-etat').textContent = 'Refusé : ' + e.message + '.';
      }
    });
  }

  /* --- Sites en coordonnées réelles : import et export CSV --- */
  /** Origine du plan au nord-ouest des sites en coordonnées réelles, si l'un d'eux sortirait du plan (au nord) ou en serait très loin. */
  function realignerOrigine() {
    const sites = S.topo.nodes.filter((n) => M.enCoordonnees(n));
    if (!sites.length) return false;
    const pos = sites.map((n) => M.planDe(num(n.props.lat), num(n.props.lon)));
    if (pos.every((p) => p.y >= GROUND_MIN_Y + GRID && Math.abs(p.x) < 40000 && p.y < 40000)) return false;
    const st = S.topo.settings;
    const k = kmPerPx();
    const latMax = Math.max(...sites.map((n) => num(n.props.lat)));
    const lonMin = Math.min(...sites.map((n) => num(n.props.lon)));
    st.refLat = Math.round((latMax + ((GROUND_MIN_Y + 2 * GRID - HORIZON_Y) * k) / 111.32) * 1e4) / 1e4;
    st.refLon = Math.round((lonMin - (2 * GRID * k) / (111.32 * Math.cos(U.deg2rad(latMax)))) * 1e4) / 1e4;
    const surPlan = S.topo.nodes.filter((n) => (n.type === 'tower' || n.type === 'building') && !M.enCoordonnees(n)).length;
    log(`Origine du plan déplacée au nord-ouest des sites : ${geoTxt({ lat: st.refLat, lon: st.refLon })}.${surPlan ? ` ${surPlan} site(s) placé(s) sur le plan changent donc de coordonnées géographiques.` : ''}`, surPlan ? 'warn' : 'info');
    return true;
  }
  /** Sites d'un fichier CSV, Excel (.xlsx) ou Google Earth (.kml, .kmz) → { sites, erreurs }. */
  async function lireFichierSites(file) {
    const x = extDe(file.name);
    if (x === 'kml') return PROJET.lireSitesKml(await file.text());
    if (x === 'kmz' || x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => (x === 'kmz' ? /\.kml$/i.test(n) : /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n)));
      } catch (e) {
        return { sites: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      if (x === 'xlsx') return PROJET.lireSitesXlsx(entrees);
      const kml = entrees.find((z) => /(^|\/)doc\.kml$/i.test(z.nom)) || entrees[0];
      return kml ? PROJET.lireSitesKml(new TextDecoder().decode(kml.donnees)) : { sites: [], erreurs: [`${file.name} : aucun fichier .kml dans l’archive.`] };
    }
    if (x === 'xls' || x === 'ods') return { sites: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return PROJET.lireSitesCsv(await file.text());
  }
  function importerSites(file) {
    if (lockedMsg()) return;
    lireFichierSites(file).then((lu) => {
      const liste = (t) => html`<ul>${t.slice(0, 15).map((x) => html`<li>${(x)}</li>`)}${t.length > 15 ? html`<li>… et ${t.length - 15} autre(s), voir le journal.</li>` : ''}</ul>`;
      for (const m of lu.erreurs) log('Import de sites : ' + m, 'warn');
      if (!lu.sites.length) {
        openDialog('Import de sites refusé', html`<p>Aucun site n’a pu être lu dans « ${(file.name)} ». Attendu : CSV ou Excel avec une ligne d’en-tête (nom ; latitude ; longitude ; et, facultatifs, altitude ; hauteur ; type), puis un site par ligne ; ou fichier Google Earth (.kml, .kmz) avec des repères ponctuels.</p>${liste(lu.erreurs)}`, [{ label: 'Fermer', cls: 'btn-accent' }]);
        return;
      }
      pushHistory();
      let crees = 0;
      let places = 0;
      for (const x of lu.sites) {
        let n = S.topo.nodes.find((m) => (m.type === 'tower' || m.type === 'building') && m.name === x.nom);
        if (n) places++;
        else {
          n = ensureDefaults({ id: U.uid('n'), type: x.type, name: x.nom, x: 0, y: GROUND_MIN_Y, props: {} });
          S.topo.nodes.push(n);
          crees++;
        }
        n.props.coordMode = 'manual';
        n.props.lat = Math.round(x.lat * 1e7) / 1e7;
        n.props.lon = Math.round(x.lon * 1e7) / 1e7;
        if (x.groundM !== null) n.props.groundM = x.groundM;
        if (x.heightM !== null && n.type === 'tower') setTowerHeight(n, U.clamp(Math.round(x.heightM), TOWER_MIN_M, TOWER_MAX_M));
      }
      realignerOrigine();
      changer('structure');
      fitView(true);
      log(`Import de sites (${file.name}) : ${crees} site(s) créé(s), ${places} site(s) existant(s) placé(s) d’après leurs coordonnées.`, 'ok');
      toast(`${crees + places} site(s) importé(s)${lu.erreurs.length ? ` ; ${lu.erreurs.length} ligne(s) signalée(s)` : ''}.`, lu.erreurs.length ? 'info' : 'ok');
      if (lu.erreurs.length) openDialog('Sites importés avec réserves', html`<p>${crees + places} site(s) importé(s). Lignes signalées :</p>${liste(lu.erreurs)}`, [{ label: 'Fermer', cls: 'btn-accent' }]);
    });
  }
  function exporterSites() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([M.ecrireSitesCsv()], { type: 'text/csv' }));
    a.download = (S.topo.settings.title || 'topologie').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '-sites.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    log('Sites exportés : ' + a.download, 'ok');
  }

  /* --- Révisions du projet (phase 6, étape 1) : indices A, B, …, projet tel que conçu et résultats figés (projet.js, moteur.js) --- */
  const revisions = () => (Array.isArray(S.topo.revisions) ? S.topo.revisions : []);
  const lsTexte = (k) => {
    try {
      return localStorage.getItem(k) || '';
    } catch (e) {
      return '';
    }
  };
  const revStatutTxt = (r) => {
    const st = PROJET.statutRevision(r);
    return html`<span class="rev-statut rev-${st || 'aucun'}">${PROJET.STATUT_LIBELLE[st]}</span>`;
  };
  /* --- Signature électronique des visas (phase 6, étape 4) : vérification dans toutes les versions --- */
  const SIG_ETAT = new WeakMap(); // visa → 'valide' | 'invalide'
  const sigSubtle = () => (window.crypto && window.crypto.subtle) || null;
  /** Vérifie les signatures des visas du projet (mémorisées par visa) ; rend les visas dont la signature est invalide. */
  async function verifierSignatures() {
    const sub = sigSubtle();
    const invalides = [];
    if (!sub) return invalides;
    for (const r of revisions())
      for (let i = 0; i < (r.visas || []).length; i++) {
        const v = r.visas[i];
        if (!v.signature) continue;
        if (!SIG_ETAT.has(v)) SIG_ETAT.set(v, await PROJET.verifierVisa(r, i, sub));
        if (SIG_ETAT.get(v) === 'invalide') invalides.push({ r, v });
      }
    return invalides;
  }
  const cleTxt = (id) => PROJET.empreinteTxt(id, true);
  /** Signature d'un visa, lisible. */
  function sigTxt(v) {
    if (!v.signature) return html`<small class="small-muted">non signé</small>`;
    const e = SIG_ETAT.get(v);
    if (e === 'valide') return html`<span class="t-ok">✔ signé</span><br><small>clé ${(cleTxt(v.signature.id))}</small>`;
    if (e === 'invalide') return html`<span class="t-err">✗ signature invalide</span>`;
    return html`<small class="small-muted">vérification…</small>`;
  }
  /** Après vérification des signatures : liste et détail de la fenêtre des révisions redessinés. */
  function revRafraichirSignatures() {
    if (!revisions().some((r) => (r.visas || []).some((v) => v.signature && !SIG_ETAT.has(v)))) return Promise.resolve();
    return verifierSignatures().then(() => {
      if ($('#rev-liste')) revListe();
      const d = $('#rev-detail');
      const r = d && d.dataset.vue === 'resultats' && revisions().find((x) => x.indice === d.dataset.indice);
      if (r) revResultats(r);
    });
  }
  /** Projet chargé : signatures invalides signalées dans le journal. */
  function revSignaturesApresChargement() {
    if (!revisions().some((r) => (r.visas || []).some((v) => v.signature))) return;
    verifierSignatures().then((inv) => {
      for (const { r, v } of inv) log(`Révision ${r.indice} : la signature électronique du visa « ${PROJET.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » est invalide (visa, visas précédents ou contenu modifiés après la signature).`, 'warn');
    });
  }
  let SIGN = null; // version enseignant : clé de signature du poste (créer, signer)
  
  /** Empreintes d'une révision (phase 6, étape 3) : contenu scellé (vérifié) et indice visé. */
  function revEmpreinteHtml(r) {
    const ok = PROJET.revisionIntacte(r);
    const etat = ok === true ? html`<span class="t-ok">contenu intact</span>` : ok === false ? html`<span class="t-err">contenu modifié en dehors de l’application : la révision ne fait plus foi</span>` : html`<span class="t-warn">révision sans empreinte</span>`;
    return html`<div class="rev-empreinte small-muted">Empreinte du contenu (SHA-256) : <code>${(PROJET.empreinteTxt(r.empreinte || PROJET.empreinteRevision(r)))}</code> · ${etat}<br>Empreinte de l’indice visé : <code>${(PROJET.empreinteTxt(PROJET.empreinteVisee(r)))}</code></div>`;
  }
  /** Visas d'une révision (circuit de validation, phase 6, étape 2). */
  function revVisasHtml(r) {
    const v = r.visas || [];
    if (!v.length) return html`<p class="small-muted">Aucun visa.</p>`;
    return html`<table class="data-table"><thead><tr><th>Visa</th><th>Nom · fonction</th><th>Date</th><th>Observation</th><th>Signature électronique</th></tr></thead><tbody>${v.map((x) => html`<tr><td>${(PROJET.ROLE_LIBELLE[x.role])}</td><td>${(x.nom)}${x.fonction ? html`<br><small>${(x.fonction)}</small>` : ''}</td><td><small>${(revDate(x.date))}</small></td><td><small>${(x.observation || '')}</small></td><td class="rev-sig">${sigTxt(x)}</td></tr>`)}</tbody></table>`;
  }
  const revDate = (iso) => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—';
  };
  /** Dernière révision et modifications faites depuis (réseau tel que conçu : pannes et coupures n'y figurent jamais). */
  function revEtat() {
    return MBV.Moteur.etatRevisions(serialize());
  }
  let revMinuterie = 0;
  /** Résumé des révisions recalculé après 300 ms sans modification (réglages du projet affichés). */
  function planifierRevResume() {
    clearTimeout(revMinuterie);
    revMinuterie = setTimeout(revResume, 300);
  }
  function revResume() {
    const box = $('#rev-resume');
    if (!box) return;
    const revs = revisions();
    if (!revs.length) return void (box.textContent = 'Aucune révision figée : le projet n’a pas encore d’indice.');
    const e = revEtat();
    const d = e.derniere;
    const n = e.differences.length;
    poser(box, html`Indice <b>${(d.indice)}</b> du ${(revDate(d.date))}${d.auteur ? ' (' + (d.auteur) + ')' : ''}, ${(PROJET.STATUT_LIBELLE[PROJET.statutRevision(d)])} · ${n ? html`<span class="t-warn">${n} modification${n > 1 ? 's' : ''} non figée${n > 1 ? 's' : ''}</span>` : html`<span class="t-ok">aucune modification depuis</span>`}.`);
  }
  /** Valeurs d'une liaison figée, lisibles (une ligne par sens). */
  function revValeursHtml(l) {
    const v = l.valeurs || {};
    const sens = { ab: 'A → B', ba: 'B → A', dl: 'descendant', ul: 'montant', aller: 'aller', retour: 'retour' };
    const lignes = [];
    for (const [k, t] of Object.entries(sens)) {
      const p = [];
      if (v['rsl_' + k] !== undefined) p.push(`RSL ${fmt(v['rsl_' + k], 1)} dBm`);
      if (v['esn0_' + k] !== undefined) p.push(`Es/N0 ${fmt(v['esn0_' + k], 1)} dB`);
      if (v['marge_' + k] !== undefined && v['marge_' + k] !== null) p.push(`marge ${fmt(v['marge_' + k], 1)} dB`);
      if (v['modulation_' + k]) p.push(v['modulation_' + k]);
      if (v['modcod_' + k]) p.push(v['modcod_' + k]);
      if (v['debit_' + k] !== undefined && v['debit_' + k] !== null) p.push(`${fmt(v['debit_' + k], 0)} Mbit/s`);
      if (v['dispo_' + k] !== undefined && v['dispo_' + k] !== null) p.push(`disponibilité ${fmt(v['dispo_' + k], 4)} %`);
      if (p.length) lignes.push(html`<small>${t} :</small> ${joindre(p, ' · ')}`);
    }
    if (v.rtt !== undefined && v.rtt !== null) lignes.push(html`<small>RTT</small> ${fmt(v.rtt, 0)} ms`);
    if (v.cn !== undefined && v.cn !== null) lignes.push(html`<small>C/N</small> ${fmt(v.cn, 1)} dB`);
    return lignes.length ? joindre(lignes, '<br>') : '—';
  }
  const REV_STATUT = { optimal: ['ok', 'optimale'], degraded: ['warn', 'dégradée'], down: ['err', 'coupée'], ok: ['ok', 'assuré'], partial: ['warn', 'partiel'] };
  const revStatut = (st) => {
    const x = REV_STATUT[st] || ['', st || '—'];
    return html`<span class="t-${x[0]}">${x[1]}</span>`;
  };
  function openRevisions() {
    if (S.examActive) return toast('Examen en cours : les révisions du projet ne sont pas disponibles.', 'warn');
    const revs = revisions();
    const e = revEtat();
    const indice = PROJET.indiceSuivant(revs);
    let auteur = (S.topo.settings.projet && S.topo.settings.projet.auteur) || '';
    try {
      auteur = auteur || localStorage.getItem('mbv-auteur') || '';
    } catch (err) {
      /* stockage indisponible */
    }
    const objet = revs.length ? PROJET.texteDifferences(e.differences).join('\n') : 'Première émission.';
    const fonction = lsTexte('mbv-fonction');
    const plein = revs.length >= PROJET.REVISIONS_MAX;
    openDialog(
      'Révisions du projet',
      html`<div class="mnt revisions">
      <p>Une <b>révision</b> fige l’état du projet sous un <b>indice</b> (A, B, C…) : le réseau <b>tel que conçu</b> (pannes simulées réparées, coupures retirées, ciel clair), ses <b>résultats principaux</b>, la version du moteur et les méthodes de calcul, avec la date, l’auteur et l’objet des modifications. Les révisions sont enregistrées <b>dans le fichier du projet</b> et ne changent plus ensuite : elles gardent la trace de ce qui a été remis.</p>
      <div class="calc-group-title">${revs.length ? 'Modifications depuis l’indice ' + e.derniere.indice : 'Nouvelle révision'}</div>
      ${revs.length ? (e.differences.length ? html`<ul class="rev-diff">${PROJET.texteDifferences(e.differences, 15).map((x) => html`<li>${(x)}</li>`)}</ul>` : html`<p class="small-muted">Aucune modification du réseau tel que conçu depuis cette révision.</p>`) : ''}
      ${
        plein
          ? html`<p class="t-warn">Nombre maximal de révisions atteint (${PROJET.REVISIONS_MAX}).</p>`
          : html`<div class="field"><label for="rev-auteur">Auteur</label><input type="text" id="rev-auteur" value="${(auteur)}" maxlength="120"></div>
      <div class="field"><label for="rev-fonction">Fonction</label><input type="text" id="rev-fonction" value="${(fonction)}" maxlength="120" placeholder="ex. ingénieur radio, bureau d’études"></div>
      <div class="field"><label for="rev-objet">Objet des modifications</label><textarea id="rev-objet" rows="4" maxlength="4000">${(objet)}</textarea></div>
      <div id="rev-signer-zone"></div>
      <div class="inline"><button class="btn btn-xs btn-accent" id="rev-figer">Figer l’indice ${(indice)}</button><span class="small-muted" id="rev-msg"></span></div>`
      }
      <div id="sig-cle" class="sig-cle" style="margin-top:10px"></div>
      <div class="calc-group-title" style="margin-top:12px">Révisions du projet (${revs.length})</div>
      <div class="inline" style="margin:4px 0"><button class="btn btn-xs" id="rev-verifier" title="Intégrité, signatures et recalcul de chaque indice de ce projet, ou d’un projet reçu">Vérifier…</button></div>
      <div id="rev-liste"></div>
      <div id="rev-detail" style="margin-top:10px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: revResume }]
    );
    $('#rev-verifier').addEventListener('click', () => openVerifier());
    if ($('#rev-figer')) $('#rev-figer').addEventListener('click', () => figerRevision($('#rev-objet').value, $('#rev-auteur').value, $('#rev-fonction').value));
    revListe();
    if (SIGN) SIGN.afficher();
    revRafraichirSignatures();
  }
  async function figerRevision(objet, auteur, fonction) {
    if (lockedMsg()) return;
    const ob = String(objet || '').trim();
    if (!ob) return void poser($('#rev-msg'), html`<span class="t-err">Indiquez l’objet des modifications.</span>`);
    const revs = revisions();
    if (revs.length && !revEtat().differences.length && !confirm('Aucune modification depuis la dernière révision. Figer quand même un nouvel indice ?')) return;
    const indice = PROJET.indiceSuivant(revs);
    const cle = SIGN && SIGN.coche('#rev-signer-zone') ? await SIGN.cle() : null;
    const rev = MBV.Moteur.figerRevision(serialize(), { indice, objet: ob, auteur: cle ? cle.nom : String(auteur || '').trim(), fonction: cle ? cle.fonction || '' : String(fonction || '').trim() });
    if (cle)
      try {
        await SIGN.signer(rev, cle);
      } catch (e) {
        return void poser($('#rev-msg'), html`<span class="t-err">Signature impossible : ${(e.message)}.</span>`);
      }
    pushHistory();
    S.topo.revisions = revs.concat(rev);
    try {
      if (rev.auteur) localStorage.setItem('mbv-auteur', rev.auteur);
      if (rev.visas[0] && rev.visas[0].fonction) localStorage.setItem('mbv-fonction', rev.visas[0].fonction);
    } catch (e) {
      /* stockage indisponible */
    }
    stat('rev_figer');
    if (cle) stat('rev_signer');
    log(`Révision ${indice} figée (${rev.resultats.liaisons.length} liaison(s) radio, ${rev.resultats.services.length} service(s))${cle ? ', visa « établi par » signé électroniquement' : ''}.`, 'ok');
    openRevisions();
    revResume();
  }
  function revListe() {
    const box = $('#rev-liste');
    if (!box) return;
    const revs = revisions();
    if (!revs.length) return void poser(box, html`<p class="small-muted">Aucune révision figée.</p>`);
    const h = [html`<table class="data-table rev-table"><thead><tr><th>Indice</th><th>Date · auteur</th><th>Statut</th><th>Objet</th><th>Liaisons</th><th></th></tr></thead><tbody>`];
    for (let i = revs.length - 1; i >= 0; i--) {
      const r = revs[i];
      const L = r.resultats.liaisons;
      const nb = (st) => L.filter((l) => l.statut === st).length;
      const etat = [nb('optimal') && `${nb('optimal')} optimale(s)`, nb('degraded') && html`<span class="t-warn">${nb('degraded')} dégradée(s)</span>`, nb('down') && html`<span class="t-err">${nb('down')} coupée(s)</span>`].filter(Boolean);
      const ob = r.objet.split('\n');
      const intacte = PROJET.revisionIntacte(r);
      h.push(html`<tr data-i="${i}"><td><b>${(r.indice)}</b><br><small class="rev-court${intacte === false ? ' t-err' : ''}" title="Empreinte du contenu (SHA-256)${intacte === false ? ' : contenu modifié en dehors de l’application' : ''}">${((r.empreinte || '').slice(0, 8) || '—')}${intacte === false ? ' ✗' : ''}</small></td><td><small>${(revDate(r.date))}${r.auteur ? html`<br>${r.auteur}` : ''}<br>moteur ${(r.moteur || '?')}</small></td><td>${revStatutTxt(r)}</td><td><small>${(ob.slice(0, 3).join(' · '))}${ob.length > 3 ? ` · … (${ob.length - 3} autre(s))` : ''}</small></td><td><small>${L.length}${etat.length ? html` : ${joindre(etat, ', ')}` : ''}</small></td><td class="rev-actions"><button class="btn btn-xs rev-voir">Résultats</button> <button class="btn btn-xs rev-comparer" title="Modifications entre cette révision et le projet actuel">Comparer</button> <button class="btn btn-xs rev-exporter" title="Enregistrer le projet de cette révision (.json)">Exporter</button> <button class="btn btn-xs rev-restaurer" title="Remplacer le projet actuel par celui de cette révision (les révisions sont gardées ; annulable)">Restaurer</button>${PROJET.roleSuivant(r) ? html` <button class="btn btn-xs rev-viser" title="Ajouter le visa suivant du circuit de validation">Viser…</button>` : ''}${i === revs.length - 1 && PROJET.statutRevision(r) !== 'approuve' ? html` <button class="btn btn-xs btn-ghost rev-suppr" title="Supprimer la dernière révision (annulable)" aria-label="Supprimer la dernière révision">✕</button>` : ''}</td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    const de = (b) => revs[Number(b.closest('tr').dataset.i)];
    $$('.rev-voir', box).forEach((b) => b.addEventListener('click', () => revResultats(de(b))));
    $$('.rev-comparer', box).forEach((b) => b.addEventListener('click', () => revComparer(de(b))));
    $$('.rev-exporter', box).forEach((b) => b.addEventListener('click', () => revExporter(de(b))));
    $$('.rev-restaurer', box).forEach((b) => b.addEventListener('click', () => revRestaurer(de(b))));
    $$('.rev-viser', box).forEach((b) => b.addEventListener('click', () => revViser(de(b))));
    $$('.rev-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        if (lockedMsg()) return;
        const r = de(b);
        if (!confirm(`Supprimer la révision ${r.indice} ? (Modifier › Annuler la rétablit.)`)) return;
        pushHistory();
        const reste = revisions().slice(0, -1);
        if (reste.length) S.topo.revisions = reste;
        else delete S.topo.revisions;
        log(`Révision ${r.indice} supprimée.`, 'warn');
        openRevisions();
        revResume();
      })
    );
  }
  function revResultats(r) {
    const box = $('#rev-detail');
    stat('rev_resultats');
    const h = [html`<div class="calc-group-title">Circuit de validation de l’indice ${(r.indice)} : ${revStatutTxt(r)}</div>${revVisasHtml(r)}${revEmpreinteHtml(r)}<div class="calc-group-title">Résultats figés de l’indice ${(r.indice)} (réseau tel que conçu, ciel clair)</div>`];
    h.push(r.resultats.liaisons.length ? html`<table class="data-table"><thead><tr><th>Liaison</th><th>État</th><th>Débit</th><th>Valeurs par sens</th></tr></thead><tbody>${r.resultats.liaisons.map((l) => html`<tr><td>${(l.nom)}${Number.isFinite(l.distanceKm) ? html`<br><small>${fmt(l.distanceKm, 2)} km</small>` : ''}</td><td>${revStatut(l.statut)}</td><td class="num">${l.debitMbps === null ? '—' : fmt(l.debitMbps, 0) + ' Mbit/s'}</td><td>${revValeursHtml(l)}</td></tr>`)}</tbody></table>` : html`<p class="small-muted">Aucune liaison radio.</p>`);
    if (r.resultats.services.length) h.push(html`<table class="data-table" style="margin-top:6px"><thead><tr><th>Service</th><th>État</th><th>Débit écoulé</th><th>RTT</th></tr></thead><tbody>${r.resultats.services.map((f) => html`<tr><td>${(f.nom)}</td><td>${revStatut(f.statut)}</td><td class="num">${f.debitMbps === null ? '—' : fmt(f.debitMbps, 1) + ' Mbit/s'}</td><td class="num">${f.rttMs === null ? '—' : fmt(f.rttMs, 1) + ' ms'}</td></tr>`)}</tbody></table>`);
    h.push(html`<p class="small-muted">Moteur ${(r.moteur || '?')} · ${(Object.entries(r.methodes || {}).slice(0, 4).map(([, v]) => v).join(' ; '))}…</p>`);
    poser(box, h);
    box.dataset.vue = 'resultats';
    box.dataset.indice = r.indice;
  }
  /** Formulaire du visa suivant (établi, vérifié, approuvé) ; une révision approuvée est verrouillée. */
  function revViser(r) {
    if (lockedMsg()) return;
    const role = PROJET.roleSuivant(r);
    if (!role) return;
    const etabli = (r.visas || [])[0];
    poser($('#rev-detail'), html`<div class="calc-group-title">Visa de l’indice ${(r.indice)} : ${(PROJET.ROLE_LIBELLE[role].toLowerCase())}</div>
      ${revVisasHtml(r)}
      <p class="small-muted">${role === 'approuve' ? 'Une fois approuvée, la révision ne peut plus être visée ni supprimée : elle fait foi.' : role === 'verifie' ? `Le vérificateur contrôle les hypothèses et les résultats ; il doit être une autre personne que celle qui a établi la révision${etabli ? ' (' + etabli.nom + ')' : ''}.` : 'Visa de la personne qui a établi la révision.'}</p>
      <div class="field"><label for="rev-v-nom">Nom</label><input type="text" id="rev-v-nom" maxlength="120"></div>
      <div class="field"><label for="rev-v-fonction">Fonction</label><input type="text" id="rev-v-fonction" maxlength="120"></div>
      <div class="field"><label for="rev-v-obs">Observation</label><textarea id="rev-v-obs" rows="2" maxlength="2000" placeholder="facultative : réserves, points à reprendre"></textarea></div>
      <div id="rev-v-signer-zone"></div>
      <div class="inline"><button class="btn btn-xs btn-accent" id="rev-v-ok">${(PROJET.ROLE_LIBELLE[role])} : viser l’indice ${(r.indice)}</button><span class="small-muted" id="rev-v-msg"></span></div>`);
    $('#rev-detail').dataset.vue = 'viser';
    if (SIGN) SIGN.cle().then((c) => SIGN.zone('#rev-v-signer-zone', '#rev-v-nom', '#rev-v-fonction', 'Signer ce visa avec ma clé', c)).catch(() => {});
    $('#rev-v-ok').addEventListener('click', async () => {
      const cle = SIGN && SIGN.coche('#rev-v-signer-zone') ? await SIGN.cle() : null;
      const v = { nom: cle ? cle.nom : $('#rev-v-nom').value, fonction: cle ? cle.fonction : $('#rev-v-fonction').value, observation: $('#rev-v-obs').value, idCle: cle ? cle.id : undefined };
      const essai = JSON.parse(JSON.stringify(r));
      const err = PROJET.viserRevision(essai, v);
      if (err) return void poser($('#rev-v-msg'), html`<span class="t-err">${(err)}</span>`);
      if (cle)
        try {
          await SIGN.signer(essai, cle);
          stat('rev_signer');
        } catch (e) {
          return void poser($('#rev-v-msg'), html`<span class="t-err">Signature impossible : ${(e.message)}.</span>`);
        }
      pushHistory();
      r.visas = essai.visas;
      stat('rev_viser');
      log(`Révision ${r.indice} : ${PROJET.ROLE_LIBELLE[role].toLowerCase()} ${essai.visas[essai.visas.length - 1].nom}${cle ? ', signé électroniquement' : ''}${role === 'approuve' ? ' (révision approuvée, verrouillée)' : ''}.`, 'ok');
      revResume();
      revListe();
      revResultats(r);
      revRafraichirSignatures();
    });
  }
  /* --- Vérification d'un projet reçu (phase 6, étape 5) : toutes versions, sans charger le projet --- */
  const CLES_CONNUES = 'mbv-cles-connues';
  /** Clés publiques connues de ce poste (nom, fonction, identifiant), importées depuis les fichiers exportés par l'application. */
  function clesConnues() {
    try {
      const l = JSON.parse(localStorage.getItem(CLES_CONNUES) || '[]');
      return Array.isArray(l) ? l.filter((k) => k && /^[0-9a-f]{32}$/.test(k.id) && typeof k.nom === 'string') : [];
    } catch (e) {
      return [];
    }
  }
  function enregistrerCles(l) {
    try {
      localStorage.setItem(CLES_CONNUES, JSON.stringify(l));
    } catch (e) {
      toast('Stockage du navigateur indisponible : clés gardées le temps de la session.', 'warn');
    }
  }
  const VERIF_VERDICT = { conforme: ['t-ok', '✔ conforme'], 'a-examiner': ['t-warn', '! à examiner'], 'non-conforme': ['t-err', '✗ non conforme'], illisible: ['t-err', '✗ fichier illisible'] };
  const VERIF_SIGNE = { valide: html`<span class="t-ok">✔ signature valide</span>`, invalide: html`<span class="t-err">✗ signature invalide</span>`, 'non vérifiée': html`<span class="t-warn">signature non vérifiée</span>` };
  const verifVal = (v) => (v === null || v === undefined ? '—' : typeof v === 'number' ? String(v).replace('.', ',') : String(v));
  /** Un indice du rapport de vérification (fragment sûr : tout texte du fichier est échappé). */
  function verifIndiceHtml(x, r) {
    const [c2, t2] = VERIF_VERDICT[x.verdict];
    const contenu = x.empreinte ? html`<code>${PROJET.empreinteTxt(x.empreinte)}</code> · ${x.intacte ? html`<span class="t-ok">intact</span>` : html`<span class="t-err">modifié</span>`}` : html`<span class="t-warn">sans empreinte</span>`;
    const parties = [html`<b>Indice ${x.indice}</b> · ${PROJET.STATUT_LIBELLE[x.statut]} · ${revDate(x.date)} : <span class="${c2}">${t2}</span>
        <div class="rev-empreinte"><small>Indice visé : <code>${PROJET.empreinteTxt(x.empreinteVisee)}</code><br>Contenu figé : ${contenu}</small></div>`];
    const signature = (v) => (v.signature ? html`${VERIF_SIGNE[v.signature]}<br><small>clé ${PROJET.empreinteTxt(v.cle, true)}${v.reconnue ? html` · <span class="${v.nomConcorde ? 't-ok' : 't-err'}">clé de ${v.reconnue}</span>` : ' · clé inconnue de ce poste'}</small>` : html`<small class="small-muted">non signé</small>`);
    if (x.visas.length) parties.push(html`<table class="data-table"><thead><tr><th>Visa</th><th>Nom</th><th>Date</th><th>Signature électronique</th></tr></thead><tbody>${x.visas.map((v) => html`<tr><td>${PROJET.ROLE_LIBELLE[v.role]}</td><td>${v.nom}${v.fonction ? html`<br><small>${v.fonction}</small>` : ''}</td><td><small>${revDate(v.date)}</small></td><td>${signature(v)}</td></tr>`)}</tbody></table>`);
    else parties.push(html`<p class="small-muted">Aucun visa.</p>`);
    const au = x.authenticite;
    if (au) {
      const integrite = x.intacte ? html`<span class="t-ok">contenu intact</span>` : x.intacte === false ? html`<span class="t-err">contenu modifié</span>` : html`<span class="t-warn">non vérifiable</span>`;
      parties.push(html`<p><b>Intégrité</b> : ${integrite} · <b>Authenticité</b> : ${au.etablie ? html`<span class="t-ok">établie</span>` : html`<span class="t-warn">non établie</span>`} <small>(${au.reconnus} visa(s) sur ${au.visas} signé(s) par une clé reconnue)</small>${au.etablie ? '' : html`<br><small class="small-muted">L’empreinte prouve que le contenu n’a pas changé depuis qu’il a été scellé, pas qui l’a scellé : seule la signature d’une clé connue de ce poste établit l’identité d’un signataire.</small>`}</p>`);
      parties.push(au.notes.map((t) => html`<p class="small-muted"><small>· ${t}</small></p>`));
    }
    if (x.recalcul) {
      const rc = x.recalcul;
      const nb = rc.ecarts.length ? html`<span class="${x.problemes.some((p) => /écart/.test(p)) ? 't-err' : 't-warn'}">${rc.ecarts.length} écart(s)</span>` : html`<span class="t-ok">résultats identiques aux valeurs figées</span>`;
      parties.push(html`<p><b>Recalcul</b> : ${nb}${rc.memeMoteur ? '' : ` · moteur ${x.moteur} → ${r.moteur}`}${rc.methodesChangees.length ? ` · méthodes changées : ${rc.methodesChangees.join(', ')}` : ''}</p>`);
      if (rc.ecarts.length) parties.push(html`<table class="data-table"><thead><tr><th>Élément</th><th>Valeur</th><th>Figée</th><th>Recalculée</th></tr></thead><tbody>${rc.ecarts.slice(0, 30).map((e) => html`<tr><td>${e.quoi + ' ' + e.nom}</td><td>${e.cle || '—'}</td><td>${verifVal(e.fige)}</td><td>${verifVal(e.calcule)}</td></tr>`)}</tbody></table>${rc.ecarts.length > 30 ? html`<p class="small-muted">… et ${rc.ecarts.length - 30} autre(s).</p>` : ''}`);
      parties.push(rc.avertissements.map((a) => html`<p class="t-warn"><small>! ${a}</small></p>`));
    }
    parties.push(x.problemes.map((p) => html`<p class="t-err">✗ ${p}</p>`));
    parties.push(x.remarques.map((p) => html`<p class="t-warn">! ${p}</p>`));
    return html`<div class="verif-indice">${parties}</div>`;
  }
  /** Rapport de vérification (MBV.Moteur.verifierProjet) : fragment sûr. */
  function verifHtml(r, nom) {
    const [cls, txt] = VERIF_VERDICT[r.verdict];
    const titre = html`<div class="calc-group-title">${nom} : <span class="${cls}">${txt}</span></div>`;
    if (r.verdict === 'illisible') return html`${titre}<p class="t-err">${r.erreur}</p>`;
    const app = r.fichier.application;
    const parties = [titre, html`<p class="small-muted">« ${r.fichier.titre} » · format ${String(r.fichier.version)}${app && app.moteur ? ` · enregistré par le moteur ${app.moteur}` : ''} · vérifié par le moteur ${r.moteur} de ce poste.</p>`];
    parties.push(r.avertissements.map((a) => html`<p class="t-warn">! ${a}</p>`));
    if (r.ecartees) parties.push(html`<p class="t-err">✗ ${r.ecartees} révision(s) écartée(s) à la lecture (illisibles ou hors d’ordre).</p>`);
    if (!r.revisions.length) parties.push(html`<p class="small-muted">Aucune révision : rien n’est figé ni visé dans ce projet.</p>`);
    parties.push(r.revisions.slice().reverse().map((x) => verifIndiceHtml(x, r)));
    if (r.projet) parties.push(html`<p><b>Projet</b> : ${r.projet.derniere ? (r.projet.modifications ? `${r.projet.modifications} modification(s) depuis l’indice ${r.projet.derniere}` : `identique à l’indice ${r.projet.derniere}`) : 'aucun indice'}<br><small>Empreinte du projet tel que conçu : <code>${PROJET.empreinteTxt(r.projet.empreinte)}</code></small></p>`);
    if (r.projet && r.projet.modifications) parties.push(html`<ul class="rev-diff">${r.projet.texte.slice(0, 15).map((t) => html`<li>${t}</li>`)}</ul>`);
    return joindre(parties);
  }
  let VERIF = null; // dernier rapport : { nom, rapport }
  function verifClesHtml() {
    const l = clesConnues();
    return l.length ? html`<table class="data-table"><tbody>${l.map((k, i) => html`<tr><td>${k.nom}${k.fonction ? html` <small>(${k.fonction})</small>` : ''}</td><td><code>${PROJET.empreinteTxt(k.id, true)}</code></td><td><button class="btn btn-xs btn-ghost verif-cle-suppr" data-i="${i}" title="Oublier cette clé">✕</button></td></tr>`)}</tbody></table>` : html`<p class="small-muted">Aucune clé connue : les signatures se vérifient quand même, mais sans le nom de la personne à qui appartient la clé.</p>`;
  }
  function verifCherche() {
    const box = $('#verif-emp-res');
    const t = $('#verif-emp').value;
    if (!box) return;
    if (!t.trim()) return void poser(box, '');
    if (!PROJET.lireEmpreinteSaisie(t)) return void poser(box, html`<span class="t-err">Empreinte illisible : 8 à 64 caractères hexadécimaux (0-9, a-f).</span>`);
    if (!VERIF) return void poser(box, html`<span class="small-muted">Vérifiez d’abord un projet.</span>`);
    const res = MBV.Moteur.chercherEmpreinte(VERIF.rapport, t);
    if (res.length) stat('verif_empreinte');
    poser(box, res.length ? html`<span class="t-ok">✔ Correspond à : ${res.map((x) => `${x.genre === 'projet (dossier de travail)' ? 'projet tel que conçu (document de travail)' : x.genre}${x.indice ? ` de l’indice ${x.indice} (${PROJET.STATUT_LIBELLE[x.statut]})` : ''}`).join(' ; ')}</span>` : html`<span class="t-err">✗ Aucune empreinte de « ${VERIF.nom} » ne commence ainsi : le dossier imprimé ne correspond à aucun indice de ce projet.</span>`);
  }
  async function verifLancer(json, nom) {
    const box = $('#verif-rapport');
    poser(box, html`<p class="small-muted">Vérification en cours (signatures, recalcul de chaque indice)…</p>`);
    await new Promise((ok) => setTimeout(ok, 20));
    let r;
    try {
      r = await MBV.Moteur.verifierProjet(json, { subtle: sigSubtle(), cles: clesConnues() });
    } catch (e) {
      r = { verdict: 'illisible', erreur: e.message, revisions: [], avertissements: [] };
    }
    VERIF = { nom, rapport: r, json };
    stat('verifier');
    if (!$('#verif-rapport')) return;
    poser(box, verifHtml(r, nom));
    log(`Vérification de « ${nom} » : ${VERIF_VERDICT[r.verdict][1].replace(/^\S+ /, '')}${r.revisions.length ? ` (${r.revisions.length} indice(s))` : ''}.`, r.verdict === 'conforme' ? 'ok' : 'warn');
    verifCherche();
  }
  /** Fenêtre « Vérifier un projet reçu » : ne charge ni ne modifie aucun projet. */
  function openVerifier() {
    if (S.examActive) return toast('Examen en cours : la vérification de projets n’est pas disponible.', 'warn');
    VERIF = null;
    openDialog(
      'Vérifier un projet reçu',
      `<div class="mnt revisions">
      <p>Contrôle un projet <b>sans l’ouvrir sur le canevas</b> ni le modifier. Pour chaque indice : <b>intégrité</b> du contenu figé (empreinte SHA-256), <b>signatures électroniques</b> des visas (et nom de la personne si sa clé est connue de ce poste), <b>recalcul</b> des résultats figés par le moteur de ce poste. Utile pour un dossier reçu d’un bureau d’études, d’un sous-traitant ou d’un élève.</p>
      <div class="inline" style="flex-wrap:wrap;gap:6px"><button class="btn btn-xs btn-accent" id="verif-fichier">Choisir un projet (.json)…</button><input type="file" id="verif-file" accept=".json" hidden><button class="btn btn-xs" id="verif-ouvert">Vérifier le projet ouvert</button></div>
      <div class="field" style="margin-top:8px"><label for="verif-emp">Empreinte d’un dossier imprimé</label><input type="text" id="verif-emp" maxlength="100" placeholder="ex. 2d71 1642 b726 b044 (8 caractères au moins)"></div>
      <div id="verif-emp-res" class="small"></div>
      <div id="verif-rapport" style="margin-top:10px"></div>
      <div class="calc-group-title" style="margin-top:12px">Clés publiques connues de ce poste</div>
      <div id="verif-cles"></div>
      <div class="inline"><button class="btn btn-xs" id="verif-cle-import" title="Fichiers .json exportés par « Exporter ma clé publique »">Importer des clés publiques…</button><input type="file" id="verif-cle-file" accept=".json" multiple hidden><span class="small-muted" id="verif-cle-msg"></span></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    const majCles = () => {
      poser($('#verif-cles'), verifClesHtml());
      document.querySelectorAll('.verif-cle-suppr').forEach((b) =>
        b.addEventListener('click', () => {
          const l = clesConnues();
          l.splice(+b.dataset.i, 1);
          enregistrerCles(l);
          majCles();
        })
      );
    };
    majCles();
    $('#verif-fichier').addEventListener('click', () => $('#verif-file').click());
    $('#verif-file').addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      let json = null;
      try {
        json = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
      } catch (e) {
        return void poser($('#verif-rapport'), verifHtml({ verdict: 'illisible', erreur: 'Fichier JSON illisible : ' + e.message }, f.name));
      }
      verifLancer(json, f.name);
    });
    $('#verif-ouvert').addEventListener('click', () => verifLancer(serialize(), S.topo.settings.title || 'projet ouvert'));
    $('#verif-emp').addEventListener('input', verifCherche);
    $('#verif-cle-import').addEventListener('click', () => $('#verif-cle-file').click());
    $('#verif-cle-file').addEventListener('change', async (ev) => {
      const l = clesConnues();
      let n = 0;
      const refus = [];
      for (const f of ev.target.files) {
        let k = null;
        try {
          k = PROJET.lireClePublique(JSON.parse((await f.text()).replace(/^\uFEFF/, '')));
        } catch (e) {
          k = null;
        }
        if (!k) refus.push(f.name);
        else if (!l.some((x) => x.id === k.id)) (l.push(k), n++);
      }
      ev.target.value = '';
      enregistrerCles(l);
      poser($('#verif-cle-msg'), html`${n} clé(s) ajoutée(s)${refus.length ? html` · <span class="t-err">non reconnue(s) : ${refus.join(', ')}</span>` : ''}`);
      majCles();
      if (VERIF && n) verifLancer(VERIF.json || serialize(), VERIF.nom);
    });
  }
  function revComparer(r) {
    stat('rev_comparer');
    $('#rev-detail').dataset.vue = 'comparer';
    const d = MBV.Projet.differences(MBV.Moteur.normaliser(r.projet), MBV.Moteur.normaliser(serialize()));
    poser($('#rev-detail'), html`<div class="calc-group-title">Modifications entre l’indice ${(r.indice)} et le projet actuel</div>${d.length ? html`<ul class="rev-diff">${PROJET.texteDifferences(d, 60).map((x) => html`<li>${(x)}</li>`)}</ul>` : html`<p class="small-muted">Aucune : le projet actuel est celui de cette révision.</p>`}`);
  }
  function revExporter(r) {
    telechargerTexte(`${nomFichierProjet()}-indice-${r.indice}.json`, JSON.stringify(r.projet, null, 2), 'application/json');
    log(`Projet de la révision ${r.indice} exporté.`, 'ok');
  }
  function revRestaurer(r) {
    if (lockedMsg()) return;
    if (!confirm(`Remplacer le projet actuel par celui de la révision ${r.indice} ? Les révisions sont gardées ; Modifier › Annuler revient en arrière.`)) return;
    pushHistory();
    const garde = revisions();
    let lu;
    try {
      lu = PROJET.lire(JSON.parse(JSON.stringify(r.projet)), { cable: $('#link-medium').value });
    } catch (e) {
      return toast('Révision illisible : ' + e.message, 'err');
    }
    lu.topo.revisions = garde;
    loadTopology(null, { lu, keepView: true, silent: true });
    stat('rev_restaurer');
    log(`Projet de la révision ${r.indice} restauré${lu.avertissements.length ? ` (${lu.avertissements.length} avertissement(s) : ${lu.avertissements.join(' ')})` : ''}.`, lu.avertissements.length ? 'warn' : 'ok');
    changer('projet');
    openRevisions();
  }

  /* --- Mesures de terrain (phase 5) : relevés RSL ponctuels des bonds FH, comparés au calcul --- */
  const MES = MBV.Mesures;
  const mesRsl = () => (S.topo.mesures && S.topo.mesures.rsl) || [];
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
  const ecartTxt = (v) => {
    if (v === null || v === undefined) return '—';
    const r = Math.round(v * 10) / 10; // pas de « −0,0 dB »
    return (r > 0 ? '+' : r < 0 ? '−' : '') + fmt(Math.abs(r), 1) + ' dB';
  };
  const verdictCls = (c) => ({ conforme: 'ok', ecart: 'err', disperse: 'warn' }[c] || '');
  const dateTxt = (d) => (d ? d.replace(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/, (m, a, mo, j, h) => `${j}/${mo}/${a}${h ? ' ' + h : ''}`) : '—');
  /** Résumé des relevés (réglages du projet). */
  function mesResume() {
    const box = $('#mes-resume');
    if (!box) return;
    const n = mesRsl().length;
    if (!n) return void (box.textContent = 'Aucun relevé de terrain dans le projet.');
    const { stats } = MOT.comparaisonMesures();
    const g = stats.global;
    const nb = new Set(stats.groupes.map((x) => x.lien)).size;
    box.textContent = `${n} relevé${n > 1 ? 's' : ''} RSL sur ${nb} bond${nb > 1 ? 's' : ''} FH${g.n ? ` · écart moyen mesure − calcul ${ecartTxt(g.moyenne)} : ${(g.verdict.code === 'conforme' ? 'calcul confirmé' : g.verdict.code === 'disperse' ? 'relevés dispersés' : 'écart à expliquer')}` : ''}.`;
  }
  /** Fichier de relevés (CSV, TXT, Excel .xlsx) → { releves, erreurs } lus (pas encore rattachés). */
  async function lireFichierMesures(file) {
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { releves: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MES.lireXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { releves: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MES.lireCsv(await file.text());
  }
  function importerMesures(file) {
    lireFichierMesures(file).then((lu) => {
      const r = MES.rattacher(lu.releves, MOT.bondsMesurables());
      const erreurs = lu.erreurs.concat(r.erreurs);
      for (const m of erreurs) log('Relevés RSL : ' + m, 'warn');
      const etat = $('#mes-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 12).map((x) => html`<li>${(x)}</li>`)}${t.length > 12 ? html`<li>… et ${t.length - 12} autre(s), voir le journal.</li>` : ''}</ul>`;
      if (!r.releves.length) {
        if (etat) poser(etat, [html`<span class="t-err">« ${file.name} » : aucun relevé rattaché à un bond FH du projet.</span>`, liste(erreurs)]);
        return;
      }
      pushHistory();
      const f = MES.fusionner(mesRsl(), r.releves);
      majMesures({ rsl: f.liste });
      stat('mesures_import');
      log(`Relevés RSL (${file.name}) : ${f.ajoutes} relevé(s) ajouté(s)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}${erreurs.length ? `, ${erreurs.length} ligne(s) signalée(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      mesListe();
      if (etat) poser(etat, [html`<span class="t-ok">${f.ajoutes} relevé(s) ajouté(s)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.</span>`, erreurs.length ? liste(erreurs) : '']);
      mesResume();
      renderInspector();
    });
  }
  /** Remplace des rubriques de S.topo.mesures (rsl, parcours, recalages) sans toucher aux autres ; liste vide = rubrique retirée. */
  function majMesures(parties) {
    const m = Object.assign({}, S.topo.mesures || {});
    for (const [k, v] of Object.entries(parties)) {
      if (v && v.length) m[k] = v;
      else delete m[k];
    }
    if (Object.keys(m).length) S.topo.mesures = m;
    else delete S.topo.mesures;
  }
  function openMesures(lien) {
    const bonds = MOT.bondsMesurables();
    const opts = bonds.map((b) => html`<option value="${(b.id)}:ab" ${b.id === lien ? 'selected' : ''}>${(b.a)} → ${(b.b)}</option><option value="${(b.id)}:ba">${(b.b)} → ${(b.a)}</option>`);
    openDialog(
      'Mesures de terrain : relevés RSL des bonds FH',
      html`<div class="mnt mesures">
      <p>Relevés du <b>niveau reçu (RSL)</b> faits sur le terrain (logiciel de gestion de l’IDU, recette, visite de maintenance), comparés au <b>RSL calculé en ciel clair</b> par le simulateur. Fichier CSV ou Excel (.xlsx) avec une ligne d’en-tête : <code>date ; site_emission ; site_reception ; rsl_dbm</code> et, facultatives, <code>ptx_dbm ; pluie_mm_h ; source ; remarque</code> (ou une colonne <code>liaison</code>). Les sites sont reconnus par leur <b>nom dans le projet</b>. Puissance d’émission relevée : le calcul est corrigé de l’écart à celle du projet. Relevé sous la pluie : affiché, mais exclu des moyennes. Les relevés sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="mes-import">Importer des relevés…</button><input type="file" id="mes-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="mes-modele" title="Fichier CSV à remplir dans un tableur">Modèle de fichier</button><button class="btn btn-xs" id="mes-export" title="Relevés avec le calcul et l’écart (CSV)">Exporter la comparaison</button></div>
      <div class="small-muted" id="mes-etat" style="margin-top:6px"></div>
      ${
        bonds.length
          ? html`<div class="mes-saisie inline" style="margin-top:8px;flex-wrap:wrap;gap:6px"><select id="mes-bond" aria-label="Bond et sens">${opts}</select><input type="text" id="mes-date" placeholder="AAAA-MM-JJ HH:MM" style="width:9.5em" aria-label="Date"><input type="text" id="mes-rsl" inputmode="decimal" placeholder="RSL dBm" style="width:6em" aria-label="RSL mesuré (dBm)"><input type="text" id="mes-ptx" inputmode="decimal" placeholder="Ptx dBm" style="width:5.5em" aria-label="Puissance d’émission relevée (dBm)"><input type="text" id="mes-pluie" inputmode="decimal" placeholder="pluie mm/h" style="width:7.5em" aria-label="Pluie (mm/h)"><button class="btn btn-xs" id="mes-ajout">Ajouter le relevé</button></div>`
          : html`<p class="small-muted">Le projet n’a aucun bond FH calculé : ajoutez un bond avant d’importer des relevés.</p>`
      }
      <div id="mes-liste" style="margin:10px 0"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: mesResume }]
    );
    $('#mes-import').addEventListener('click', () => $('#mes-file').click());
    $('#mes-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importerMesures(f);
    });
    $('#mes-modele').addEventListener('click', () => telechargerTexte('modele-releves-rsl.csv', MES.MODELE_CSV));
    $('#mes-export').addEventListener('click', () => {
      const { lignes } = MOT.comparaisonMesures();
      if (!lignes.length) return toast('Aucun relevé à exporter.', 'info');
      telechargerTexte(nomFichierProjet() + '-releves-rsl.csv', MES.ecrireCsv(lignes, MOT.bondsMesurables()));
      log('Relevés RSL exportés avec le calcul et l’écart.', 'ok');
    });
    if ($('#mes-ajout'))
      $('#mes-ajout').addEventListener('click', () => {
        const [id, sens] = $('#mes-bond').value.split(':');
        const nb = (s) => (String(s).trim() === '' ? null : Number(String(s).trim().replace(',', '.')));
        const date = MES.lireDate($('#mes-date').value);
        const rsl = nb($('#mes-rsl').value);
        const ptx = nb($('#mes-ptx').value);
        const pluie = nb($('#mes-pluie').value);
        const P = MES.PLAGES;
        const err = date === null ? 'date illisible (AAAA-MM-JJ HH:MM ou JJ/MM/AAAA HH:MM)' : !(rsl >= P.rslDbm[0] && rsl <= P.rslDbm[1]) ? `RSL entre ${P.rslDbm[0]} et ${P.rslDbm[1]} dBm` : ptx !== null && !(ptx >= P.ptxDbm[0] && ptx <= P.ptxDbm[1]) ? 'puissance d’émission illisible' : pluie !== null && !(pluie >= 0 && pluie <= P.pluieMmH[1]) ? 'pluie illisible' : '';
        if (err) return void poser($('#mes-etat'), html`<span class="t-err">Relevé refusé : ${(err)}.</span>`);
        const r = MES.releveDeFiche({ lien: id, sens, date, rslDbm: rsl, ptxDbm: ptx === null ? undefined : ptx, pluieMmH: pluie === null ? undefined : pluie, source: 'saisie' });
        pushHistory();
        const f = MES.fusionner(mesRsl(), [r]);
        majMesures({ rsl: f.liste });
        stat('mesures_saisie');
        poser($('#mes-etat'), f.ajoutes ? html`<span class="t-ok">Relevé ajouté.</span>` : 'Relevé déjà présent.');
        $('#mes-rsl').value = '';
        mesListe();
        renderInspector();
      });
    mesListe();
  }
  /** Tableaux de la fenêtre : conclusion par bond et par sens, puis relevés. */
  function mesListe() {
    const box = $('#mes-liste');
    if (!box) return;
    const { lignes, stats } = MOT.comparaisonMesures();
    if (!lignes.length) return void poser(box, html`<p class="small-muted">Aucun relevé dans le projet.</p>`);
    const g = stats.global;
    const tol = fmt(MES.TOLERANCE_DB, 0);
    const h = [html`<div class="verdict ${verdictCls(g.verdict.code)}">Ensemble du projet : ${g.n} relevé${g.n > 1 ? 's' : ''} exploitable${g.n > 1 ? 's' : ''}${g.exclus ? ` (${g.exclus} exclu${g.exclus > 1 ? 's' : ''})` : ''}${g.n ? ` · écart moyen ${ecartTxt(g.moyenne)}${g.ecartType !== null ? ` · écart-type ${fmt(g.ecartType, 1)} dB` : ''}` : ''} : ${(g.verdict.texte)}.</div>`];
    h.push(html`<div class="calc-group-title">Par bond et par sens (critère : écart moyen dans ± ${tol} dB)</div><table class="data-table mes-groupes"><thead><tr><th>Bond · réception</th><th>Calcul</th><th>n</th><th>Écart moyen</th><th>Écart-type</th><th>Conclusion</th></tr></thead><tbody>`);
    for (const x of stats.groupes) h.push(html`<tr><td>${(x.nom || '?')}<br><small>reçu à ${(x.recepteur || '?')}</small></td><td class="num">${x.calc === null ? '—' : fmt(x.calc, 1) + ' dBm'}</td><td class="num">${x.n}${x.exclus ? html`<br><small>+${x.exclus} exclu${x.exclus > 1 ? 's' : ''}</small>` : ''}</td><td class="num">${ecartTxt(x.moyenne)}</td><td class="num">${x.ecartType === null ? '—' : fmt(x.ecartType, 1) + ' dB'}</td><td class="st-${verdictCls(x.verdict.code)}"><small>${(x.verdict.texte)}</small></td></tr>`);
    h.push(html`</tbody></table><div class="calc-group-title">Relevés (${lignes.length})</div><table class="data-table mes-releves"><thead><tr><th>Date</th><th>Bond · réception</th><th>Mesure</th><th>Calcul</th><th>Écart</th><th></th></tr></thead><tbody>`);
    const tri = lignes.slice().sort((a, b) => (a.nom + a.sens + a.date).localeCompare(b.nom + b.sens + b.date));
    for (const l of tri.slice(0, 500)) {
      const ex = l.exclu === 'pluie' ? html`<br><small>pluie ${fmt(l.pluieMmH, 0)} mm/h : exclu</small>` : l.exclu ? html`<br><small>calcul indisponible</small>` : '';
      const corr = l.corrPtx ? html`<br><small>Ptx ${fmt(l.ptxMes, 1)} dBm : ${l.corrPtx > 0 ? '+' : '−'}${fmt(Math.abs(l.corrPtx), 1)} dB</small>` : '';
      h.push(html`<tr data-id="${(l.id)}"><td>${(dateTxt(l.date))}${l.source ? html`<br><small>${(l.source)}</small>` : ''}</td><td>${(l.nom || '?')}<br><small>reçu à ${(l.recepteur || '?')}</small></td><td class="num">${fmt(l.mesure, 1)} dBm</td><td class="num">${l.attendu === null ? '—' : fmt(l.attendu, 1) + ' dBm'}${corr}</td><td class="num ${l.exclu ? '' : Math.abs(l.ecart) <= MES.TOLERANCE_DB ? 'st-ok' : 'st-err'}">${ecartTxt(l.ecart)}${ex}</td><td><button class="btn btn-xs btn-ghost mes-suppr" title="Supprimer ce relevé" aria-label="Supprimer ce relevé">✕</button></td></tr>`);
    }
    h.push(html`</tbody></table>${lignes.length > 500 ? html`<p class="small-muted">500 premiers relevés affichés ; tous sont dans l’export.</p>` : ''}<div class="inline"><button class="btn btn-xs btn-ghost" id="mes-tout-suppr">Supprimer tous les relevés</button></div>`);
    poser(box, h);
    $$('.mes-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        pushHistory();
        majMesures({ rsl: mesRsl().filter((r) => r.id !== id) });
        mesListe();
        renderInspector();
      })
    );
    $('#mes-tout-suppr').addEventListener('click', () => {
      if (!confirm(`Supprimer les ${lignes.length} relevés RSL du projet ?`)) return;
      pushHistory();
      majMesures({ rsl: [] });
      log('Relevés RSL : tous supprimés du projet.', 'info');
      mesListe();
      renderInspector();
    });
  }
  /* --- Mesures en roulant (phase 5, étape 3) : parcours BLR / 4G, carte, nuage de points, histogramme --- */
  const mesParcours = () => (S.topo.mesures && S.topo.mesures.parcours) || [];
  /** Parcours affiché sur le plan (état de l'interface, jamais enregistré) : { id, mode: 'mesure' | 'ecart' }. */
  let dtVue = null;
  const DT_SEUILS = { rsrp: [-80, -90, -100, -110], rsl: [-60, -70, -80, -90] };
  const DT_ECARTS = [6, 3, -3, -6];
  /** Classe de couleur d'un point : 0 (meilleur) à 4 (plus faible) ; écart : 0 = mesure bien plus forte, 2 = ± 3 dB, 4 = bien plus faible. */
  function dtClasse(v, seuils) {
    let k = 0;
    while (k < seuils.length && v < seuils[k]) k++;
    return k;
  }
  function dtLegende(p, mode) {
    const box = $('#dt-legende');
    if (!box) return;
    if (!p) {
      box.hidden = true;
      return;
    }
    const g = MBV.Mesures.GRANDEURS[p.grandeur];
    const s = mode === 'ecart' ? DT_ECARTS : DT_SEUILS[p.grandeur];
    const lib =
      mode === 'ecart'
        ? ['mesure > calcul + 6 dB', '+3 à +6 dB', 'écart dans ± 3 dB', '−3 à −6 dB', 'mesure < calcul − 6 dB']
        : [`${g} ≥ ${fmt(s[0], 0)} dBm`, `${fmt(s[1], 0)} à ${fmt(s[0], 0)}`, `${fmt(s[2], 0)} à ${fmt(s[1], 0)}`, `${fmt(s[3], 0)} à ${fmt(s[2], 0)}`, `< ${fmt(s[3], 0)} dBm`];
    poser(box, html`<b>${p.nom}</b> · ${mode === 'ecart' ? 'écart mesure − calcul' : g + ' mesuré'}<br>${joindre(lib.map((t, k) => html`<span class="dt-cle dt-${mode === 'ecart' ? 'e' : 'c'}${k}"></span>${t}`), '<br>')}`);
    box.hidden = false;
  }
  /** Points du parcours affiché, dessinés sur le plan (appelé par renderBackground). */
  function dessinerParcours() {
    const p = dtVue && mesParcours().find((x) => x.id === dtVue.id);
    if (!p) {
      if (dtVue) dtVue = null;
      dtLegende(null);
      return;
    }
    const cmp = dtVue.mode === 'ecart' ? MOT.comparaisonParcours(p) : null;
    const g = el('g', { class: 'dt-points' }, L.grid);
    const r = 3.2 / S.view.k;
    const v = visibleWorld();
    const pas = Math.max(1, Math.ceil(p.points.length / 6000));
    for (let i = 0; i < p.points.length; i += pas) {
      const [, lat, lon, val] = p.points[i];
      const q = M.planDe(lat, lon);
      if (q.x < v.x0 - r || q.x > v.x1 + r || q.y < v.y0 - r || q.y > v.y1 + r) continue;
      let cls;
      if (cmp) {
        const l = cmp.lignes[i];
        cls = l.exclu ? 'dt-ex' : 'dt-e' + dtClasse(l.ecart, DT_ECARTS);
      } else cls = 'dt-c' + dtClasse(val, DT_SEUILS[p.grandeur]);
      el('circle', { class: cls, cx: q.x.toFixed(2), cy: q.y.toFixed(2), r: r.toFixed(3) }, g);
    }
    dtLegende(p, dtVue.mode);
  }
  /** Résumé des parcours (réglages du projet). */
  function dtResume() {
    const box = $('#dt-resume');
    if (!box) return;
    const ps = mesParcours();
    const rcs = (S.topo.mesures && S.topo.mesures.recalages) || [];
    box.textContent = (ps.length ? `${ps.length} parcours, ${ps.reduce((s, p) => s + p.points.length, 0).toLocaleString('fr-FR')} points.` : 'Aucune mesure en roulant dans le projet.') + (rcs.length ? ` ${rcs.length} modèle${rcs.length > 1 ? 's' : ''} recalé${rcs.length > 1 ? 's' : ''}${S.topo.settings.modeleRecale ? ', utilisé' + (rcs.length > 1 ? 's' : '') + ' dans les calculs' : ' (non utilisé' + (rcs.length > 1 ? 's' : '') + ')'}.` : '');
    const cb = $('#set-recale');
    if (cb) cb.checked = S.topo.settings.modeleRecale === true;
  }
  /** Active ou non le modèle recalé dans les calculs (réglage du projet settings.modeleRecale). */
  function activerRecalage(oui) {
    if (oui === (S.topo.settings.modeleRecale === true)) return;
    pushHistory();
    if (oui) S.topo.settings.modeleRecale = true;
    else delete S.topo.settings.modeleRecale;
    stat(oui ? 'recalage_actif' : 'recalage_inactif');
    log(oui ? 'Modèle recalé sur les mesures en roulant : utilisé dans les calculs des cellules 4G et des stations BLR recalées.' : 'Modèle recalé retiré des calculs : modèles de propagation sans recalage.', 'info');
    changer('mesures');
    dtResume();
  }
  /**
   * Recalage du modèle de l'émetteur d'un parcours : décalage seul, décalage et pente (validation croisée),
   * recalage retenu pour le projet, activation dans les calculs.
   */
  function dtRecalageHtml(em) {
    const MS = MBV.Mesures;
    const R = MOT.recalagesEmetteur(em.id);
    const retenu = ((S.topo.mesures && S.topo.mesures.recalages) || []).find((r) => r.emetteur === em.id);
    const h = [html`<div class="calc-group-title" style="margin-top:12px">Recalage du modèle : ${(em.nom)}</div><p class="small-muted">Correction C(d) de l’écart mesure − calcul, ajustée sur les ${R.pts.length.toLocaleString('fr-FR')} points comparés de ${R.parcours > 1 ? `ses ${R.parcours} parcours` : 'son parcours'}. <b>Erreur de contrôle</b> : chaque cinquième du trajet est prévu par le recalage des quatre autres (validation croisée en blocs contigus, plus sévère qu’un tirage au hasard : des points voisins se ressemblent).</p>`];
    h.push(html`<table class="data-table dt-recal"><thead><tr><th>Modèle</th><th>Correction</th><th>Erreur avant</th><th>Erreur après ajustement</th><th>Erreur de contrôle</th><th>Conclusion</th><th></th></tr></thead><tbody>`);
    for (const k of ['decalage', 'pente']) {
      const r = R[k];
      const cons = R.conseil === k;
      if (r.erreur) h.push(html`<tr><td>${(MS.MODELES_RECALAGE[k])}</td><td colspan="5" class="small-muted">impossible : ${(r.erreur)}</td><td></td></tr>`);
      else h.push(html`<tr data-modele="${k}" class="${cons ? 'active-row' : ''}"><td>${(MS.MODELES_RECALAGE[k])}${cons ? html`<br><small class="t-ok">conseillé</small>` : ''}</td><td><small>${(MS.texteRecalage(r))}</small></td><td class="num">${fmt(r.rmsAvant, 1)} dB</td><td class="num">${fmt(r.rmsApres, 1)} dB</td><td class="num">${fmt(r.rmsValidation, 1)} dB</td><td class="st-${r.utile ? 'ok' : 'warn'}"><small>${(r.texte)}</small></td><td><button class="btn btn-xs dt-retenir">Retenir</button></td></tr>`);
    }
    h.push(html`</tbody></table>`);
    if (retenu) h.push(html`<div class="verdict ok" style="margin-top:6px">Recalage retenu (${(MS.MODELES_RECALAGE[retenu.modele])}${retenu.date ? ', ' + retenu.date.replace('T', ' ') : ''}) : ${(MS.texteRecalage(retenu))} · ${retenu.n.toLocaleString('fr-FR')} points · erreur de contrôle ${fmt(retenu.rmsAvant, 1)} → ${fmt(retenu.rmsValidation, 1)} dB. <button class="btn btn-xs btn-ghost" id="dt-retirer">Retirer</button></div>`);
    h.push(html`<div style="margin-top:10px"><div class="inline" style="gap:8px;justify-content:flex-start"><input type="checkbox" id="dt-recale-actif" ${S.topo.settings.modeleRecale ? 'checked' : ''}><label for="dt-recale-actif"><b>Utiliser les modèles recalés dans les calculs du projet</b></label></div><p class="small-muted" style="margin-top:4px">Couverture des cellules 4G (RSRP) et bilans BLR (montant et descendant) des émetteurs recalés : la correction apparaît comme une étape du bilan. Elle est bornée à la plage de distances mesurée : au-delà, le recalage n’est pas extrapolé. Les comparaisons ci-dessus restent faites avec le modèle <b>sans</b> recalage.</p></div>`);
    return h;
  }
  function dtRecalageBrancher(em, p) {
    const MS = MBV.Mesures;
    $$('#dt-analyse .dt-retenir').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.closest('tr').dataset.modele;
        const r = MOT.recalagesEmetteur(em.id)[k];
        if (!r || r.erreur) return;
        pushHistory();
        const autres = ((S.topo.mesures && S.topo.mesures.recalages) || []).filter((x) => x.emetteur !== em.id);
        majMesures({ recalages: autres.concat([MS.recalageRetenu(em.id, r, new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))]) });
        stat('recalage_retenu');
        log(`Modèle de ${em.nom} recalé (${MS.MODELES_RECALAGE[k]}) : ${MS.texteRecalage(r)}${S.topo.settings.modeleRecale ? '.' : ' ; cochez « Utiliser les modèles recalés » pour l’appliquer aux calculs.'}`, 'ok');
        if (S.topo.settings.modeleRecale) changer('mesures');
        dtResume();
        dtAnalyse(p.id);
      })
    );
    const ret = $('#dt-retirer');
    if (ret)
      ret.addEventListener('click', () => {
        pushHistory();
        majMesures({ recalages: ((S.topo.mesures && S.topo.mesures.recalages) || []).filter((x) => x.emetteur !== em.id) });
        log(`Recalage du modèle de ${em.nom} retiré.`, 'info');
        if (S.topo.settings.modeleRecale) changer('mesures');
        dtResume();
        dtAnalyse(p.id);
      });
    $('#dt-recale-actif').addEventListener('change', (e) => activerRecalage(e.target.checked));
  }
  async function lireFichierParcours(file) {
    const MS = MBV.Mesures;
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { points: [], grandeur: 'rsl', erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MS.lireParcoursXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { points: [], grandeur: 'rsl', erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MS.lireParcoursCsv(await file.text());
  }
  function importerParcours(file) {
    const MS = MBV.Mesures;
    const nb = (id, def) => {
      const v = Number(String($(id).value).trim().replace(',', '.'));
      return String($(id).value).trim() === '' || !Number.isFinite(v) ? def : v;
    };
    const recepteur = { hauteurM: U.clamp(nb('#dt-hauteur', 1.5), 0.5, 50), gainDbi: U.clamp(nb('#dt-gain', 0), -10, 30), pertesDb: U.clamp(nb('#dt-pertes', 0), 0, 40) };
    const emetteur = $('#dt-emetteur').value;
    const nom = $('#dt-nom').value.trim() || file.name.replace(/\.[^.]+$/, '');
    lireFichierParcours(file).then((lu) => {
      const g = MS.grouperParcours(lu, MOT.emetteursMesurables(), { emetteur, nom, recepteur, source: file.name });
      const erreurs = lu.erreurs.concat(g.erreurs);
      for (const m of erreurs) log('Mesures en roulant : ' + m, 'warn');
      const etat = $('#dt-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 10).map((x) => html`<li>${(x)}</li>`)}${t.length > 10 ? html`<li>… et ${t.length - 10} autre(s), voir le journal.</li>` : ''}</ul>`;
      const total = mesParcours().reduce((s, p) => s + p.points.length, 0) + g.parcours.reduce((s, p) => s + p.points.length, 0);
      if (!g.parcours.length || total > MS.MAX_POINTS_PROJET) {
        if (etat) poser(etat, [html`<span class="t-err">« ${(file.name)} » : ${total > MS.MAX_POINTS_PROJET ? `le projet dépasserait ${MS.MAX_POINTS_PROJET.toLocaleString('fr-FR')} points (supprimez un parcours ou allégez le fichier)` : 'aucun point rattaché à un émetteur du projet'}.</span>`, liste(erreurs)]);
        return;
      }
      pushHistory();
      majMesures({ parcours: mesParcours().concat(g.parcours) });
      stat('parcours_import');
      const n = g.parcours.reduce((s, p) => s + p.points.length, 0);
      log(`Mesures en roulant (${file.name}) : ${g.parcours.length} parcours, ${n} points${erreurs.length ? ` ; ${erreurs.length} message(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      dtVue = { id: g.parcours[0].id, mode: 'mesure' };
      dtVoir(g.parcours[0].id);
      dtListe(g.parcours[0].id);
      if (etat) poser(etat, [html`<span class="t-ok">${g.parcours.length} parcours importé${g.parcours.length > 1 ? 's' : ''}, ${n.toLocaleString('fr-FR')} points.</span>`, erreurs.length ? liste(erreurs) : '']);
      renderBackground();
      dtResume();
    });
  }
  function openParcours() {
    const MS = MBV.Mesures;
    const ems = MOT.emetteursMesurables();
    openDialog(
      'Mesures en roulant : couverture BLR et 4G',
      html`<div class="mnt mesures">
      <p>Points relevés <b>en roulant</b> (drive test) avec un téléphone de mesure ou un scanner : position GPS et niveau reçu d’une <b>cellule 4G</b> (RSRP) ou d’une <b>station BLR</b> (RSL, RSSI). Chaque point est comparé au <b>niveau médian calculé</b> par le simulateur au même endroit (cellule 4G : Okumura-Hata / COST-231 sans marge d’ombrage ; BLR : espace libre, gaz, secteur et profil du terrain). Fichier CSV, TXT (tabulations) ou Excel (.xlsx) : <code>date ; latitude ; longitude ; rsrp</code> (ou <code>rssi</code>, <code>rsl</code>, <code>level</code>…) et, facultative, <code>cellule</code> (nom de l’émetteur dans le projet). Les points sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      ${
        ems.length
          ? html`<div class="mes-saisie inline" style="flex-wrap:wrap;gap:6px"><select id="dt-emetteur" aria-label="Émetteur"><option value="">Émetteur : d’après la colonne « cellule »</option>${ems.map((e) => html`<option value="${(e.id)}">${(e.nom)}</option>`)}</select><input type="text" id="dt-nom" placeholder="Nom du parcours" style="width:11em" aria-label="Nom du parcours"><label class="small-muted inline" style="gap:4px">antenne <input type="text" id="dt-hauteur" inputmode="decimal" value="1,5" style="width:3.5em" aria-label="Hauteur de l’antenne de mesure (m)"> m</label><label class="small-muted inline" style="gap:4px">gain <input type="text" id="dt-gain" inputmode="decimal" value="0" style="width:3em" aria-label="Gain de l’antenne de mesure (dBi)"> dBi</label><label class="small-muted inline" style="gap:4px">pertes <input type="text" id="dt-pertes" inputmode="decimal" value="0" style="width:3em" aria-label="Pertes du véhicule et du câble (dB)"> dB</label></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs btn-accent" id="dt-import">Importer un parcours…</button><input type="file" id="dt-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="dt-modele" title="Fichier CSV à remplir">Modèle de fichier</button></div>`
          : html`<p class="small-muted">Le projet n’a ni cellule 4G (BTS/gNodeB) ni station BLR : ajoutez l’émetteur mesuré avant d’importer un parcours.</p>`
      }
      <div class="small-muted" id="dt-etat" style="margin-top:6px"></div>
      <div id="dt-liste" style="margin:10px 0"></div>
      <div id="dt-analyse"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: dtResume }]
    );
    if ($('#dt-import')) {
      $('#dt-import').addEventListener('click', () => $('#dt-file').click());
      $('#dt-file').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) importerParcours(f);
      });
      $('#dt-modele').addEventListener('click', () => telechargerTexte('modele-mesures-en-roulant.csv', MS.MODELE_PARCOURS_CSV));
    }
    dtListe(dtVue ? dtVue.id : mesParcours().length ? mesParcours()[0].id : null);
  }
  /** Liste des parcours, puis analyse de celui choisi. */
  function dtListe(choisi) {
    const box = $('#dt-liste');
    if (!box) return;
    const ps = mesParcours();
    if (!ps.length) {
      poser(box, html`<p class="small-muted">Aucun parcours dans le projet.</p>`);
      poser($('#dt-analyse'), '');
      return;
    }
    const h = [html`<table class="data-table dt-table"><thead><tr><th>Parcours · émetteur</th><th>Points</th><th>Écart moyen</th><th>Écart-type</th><th>Conclusion</th><th></th></tr></thead><tbody>`];
    for (const p of ps) {
      const c = MOT.comparaisonParcours(p);
      const s = c ? c.stats : null;
      const vu = dtVue && dtVue.id === p.id;
      h.push(html`<tr data-id="${(p.id)}" class="${p.id === choisi ? 'active-row' : ''}"><td>${(p.nom)}<br><small>${(c && c.emetteur ? c.emetteur.nom : '?')} · ${(MBV.Mesures.GRANDEURS[p.grandeur])}</small></td><td class="num">${p.points.length.toLocaleString('fr-FR')}${s && s.exclus ? html`<br><small>${s.exclus} exclu${s.exclus > 1 ? 's' : ''}</small>` : ''}</td><td class="num">${s ? ecartTxt(s.moyenne) : '—'}</td><td class="num">${s && s.ecartType !== null ? fmt(s.ecartType, 1) + ' dB' : '—'}</td><td class="st-${s ? verdictCls(s.verdict.code) : ''}"><small>${s ? (s.verdict.texte) : ''}</small></td><td><button class="btn btn-xs dt-voir">Analyser</button> <button class="btn btn-xs dt-plan" title="Afficher les points sur le plan">${vu ? 'Masquer' : 'Sur le plan'}</button> <button class="btn btn-xs btn-ghost dt-suppr" title="Supprimer ce parcours" aria-label="Supprimer ce parcours">✕</button></td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    $$('.dt-voir', box).forEach((b) => b.addEventListener('click', () => dtListe(b.closest('tr').dataset.id)));
    $$('.dt-plan', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        dtVue = dtVue && dtVue.id === id ? null : { id, mode: 'mesure' };
        if (dtVue) dtVoir(id);
        renderBackground();
        dtListe(id);
      })
    );
    $$('.dt-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        const p = ps.find((x) => x.id === id);
        if (!confirm(`Supprimer le parcours « ${p.nom} » (${p.points.length} points) du projet ?`)) return;
        pushHistory();
        majMesures({ parcours: ps.filter((x) => x.id !== id) });
        if (dtVue && dtVue.id === id) dtVue = null;
        renderBackground();
        dtListe(null);
        dtResume();
      })
    );
    dtAnalyse(choisi && ps.some((p) => p.id === choisi) ? choisi : null);
  }
  /** Cadre la vue sur les points d'un parcours. */
  function dtVoir(id) {
    const p = mesParcours().find((x) => x.id === id);
    if (!p) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [, lat, lon] of p.points) {
      const q = M.planDe(lat, lon);
      (x0 = Math.min(x0, q.x)), (x1 = Math.max(x1, q.x)), (y0 = Math.min(y0, q.y)), (y1 = Math.max(y1, q.y));
    }
    const r = wrap.getBoundingClientRect();
    const k = U.clamp(Math.min((r.width * 0.8) / Math.max(x1 - x0, 20), (r.height * 0.8) / Math.max(y1 - y0, 20)), 0.05, 8);
    S.view.k = k;
    S.view.x = r.width / 2 - ((x0 + x1) / 2) * k;
    S.view.y = r.height / 2 - ((y0 + y1) / 2) * k;
    applyView();
  }
  /** Analyse d'un parcours : statistiques, nuage mesure / calcul, histogramme des écarts. */
  function dtAnalyse(id) {
    const box = $('#dt-analyse');
    if (!box) return;
    const p = id && mesParcours().find((x) => x.id === id);
    const c = p && MOT.comparaisonParcours(p);
    if (!c) return void poser(box, '');
    stat('dt_analyse');
    const MS = MBV.Mesures;
    const s = c.stats;
    const ok = c.lignes.filter((l) => !l.exclu);
    const g = MS.GRANDEURS[p.grandeur];
    const h = [html`<div class="calc-group-title">Analyse : ${p.nom}</div><div class="verdict ${verdictCls(s.verdict.code)}">${s.n.toLocaleString('fr-FR')} points comparés${s.exclus ? ` (${s.exclus} exclu${s.exclus > 1 ? 's' : ''} : à moins de ${fmt(MS.DISTANCE_MIN_KM * 1000, 0)} m de l’émetteur ou sans calcul)` : ''}${s.n ? ` de ${fmt(s.dMinKm, 2)} à ${fmt(s.dMaxKm, 2)} km · écart moyen ${ecartTxt(s.moyenne)} · écart-type ${s.ecartType === null ? '—' : fmt(s.ecartType, 1) + ' dB'} · erreur quadratique ${fmt(s.rms, 1)} dB${s.correlation !== null ? ` · corrélation ${fmt(s.correlation, 2)}` : ''}${s.penteDbDecade !== null ? ` · pente de l’écart ${fmt(s.penteDbDecade, 1)} dB par décade de distance` : ''}` : ''} : ${s.verdict.texte}.</div>`];
    if (ok.length) {
      // Nuage de points : calcul en abscisse, mesure en ordonnée, droite y = x et bande ± 6 dB
      const W = 300, H = 260, m = { g: 44, d: 10, h: 10, b: 34 };
      const vals = ok.map((l) => l.pred).concat(ok.map((l) => l.mesure));
      const lo = Math.floor(Math.min(...vals) / 10) * 10;
      const hi = Math.ceil(Math.max(...vals) / 10) * 10;
      const X = (v) => m.g + ((v - lo) / (hi - lo || 1)) * (W - m.g - m.d);
      const Y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.h - m.b);
      const pas = Math.max(1, Math.ceil(ok.length / 3000));
      let n1 = '';
      for (let i = 0; i < ok.length; i += pas) n1 += `<circle cx="${X(ok[i].pred).toFixed(1)}" cy="${Y(ok[i].mesure).toFixed(1)}" r="1.6"/>`;
      let ax = '';
      for (let v = lo; v <= hi; v += 10) ax += `<line x1="${X(v)}" y1="${H - m.b}" x2="${X(v)}" y2="${m.h}" class="dt-grille"/><text x="${X(v)}" y="${H - m.b + 13}" text-anchor="middle">${v}</text><line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
      const bande = `<polygon class="dt-bande" points="${X(lo)},${Y(lo + 6)} ${X(hi - 6)},${Y(hi)} ${X(hi)},${Y(hi)} ${X(hi)},${Y(hi - 6)} ${X(lo + 6)},${Y(lo)} ${X(lo)},${Y(lo)}"/>`;
      const nuage = `<svg class="dt-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Nuage de points mesure en fonction du calcul">${ax}${bande}<line x1="${X(lo)}" y1="${Y(lo)}" x2="${X(hi)}" y2="${Y(hi)}" class="dt-diag"/><g class="dt-nuage">${n1}</g><text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">${g} calculé (dBm)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">${g} mesuré (dBm)</text></svg>`;
      // Histogramme des écarts (classes de 2 dB)
      const hist = MS.histogramme(ok.map((l) => l.ecart), 2);
      const nmax = Math.max(...hist.map((b) => b.n));
      const e0 = hist[0].de;
      const e1 = hist[hist.length - 1].a;
      const HX = (v) => m.g + ((v - e0) / (e1 - e0)) * (W - m.g - m.d);
      const HY = (n) => H - m.b - (n / nmax) * (H - m.h - m.b);
      let barres = hist.map((b) => `<rect class="${Math.abs((b.de + b.a) / 2) <= MS.TOLERANCE_DB ? 'dt-barre ok' : 'dt-barre'}" x="${HX(b.de) + 0.5}" y="${HY(b.n)}" width="${Math.max(0.5, HX(b.a) - HX(b.de) - 1)}" height="${H - m.b - HY(b.n)}"><title>${fmt(b.de, 0)} à ${fmt(b.a, 0)} dB : ${b.n} point(s)</title></rect>`).join('');
      const pasE = e1 - e0 > 40 ? 10 : 4;
      for (let v = Math.ceil(e0 / pasE) * pasE; v <= e1; v += pasE) barres += `<text x="${HX(v)}" y="${H - m.b + 13}" text-anchor="middle">${v > 0 ? '+' : ''}${v}</text>`;
      barres += `<text x="${m.g - 4}" y="${HY(nmax) + 3}" text-anchor="end">${nmax}</text><text x="${m.g - 4}" y="${H - m.b}" text-anchor="end">0</text>`;
      const moy = s.moyenne;
      const histo = `<svg class="dt-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Histogramme des écarts">${barres}${0 >= e0 && 0 <= e1 ? `<line x1="${HX(0)}" y1="${m.h}" x2="${HX(0)}" y2="${H - m.b}" class="dt-diag"/>` : ''}<line x1="${HX(moy)}" y1="${m.h}" x2="${HX(moy)}" y2="${H - m.b}" class="dt-moy"/><text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">écart mesure − calcul (dB)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">points</text></svg>`;
      h.push(html`<div class="inline dt-graphes" style="gap:14px;flex-wrap:wrap;align-items:flex-start">${brut(nuage)}${brut(histo)}</div><p class="small-muted">À gauche : chaque point du parcours (calcul en abscisse, mesure en ordonnée) ; diagonale = accord parfait, bande grisée = ± 6 dB. À droite : répartition des écarts par classes de 2 dB (vert : dans ± ${fmt(MS.TOLERANCE_DB, 0)} dB) ; trait plein = écart moyen. Une mesure en roulant varie de plusieurs dB d’un point à l’autre (évanouissements, ombrage) : c’est l’écart moyen qui juge le modèle, l’écart-type mesure l’ombrage du lieu.</p>`);
    }
    const vu = dtVue && dtVue.id === p.id;
    const em = c.emetteur;
    h.push(html`<div class="btn-row"><button class="btn btn-xs" id="dt-carte-mesure">${vu && dtVue.mode === 'mesure' ? '✓ ' : ''}Plan : ${g} mesuré</button><button class="btn btn-xs" id="dt-carte-ecart">${vu && dtVue.mode === 'ecart' ? '✓ ' : ''}Plan : écart au calcul</button><button class="btn btn-xs" id="dt-export">Exporter la comparaison</button></div>`);
    if (em) h.push(dtRecalageHtml(em));
    poser(box, h);
    if (em) dtRecalageBrancher(em, p);
    const montrer = (mode) => {
      const nouveau = !dtVue || dtVue.id !== p.id;
      dtVue = { id: p.id, mode };
      if (nouveau) dtVoir(p.id);
      renderBackground();
      dtListe(p.id);
    };
    $('#dt-carte-mesure').addEventListener('click', () => montrer('mesure'));
    $('#dt-carte-ecart').addEventListener('click', () => montrer('ecart'));
    $('#dt-export').addEventListener('click', () => {
      telechargerTexte(nomFichierProjet() + '-' + p.nom.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.csv', MS.ecrireParcoursCsv(p, c.lignes, c.emetteur ? c.emetteur.noms[0] : ''));
      log(`Parcours « ${p.nom} » exporté avec le calcul et l’écart.`, 'ok');
    });
  }

  /** Section « Relevés de terrain » du bilan d'un bond FH (sens affiché). */
  function mesuresBilanHtml(l, dir) {
    if (!mesRsl().some((r) => r.lien === l.id)) return journauxBilanHtml(l, dir);
    const { lignes, stats } = MOT.comparaisonMesures();
    const g = stats.groupes.find((x) => x.lien === l.id && x.sens === dir);
    const autre = lignes.filter((x) => x.lien === l.id && x.sens !== dir).length;
    const h = [html`<div class="calc-group-title">Relevés de terrain (RSL mesuré − calculé en ciel clair)</div>`];
    if (!g) h.push(html`<p class="small-muted">Aucun relevé dans ce sens${autre ? ` (${autre} dans l’autre sens)` : ''}.</p>`);
    else h.push(html`<div class="verdict ${verdictCls(g.verdict.code)}">${g.n} relevé${g.n > 1 ? 's' : ''}${g.exclus ? ` (+${g.exclus} exclu${g.exclus > 1 ? 's' : ''})` : ''} reçu${g.n > 1 ? 's' : ''} à ${(g.recepteur)} · calcul ${g.calc === null ? '—' : fmt(g.calc, 1) + ' dBm'}${g.n ? ` · écart moyen ${ecartTxt(g.moyenne)}${g.ecartType !== null ? ` (écart-type ${fmt(g.ecartType, 1)} dB, de ${ecartTxt(g.min)} à ${ecartTxt(g.max)})` : ''}` : ''} : ${(g.verdict.texte)}.</div>`);
    return html`${h}${html`<div class="btn-row"><button class="btn btn-xs mes-ouvrir" data-lien="${(l.id)}">Relevés RSL…</button></div>`}${journauxBilanHtml(l, dir)}`;
  }

  /* --- Journaux de supervision des bonds FH (phase 5, étape 5) --- */
  const mesJournaux = () => (S.topo.mesures && S.topo.mesures.journaux) || [];
  const pctTxt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v === 0 ? '0' : v >= 0.1 ? fmt(v, v >= 10 ? 1 : 2) : v.toExponential(1).replace('.', ',').replace('e-', ' × 10⁻').replace(/⁻(\d+)/, (m, d) => '⁻' + [...d].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('')));
  const periodeTxt = (s) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);
  const jrnCls = (c) => ({ conforme: 'ok', compatible: 'ok', ecart: 'err', moins: 'warn', pessimiste: 'warn' }[c] || '');
  let jrnChoisi = null;
  /** Résumé des journaux (réglages du projet). */
  function jrnResume() {
    const box = $('#jrn-resume');
    if (!box) return;
    const js = mesJournaux();
    box.textContent = js.length ? `${js.length} journa${js.length > 1 ? 'ux' : 'l'} de supervision, ${js.reduce((s, j) => s + j.points.length, 0).toLocaleString('fr-FR')} lignes.` : 'Aucun journal de supervision dans le projet.';
  }
  async function lireFichierJournal(file) {
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { genre: null, lignes: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MES.lireJournalXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { genre: null, lignes: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MES.lireJournalCsv(await file.text());
  }
  function importerJournal(file) {
    lireFichierJournal(file).then((lu) => {
      const nom = ($('#jrn-nom') && $('#jrn-nom').value.trim()) || file.name.replace(/\.[^.]+$/, '');
      const source = $('#jrn-source') ? $('#jrn-source').value.trim() : '';
      const g = lu.lignes.length ? MES.grouperJournaux(lu, MOT.bondsMesurables(), { nom, source }) : { journaux: [], erreurs: [] };
      const erreurs = lu.erreurs.concat(g.erreurs);
      for (const m of erreurs) log('Journaux de supervision : ' + m, 'warn');
      const etat = $('#jrn-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 12).map((x) => html`<li>${(x)}</li>`)}${t.length > 12 ? html`<li>… et ${t.length - 12} autre(s), voir le journal.</li>` : ''}</ul>`;
      if (!g.journaux.length) {
        if (etat) poser(etat, [html`<span class="t-err">« ${(file.name)} » : aucun journal rattaché à un bond FH du projet.</span>`, liste(erreurs)]);
        return;
      }
      const f = MES.fusionnerJournaux(mesJournaux(), g.journaux);
      if (f.tropGrand) erreurs.push(`${f.tropGrand} journal(aux) non ajouté(s) : le projet dépasserait ${MES.MAX_POINTS_JOURNAUX.toLocaleString('fr-FR')} lignes de journaux.`);
      if (f.ajoutes) {
        pushHistory();
        majMesures({ journaux: f.liste });
        stat('journaux_import');
        jrnChoisi = f.liste[f.liste.length - 1].id;
      }
      const n = g.journaux.filter((j) => f.liste.includes(j)).reduce((s, j) => s + j.points.length, 0);
      log(`Journaux de supervision (${file.name}) : ${f.ajoutes} journal(aux) ajouté(s), ${n.toLocaleString('fr-FR')} lignes${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      if (etat) poser(etat, [html`<span class="${f.ajoutes ? 't-ok' : 't-warn'}">${f.ajoutes} journal(aux) ajouté(s) (${(MES.GENRES_JOURNAL[lu.genre])}, ${n.toLocaleString('fr-FR')} lignes)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.</span>`, erreurs.length ? liste(erreurs) : '']);
      jrnListe();
      jrnResume();
      renderInspector();
    });
  }
  function openJournaux(lien) {
    const bonds = MOT.bondsMesurables();
    if (lien) {
      const j = mesJournaux().find((x) => x.lien === lien && x.sens === (S.budgetDir === 'ba' ? 'ba' : 'ab')) || mesJournaux().find((x) => x.lien === lien);
      if (j) jrnChoisi = j.id;
    }
    openDialog(
      'Journaux de supervision des bonds FH',
      `<div class="mnt mesures">
      <p>Historique du <b>niveau reçu</b> exporté du système de supervision (NMS) ou d’un enregistreur, comparé à la <b>distribution des évanouissements</b> de la recommandation UIT-R P.530 (trajets multiples et pluie). Deux genres de fichiers (CSV, TXT ou Excel .xlsx, une ligne d’en-tête, bond reconnu par <code>site_emission ; site_reception</code> ou <code>liaison</code>) :</p>
      <ul class="small-muted"><li><b>Compteurs du NMS par intervalle</b> (15 min, 24 h) : <code>date ; rsl_min_dbm</code> et, facultatives, <code>rsl_max_dbm ; rsl_moy_dbm ; es ; ses ; uas ; duree_min</code>. Un évanouissement d’une seconde marque tout l’intervalle : la part des intervalles touchés n’est qu’un <b>majorant</b> du temps d’évanouissement (on peut seulement dire si le calcul est pessimiste) ; les secondes indisponibles (UAS) donnent l’indisponibilité mesurée.</li><li><b>Échantillons</b> du RSL relevés à pas fixe (1 s à 15 min) : <code>date ; rsl_dbm</code>. La part des échantillons sous un niveau estime la part du temps : comparaison dans les deux sens.</li></ul>
      <p class="small-muted">Profondeur d’évanouissement = niveau de référence (médiane des RSL moyens, des maximums ou des échantillons) − RSL. Mois le plus défavorable : pour chaque profondeur, le mois civil où elle est la plus souvent dépassée (mois couverts à moitié au moins). Les journaux sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      ${
        bonds.length
          ? `<div class="mes-saisie inline" style="flex-wrap:wrap;gap:6px"><input type="text" id="jrn-nom" placeholder="Nom du journal (sinon : nom du fichier)" style="width:16em" aria-label="Nom du journal"><input type="text" id="jrn-source" placeholder="Source (NMS, enregistreur…)" style="width:12em" aria-label="Source du journal"></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs btn-accent" id="jrn-import">Importer un journal…</button><input type="file" id="jrn-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="jrn-modele" title="Fichier CSV à remplir (compteurs de 15 min)">Modèle de fichier</button></div>`
          : '<p class="small-muted">Le projet n’a aucun bond FH calculé : ajoutez un bond avant d’importer un journal.</p>'
      }
      <div class="small-muted" id="jrn-etat" style="margin-top:6px"></div>
      <div id="jrn-liste" style="margin:10px 0"></div>
      <div id="jrn-analyse"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: jrnResume }]
    );
    if ($('#jrn-import')) {
      $('#jrn-import').addEventListener('click', () => $('#jrn-file').click());
      $('#jrn-file').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) importerJournal(f);
      });
      $('#jrn-modele').addEventListener('click', () => telechargerTexte('modele-journal-nms.csv', MES.MODELE_JOURNAL_CSV));
    }
    jrnListe();
  }
  /** Liste des journaux, puis analyse de celui choisi. */
  function jrnListe() {
    const box = $('#jrn-liste');
    if (!box) return;
    const js = mesJournaux();
    if (!js.length) {
      poser(box, html`<p class="small-muted">Aucun journal dans le projet.</p>`);
      poser($('#jrn-analyse'), '');
      return;
    }
    if (!js.some((j) => j.id === jrnChoisi)) jrnChoisi = js[0].id;
    const h = [html`<table class="data-table jrn-table"><thead><tr><th>Journal · bond</th><th>Période</th><th>Lignes</th><th>Référence − calcul</th><th>Conclusion</th><th></th></tr></thead><tbody>`];
    for (const j of js) {
      const a = MOT.comparaisonJournal(j);
      h.push(html`<tr data-id="${(j.id)}" class="${j.id === jrnChoisi ? 'active-row' : ''}"><td>${(j.nom)}<br><small>${a && a.nom ? (a.nom) + ' · reçu à ' + (a.recepteur) : '?'} · ${(MES.GENRES_JOURNAL[j.genre])}</small></td><td><small>${a ? html`${dateTxt(a.debut.slice(0, 16))} → ${dateTxt(a.fin.slice(0, 16))}<br>pas ${periodeTxt(j.periodeS)}` : ''}</small></td><td class="num">${j.points.length.toLocaleString('fr-FR')}</td><td class="num st-${a ? verdictCls(a.niveau.code) : ''}">${a ? ecartTxt(a.ecartRef) : '—'}</td><td class="st-${a ? jrnCls(a.comparaison.code) : ''}"><small>${a ? (a.comparaison.texte) : 'bond absent'}</small></td><td><button class="btn btn-xs jrn-voir">Analyser</button> <button class="btn btn-xs btn-ghost jrn-suppr" title="Supprimer ce journal" aria-label="Supprimer ce journal">✕</button></td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    $$('.jrn-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        jrnChoisi = b.closest('tr').dataset.id;
        jrnListe();
      })
    );
    $$('.jrn-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        const j = js.find((x) => x.id === id);
        if (!confirm(`Supprimer le journal « ${j.nom} » (${j.points.length.toLocaleString('fr-FR')} lignes) du projet ?`)) return;
        pushHistory();
        majMesures({ journaux: js.filter((x) => x.id !== id) });
        jrnListe();
        jrnResume();
        renderInspector();
      })
    );
    jrnAnalyse(jrnChoisi);
  }
  /** Graphe du RSL dans le temps : enveloppe min / max, niveau de référence, calcul, seuil de la liaison. */
  function jrnSerieSvg(j, a) {
    const W = 640, H = 210, m = { g: 44, d: 10, h: 10, b: 30 };
    const serie = MES.serieJournal(j, 600);
    const duree = j.points[j.points.length - 1][0] + j.periodeS;
    const lignes = [a.ref, a.calcDbm, a.seuilLienDbm].filter(Number.isFinite);
    const lo = Math.floor(Math.min(...serie.map((x) => x.min), ...lignes) / 10) * 10;
    const hi = Math.ceil((Math.max(...serie.map((x) => x.max), ...lignes) + 2) / 10) * 10;
    const X = (t) => m.g + (t / duree) * (W - m.g - m.d);
    const Y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.h - m.b);
    let ax = '';
    for (let v = lo; v <= hi; v += 10) ax += `<line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    const jours = duree / 86400;
    const pasJ = jours <= 2 ? 0.25 : jours <= 14 ? 1 : jours <= 62 ? 7 : 30;
    const t0 = MES.lireInstant(a.debut);
    for (let t = 0; t <= duree; t += pasJ * 86400) ax += `<line x1="${X(t)}" y1="${m.h}" x2="${X(t)}" y2="${H - m.b}" class="dt-grille"/><text x="${X(t)}" y="${H - m.b + 12}" text-anchor="middle">${dateTxt(MES.texteInstant(t0 + t).slice(0, pasJ < 1 ? 16 : 10)).replace(/\/\d{4}/, '')}</text>`;
    const larg = Math.max(0.6, (W - m.g - m.d) / Math.max(serie.length, 1));
    const env = serie.map((x) => `<rect x="${X(x.t).toFixed(1)}" y="${Y(x.max).toFixed(1)}" width="${larg.toFixed(2)}" height="${Math.max(0.6, Y(x.min) - Y(x.max)).toFixed(1)}"/>`).join('');
    // Étiquette du calcul à gauche, des autres à droite : lisibles même quand la référence mesurée et le calcul coïncident
    const ligne = (v, cls, txt, gauche) => (Number.isFinite(v) ? `<line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="${cls}"/><text x="${gauche ? m.g + 3 : W - m.d - 2}" y="${Y(v) - 3}" text-anchor="${gauche ? 'start' : 'end'}" class="${cls}-t">${txt}</text>` : '');
    return `<svg class="dt-graphe jrn-serie" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="RSL du journal dans le temps">${ax}<g class="jrn-env">${env}</g>${ligne(a.calcDbm, 'jrn-calc', 'calcul ciel clair', true)}${ligne(a.ref, 'jrn-ref', 'référence mesurée')}${ligne(a.seuilLienDbm, 'jrn-seuil', 'seuil de la liaison')}<text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">RSL (dBm)</text></svg>`;
  }
  /** Graphe des pourcentages de temps (ou d'intervalles) où la profondeur A est dépassée, mesure et P.530. */
  function jrnCourbesSvg(a) {
    const W = 380, H = 270, m = { g: 50, d: 10, h: 10, b: 32 };
    const L0 = -4, L1 = 2;
    const A1 = a.As[a.As.length - 1];
    const X = (A) => m.g + (A / A1) * (W - m.g - m.d);
    const Y = (p) => H - m.b - ((Math.max(L0, Math.min(L1, Math.log10(p))) - L0) / (L1 - L0)) * (H - m.h - m.b);
    let ax = '';
    for (let l = L0; l <= L1; l++) ax += `<line x1="${m.g}" y1="${Y(10 ** l)}" x2="${W - m.d}" y2="${Y(10 ** l)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(10 ** l) + 3}" text-anchor="end">${{ '-4': '0,0001', '-3': '0,001', '-2': '0,01', '-1': '0,1', 0: '1', 1: '10', 2: '100' }[l]}</text>`;
    const pasA = A1 > 40 ? 10 : 5;
    for (let A = 0; A <= A1; A += pasA) ax += `<line x1="${X(A)}" y1="${m.h}" x2="${X(A)}" y2="${H - m.b}" class="dt-grille"/><text x="${X(A)}" y="${H - m.b + 12}" text-anchor="middle">${A}</text>`;
    const trace = (vals, cls) => {
      let d = '';
      let lev = true;
      vals.forEach((p, i) => {
        if (!(p > 0)) return void (lev = true);
        d += `${lev ? 'M' : 'L'}${X(a.As[i]).toFixed(1)},${Y(p).toFixed(1)}`;
        lev = false;
      });
      return d ? `<path d="${d}" class="${cls}"/>` : '';
    };
    let h = ax;
    if (a.courbe) h += trace(a.courbe.map((x) => x.totalAn), 'jrn-p530-an') + trace(a.courbe.map((x) => x.totalMois), 'jrn-p530');
    h += trace(a.pPeriode, 'jrn-mes-periode') + trace(a.pMois, 'jrn-mes');
    h += a.pMois.map((p, i) => (p > 0 && a.As[i] >= MES.A_MIN_COMPARAISON ? `<circle cx="${X(a.As[i]).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="1.8" class="jrn-mes-pt"><title>${a.As[i]} dB : ${pctTxt(p)} % (${a.nMois[i]} ${a.genre === 'echantillons' ? 'échantillon(s)' : 'intervalle(s)'})</title></circle>` : '')).join('');
    if (Number.isFinite(a.margeLien) && a.margeLien > 0 && a.margeLien <= A1) h += `<line x1="${X(a.margeLien)}" y1="${m.h}" x2="${X(a.margeLien)}" y2="${H - m.b}" class="jrn-seuil"/><text x="${X(a.margeLien) - 3}" y="${m.h + 9}" text-anchor="end" class="jrn-seuil-t">marge</text>`;
    const y = a.genre === 'echantillons' ? '% du temps' : '% des intervalles (majorant)';
    return `<svg class="dt-graphe jrn-courbes" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Distribution des évanouissements">${h}<text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">profondeur d’évanouissement A (dB)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">${y} où A est dépassée</text></svg>`;
  }
  /** Analyse d'un journal : niveau, distribution comparée à la P.530, compteurs G.826. */
  function jrnAnalyse(id) {
    const box = $('#jrn-analyse');
    if (!box) return;
    const j = id && mesJournaux().find((x) => x.id === id);
    const a = j && MOT.comparaisonJournal(j);
    if (!a) return void poser(box, '');
    stat(a.genre === 'echantillons' ? 'jrn_analyse_ech' : 'jrn_analyse');
    const ech = a.genre === 'echantillons';
    const unite = ech ? 'échantillons' : 'intervalles';
    const h = [html`<div class="calc-group-title">Analyse : ${(j.nom)}${a.nom ? ' · ' + (a.nom) + ', reçu à ' + (a.recepteur) : ''}</div>`];
    h.push(html`<p class="small-muted">${a.n.toLocaleString('fr-FR')} ${unite} au pas de ${periodeTxt(a.periodeS)}, du ${dateTxt(a.debut.slice(0, 16))} au ${dateTxt(a.fin.slice(0, 16))} (${fmt(a.dureeJours, a.dureeJours < 10 ? 1 : 0)} jours, couverture ${fmt(a.couverture * 100, 0)} %). Mois ${a.moisPartiels ? 'tous partiels (moins de la moitié couverte) : courbe du mois le plus défavorable indicative' : 'retenus : ' + a.mois.filter((x) => x.retenu).map((x) => x.mois.replace(/^(\d{4})-(\d{2})$/, '$2/$1')).join(', ')}.</p>`);
    if (a.calcDbm === null) h.push(html`<div class="verdict">Le bond n’a pas de bilan calculé : comparaison impossible.</div>`);
    else {
      h.push(html`<div class="verdict ${verdictCls(a.niveau.code)}">Niveau de référence ${fmt(a.ref, 1)} dBm (médiane des ${{ echantillons: 'échantillons', moyens: 'RSL moyens', maximums: 'RSL maximums', minimums: 'RSL minimums : sous-estimée' }[a.refSource]}) · calcul en ciel clair ${fmt(a.calcDbm, 1)} dBm · écart ${ecartTxt(a.ecartRef)} : ${(a.niveau.texte)}.</div>`);
      h.push(html`<div class="verdict ${jrnCls(a.comparaison.code)}">Évanouissement le plus profond ${fmt(a.Amax, 1)} dB (marge de la liaison ${fmt(a.margeLien, 1)} dB${a.sousSeuil ? ` ; ${a.sousSeuil.toLocaleString('fr-FR')} ${unite} sous le seuil` : ''}) · ${(a.methode)}, p0 = ${fmt(a.p0Calc, 3)} %${a.comparaison.deltaDb !== null && a.comparaison.deltaDb !== undefined ? ` · écart des courbes ${ecartTxt(a.comparaison.deltaDb)}, p0 équivalent ${fmt(a.comparaison.p0Eq, 3)} %` : ''} : ${(a.comparaison.texte)}.</div>`);
    }
    if (a.uas) h.push(html`<div class="verdict">Compteurs UIT-T G.826 sur ${a.uas.intervalles.toLocaleString('fr-FR')} intervalles : ${a.uas.uasS.toLocaleString('fr-FR')} s indisponibles (UAS), soit ${pctTxt(a.uas.indispoPct)} % du temps observé${a.calcDbm !== null ? ` ; calcul : ${pctTxt(a.indispoMoisCalcPct)} % au mois le plus défavorable, ${pctTxt(a.indispoCalcPct)} % sur l’année` : ''}${a.uas.esr !== null ? ` · ESR ${pctTxt(a.uas.esr * 100)} %` : ''}${a.uas.sesr !== null ? ` · SESR ${pctTxt(a.uas.sesr * 100)} %` : ''}.${a.dureeJours < 365 ? ' Moins d’un an observé : l’indisponibilité mesurée se compare au mois le plus défavorable plutôt qu’à l’année.' : ''}</div>`);
    if (a.diversite) h.push(html`<p class="small-muted">Bond protégé par diversité : la courbe calculée est celle d’un récepteur seul (le journal doit être celui du récepteur principal).</p>`);
    h.push(html`<div class="inline dt-graphes" style="gap:14px;flex-wrap:wrap;align-items:flex-start">${brut(jrnSerieSvg(j, a))}${brut(jrnCourbesSvg(a))}</div>`);
    h.push(html`<p class="small-muted">À gauche : ${ech ? 'RSL échantillonné' : 'enveloppe des RSL minimum et maximum de chaque intervalle'} dans le temps ; traits : calcul en ciel clair, niveau de référence mesuré, seuil de la modulation la plus robuste. À droite (échelle logarithmique) : part ${ech ? 'du temps' : 'des intervalles'} où la profondeur A est dépassée, sur toute la période (gris) et au <b>mois le plus défavorable</b> observé (bleu, points comparés au-delà de ${MES.A_MIN_COMPARAISON} dB) ; P.530 au mois le plus défavorable (orange, trajets multiples et pluie) et sur l’année (orange pointillé). La pente de 10 dB par décade des évanouissements profonds est celle des trajets multiples (loi de Rayleigh).${ech ? '' : ' Intervalles : la courbe mesurée est un majorant ; si la courbe orange passe nettement au-dessus, le calcul est pessimiste.'}</p>`);
    h.push(html`<div class="btn-row"><button class="btn btn-xs" id="jrn-export">Exporter les courbes</button></div>`);
    poser(box, h);
    $('#jrn-export').addEventListener('click', () => {
      telechargerTexte(nomFichierProjet() + '-' + j.nom.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '-courbes.csv', MES.ecrireJournalCsv(a));
      log(`Journal « ${j.nom} » : courbes mesurées et calculées exportées.`, 'ok');
    });
  }
  /** Section « Journaux de supervision » du bilan d'un bond FH (sens affiché). */
  function journauxBilanHtml(l, dir) {
    const js = mesJournaux().filter((j) => j.lien === l.id);
    if (!js.length) return '';
    const ici = js.filter((j) => j.sens === dir);
    const h = [html`<div class="calc-group-title">Journaux de supervision (distribution des évanouissements)</div>`];
    if (!ici.length) h.push(html`<p class="small-muted">Aucun journal dans ce sens (${js.length} dans l’autre sens).</p>`);
    for (const j of ici) {
      const a = MOT.comparaisonJournal(j);
      if (!a) continue;
      h.push(html`<div class="verdict ${jrnCls(a.comparaison.code)}">${(j.nom)} : ${a.n.toLocaleString('fr-FR')} ${a.genre === 'echantillons' ? 'échantillons' : 'intervalles'} sur ${fmt(a.dureeJours, a.dureeJours < 10 ? 1 : 0)} jours · référence ${ecartTxt(a.ecartRef)} du calcul · évanouissement max ${fmt(a.Amax, 1)} dB${a.uas ? ` · UAS ${pctTxt(a.uas.indispoPct)} %` : ''} : ${(a.comparaison.texte)}.</div>`);
    }
    return html`${h}${html`<div class="btn-row"><button class="btn btn-xs jrn-ouvrir" data-lien="${(l.id)}">Journaux de supervision…</button></div>`}`;
  }

  /* --- Bilan de liaison --- */
  function fmtVal(v, unit) {
    let d = 2;
    if (unit === 'Mbit/s' || unit === 'K' || unit === 'm' || unit === '%') d = 1;
    if (unit === 'bit/symbole') d = 2;
    if (unit === 'points' || unit === 'éléments') d = 0;
    return html`${fmt(v, d)} <small>${unit || ''}</small>`;
  }
  function stepsHtml(steps) {
    return html`<div class="calc-steps">${steps.map(
      (s) =>
        html`<div class="calc-step${s.niveau ? ' lvl-' + s.niveau : ''}"><div class="cs-head"><span class="cs-label">${s.niveau && s.niveau !== 'bac' ? html`<span class="lvl-tag">${LEVEL_LABEL[s.niveau]}</span>` : ''}${s.label}</span><span class="cs-value">${fmtVal(s.value, s.unit)}</span></div>${s.formula ? html`<div class="cs-formula">${s.formula}</div>` : ''}${s.substituted ? html`<div class="cs-subst">${s.substituted}</div>` : ''}${s.note ? html`<div class="cs-note">${s.note}</div>` : ''}</div>`
    )}</div>`;
  }

  function kpi(label, value, unit, cls = '', wide = false) {
    return html`<div class="kpi ${cls} ${wide ? 'wide' : ''}"><div class="k-label">${label}</div><div class="k-value">${value}${unit ? html` <small>${unit}</small>` : ''}</div></div>`;
  }
  const marginCls = (m) => (m >= 25 ? 'ok' : m >= 10 ? 'warn' : 'err');

  function renderBudget(l, selNode) {
    if (!l || !l.state) {
      const radio = S.topo.links.some((x) => RADIO_MEDIA.includes(x.medium));
      poser(ipaneBudget, [
      html`<div class="empty-state"><p>Sélectionnez une liaison radio (FH, BLR, VSAT ou Direct-to-Device), ou un équipement qui en fait partie, pour afficher son bilan détaillé pas à pas.</p></div>`,
      radio ? brut(recetteFicheHtml()) : '',
    ]);
      if (radio) bindRecetteFiche(ipaneBudget);
      return;
    }
    const st = l.state;
    if (st.kind === 'fh' && st.budgets) return renderFhBudget(l, st);
    if (st.kind === 'blr' && st.budgets) return renderBlrBudget(l, st);
    if (st.kind === 'vsat' && st.role === 'remote' && st.result) return renderVsatBudget(l, st);
    if (st.kind === 'vsat' && st.role === 'hub') return renderHubBudget(l, st);
    if (st.kind === 'd2d' && st.result) return renderD2dBudget(l, st);
    if (st.kind === 'cell') return renderCellBudget(l, st);
    if (st.kind === 'feeder') return renderFeederBudget(l, st);
    poser(ipaneBudget, html`<p><span class="status-pill down">Coupure</span></p>`);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  function dirSwitch(options, current, onPick) {
    const d = document.createElement('div');
    d.className = 'dir-switch';
    for (const [v, t] of options) {
      const b = document.createElement('button');
      b.textContent = t;
      b.className = v === current ? 'active' : '';
      b.onclick = () => onPick(v);
      d.appendChild(b);
    }
    return d;
  }

  function renderFhBudget(l, st) {
    const A = st.ends.A.node;
    const B = st.ends.B.node;
    const nA = siteOf(A) ? siteOf(A).name : A.name;
    const nB = siteOf(B) ? siteOf(B).name : B.name;
    const bud = S.budgetDir === 'ba' ? st.budgets.ba : st.budgets.ab;
    const av = st.availability ? st.availability[S.budgetDir === 'ba' ? 'ba' : 'ab'] : null;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['ab', `${nA} → ${nB}`],
          ['ba', `${nB} → ${nA}`],
        ],
        S.budgetDir,
        (v) => {
          S.budgetDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    const act = bud.activeModulation;
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(st.band.label)} · canal ${st.channelMHz} MHz${st.dualPol ? ' · V+H' : ''}</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('Distance', fmt(st.distanceKm, 2), 'km'),
      kpi('Fréquence', fmt(st.fGHz, 1), 'GHz'),
      kpi('RSL', fmt(bud.rsl, 1), 'dBm', bud.status === 'down' ? 'err' : ''),
      kpi('Marge au fading', fmt(bud.fadeMarginRef, 1), 'dB', marginCls(bud.fadeMarginRef)),
      kpi('Modulation active', act ? act.id : 'COUPÉ', '', bud.status === 'optimal' ? 'ok' : bud.status === 'degraded' ? 'warn' : 'err'),
      kpi('Capacité', fmt(bud.capacityMbps, 0), 'Mbit/s'),
      kpi('Atténuation pluie', fmt(bud.rain, 1), 'dB', bud.rain > 10 ? 'warn' : ''),
      kpi('Marge avant coupure', fmt(bud.marginToCut, 1), 'dB', marginCls(bud.marginToCut + 15)),
      av ? [kpi('Disponibilité ' + av.nominal.id, fmt(av.nominal.availPct, 4), '%', av.meets ? 'ok' : 'err'), kpi('Coupure du débit nominal', RP.downtimeText(av.nominal.downtimeS), 'par an', av.meets ? 'ok' : 'err')] : '',
      bud.ciExtDb !== null && bud.ciExtDb !== undefined ? kpi('C/I (brouillage)', fmt(bud.ciExtDb, 1), 'dB', bud.ciExtDb >= 30 ? 'ok' : bud.ciExtDb >= 15 ? 'warn' : 'err') : '',
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Calcul pas à pas</div>${stepsHtml([RP.dishGainStep(st.ends.A.ant.diameterM, st.fGHz)].concat(bud.steps))}<div class="calc-group-title">Seuils de réception & ACM (canal ${st.channelMHz} MHz)</div>${modTable(bud)}`);
    ipaneBudget.appendChild(g);
    if (av) {
      const h = document.createElement('div');
      poser(h, availabilityHtml(st, av, S.budgetDir === 'ba' ? 'ba' : 'ab', nA, nB));
      ipaneBudget.appendChild(h);
    }
    if (st.freq) {
      const h = document.createElement('div');
      poser(h, freqPlanHtml(st, S.budgetDir === 'ba' ? 'ba' : 'ab', nA, nB, bud));
      ipaneBudget.appendChild(h);
    }
    const mh = mesuresBilanHtml(l, S.budgetDir === 'ba' ? 'ba' : 'ab');
    if (String(mh)) {
      const h = document.createElement('div');
      h.className = 'mes-bilan';
      poser(h, mh);
      ipaneBudget.appendChild(h);
      if ($('.mes-ouvrir', h)) $('.mes-ouvrir', h).addEventListener('click', () => openMesures(l.id));
      if ($('.jrn-ouvrir', h)) $('.jrn-ouvrir', h).addEventListener('click', () => openJournaux(l.id));
    }
  }
  /** Disponibilité annuelle par modulation (UIT-R P.530). */
  function availabilityHtml(st, av, dir, nA, nB) {
    const cl = climate();
    const dv = st.diversity ? st.diversity[dir] : null;
    const pct = (v) => (v >= 99.99 ? '100' : v < 1e-5 ? '< 0,00001' : v < 0.001 ? v.toExponential(1).replace('.', ',') : fmt(v, 4));
    const rows = av.rows
      .slice()
      .reverse()
      .map((r) => html`<tr class="${r === av.nominal ? 'active-row' : ''} ${r.availPct < av.objective ? 'ko' : ''}"><td>${r.id}</td><td class="num">${fmt(r.margin, 1)}</td><td class="num">${r.margin <= 0 ? '—' : pct(r.multipathPct)}</td><td class="num">${r.margin <= 0 ? '—' : pct(r.rainPct)}</td><td class="num">${fmt(r.availPct, 4)}</td><td class="num">${r.margin <= 0 ? 'jamais disponible' : RP.downtimeText(r.downtimeS)}</td></tr>`)
      ;
    return html`<div class="calc-group-title">Disponibilité annuelle (UIT-R P.530)</div>
      <p class="small-muted">Climat : ${(cl.label)} · dN1 = ${cl.dN1} N/km · R0,01 = ${cl.r001} mm/h · objectif ${fmt(cl.objective, 3)} %${dv ? html` · <b>diversité d’espace</b> S = ${fmt(st.diversity.sM, 0)} m (antenne basse à ${fmt(dv.h2, 0)} m, I = ${fmt(av.nominal.div ? av.nominal.div.I : 1, 1)})` : ''}.</p>
      <div class="verdict ${av.meets ? 'ok' : 'err'}">${(dir === 'ba' ? nB + ' → ' + nA : nA + ' → ' + nB)} : débit nominal (${av.nominal.id}) disponible ${fmt(av.nominal.availPct, 4)} % du temps, soit ${RP.downtimeText(av.nominal.downtimeS)} de dégradation par an. ${av.meets ? 'Objectif atteint.' : 'Objectif non atteint.'}${av.link !== av.nominal ? ` Coupure totale (sous le seuil ${av.link.id}) : ${RP.downtimeText(av.link.downtimeS)} par an.` : ''}</div>
      <table class="data-table"><thead><tr><th>Modulation</th><th>Marge (dB)</th><th>Trajets multiples (%)</th><th>Pluie (%)</th><th>Disponibilité (%)</th><th>Coupure / an</th></tr></thead><tbody>${rows}</tbody></table>
      ${stepsHtml(av.steps)}`;
  }
  /** Plan de fréquences du bond et brouilleurs reçus. */
  function freqPlanHtml(st, dir, nA, nB, bud) {
    const fq = st.freq;
    const h = [html`<div class="calc-group-title">Plan de fréquences</div><table class="data-table"><thead><tr><th>Extrémité</th><th>Demi-bande</th><th>Canal</th><th>Émission</th><th>Réception</th></tr></thead><tbody>
      <tr><td>${(nA)}</td><td>${HALF_TXT[fq.A.half]}</td><td class="num">${fq.A.ch}</td><td class="num">${fmt(fq.A.txGHz * 1000, 0)} MHz</td><td class="num">${fmt(fq.B.txGHz * 1000, 0)} MHz</td></tr>
      <tr><td>${(nB)}</td><td>${HALF_TXT[fq.B.half]}</td><td class="num">${fq.B.ch}</td><td class="num">${fmt(fq.B.txGHz * 1000, 0)} MHz</td><td class="num">${fmt(fq.A.txGHz * 1000, 0)} MHz</td></tr></tbody></table>`];
    if (!st.interference) return joindre([h, html`<p class="small-muted">Calcul des interférences désactivé (réglages du projet : cliquez sur le fond du canevas).</p>`]);
    const at = dir === 'ba' ? st.interference.atA : st.interference.atB;
    const rx = dir === 'ba' ? nA : nB;
    if (!at.list.length) return joindre([h, html`<div class="verdict ok">Aucun émetteur sur la fréquence reçue par ${(rx)} ni sur les canaux adjacents : pas de brouillage.</div>`]);
    h.push(html`<div class="calc-group-title">Brouilleurs reçus par ${(rx)}</div><table class="data-table"><thead><tr><th>Émetteur</th><th>Géométrie</th><th>Discrimination</th><th>C/I</th></tr></thead><tbody>`);
    for (const x of at.list.slice(0, 6)) {
      const ci = bud.rsl - x.iDbm;
      h.push(html`<tr class="${ci < 30 ? 'ko' : ''}"><td>${(x.from)} → ${(x.to)}<br><small>${HALF_TXT[x.half]}, canal ${x.ch}</small></td><td>${x.coloc ? 'même pylône' : fmt(x.dKm, 1) + ' km'}<br><small>Tx ${fmt(x.offTx, 0)}° · Rx ${fmt(x.offRx, 0)}° hors axe</small></td><td>${(x.nfd)}${x.nfdDb ? ' −' + x.nfdDb + ' dB' : ''}${x.xpdDb ? html`<br><small>polar. croisée −${x.xpdDb} dB</small>` : ''}</td><td class="num">${fmt(ci, 1)} dB<br><small>I ${fmt(x.iDbm, 1)} dBm</small></td></tr>`);
    }
    h.push(html`</tbody></table><div class="verdict ${bud.ciExtDb >= 30 ? 'ok' : bud.ciExtDb >= 15 ? 'warn' : 'err'}">Brouillage total I = ${fmt(at.iDbm, 1)} dBm · C/I = ${fmt(bud.ciExtDb, 1)} dB ${bud.ciExtDb >= 30 ? '(suffisant)' : '(trop faible : changez de canal, de polarisation, ou respectez la règle haut / bas)'}.</div>
      <p class="small-muted">I = Ptx − pertes + G_Tx(angle) − FSL − pluie + G_Rx(angle) − discrimination de filtrage − découplage de polarisation. Diagramme d’antenne de référence UIT-R F.699 ; antennes d’un même pylône : couplage latéral (90°) à 10 m.</p>`);
    return joindre(h);
  }
  function modTable(bud) {
    const act = bud.activeModulation;
    const maxIdx = bud.thresholds.findIndex((t) => t.id === bud.maxModulation.id);
    // Fiche radio du constructeur : écart de puissance d'émission de chaque modulation (par rapport à la modulation maximale)
    const ptx = bud.thresholds.some((t) => t.deltaTxDb);
    const fiche = bud.thresholds.some((t) => t.fiche);
    const ko = (t) => (t.deltaTxDb ? RP.combineSnrDb(bud.snr + t.deltaTxDb, bud.ciXpolDb, bud.ciExtDb === null ? null : bud.ciExtDb + t.deltaTxDb) : bud.sinr) < t.snr;
    return joindre([
      html`<table class="data-table"><thead><tr><th>Modulation</th><th>C/N requis</th><th>Seuil${fiche ? ' (fiche)' : ''}</th>${ptx ? html`<th>Ptx</th>` : ''}<th>Débit</th></tr></thead><tbody>`,
      bud.thresholds
        .map((t, i) => {
          const cls = act && t.id === act.id ? 'active-row' : i > maxIdx || ko(t) ? 'ko' : '';
          return html`<tr class="${cls}"><td>${(t.id)}</td><td class="num">${fmt(t.snr, 1)} dB</td><td class="num">${fmt(t.thresholdDbm, 1)} dBm</td>${ptx ? html`<td class="num">${t.deltaTxDb ? (t.deltaTxDb > 0 ? '+' : '−') + fmt(Math.abs(t.deltaTxDb), 1) + ' dB' : '—'}</td>` : ''}<td class="num">${fmt(t.capacityMbps * (bud.capacityMbps && act ? bud.capacityMbps / act.capacityMbps : 1), 0)}</td></tr>`;
        }),
      html`</tbody></table>`,
      (fiche || ptx ? html`<p class="small-muted">Seuils, débits et puissances de la fiche radio du constructeur ; Ptx : écart de puissance d’émission de la modulation par rapport à la modulation maximale.</p>` : '')
    ]);
  }

  function renderBlrBudget(l, st) {
    const bud = S.budgetDir === 'ba' ? st.budgets.ul : st.budgets.dl;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['ab', `Descendant (BTS → ${st.cpe.name})`],
          ['ba', 'Montant (CPE → BTS)'],
        ],
        S.budgetDir,
        (v) => {
          S.budgetDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    const act = bud.activeModulation;
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(st.band.label)} · ${st.channelMHz} MHz · TDD 70/30 · ${st.nCpe} CPE sur la BTS</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('Distance', fmt(st.distanceKm, 2), 'km'),
      kpi('Écart au secteur', fmt(st.offAxisDeg, 0), '°', Math.abs(st.offAxisDeg) > num(st.bts.props.sectorDeg) / 2 ? 'warn' : ''),
      kpi('RSL', fmt(bud.rsl, 1), 'dBm'),
      kpi('Marge (MCS réf.)', fmt(bud.fadeMarginRef, 1), 'dB', marginCls(bud.fadeMarginRef + 10)),
      kpi('MCS actif', act ? act.id : 'COUPÉ', '', bud.status === 'optimal' ? 'ok' : bud.status === 'degraded' ? 'warn' : 'err'),
      kpi('Débit par abonné', fmt(S.budgetDir === 'ba' ? st.ulCap : st.dlCap, 1), 'Mbit/s'),
      kpi('Gain BTS / CPE', fmt(st.gains.gBts, 1) + ' / ' + fmt(st.gains.gCpe, 0), 'dBi', '', true),
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Calcul pas à pas</div>${stepsHtml(bud.steps)}<div class="calc-group-title">Partage de la cellule</div>${stepsHtml([
      U.step('Débit radio du MCS actif', 'D = débit symbole OFDM × bits utiles', '', bud.capacityMbps, 'Mbit/s'),
      U.step(
        'Débit par abonné (' + (S.budgetDir === 'ba' ? 'montant' : 'descendant') + ')',
        'D_abonné = D × part TDD / nombre de CPE',
        `D = ${fmt(bud.capacityMbps, 1)} × ${S.budgetDir === 'ba' ? '0,3' : '0,7'} / ${st.nCpe}`,
        S.budgetDir === 'ba' ? st.ulCap : st.dlCap,
        'Mbit/s',
        'La BLR est point-à-multipoint : la capacité du secteur est partagée entre les abonnés.'
      ),
    ])}<div class="calc-group-title">Seuils & MCS</div>${modTable(bud)}`);
    ipaneBudget.appendChild(g);
  }

  function renderVsatBudget(l, st) {
    const r = st.result;
    const dir = S.satDir === 'ret' ? r.ret : r.forward;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['fwd', 'Aller : Hub → VSAT'],
          ['ret', 'Retour : VSAT → Hub'],
        ],
        S.satDir,
        (v) => {
          S.satDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(r.band.label)} · ${(r.orbit.label)}</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('PIRE VSAT', fmt(r.remoteRf.eirp, 1), 'dBW'),
      kpi('G/T VSAT', fmt(r.remoteGt.gt, 1), 'dB/K'),
      kpi('Eb/N0 aller', r.forward.ebn0 !== null ? fmt(r.forward.ebn0, 1) : '—', 'dB', r.forward.status === 'down' ? 'err' : r.forward.status === 'degraded' ? 'warn' : 'ok'),
      kpi('Eb/N0 retour', r.ret.ebn0 !== null ? fmt(r.ret.ebn0, 1) : '—', 'dB', r.ret.status === 'down' ? 'err' : r.ret.status === 'degraded' ? 'warn' : 'ok'),
      kpi('MODCOD aller', r.forward.modcod ? r.forward.modcod.id : 'COUPÉ', ''),
      kpi('MODCOD retour', r.ret.modcod ? r.ret.modcod.id : 'COUPÉ', ''),
      kpi('Débit ↓ / ↑', fmt(st.fwdCap, 1) + ' / ' + fmt(st.retCap, 1), 'Mbit/s'),
      kpi('Latence RTT', fmt(r.latency.rttMs, 0), 'ms', r.latency.rttMs > 400 ? 'warn' : 'ok'),
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    const hh = [];
    if (!r.remoteGeometry.tracking) hh.push(html`<div class="calc-group-title">Pointage de l’antenne VSAT</div>${stepsHtml(r.remoteGeometry.steps.concat(r.pointing.steps))}`);
    else hh.push(html`<div class="calc-group-title">Géométrie (satellite défilant)</div>${stepsHtml(r.remoteGeometry.steps)}`);
    hh.push(html`<div class="calc-group-title">Bilan ${S.satDir === 'ret' ? 'retour (VSAT → satellite → Hub)' : 'aller (Hub → satellite → VSAT)'}</div>${stepsHtml(dir.steps)}`);
    hh.push(html`<div class="calc-group-title">Latence</div>${stepsHtml(r.latency.steps)}`);
    poser(g, hh);
    ipaneBudget.appendChild(g);
  }
  function renderHubBudget(l, st) {
    poser(ipaneBudget, [html`<p><span class="status-pill ${st.status}">${RP.statusLabel(st.status)}</span> <span class="small-muted">Liaison Hub ↔ satellite</span></p>`,
      st.remotes.length
        ? html`<table class="data-table"><thead><tr><th>Station</th><th>Aller</th><th>Retour</th><th>RTT</th></tr></thead><tbody>${st.remotes
            .map(
              (r) =>
                html`<tr><td>${(r.chain.ant.name)}</td><td>${r.result.forward.modcod ? r.result.forward.modcod.id : 'COUPÉ'}</td><td>${r.result.ret.modcod ? r.result.ret.modcod.id : 'COUPÉ'}</td><td class="num">${fmt(r.result.latency.rttMs, 0)} ms</td></tr>`
            )}</tbody></table><p class="small-muted">Sélectionnez la liaison d’une station distante pour son bilan détaillé.</p>`
        : html`<p class="small-muted">Aucune station VSAT distante n’est reliée à ce satellite.</p>`]);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  /* --- Direct-to-Device : niveau des calculs, bilans et analyseurs --- */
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
  /** Étapes regroupées par rubrique (moteur D2D), filtrées selon le niveau choisi. */
  function groupedStepsHtml(steps) {
    const groups = [];
    for (const s of steps.filter(levelVisible)) {
      let g = groups.find((x) => x.name === (s.group || 'Calculs'));
      if (!g) groups.push((g = { name: s.group || 'Calculs', steps: [] }));
      g.steps.push(s);
    }
    return joindre(groups.map((g) => html`<div class="calc-group-title">${g.name}</div>${stepsHtml(g.steps)}`));
  }
  const SERVICE_STATE = { ok: ['ok', 'disponible'], differe: ['warn', 'différé'], ko: ['err', 'indisponible'] };
  function servicesTableHtml(services) {
    return joindre([
      html`<table class="data-table services-table"><thead><tr><th>Phase</th><th>Service</th><th>État</th></tr></thead><tbody>`,
      services
        .map((sv) => {
          const [cls, txt] = SERVICE_STATE[sv.state];
          return html`<tr><td class="num">${sv.phase}</td><td>${(sv.label)}${sv.reasons.length ? html`<div class="small-muted">${(sv.reasons.join(' ; '))}</div>` : ''}</td><td><span class="status-pill ${cls}">${txt}</span></td></tr>`;
        }),
      html`</tbody></table>`
    ]);
  }
  function accessVerdictHtml(acc) {
    if (!acc) return '';
    const cls = acc.access === 'terrestre' ? 'ok' : acc.access === 'satellite' ? 'warn' : 'err';
    const head = acc.access === 'terrestre' ? '📶 Réseau terrestre' : acc.access === 'satellite' ? '📡 Cellule satellite' : '⛔ Aucun réseau';
    return html`<div class="verdict ${cls}"><b>${head}</b> — ${(acc.reason)}</div>`;
  }
  const d2dStatusLabel = (st) => (st.status === 'optimal' ? 'Voix et données' : st.status === 'degraded' ? 'Service réduit (messages, faible débit)' : 'Pas de service');
  function renderD2dBudget(l, st) {
    const r = st.result;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(levelSwitch(() => renderBudget(l)));
    const box = document.createElement('div');
    const perUserDl = r.dl.rate.kbps / Math.max(1, st.users);
    const dz = r.design || null; // bilan calculé (sans pertes cachées) : la mesure s'en écarte
    const dopTxt = r.doppler.method === 'aucune' ? '≈ 0' : `±${fmt(r.doppler.maxKHz, 1)} kHz`;
    poser(box, [
      html`<p><span class="status-pill ${st.standby ? 'warn' : st.status}">${st.standby ? 'En veille' : d2dStatusLabel(st)}</span> <span class="small-muted">${(r.profile.label)} · ${(r.band.label)} · ${(r.tech.label)}</span></p>`,
      accessVerdictHtml(st.access),
      html`<div class="kpi-grid">`,
      kpi('Élévation', fmt(r.geometry.elevation, 1), '°', r.geometry.visible ? 'ok' : 'err'),
      kpi('Distance', fmt(r.geometry.slantKm, 0), 'km'),
      r.dl.rsrpDbm !== null ? kpi(dz ? 'RSRP calculé / mesuré' : 'RSRP', dz ? fmt(dz.dl.rsrpDbm, 1) + ' / ' + fmt(r.dl.rsrpDbm, 1) : fmt(r.dl.rsrpDbm, 1), 'dBm', r.dl.rsrpDbm >= -120 ? 'ok' : r.dl.rsrpDbm >= -128 ? 'warn' : 'err', !!dz) : kpi(dz ? 'Puissance reçue calculée / mesurée' : 'Puissance reçue', dz ? fmt(dz.dl.cDbm, 1) + ' / ' + fmt(r.dl.cDbm, 1) : fmt(r.dl.cDbm, 1), 'dBm', '', !!dz),
      kpi('SINR descendant', fmt(r.dl.sinrDb, 1), 'dB', r.dl.sinrDb >= 0 ? 'ok' : r.dl.rate.kbps > 0 ? 'warn' : 'err'),
      kpi('Débit du faisceau ↓', rateTxt(r.dl.rate.kbps), '', r.dl.rate.kbps > 0 ? 'ok' : 'err'),
      kpi('Par utilisateur ↓ (' + st.users + ' actifs)', rateTxt(perUserDl), ''),
      kpi('Montant optimal ↑', rateTxt(r.ul.best.kbps), '', r.ul.best.kbps > 0 && r.ulOk ? 'ok' : 'err'),
      kpi('Doppler', dopTxt, '', r.doppler.ulOk ? 'ok' : 'err'),
      kpi('RTT application', fmt(r.timing.rttAppMs, 0), 'ms', r.timing.rttAppMs > 400 ? 'warn' : 'ok'),
      Number.isFinite(r.instDopplerKHz) ? kpi('Doppler instantané', fmt(r.instDopplerKHz, 1), 'kHz') : '',
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, [
      html`<div class="calc-group-title">Services progressifs</div>${servicesTableHtml(st.services)}<p class="small-muted">Phase 1 : SMS et alertes · 2 : messagerie et IoT · 3 : voix et données · 4 : haut débit. « Différé » : service possible seulement pendant le passage d’un satellite (couverture intermittente).</p>`,
      dz ? html`<p class="small-muted">Le calcul ci-dessous est le bilan théorique ; le terminal mesure un niveau différent : cherchez l’origine de l’écart.</p>` : '',
      groupedStepsHtml((dz || r).steps),
    ]);
    ipaneBudget.appendChild(g);
  }
  function renderCellBudget(l, st) {
    const c = st.cell;
    poser(ipaneBudget, '');
    if (!c) {
      poser(ipaneBudget, html`<p><span class="status-pill down">Hors service</span></p>`);
      if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
      return;
    }
    ipaneBudget.appendChild(levelSwitch(() => renderBudget(l)));
    const thr = coreThreshold();
    const box = document.createElement('div');
    poser(box, [
      html`<p><span class="status-pill ${st.up ? st.status : st.standby ? 'warn' : 'down'}">${st.up ? (st.status === 'optimal' ? 'Bonne couverture' : 'Couverture faible') : st.standby ? 'En veille' : 'Pas de service'}</span> <span class="small-muted">${c.nr ? 'Cellule 5G NR à antenne active' : 'Cellule 4G'} ${(c.band.label)} · ${(st.bts.name)}</span></p>`,
      accessVerdictHtml(st.access),
      html`<div class="kpi-grid">`,
      kpi('Distance à la BTS', fmt(distKm(st.term, st.bts), 1), 'km'),
      c.design ? kpi(`${c.nr ? 'SS-RSRP' : 'RSRP terrestre'} calculé / mesuré`, fmt(c.design.rsrp, 1) + ' / ' + fmt(c.rsrp, 1), 'dBm', c.rsrp >= -100 ? 'ok' : c.rsrp >= thr ? 'warn' : 'err', true) : kpi(c.nr ? 'SS-RSRP' : 'RSRP terrestre', fmt(c.rsrp, 1), 'dBm', c.rsrp >= -100 ? 'ok' : c.rsrp >= thr ? 'warn' : 'err'),
      kpi('Seuil de bascule', fmt(thr, 0), 'dBm'),
      kpi('Rayon de couverture', fmt(c.radiusKm, 1), 'km'),
      kpi('SNR', fmt(c.snr, 1), 'dB'),
      kpi('Débit de la cellule ↓', rateTxt(c.rate.kbps), ''),
      c.nr ? [kpi('Gain du faisceau de trafic / SSB', fmt(c.gains.traficDbi, 1) + ' / ' + fmt(c.gains.ssbDbi, 1), 'dBi'), kpi('Couches', c.rate.couches, '')] : '',
      c.mu ? [kpi('Précodage', c.mu.mode === 'aucun' ? 'sans MU-MIMO' : c.mu.mode.toUpperCase(), ''), kpi('Terminaux du panneau / servis ensemble', `${c.mu.K} / ${c.mu.mode === 'aucun' ? 1 : c.mu.kg}`, ''), c.mu.mode === 'aucun' ? '' : kpi('SINR (MU-MIMO)', fmt(c.mu.sinrDb, 1), 'dB', c.mu.sinrDb >= 20 ? 'ok' : c.mu.sinrDb >= 5 ? 'warn' : 'err'), kpi('Débit seul / partagé', rateTxt(c.rateSeul.kbps) + ' / ' + rateTxt(c.rate.kbps), '', '', true)] : '',
      html`</div>`,
      c.mu && c.mu.autres.length ? html`<p class="small-muted">Servi en même temps que : ${joindre(c.mu.autres, ', ')}.</p>` : '',
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Cellule terrestre</div>${stepsHtml((c.design || c).steps.filter(levelVisible))}`);
    ipaneBudget.appendChild(g);
  }
  function renderFeederBudget(l, st) {
    const prof = st.sat ? d2dProfileOf(st.sat) : null;
    poser(ipaneBudget, [html`<p><span class="status-pill ${st.status}">${st.status === 'optimal' ? 'En service' : st.status === 'degraded' ? 'Dégradée (pluie)' : 'Coupée'}</span> <span class="small-muted">Liaison de connexion${st.band ? ' · bande ' + st.band.id : ''}</span></p>`,
      html`<div class="kpi-grid">${brut(kpi('C/N feeder', Number.isFinite(st.cnDb) ? fmt(st.cnDb, 1) : '—', 'dB', st.cnDb >= 10 ? 'ok' : st.cnDb >= 3 ? 'warn' : 'err') +
      kpi('Atténuation pluie', Number.isFinite(st.rainDb) ? fmt(st.rainDb, 1) : '—', 'dB') +
      kpi('Charge utile', prof ? (prof.payload === 'transparent' ? 'transparente' : 'régénérative') : '—', ''))}</div>`,
      html`<p class="small-muted">${prof && prof.payload === 'transparent' ? 'Charge utile transparente : le bruit et la pluie du feeder s’ajoutent au bilan de chaque terminal.' : 'Charge utile régénérative : la station de base est à bord ; le feeder ne transporte que le trafic vers le cœur.'} Cochez « Subit la pluie locale » sur la station sol pour étudier un orage.</p>`]);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  /** Courbe d'un passage : Doppler (kHz) et élévation (°) en fonction du temps. */
  function passChartSvg(pt) {
    const W = 360;
    const H = 200;
    const m = { l: 36, r: 34, t: 12, b: 26 };
    if (!pt.points.length) return '';
    const T = pt.durationS || 1;
    const dmax = Math.max(5, Math.ceil(Math.max(...pt.points.map((p) => Math.abs(p.dopplerKHz))) / 10) * 10);
    const X = (t) => m.l + (t / T) * (W - m.l - m.r);
    const Yd = (v) => m.t + ((dmax - v) / (2 * dmax)) * (H - m.t - m.b);
    const Ye = (e) => H - m.b - (e / 90) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Doppler et élévation pendant un passage">`;
    for (const v of [-dmax, -dmax / 2, 0, dmax / 2, dmax]) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Yd(v)}" y2="${Yd(v)}"/><text x="${m.l - 4}" y="${Yd(v) + 3}" text-anchor="end" style="fill:#a3e635;font-size:9px">${fmt(v, 0)}</text>`;
    for (const e of [0, 30, 60, 90]) s += `<text x="${W - m.r + 4}" y="${Ye(e) + 3}" style="fill:#22d3ee;font-size:9px">${e}°</text>`;
    const path = (fn) => pt.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${fn(p).toFixed(1)}`).join(' ');
    s += `<path d="${path((p) => Ye(p.el))}" fill="none" stroke="#22d3ee" stroke-width="1.6"/>`;
    s += `<path d="${path((p) => Yd(p.dopplerKHz))}" fill="none" stroke="#a3e635" stroke-width="2"/>`;
    const tick = niceStep(T / 60 / 5);
    for (let mn = 0; mn * 60 <= T + 1e-6; mn += tick) s += `<text x="${X(mn * 60)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(mn, mn % 1 ? 1 : 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">temps depuis le lever (min)</text></svg>`;
    return s;
  }
  /** RSRP terrestre et satellite en fonction de la distance à la BTS : où le terminal bascule. */
  function cellChartSvg(term, bts, satRsrp, thr) {
    const W = 360;
    const H = 200;
    const m = { l: 40, r: 12, t: 12, b: 26 };
    const bp = bts.props;
    const tp = d2dTermParams(term, { tech: 'LTE' });
    const dNow = distKm(term, bts);
    const actif = !!MOT.antenneActive(bts);
    const dMaxKm = actif ? Math.max(2, Math.ceil(dNow * 2)) : Math.max(10, Math.ceil(Math.max(dNow * 1.4, 30) / 10) * 10);
    const pts = [];
    const nPts = actif ? 40 : 80;
    for (let i = 1; i <= nPts; i++) {
      const d = (dMaxKm * i) / nPts;
      pts.push({ d, r: actif ? MOT.celluleDe(bts, term, { dKm: d, sansRayon: true }).rsrp : D2.terrestrialCell({ band: bp.cellBand, txDbm: num(bp.cellTxDbm, 46), gainDbi: num(bp.cellGainDbi, 17), hbM: num(bp.cellHeightM, 30), channelMHz: num(bp.cellChannelMHz, 10), terrain: bp.terrain, dKm: d, terminal: tp.terminal, environment: tp.environment }).rsrp });
    }
    const yMax = -60;
    const yMin = -140;
    const X = (d) => m.l + (d / dMaxKm) * (W - m.l - m.r);
    const Y = (v) => m.t + ((yMax - U.clamp(v, yMin, yMax)) / (yMax - yMin)) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="RSRP terrestre et satellite selon la distance">`;
    for (let v = yMin; v <= yMax; v += 20) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 4}" y="${Y(v) + 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">${v}</text>`;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(thr)}" y2="${Y(thr)}" stroke="#ef4444" stroke-dasharray="4 3"/><text x="${W - m.r}" y="${Y(thr) - 3}" text-anchor="end" style="fill:#ef4444;font-size:9px">seuil de bascule ${thr} dBm</text>`;
    if (Number.isFinite(satRsrp)) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(satRsrp)}" y2="${Y(satRsrp)}" stroke="#a3e635" stroke-width="1.6"/><text x="${m.l + 4}" y="${Y(satRsrp) - 3}" style="fill:#a3e635;font-size:9px">satellite ${fmt(satRsrp, 0)} dBm</text>`;
    s += `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.d).toFixed(1)} ${Y(p.r).toFixed(1)}`).join(' ')}" fill="none" stroke="#22d3ee" stroke-width="2"/>`;
    s += `<line x1="${X(dNow)}" x2="${X(dNow)}" y1="${m.t}" y2="${H - m.b}" stroke="#e2e8f0" stroke-dasharray="2 3"/><text x="${X(dNow)}" y="${m.t + 8}" text-anchor="middle" style="fill:#e2e8f0;font-size:9px">${esc(term.name)}</text>`;
    for (let k = 0; k <= 5; k++) s += `<text x="${X((dMaxKm * k) / 5)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt((dMaxKm * k) / 5, 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">distance à la BTS (km)</text></svg>`;
    return s;
  }
  function renderD2dAnalyzers(l, st) {
    const host = ipaneProfile;
    poser(host, '');
    host.appendChild(levelSwitch(() => renderProfile(l)));
    const div = document.createElement('div');
    const hh = [];
    if (l.medium === 'cell') {
      const satL = radioLinksOf(st.term).find((x) => x.medium === 'd2d' && x.state && x.state.result);
      const satRsrp = satL ? satL.state.result.dl.rsrpDbm : null;
      hh.push(html`<div class="calc-group-title">Couverture terrestre et bascule vers le satellite</div><div class="chart-box">${brut(cellChartSvg(st.term, st.bts, satRsrp, coreThreshold()))}</div>`);
      hh.push(html`<div class="chart-legend"><span><i style="background:#22d3ee"></i>RSRP de la cellule terrestre</span><span><i style="background:#a3e635"></i>RSRP de la cellule satellite</span><span><i style="border-top:2px dashed #ef4444;height:0"></i>Seuil de bascule</span></div>`);
      hh.push(html`<p class="small-muted">Le terminal reste sur la cellule terrestre tant que son RSRP dépasse le seuil ; au-delà du rayon de couverture (${fmt(st.cell.rsrp >= -999 ? st.cell.radiusKm : 0, 1)} km), il bascule sur le satellite.</p>`);
      poser(div, hh);
      host.appendChild(div);
      return;
    }
    const r = st.result;
    const prof = r.profile;
    if (prof.orbit !== 'GEO') {
      const pt = D2.passTimeline(prof.id, { band: r.band.id, maxElevationDeg: d2dMoving(st.sat) ? num(st.sat.props.passMaxElevDeg, 80) : Math.max(r.geometry.elevation, prof.minElevationDeg + 1), stepS: 5 });
      hh.push(html`<div class="calc-group-title">Passage d’un satellite : Doppler et élévation</div><div class="chart-box">${brut(passChartSvg(pt))}</div>`);
      hh.push(html`<div class="chart-legend"><span><i style="background:#a3e635"></i>Doppler montant (kHz)</span><span><i style="background:#22d3ee"></i>Élévation (°)</span></div>`);
      hh.push(html`<p class="small-muted">Passage de ${fmt(pt.durationS / 60, 1)} min au-dessus de ${pt.minEl}° : le Doppler passe de +${fmt(Math.abs(pt.points[0].dopplerKHz), 1)} à −${fmt(Math.abs(pt.points[pt.points.length - 1].dopplerKHz), 1)} kHz (courbe en S), le plus vite au point culminant.</p>`);
    } else hh.push(html`<div class="verdict ok">Satellite géostationnaire : élévation ${fmt(r.geometry.elevation, 1)}°, Doppler négligeable, mais ${fmt(r.timing.rttAppMs, 0)} ms d’aller-retour.</div>`);
    const cov = st.coverage;
    hh.push(html`<div class="calc-group-title">Couverture et constellation</div><div class="kpi-grid">${kpi('Rayon couvert par un satellite', fmt(cov.radiusKm, 0), 'km')}${kpi('Satellites pour un service continu', cov.nContinuous, '')}${kpi('Disponibilité', fmt(cov.availability * 100, 0), '%', cov.availability >= 1 ? 'ok' : 'warn')}${cov.availability < 1 ? kpi('Attente moyenne', fmt(cov.meanGapMin, 0), 'min', 'warn') : ''}</div>${stepsHtml(cov.steps.filter(levelVisible))}`);
    const load = D2.beamLoad({ beamDiameterKm: Math.min(prof.beamDiameterKm, r.sat.footprintKm), densityPerKm2: 50, penetrationPct: 2, activityPct: 5, capacityKbps: r.dl.rate.kbps });
    hh.push(html`<div class="calc-group-title">Partage du faisceau (zone rurale, 50 hab./km², 2 % d’abonnés satellite, 5 % actifs)</div>${stepsHtml(load.steps.filter(levelVisible))}`);
    if (st.term.type === 'iotDevice') {
      const tp = st.term.props;
      const bat = D2.iotBattery({ capacityMAh: num(tp.capacityMAh, 5000), reportsPerDay: num(tp.reportsPerDay, 24), payloadBytes: num(tp.payloadBytes, 50), ulKbps: Math.max(0.01, r.ul.rate.kbps || r.ul.best.kbps || 0.01), repetitions: r.ul.rate.reps || 1, gnssFixS: num(tp.gnssFixS, 5), rai: tp.rai !== false });
      hh.push(html`<div class="calc-group-title">Autonomie du capteur IoT</div><div class="kpi-grid">${kpi('Autonomie', fmt(bat.years, 1), 'ans', bat.years >= 10 ? 'ok' : bat.years >= 3 ? 'warn' : 'err')}${kpi('Courant moyen', fmt(bat.iAvgUa, 0), 'µA')}${kpi('Émission d’un message', fmt(bat.txS, 2), 's')}</div>${stepsHtml(bat.steps.filter(levelVisible))}`);
      if (prof.storeForward && cov.availability < 1) hh.push(html`<div class="verdict warn">Stockage et retransmission : un message attend en moyenne ${fmt(cov.storeForwardMin, 0)} min avant d’arriver au serveur.</div>`);
    }
    poser(div, hh);
    host.appendChild(div);
  }

  /* --- Profil de terrain & Fresnel / pointage VSAT --- */
  /** Verdict du dégagement de Fresnel d'un profil (RP.buildProfile) : [classe, texte]. */
  function profilVerdict(pr) {
    const verdicts = {
      clear100: ['ok', `1ère zone de Fresnel dégagée à 100 % (minimum ${fmt(pr.minRatio * 100, 0)} %). Visibilité directe parfaite.`],
      clear60: ['ok', `Dégagement minimum ${fmt(pr.minRatio * 100, 0)} % de F1 : critère des 60 % respecté. Pour 100 % : surélever les deux antennes de ${fmt(pr.requiredRaise100M, 1)} m.`],
      partial: ['warn', `Dégagement minimum ${fmt(pr.minRatio * 100, 0)} % de F1 (< 60 %) : perte de diffraction ${fmt(pr.diffractionLossDb, 1)} dB. Surélever les antennes de ${fmt(pr.requiredRaise60M, 1)} m (60 %) ou ${fmt(pr.requiredRaise100M, 1)} m (100 %).`],
      blocked: ['err', `Visibilité directe OBSTRUÉE${pr.worst && pr.worst.obstacleName ? ' par « ' + pr.worst.obstacleName + ' »' : ''} : perte de diffraction ${fmt(pr.diffractionLossDb, 1)} dB. Surélever les antennes de ${fmt(pr.requiredRaise60M, 1)} m (60 %) ou ${fmt(pr.requiredRaise100M, 1)} m (100 %).`],
    };
    return verdicts[pr.verdict];
  }
  function renderProfile(l) {
    if (!l || !l.state) {
      poser(ipaneProfile, html`<div class="empty-state"><p>Sélectionnez une liaison FH ou BLR pour afficher le profil de terrain et la 1ère zone de Fresnel, ou une liaison VSAT pour l’aide au pointage.</p></div>`);
      return;
    }
    const st = l.state;
    if ((st.kind === 'd2d' && st.result) || (st.kind === 'cell' && st.cell)) return renderD2dAnalyzers(l, st);
    if ((st.kind === 'fh' || st.kind === 'blr') && st.profile) {
      const pr = st.profile;
      const a = st.kind === 'fh' ? st.ends.A.node : st.bts;
      const b = st.kind === 'fh' ? st.ends.B.node : st.cpe;
      const nA = siteOf(a) ? siteOf(a).name : a.name;
      const nB = siteOf(b) ? siteOf(b).name : b.name;
      const v = profilVerdict(pr);
      const relief = pr.relief
        ? html`<div class="small-muted" id="profil-relief">Relief réel : ${pr.relief.points} points (${(pr.relief.source)}) · diffraction UIT-R P.526, méthode delta-Bullington sur tout le profil.</div>`
        : M.reliefReel()
          ? html`<div class="small-muted" id="profil-relief">Relief réel demandé, mais des altitudes manquent sur ce bond : relief dessiné utilisé (voir le bilan).</div>`
          : '';
      const geo = M.geodesiqueEntre(a, b);
      const geodTxt = geo ? html`<div class="small-muted" id="profil-geodesique">Distance géodésique (WGS 84) : ${fmt(geo.km, 3)} km · azimut ${(nA)} → ${(nB)} : ${fmt(geo.azimutDeg, 2)}° ; ${(nB)} → ${(nA)} : ${fmt(geo.azimutRetourDeg, 2)}°</div>` : '';
      const topHtml = [
        geodTxt,
        relief,
        html`<div class="chart-box">${brut(profileChartSvg(pr, nA, nB))}</div>`,
        html`<div class="chart-legend"><span><i style="background:rgba(146,113,62,.7)"></i>Sol + courbure (k = 4/3)</span><span><svg width="16" height="10" style="vertical-align:middle;margin-right:4px"><use href="#art-relief" width="16" height="10"/></svg>Obstacle (relief, immeuble, forêt)</span><span><svg width="8" height="12" style="vertical-align:middle;margin-right:4px;color:#fbbf24"><use href="#art-pylone" width="8" height="12"/></svg>Pylône et antenne</span><span><i style="background:rgba(34,211,238,.25);border:1px solid #22d3ee"></i>1ère zone de Fresnel</span><span><i style="border-top:2px dashed #e2e8f0;height:0"></i>Ligne de visée</span></div>`,
      ];
      const bottomHtml = [
        html`<div class="verdict ${v[0]}">${(v[1])}</div>`,
        html`<div class="kpi-grid">`,
        kpi('Hauteur antenne A', fmt(pr.hA - pr.points[0].ground, 0), 'm'),
        kpi('Hauteur antenne B', fmt(pr.hB - pr.points[pr.points.length - 1].ground, 0), 'm'),
        kpi('Rayon F1 (milieu)', fmt(RP.fresnelRadiusM(pr.distanceKm / 2, pr.distanceKm / 2, pr.fGHz), 1), 'm'),
        kpi('Renflement (milieu)', fmt(RP.earthBulgeM(pr.distanceKm / 2, pr.distanceKm / 2), 1), 'm'),
        html`</div>`,
        html`<div class="calc-group-title">${pr.relief ? 'Calcul sur le relief réel' : 'Calcul au point critique'}</div>${stepsHtml(pr.steps)}`,
      ];
      mountProfilePane(l, [a, b], topHtml, bottomHtml);
      return;
    }
    if (st.kind === 'vsat' && st.role === 'remote' && st.result) {
      const r = st.result;
      if (r.remoteGeometry.tracking && st.constellation) {
        poser(ipaneProfile, brut(constellationPaneHtml(st.sat, r)));
        return;
      }
      if (r.remoteGeometry.tracking) {
        poser(ipaneProfile, html`<div class="verdict ok">Satellite ${(r.orbit.id)} défilant : l’antenne (motorisée ou plate à balayage électronique) poursuit automatiquement le satellite. Élévation de passage : ${fmt(r.remoteGeometry.elevation, 0)}°, distance ${fmt(r.remoteGeometry.slantRangeKm, 0)} km, période orbitale ${periodTxt(r.periodMin)}.</div>${stepsHtml(r.remoteGeometry.steps)}`);
        return;
      }
      const ideal = st.ideal;
      const ant = st.chain.ant;
      const set = ant.props.autoPoint === false ? { az: num(ant.props.azimuthDeg), el: num(ant.props.elevationDeg), skew: num(ant.props.skewDeg) } : { az: ideal.azimuth, el: ideal.elevation, skew: ideal.skew };
      poser(ipaneProfile, [
      html`<div class="pointing-box">${brut(compassSvg(ideal.azimuth, set.az))}${brut(elevationSvg(ideal.elevation, set.el))}</div>`,
      html`<div class="chart-legend"><span><i style="background:#22c55e"></i>Direction calculée</span><span><i style="background:#f59e0b"></i>Direction réglée</span></div>`,
      html`<table class="data-table"><thead><tr><th></th><th>Calculé</th><th>Réglé</th><th>Écart</th></tr></thead><tbody>`,
      html`<tr><td>Azimut</td><td class="num">${fmt(ideal.azimuth, 1)}°</td><td class="num">${fmt(set.az, 1)}°</td><td class="num">${fmt(st.errors.azErr, 1)}°</td></tr>`,
      html`<tr><td>Élévation</td><td class="num">${fmt(ideal.elevation, 1)}°</td><td class="num">${fmt(set.el, 1)}°</td><td class="num">${fmt(st.errors.elErr, 1)}°</td></tr>`,
      html`<tr><td>Skew</td><td class="num">${fmt(ideal.skew, 1)}°</td><td class="num">${fmt(set.skew, 1)}°</td><td class="num">${fmt(st.errors.skewErr, 1)}°</td></tr>`,
      html`</tbody></table>`,
      html`<p class="small-muted">Station : ${(geoTxt(st.geo))} · Satellite : ${fmt(num(st.sat.props.lonDeg), 1)}° E. Pertes de pointage : ${fmt(r.pointing.lossUpDb, 1)} dB (montant), ${fmt(r.pointing.lossDownDb, 1)} dB (descendant), ${fmt(r.pointing.skewLossDb, 1)} dB (skew).</p>`,
      html`<div class="calc-group-title">Calcul du pointage</div>${stepsHtml(ideal.steps)}`,
    ]);
      return;
    }
    poser(ipaneProfile, html`<div class="empty-state"><p>Pas de profil disponible pour cette liaison.</p></div>`);
  }

  /** Monte l'onglet Profil : graphique, réglage direct des hauteurs, verdict et calculs. */
  function mountProfilePane(l, ends, topHtml, bottomHtml) {
    let top = $('#profile-top', ipaneProfile);
    if (ipaneProfile.dataset.link !== l.id || !top) {
      ipaneProfile.dataset.link = l.id;
      poser(ipaneProfile, html`<div id="profile-top"></div><div class="section height-ctrls"><div class="section-title">Ajuster les hauteurs</div><div id="profile-ctrls"></div></div><div id="profile-bottom"></div>`);
      top = $('#profile-top', ipaneProfile);
    }
    poser(top, topHtml);
    poser($('#profile-bottom', ipaneProfile), bottomHtml);
    if (!S.heightDrag) buildHeightControls($('#profile-ctrls', ipaneProfile), l, ends);
  }

  /** Curseurs de hauteur (pylône, mât ou antenne) pour chaque extrémité du bond. */
  function buildHeightControls(host, l, ends) {
    poser(host, '');
    const seen = new Set();
    for (const n of ends) {
      const site = siteOf(n);
      const tower = !!site && site.type === 'tower';
      const target = tower ? site : n;
      if (seen.has(target.id)) continue;
      seen.add(target.id);
      const min = tower ? TOWER_MIN_M : 1;
      const max = tower ? TOWER_MAX_M : mountMaxHeight(n);
      const cur = tower ? num(site.props.heightM, 40) : Math.min(num(n.props.heightM, 10), max);
      const label = tower ? `Pylône « ${site.name} »` : site ? `Mât de « ${n.name} » (toit de ${site.name})` : `Hauteur de « ${n.name} »`;
      const row = document.createElement('div');
      row.className = 'field';
      poser(row, html`<label>${(label)}</label><div class="inline"><input type="range" min="${min}" max="${max}" step="1" value="${cur}"><input type="number" class="range-num" min="${min}" max="${max}" step="1" value="${cur}"><span class="unit">m</span></div>`);
      const [r, nb] = row.querySelectorAll('input');
      const apply = (val, commit) => {
        const v = U.clamp(Math.round(num(val, cur)), min, max);
        if (!S.heightDrag) pushHistory();
        S.heightDrag = !commit;
        if (tower) setTowerHeight(site, v);
        else n.props.heightM = v;
        r.value = v;
        nb.value = v;
        if (commit) changer('reglage', { keepInspector: true });
        else {
          // Calcul direct : aperçu pendant le geste (profil et bilan seuls) ; le relâchement annonce « reglage »
          computeAll();
          render();
          renderProfile(l);
          renderBudget(l);
          updateStatusBar();
        }
      };
      r.addEventListener('input', () => apply(r.value, false));
      r.addEventListener('change', () => apply(r.value, true));
      nb.addEventListener('change', () => apply(nb.value, true));
      host.appendChild(row);
    }
    const tip = document.createElement('div');
    tip.className = 'small-muted';
    tip.textContent = 'Faites glisser un curseur ou saisissez une valeur : le profil, le dégagement de Fresnel et le bilan se mettent à jour en direct. Les antennes fixées au sommet d’un pylône suivent sa hauteur.';
    host.appendChild(tip);
  }

  /** Volet « Profil » d'une liaison LEO/MEO défilante : graphique élévation / RTT dans le temps. */
  function constellationPaneHtml(sat, r) {
    const orbit = r.orbit;
    const c0 = constellationOf(sat, S.sim.t);
    const win = Math.min(Math.max(3.2 * c0.spacingMin * 60, 900), 4 * 3600);
    const t0 = S.sim.t - win * 0.2;
    const n = 260;
    const W = 360;
    const H = 210;
    const m = { l: 34, r: 36, t: 14, b: 26 };
    const samples = [];
    let rttMax = 0;
    for (let i = 0; i <= n; i++) {
      const t = t0 + (win * i) / n;
      const c = constellationOf(sat, t);
      const rtt = c.serving ? (4 * c.serving.slantKm) / C_KM_MS + orbit.processingMs : null;
      if (rtt) rttMax = Math.max(rttMax, rtt);
      samples.push({ t, el: c.serving ? c.serving.el : null, idx: c.serving ? c.serving.index : 0, rtt });
    }
    rttMax = Math.ceil((rttMax * 1.15) / 10) * 10 || 50;
    const X = (t) => m.l + ((t - t0) / win) * (W - m.l - m.r);
    const Yel = (e) => H - m.b - (e / 90) * (H - m.t - m.b);
    const Yr = (v) => H - m.b - (v / rttMax) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Élévation et latence dans le temps">`;
    for (let e = 0; e <= 90; e += 30) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Yel(e)}" y2="${Yel(e)}"/><text x="${m.l - 4}" y="${Yel(e) + 3}" text-anchor="end" style="fill:#22d3ee;font-size:9px">${e}°</text>`;
    for (let k = 0; k <= 4; k++) {
      const v = (rttMax * k) / 4;
      s += `<text x="${W - m.r + 4}" y="${Yr(v) + 3}" style="fill:#f59e0b;font-size:9px">${Math.round(v)}</text>`;
    }
    // Trous de couverture et handovers
    let gapStart = null;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      if (!p.idx && gapStart === null) gapStart = p.t;
      if ((p.idx || i === samples.length - 1) && gapStart !== null) {
        s += `<rect x="${X(gapStart)}" y="${m.t}" width="${Math.max(1, X(p.t) - X(gapStart))}" height="${H - m.t - m.b}" fill="rgba(239,68,68,.22)"/>`;
        gapStart = null;
      }
      if (i && p.idx && samples[i - 1].idx && p.idx !== samples[i - 1].idx) s += `<line x1="${X(p.t)}" x2="${X(p.t)}" y1="${m.t}" y2="${H - m.b}" stroke="#a78bfa" stroke-dasharray="3 3"/>`;
    }
    const path = (key, Y) => {
      let d = '';
      let pen = false;
      for (const p of samples) {
        if (p[key] === null) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p[key]).toFixed(1)} `;
        pen = true;
      }
      return d;
    };
    s += `<path d="${path('el', Yel)}" fill="none" stroke="#22d3ee" stroke-width="1.8"/><path d="${path('rtt', Yr)}" fill="none" stroke="#f59e0b" stroke-width="1.4"/>`;
    s += `<line x1="${X(S.sim.t)}" x2="${X(S.sim.t)}" y1="${m.t - 4}" y2="${H - m.b}" stroke="#e2e8f0" stroke-width="1.2"/><text x="${X(S.sim.t)}" y="${m.t - 5}" text-anchor="middle" style="fill:#e2e8f0;font-size:9px">maintenant</text>`;
    const tick = niceStep(win / 60 / 5);
    for (let mn = Math.ceil(t0 / 60 / tick) * tick; mn * 60 <= t0 + win; mn += tick) s += `<text x="${X(mn * 60)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(mn, 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">temps de simulation (min)</text></svg>`;
    // Prochain handover
    let next = null;
    const stepT = Math.max(1, c0.spacingMin * 60 / 400);
    for (let t = S.sim.t + stepT; t < S.sim.t + c0.spacingMin * 60 * 2; t += stepT) {
      const c = constellationOf(sat, t);
      const idx = c.serving ? c.serving.index : 0;
      if (idx !== (c0.serving ? c0.serving.index : 0)) {
        next = { t, idx };
        break;
      }
    }
    const h = S.suivi.hist[sat.id];
    return `<div class="chart-box">${s}</div>
      <div class="chart-legend"><span><i style="background:#22d3ee"></i>Élévation du satellite servant</span><span><i style="background:#f59e0b"></i>RTT (ms)</span><span><i style="border-top:2px dashed #a78bfa;height:0"></i>Handover</span><span><i style="background:rgba(239,68,68,.35)"></i>Trou de couverture</span></div>
      <div class="verdict ${c0.serving ? 'ok' : 'err'}">${
        c0.serving
          ? `T+${clockTxt(S.sim.t)} : satellite n° ${c0.serving.index} sur ${c0.satsPerPlane}, élévation ${fmt(c0.serving.el, 1)}°, distance ${fmt(c0.serving.slantKm, 0)} km, RTT ${fmt(r.latency.rttMs, 1)} ms.`
          : `T+${clockTxt(S.sim.t)} : aucun satellite visible, trou de couverture.`
      } ${next ? (next.idx ? `Prochain handover (satellite n° ${next.idx}) dans ${fmt((next.t - S.sim.t) / 60, 1)} min.` : `Trou de couverture dans ${fmt((next.t - S.sim.t) / 60, 1)} min.`) : ''}</div>
      <div class="kpi-grid">
        ${kpi('Période orbitale', fmt(c0.periodMin, 1), 'min')}
        ${kpi('Écart entre satellites', fmt(c0.spacingMin, 1), 'min')}
        ${kpi('Durée de visibilité', fmt(c0.passDurationMin, 1), 'min', c0.passDurationMin < c0.spacingMin ? 'err' : 'ok')}
        ${kpi('Vitesse orbitale', fmt(c0.speedKmS, 2), 'km/s')}
        ${kpi('Handovers / trous', (h ? h.handovers : 0) + ' / ' + (h ? h.gaps : 0), '')}
        ${kpi('RTT min → max', h && Number.isFinite(h.rttMin) ? fmt(h.rttMin, 1) + ' → ' + fmt(h.rttMax, 1) : '—', 'ms')}
      </div>
      <p class="small-muted">Lancez l’horloge (▶ dans la barre d’outils du canevas) pour faire défiler les satellites. Couverture continue si la durée de visibilité (${fmt(c0.passDurationMin, 1)} min) dépasse l’écart entre deux satellites (${fmt(c0.spacingMin, 1)} min).</p>
      <div class="calc-group-title">Géométrie et Doppler</div>${stepsHtml(r.remoteGeometry.steps)}`;
  }

  function profileChartSvg(pr, nameA, nameB) {
    const W = 360;
    const H = 220;
    const m = { l: 40, r: 10, t: 14, b: 28 };
    const pts = pr.points;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (const p of pts) {
      ymin = Math.min(ymin, p.baseGround);
      ymax = Math.max(ymax, p.los + p.r1, p.terrain);
    }
    ymin = Math.floor((ymin - 10) / 10) * 10;
    ymax = Math.ceil((ymax + 10) / 10) * 10;
    const X = (x) => m.l + (x / pr.distanceKm) * (W - m.l - m.r);
    const Y = (y) => H - m.b - ((y - ymin) / (ymax - ymin)) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Profil de terrain et zone de Fresnel">`;
    // Graduations
    const ystep = niceStep((ymax - ymin) / 5);
    for (let y = Math.ceil(ymin / ystep) * ystep; y <= ymax; y += ystep) {
      s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Y(y)}" y2="${Y(y)}"/><text class="chart-axis" x="${m.l - 4}" y="${Y(y) + 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">${Math.round(y)}</text>`;
    }
    const xstep = niceStep(pr.distanceKm / 5);
    for (let x = 0; x <= pr.distanceKm + 1e-9; x += xstep) {
      s += `<line class="chart-gridline" x1="${X(x)}" x2="${X(x)}" y1="${m.t}" y2="${H - m.b}"/><text x="${X(x)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(x, xstep < 1 ? 1 : 0)}</text>`;
    }
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">distance (km)</text><text x="4" y="${m.t - 3}" style="fill:#7587a8;font-size:9px">altitude (m)</text>`;
    // Fresnel
    const up = pts.map((p) => `${X(p.x)},${Y(p.los + p.r1)}`);
    const lo = pts.map((p) => `${X(p.x)},${Y(p.los - p.r1)}`).reverse();
    const blockedCls = pr.verdict === 'blocked' || pr.verdict === 'partial' ? ' blocked' : '';
    s += `<polygon class="chart-fresnel${blockedCls}" points="${up.concat(lo).join(' ')}"/>`;
    s += `<polyline class="chart-fresnel60" points="${pts.map((p) => `${X(p.x)},${Y(p.los - 0.6 * p.r1)}`).join(' ')}"/>`;
    // Terrain (sol + renflement)
    const terr = pts.map((p) => `${X(p.x)},${Y(p.terrain)}`);
    s += `<polygon class="chart-terrain" points="${X(0)},${Y(ymin)} ${terr.join(' ')} ${X(pr.distanceKm)},${Y(ymin)}"/>`;
    // Obstacles dessinés à l'échelle selon leur nature (relief, immeuble, forêt)
    const segs = [];
    let curSeg = null;
    for (const p of pts) {
      if (p.obstacle > 0.5) {
        if (!curSeg || curSeg.name !== p.obstacleName) {
          curSeg = { name: p.obstacleName, type: p.obstacleType, x0: p.x, x1: p.x, top: p.terrain, base: p.terrain - p.obstacle };
          segs.push(curSeg);
        }
        curSeg.x1 = p.x;
        curSeg.top = Math.max(curSeg.top, p.terrain);
        curSeg.base = Math.min(curSeg.base, p.terrain - p.obstacle);
      } else curSeg = null;
    }
    const artOf = { hill: 'art-relief', building: 'art-immeuble', forest: 'art-arbre' };
    for (const g of segs) {
      const x0 = X(g.x0);
      const w = Math.max(6, X(g.x1) - x0);
      const yTop = Y(g.top);
      const hgt = Math.max(4, Y(g.base) - yTop);
      s += `<use href="#${artOf[g.type] || 'art-relief'}" x="${x0}" y="${yTop}" width="${w}" height="${hgt}" opacity="0.95"><title>${esc(g.name || 'Obstacle')}</title></use>`;
    }
    s += `<polyline class="chart-bulge" points="${pts.map((p) => `${X(p.x)},${Y(p.baseGround + p.bulge)}`).join(' ')}"/>`;
    // Pylônes & visée
    const g0 = pts[0].ground;
    const g1 = pts[pts.length - 1].ground;
    const tower = (xk, g, h, mirror) => {
      const xc = X(xk);
      const top = Y(h) - 4;
      const bot = Y(g);
      const ant = `<use href="#art-antenne" x="${mirror ? -(xc + 1) : xc - 1}" y="${Y(h) - 7}" width="16" height="14" ${mirror ? 'transform="scale(-1,1)"' : ''} style="color:#22d3ee"/>`;
      return `<use href="#art-pylone" x="${xc - 6}" y="${top}" width="12" height="${Math.max(6, bot - top)}" style="color:#fbbf24"/>${ant}`;
    };
    s += tower(0, g0, pr.hA, false) + tower(pr.distanceKm, g1, pr.hB, true);
    s += `<line class="chart-los" x1="${X(0)}" y1="${Y(pr.hA)}" x2="${X(pr.distanceKm)}" y2="${Y(pr.hB)}"/>`;

    if (pr.worst) s += `<circle class="chart-worst" cx="${X(pr.worst.x)}" cy="${Y(pr.worst.terrain)}" r="3.5"/><text x="${X(pr.worst.x)}" y="${Y(pr.worst.terrain) - 7}" text-anchor="middle" style="fill:#fca5a5;font-size:9px;font-weight:700">${fmt(pr.worst.ratio * 100, 0)} % F1</text>`;
    s += `<text x="${X(0) + 4}" y="${m.t + 9}" style="fill:#a9b8d3;font-size:10px">${esc(nameA)}</text><text x="${X(pr.distanceKm) - 4}" y="${m.t + 9}" text-anchor="end" style="fill:#a9b8d3;font-size:10px">${esc(nameB)}</text>`;
    s += '</svg>';
    return s;
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
    const n = raw / p;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
  }
  function compassSvg(target, actual) {
    const c = 80;
    const r = 62;
    let s = `<svg viewBox="0 0 160 170" xmlns="${SVGNS}"><text x="80" y="164" text-anchor="middle" style="fill:#a9b8d3;font-size:10px">Azimut</text><circle class="compass-ring" cx="${c}" cy="${c}" r="${r}"/>`;
    for (let a = 0; a < 360; a += 15) {
      const p1 = polar(r, a);
      const p2 = polar(a % 90 === 0 ? r - 9 : r - 4, a);
      s += `<line class="compass-tick" x1="${c + p1.x}" y1="${c + p1.y}" x2="${c + p2.x}" y2="${c + p2.y}"/>`;
    }
    for (const [t, a] of [
      ['N', 0],
      ['E', 90],
      ['S', 180],
      ['O', 270],
    ]) {
      const p = polar(r - 18, a);
      s += `<text class="compass-text" x="${c + p.x}" y="${c + p.y}">${t}</text>`;
    }
    const pt = polar(r - 4, target);
    const pa = polar(r - 12, actual);
    s += `<line class="compass-target" x1="${c}" y1="${c}" x2="${c + pt.x}" y2="${c + pt.y}"/><line class="compass-actual" x1="${c}" y1="${c}" x2="${c + pa.x}" y2="${c + pa.y}"/><circle cx="${c}" cy="${c}" r="3" fill="#a9b8d3"/></svg>`;
    return s;
  }
  function elevationSvg(target, actual) {
    const ox = 20;
    const oy = 140;
    const r = 118;
    let s = `<svg viewBox="0 0 160 170" xmlns="${SVGNS}"><text x="80" y="164" text-anchor="middle" style="fill:#a9b8d3;font-size:10px">Élévation</text><path class="compass-ring" d="M${ox + r} ${oy} A${r} ${r} 0 0 0 ${ox} ${oy - r}"/><line class="compass-tick" x1="${ox}" y1="${oy}" x2="${ox + r}" y2="${oy}"/><line class="compass-tick" x1="${ox}" y1="${oy}" x2="${ox}" y2="${oy - r}"/>`;
    for (let a = 0; a <= 90; a += 15) {
      const x1 = ox + r * Math.cos(U.deg2rad(a));
      const y1 = oy - r * Math.sin(U.deg2rad(a));
      const x2 = ox + (r - 7) * Math.cos(U.deg2rad(a));
      const y2 = oy - (r - 7) * Math.sin(U.deg2rad(a));
      s += `<line class="compass-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      if (a % 30 === 0) s += `<text class="compass-text" x="${ox + (r + 9) * Math.cos(U.deg2rad(a))}" y="${oy - (r + 9) * Math.sin(U.deg2rad(a))}">${a}°</text>`;
    }
    const line = (a, len, cls) => `<line class="${cls}" x1="${ox}" y1="${oy}" x2="${ox + len * Math.cos(U.deg2rad(a))}" y2="${oy - len * Math.sin(U.deg2rad(a))}"/>`;
    s += line(U.clamp(target, 0, 90), r - 4, 'compass-target') + line(U.clamp(actual, 0, 90), r - 14, 'compass-actual') + '</svg>';
    return s;
  }

  /* --- Vue réseau --- */
  function renderNetworkPane() {
    const an = S.analysis;
    if (!an) {
      poser(ipaneNetwork, '');
      return;
    }
    const h = [];
    if (an.warnings.length) {
      h.push(html`<ul class="issue-list">${an.warnings.map((w) => html`<li class="${w.level}">${w.text}</li>`)}</ul>`);
    }
    h.push(html`<div class="section-title">Flux de trafic</div>`);
    if (!an.flows.length) h.push(html`<p class="small-muted">Aucun flux. Utilisez l’outil Flux (F) : cliquez une source puis une destination.</p>`);
    else {
      h.push(html`<table class="data-table"><thead><tr><th>Flux</th><th>État</th><th>RTT</th><th>Débit</th></tr></thead><tbody>`);
      for (const f of an.flows) {
        h.push(html`<tr class="flow-row ${S.selectedFlow === f.id ? 'selected' : ''}" data-flow="${(f.id)}"><td>${(f.name)}</td><td><span class="status-pill ${f.status}">${{ ok: 'OK', congested: 'Saturé', down: 'Échec', storm: 'Tempête' }[f.status] || f.status}</span></td><td class="num">${f.path ? fmt(f.rttMs, f.rttMs < 10 ? 1 : 0) + ' ms' : '—'}</td><td class="num">${fmt(f.deliveredMbps, 1)}/${fmt(f.rateMbps, 1)}</td></tr>`);
      }
      h.push(html`</tbody></table>`);
    }
    if (S.selectedFlow) {
      const f = an.flows.find((x) => x.id === S.selectedFlow);
      if (f) h.push(flowDetailHtml(f));
    }
    h.push(html`<div class="section-title" style="margin-top:14px">Anneaux (ERPS G.8032)</div>`);
    if (!an.rings.length) h.push(html`<p class="small-muted">Aucun anneau Ethernet détecté (les anneaux de routeurs IP/MPLS sont protégés par le routage).</p>`);
    for (const r of an.rings) {
      const cls = r.state === 'idle' ? 'ok' : r.state === 'protection' ? 'warn' : r.state === 'loop' ? 'err' : '';
      h.push(html`<div class="ring-card"><div class="rc-title"><span>Anneau ${r.index}${r.rplAuto ? ' (RPL choisi automatiquement)' : ''}</span><span class="status-pill ${cls}">${{ idle: 'IDLE', protection: 'PROTECTION', loop: 'BOUCLE', open: 'OUVERT' }[r.state]}</span></div><div>${(r.stateLabel)}</div><div class="rc-path">${r.nodes.map((id) => (nodeName(id))).join(' → ')}</div></div>`);
    }
    // VLAN
    const vl = new Map();
    for (const n of S.topo.nodes) {
      if (!isEndpoint(n) || !S.engine) continue;
      const v = S.engine.endpointVlan(n.id);
      if (!vl.has(v)) vl.set(v, []);
      vl.get(v).push(n.name);
    }
    if (vl.size) {
      h.push(html`<div class="section-title" style="margin-top:14px">VLAN des terminaux</div>`);
      for (const [v, names] of [...vl.entries()].sort((a, b) => a[0] - b[0])) {
        h.push(html`<div style="margin-bottom:5px"><span class="vlan-chip" style="background:${vlanColor(v)}">${v ? 'VLAN ' + v : 'non tagué'}</span> <span class="small-muted">${joindre(names, ', ')}</span></div>`);
      }
    }
    // Charges
    const loads = Object.entries(an.linkLoads)
      .map(([id, ld]) => ({ l: linkById(id), ld }))
      .filter((x) => x.l)
      .sort((a, b) => b.ld.utilisation - a.ld.utilisation)
      .slice(0, 8);
    if (loads.length) {
      h.push(html`<div class="section-title" style="margin-top:14px">Liens les plus chargés</div>`);
      for (const { l, ld } of loads) {
        const pct = Math.min(100, ld.utilisation * 100);
        h.push(html`<div style="margin-bottom:6px"><div class="small-muted">${(linkName(l))} — ${fmt(ld.utilisation * 100, 0)} %</div><div class="gauge ${pct > 95 ? 'err' : pct > 75 ? 'warn' : ''}"><span style="width:${pct}%"></span></div></div>`);
      }
    }
    poser(ipaneNetwork, h);
    $$('.flow-row', ipaneNetwork).forEach((tr) =>
      tr.addEventListener('click', () => {
        S.selectedFlow = S.selectedFlow === tr.dataset.flow ? null : tr.dataset.flow;
        if (S.selectedFlow) stat('flowSelected');
        renderNetworkPane();
        render();
      })
    );
  }
  function flowDetailHtml(f) {
    const h = [html`<div class="flow-card"><b>${f.name}</b> · ${f.clsLabel} · ${fmt(f.rateMbps, 1)} Mbit/s`];
    if (!f.path) return joindre([h, html`<div class="verdict err" style="margin:6px 0 0">${f.reason}</div></div>`]);
    h.push(html`<div class="fc-path" style="margin:4px 0">${f.path.nodes.map((id) => nodeName(id)).join(' → ')}</div>`);
    if (f.reason) h.push(html`<div class="small-muted">${f.reason}</div>`);
    if (f.lsps.length) {
      h.push(html`<div class="calc-group-title">LSP MPLS</div><ul style="margin:0;padding-left:18px">`);
      for (const lsp of f.lsps) for (const o of lsp.ops) h.push(html`<li style="font-size:11.5px">${o.text}</li>`);
      h.push(html`</ul>`);
    }
    if (f.path.routedAt.length) {
      h.push(html`<div class="small-muted" style="margin-top:4px">Routage IP sur : ${f.path.routedAt.map((r) => nodeName(r.node) + (r.fromVlan !== r.toVlan ? ` (VLAN ${r.fromVlan || '—'} → ${r.toVlan || '—'})` : '')).join(', ')}</div>`);
    }
    h.push(html`<div class="calc-group-title">En-têtes sur chaque tronçon</div>`);
    for (const hd of f.headers) {
      h.push(html`<div class="hdr-seg">${nodeName(hd.from)} → ${nodeName(hd.to)}</div><div class="hdr-stack">${hd.stack.map((x) => html`<span class="${x.startsWith('802.1Q') ? 'h-vlan' : x.startsWith('MPLS') ? 'h-mpls' : x.startsWith('IP') ? 'h-ip' : ''}">${x}</span>`)}</div>`);
    }
    h.push(html`</div>`);
    return joindre(h);
  }


  /* ------------------------------------------------------------------
   * 8. CONSOLE, JOURNAL, FLUX, PING
   * ------------------------------------------------------------------ */
  function log(text, level = 'info') {
    const ul = $('#log-list');
    const li = document.createElement('li');
    const t = new Date();
    poser(li, html`<time>${t.toLocaleTimeString('fr-FR')}</time><span class="${level}">${(text)}</span>`);
    ul.appendChild(li);
    while (ul.children.length > 400) ul.removeChild(ul.firstChild);
    ul.parentElement.scrollTop = ul.parentElement.scrollHeight;
  }
  function toast(text, level = 'info') {
    const z = $('#toast-zone');
    const d = document.createElement('div');
    d.className = 'toast ' + level;
    d.textContent = text;
    z.appendChild(d);
    while (z.children.length > 4) z.removeChild(z.firstChild);
    setTimeout(() => d.classList.add('fade'), 3200);
    setTimeout(() => d.remove(), 3700);
  }
  function term(text, cls) {
    const pre = $('#terminal');
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.textContent = text + '\n';
    pre.appendChild(span);
    pre.parentElement.scrollTop = pre.parentElement.scrollHeight;
  }
  function showConsoleTab(name) {
    $$('.ctab').forEach((t) => t.classList.toggle('active', t.dataset.ctab === name));
    $$('.cpane').forEach((p) => p.classList.toggle('active', p.id === 'cpane-' + name));
    $('#console').classList.remove('collapsed');
  }
  function runPing(a, b) {
    // Calcul direct : premier calcul si le moteur n'existe pas encore (rien à redessiner)
    if (!S.engine) computeAll();
    showConsoleTab('term');
    const target = b.props.ip || b.name;
    term(`\nC:\\${a.name.replace(/\s+/g, '_')}> ping ${target}`, 't-cmd');
    const res = S.engine.ping(a.id, b.id, 4);
    res.lines.forEach((ln) => term(ln, !res.success && ln.startsWith('Diagnostic') ? 't-err' : ''));
    term(`\nC:\\${a.name.replace(/\s+/g, '_')}> tracert ${target}`, 't-cmd');
    const tr = S.engine.traceroute(a.id, b.id);
    tr.lines.forEach((ln) => term(ln));
    log(res.success ? `Ping ${a.name} → ${b.name} : succès (${fmt(res.rttMs, 0)} ms).` : `Ping ${a.name} → ${b.name} : échec — ${res.reason}`, res.success ? 'ok' : 'error');
    S.lastPing = { src: a.id, dst: b.id, success: res.success, rttMs: res.rttMs };
    journalAdd({ kind: 'ping', src: a.name, dst: b.name, success: res.success });
    evaluateLab();
  }

  function openFlowDialog(a, b, existing) {
    const f = existing || { name: `${a.name} → ${b.name}`, rateMbps: 10, cls: 'data' };
    openDialog(
      existing ? 'Modifier le flux' : 'Nouveau flux de trafic',
      `<div class="dialog-form">
        <p class="small-muted">De <b>${esc(a.name)}</b> (${esc(a.props.ip || '')}) vers <b>${esc(b.name)}</b> (${esc(b.props.ip || '')}).</p>
        <div class="field"><label>Nom</label><input type="text" id="fl-name" value="${esc(f.name)}"></div>
        <div class="field"><label>Débit demandé</label><div class="inline"><input type="number" id="fl-rate" min="0.01" max="100000" step="0.1" value="${f.rateMbps}"><span class="unit">Mbit/s</span></div></div>
        <div class="field"><label>Classe de service (QoS)</label><select id="fl-cls"><option value="voice">Voix (EF, priorité maximale)</option><option value="video">Vidéo (AF41)</option><option value="data">Données (Best Effort)</option></select></div>
      </div>`,
      [
        { label: 'Annuler', cls: 'btn-ghost' },
        {
          label: existing ? 'Enregistrer' : 'Créer le flux',
          cls: 'btn-accent',
          action: () => {
            pushHistory();
            const data = { name: $('#fl-name').value.trim() || f.name, rateMbps: Math.max(0.01, num($('#fl-rate').value, 10)), cls: $('#fl-cls').value };
            if (existing) Object.assign(existing, data);
            else S.topo.flows.push(Object.assign({ id: U.uid('f'), src: a.id, dst: b.id }, data));
            changer('structure');
            showConsoleTab('flows');
          },
        },
      ]
    );
    $('#fl-cls').value = f.cls;
  }

  function renderFlowsTable() {
    const host = $('#flows-table');
    const an = S.analysis;
    if (!S.topo.flows.length) {
      poser(host, html`<div class="flows-tbl-wrap small-muted">Aucun flux défini. Outil Flux (F) : cliquez un terminal source puis un terminal destination.</div>`);
      return;
    }
    const h = [html`<div class="flows-tbl-wrap"><table class="data-table"><thead><tr><th>Nom</th><th>Source → Destination</th><th>Classe</th><th>Demandé</th><th>Acheminé</th><th>RTT</th><th>État / cause</th><th></th></tr></thead><tbody>`];
    for (const f of S.topo.flows) {
      const r = an ? an.flows.find((x) => x.id === f.id) : null;
      h.push(html`<tr class="flow-row ${S.selectedFlow === f.id ? 'selected' : ''}" data-flow="${(f.id)}"><td>${(f.name)}</td><td>${(nodeName(f.src))} → ${(nodeName(f.dst))}</td><td>${CLS_LABEL[f.cls] || f.cls}</td><td class="num">${fmt(f.rateMbps, 1)}</td><td class="num">${r ? fmt(r.deliveredMbps, 1) : '—'}</td><td class="num">${r && r.path ? fmt(r.rttMs, 1) + ' ms' : '—'}</td><td>${r ? html`<span class="status-pill ${r.status}">${{ ok: 'OK', congested: 'Saturé', down: 'Échec', storm: 'Tempête' }[r.status]}</span> <span class="small-muted">${(r.reason || '')}</span>` : ''}</td><td style="white-space:nowrap"><button class="btn btn-xs" data-edit="${(f.id)}">Modifier</button> <button class="btn btn-xs btn-danger" data-del="${(f.id)}">✕</button></td></tr>`);
    }
    h.push(html`</tbody></table></div>`);
    poser(host, h);
    $$('[data-del]', host).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        pushHistory();
        S.topo.flows = S.topo.flows.filter((f) => f.id !== b.dataset.del);
        if (S.selectedFlow === b.dataset.del) S.selectedFlow = null;
        changer('structure');
      })
    );
    $$('[data-edit]', host).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const f = S.topo.flows.find((x) => x.id === b.dataset.edit);
        if (f) openFlowDialog(nodeById(f.src), nodeById(f.dst), f);
      })
    );
    $$('.flow-row', host).forEach((tr) =>
      tr.addEventListener('click', () => {
        S.selectedFlow = S.selectedFlow === tr.dataset.flow ? null : tr.dataset.flow;
        if (S.selectedFlow) stat('flowSelected');
        renderFlowsTable();
        renderNetworkPane();
        render();
        activateInspectorTab('network');
      })
    );
  }

  function updateStatusBar() {
    faultBarHook();
    const n = S.topo.nodes.length;
    const l = S.topo.links.length;
    $('#st-counts').textContent = `${n} équipement${n > 1 ? 's' : ''} · ${l} lien${l > 1 ? 's' : ''} · ${S.topo.flows.length} flux`;
    const radio = S.topo.links.filter((x) => RADIO_MEDIA.includes(x.medium));
    const idle = radio.filter((x) => x.state && x.state.standby).length;
    const down = radio.filter((x) => x.state && x.state.status === 'down' && !x.state.standby).length;
    const deg = radio.filter((x) => x.state && x.state.status === 'degraded').length;
    const fl = S.analysis ? S.analysis.flows : [];
    const flOk = fl.filter((f) => f.status === 'ok').length;
    const h = $('#st-health');
    h.textContent = radio.length || fl.length ? `Radio : ${radio.length - down - deg - idle} OK / ${deg} dégradé(s) / ${down} coupé(s)${idle ? ` / ${idle} en veille` : ''} · Flux : ${flOk}/${fl.length} OK` : '';
    h.className = down || (fl.length && flOk < fl.length) ? 'error' : deg ? 'warn' : 'ok';
    $('#st-file').textContent = S.topo.settings.title;
    document.title = S.topo.settings.title + ' — MicroWave, BLR & VSAT Lab' + (TEACHER ? ' (enseignant)' : ' (élève)');
  }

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
    changer('chargement');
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
  function svgString() {
    const clone = svg.cloneNode(true);
    const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'color', 'paint-order', 'stroke-linecap', 'letter-spacing', 'dominant-baseline'];
    const src = svg.querySelectorAll('*');
    const dst = clone.querySelectorAll('*');
    src.forEach((e, i) => {
      const cs = getComputedStyle(e);
      const st = props.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';');
      dst[i].setAttribute('style', st);
      dst[i].removeAttribute('class');
    });
    const used = new Set();
    clone.querySelectorAll('use').forEach((u) => used.add((u.getAttribute('href') || '').slice(1)));
    const defs = clone.querySelector('defs');
    used.forEach((id) => {
      const sym = document.getElementById(id);
      if (sym) defs.appendChild(sym.cloneNode(true));
    });
    const r = wrap.getBoundingClientRect();
    clone.setAttribute('width', r.width);
    clone.setAttribute('height', r.height);
    clone.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    clone.setAttribute('xmlns', SVGNS);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  }
  function exportSvg() {
    const data = svgString();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml' }));
    a.download = (S.topo.settings.title || 'schema').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.svg';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    log('Schéma exporté en image SVG : ' + a.download, 'ok');
    stat('exportSvg');
  }

  /* ------------------------------------------------------------------
   * Carte façon Pathloss (étape 5) : image PNG de la carte (segment terrestre,
   * fond, quadrillage, échelle, nord) avec un cartouche (titre, système de
   * coordonnées, légende des altitudes, sources), pour l'export et le dossier.
   * ------------------------------------------------------------------ */
  /** Sources à citer sous la carte : paquet OSM, fond en ligne, tuiles d'altitudes utilisées. */
  /** Libellé de la source d'une tuile d'altitudes (cartouches de la carte et de la vue 3D). */
  const libelleSourceMnt = (t) =>
    t.source === 'Exercice'
      ? 'terrain d’exercice fictif (île fabriquée par le simulateur)'
      : t.source === 'Copernicus'
        ? 'Copernicus DEM © DLR e.V., Airbus Defence and Space GmbH, ESA'
        : t.origine && /téléchargée/.test(t.origine)
          ? 'Terrain Tiles (Mapzen / AWS), d’après SRTM, NASA'
          : 'SRTM, NASA / USGS';
  function sourcesCarte() {
    const f = S.topo.settings.fond || {};
    const l = [];
    const p = f.vecteurs && fond.img && fondActif() ? fond.paquets.get(f.vecteurs) : null;
    if (p) l.push(`Carte « ${p.nom} » : ${p.attribution}${p.dateDonnees ? ', données du ' + p.dateDonnees.slice(0, 10).split('-').reverse().join('/') : ''}`);
    if (fondActif() && (f.relief || f.courbes) && fond.img && MBV.Terrain) {
      const cases = new Set(fond.points.map((g) => MBV.Terrain.nomCase(g.lat, g.lon)));
      const srcs = new Set(MBV.Terrain.magasin.tuiles.filter((t) => (t.cases || []).some((c) => cases.has(c))).map(libelleSourceMnt));
      if (srcs.size) l.push('Altitudes : ' + [...srcs].join(' ; '));
    }
    if (f.carte && fond.img && fondActif()) l.push('Carte importée sur le poste (droits d’usage à vérifier)');
    return l;
  }
  /** Système de coordonnées du quadrillage affiché. */
  function systemeCarte() {
    const q = S.quadrillage;
    if (!q) return 'WGS 84';
    return q.genre === 'utm' ? `WGS 84 · quadrillage UTM zone ${q.zone}, pas de ${q.pas >= 1000 ? fmt(q.pas / 1000, 0) + ' km' : fmt(q.pas, 0) + ' m'}` : `WGS 84 · quadrillage latitude / longitude, pas de ${angleCourt(q.pas, 'lat', q.pas).replace(/[NS]$/, '')}`;
  }
  /** Charge une image (Promise). */
  const chargerImage = (src) =>
    new Promise((ok, ko) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => ko(new Error('image de la carte illisible'));
      im.src = src;
    });
  /**
   * Image PNG de la carte. o : { ajuster (vue recadrée sur les sites au sol), echelle (pixels par pixel d'écran, 2 par défaut), titre }.
   * Thème clair le temps du rendu, quadrillage latitude / longitude si aucun n'est choisi ; vue et thème rétablis.
   * @returns {{ png, largeur, hauteur, systeme, sources, legende, echelleKm }} ou null (pas de segment terrestre visible)
   */
  async function imageCarte(o = {}) {
    const theme = currentTheme();
    const vue = Object.assign({}, S.view);
    const ech = o.echelle || 2;
    carteUi.quadForce = 'geo';
    carteUi.enImage = true;
    try {
      applyTheme('light', { temporary: true });
      if (o.ajuster) ajusterSol();
      else applyView();
      clearTimeout(fond.minuteur);
      if (fondActif()) {
        fond.cle = '';
        await rendreFond();
      }
      renderBackground();
      const r = wrap.getBoundingClientRect();
      const haut = Math.max(0, Math.min(r.height - 40, S.view.y + HORIZON_Y * S.view.k));
      const H0 = Math.round(r.height - haut);
      if (H0 < 40) return null;
      const svgTxt = svgString();
      const url = URL.createObjectURL(new Blob([svgTxt], { type: 'image/svg+xml' }));
      let im;
      try {
        im = await chargerImage(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      const W = Math.round(r.width);
      const BANDE = 78;
      const cv = document.createElement('canvas');
      cv.width = W * ech;
      cv.height = (H0 + BANDE) * ech;
      const cx = cv.getContext('2d');
      cx.scale(ech, ech);
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, W, H0 + BANDE);
      cx.drawImage(im, 0, haut, W, H0, 0, 0, W, H0);
      cx.strokeStyle = '#1f2937';
      cx.lineWidth = 1;
      cx.strokeRect(0.5, 0.5, W - 1, H0 + BANDE - 1);
      cx.beginPath();
      cx.moveTo(0, H0 + 0.5);
      cx.lineTo(W, H0 + 0.5);
      cx.stroke();
      // Cartouche : titre et système à gauche, légende des altitudes au centre, sources à droite
      const y = H0;
      const police = (t, g) => `${g ? '600 ' : ''}${t}px Inter, "Segoe UI", system-ui, sans-serif`;
      cx.fillStyle = '#111827';
      cx.textBaseline = 'top';
      cx.textAlign = 'left';
      cx.font = police(14, true);
      const titre = o.titre || (S.topo.settings.projet && S.topo.settings.projet.nom) || S.topo.settings.title || 'Carte du réseau';
      cx.fillText(titre.length > 70 ? titre.slice(0, 69) + '…' : titre, 10, y + 10);
      cx.font = police(11);
      cx.fillStyle = '#374151';
      const systeme = systemeCarte();
      cx.fillText(systeme, 10, y + 31);
      cx.fillText(`Carte du réseau · établie le ${new Date().toLocaleDateString('fr-FR')} · MicroWave, BLR & VSAT Lab · nord en haut`, 10, y + 49);
      const lg = fondActif() && fond.img ? fond.legende : null;
      const xl = Math.round(W * 0.48);
      if (lg && W > 760) {
        const bw = Math.min(200, W * 0.2);
        cx.font = police(10, true);
        cx.fillStyle = '#111827';
        cx.fillText('Altitudes (m)', xl, y + 10);
        const gr = cx.createLinearGradient(xl, 0, xl + bw, 0);
        for (const a of lg.arrets) gr.addColorStop(a.t, a.couleur);
        cx.fillStyle = gr;
        cx.fillRect(xl, y + 26, bw, 11);
        cx.strokeStyle = '#6b7280';
        cx.strokeRect(xl + 0.5, y + 26.5, bw - 1, 10);
        cx.font = police(9.5);
        cx.fillStyle = '#374151';
        cx.textAlign = 'center';
        for (const g of lg.graduations) {
          const gx = xl + g.t * bw;
          cx.beginPath();
          cx.moveTo(gx, y + 37);
          cx.lineTo(gx, y + 41);
          cx.stroke();
          cx.fillText(fmt(g.z, 0), gx, y + 43);
        }
        cx.textAlign = 'left';
      }
      const sources = sourcesCarte();
      cx.font = police(9.5);
      cx.fillStyle = '#4b5563';
      cx.textAlign = 'right';
      const xs = W - 10;
      const largeurMax = lg && W > 760 ? W - xl - Math.min(200, W * 0.2) - 30 : W * 0.45;
      const lignes = [];
      for (const t of sources.length ? sources : ['Fond : plan du simulateur (aucune donnée cartographique importée)']) {
        let cur = '';
        for (const m of t.split(' ')) {
          const essai = cur ? cur + ' ' + m : m;
          if (cx.measureText(essai).width > largeurMax && cur) {
            lignes.push(cur);
            cur = m;
          } else cur = essai;
        }
        if (cur) lignes.push(cur);
      }
      lignes.slice(0, 5).forEach((t, i) => cx.fillText(t, xs, y + 10 + i * 12.5));
      cx.textAlign = 'left';
      return { png: cv.toDataURL('image/png'), largeur: cv.width, hauteur: cv.height, systeme, sources, legende: lg ? { zMin: lg.zMin, zMax: lg.zMax } : null, echelleKm: S.echelleKm };
    } finally {
      carteUi.quadForce = null;
      carteUi.enImage = false;
      S.view = vue;
      applyTheme(theme, { temporary: true });
      fond.cle = '';
      applyView();
    }
  }
  /** Vue recadrée sur les sites au sol (le segment spatial n'est pas sur la carte). */
  function ajusterSol() {
    const sol = S.topo.nodes.filter((n) => n.y >= HORIZON_Y && n.type !== 'satellite' && n.type !== 'd2dSat');
    if (!sol.length) return fitView(false);
    const r = wrap.getBoundingClientRect();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of sol) {
      const ext = n.type === 'obstacle' ? Math.max(30, num(n.props.widthKm, 2) / 2 / kmPerPx()) : 70;
      x0 = Math.min(x0, n.x - ext);
      x1 = Math.max(x1, n.x + ext);
      y0 = Math.min(y0, n.y - ext - (n.type === 'tower' ? num(n.props.heightM, 40) * MAST_PX_PER_M : 0));
      y1 = Math.max(y1, n.y + ext);
    }
    y0 = Math.max(HORIZON_Y, y0 - 30);
    const k = U.clamp(Math.min(r.width / (x1 - x0), (r.height - 30) / (y1 - y0)), 0.15, 1.6);
    S.view.k = k;
    S.view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k;
    S.view.y = 30 + (r.height - 30 - (y1 - y0) * k) / 2 - y0 * k;
    applyView();
  }
  /** Bouton « Exporter la carte (PNG) » : vue affichée, cartouche compris. */
  async function exportCartePng() {
    if (S.carteTemporaire) return;
    let r;
    try {
      r = await imageCarte({ ajuster: false });
    } catch (e) {
      return toast('Export de la carte impossible : ' + e.message, 'error');
    }
    if (!r) return toast('Aucun segment terrestre dans la vue : déplacez la vue sur les sites.', 'warn');
    const a = document.createElement('a');
    a.href = r.png;
    a.download = 'carte-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + '.png';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
    log(`Carte exportée en image PNG (${r.largeur} × ${r.hauteur} px) : ${a.download}`, 'ok');
    stat('carte_png');
  }

  /* --- Export vers Google Earth (kml.js) --- */
  const geUi = { conception: false, fresnel: true, etiquettes: true, format: 'kmz' };
  /** Bouton « Google Earth » : options, puis fichier KMZ (ou KML) à ouvrir dans Google Earth. */
  function openGoogleEarth() {
    if (S.examActive) return toast('Examen en cours : l’export vers Google Earth n’est pas disponible.', 'warn');
    if (!MBV.Kml) return toast('Module d’export Google Earth absent.', 'error');
    let conception = '';
    
    const reseau = conception
      ? `<div class="field-col"><label class="ge-opt"><input type="radio" name="ge-reseau" value="affiche" ${geUi.conception ? '' : 'checked'}> Réseau <b>tel qu’affiché</b> : état actuel, pluie et pannes comprises (couleurs du canevas)</label>${conception}</div>`
      : '<p class="small-muted">Réseau tel qu’affiché : état actuel, pluie comprise (couleurs du canevas).</p>';
    openDialog(
      'Exporter pour Google Earth',
      `<div class="google-earth">
      <p>Le fichier s’ouvre dans <b>Google Earth</b> (web : Projets → Ouvrir → Importer un fichier KML ; ou Google Earth Pro). Il montre les sites, les pylônes et les bonds en 3D au-dessus du vrai relief, avec leurs résultats.</p>
      ${reseau}
      <label class="ge-opt"><input type="checkbox" id="ge-fresnel" ${geUi.fresnel ? 'checked' : ''}> Zones de Fresnel, limite des 60 %, point critique, secteurs BLR et pointage VSAT</label>
      <label class="ge-opt"><input type="checkbox" id="ge-etiquettes" ${geUi.etiquettes ? 'checked' : ''}> Noms des sites sur la carte</label>
      <label class="ge-opt">Format <select id="ge-format"><option value="kmz" ${geUi.format === 'kmz' ? 'selected' : ''}>KMZ (compressé, recommandé)</option><option value="kml" ${geUi.format === 'kml' ? 'selected' : ''}>KML (texte)</option></select></label>
      <p class="small-muted">Rien n’est envoyé : le fichier est enregistré sur ce poste. Pour que les sites tombent au bon endroit, placez-les en coordonnées réelles ou réglez l’origine du plan ; pour que les pylônes reposent sur le sol de Google Earth, utilisez le relief réel.</p></div>`,
      [
        { label: 'Annuler' },
        {
          label: 'Exporter',
          cls: 'btn-accent',
          action: () => {
            const r = document.querySelector('input[name="ge-reseau"]:checked');
            geUi.conception = !!r && r.value === 'conception';
            geUi.fresnel = $('#ge-fresnel').checked;
            geUi.etiquettes = $('#ge-etiquettes').checked;
            geUi.format = $('#ge-format').value;
            exportGoogleEarth(geUi);
          },
        },
      ]
    );
  }
  /** Fichier Google Earth du réseau ; rend { nom, donnees, texte } (sans téléchargement si o.telecharger === false). */
  function exportGoogleEarth(o = {}) {
    if (S.examActive) return null;
    const date = new Date().toLocaleDateString('fr-FR');
    let r;
    try {
      if (o.conception && TEACHER) r = MBV.Moteur.exporterKml(serialize(), { telQueConcu: true, t: S.sim.t, fresnel: o.fresnel !== false, etiquettes: o.etiquettes !== false, date });
      else {
        // Calcul direct : lecture d'un résultat à jour pour l'export (rien ne change à l'écran)
        computeAll();
        const donnees = Object.assign(MOT.donneesKml({ fresnel: o.fresnel !== false }), { etiquettes: o.etiquettes !== false, date });
        r = { donnees, texte: MBV.Kml.ecrire(donnees) };
      }
    } catch (e) {
      toast('Export Google Earth impossible : ' + e.message, 'error');
      return null;
    }
    const d = r.donnees;
    if (!d.sites.length) {
      toast('Aucun site à exporter : posez des pylônes, des immeubles ou des liaisons radio.', 'warn');
      return null;
    }
    const kml = o.format === 'kml';
    const nom = 'google-earth-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + (kml ? '.kml' : '.kmz');
    if (o.telecharger !== false) {
      catTelecharger(nom, kml ? r.texte : MBV.Kml.kmz(r.texte), kml ? 'application/vnd.google-earth.kml+xml' : 'application/vnd.google-earth.kmz');
      log(`Fichier Google Earth enregistré : ${nom} (${d.sites.length} site(s), ${d.liaisons.length} liaison(s) radio${d.fresnel && d.fresnel.length ? ', zones de Fresnel' : ''}${o.conception && TEACHER ? ', réseau tel que conçu' : ''}).`, 'ok');
      for (const a of d.avertissements) log('Google Earth : ' + a, 'warn');
      stat('google_earth');
    }
    return { nom, donnees: d, texte: r.texte };
  }

  /* --- Vue 3D du relief (vue3d.js, Google Earth partie B) --- */
  const v3d = { rendu: null, maillage: null, camera: null, emprise: null, exag: 1, courbure: true, reseau: true, fresnel: true, noms: true, scene: null, donnees: null, choix: null, message: '', source: '', demande: 0, glisse: null };
  /** Points du réseau au sol (sites et équipements posés), sinon la zone visible du plan. */
  function v3dPoints() {
    const pts = [];
    for (const n of S.topo.nodes) if (isSite(n) || (n.props && n.props.groundM !== undefined)) pts.push(geoOf(n));
    if (pts.length) return pts;
    const v = visibleWorld();
    const y0 = Math.max(HORIZON_Y, v.y0);
    return [M.geoDuPlan(v.x0, y0), M.geoDuPlan(v.x1, Math.max(y0 + 1, v.y1))];
  }
  /** Met en mémoire les tuiles d'altitudes de l'emprise (7 × 7 points). */
  async function v3dPreparer(e) {
    const T = MBV.Terrain;
    if (!T || !T.Stock.disponible()) return;
    const pts = [];
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= 6; i++) pts.push({ lat: e.sud + ((e.nord - e.sud) * j) / 6, lon: e.ouest + ((e.est - e.ouest) * i) / 6 });
    try {
      await T.preparer(pts);
    } catch (err) {
      /* tuiles du poste illisibles : relief plat signalé */
    }
  }
  /** Maillage du relief de l'emprise (palette et ombrage du fond de carte ; sans tuile : sol plat à l'altitude médiane des sites). */
  function v3dMaillage(e, exag, courbure) {
    const T = MBV.Terrain;
    // Sol plat sans tuile : altitude médiane des sites et des équipements posés au sol (stations VSAT comprises)
    const sols = S.topo.nodes.filter((n) => isSite(n) || (n.props && n.props.groundM !== undefined)).map((n) => groundOf(n)).filter(Number.isFinite).sort((a, b) => a - b);
    const f = S.topo.settings.fond || {};
    return MBV.Vue3D.maillage({ emprise: e, altitude: T ? (la, lo) => T.altitude(la, lo) : null, palette: f.palette, ombrage: Number.isFinite(f.ombrage) ? f.ombrage : MBV.Carte ? MBV.Carte.OMBRAGE_DEFAUT : 1, exageration: exag, courbure, solDefaut: sols.length ? sols[Math.floor(sols.length / 2)] : 0 });
  }
  /** Sources des altitudes de l'emprise (cartouche de l'image). */
  function v3dSources(e, m) {
    const T = MBV.Terrain;
    if (!T || m.sansRelief) return ['aucune tuile : sol plat à l’altitude des sites'];
    const cases = new Set();
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= 6; i++) cases.add(T.nomCase(e.sud + ((e.nord - e.sud) * j) / 6, e.ouest + ((e.est - e.ouest) * i) / 6));
    return [...new Set(T.magasin.tuiles.filter((t) => (t.cases || []).some((c) => cases.has(c))).map(libelleSourceMnt))];
  }
  /** Bouton « Vue 3D » : fenêtre, tuiles d'altitudes mises en mémoire, relief maillé et dessiné. */
  async function openVue3d() {
    const V = MBV.Vue3D;
    if (!V) return toast('Module de vue 3D absent.', 'error');
    const sel = $('#v3d-exag');
    if (!sel.options.length) poser(sel, html`${V.EXAGERATIONS.map((x) => html`<option value="${x}">× ${fmt(x, x % 1 ? 1 : 0)}</option>`)}`);
    sel.value = String(v3d.exag);
    $('#v3d-courbure').checked = v3d.courbure;
    openModal('modal-3d');
    suivreFenetre('vue3d', $('#v3d-canvas'), v3dMajReseau);
    v3d.gesteCompte = false;
    const cv = $('#v3d-canvas');
    if (!v3d.rendu) {
      try {
        v3d.rendu = new V.Rendu(cv);
      } catch (e) {
        v3d.rendu = null;
        v3d.message = 'Vue 3D indisponible : ce navigateur ou cette carte graphique ne permet pas WebGL (essayez Chrome, Edge ou Firefox à jour, accélération matérielle activée).';
        poser($('#v3d-info'), html`<div class="v3d-erreur">${v3d.message}</div>`);
        stat('vue3d');
        return;
      }
    }
    await v3dConstruire(true);
    stat('vue3d');
    cv.focus();
  }
  /** (Re)construit le relief ; nouvelle emprise et caméra d'ensemble si initial. */
  async function v3dConstruire(initial) {
    const V = MBV.Vue3D;
    const T = MBV.Terrain;
    const id = ++v3d.demande;
    v3d.pret = false;
    if (initial || !v3d.emprise) v3d.emprise = V.emprise(v3dPoints());
    const e = v3d.emprise;
    if (!e) return;
    $('#v3d-info').textContent = 'Lecture des altitudes…';
    await v3dPreparer(e);
    if (id !== v3d.demande) return;
    const m = v3dMaillage(e, v3d.exag, v3d.courbure);
    v3d.maillage = m;
    const centre = T ? T.magasin.interroger(e.lat0, e.lon0) : null;
    v3d.source = centre ? centre.source : '';
    v3d.message = m.sansRelief
      ? 'Aucune tuile d’altitudes ne couvre cette zone : sol plat à l’altitude des sites (réglages du projet → Gérer les altitudes…).'
      : m.manquants
        ? `${fmt((100 * m.manquants) / (m.n * m.n), 0)} % de la zone sans altitude (mis à ${fmt(m.plage.zMin, 0)} m) : importez les tuiles voisines.`
        : '';
    if (e.reduite) v3d.message = (v3d.message + ' Réseau très étendu : seule la zone centrale de 200 km est représentée.').trim();
    if (initial || !v3d.camera) v3d.camera = V.poser(V.cameraInitiale(m), m);
    else v3d.camera = V.poser(v3d.camera, m);
    v3d.rendu.charger(m);
    v3dReseau();
    v3d.pret = true;
  }
  /** Réseau dans la scène : données de l'export Google Earth (mêmes rayons, mêmes zones de Fresnel), sur le maillage courant. */
  /** États des liaisons (couleurs de la scène) : la scène n'est refaite que s'ils changent. */
  const v3dSignature = () => S.topo.links.map((l) => l.id + ':' + ((l.state && l.state.status) || '')).join('|');
  /** Abonnée tant que la vue 3D est ouverte : le calcul vient d'être fait par la mise à jour (satellites défilants, altitudes…). */
  function v3dMajReseau() {
    if (!v3d.pret || !v3d.reseau || !v3d.maillage || !MOT.donneesKml) return;
    const sig = v3dSignature();
    if (sig === v3d.signature) return;
    v3d.donnees = MOT.donneesKml({ fresnel: true });
    v3d.signature = sig;
    v3d.choix = null;
    $('#v3d-bulle').hidden = true;
    v3dReseau(true);
  }
  function v3dReseau(epaisseurSeule) {
    const V = MBV.Vue3D;
    v3d.scene = null;
    if (!epaisseurSeule) {
      v3d.choix = null;
      $('#v3d-bulle').hidden = true;
    }
    if (v3d.reseau && v3d.maillage && MOT.donneesKml) {
      if (!epaisseurSeule || !v3d.donnees) {
        // Calcul direct : lecture d'un résultat à jour pour la scène 3D (rien ne change sur le canevas)
        computeAll();
        v3d.donnees = MOT.donneesKml({ fresnel: true });
        v3d.signature = v3dSignature();
      }
      v3d.scene = V.scene(v3d.donnees, v3d.maillage, { fresnel: v3d.fresnel, rayonM: V.rayonPour(v3d.camera ? v3d.camera.distance : 1.15 * v3d.maillage.coteM, v3d.maillage.coteM) });
    }
    v3d.rendu.chargerReseau(v3d.scene);
    v3dDessiner();
  }
  let v3dImage = 0;
  /** Dessin à la prochaine image (les mouvements de la souris sont regroupés). */
  function v3dDessiner() {
    if (v3dImage || !v3d.rendu) return;
    v3dImage = requestAnimationFrame(() => {
      v3dImage = 0;
      v3dDessinerMaintenant();
    });
  }
  function v3dDessinerMaintenant() {
    if (!v3d.rendu || !v3d.camera || $('#modal-3d').hidden) return;
    const cv = $('#v3d-canvas');
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(16, Math.round(r.width * dpr));
    const H = Math.max(16, Math.round(r.height * dpr));
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const mx = v3d.rendu.dessiner(v3d.camera);
    v3d.mvp = mx.mvp;
    const boite = $('#v3d-etiquettes');
    const noms = v3d.scene && v3d.noms ? MBV.Vue3D.etiquettesEcran(v3d.scene.etiquettes, mx.mvp, W, H) : [];
    poser(boite, html`${noms.map((e) => html`<span style="left:${(e.x / dpr).toFixed(1)}px;top:${(e.y / dpr).toFixed(1)}px">${e.texte}</span>`)}`);
    $('#v3d-nord').style.transform = `rotate(${-v3d.camera.azimutDeg}deg)`;
    const m = v3d.maillage;
    const e = v3d.emprise;
    poser($('#v3d-info'), html`<div>Zone de ${fmt(e.coteM / 1000, 1)} km × ${fmt(e.coteM / 1000, 1)} km · maille ${fmt(m.pasM, 0)} m · ${m.sansRelief ? `sol plat à ${fmt(m.plage.zMin, 0)} m` : `altitudes de ${fmt(m.plage.zMin, 0)} à ${fmt(m.plage.zMax, 0)} m`}${v3d.source ? ' (' + (v3d.source === 'Exercice' ? 'terrain d’exercice fictif' : v3d.source) + ')' : ''} · exagération × ${fmt(m.exageration, m.exageration % 1 ? 1 : 0)}${m.courbure ? ' · Terre courbe' : ''}</div>${v3d.message ? html`<div class="v3d-alerte">${v3d.message}</div>` : ''}`);
  }
  /** Premier geste (tourner, zoomer, déplacer) depuis l'ouverture de la vue : compté une fois. */
  function v3dGeste() {
    if (v3d.gesteCompte) return;
    v3d.gesteCompte = true;
    stat('vue3d_geste');
  }
  /** Survol d'un bond : la caméra suit le rayon de A vers B (8 s + 0,3 s par km, 25 s au plus), regard dans le sens du trajet. */
  function v3dSurvoler(c) {
    const V = MBV.Vue3D;
    if (!c || !c.points || c.points.length < 2 || !v3d.maillage) return;
    v3dArreterSurvol();
    const L = V.longueur(c.points);
    const s = { points: c.points, debut: performance.now(), duree: Math.min(25000, 8000 + 0.3 * L), image: 0, t: 0, nom: c.nom };
    v3d.survol = s;
    stat('vue3d_survol');
    const pas = (now) => {
      if (v3d.survol !== s || $('#modal-3d').hidden) return v3dArreterSurvol();
      s.t = Math.min(1, (now - s.debut) / s.duree);
      v3d.camera = V.poser(V.survol(s.points, s.t, { coteM: v3d.maillage.coteM }), v3d.maillage);
      v3dDessinerMaintenant();
      if (s.t >= 1) return v3dArreterSurvol();
      s.image = requestAnimationFrame(pas);
    };
    s.image = requestAnimationFrame(pas);
  }
  function v3dArreterSurvol() {
    const s = v3d.survol;
    if (!s) return;
    cancelAnimationFrame(s.image);
    v3d.survol = null;
    const b = document.querySelector('#v3d-bulle [data-v3d="survoler"]');
    if (b) b.textContent = 'Survoler le bond';
    // Épaisseur des rayons adaptée à la distance du survol
    if (v3d.scene && v3d.maillage) v3dReseau(true);
  }
  /**
   * Image PNG d'une vue 3D dessinée (canevas WebGL à tampon conservé) : étiquettes des sites et cartouche
   * (titre, zone, exagération, courbure, date, sources des altitudes).
   */
  function v3dComposer(gl, noms, o) {
    const W = gl.width;
    const H = gl.height;
    const k = Math.max(1, W / 1600);
    const bande = Math.round(70 * k);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H + bande;
    const x = c.getContext('2d');
    x.drawImage(gl, 0, 0);
    x.font = `${Math.round(13 * k)}px system-ui, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'bottom';
    for (const n of noms) {
      const w = x.measureText(n.texte).width + 12 * k;
      x.fillStyle = 'rgba(8,14,26,0.75)';
      x.fillRect(n.x - w / 2, n.y - 20 * k, w, 18 * k);
      x.fillStyle = '#fff';
      x.fillText(n.texte, n.x, n.y - 4 * k);
    }
    x.fillStyle = '#ffffff';
    x.fillRect(0, H, W, bande);
    x.fillStyle = '#d1d5db';
    x.fillRect(0, H, W, Math.max(1, k));
    x.textAlign = 'left';
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#111827';
    x.font = `600 ${Math.round(16 * k)}px system-ui, sans-serif`;
    x.fillText(o.titre || 'Réseau', 14 * k, H + 24 * k);
    x.font = `${Math.round(12 * k)}px system-ui, sans-serif`;
    x.fillStyle = '#374151';
    const m = o.maillage;
    x.fillText(`Vue 3D du relief et du réseau · zone de ${fmt(o.emprise.coteM / 1000, 1)} km × ${fmt(o.emprise.coteM / 1000, 1)} km · exagération verticale × ${fmt(m.exageration, m.exageration % 1 ? 1 : 0)} · ${m.courbure ? 'Terre courbe' : 'Terre plate'} · ${o.date}`, 14 * k, H + 44 * k);
    x.fillText('Altitudes : ' + o.sources.join(' ; '), 14 * k, H + 61 * k);
    x.textAlign = 'right';
    x.fillStyle = '#6b7280';
    x.fillText('MicroWave, BLR & VSAT Lab', W - 14 * k, H + 24 * k);
    return { png: c.toDataURL('image/png'), largeur: W, hauteur: H + bande };
  }
  /** Bouton « Image PNG » de la vue 3D : vue affichée, étiquettes et cartouche. */
  function exportVue3dPng() {
    if (!v3d.rendu || !v3d.maillage) return toast('Vue 3D indisponible.', 'warn');
    v3dDessinerMaintenant();
    const cv = $('#v3d-canvas');
    const noms = v3d.scene && v3d.noms ? MBV.Vue3D.etiquettesEcran(v3d.scene.etiquettes, v3d.mvp, cv.width, cv.height) : [];
    const r = v3dComposer(cv, noms, { titre: S.topo.settings.title || 'Réseau', emprise: v3d.emprise, maillage: v3d.maillage, sources: v3dSources(v3d.emprise, v3d.maillage), date: new Date().toLocaleDateString('fr-FR') });
    const a = document.createElement('a');
    a.href = r.png;
    a.download = 'vue3d-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + '.png';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
    log(`Vue 3D enregistrée en image PNG (${r.largeur} × ${r.hauteur} px) : ${a.download}`, 'ok');
    stat('vue3d_png');
    v3d.derniereImage = r;
    return r;
  }
  /**
   * Image de la vue d'ensemble 3D du réseau courant, sans ouvrir la fenêtre (dossier technique) : canevas WebGL
   * hors page, relief exagéré (× 2 par défaut), réseau avec zones de Fresnel. null sans WebGL ou sans site.
   */
  async function imageVue3d(o = {}) {
    const V = MBV.Vue3D;
    if (!V) return null;
    const cv = document.createElement('canvas');
    cv.width = o.largeur || 1600;
    cv.height = o.hauteur || 1000;
    let R;
    try {
      R = new V.Rendu(cv);
    } catch (e) {
      return null;
    }
    try {
      const e = V.emprise(v3dPoints());
      if (!e) return null;
      await v3dPreparer(e);
      const m = v3dMaillage(e, o.exageration || 2, true);
      // Calcul direct : image hors page, souvent dans le réseau tel que conçu (temporaire)
      computeAll();
      const d = MOT.donneesKml({ fresnel: true });
      const cam = V.poser(V.cameraInitiale(m), m);
      const sc = V.scene(d, m, { fresnel: true, rayonM: V.rayonPour(cam.distance, m.coteM) });
      R.charger(m);
      R.chargerReseau(sc);
      const mx = R.dessiner(cam);
      const noms = V.etiquettesEcran(sc.etiquettes, mx.mvp, cv.width, cv.height);
      const sources = v3dSources(e, m);
      return Object.assign(v3dComposer(cv, noms, { titre: o.titre || S.topo.settings.title || 'Réseau', emprise: e, maillage: m, sources, date: new Date().toLocaleDateString('fr-FR') }), { exageration: m.exageration, sources, sansRelief: m.sansRelief });
    } finally {
      R.detruire();
    }
  }
  /** Clic dans la vue : élément le plus proche (site, bond, point critique, secteur, pointage), bulle de résultats. */
  function v3dClic(clientX, clientY) {
    if (!v3d.scene || !v3d.mvp) return null;
    const cv = $('#v3d-canvas');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / Math.max(1, r.width);
    const c = MBV.Vue3D.choisir(v3d.scene.cliquables, v3d.mvp, cv.width, cv.height, (clientX - r.left) * dpr, (clientY - r.top) * dpr, 8 * dpr);
    v3d.choix = c;
    const b = $('#v3d-bulle');
    if (!c) {
      b.hidden = true;
      return null;
    }
    const etat = c.statut ? html`<div class="v3d-etat v3d-${c.statut}">${((MBV.Kml.LIBELLE_STATUT || {})[c.statut] || c.statut)}${c.etat ? ' · ' + (c.etat) : ''}</div>` : '';
    const lignes = (c.infos || []).map(([k, v]) => html`<tr><th>${(k)}</th><td>${(v)}</td></tr>`);
    const survoler = c.genre === 'liaison' ? html`<button class="btn btn-xs" data-v3d="survoler">${v3d.survol ? 'Arrêter le survol' : 'Survoler le bond'}</button>` : '';
    const ouvrir = c.id && c.genre !== 'pointage' ? html`<button class="btn btn-xs" data-v3d="inspecteur">${c.genre === 'critique' ? 'Voir le profil' : 'Voir dans l’inspecteur'}</button>` : '';
    poser(b, html`<div class="v3d-bulle-titre"><b>${(c.nom)}</b><button class="btn btn-icon btn-ghost" data-v3d="fermer" title="Fermer"><svg class="i"><use href="#ico-close"/></svg></button></div>${etat}<table>${lignes}</table><div class="inline"><button class="btn btn-xs" data-v3d="centrer">Centrer ici</button>${survoler}${ouvrir}</div>`);
    b.hidden = false;
    stat('vue3d_clic');
    if (c.genre === 'critique') stat('vue3d_clic_critique');
    return c;
  }
  function v3dBrancher() {
    const V = MBV.Vue3D;
    const cv = $('#v3d-canvas');
    if (!V || !cv) return;
    const changerCamera = (c) => {
      v3d.camera = v3d.maillage ? V.poser(c, v3d.maillage) : c;
      // Épaisseur des rayons suivant la distance (réseau reconstruit si elle change de plus de 40 %)
      const r = v3d.scene && V.rayonPour(v3d.camera.distance, v3d.maillage.coteM);
      if (r && Math.abs(Math.log(r / v3d.scene.rayonM)) > Math.log(1.4)) v3dReseau(true);
      else v3dDessiner();
    };
    v3d.changer = changerCamera;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      v3dArreterSurvol();
      if (!v3d.camera) return;
      try {
        cv.setPointerCapture(e.pointerId);
      } catch (err) {
        /* pointeur fictif (essais) */
      }
      v3d.glisse = { x: e.clientX, y: e.clientY, deplacer: e.button === 2 || e.shiftKey };
    });
    cv.addEventListener('pointermove', (e) => {
      const g = v3d.glisse;
      if (!g || !v3d.camera) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      g.x = e.clientX;
      g.y = e.clientY;
      const r = cv.getBoundingClientRect();
      v3dGeste();
      if (g.deplacer) changerCamera(V.deplacer(v3d.camera, (-dx / r.width) * 0.9, (dy / r.height) * 0.9));
      else changerCamera(V.tourner(v3d.camera, dx * 0.3, dy * 0.2));
    });
    const fin = () => (v3d.glisse = null);
    cv.addEventListener('pointerdown', (e) => (v3d.clic = { x: e.clientX, y: e.clientY }));
    cv.addEventListener('pointerup', (e) => {
      const c = v3d.clic;
      v3d.clic = null;
      if (c && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 5) v3dClic(e.clientX, e.clientY);
    });
    cv.addEventListener('pointerup', fin);
    cv.addEventListener('pointercancel', fin);
    cv.addEventListener(
      'wheel',
      (e) => {
        if (!v3d.camera) return;
        e.preventDefault();
        v3dArreterSurvol();
        v3dGeste();
        changerCamera(V.zoomer(v3d.camera, Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015)))));
      },
      { passive: false }
    );
    cv.addEventListener('keydown', (e) => {
      if (!v3d.camera) return;
      v3dArreterSurvol();
      const k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 3], ArrowDown: [0, -3] }[e.key];
      if (k || e.key === '+' || e.key === '=' || e.key === '-') v3dGeste();
      if (k) changerCamera(e.shiftKey ? V.deplacer(v3d.camera, k[0] / 50, k[1] / 30) : V.tourner(v3d.camera, k[0], k[1]));
      else if (e.key === '+' || e.key === '=') changerCamera(V.zoomer(v3d.camera, 0.8));
      else if (e.key === '-') changerCamera(V.zoomer(v3d.camera, 1.25));
      else return;
      e.preventDefault();
    });
    $('#v3d-exag').addEventListener('change', () => {
      v3d.exag = Number($('#v3d-exag').value) || 1;
      stat('vue3d_exag');
      if (v3d.rendu) v3dConstruire(false);
    });
    $('#v3d-courbure').addEventListener('change', () => {
      v3d.courbure = $('#v3d-courbure').checked;
      if (v3d.rendu) v3dConstruire(false);
    });
    for (const [id, cle] of [['#v3d-reseau', 'reseau'], ['#v3d-fresnel', 'fresnel'], ['#v3d-noms', 'noms']]) {
      $(id).addEventListener('change', () => {
        v3d[cle] = $(id).checked;
        if (!v3d.rendu || !v3d.maillage) return;
        if (cle === 'noms') v3dDessiner();
        else v3dReseau();
      });
    }
    $('#v3d-bulle').addEventListener('click', (e) => {
      const b = e.target.closest('[data-v3d]');
      if (!b) return;
      if (b.dataset.v3d === 'fermer') {
        $('#v3d-bulle').hidden = true;
        v3d.choix = null;
        return;
      }
      const c = v3d.choix;
      if (b.dataset.v3d === 'survoler' && c) {
        if (v3d.survol) v3dArreterSurvol();
        else v3dSurvoler(c);
        b.textContent = v3d.survol ? 'Arrêter le survol' : 'Survoler le bond';
        return;
      }
      if (b.dataset.v3d === 'centrer' && c) {
        // Centre de l'élément ; distance réglée sur sa taille (de 300 m à la moitié de la zone)
        const p = c.points;
        const mil = p[Math.floor((p.length - 1) / 2)];
        const ext = Math.hypot(p[p.length - 1][0] - p[0][0], p[p.length - 1][2] - p[0][2]);
        changerCamera(Object.assign({}, v3d.camera, { cible: [mil[0], mil[1], mil[2]], distance: Math.max(1500, Math.min(v3d.maillage.coteM / 2, 1.3 * ext + 400)) }));
        return;
      }
      if (!c || !c.id) return;
      closeModals();
      select({ kind: c.genre === 'site' ? 'node' : c.genre === 'secteur' ? 'node' : 'link', id: c.id });
      render();
      renderInspector();
      if (c.genre === 'critique') activateInspectorTab('profile');
    });
    $('#v3d-image').addEventListener('click', exportVue3dPng);
    $('#v3d-reinit').addEventListener('click', () => v3d.maillage && changerCamera(V.cameraInitiale(v3d.maillage)));
    $('#v3d-dessus').addEventListener('click', () => v3d.maillage && changerCamera(Object.assign(V.cameraInitiale(v3d.maillage), { azimutDeg: 0, elevationDeg: V.EL_MAX, distance: 1.25 * v3d.maillage.coteM })));
    if (window.ResizeObserver) new ResizeObserver(() => v3dDessiner()).observe(cv);
  }

  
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

  /* --- Activités : tutoriels, TP, exercices --- */
  function labsList() {
    return MBV.Labs && Array.isArray(MBV.Labs.list) ? MBV.Labs.list : [];
  }
  function tutoList() {
    return MBV.Tutorials && Array.isArray(MBV.Tutorials.list) ? MBV.Tutorials.list : [];
  }
  const ACT_TABS = [
    { id: 'tuto', label: 'Tutoriels', list: tutoList },
    { id: 'tp', label: 'Travaux pratiques', list: labsList },
    { id: 'ex', label: 'Exemples', list: () => (MBV.Labs && Array.isArray(MBV.Labs.examples) && !S.examActive ? MBV.Labs.examples : []) },
    {
      id: 'exo',
      label: 'Exercices corrigés',
      list: () => (MBV.Exercises && Array.isArray(MBV.Exercises.series) && typeof MBV.Exercises.render === 'function' && !S.examActive ? MBV.Exercises.series : []),
    },
    { id: 'exam', label: 'Examen', list: () => (MBV.Exam && typeof MBV.Exam.render === 'function' ? [MBV.Exam] : []), noCount: true },
  ];
  /** Retrouve une activité (tutoriel ou TP) par son identifiant. */
  function findActivity(id) {
    return tutoList().find((t) => t.id === id) || labsList().find((l) => l.id === id) || null;
  }
  function isTutorial(act) {
    return !!act && tutoList().includes(act);
  }

  /** Ouvre la fenêtre « Activités » sur un onglet et une activité. */
  function openLabs(id, tab) {
    if (!tab) tab = id && tutoList().some((t) => t.id === id) ? 'tuto' : id && labsList().some((l) => l.id === id) ? 'tp' : S.actTab || 'tp';
    const tabs = ACT_TABS.filter((t) => t.list().length);
    if (!tabs.some((t) => t.id === tab)) tab = tabs.length ? tabs[0].id : 'tp';
    if (tab !== 'exam') S.actTab = tab;
    $('#labs-title').textContent = tab === 'exam' ? 'Examen' : 'Activités pédagogiques';
    const nav = $('#labs-list');
    const det = $('#labs-detail');
    const tabsHtml = html`<div class="act-tabs">${tabs
      .filter((t) => t.id !== 'exam')
      .map((t) => html`<button class="act-tab ${t.id === tab ? 'active' : ''}" data-acttab="${t.id}">${(t.label)} ${t.noCount ? (S.examActive && t.id === 'exam' ? html`<span class="act-count exam-live">en cours</span>` : '') : html`<span class="act-count">${t.list().length}</span>`}</button>`)
      }</div>`;
    if (!tabs.length) {
      poser(nav, '');
      poser(det, html`<p>Aucune activité disponible : les fichiers <code>tutorials.js</code> et <code>labs.js</code> ne sont pas chargés.</p>`);
      openModal('modal-labs');
      return;
    }
    if (tab === 'exam' && MBV.Exam) {
      poser(nav, html`<div id="exam-nav"></div>`);
      MBV.Exam.render({ nav: $('#exam-nav'), detail: det, api: API });
      openModal('modal-labs');
      return;
    }
    if (tab === 'exo' && MBV.Exercises && typeof MBV.Exercises.render === 'function') {
      poser(nav, [
      tabsHtml,
      html`<div id="exo-nav"></div>`,
    ]);
      bindActTabs(nav);
      MBV.Exercises.render({ nav: $('#exo-nav'), detail: det, id, api: API });
      openModal('modal-labs');
      return;
    }
    const list = ACT_TABS.find((t) => t.id === tab).list();
    const cur = list.find((l) => l.id === id) || list[0];
    poser(nav, [
      tabsHtml,
      list
        .map((l) => html`<button class="nav-item ${l.id === cur.id ? 'active' : ''}" data-lab="${(l.id)}"><span class="nav-num">${(l.num)}</span>${(l.title)}<small>${(l.subtitle || '')}</small></button>`)
        ,
    ]);
    if (tab === 'tp') nav.insertAdjacentHTML('beforeend', html`<button class="btn btn-xs" id="lab-sheets-all" style="margin-top:8px;width:100%" title="Une fiche élève par TP, chacune sur une nouvelle page">📄 Imprimer toutes les fiches élèves</button>`);
    bindActTabs(nav);
    $$('[data-lab]', nav).forEach((b) => b.addEventListener('click', () => openLabs(b.dataset.lab, tab)));
    if ($('#lab-sheets-all')) $('#lab-sheets-all').addEventListener('click', () => printStudentSheets(labsList()));
    if (tab === 'ex') {
      poser(det, html`<div class="lab-header"><div><div class="small-muted">Exemple ${(cur.num)} · réseau prêt à explorer, sans consignes</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="ex-load">Charger l’exemple</button></div></div>
        <p class="small-muted">${(cur.subtitle || '')}</p><div class="doc">${brut(cur.desc || '')}</div>
        <div class="tip">L’exemple remplace la topologie du canevas : sauvegardez d’abord votre travail. Vous pouvez ensuite le modifier librement et l’enregistrer sous un autre nom.</div>`);
      $('#ex-load').addEventListener('click', () => startExample(cur.id));
      openModal('modal-labs');
      return;
    }
    if (tab === 'tuto') {
      poser(det, html`<div class="lab-header"><div><div class="small-muted">Tutoriel ${(cur.num)} · durée ${(cur.duration || '15 min')} · ${cur.steps.length} étapes</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="lab-start">▶ Démarrer le tutoriel</button></div></div>
        ${cur.context ? html`<div class="doc">${brut(cur.context)}</div>` : ''}
        ${cur.objectives ? html`<h4>Vous allez apprendre à</h4><ul>${cur.objectives.map((o) => html`<li>${(o)}</li>`)}</ul>` : ''}
        <h4>Étapes</h4><ol class="lab-steps">${cur.steps.map((st) => html`<li><b>${(st.title)}</b><div class="doc" style="font-size:13px">${brut(st.html || '')}</div></li>`)}</ol>
        <div class="tip">Chaque geste est vérifié automatiquement dans le panneau de consignes : le bouton « Étape suivante » s’illumine quand l’étape est réussie.</div>`);
      $('#lab-start').addEventListener('click', () => startLab(cur.id));
      openModal('modal-labs');
      return;
    }
    let solBtn = '';
    
    poser(det, html`<div class="lab-header"><div><div class="small-muted">${(cur.num)} · durée ${(cur.duration || '2 h')} · niveau ${(cur.level || 'Bac Pro')}</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="lab-start">Charger la topologie du TP</button>${solBtn}${hasAnswerKeys() ? html`<button class="btn ${S.teacher ? 'btn-teacher-on' : ''}" id="lab-teacher" title="Afficher / masquer le corrigé (réservé à l’enseignant)">${S.teacher ? '🔓 Masquer le corrigé' : '🔒 Corrigé enseignant'}</button>` : ''}<button class="btn" id="lab-sheet" title="Fiche à distribuer aux élèves : en-tête nominatif, relevés de mesures, questions avec lignes de réponse (jamais de corrigé)">📄 Fiche élève</button><button class="btn" id="lab-print" title="Imprimer cette page${S.teacher ? ' avec le corrigé' : ''}">🖨 Imprimer</button></div></div>
      ${S.teacher ? html`<div class="teacher-banner">Mode enseignant : le corrigé est affiché sous chaque question. Pensez à le masquer avant de laisser le poste aux élèves.</div>` : ''}
      ${cur.context ? html`<h4>Contexte</h4><div class="doc">${brut(cur.context)}</div>` : ''}
      ${cur.objectives ? html`<h4>Objectifs</h4><ul>${cur.objectives.map((o) => html`<li>${(o)}</li>`)}</ul>` : ''}
      <h4>Déroulement pas à pas</h4><ol class="lab-steps">${cur.steps.map((st) => html`<li><b>${(st.title)}</b><div class="doc" style="font-size:13px">${brut(st.html || '')}</div>${st.question ? html`<div class="question">❓ ${brut(st.question)}</div>` : ''}${S.teacher && st.answer ? html`<div class="answer"><div class="answer-title">✔ Corrigé</div>${brut(st.answer)}</div>` : ''}</li>`)}</ol>
      ${cur.conclusion ? html`<h4>Synthèse</h4><div class="doc">${brut(cur.conclusion)}</div>` : ''}
      ${S.teacher && cur.answerKey ? html`<h4>Corrigé — fiche de synthèse attendue</h4><div class="answer">${brut(cur.answerKey)}</div>` : ''}`);
    $('#lab-start').addEventListener('click', () => startLab(cur.id));
    
    $('#lab-print').addEventListener('click', () => window.print());
    $('#lab-sheet').addEventListener('click', () => printStudentSheets([cur]));
    openModal('modal-labs');
  }
  /* --- Fiches élèves imprimables (jamais de corrigé) --- */
  function sheetLines(n) {
    let h = '';
    for (let i = 0; i < n; i++) h += '<span></span>';
    return `<div class="sh-lines">${h}</div>`;
  }
  function studentSheetHtml(lab) {
    const rel = (lab.releves || [])
      .map((r) => `<tr><td>${esc(r[0])}</td><td class="sh-val"></td><td class="sh-unit">${esc(r[1] || '')}</td></tr>`)
      .join('');
    const steps = lab.steps
      .map(
        (st) =>
          `<li><h3>${esc(st.title)}</h3><div class="sh-text">${st.html || ''}</div>${st.question ? `<div class="sh-q"><b>Question.</b> ${st.question}</div>${sheetLines(4)}` : ''}</li>`
      )
      .join('');
    return `<section class="sheet">
      <header class="sh-head"><span>MicroWave, BLR &amp; VSAT Lab — Fiche élève</span><span>${esc(lab.num)} · ${esc(lab.duration || '2 h')}</span></header>
      <h1>${esc(lab.num)} — ${esc(lab.title)}</h1>
      ${lab.subtitle ? `<p class="sh-sub">${esc(lab.subtitle)}</p>` : ''}
      <table class="sh-id"><tr><td>Nom :</td><td></td><td>Prénom :</td><td></td></tr><tr><td>Classe :</td><td></td><td>Date :</td><td></td></tr><tr><td>Fichier sauvegardé :</td><td></td><td>Note :</td><td class="sh-note">/ 20</td></tr></table>
      ${lab.context ? `<h2>Contexte</h2><div class="sh-text">${lab.context}</div>` : ''}
      ${lab.objectives ? `<h2>Objectifs</h2><ul>${lab.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
      ${rel ? `<h2>Relevés de mesures</h2><p class="sh-hint">Complétez ce tableau au fur et à mesure du TP (valeurs lues dans l’inspecteur du simulateur).</p><table class="sh-rel"><thead><tr><th>Grandeur</th><th>Valeur mesurée</th><th>Unité</th></tr></thead><tbody>${rel}</tbody></table>` : ''}
      <h2>Travail demandé</h2><ol class="sh-steps">${steps}</ol>
      <h2>Synthèse</h2><p class="sh-hint">Rédigez en quelques lignes ce que vous retenez de ce TP.</p>${sheetLines(6)}
    </section>`;
  }
  /** Imprime une ou plusieurs fiches élèves (une par page), puis restaure l'affichage. */
  function printStudentSheets(labs) {
    if (!labs || !labs.length) return;
    let area = document.getElementById('print-sheets');
    if (!area) {
      area = document.createElement('div');
      area.id = 'print-sheets';
      document.body.appendChild(area);
    }
    poser(area, brut(labs.map(studentSheetHtml).join('')));
    document.body.classList.add('printing-sheets');
    const done = () => {
      document.body.classList.remove('printing-sheets');
      poser(area, '');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    stat('printSheet');
    log(`Fiche${labs.length > 1 ? 's' : ''} élève prête${labs.length > 1 ? 's' : ''} à imprimer (${labs.map((l) => l.num).join(', ')}).`, 'info');
    window.print();
  }

  /** Vrai si des corrigés enseignant sont présents (absents dans la version élève). */
  function hasAnswerKeys() {
    return TEACHER && labsList().some((l) => l.answerKey || (l.steps || []).some((st) => st.answer));
  }
  function bindActTabs(nav) {
    $$('[data-acttab]', nav).forEach((b) => b.addEventListener('click', () => openLabs(undefined, b.dataset.acttab)));
  }
  

  function startLab(id, opts = {}) {
    if (lockedMsg()) return;
    const lab = findActivity(id);
    if (!lab) return;
    const tuto = isTutorial(lab);
    const sol = !!opts.solution && typeof lab.solution === 'function';
    const what = tuto ? `le tutoriel ${lab.num}` : sol ? `la correction du ${lab.num}` : `la topologie du ${lab.num}`;
    if (S.topo.nodes.length && !confirm(`Démarrer ${what} ? La topologie actuelle sera remplacée (pensez à la sauvegarder).`)) return;
    S.stats = {};
    S.lastPing = null;
    pushHistory();
    let topo = typeof lab.build === 'function' ? lab.build(API) : lab.topology;
    if (sol) topo = lab.solution(topo) || topo;
    topo.settings = Object.assign({ title: `${lab.num} — ${lab.title}${sol ? ' (correction)' : ''}`, labId: lab.id }, topo.settings || {});
    loadTopology(topo);
    if (lab.mode) setMode(lab.mode);
    else setMode('design');
    S.lab = lab;
    S.labStep = 0;
    S.journal = [];
    if (lab.faults && !sol) {
      const done = randomFaults(lab.faults.count || 3, { kinds: lab.faults.kinds || null });
      log(`🚨 Centre de supervision : ${done.length} incident(s) en cours sur le réseau. À vous de les localiser et de les corriger.`, 'error');
    }
    closeModals();
    $('#lab-coach').hidden = false;
    $('#lab-coach').classList.remove('minimized');
    renderCoach();
    log(`▶ ${tuto ? 'Tutoriel ' : ''}${lab.num} démarré : ${lab.title}`, 'ok');
    if (sol) log(`🔑 Topologie de correction du ${lab.num} : ${lab.solutionNote || 'état attendu en fin de TP'}`, 'warn');
  }
  /** Charge un exemple de la bibliothèque (réseau prêt à explorer, sans consignes). */
  function startExample(id) {
    if (lockedMsg()) return;
    const ex = ((MBV.Labs && MBV.Labs.examples) || []).find((e) => e.id === id);
    if (!ex) return;
    if (S.topo.nodes.length && !confirm(`Charger l’exemple « ${ex.title} » ? La topologie actuelle sera remplacée (pensez à la sauvegarder).`)) return;
    pushHistory();
    closeLab();
    const topo = ex.build();
    topo.settings = Object.assign({ title: `Exemple — ${ex.title}` }, topo.settings || {}, { labId: null });
    loadTopology(topo);
    setMode(ex.mode || 'design');
    S.journal = [];
    closeModals();
    log(`📂 Exemple chargé : ${ex.title}.`, 'ok');
    stat('example_' + ex.id);
  }
  function closeLab() {
    S.lab = null;
    $('#lab-coach').hidden = true;
  }
  function renderCoach() {
    const lab = S.lab;
    if (!lab) return;
    const step = lab.steps[S.labStep];
    $('#coach-badge').textContent = lab.num;
    $('#coach-title').textContent = lab.title;
    $('#coach-progress').textContent = `Étape ${S.labStep + 1} / ${lab.steps.length}`;
    $('#coach-prev').disabled = S.labStep === 0;
    $('#coach-next').textContent = S.labStep === lab.steps.length - 1 ? 'Terminer ✔' : 'Étape suivante ▶';
    const h = [html`<h4>${step.title}</h4>${brut(step.html || '')}`];
    if (step.question) h.push(html`<div class="question">❓ ${brut(step.question)}</div>`);
    if (S.teacher && step.answer) h.push(html`<div class="answer"><div class="answer-title">✔ Corrigé (enseignant)</div>${brut(step.answer)}</div>`);
    if (S.examActive) {
      $('#coach-next').classList.remove('ready');
      h.push(html`<div class="check ko">Examen en cours : la vérification automatique est masquée. Vos résultats seront évalués à la remise de la copie.</div>`);
    } else if (typeof step.check === 'function') {
      let res;
      try {
        res = step.check(API);
      } catch (err) {
        res = { ok: false, msg: 'Vérification impossible : ' + err.message };
      }
      if (typeof res === 'boolean') res = { ok: res, msg: res ? 'Objectif atteint.' : 'Objectif non atteint pour le moment.' };
      h.push(html`<div class="check ${res.ok ? 'ok' : 'ko'}">${res.ok ? '✔' : '…'} ${res.msg || ''}</div>`);
      $('#coach-next').classList.toggle('ready', !!res.ok);
    } else $('#coach-next').classList.remove('ready');
    poser($('#coach-body'), h);
  }
  function evaluateLab() {
    // Examen : les étapes atteintes sont enregistrées en silence (acquises définitivement)
    if (S.examActive && S.lab && MBV.Exam && typeof MBV.Exam.onProgress === 'function') {
      const r = API.evaluateSteps(S.lab.id, { topology: false });
      if (r) MBV.Exam.onProgress(S.lab.id, r.steps);
    }
    if (S.lab && !$('#lab-coach').hidden) renderCoach();
  }
  function initCoach() {
    $('#coach-prev').addEventListener('click', () => {
      if (S.labStep > 0) S.labStep--;
      renderCoach();
    });
    $('#coach-next').addEventListener('click', () => {
      if (!S.lab) return;
      if (S.labStep < S.lab.steps.length - 1) {
        S.labStep++;
        const st = S.lab.steps[S.labStep];
        if (st.onEnter) {
          try {
            st.onEnter(API);
          } catch (err) {
            console.error(err);
          }
        }
        renderCoach();
      } else {
        if (isTutorial(S.lab)) {
          log(`✔ Tutoriel ${S.lab.num} terminé : ${S.lab.title}.`, 'ok');
          toast(`Tutoriel ${S.lab.num} terminé : bravo !`, 'ok');
        } else {
          log(`✔ ${S.lab.num} terminé. Pensez à sauvegarder votre topologie et à répondre aux questions dans votre compte rendu.`, 'ok');
          toast('TP terminé : bravo !', 'ok');
        }
        closeLab();
      }
    });
    $('#coach-close').addEventListener('click', closeLab);
    $('#coach-min').addEventListener('click', () => $('#lab-coach').classList.toggle('minimized'));
    // Déplacement du panneau
    const head = $('.coach-head');
    let d = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = $('#lab-coach').getBoundingClientRect();
      d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      head.setPointerCapture(e.pointerId);
      head.classList.add('dragging');
    });
    head.addEventListener('pointermove', (e) => {
      if (!d) return;
      const c = $('#lab-coach');
      c.style.left = U.clamp(e.clientX - d.dx, 0, window.innerWidth - 120) + 'px';
      c.style.top = U.clamp(e.clientY - d.dy, 0, window.innerHeight - 60) + 'px';
    });
    head.addEventListener('pointerup', () => {
      d = null;
      head.classList.remove('dragging');
    });
  }

  /* --- Documentation (docs.js : guide, instruments, fiches ; labs.js : cours) --- */
  let docState = { chap: null, q: '' };
  function docChapters() {
    if (MBV.Docs && Array.isArray(MBV.Docs.chapters)) return MBV.Docs.chapters;
    return MBV.Course && Array.isArray(MBV.Course.chapters) ? MBV.Course.chapters : [];
  }
  const docText = (c) => [c.title, c.intro || ''].concat((c.sections || []).map((s) => s.title + ' ' + s.html)).join(' ').replace(/<[^>]+>/g, ' ');
  const docNorm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  /** Ouvre la documentation sur un chapitre (et éventuellement une section). */
  function openDocs(chapterId, sectionId) {
    const chapters = docChapters();
    const nav = $('#docs-toc');
    const content = $('#docs-content');
    if (!chapters.length) {
      poser(nav, '');
      poser(content, html`<p>La documentation n’est pas chargée (fichiers <code>labs.js</code> / <code>docs.js</code> absents).</p>`);
      openModal('modal-docs');
      return;
    }
    const cur = chapters.find((c) => c.id === chapterId) || chapters.find((c) => c.id === docState.chap) || chapters[0];
    docState.chap = cur.id;
    renderDocsNav();
    poser(content, html`<div class="small-muted doc-group">${cur.group || ''}</div><h2>${cur.title}</h2>${brut(cur.intro || '')}${(cur.sections || []).map((s) => html`<section id="doc-${s.id}"><h3>${s.title}</h3>${brut(s.html)}</section>`)}`);
    content.scrollTop = 0;
    $$('a[data-doc]', content).forEach((x) =>
      x.addEventListener('click', (e) => {
        e.preventDefault();
        openDocs(x.dataset.doc, x.dataset.sec);
      })
    );
    const unlock = $('form[data-formation-unlock]', content);
    if (unlock) bindFormationUnlock(unlock);
    openModal('modal-docs');
    if (sectionId) {
      const t = document.getElementById('doc-' + sectionId);
      if (t) t.scrollIntoView({ block: 'start' });
    }
    stat('doc_' + cur.id);
  }
  /* --- Formation réservée : contenu chiffré (AES-GCM, clé PBKDF2), déchiffré dans le navigateur --- */
  const FORM_STORE = 'mbv-formation-cle';
  const b64u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function formationOpen(key) {
    const enc = MBV.FormationEnc;
    const [iv, ct] = enc.blob.split('.');
    const src = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u8(iv) }, key, b64u8(ct)));
    new Function(src)(); // le module source définit MBV.Formation
    if (!MBV.Formation) throw new Error('formation illisible');
    MBV.Docs.rebuild();
  }
  async function formationKey(password) {
    const enc = MBV.FormationEnc;
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64u8(enc.salt), iterations: enc.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  function forgetFormationKey() {
    try {
      sessionStorage.setItem(FORM_STORE, '');
    } catch (x) {
      /* stockage indisponible */
    }
  }
  function bindFormationUnlock(form) {
    const err = form.querySelector('.f-unlock-err');
    const btn = form.querySelector('button');
    if (!window.crypto || !crypto.subtle) {
      err.textContent = 'Navigateur trop ancien : utilisez une version récente de Chrome, Edge ou Firefox.';
      btn.disabled = true;
      return;
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      form.pending = tryUnlock(); // promesse exposée (tests)
    });
    async function tryUnlock() {
      btn.disabled = true;
      err.textContent = '';
      try {
        const key = await formationKey(form.querySelector('input[type=password]').value);
        await formationOpen(key);
        const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
        try {
          sessionStorage.setItem(FORM_STORE, JSON.stringify({ salt: MBV.FormationEnc.salt, key: btoa(String.fromCharCode(...raw)) }));
        } catch (x) {
          /* stockage indisponible : le mot de passe sera redemandé */
        }
        log('🔓 Formation déverrouillée pour cette session.', 'ok');
        stat('formationUnlock');
        openDocs('formation-programme');
      } catch (x) {
        btn.disabled = false;
        err.textContent = 'Mot de passe incorrect.';
      }
    }
  }
  /** Au démarrage : formation déjà déverrouillée dans cette session du navigateur ? */
  async function formationResume() {
    if (!MBV.FormationEnc || MBV.Formation || !window.crypto || !crypto.subtle) return;
    let o = null;
    try {
      o = JSON.parse(sessionStorage.getItem(FORM_STORE) || 'null');
    } catch (x) {
      return;
    }
    if (!o || o.salt !== MBV.FormationEnc.salt) return;
    try {
      await formationOpen(await crypto.subtle.importKey('raw', b64u8(o.key), 'AES-GCM', false, ['decrypt']));
    } catch (x) {
      forgetFormationKey();
    }
  }
  /** Sommaire par rubriques ; filtré par la recherche. */
  function renderDocsNav() {
    const chapters = docChapters();
    const nav = $('#docs-toc');
    const q = docNorm(docState.q.trim());
    const list = q ? chapters.filter((c) => docNorm(docText(c)).includes(q)) : chapters;
    const groups = [];
    for (const c of list) {
      const g = c.group || 'Documentation';
      let e = groups.find((x) => x.g === g);
      if (!e) groups.push((e = { g, items: [] }));
      e.items.push(c);
    }
    poser(nav, groups.length
      ? groups
          .map(
            (e) =>
              html`<div class="nav-group">${e.g}</div>${e.items
                .map((c) => {
                  const active = c.id === docState.chap;
                  const secs = (c.sections || []).filter((s) => !q || docNorm(s.title + ' ' + s.html.replace(/<[^>]+>/g, ' ')).includes(q));
                  return html`<button class="nav-item ${active ? 'active' : ''}" data-chap="${(c.id)}">${(c.title)}</button>${active || q ? secs.map((s) => html`<button class="nav-item nav-sub" data-chap="${(c.id)}" data-sec="${(s.id)}">${(s.title)}</button>`) : ''}`;
                })}`
          )
          
      : html`<p class="small-muted">Aucun résultat.</p>`);
    $$('[data-chap]', nav).forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.sec && b.dataset.chap === docState.chap) {
          const t = document.getElementById('doc-' + b.dataset.sec);
          if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else openDocs(b.dataset.chap, b.dataset.sec);
      })
    );
  }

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
    fondEtat: () => ({ legende: fond.legende && { zMin: fond.legende.zMin, zMax: fond.legende.zMax, graduations: fond.legende.graduations.map((g) => g.z), visible: !$('#fond-legende').hidden }, message: fond.message, courbes: fond.courbes && Object.assign({}, fond.courbes), image: !!fond.img }),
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
    checkTeacherCode: (code) => false,
    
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
    
    $('#st-edition').textContent = TEACHER ? 'Version enseignant' : 'Version élève';
    
    $('#st-edition').title = TEACHER ? 'Version complète : corrigés des TP (code enseignant), création et correction des examens. Ne pas distribuer aux élèves.' : 'Version élève : sans corrigés des TP ni outils de l’examinateur.';
    requestAnimationFrame(animLoop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
