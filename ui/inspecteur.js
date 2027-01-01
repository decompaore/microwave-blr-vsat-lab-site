/* =====================================================================
 * ui/inspecteur.js — inspecteur : formulaires, propriétés et réglages du projet
 * MicroWave, BLR & VSAT Lab
 *
 * Formulaires (renderForm), modifications des champs (historique, pylônes, immeubles, pointage), onglets de
 * l'inspecteur, propriétés d'un équipement ou d'une liaison, réglages du projet (propagation, fond, OSM,
 * fichiers du poste, révisions).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.inspecteur = function (ctx) {
  const { S, $, $$, html, brut, poser, esc, fmt, activerRecalage, CATALOG, changer, clampPos, climate, deleteLink, deleteNode, differer, dtResume, fieldsFor, fondActif, fondEtatTexte, geoOf, interventionBox, ipaneProps, isD2dTerm, isEndpoint, isSite, journalAdd, jrnResume, ledsHtml, linkById, linkFieldsFor, linkName, log, lsGetE, lsSetE, MEDIUM_LABEL, mesResume, MOUNTABLE, neighborOfType, neighbors, nodeById, num, openJournaux, openMesures, openParcours, OSM_CLE, OSM_URL_CLE, osmUrl, planifierTuiles, PN, PROJET, pushHistory, RADIO_MEDIA, radioLinksOf, REF, render, renderBackground, renderBudget, renderNetworkPane, renderProfile, RP, setTool, siteHeightM, siteOf, stat, suivreFenetre, toast, TOWER_MAX_M, TOWER_MIN_M, tuiles, U, updateStatusBar, viderTuiles, vpos, tard, pannesEnseignant, } = ctx;
  const lireCodeEnseignant = () => tard.codeEnseignant; // liaison tardive (objet) : ui/activites.js
  const exporterSites = (...a) => tard.exporterSites(...a); // liaison tardive : ui/sites.js
  const importerSites = (...a) => tard.importerSites(...a); // liaison tardive : ui/sites.js
  const catResume = (...a) => tard.catResume(...a); // liaison tardive : ui/catalogues.js
  const openCartes = (...a) => tard.openCartes(...a); // liaison tardive : ui/fond.js
  const openCartesUit = (...a) => tard.openCartesUit(...a); // liaison tardive : ui/cartes-uit.js
  const openCatalogues = (...a) => tard.openCatalogues(...a); // liaison tardive : ui/catalogues.js
  const openMimo = (...a) => tard.openMimo(...a); // liaison tardive : ui/mimo.js
  const openRevisions = (...a) => tard.openRevisions(...a); // liaison tardive : ui/revisions.js
  const openTerrain = (...a) => tard.openTerrain(...a); // liaison tardive : ui/altitudes.js
  const openVerifier = (...a) => tard.openVerifier(...a); // liaison tardive : ui/verifier.js
  const planifierRevResume = (...a) => tard.planifierRevResume(...a); // liaison tardive : ui/revisions.js
  const reglerFond = (...a) => tard.reglerFond(...a); // liaison tardive : ui/fond.js
  const remplirChoixCartes = (...a) => tard.remplirChoixCartes(...a); // liaison tardive : ui/fond.js
  const revResume = (...a) => tard.revResume(...a); // liaison tardive : ui/revisions.js
  const terrainResume = (...a) => tard.terrainResume(...a); // liaison tardive : ui/altitudes.js
  const uitResume = (...a) => tard.uitResume(...a); // liaison tardive : ui/cartes-uit.js
  // Réglages de la fenêtre d'exposition (état de l'interface, jamais enregistré)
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
    if (pannesEnseignant && S.mode === 'diag' && !S.examActive) ipaneProps.appendChild(pannesEnseignant.boite(n));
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
    if (pannesEnseignant && S.mode === 'diag' && !S.examActive) ipaneProps.appendChild(pannesEnseignant.boite(l));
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
    if (lireCodeEnseignant()) teacherHtml = lireCodeEnseignant().reglagesHtml();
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
      <div class="field"><label>Relief des cellules 4G / 5G</label><div class="inline"><input type="checkbox" id="set-diff-cellules" ${st.diffractionCellules ? 'checked' : ''}><span class="small-muted">ajouter la diffraction due au relief (collines, MNT)</span></div></div>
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
    if (lireCodeEnseignant()) lireCodeEnseignant().brancherReglages();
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
    $('#set-diff-cellules').addEventListener('change', (e) => {
      pushHistory();
      if (e.target.checked) S.topo.settings.diffractionCellules = true;
      else delete S.topo.settings.diffractionCellules;
      stat('diffraction_cellules');
      changer('reglage');
      log(e.target.checked ? 'Cellules 4G / 5G : diffraction due au relief ajoutée (affaiblissement des collines ou du relief réel au-delà de celui d’une Terre lisse ; immeubles et forêts déjà dans le modèle).' : 'Cellules 4G / 5G : modèle statistique seul (terrain supposé plat).', 'info');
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

  return { setTowerHeight, setBuildingFloors, aimTransform, mountMaxHeight, mountHint, renderInspector, primaryRadioLink, issuesBlock };
  };
})(window);
