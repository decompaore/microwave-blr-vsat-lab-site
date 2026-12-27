/* =====================================================================
 * ui/depannage.js — pannes et mode Dépannage
 * MicroWave, BLR & VSAT Lab
 *
 * Pannes du mode Dépannage (pannes.js) : effets, voyants, interventions, journal de l'élève ; outils de
 * l'enseignant (tirage, révéler, réparer : entre marqueurs). Une panne cachée n'est jamais nommée.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.depannage = function (ctx) {
  const { tard, enseignant, S, $, html, poser, esc, cableCut, changer, clockTxt, D2, faultCtx, faultOf, fhLinkOfNode, healthSignature, hw, isD2dTerm, isDead, linkName, log, neighborOfType, neighbors, nodeById, num, onRoute, PN, pushHistory, RADIO_MEDIA, routePos, stat, tirerPannes, toast, worse } = ctx;
  const antenneCfg = (...a) => tard.antenneCfg(...a); // liaison tardive : ui/champs.js
  const primaryRadioLink = (...a) => tard.primaryRadioLink(...a); // liaison tardive : ui/inspecteur.js
  /** Barre des pannes (version enseignant) : mise à jour par la barre d’état, qui est dans un autre module. */
  const appelerFaultBar = () => {
    if (pannesEnseignant) pannesEnseignant.barre();
  };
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

  /** Outils de l'enseignant (mode Diagnostic : tirage, révéler, réparer, encadré « Pannes ») : ui/enseignant/pannes.js ; null dans les paquets élève et examen. */
  const pannesEnseignant = enseignant('pannes', { $, html, poser, changer, faultCtx, faultOf, healthSignature, linkName, log, num, PN, pushHistory, randomFaults, S, stat, toast, worse });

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


  return { appelerFaultBar, vpos, hasMovingSat, setClock, updateClockUi, randomFaults, journalAdd, hopOf, recordMeasure, intervene, interventionBox, ledsFor, ledsHtml, pannesEnseignant};
  };
})(window);
