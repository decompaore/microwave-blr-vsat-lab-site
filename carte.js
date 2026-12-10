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
 *   - controlerEmprise(e) : emprise { nord, sud, est, ouest } plausible ;
 *   - paquet de carte OpenStreetMap (.mbvcarte, préparé par
 *     tools/carte-region.js) : lirePaquet / ouvrirPaquet (contrôle complet),
 *     dessinerVecteurs(ctx, paquet, o) (routes, eau, forêts, bâti, limites,
 *     localités, selon l'échelle) dans un contexte de dessin 2D fourni ;
 *   - tuiles en ligne (option de app.js, désactivée par défaut) : calculs
 *     seulement (tuileDe, coinTuile, zoomPour, tuilesDe, controlerUrlTuiles) :
 *     ce fichier n'envoie aucune requête.
 *
 * Aucune donnée de carte n'est téléchargée ici : les cartes et paquets sont
 * importés par l'utilisateur et gardés sur le poste (terrain.js, Stock).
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

  /* ------------------------------------------------------------------
   * 4. PAQUET DE CARTE VECTORIEL (.mbvcarte, tools/carte-region.js)
   * ------------------------------------------------------------------ */
  const PAQUET_FORMAT = 'mbv-carte';
  const PAQUET_VERSION = 1;
  const ATTRIBUTION_OSM = '© les contributeurs d’OpenStreetMap (ODbL 1.0)';
  const CLASSES_LIGNE = ['autoroute', 'nationale', 'regionale', 'departementale', 'locale', 'piste', 'fer', 'fleuve', 'riviere', 'limite2', 'limite4'];
  const CLASSES_SURFACE = ['eau', 'foret', 'bati'];
  const CLASSES_LIEU = ['capitale', 'ville', 'bourg', 'village', 'hameau'];
  const MAX_POINTS_PAQUET = 20e6;

  /** Points codés (entiers 1e-5°, écarts) → { lat, lon (Float64Array), bb }. */
  function decoderPoints(s, nom) {
    if (!Array.isArray(s) || s.length < 2 || s.length % 2) throw new Error(`${nom} : géométrie illisible`);
    const n = s.length / 2;
    const lat = new Float64Array(n);
    const lon = new Float64Array(n);
    let a = 0;
    let o = 0;
    const bb = { nord: -90, sud: 90, est: -180, ouest: 180 };
    for (let i = 0; i < n; i++) {
      const da = s[2 * i];
      const dob = s[2 * i + 1];
      if (!Number.isInteger(da) || !Number.isInteger(dob)) throw new Error(`${nom} : coordonnée non entière`);
      a += da;
      o += dob;
      lat[i] = a / 1e5;
      lon[i] = o / 1e5;
      if (lat[i] > bb.nord) bb.nord = lat[i];
      if (lat[i] < bb.sud) bb.sud = lat[i];
      if (lon[i] > bb.est) bb.est = lon[i];
      if (lon[i] < bb.ouest) bb.ouest = lon[i];
    }
    if (bb.nord > 90 || bb.sud < -90 || bb.est > 180 || bb.ouest < -180) throw new Error(`${nom} : coordonnées hors de la Terre`);
    return { lat, lon, bb };
  }

  /**
   * Paquet (objet JSON lu) → paquet prêt à dessiner :
   * { nom, emprise, attribution, extrait, dateDonnees, cree, lignes [{ k, lat, lon, bb }],
   *   surfaces [{ k, anneaux [{ lat, lon }], bb }], lieux [{ k, nom, lat, lon }], points }.
   * Erreur claire si le fichier n'est pas un paquet ou s'il est abîmé.
   */
  function lirePaquet(j, nom = 'paquet de carte') {
    if (!j || typeof j !== 'object' || j.format !== PAQUET_FORMAT) throw new Error(`${nom} : ce n’est pas un paquet de carte (préparé par tools/carte-region.js)`);
    if (!(j.version >= 1)) throw new Error(`${nom} : version illisible`);
    if (j.version > PAQUET_VERSION) throw new Error(`${nom} : paquet préparé par une version plus récente de l’outil (version ${j.version}) : mettez l’application à jour`);
    const emprise = controlerEmprise(j.emprise, nom);
    if (!Array.isArray(j.lignes) || !Array.isArray(j.surfaces) || !Array.isArray(j.lieux)) throw new Error(`${nom} : contenu incomplet (lignes, surfaces, lieux)`);
    let points = 0;
    const lignes = j.lignes.map((l, i) => {
      if (!Array.isArray(l) || !CLASSES_LIGNE.includes(l[0])) throw new Error(`${nom} : ligne ${i + 1} de classe inconnue`);
      const p = decoderPoints(l[1], `${nom}, ligne ${i + 1}`);
      points += p.lat.length;
      return { k: l[0], lat: p.lat, lon: p.lon, bb: p.bb };
    });
    const surfaces = j.surfaces.map((s, i) => {
      if (!Array.isArray(s) || !CLASSES_SURFACE.includes(s[0]) || !Array.isArray(s[1]) || !s[1].length) throw new Error(`${nom} : surface ${i + 1} illisible`);
      const bb = { nord: -90, sud: 90, est: -180, ouest: 180 };
      const anneaux = s[1].map((r) => {
        const p = decoderPoints(r, `${nom}, surface ${i + 1}`);
        points += p.lat.length;
        bb.nord = Math.max(bb.nord, p.bb.nord);
        bb.sud = Math.min(bb.sud, p.bb.sud);
        bb.est = Math.max(bb.est, p.bb.est);
        bb.ouest = Math.min(bb.ouest, p.bb.ouest);
        return { lat: p.lat, lon: p.lon };
      });
      return { k: s[0], anneaux, bb };
    });
    if (points > MAX_POINTS_PAQUET) throw new Error(`${nom} : paquet trop lourd (${Math.round(points / 1e6)} millions de points) : préparez une zone plus petite`);
    const lieux = j.lieux.map((x, i) => {
      if (!Array.isArray(x) || !CLASSES_LIEU.includes(x[0]) || typeof x[1] !== 'string' || !Number.isInteger(x[2]) || !Number.isInteger(x[3]) || Math.abs(x[2]) > 9e6 || Math.abs(x[3]) > 18e6) throw new Error(`${nom} : localité ${i + 1} illisible`);
      return { k: x[0], nom: x[1].slice(0, 80), lat: x[2] / 1e5, lon: x[3] / 1e5 };
    });
    const txt = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    return { nom: txt(j.nom, 80) || 'Carte', emprise, attribution: txt(j.attribution, 120) || ATTRIBUTION_OSM, source: txt(j.source, 40), extrait: txt(j.extrait, 120), dateDonnees: txt(j.dateDonnees, 30) || null, cree: txt(j.cree, 30), version: j.version, lignes, surfaces, lieux, points };
  }

  /** Octets d'un fichier .mbvcarte (gzip ou JSON en clair) → paquet prêt à dessiner (promesse). */
  async function ouvrirPaquet(octets, nom = 'paquet de carte') {
    let o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
    if (o[0] === 0x1f && o[1] === 0x8b) {
      if (typeof root.DecompressionStream !== 'function') throw new Error(`${nom} : ce navigateur ne sait pas décompresser le paquet`);
      try {
        const flux = new root.Blob([o]).stream().pipeThrough(new root.DecompressionStream('gzip'));
        o = new Uint8Array(await new root.Response(flux).arrayBuffer());
      } catch (e) {
        throw new Error(`${nom} : fichier abîmé (décompression impossible)`);
      }
    }
    let j;
    try {
      j = JSON.parse(new TextDecoder().decode(o));
    } catch (e) {
      throw new Error(`${nom} : ce n’est pas un paquet de carte (préparé par tools/carte-region.js)`);
    }
    return lirePaquet(j, nom);
  }

  /**
   * Styles du dessin (couleurs façon carte routière) et seuils d'affichage :
   * mpp = taille d'un pixel au sol (m) au-delà de laquelle l'objet n'est plus dessiné.
   */
  const STYLES = {
    fond: '#f2efe9',
    bati: { fill: '#dcd6cc', mpp: 150 },
    foret: { fill: '#b7d3a4', mpp: Infinity },
    eau: { fill: '#a9cbe6', mpp: Infinity },
    riviere: { stroke: '#7fb0dc', w: 1, mpp: 60 },
    fleuve: { stroke: '#6aa2d6', w: 2, mpp: Infinity },
    piste: { stroke: '#b59b74', w: 1, dash: [4, 3], mpp: 60 },
    locale: { stroke: '#ffffff', casing: '#c8c2b8', w: 1.5, mpp: 30 },
    departementale: { stroke: '#fcf3b0', casing: '#b8ad78', w: 2, mpp: 120 },
    regionale: { stroke: '#f9d9a0', casing: '#b8935a', w: 2.5, mpp: 400 },
    nationale: { stroke: '#f6b26b', casing: '#a8682a', w: 3, mpp: Infinity },
    autoroute: { stroke: '#e8836b', casing: '#94422f', w: 3.5, mpp: Infinity },
    fer: { stroke: '#6d6d6d', w: 1.5, dash: [6, 4], mpp: 400 },
    limite4: { stroke: '#9a6fa8', w: 1.2, dash: [8, 4, 2, 4], mpp: Infinity },
    limite2: { stroke: '#7d3f8f', w: 2.2, dash: [10, 4, 2, 4], mpp: Infinity },
    lieux: { capitale: { taille: 15, gras: true, mpp: Infinity }, ville: { taille: 13, gras: true, mpp: Infinity }, bourg: { taille: 12, gras: false, mpp: 500 }, village: { taille: 11, gras: false, mpp: 80 }, hameau: { taille: 10, gras: false, mpp: 25 } },
  };
  const coupe = (bb, v) => bb.sud > v.nord || bb.nord < v.sud || bb.ouest > v.est || bb.est < v.ouest;

  /**
   * Dessine un paquet dans un contexte de dessin 2D (canvas). o :
   *   largeur, hauteur        taille du dessin (pixels)
   *   versPixel(lat, lon)     → { x, y } (pixels)
   *   metresParPixel          taille d'un pixel au sol (m)
   *   vue                     emprise visible { nord, sud, est, ouest } (degrés)
   *   fondClair               true : fond clair sous l'emprise du paquet (carte seule)
   *   echelle                 facteur des épaisseurs et des textes (1 par défaut)
   * @returns {{ lignes, surfaces, lieux }} nombres d'objets dessinés
   */
  function dessinerVecteurs(ctx, P, o) {
    const mpp = o.metresParPixel;
    const v = o.vue;
    const e = o.echelle || 1;
    const n = { lignes: 0, surfaces: 0, lieux: 0 };
    if (coupe(P.emprise, v)) return n;
    const trace = (lat, lon) => {
      for (let i = 0; i < lat.length; i++) {
        const p = o.versPixel(lat[i], lon[i]);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      }
    };
    ctx.save();
    if (o.fondClair) {
      const a = o.versPixel(P.emprise.nord, P.emprise.ouest);
      const b = o.versPixel(P.emprise.sud, P.emprise.est);
      ctx.fillStyle = STYLES.fond;
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    // Surfaces : bâti, forêts, eau (trous des multipolygones par la règle pair-impair)
    for (const s of P.surfaces) {
      const st = STYLES[s.k];
      if (mpp > st.mpp || coupe(s.bb, v)) continue;
      ctx.beginPath();
      for (const r of s.anneaux) {
        trace(r.lat, r.lon);
        ctx.closePath();
      }
      ctx.fillStyle = st.fill;
      ctx.fill('evenodd');
      n.surfaces++;
    }
    // Lignes : contour (casing) des routes d'abord, puis le trait
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const visibles = P.lignes.filter((l) => mpp <= STYLES[l.k].mpp && !coupe(l.bb, v));
    for (const passe of ['casing', 'stroke']) {
      for (const l of visibles) {
        const st = STYLES[l.k];
        if (passe === 'casing' && !st.casing) continue;
        ctx.beginPath();
        trace(l.lat, l.lon);
        ctx.strokeStyle = passe === 'casing' ? st.casing : st.stroke;
        ctx.lineWidth = (st.w + (passe === 'casing' ? 1.6 : 0)) * e;
        ctx.setLineDash(st.dash && passe === 'stroke' ? st.dash.map((x) => x * e) : []);
        ctx.stroke();
        if (passe === 'stroke') n.lignes++;
      }
    }
    ctx.setLineDash([]);
    // Localités : point et nom, sans chevauchement (les plus importantes d'abord)
    const pris = [];
    ctx.textBaseline = 'middle';
    for (const L of P.lieux) {
      const st = STYLES.lieux[L.k];
      if (mpp > st.mpp || L.lat > v.nord || L.lat < v.sud || L.lon > v.est || L.lon < v.ouest) continue;
      const p = o.versPixel(L.lat, L.lon);
      const t = st.taille * e;
      ctx.font = `${st.gras ? 'bold ' : ''}${t}px sans-serif`;
      const w = ctx.measureText(L.nom).width;
      const box = { x0: p.x - 3 * e, y0: p.y - t / 2 - 2, x1: p.x + 6 * e + w + 2, y1: p.y + t / 2 + 2 };
      if (box.x1 < 0 || box.x0 > o.largeur || box.y1 < 0 || box.y0 > o.hauteur) continue;
      if (pris.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) continue;
      pris.push(box);
      ctx.fillStyle = '#333333';
      ctx.beginPath();
      ctx.arc(p.x, p.y, (L.k === 'capitale' || L.k === 'ville' ? 3 : 2) * e, 0, 2 * Math.PI);
      ctx.fill();
      ctx.lineWidth = 3 * e;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.strokeText(L.nom, p.x + 5 * e, p.y);
      ctx.fillStyle = '#222222';
      ctx.fillText(L.nom, p.x + 5 * e, p.y);
      n.lieux++;
    }
    ctx.restore();
    return n;
  }

  /* ------------------------------------------------------------------
   * 5. TUILES EN LIGNE (option désactivée par défaut, aucune requête ici)
   * ------------------------------------------------------------------ */
  const URL_TUILES_OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const ZOOM_MAX_TUILES = 19;
  const MAX_TUILES_VUE = 48;
  const PARALLELE_TUILES = 2; // requêtes simultanées au plus (politique d'usage des tuiles OSM)
  /** Adresse de tuiles admise : https (ou http sur ce poste), avec {z}, {x}, {y}. Rend l'adresse nettoyée ou lève une erreur. */
  function controlerUrlTuiles(u) {
    const s = String(u || '').trim();
    if (!/^https:\/\/[^\s/]+\/\S*$/i.test(s) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/\S*$/i.test(s)) throw new Error('adresse des tuiles : https://… attendue');
    if (!s.includes('{z}') || !s.includes('{x}') || !s.includes('{y}')) throw new Error('adresse des tuiles : {z}, {x} et {y} attendus (ex. ' + URL_TUILES_OSM + ')');
    if (/[<>"'`\s]/.test(s)) throw new Error('adresse des tuiles : caractère interdit');
    return s;
  }
  /** Adresse d'une tuile. */
  const urlTuile = (modele, z, x, y) => modele.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  /** Coin nord-ouest d'une tuile (Web Mercator, schéma XYZ) en degrés. */
  function coinTuile(x, y, z) {
    const n = 2 ** z;
    return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI, lon: (x / n) * 360 - 180 };
  }
  /** Tuile contenant un point. */
  function tuileDe(lat, lon, z) {
    const n = 2 ** z;
    const la = Math.max(-85.0511, Math.min(85.0511, lat));
    const r = (la * Math.PI) / 180;
    return { x: Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n))), y: Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n))) };
  }
  /** Niveau de zoom dont les pixels de tuile sont au plus de la taille d'un pixel d'écran (mpp : m par pixel d'écran). */
  function zoomPour(mpp, lat) {
    const z = Math.ceil(Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.max(0.05, mpp)));
    return Math.max(1, Math.min(ZOOM_MAX_TUILES, z));
  }
  /** Tuiles couvrant une emprise au zoom z : [{ x, y, z }] ou null si plus de MAX_TUILES_VUE. */
  function tuilesDe(e, z, max = MAX_TUILES_VUE) {
    const a = tuileDe(e.nord, e.ouest, z);
    const b = tuileDe(e.sud, e.est, z);
    if ((b.x - a.x + 1) * (b.y - a.y + 1) > max) return null;
    const out = [];
    for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) out.push({ x, y, z });
    return out;
  }

  MBV.Carte = { MAX_PIXELS_CARTE, controlerEmprise, lireWorldFile, lireKml, couleurAltitude, eclairage, rendre, PAQUET_FORMAT, PAQUET_VERSION, ATTRIBUTION_OSM, CLASSES_LIGNE, CLASSES_SURFACE, CLASSES_LIEU, STYLES, lirePaquet, ouvrirPaquet, dessinerVecteurs, URL_TUILES_OSM, ZOOM_MAX_TUILES, MAX_TUILES_VUE, PARALLELE_TUILES, controlerUrlTuiles, urlTuile, coinTuile, tuileDe, zoomPour, tuilesDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Carte;
})(typeof window !== 'undefined' ? window : globalThis);
