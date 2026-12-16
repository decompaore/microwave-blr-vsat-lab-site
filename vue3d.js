/* =====================================================================
 * MicroWave, BLR & VSAT Lab — vue3d.js
 *
 * Vue 3D du relief (Google Earth, partie B, étape 4), sans bibliothèque et
 * sans réseau : le relief est tiré des tuiles d'altitudes du poste (ou du
 * terrain d'exercice) et dessiné en WebGL.
 *
 *   - emprise(points)          zone carrée autour des points { lat, lon }
 *   - versLocal / versGeo      plan local (x vers l'est, z vers le sud, m)
 *   - maillage(o)              grille du relief : positions, couleurs
 *                              (palette de la carte et éclairage), indices
 *   - matrices de la caméra    perspective, regarder, multiplier, projeter
 *   - caméra en orbite         orbite, cameraInitiale, tourner, zoomer,
 *                              deplacer, matrices
 *   - scene(d, m)              réseau (données de l'export Google Earth) :
 *                              mâts, rayons, zones de Fresnel, secteurs,
 *                              pointage, étiquettes, éléments cliquables
 *   - Rendu                    dessin WebGL sur un canevas reçu
 *
 * Repère de la scène : x vers l'est, y vers le haut, z vers le sud (repère
 * direct), en mètres, origine au centre de l'emprise. L'altitude affichée
 * est exagérée au-dessus de l'altitude la plus basse ; la courbure de la
 * Terre abaisse les points éloignés du centre de d² / 2R (Terre réelle).
 *
 * Aucun accès à la page : le canevas est reçu par Rendu. Affichage seul :
 * aucun résultat de calcul ne dépend de ce module.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  const R_TERRE = 6371008.8; // rayon moyen (m)
  const DEG = Math.PI / 180;
  const N_DEFAUT = 241; // points par côté de la grille
  const N_MAX = 241; // 241² = 58 081 sommets : indices sur 16 bits
  const COTE_MIN_M = 3000;
  const COTE_MAX_M = 200000;
  const EXAGERATIONS = [1, 1.5, 2, 3, 5, 10];
  const EAU = [72, 118, 168]; // mer et plans d'eau à 0 m des MNT
  const SOLEIL = (() => {
    // Soleil au nord-ouest, 45° de hauteur (comme l'ombrage de la carte)
    const v = [-0.5, Math.SQRT1_2, -0.5];
    return v;
  })();

  /* ------------------------------------------------------------------
   * 1. EMPRISE ET PLAN LOCAL
   * ------------------------------------------------------------------ */
  /**
   * Zone carrée centrée sur les points { lat, lon } (marge de 25 % de chaque côté, 3 km au moins, 200 km au plus).
   * @returns {{ lat0, lon0, coteM, sud, nord, ouest, est, reduite: boolean }} ou null sans point
   */
  function emprise(points, o = {}) {
    const p = (points || []).filter((q) => q && Number.isFinite(q.lat) && Number.isFinite(q.lon));
    if (!p.length) return null;
    const lats = p.map((q) => q.lat);
    const lons = p.map((q) => q.lon);
    const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
    const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
    const kx = R_TERRE * Math.cos(lat0 * DEG) * DEG;
    const ky = R_TERRE * DEG;
    const larg = (Math.max(...lons) - Math.min(...lons)) * kx;
    const haut = (Math.max(...lats) - Math.min(...lats)) * ky;
    const marge = Number.isFinite(o.marge) ? o.marge : 0.25;
    const brut = Math.max(larg, haut) * (1 + 2 * marge);
    const coteM = Math.min(COTE_MAX_M, Math.max(o.coteMinM || COTE_MIN_M, brut));
    const dLat = coteM / 2 / ky;
    const dLon = coteM / 2 / kx;
    return { lat0, lon0, coteM, sud: lat0 - dLat, nord: lat0 + dLat, ouest: lon0 - dLon, est: lon0 + dLon, reduite: brut > COTE_MAX_M };
  }
  /** Point { lat, lon } → plan local [x (est), z (sud)] en mètres (projection équirectangulaire autour du centre). */
  function versLocal(e, lat, lon) {
    return [R_TERRE * Math.cos(e.lat0 * DEG) * (lon - e.lon0) * DEG, -R_TERRE * (lat - e.lat0) * DEG];
  }
  /** Plan local [x, z] → { lat, lon }. */
  function versGeo(e, x, z) {
    return { lat: e.lat0 - z / (R_TERRE * DEG), lon: e.lon0 + x / (R_TERRE * Math.cos(e.lat0 * DEG) * DEG) };
  }
  /** Abaissement dû à la courbure de la Terre à la distance d (m) du centre : d² / 2R. */
  const chute = (x, z) => (x * x + z * z) / (2 * R_TERRE);

  /* ------------------------------------------------------------------
   * 2. MAILLAGE DU RELIEF
   * ------------------------------------------------------------------ */
  /**
   * Grille du relief. o :
   *   emprise        (emprise)
   *   altitude       (lat, lon) → altitude (m) ou null
   *   n              points par côté (241 par défaut et au plus)
   *   palette        palette de la carte ('hypsometrique' par défaut, 'etiree', 'gris')
   *   exageration    exagération verticale (1 par défaut)
   *   courbure       true par défaut : courbure de la Terre réelle
   *   solDefaut      altitude des points sans donnée (0 par défaut ; sans aucune donnée : sol plat à cette altitude)
   *   ombrage        exagération des pentes pour l'éclairage seulement (comme l'ombrage de la carte ; 1 par défaut)
   *   eau            true par défaut : altitude ≤ 0 lue dans les tuiles (mer des MNT) teintée en bleu
   * @returns {{ n, pasM, coteM, positions: Float32Array, couleurs: Float32Array, indices: Uint16Array,
   *   plage: { zMin, zMax }, manquants, sansRelief, exageration, courbure, zBase, versScene, solScene }}
   */
  function maillage(o) {
    const e = o.emprise;
    const n = Math.max(2, Math.min(N_MAX, Math.round(o.n || N_DEFAUT)));
    const exag = Number.isFinite(o.exageration) && o.exageration > 0 ? o.exageration : 1;
    const courbure = o.courbure !== false;
    const sol0 = Number.isFinite(o.solDefaut) ? o.solDefaut : 0;
    const L = e.coteM;
    const pas = L / (n - 1);
    const h = new Float64Array(n * n);
    const lu = new Uint8Array(n * n); // 1 : altitude lue dans les tuiles
    let manquants = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const g = versGeo(e, -L / 2 + i * pas, -L / 2 + j * pas);
        const z = o.altitude ? o.altitude(g.lat, g.lon) : null;
        if (z === null || z === undefined || !Number.isFinite(z)) {
          h[j * n + i] = NaN;
          manquants++;
        } else {
          h[j * n + i] = z;
          lu[j * n + i] = 1;
          if (z < zMin) zMin = z;
          if (z > zMax) zMax = z;
        }
      }
    }
    const sansRelief = manquants === n * n;
    if (sansRelief) zMin = zMax = sol0;
    for (let k = 0; k < h.length; k++) if (Number.isNaN(h[k])) h[k] = sol0;
    zMin = Math.min(zMin, manquants ? sol0 : zMin);
    zMax = Math.max(zMax, manquants ? sol0 : zMax);
    const zBase = zMin;
    const plage = { zMin, zMax };
    // Hauteur dans la scène d'une altitude h au point (x, z) du plan local
    const yDe = (alt, x, z) => zBase + (alt - zBase) * exag - (courbure ? chute(x, z) : 0);
    const positions = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = -L / 2 + i * pas;
        const z = -L / 2 + j * pas;
        positions[3 * k] = x;
        positions[3 * k + 1] = yDe(h[k], x, z) - zBase; // scène : 0 = altitude la plus basse (précision des flottants)
        positions[3 * k + 2] = z;
      }
    }
    // Couleurs : palette de la carte × éclairage de la pente affichée (normale par différences centrées)
    const C = MBV.Carte;
    const omb = Number.isFinite(o.ombrage) && o.ombrage >= 0 ? o.ombrage : 1;
    const eau = o.eau !== false;
    const couleurs = new Float32Array(n * n * 3);
    const Y = (i, j) => positions[3 * (Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))) + 1];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const dx = (Y(i + 1, j) - Y(i - 1, j)) / ((Math.min(n - 1, i + 1) - Math.max(0, i - 1)) * pas);
        const dz = (Y(i, j + 1) - Y(i, j - 1)) / ((Math.min(n - 1, j + 1) - Math.max(0, j - 1)) * pas);
        // Normale (−dy/dx, 1, −dy/dz) normalisée
        const ex = dx * omb;
        const ez = dz * omb;
        const nn = Math.hypot(ex, 1, ez);
        const lum = Math.max(0, (-ex * SOLEIL[0] + SOLEIL[1] - ez * SOLEIL[2]) / nn);
        const f = 0.3 + 0.7 * lum;
        const c = eau && h[k] <= 0 && lu[k] ? EAU : C ? C.couleurAltitude(h[k], o.palette, plage) : [150, 150, 150];
        couleurs[3 * k] = Math.min(1, (c[0] / 255) * f);
        couleurs[3 * k + 1] = Math.min(1, (c[1] / 255) * f);
        couleurs[3 * k + 2] = Math.min(1, (c[2] / 255) * f);
      }
    }
    const indices = new Uint16Array((n - 1) * (n - 1) * 6);
    let t = 0;
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices[t++] = a;
        indices[t++] = c;
        indices[t++] = b;
        indices[t++] = b;
        indices[t++] = c;
        indices[t++] = d;
      }
    }
    /** Altitude (m) au point (lat, lon) → [x, y, z] de la scène (même exagération et même courbure que le relief). */
    const versScene = (lat, lon, alt) => {
      const [x, z] = versLocal(e, lat, lon);
      return [x, yDe(alt, x, z) - zBase, z];
    };
    /** Sol de la scène (interpolation bilinéaire de la grille) au point (x, z), ou null hors de la grille. */
    const solScene = (x, z) => {
      const fi = (x + L / 2) / pas;
      const fj = (z + L / 2) / pas;
      if (!(fi >= 0 && fj >= 0 && fi <= n - 1 && fj <= n - 1)) return null;
      const i = Math.min(n - 2, Math.floor(fi));
      const j = Math.min(n - 2, Math.floor(fj));
      const u = fi - i;
      const v = fj - j;
      return (1 - u) * (1 - v) * Y(i, j) + u * (1 - v) * Y(i + 1, j) + (1 - u) * v * Y(i, j + 1) + u * v * Y(i + 1, j + 1);
    };
    return { n, pasM: pas, coteM: L, positions, couleurs, indices, plage, manquants, sansRelief, exageration: exag, courbure, zBase, versScene, solScene };
  }

  /* ------------------------------------------------------------------
   * 3. MATRICES (4 × 4, colonnes successives, comme WebGL)
   * ------------------------------------------------------------------ */
  function perspective(fovy, aspect, proche, loin) {
    const f = 1 / Math.tan(fovy / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (loin + proche) / (proche - loin);
    m[11] = -1;
    m[14] = (2 * loin * proche) / (proche - loin);
    return m;
  }
  const soustraire = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vectoriel = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const scalaire = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const normer = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  /** Matrice de vue : œil, point visé, verticale. */
  function regarder(oeil, cible, haut = [0, 1, 0]) {
    const z = normer(soustraire(oeil, cible));
    const x = normer(vectoriel(haut, z));
    const y = vectoriel(z, x);
    const m = new Float32Array(16);
    m[0] = x[0];
    m[4] = x[1];
    m[8] = x[2];
    m[1] = y[0];
    m[5] = y[1];
    m[9] = y[2];
    m[2] = z[0];
    m[6] = z[1];
    m[10] = z[2];
    m[12] = -scalaire(x, oeil);
    m[13] = -scalaire(y, oeil);
    m[14] = -scalaire(z, oeil);
    m[15] = 1;
    return m;
  }
  /** Produit a × b. */
  function multiplier(a, b) {
    const m = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return m;
  }
  /** Point [x, y, z] de la scène → { x, y } en pixels (origine en haut à gauche), devant : point devant la caméra. */
  function projeter(mvp, p, largeur, hauteur) {
    const x = mvp[0] * p[0] + mvp[4] * p[1] + mvp[8] * p[2] + mvp[12];
    const y = mvp[1] * p[0] + mvp[5] * p[1] + mvp[9] * p[2] + mvp[13];
    const w = mvp[3] * p[0] + mvp[7] * p[1] + mvp[11] * p[2] + mvp[15];
    if (!(w > 1e-9)) return { x: NaN, y: NaN, devant: false };
    return { x: ((x / w + 1) / 2) * largeur, y: ((1 - y / w) / 2) * hauteur, devant: true };
  }

  /* ------------------------------------------------------------------
   * 4. CAMÉRA EN ORBITE
   * ------------------------------------------------------------------
   * c = { cible [x, y, z], distance (m), azimutDeg (direction du regard, 0 = vers le nord, 90 = vers l'est),
   *       elevationDeg (inclinaison du regard sous l'horizontale, 5 à 89°) }
   */
  const EL_MIN = 5;
  const EL_MAX = 89;
  /** Position de l'œil. */
  function orbite(c) {
    const az = c.azimutDeg * DEG;
    const el = c.elevationDeg * DEG;
    const d = [Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)];
    return [c.cible[0] - d[0] * c.distance, c.cible[1] - d[1] * c.distance, c.cible[2] - d[2] * c.distance];
  }
  /** Vue d'ensemble du maillage : regard vers le nord-nord-est, incliné de 35°. */
  function cameraInitiale(m) {
    const y = m.solScene(0, 0);
    return { cible: [0, Number.isFinite(y) ? y : 0, 0], distance: 1.15 * m.coteM, azimutDeg: 20, elevationDeg: 35, coteM: m.coteM };
  }
  const borner = (v, a, b) => Math.max(a, Math.min(b, v));
  function tourner(c, dAzDeg, dElDeg) {
    return Object.assign({}, c, { azimutDeg: (((c.azimutDeg + dAzDeg) % 360) + 360) % 360, elevationDeg: borner(c.elevationDeg + dElDeg, EL_MIN, EL_MAX) });
  }
  /** Zoom : f < 1 rapproche. Distance de 30 m à 4 fois le côté de l'emprise. */
  function zoomer(c, f) {
    return Object.assign({}, c, { distance: borner(c.distance * f, 30, 4 * (c.coteM || 1e5)) });
  }
  /** Déplacement horizontal du point visé : droite (dx) et avant (dy), en fractions de la distance. Reste dans l'emprise. */
  function deplacer(c, dx, dy) {
    const az = c.azimutDeg * DEG;
    const droite = [Math.cos(az), Math.sin(az)];
    const avant = [Math.sin(az), -Math.cos(az)];
    const k = c.distance;
    const lim = (c.coteM || 1e5) / 2;
    const x = borner(c.cible[0] + (droite[0] * dx + avant[0] * dy) * k, -lim, lim);
    const z = borner(c.cible[2] + (droite[1] * dx + avant[1] * dy) * k, -lim, lim);
    return Object.assign({}, c, { cible: [x, c.cible[1], z] });
  }
  /**
   * Caméra posée sur le maillage m : point visé sur le relief, œil au moins à marge (m) au-dessus du sol
   * (inclinaison augmentée, puis distance si besoin). Rend une nouvelle caméra.
   */
  function poser(c, m, marge) {
    const mg = Number.isFinite(marge) ? marge : Math.max(10, m.coteM / 2000);
    const y = m.solScene(c.cible[0], c.cible[2]);
    let r = Object.assign({}, c, { cible: [c.cible[0], Number.isFinite(y) ? y : c.cible[1], c.cible[2]] });
    for (let k = 0; k < 200; k++) {
      const o = orbite(r);
      const s = m.solScene(o[0], o[2]);
      if (s === null || o[1] >= s + mg) return r;
      r = r.elevationDeg < EL_MAX ? tourner(r, 0, 1) : zoomer(r, 1.1);
    }
    return r;
  }
  /** Longueur horizontale (m) d'une ligne de points de la scène. */
  function longueur(pts) {
    let l = 0;
    for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
    return l;
  }
  /**
   * Caméra du survol d'une ligne (rayon d'un bond) à la fraction t (0 → 1) de sa longueur : point visé sur la ligne,
   * regard dans le sens du trajet, incliné de 15°, à la distance o.distance (12 % de la longueur, 400 m au moins).
   */
  function survol(pts, t, o = {}) {
    const L = longueur(pts);
    const cible = Math.max(0, Math.min(1, t)) * L;
    let k = 1;
    let acc = 0;
    for (; k < pts.length - 1; k++) {
      const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
      if (acc + d >= cible) break;
      acc += d;
    }
    const a = pts[k - 1];
    const b = pts[k];
    const d = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const u = Math.max(0, Math.min(1, (cible - acc) / d));
    const p = [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), a[2] + u * (b[2] - a[2])];
    // Sens du trajet (direction générale de la ligne : le survol ne tourne pas à chaque point)
    const dx = pts[pts.length - 1][0] - pts[0][0];
    const dz = pts[pts.length - 1][2] - pts[0][2];
    const az = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    return { cible: p, distance: o.distance || Math.max(400, 0.12 * L), azimutDeg: az, elevationDeg: o.elevationDeg || 15, coteM: o.coteM };
  }
  /** Matrices de la caméra pour un rapport largeur / hauteur. */
  function matrices(c, aspect) {
    const oeil = orbite(c);
    const proche = Math.max(1, c.distance / 200);
    const loin = c.distance + 3 * (c.coteM || 1e5);
    const vue = regarder(oeil, c.cible);
    const proj = perspective(45 * DEG, aspect, proche, loin);
    return { oeil, vue, proj, mvp: multiplier(proj, vue) };
  }

  /* ------------------------------------------------------------------
   * 5. RÉSEAU DANS LA SCÈNE (données de l'export Google Earth : moteur.donneesKml)
   * ------------------------------------------------------------------ */
  const MAX_SOMMETS = 65535; // indices sur 16 bits
  const COULEUR_ETAT = { optimal: '#22c55e', degraded: '#f59e0b', down: '#ef4444' };
  const COULEUR_PYLONE = [0.86, 0.88, 0.92];
  const COULEUR_IMMEUBLE = [0.72, 0.74, 0.8];
  const COULEUR_EQUIPEMENT = [0.98, 0.8, 0.08];
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const couleurEtat = (statut) => hexRgb(COULEUR_ETAT[statut] || COULEUR_ETAT.degraded);
  /**
   * Géométries par lots (16 bits d'indices par lot) : reserver(n) avant d'ajouter n sommets d'une même primitive.
   */
  class Lots {
    constructor() {
      this.lots = [];
      this.nouveau();
    }
    nouveau() {
      this.g = { p: [], c: [], i: [] };
      this.lots.push(this.g);
    }
    reserver(n) {
      if (this.g.p.length / 3 + n > MAX_SOMMETS) this.nouveau();
      return this.g.p.length / 3;
    }
    sommet(p, c) {
      this.g.p.push(p[0], p[1], p[2]);
      this.g.c.push(c[0], c[1], c[2]);
    }
    triangle(a, b, c) {
      this.g.i.push(a, b, c);
    }
    /** Lots non vides en tableaux typés. */
    finir() {
      return this.lots.filter((g) => g.i.length).map((g) => ({ positions: new Float32Array(g.p), couleurs: new Float32Array(g.c), indices: new Uint16Array(g.i) }));
    }
  }
  /** Couleur éclairée d'une face de normale n (soleil du nord-ouest). */
  const eclairer = (c, n) => {
    const f = 0.55 + 0.45 * Math.max(0, scalaire(n, SOLEIL));
    return [c[0] * f, c[1] * f, c[2] * f];
  };
  /** Repère perpendiculaire à la tangente t : [u, v] unitaires. */
  function reperePerp(t) {
    const ref = Math.abs(t[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
    const u = normer(vectoriel(t, ref));
    return [u, vectoriel(u, t)];
  }
  /** Tube de rayon r (m de la scène) le long d'une ligne de points [x, y, z]. */
  function tube(L, pts, r, couleur, segments = 8) {
    const p = pts.filter((q, k) => k === 0 || Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1], q[2] - pts[k - 1][2]) > 1e-6);
    if (p.length < 2) return;
    const s = segments;
    const base = L.reserver(p.length * (s + 1));
    for (let k = 0; k < p.length; k++) {
      const t = normer(soustraire(p[Math.min(p.length - 1, k + 1)], p[Math.max(0, k - 1)]));
      const [u, v] = reperePerp(t);
      for (let a = 0; a <= s; a++) {
        const th = (2 * Math.PI * a) / s;
        const n = [Math.cos(th) * u[0] + Math.sin(th) * v[0], Math.cos(th) * u[1] + Math.sin(th) * v[1], Math.cos(th) * u[2] + Math.sin(th) * v[2]];
        L.sommet([p[k][0] + r * n[0], p[k][1] + r * n[1], p[k][2] + r * n[2]], eclairer(couleur, n));
      }
    }
    for (let k = 0; k < p.length - 1; k++) {
      for (let a = 0; a < s; a++) {
        const i0 = base + k * (s + 1) + a;
        const i1 = i0 + s + 1;
        L.triangle(i0, i1, i0 + 1);
        L.triangle(i0 + 1, i1, i1 + 1);
      }
    }
  }
  /** Surface d'une enveloppe : à chaque section, ellipse de centre c passant par h (dessus) et g (côté). */
  function enveloppe(L, centres, hauts, cotes, couleur, segments = 20) {
    const n = Math.min(centres.length, hauts.length, cotes.length);
    if (n < 2) return;
    const s = segments;
    const base = L.reserver(n * (s + 1));
    for (let k = 0; k < n; k++) {
      const c = centres[k];
      const a = soustraire(hauts[k], c);
      const b = soustraire(cotes[k], c);
      for (let q = 0; q <= s; q++) {
        const th = (2 * Math.PI * q) / s;
        L.sommet([c[0] + Math.cos(th) * a[0] + Math.sin(th) * b[0], c[1] + Math.cos(th) * a[1] + Math.sin(th) * b[1], c[2] + Math.cos(th) * a[2] + Math.sin(th) * b[2]], couleur);
      }
    }
    for (let k = 0; k < n - 1; k++) {
      for (let q = 0; q < s; q++) {
        const i0 = base + k * (s + 1) + q;
        const i1 = i0 + s + 1;
        L.triangle(i0, i1, i0 + 1);
        L.triangle(i0 + 1, i1, i1 + 1);
      }
    }
  }
  /** Éventail : sommet et arc de points. */
  function eventail(L, sommet, arc, couleur) {
    if (arc.length < 2) return;
    const base = L.reserver(arc.length + 1);
    L.sommet(sommet, couleur);
    for (const q of arc) L.sommet(q, couleur);
    for (let k = 0; k < arc.length - 1; k++) L.triangle(base, base + 1 + k, base + 2 + k);
  }
  /**
   * Réseau dans la scène du maillage m, d'après les données de l'export Google Earth d.
   * o : fresnel (true par défaut : zones de Fresnel, limite des 60 %, point critique, secteurs, pointage),
   *     rayonM (épaisseur des rayons dans la scène ; par défaut rayonPour(1,15 × côté, côté) : vue d'ensemble).
   * @returns {{ opaques: [géométrie], transparents: [{ geo, alpha }], etiquettes: [{ texte, p }],
   *   cliquables: [{ genre, id, nom, statut, etat, infos, points }], rayonM }}
   */
  /** Couleurs des groupes MU-MIMO (vue 3D ; les mêmes que le canevas). */
  const COULEURS_GROUPE = [[0.15, 0.55, 0.95], [0.93, 0.45, 0.1], [0.6, 0.3, 0.85], [0.1, 0.7, 0.55]];
  function scene(d, m, o = {}) {
    const vs = (q) => m.versScene(q[0], q[1], q[2]);
    const L = m.coteM;
    const rLien = Number.isFinite(o.rayonM) && o.rayonM > 0 ? o.rayonM : rayonPour(1.15 * L, L);
    const opaques = new Lots();
    const voiles = [];
    const etiquettes = [];
    const cliquables = [];
    for (const s of d.sites || []) {
      const bas = m.versScene(s.lat, s.lon, s.solM);
      const haut = m.versScene(s.lat, s.lon, s.solM + Math.max(1, s.hauteurM || 0));
      const immeuble = s.type === 'immeuble';
      const coul = s.type === 'pylone' ? COULEUR_PYLONE : immeuble ? COULEUR_IMMEUBLE : COULEUR_EQUIPEMENT;
      // Pied légèrement enfoncé : le mât touche le relief même si le sol de la grille est un peu plus bas
      // Mât : 1,5 m de rayon au moins (pylône réel), plus épais de loin pour rester visible ; immeuble : 12 m au moins
      tube(opaques, [[bas[0], bas[1] - 2 * rLien, bas[2]], haut], immeuble ? Math.max(12, 4 * rLien) : Math.max(1.5, 1.6 * rLien), coul, immeuble ? 4 : 6);
      etiquettes.push({ texte: s.nom, p: [haut[0], haut[1] + 3 * rLien, haut[2]] });
      cliquables.push({ genre: 'site', id: s.id, nom: s.nom, infos: [['Altitude du sol', Math.round(s.solM) + ' m'], ['Hauteur', Math.round(s.hauteurM || 0) + ' m']], points: [bas, haut] });
    }
    for (const l of d.liaisons || []) {
      const pts = l.points.map(vs);
      tube(opaques, pts, rLien, couleurEtat(l.statut));
      cliquables.push({ genre: 'liaison', id: l.id, nom: l.nom, statut: l.statut, etat: l.etat, infos: l.infos, points: pts });
    }
    if (o.fresnel !== false) {
      for (const z of d.fresnel || []) {
        const V = new Lots();
        const centres = z.haut.map((q, k) => {
          const h = vs(q);
          const b = vs(z.bas[k]);
          return [(h[0] + b[0]) / 2, (h[1] + b[1]) / 2, (h[2] + b[2]) / 2];
        });
        enveloppe(V, centres, z.haut.map(vs), z.gauche.map(vs), hexRgb('#38bdf8'));
        voiles.push({ lots: V, alpha: 0.2 });
        tube(opaques, z.bas60.map(vs), 0.6 * rLien, hexRgb('#e879f9'), 6);
        const c = z.critique;
        if (c) {
          const sol = m.versScene(c.lat, c.lon, c.solM);
          const ray = m.versScene(c.lat, c.lon, c.rayonM);
          tube(opaques, [sol, ray], 0.9 * rLien, hexRgb('#f43f5e'), 6);
          cliquables.push({ genre: 'critique', id: z.id, nom: 'Point critique — ' + z.nom, infos: c.infos, points: [sol, ray] });
        }
      }
      for (const x of d.secteurs || []) {
        const poly = x.polygone.map(vs);
        const V = new Lots();
        eventail(V, poly[0], poly.slice(1, -1), couleurEtat(x.statut));
        voiles.push({ lots: V, alpha: 0.28 });
        cliquables.push({ genre: 'secteur', id: x.id, nom: x.nom, statut: x.statut, infos: x.infos, points: poly });
      }
      // Faisceaux des antennes actives : couleur du groupe MU-MIMO (gris : un terminal à la fois)
      for (const x of d.faisceaux || []) {
        const poly = x.polygone.map(vs);
        const V = new Lots();
        eventail(V, poly[0], poly.slice(1), x.groupe === null || x.groupe === undefined ? [0.75, 0.78, 0.82] : COULEURS_GROUPE[x.groupe % COULEURS_GROUPE.length]);
        voiles.push({ lots: V, alpha: 0.35 });
        cliquables.push({ genre: 'faisceau', id: x.id, nom: x.nom, statut: x.statut, infos: x.infos, points: poly });
      }
      for (const p of d.pointages || []) {
        const pts = p.points.map(vs);
        tube(opaques, pts, 0.8 * rLien, couleurEtat(p.statut), 6);
        if (p.ideal) tube(opaques, p.ideal.map(vs), 0.5 * rLien, [1, 1, 1], 6);
        cliquables.push({ genre: 'pointage', nom: p.nom, statut: p.statut, infos: p.infos, points: pts });
      }
    }
    return {
      opaques: opaques.finir(),
      transparents: voiles.flatMap((v) => v.lots.finir().map((geo) => ({ geo, alpha: v.alpha }))),
      etiquettes,
      cliquables,
      rayonM: rLien,
    };
  }
  /** Épaisseur des rayons pour une caméra à la distance d (m) d'une zone de côté L : environ 1/500 de la distance, de 0,5 m à L / 1000. */
  function rayonPour(d, L) {
    return Math.min(Math.max(3, L / 1000), Math.max(0.5, d / 500));
  }
  /** Étiquettes à l'écran : [{ texte, x, y }] devant la caméra et dans l'image. */
  function etiquettesEcran(etiquettes, mvp, W, H) {
    const out = [];
    for (const e of etiquettes) {
      const q = projeter(mvp, e.p, W, H);
      if (q.devant && q.x >= 0 && q.x <= W && q.y >= 0 && q.y <= H) out.push({ texte: e.texte, x: q.x, y: q.y });
    }
    return out;
  }
  /** Distance (px) du point (x, y) au segment [a, b] de l'écran. */
  function distanceSegment(x, y, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
    return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
  }
  /** Élément cliqué : le plus proche à moins de tol pixels (sites et points critiques d'abord à distance égale). */
  function choisir(cliquables, mvp, W, H, x, y, tol = 8) {
    let meilleur = null;
    let dMin = tol;
    const priorite = { site: 0, critique: 0, liaison: 1, pointage: 1, secteur: 2, faisceau: 2 };
    for (const c of cliquables) {
      const pr = c.points.map((p) => projeter(mvp, p, W, H));
      let d = Infinity;
      if (c.genre === 'secteur') {
        // Secteur : le sommet seulement (sinon il masquerait les liaisons qu'il contient)
        if (pr[0].devant) d = Math.hypot(x - pr[0].x, y - pr[0].y);
      } else {
        for (let k = 0; k < pr.length - 1; k++) if (pr[k].devant && pr[k + 1].devant) d = Math.min(d, distanceSegment(x, y, pr[k], pr[k + 1]));
      }
      d += 0.5 * (priorite[c.genre] || 0);
      if (d < dMin) {
        dMin = d;
        meilleur = c;
      }
    }
    return meilleur;
  }

  /* ------------------------------------------------------------------
   * 6. RENDU WEBGL (canevas reçu, aucune autre dépendance à la page)
   * ------------------------------------------------------------------ */
  const VS = `attribute vec3 p;attribute vec3 c;uniform mat4 m;uniform vec3 oeil;uniform float brume;varying vec3 v;varying float f;
void main(){gl_Position=m*vec4(p,1.0);v=c;f=clamp(distance(p,oeil)*brume,0.0,0.55);}`;
  const FS = `precision mediump float;varying vec3 v;varying float f;uniform vec3 ciel;uniform float alpha;void main(){gl_FragColor=vec4(mix(v,ciel,f),alpha);}`;
  /** WebGL est-il disponible sur ce canevas ? */
  function disponible(canvas) {
    try {
      return !!(canvas && (canvas.getContext('webgl', { preserveDrawingBuffer: true }) || canvas.getContext('experimental-webgl')));
    } catch (e) {
      return false;
    }
  }
  class Rendu {
    constructor(canvas) {
      const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true }) || canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true });
      if (!gl) throw new Error('WebGL indisponible');
      this.canvas = canvas;
      this.gl = gl;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('WebGL : ' + gl.getShaderInfoLog(s));
        return s;
      };
      const prg = gl.createProgram();
      gl.attachShader(prg, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prg, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prg);
      if (!gl.getProgramParameter(prg, gl.LINK_STATUS)) throw new Error('WebGL : ' + gl.getProgramInfoLog(prg));
      this.prg = prg;
      this.loc = { p: gl.getAttribLocation(prg, 'p'), c: gl.getAttribLocation(prg, 'c'), m: gl.getUniformLocation(prg, 'm'), oeil: gl.getUniformLocation(prg, 'oeil'), brume: gl.getUniformLocation(prg, 'brume'), ciel: gl.getUniformLocation(prg, 'ciel'), alpha: gl.getUniformLocation(prg, 'alpha') };
      this.objets = [];
      this.reseau = [];
    }
    /** Géométrie → tampons WebGL. */
    tampons(g, alpha = 1) {
      const gl = this.gl;
      const buf = (cible, donnees) => {
        const b = gl.createBuffer();
        gl.bindBuffer(cible, b);
        gl.bufferData(cible, donnees, gl.STATIC_DRAW);
        return b;
      };
      return { pos: buf(gl.ARRAY_BUFFER, g.positions), col: buf(gl.ARRAY_BUFFER, g.couleurs), idx: buf(gl.ELEMENT_ARRAY_BUFFER, g.indices), nb: g.indices.length, alpha };
    }
    liberer(liste) {
      const gl = this.gl;
      for (const o of liste) [o.pos, o.col, o.idx].forEach((b) => gl.deleteBuffer(b));
    }
    /** Remplace le relief dessiné (le réseau est retiré : il dépend du maillage). */
    charger(m) {
      this.vider();
      this.objets = [this.tampons(m)];
      this.coteM = m.coteM;
    }
    /** Remplace le réseau dessiné (scene()) ; null : aucun réseau. */
    chargerReseau(sc) {
      this.liberer(this.reseau || []);
      this.reseau = [];
      if (!sc) return;
      for (const g of sc.opaques) this.reseau.push(this.tampons(g, 1));
      for (const t of sc.transparents) this.reseau.push(this.tampons(t.geo, t.alpha));
    }
    vider() {
      this.liberer(this.objets || []);
      this.liberer(this.reseau || []);
      this.objets = [];
      this.reseau = [];
    }
    /** Dessine la scène vue par la caméra c ; ciel : [r, g, b] de 0 à 1. Rend les matrices utilisées. */
    dessiner(c, ciel = [0.62, 0.75, 0.88]) {
      const gl = this.gl;
      const W = this.canvas.width;
      const H = this.canvas.height;
      const mx = matrices(c, W / Math.max(1, H));
      gl.viewport(0, 0, W, H);
      gl.clearColor(ciel[0], ciel[1], ciel[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(this.prg);
      gl.uniformMatrix4fv(this.loc.m, false, mx.mvp);
      gl.uniform3fv(this.loc.oeil, mx.oeil);
      gl.uniform1f(this.loc.brume, 0.35 / (c.distance + 2 * (this.coteM || 1e5)));
      gl.uniform3fv(this.loc.ciel, ciel);
      const tracer = (o) => {
        gl.uniform1f(this.loc.alpha, o.alpha);
        gl.bindBuffer(gl.ARRAY_BUFFER, o.pos);
        gl.enableVertexAttribArray(this.loc.p);
        gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, o.col);
        gl.enableVertexAttribArray(this.loc.c);
        gl.vertexAttribPointer(this.loc.c, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.idx);
        gl.drawElements(gl.TRIANGLES, o.nb, gl.UNSIGNED_SHORT, 0);
      };
      // Opaques (relief, mâts, rayons), puis voiles transparents sans écriture de profondeur
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      const tous = this.objets.concat(this.reseau || []);
      for (const o of tous) if (o.alpha >= 1) tracer(o);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const o of tous) if (o.alpha < 1) tracer(o);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      return mx;
    }
    /** Couleur [r, g, b, a] (0 à 255) du pixel (x, y), origine en haut à gauche. */
    pixel(x, y) {
      const gl = this.gl;
      const out = new Uint8Array(4);
      gl.readPixels(Math.round(x), this.canvas.height - 1 - Math.round(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return Array.from(out);
    }
    detruire() {
      this.vider();
      const ext = this.gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    }
  }

  MBV.Vue3D = { R_TERRE, N_DEFAUT, N_MAX, COTE_MIN_M, COTE_MAX_M, EXAGERATIONS, EL_MIN, EL_MAX, emprise, versLocal, versGeo, chute, maillage, Lots, tube, enveloppe, eventail, scene, rayonPour, etiquettesEcran, distanceSegment, choisir, perspective, regarder, multiplier, projeter, orbite, cameraInitiale, tourner, zoomer, deplacer, poser, longueur, survol, matrices, disponible, Rendu };
})(typeof window !== 'undefined' ? window : globalThis);
