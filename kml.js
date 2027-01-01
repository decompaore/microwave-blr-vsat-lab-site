/**
 * kml.js — Export du réseau vers Google Earth (KML / KMZ), sans page ni réseau
 * MicroWave, BLR & VSAT Lab — phase « Google Earth », étapes 1 et 2
 *
 * Le simulateur n'intègre pas Google Earth : il écrit un fichier que l'utilisateur ouvre
 * lui-même dans Google Earth (web, bureau ou mobile), comme les logiciels de planification.
 *   - ecrire(donnees) : fichier KML 2.2 (texte) ;
 *   - kmz(texte) : archive KMZ (ZIP sans compression, fichier doc.kml) ;
 *   - deplacer (point à une distance et un azimut donnés, sphère moyenne) ;
 *   - COULEURS, couleurKml, echapper, coordonnee.
 * Les données (sites, liaisons, rayon radio, informations) sont préparées par le moteur
 * (moteur.js : donneesKml) : aucun calcul de propagation ici. Fonctionne sous Node.
 *
 * Format des données :
 *   { titre, description?, date?, avertissements?: [texte],
 *     sites: [{ nom, type ('pylone' | 'immeuble' | 'equipement'), lat, lon, solM, hauteurM }],
 *     liaisons: [{ nom, medium ('fh' | 'blr'), statut ('optimal' | 'degraded' | 'down'), etat (texte),
 *                  points: [[lat, lon, altitude (m)]], infos: [[libellé, valeur]] }],
 *     fresnel?: [{ nom, haut, bas, gauche, droite, bas60, anneaux: [[[lat, lon, alt]]],
 *                  critique?: { lat, lon, solM, rayonM, infos } }],
 *     secteurs?: [{ nom, statut, polygone: [[lat, lon, alt]], infos }],
 *     faisceaux?: [{ nom, statut, groupe, polygone, infos }] (antennes actives, même forme que les secteurs),
 *     pointages?: [{ nom, statut, points, ideal?: points, infos }],
 *     etiquettes?: false (noms des sites masqués sur la carte, gardés dans la liste) }
 * Les altitudes sont au-dessus du niveau de la mer (altitudeMode absolute).
 */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  /** Couleurs du canevas (vert, orange, rouge) et des sites, en #rrggbb. */
  const COULEURS = { optimal: '#22c55e', degraded: '#f59e0b', down: '#ef4444', site: '#38bdf8', pylone: '#facc15', fresnel: '#38bdf8', limite60: '#e879f9', critique: '#f43f5e', ideal: '#ffffff' };
  /** Rayon moyen de la Terre (m), pour les petits déplacements autour d'un point. */
  const RAYON_TERRE_M = 6371008.8;
  const LIBELLE_STATUT = { optimal: 'ACM optimal', degraded: 'Repli de modulation', down: 'Coupée' };
  /** Nombre maximal de points d'un rayon (Google Earth reste fluide). */
  const MAX_POINTS = 200;

  /** Texte sûr dans un élément XML. */
  function echapper(t) {
    return String(t === undefined || t === null ? '' : t)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  /** Couleur KML (aabbggrr) d'une couleur #rrggbb et d'une opacité de 0 à 1. */
  function couleurKml(hex, opacite = 1) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) return 'ffffffff';
    const a = Math.round(Math.min(1, Math.max(0, opacite)) * 255)
      .toString(16)
      .padStart(2, '0');
    return (a + m[3] + m[2] + m[1]).toLowerCase();
  }
  const fini = (v) => typeof v === 'number' && Number.isFinite(v);
  /** « lon,lat,alt » (KML : longitude d'abord), 7 décimales (≈ 1 cm), altitude au centimètre. */
  function coordonnee(lat, lon, alt) {
    if (!fini(lat) || !fini(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Coordonnées invalides : ' + lat + ', ' + lon);
    return `${+lon.toFixed(7)},${+lat.toFixed(7)},${+(fini(alt) ? alt : 0).toFixed(2)}`;
  }
  /** Point à m mètres d'un point (lat, lon) dans la direction azDeg (grand cercle sur la sphère moyenne). */
  function deplacer(lat, lon, azDeg, m) {
    const r = Math.PI / 180;
    const d = m / RAYON_TERRE_M;
    const p1 = lat * r;
    const a = azDeg * r;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(a));
    const l2 = lon * r + Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    let lo = l2 / r;
    if (lo > 180) lo -= 360;
    if (lo < -180) lo += 360;
    return { lat: p2 / r, lon: lo };
  }
  /** Garde au plus n points d'une ligne (premier et dernier toujours gardés). */
  function alleger(points, n = MAX_POINTS) {
    if (points.length <= n) return points;
    const out = [];
    for (let i = 0; i < n; i++) out.push(points[Math.round((i * (points.length - 1)) / (n - 1))]);
    return out;
  }
  /** Bulle d'information : tableau HTML dans une section CDATA. */
  function bulle(infos) {
    if (!infos || !infos.length) return '';
    const lignes = infos.map(([k, v]) => `<tr><td style="color:#555;padding-right:10px">${echapper(k)}</td><td><b>${echapper(v)}</b></td></tr>`).join('');
    return `<description><![CDATA[<table style="font-family:sans-serif;font-size:12px">${lignes.replace(/\]\]>/g, ']]&gt;')}</table>]]></description>`;
  }
  const donnee = (nom, valeur) => `<Data name="${echapper(nom)}"><value>${echapper(valeur)}</value></Data>`;
  /** Élément du simulateur qui n'est pas un site (liaison, Fresnel…) : ignoré sans message par l'import des sites (projet.js). */
  const marque = (genre) => `<ExtendedData>${donnee('mbv', genre)}</ExtendedData>`;

  function styles(etiquettes = true) {
    const ligne = (id, hex, l) => `<Style id="${id}"><LineStyle><color>${couleurKml(hex)}</color><width>${l}</width></LineStyle><PolyStyle><color>${couleurKml(hex, 0.25)}</color></PolyStyle></Style>`;
    return [
      ligne('fresnel', COULEURS.fresnel, 1.5).replace('<PolyStyle>', '<PolyStyle><fill>0</fill>'),
      ligne('limite60', COULEURS.limite60, 2),
      ligne('ideal', COULEURS.ideal, 1.5),
      ligne('secteur-optimal', COULEURS.optimal, 1.5).replace(couleurKml(COULEURS.optimal, 0.25), couleurKml(COULEURS.optimal, 0.18)),
      ligne('secteur-degraded', COULEURS.degraded, 1.5).replace(couleurKml(COULEURS.degraded, 0.25), couleurKml(COULEURS.degraded, 0.18)),
      ligne('secteur-down', COULEURS.down, 1.5).replace(couleurKml(COULEURS.down, 0.25), couleurKml(COULEURS.down, 0.18)),
      `<Style id="critique"><IconStyle><color>${couleurKml(COULEURS.critique)}</color><scale>0.9</scale></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle><LineStyle><color>${couleurKml(COULEURS.critique)}</color><width>3</width></LineStyle></Style>`,
      ligne('liaison-optimal', COULEURS.optimal, 4),
      ligne('liaison-degraded', COULEURS.degraded, 4),
      ligne('liaison-down', COULEURS.down, 4),
      `<Style id="site"><IconStyle><color>${couleurKml(COULEURS.site)}</color><scale>1.1</scale></IconStyle><LabelStyle><scale>${etiquettes ? 0.9 : 0}</scale></LabelStyle><LineStyle><color>${couleurKml(COULEURS.pylone)}</color><width>3</width></LineStyle></Style>`,
    ].join('\n');
  }

  function siteKml(s) {
    const sol = fini(s.solM) ? s.solM : 0;
    const h = fini(s.hauteurM) ? Math.max(0, s.hauteurM) : 0;
    const typeTxt = s.type === 'pylone' ? 'pylône' : s.type === 'immeuble' ? 'immeuble' : 'équipement';
    const infos = [
      ['Type', typeTxt],
      ['Latitude', `${s.lat.toFixed(6)}°`],
      ['Longitude', `${s.lon.toFixed(6)}°`],
      ['Altitude du sol', `${Math.round(sol)} m`],
    ];
    if (h) infos.push([s.type === 'equipement' ? 'Hauteur' : 'Hauteur du ' + typeTxt, `${Math.round(h)} m`]);
    // Point au sol (relu par l'import des sites : altitude du sol), mât jusqu'au sommet
    const mat = h > 0 ? `<LineString><altitudeMode>absolute</altitudeMode><coordinates>${coordonnee(s.lat, s.lon, sol)} ${coordonnee(s.lat, s.lon, sol + h)}</coordinates></LineString>` : '';
    return `<Placemark><name>${echapper(s.nom)}</name><styleUrl>#site</styleUrl>${bulle(infos)}<ExtendedData>${donnee('altitude', Math.round(sol * 10) / 10)}${donnee('hauteur', Math.round(h * 10) / 10)}${donnee('type', typeTxt)}</ExtendedData><MultiGeometry><Point><altitudeMode>absolute</altitudeMode><coordinates>${coordonnee(s.lat, s.lon, sol)}</coordinates></Point>${mat}</MultiGeometry></Placemark>`;
  }

  function liaisonKml(l) {
    const st = COULEURS[l.statut] ? l.statut : 'down';
    const pts = alleger(l.points || []);
    if (pts.length < 2) return '';
    const infos = [['État', l.etat || LIBELLE_STATUT[st]]].concat(l.infos || []);
    return `<Placemark><name>${echapper(l.nom)}</name><styleUrl>#liaison-${st}</styleUrl>${bulle(infos)}${marque('liaison')}<LineString><altitudeMode>absolute</altitudeMode><coordinates>${pts.map((p) => coordonnee(p[0], p[1], p[2])).join(' ')}</coordinates></LineString></Placemark>`;
  }

  const ligneAbs = (pts) => `<LineString><altitudeMode>absolute</altitudeMode><coordinates>${pts.map((p) => coordonnee(p[0], p[1], p[2])).join(' ')}</coordinates></LineString>`;
  const statutDe = (x) => (COULEURS[x] && ['optimal', 'degraded', 'down'].includes(x) ? x : 'down');

  /** Enveloppe de la 1ère zone de Fresnel d'un bond (dessus, dessous, côtés, sections) et limite des 60 %. */
  function fresnelKml(z) {
    const lignes = ['haut', 'bas', 'gauche', 'droite']
      .filter((k) => z[k] && z[k].length > 1)
      .map((k) => ligneAbs(alleger(z[k])))
      .concat((z.anneaux || []).filter((a) => a.length > 2).map(ligneAbs));
    const out = [];
    if (lignes.length) out.push(`<Placemark><name>${echapper('1ère zone de Fresnel')}</name><styleUrl>#fresnel</styleUrl>${marque('fresnel')}<MultiGeometry>${lignes.join('')}</MultiGeometry></Placemark>`);
    if (z.bas60 && z.bas60.length > 1) out.push(`<Placemark><name>${echapper('Limite des 60 % (dégagement minimal)')}</name><styleUrl>#limite60</styleUrl>${marque('fresnel')}${ligneAbs(alleger(z.bas60))}</Placemark>`);
    if (z.critique) {
      const c = z.critique;
      out.push(`<Placemark><name>${echapper('Point critique')}</name><styleUrl>#critique</styleUrl>${bulle(c.infos)}${marque('critique')}<MultiGeometry><Point><altitudeMode>absolute</altitudeMode><coordinates>${coordonnee(c.lat, c.lon, c.solM)}</coordinates></Point>${ligneAbs([[c.lat, c.lon, c.solM], [c.lat, c.lon, c.rayonM]])}</MultiGeometry></Placemark>`);
    }
    return out.length ? `<Folder><name>${echapper(z.nom)}</name>${out.join('')}</Folder>` : '';
  }
  /** Secteur d'une station de base BLR : éventail horizontal à la hauteur de l'antenne. */
  function secteurKml(x, genre = 'secteur') {
    if (!x.polygone || x.polygone.length < 3) return '';
    const p = x.polygone.concat([x.polygone[0]]);
    return `<Placemark><name>${echapper(x.nom)}</name><styleUrl>#secteur-${statutDe(x.statut)}</styleUrl>${bulle(x.infos)}${marque(genre)}<Polygon><altitudeMode>absolute</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${p.map((q) => coordonnee(q[0], q[1], q[2])).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
  }
  /** Direction de pointage d'une antenne VSAT (et direction idéale du satellite si elle diffère). */
  function pointageKml(x) {
    if (!x.points || x.points.length < 2) return '';
    const ideal = x.ideal && x.ideal.length > 1 ? `<Placemark><name>${echapper(x.nom + ' — direction du satellite')}</name><styleUrl>#ideal</styleUrl>${marque('pointage')}${ligneAbs(x.ideal)}</Placemark>` : '';
    return `<Placemark><name>${echapper(x.nom)}</name><styleUrl>#liaison-${statutDe(x.statut)}</styleUrl>${bulle(x.infos)}${marque('pointage')}${ligneAbs(x.points)}</Placemark>${ideal}`;
  }

  /**
   * Carte de couverture posée sur le sol (GroundOverlay) : x = { nom, fichier (image du KMZ), emprise { nord, sud, est,
   * ouest }, opacite, description }. Grille régulière en latitude / longitude : l'image tombe exactement sur l'emprise.
   */
  function couvertureKml(x) {
    const E = x.emprise;
    if (!E || ![E.nord, E.sud, E.est, E.ouest].every(fini) || !x.fichier) return '';
    const alpha = Math.round(Math.max(0, Math.min(1, fini(x.opacite) ? x.opacite : 0.6)) * 255).toString(16).padStart(2, '0');
    const desc = x.description ? `<description><![CDATA[${String(x.description).replace(/\]\]>/g, ']]&gt;')}]]></description>` : '';
    return `<GroundOverlay><name>${echapper(x.nom)}</name>${desc}${marque('couverture')}<color>${alpha}ffffff</color><Icon><href>${echapper(x.fichier)}</href></Icon><LatLonBox><north>${+E.nord.toFixed(7)}</north><south>${+E.sud.toFixed(7)}</south><east>${+E.est.toFixed(7)}</east><west>${+E.ouest.toFixed(7)}</west></LatLonBox></GroundOverlay>`;
  }

  /** Point de vue initial : centre des sites, à une distance qui les montre tous, incliné de 55°. */
  function vue(sites) {
    if (!sites.length) return '';
    const lats = sites.map((s) => s.lat);
    const lons = sites.map((s) => s.lon);
    const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const lon = (Math.min(...lons) + Math.max(...lons)) / 2;
    const dLat = (Math.max(...lats) - Math.min(...lats)) * 111320;
    const dLon = (Math.max(...lons) - Math.min(...lons)) * 111320 * Math.cos((lat * Math.PI) / 180);
    const portee = Math.max(3000, Math.min(500000, 1.6 * Math.hypot(dLat, dLon)));
    const sol = sites.reduce((a, s) => a + (fini(s.solM) ? s.solM : 0), 0) / sites.length;
    return `<LookAt><longitude>${+lon.toFixed(7)}</longitude><latitude>${+lat.toFixed(7)}</latitude><altitude>${Math.round(sol)}</altitude><heading>0</heading><tilt>55</tilt><range>${Math.round(portee)}</range><altitudeMode>absolute</altitudeMode></LookAt>`;
  }

  /** Fichier KML 2.2 du réseau. */
  function ecrire(d) {
    const sites = (d.sites || []).filter((s) => fini(s.lat) && fini(s.lon));
    const liaisons = d.liaisons || [];
    const desc = [d.description || '', d.date ? `Exporté le ${d.date} par MicroWave, BLR &amp; VSAT Lab.` : 'Exporté par MicroWave, BLR &amp; VSAT Lab.']
      .concat((d.avertissements || []).map((a) => `<br>⚠ ${echapper(a)}`))
      .filter(Boolean)
      .join(' ');
    const dossier = (nom, corps, ouvert) => (corps.length ? `<Folder><name>${echapper(nom)}</name><open>${ouvert ? 1 : 0}</open>${corps.join('\n')}</Folder>` : '');
    const parMedium = (m) => liaisons.filter((l) => l.medium === m).map(liaisonKml).filter(Boolean);
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      `<Document><name>${echapper(d.titre || 'Réseau')}</name><open>1</open><description><![CDATA[${desc.replace(/\]\]>/g, ']]&gt;')}]]></description>`,
      vue(sites),
      styles(d.etiquettes !== false),
      dossier('Sites', sites.map(siteKml), true),
      dossier('Faisceaux hertziens', parMedium('fh'), true),
      dossier('Boucle locale radio', parMedium('blr'), true),
      dossier('Zones de Fresnel', (d.fresnel || []).map(fresnelKml).filter(Boolean), false),
      dossier('Secteurs BLR', (d.secteurs || []).map((x) => secteurKml(x)).filter(Boolean), false),
      dossier('Faisceaux des antennes actives', (d.faisceaux || []).map((x) => secteurKml(x, 'faisceau')).filter(Boolean), false),
      dossier('Pointage VSAT', (d.pointages || []).map(pointageKml).filter(Boolean), false),
      dossier('Cartes de couverture', (d.couvertures || []).map(couvertureKml).filter(Boolean), true),
      '</Document>',
      '</kml>',
      '',
    ]
      .filter((x) => x !== '')
      .join('\n');
  }

  /* --- Archive KMZ : ZIP sans compression (méthode 0), un seul fichier doc.kml --- */
  const TABLE_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(o) {
    let c = 0xffffffff;
    for (let i = 0; i < o.length; i++) c = TABLE_CRC[(c ^ o[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** UTF-8 sans TextEncoder (fonctionne partout). */
  function utf8(s) {
    const o = [];
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (c < 0x80) o.push(c);
      else if (c < 0x800) o.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) o.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else o.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return Uint8Array.from(o);
  }
  /**
   * KMZ (octets) contenant doc.kml, puis les fichiers joints [{ nom, octets }] (images des cartes de couverture).
   * ZIP sans compression ; date fixe (1er janvier 2020) : mêmes entrées → mêmes octets.
   */
  function kmz(texte, fichiers = []) {
    const entrees = [{ nom: utf8('doc.kml'), data: utf8(texte) }].concat(fichiers.map((f) => ({ nom: utf8(f.nom), data: f.octets })));
    const heure = 0;
    const jour = ((2020 - 1980) << 9) | (1 << 5) | 1;
    const locaux = [];
    const centraux = [];
    let decalage = 0;
    for (const e of entrees) {
      const crc = crc32(e.data);
      const loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true);
      loc.setUint16(4, 20, true);
      loc.setUint16(6, 0x0800, true);
      loc.setUint16(8, 0, true);
      loc.setUint16(10, heure, true);
      loc.setUint16(12, jour, true);
      loc.setUint32(14, crc, true);
      loc.setUint32(18, e.data.length, true);
      loc.setUint32(22, e.data.length, true);
      loc.setUint16(26, e.nom.length, true);
      loc.setUint16(28, 0, true);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint16(12, heure, true);
      cen.setUint16(14, jour, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, e.data.length, true);
      cen.setUint32(24, e.data.length, true);
      cen.setUint16(28, e.nom.length, true);
      cen.setUint32(42, decalage, true);
      locaux.push(new Uint8Array(loc.buffer), e.nom, e.data);
      centraux.push(new Uint8Array(cen.buffer), e.nom);
      decalage += 30 + e.nom.length + e.data.length;
    }
    const tailleCentral = centraux.reduce((a, x) => a + x.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true);
    fin.setUint16(8, entrees.length, true);
    fin.setUint16(10, entrees.length, true);
    fin.setUint32(12, tailleCentral, true);
    fin.setUint32(16, decalage, true);
    const parts = locaux.concat(centraux, [new Uint8Array(fin.buffer)]);
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  MBV.Kml = { COULEURS, LIBELLE_STATUT, MAX_POINTS, echapper, couleurKml, coordonnee, alleger, ecrire, kmz, couvertureKml, crc32, utf8, deplacer, RAYON_TERRE_M };
})(typeof window !== 'undefined' ? window : globalThis);
