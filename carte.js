/* =====================================================================
 * carte.js — Fond de carte hors ligne (sans page ni affichage)
 * MicroWave, BLR & VSAT Lab
 *
 * Contenu (MBV.Carte) :
 *   - rendre(o) : image RGBA du fond pour une zone du plan, point par point
 *     (chaque pixel est ramené à sa latitude / longitude par o.geoDe) :
 *       relief ombré (teintes selon l'altitude + ombrage des pentes) calculé
 *       avec les tuiles d'altitudes (terrain.js), et / ou carte importée
 *       (image géoréférencée en degrés, WGS 84) ;
 *   - lireWorldFile(texte, largeur, hauteur) : emprise d'une image d'après son
 *     fichier de géoréférencement (.pgw, .jgw, .wld, .tfw), en degrés ;
 *   - lireKml(texte) : emprise et image d'une superposition Google Earth
 *     (GroundOverlay / LatLonBox) ;
 *   - controlerEmprise(e) : emprise { nord, sud, est, ouest } plausible.
 *
 * Aucune donnée de carte n'est téléchargée : les cartes sont importées par
 * l'utilisateur et gardées sur le poste (terrain.js, Stock).
 * Ne dépend d'aucun autre fichier. Fonctionne sous Node.
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const MAX_PIXELS_CARTE = 50e6; // image importée : 50 millions de pixels au plus

  /* ------------------------------------------------------------------
   * 1. EMPRISE D'UNE IMAGE
   * ------------------------------------------------------------------ */
  /** Emprise plausible (degrés) : lève une erreur claire sinon. */
  function controlerEmprise(e, nom = 'carte') {
    const ok = (v) => Number.isFinite(v);
    if (!e || ![e.nord, e.sud, e.est, e.ouest].every(ok)) throw new Error(`${nom} : emprise illisible`);
    if (e.nord > 90 || e.sud < -90 || e.ouest < -180 || e.est > 180 || Math.abs(e.ouest) > 180 || Math.abs(e.est) > 180) throw new Error(`${nom} : coordonnées hors de la Terre (degrés WGS 84 attendus ; une carte en projection UTM n'est pas prise en charge)`);
    if (!(e.nord > e.sud) || !(e.est > e.ouest)) throw new Error(`${nom} : emprise inversée ou vide (nord > sud et est > ouest attendus)`);
    if (e.nord - e.sud > 20 || e.est - e.ouest > 20) throw new Error(`${nom} : emprise trop grande (20° au plus)`);
    return { nord: e.nord, sud: e.sud, est: e.est, ouest: e.ouest };
  }

  /**
   * Fichier de géoréférencement (« world file ») : 6 lignes A, D, B, E, C, F
   * (taille du pixel en x, rotations, taille du pixel en y négative, centre
   * du pixel en haut à gauche). Degrés seulement, sans rotation.
   */
  function lireWorldFile(texte, largeur, hauteur, nom = 'géoréférencement') {
    const v = String(texte)
      .trim()
      .split(/\s+/)
      .map((x) => Number(x.replace(',', '.')));
    if (v.length !== 6 || !v.every(Number.isFinite)) throw new Error(`${nom} : 6 nombres attendus (fichier .pgw, .jgw, .wld ou .tfw)`);
    const [A, D, B, E, C, F] = v;
    if (D !== 0 || B !== 0) throw new Error(`${nom} : carte tournée non prise en charge (rotation non nulle)`);
    if (!(A > 0) || !(E < 0)) throw new Error(`${nom} : taille de pixel incohérente`);
    if (Math.abs(C) > 180 || Math.abs(F) > 90 || A > 1) throw new Error(`${nom} : coordonnées en mètres (projection UTM ?) : exportez la carte en WGS 84, degrés (EPSG:4326)`);
    const ouest = C - A / 2;
    const nord = F - E / 2;
    return controlerEmprise({ ouest, nord, est: ouest + A * largeur, sud: nord + E * hauteur }, nom);
  }

  /** Superposition Google Earth (.kml, ou doc.kml d'un .kmz) : { emprise, image (chemin), nom }. */
  function lireKml(texte, nom = 'KML') {
    const t = String(texte);
    const bloc = /<GroundOverlay[\s\S]*?<\/GroundOverlay>/i.exec(t);
    if (!bloc) throw new Error(`${nom} : aucune superposition d'image (GroundOverlay)`);
    const g = bloc[0];
    const val = (tag) => {
      const m = new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`, 'i').exec(g);
      return m ? m[1] : null;
    };
    if (/<gx:LatLonQuad/i.test(g)) throw new Error(`${nom} : superposition déformée (LatLonQuad) non prise en charge`);
    const rot = Number(val('rotation') || 0);
    if (Math.abs(rot) > 1e-6) throw new Error(`${nom} : superposition tournée (${rot}°) non prise en charge`);
    const n = (tag) => Number(val(tag));
    const emprise = controlerEmprise({ nord: n('north'), sud: n('south'), est: n('east'), ouest: n('west') }, nom);
    const href = /<Icon>[\s\S]*?<href>\s*([^<]*?)\s*<\/href>/i.exec(g);
    return { emprise, image: href ? href[1].replace(/&amp;/g, '&') : null, nom: (val('name') || '').trim() };
  }

  /* ------------------------------------------------------------------
   * 2. RELIEF OMBRÉ
   * ------------------------------------------------------------------ */
  // Teintes hypsométriques (altitude en m → couleur), du vert des plaines au blanc des sommets
  const TEINTES = [
    [-100, [70, 120, 150]],
    [0, [92, 145, 92]],
    [200, [124, 168, 98]],
    [400, [178, 186, 116]],
    [700, [196, 168, 112]],
    [1200, [168, 128, 92]],
    [2000, [150, 120, 108]],
    [3500, [236, 236, 236]],
  ];
  function couleurAltitude(z) {
    if (z <= TEINTES[0][0]) return TEINTES[0][1].slice();
    for (let i = 1; i < TEINTES.length; i++) {
      if (z <= TEINTES[i][0]) {
        const [z0, c0] = TEINTES[i - 1];
        const [z1, c1] = TEINTES[i];
        const t = (z - z0) / (z1 - z0);
        return c0.map((c, k) => c + (c1[k] - c) * t);
      }
    }
    return TEINTES[TEINTES.length - 1][1].slice();
  }
  /** Éclairage d'une pente (0 à 1) : soleil au nord-ouest, 45° de hauteur. dzx, dzy : pentes vers l'est et vers le sud (m/m). */
  function eclairage(dzx, dzy) {
    // Formule usuelle des SIG : azimut « mathématique » = 360 − 315 + 90 = 135°, zénith = 45°
    const azMath = (135 * Math.PI) / 180;
    const zenith = Math.PI / 4;
    const pente = Math.atan(Math.hypot(dzx, dzy));
    const aspect = Math.atan2(dzy, -dzx);
    const v = Math.cos(zenith) * Math.cos(pente) + Math.sin(zenith) * Math.sin(pente) * Math.cos(azMath - aspect);
    return Math.max(0, Math.min(1, v));
  }

  /* ------------------------------------------------------------------
   * 3. RENDU
   * ------------------------------------------------------------------ */
  /**
   * Image du fond. o :
   *   largeur, hauteur        taille de l'image (pixels)
   *   geoDe(i, j)             point { lat, lon } du centre du pixel (i, j)
   *   metresParPixel          taille d'un pixel au sol (m), pour les pentes
   *   altitude(lat, lon)      altitude (m) ou null (sans relief : null partout)
   *   relief                  true : teintes et ombrage du relief
   *   carte                   { emprise, largeur, hauteur, pixels (RGBA) } ou null
   *   exageration             exagération verticale de l'ombrage (1 par défaut)
   * @returns {{ pixels: Uint8ClampedArray, couverts: number }} pixels RGBA (transparent hors données)
   */
  function rendre(o) {
    const W = o.largeur;
    const H = o.hauteur;
    const px = new Uint8ClampedArray(W * H * 4);
    const avecRelief = !!o.relief && typeof o.altitude === 'function';
    const C = o.carte || null;
    let couverts = 0;
    // Altitudes des pixels, avec une bordure d'un pixel pour les pentes
    let Z = null;
    if (avecRelief) {
      Z = new Float64Array((W + 2) * (H + 2));
      for (let j = -1; j <= H; j++) {
        for (let i = -1; i <= W; i++) {
          const g = o.geoDe(i, j);
          const z = o.altitude(g.lat, g.lon);
          Z[(j + 1) * (W + 2) + (i + 1)] = z === null || z === undefined ? NaN : z;
        }
      }
    }
    const mpp = Math.max(1e-3, o.metresParPixel || 30);
    const ex = o.exageration || 1;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = (j * W + i) * 4;
        let rgb = null;
        let a = 0;
        if (C) {
          const g = o.geoDe(i, j);
          const e = C.emprise;
          if (g.lat <= e.nord && g.lat >= e.sud && g.lon >= e.ouest && g.lon <= e.est) {
            const u = Math.min(C.largeur - 1, Math.floor(((g.lon - e.ouest) / (e.est - e.ouest)) * C.largeur));
            const v = Math.min(C.hauteur - 1, Math.floor(((e.nord - g.lat) / (e.nord - e.sud)) * C.hauteur));
            const q = (v * C.largeur + u) * 4;
            if (C.pixels[q + 3] > 0) {
              rgb = [C.pixels[q], C.pixels[q + 1], C.pixels[q + 2]];
              a = C.pixels[q + 3];
            }
          }
        }
        if (Z) {
          const c = (j + 1) * (W + 2) + (i + 1);
          const z = Z[c];
          if (z === z) {
            const zx = (val(Z[c + 1], z) - val(Z[c - 1], z)) / (2 * mpp);
            const zy = (val(Z[c + W + 2], z) - val(Z[c - W - 2], z)) / (2 * mpp);
            const l = 0.35 + 0.65 * eclairage(zx * ex, zy * ex);
            const base = rgb || couleurAltitude(z);
            rgb = base.map((x) => x * l);
            a = rgb && a ? a : 255;
          }
        }
        if (rgb) {
          px[k] = rgb[0];
          px[k + 1] = rgb[1];
          px[k + 2] = rgb[2];
          px[k + 3] = a;
          couverts++;
        }
      }
    }
    return { pixels: px, couverts };
  }
  const val = (v, d) => (v === v ? v : d);

  MBV.Carte = { MAX_PIXELS_CARTE, controlerEmprise, lireWorldFile, lireKml, couleurAltitude, eclairage, rendre };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Carte;
})(typeof window !== 'undefined' ? window : globalThis);
