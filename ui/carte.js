/* =====================================================================
 * ui/carte.js — carte du canevas : quadrillage, échelle, coordonnées, règle, fond de carte, tuiles OSM
 * MicroWave, BLR & VSAT Lab
 *
 * Affichage seulement (aucun calcul modifié) : quadrillage géographique ou UTM, échelle et nord, coordonnées et
 * altitude sous la souris, outil Règle et profil rapide, fond hors ligne (relief, courbes, carte importée,
 * paquet OSM) et fond OpenStreetMap en ligne (réglage du poste, désactivé par défaut, arrêté pendant un examen).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.carte = function (ctx) {
  const { tard, S, $, html, brut, poser, fmt, anchorOf, clear, currentTheme, el, fenetreSuivie, geoOf, groundOf, HORIZON_Y, kmPerPx, kpi, L, log, lsGetE, lsSetE, M, MOT, nodeById, num, openDialog, profileChartSvg, profilVerdict, renderBackground, RP, siteHeightM, siteOf, stat, suivreFenetre, terrainPreparer, toast, U, visibleWorld } = ctx;
  const anchorFromWorld = (...a) => tard.anchorFromWorld(...a); // liaison tardive : ui/interactions.js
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

  return { angleCourt, dessinerQuadrillage, dessinerEchelle, carteUi, majCoords, changerFormatCoord, regleClic, renderRegle, fond, fondActif, planifierFond, fondEtatTexte, rendreFond, OSM_CLE, OSM_URL_CLE, tuiles, osmUrl, planifierTuiles, viderTuiles };
  };
})(window);
