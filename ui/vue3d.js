/* =====================================================================
 * ui/vue3d.js — vue 3D du relief et du réseau (vue3d.js)
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre WebGL : relief des tuiles du poste, réseau (export Google Earth), zones de Fresnel, étiquettes, clic et
 * bulle, survol d'un bond, image PNG, image hors page pour le dossier ; abonnée tant qu'elle est ouverte.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.vue3d = function (ctx) {
  const { S, $, html, poser, fmt, activateInspectorTab, closeModals, computeAll, geoOf, groundOf, HORIZON_Y, isSite, libelleSourceMnt, log, M, MOT, openModal, render, renderInspector, select, stat, suivreFenetre, toast, visibleWorld } = ctx;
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

  return { v3d, openVue3d, v3dDessinerMaintenant, exportVue3dPng, imageVue3d, v3dClic, v3dBrancher };
  };
})(window);
