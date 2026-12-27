/* =====================================================================
 * ui/canevas.js — dessin du réseau sur le canevas
 * MicroWave, BLR & VSAT Lab
 *
 * Sites et équipements (icônes, sous-titres), liaisons colorées selon leur état, faisceaux des antennes actives,
 * empreintes Direct-to-Device, rendu regroupé et animation des paquets IP / VLAN / MPLS.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.canevas = function (ctx) {
  const { S, $, fmt, anchorOf, applyView, CATALOG, catOf, changer, clear, D2, d2dMoving, el, failed, faultOf, groundOf, hasMovingSat, heightOf, isEndpoint, isHidden, isSite, kmPerPx, L, linkName, MEDIUM_LABEL, MOT, nodeById, num, OBST_PX_PER_M, onRoute, RADIO_MEDIA, rain, routeEnd, RP, siteHeightM, siteOf, sizeOf, TOWER_MAX_M, TOWER_MIN_M, U, updateClockUi, vpos, FLOOR_PX, MAST_PX_PER_M, tard } = ctx;
  const aimTransform = (...a) => tard.aimTransform(...a); // liaison tardive : ui/inspecteur.js
  const antenneCfg = (...a) => tard.antenneCfg(...a); // liaison tardive : ui/champs.js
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

  return { polar, render, scheduleRender, vlanColor, animLoop };
  };
})(window);
