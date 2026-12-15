/* =====================================================================
 * terrain.js — Altitudes du terrain hors ligne (sans page ni affichage)
 * MicroWave, BLR & VSAT Lab
 *
 * Contenu (MBV.Terrain) :
 *   - lire(nom, octets) : lit un fichier d'altitudes (modèle numérique de
 *     terrain, MNT) et rend ses tuiles :
 *       SRTM .hgt (1″ ≈ 30 m ou 3″ ≈ 90 m), .hgt.gz, archive .zip ;
 *       GeoTIFF en WGS 84 géographique (Copernicus GLO-30 / GLO-90…) :
 *       entier 16 bits ou flottant 32 bits, sans compression, LZW ou Deflate,
 *       prédicteurs 1, 2 et 3, en bandes ou en blocs ;
 *   - Magasin : tuiles en mémoire, altitude(lat, lon) par interpolation
 *     bilinéaire (la tuile la plus fine d'abord, puis Copernicus, SRTM,
 *     autre GeoTIFF ; une maille vide est ignorée) ;
 *   - Stock : conservation des tuiles sur le poste (IndexedDB du navigateur,
 *     base mbv-terrain version 3 : tuiles, cartes importées, paquets de carte
 *     OpenStreetMap), sans aucun envoi sur le réseau.
 *
 * Une tuile : { id, nom, source, lat0, lon0 (centre du premier point, au
 * nord-ouest), pasLat, pasLon (degrés), nx, ny, donnees (Int16Array ou
 * Float32Array, ligne par ligne du nord au sud), vide (valeur « sans
 * donnée » ou null), nord, sud, ouest, est (centres des points extrêmes),
 * resolutionM, cases (cases de 1° couvertes) }.
 *
 * Ne dépend d'aucun autre fichier. Fonctionne sous Node 18+ (décompression
 * par DecompressionStream).
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});

  const MAX_POINTS = 40e6; // au-delà : découper le fichier en tuiles de 1°
  const SOURCES = ['Copernicus', 'SRTM', 'GeoTIFF']; // préférence à résolution égale
  const M_PAR_DEGRE = 111320; // longueur d'un degré de latitude (m), pour l'affichage
  const BASE = 'mbv-terrain';
  const EN_MEMOIRE = 12; // tuiles gardées en mémoire au plus (au-delà de celles utiles)

  /* ------------------------------------------------------------------
   * 1. OUTILS
   * ------------------------------------------------------------------ */
  function octetsDe(x) {
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    if (Object.prototype.toString.call(x) === '[object ArrayBuffer]') return new Uint8Array(x);
    throw new Error('contenu illisible');
  }
  const pad = (n, l) => String(n).padStart(l, '0');

  /** Nom de la case de 1° qui contient le point : N12W002 (coin sud-ouest). */
  function nomCase(lat, lon) {
    const la = Math.floor(lat + 1e-9);
    const lo = Math.floor(lon + 1e-9);
    return (la < 0 ? 'S' : 'N') + pad(Math.abs(la), 2) + (lo < 0 ? 'W' : 'E') + pad(Math.abs(lo), 3);
  }
  /** Case de 1° indiquée par un nom de fichier (N12W002.hgt, …_N12_00_W002_00_DEM.tif). */
  function caseDuNom(nom) {
    const m = /(?:^|[^A-Z0-9])([NS])(\d{1,2})(?:_00_)?([EW])(\d{1,3})(?![0-9])/i.exec(String(nom).replace(/^.*[\\/]/, ''));
    if (!m) return null;
    const lat = Number(m[2]) * (/s/i.test(m[1]) ? -1 : 1);
    const lon = Number(m[4]) * (/w/i.test(m[3]) ? -1 : 1);
    if (Math.abs(lat) > 89 || lon < -180 || lon > 179) return null;
    return { lat, lon, nom: nomCase(lat, lon) };
  }

  /** Décompression gzip / deflate (zlib) / deflate-raw par le navigateur (ou Node 18+). */
  async function decompresser(octets, format) {
    if (typeof root.DecompressionStream !== 'function' || typeof root.Response !== 'function' || typeof root.Blob !== 'function') {
      throw new Error('ce navigateur ne sait pas décompresser les fichiers : décompressez-les d’abord (fichier .hgt ou GeoTIFF sans compression)');
    }
    try {
      const flux = new root.Blob([octets]).stream().pipeThrough(new root.DecompressionStream(format));
      return new Uint8Array(await new root.Response(flux).arrayBuffer());
    } catch (e) {
      throw new Error('données compressées abîmées');
    }
  }

  /** Complète et contrôle une tuile. */
  function tuile(t) {
    const ok = (v) => Number.isFinite(v);
    if (!(t.nx >= 2 && t.ny >= 2) || !ok(t.lat0) || !ok(t.lon0) || !(t.pasLat > 0) || !(t.pasLon > 0)) throw new Error(`${t.nom} : géoréférencement invalide`);
    if (t.nx * t.ny > MAX_POINTS) throw new Error(`${t.nom} : fichier trop grand (${Math.round((t.nx * t.ny) / 1e6)} millions de points) ; découpez-le en tuiles de 1°`);
    t.nord = t.lat0;
    t.sud = t.lat0 - (t.ny - 1) * t.pasLat;
    t.ouest = t.lon0;
    t.est = t.lon0 + (t.nx - 1) * t.pasLon;
    if (t.nord > 90.001 || t.sud < -90.001 || t.ouest < -180.001 || t.est > 180.001) throw new Error(`${t.nom} : coordonnées hors de la Terre (fichier en WGS 84 géographique attendu)`);
    t.resolutionM = Math.round(t.pasLat * M_PAR_DEGRE);
    const cases = [];
    const laMin = Math.floor(t.sud + 1e-9);
    const loMin = Math.floor(t.ouest + 1e-9);
    for (let la = laMin; la <= Math.max(laMin, Math.ceil(t.nord - 1e-9) - 1); la++)
      for (let lo = loMin; lo <= Math.max(loMin, Math.ceil(t.est - 1e-9) - 1); lo++) cases.push(nomCase(la, lo));
    t.cases = cases;
    t.type = Object.prototype.toString.call(t.donnees) === '[object Int16Array]' ? 'i16' : 'f32';
    if (!t.nom) t.nom = cases.length === 1 ? cases[0] : cases[0] + '…' + cases[cases.length - 1];
    t.id = `${t.source} ${t.nom} ${t.resolutionM} m`;
    let min = Infinity;
    let max = -Infinity;
    let vides = 0;
    const d = t.donnees;
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      if (estVide(t, v)) vides++;
      else {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (vides === d.length) throw new Error(`${t.nom} : aucune altitude dans ce fichier`);
    t.min = min;
    t.max = max;
    t.vides = vides;
    return t;
  }
  function estVide(t, v) {
    return v !== v || (t.vide !== null && t.vide !== undefined && v === t.vide) || v < -1000 || v > 9000;
  }

  /* ------------------------------------------------------------------
   * 2. SRTM (.hgt) : entiers 16 bits gros-boutiens, n × n points
   * ------------------------------------------------------------------ */
  function lireHgt(nom, contenu) {
    const o = octetsDe(contenu);
    const n = Math.round(Math.sqrt(o.length / 2));
    if (n < 2 || n * n * 2 !== o.length) throw new Error(`${nom} : taille inattendue pour un fichier SRTM .hgt (${o.length} octets)`);
    const c = caseDuNom(nom);
    if (!c) throw new Error(`${nom} : le nom doit indiquer la case de 1° (exemple : N12W002.hgt)`);
    const d = new Int16Array(n * n);
    for (let i = 0; i < d.length; i++) d[i] = ((o[2 * i] << 8) | o[2 * i + 1]) << 16 >> 16;
    return tuile({ nom: c.nom, source: 'SRTM', lat0: c.lat + 1, lon0: c.lon, pasLat: 1 / (n - 1), pasLon: 1 / (n - 1), nx: n, ny: n, donnees: d, vide: -32768 });
  }

  /* ------------------------------------------------------------------
   * 3. GeoTIFF (une bande, WGS 84 géographique)
   * ------------------------------------------------------------------ */
  const TAILLE_TYPE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8 };

  function lireEtiquettes(nom, o) {
    const le = o[0] === 0x49 && o[1] === 0x49;
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    const u16 = (p) => dv.getUint16(p, le);
    const u32 = (p) => dv.getUint32(p, le);
    const magic = u16(2);
    if (magic === 43) throw new Error(`${nom} : format BigTIFF non pris en charge`);
    if (magic !== 42) throw new Error(`${nom} : fichier TIFF abîmé`);
    const abime = () => new Error(`${nom} : fichier TIFF abîmé (fichier tronqué ?)`);
    const ifd = u32(4);
    if (ifd + 2 > o.length) throw abime();
    const n = u16(ifd);
    if (ifd + 2 + 12 * n > o.length) throw abime();
    const tags = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + 12 * i;
      const tag = u16(e);
      const type = u16(e + 2);
      const cnt = u32(e + 4);
      const t = TAILLE_TYPE[type];
      if (!t) continue;
      const sz = t * cnt;
      const p = sz <= 4 ? e + 8 : u32(e + 8);
      if (p + sz > o.length) throw abime();
      if (type === 2) {
        let s = '';
        for (let k = 0; k < cnt; k++) s += String.fromCharCode(o[p + k]);
        tags[tag] = s.replace(/\0+$/, '');
        continue;
      }
      const v = [];
      for (let k = 0; k < cnt; k++) {
        const q = p + k * t;
        if (type === 1 || type === 7) v.push(o[q]);
        else if (type === 3) v.push(u16(q));
        else if (type === 4) v.push(u32(q));
        else if (type === 6) v.push(dv.getInt8(q));
        else if (type === 8) v.push(dv.getInt16(q, le));
        else if (type === 9) v.push(dv.getInt32(q, le));
        else if (type === 11) v.push(dv.getFloat32(q, le));
        else if (type === 12) v.push(dv.getFloat64(q, le));
        else if (type === 5) v.push(u32(q) / (u32(q + 4) || 1));
        else if (type === 10) v.push(dv.getInt32(q, le) / (dv.getInt32(q + 4, le) || 1));
        else v.push(Number(dv.getBigUint64(q, le)));
      }
      tags[tag] = v;
    }
    return { tags, le };
  }

  /** Décodeur LZW de TIFF (codes de poids fort d'abord, changement de largeur anticipé). */
  function lzw(src, attendu) {
    const out = new Uint8Array(attendu);
    const prefixe = new Int32Array(4096);
    const suffixe = new Uint8Array(4096);
    const premier = new Uint8Array(4096);
    const long = new Uint16Array(4096);
    for (let i = 0; i < 256; i++) {
      prefixe[i] = -1;
      suffixe[i] = i;
      premier[i] = i;
      long[i] = 1;
    }
    let op = 0;
    let bit = 0;
    const total = src.length * 8;
    let largeur = 9;
    let suivant = 258;
    let ancien = -1;
    const lireCode = () => {
      if (bit + largeur > total) return 257;
      let v = 0;
      for (let k = 0; k < largeur; k++, bit++) v = (v << 1) | ((src[bit >> 3] >> (7 - (bit & 7))) & 1);
      return v;
    };
    const ecrire = (code) => {
      const l = long[code];
      let c = code;
      for (let k = l - 1; k >= 0; k--) {
        if (op + k < attendu) out[op + k] = suffixe[c];
        c = prefixe[c];
      }
      op += l;
    };
    const ajouter = (pre, car) => {
      if (suivant >= 4096) return;
      prefixe[suivant] = pre;
      suffixe[suivant] = car;
      premier[suivant] = premier[pre];
      long[suivant] = long[pre] + 1;
      suivant++;
      if (suivant >= (1 << largeur) - 1 && largeur < 12) largeur++;
    };
    while (op < attendu) {
      const code = lireCode();
      if (code === 257) break;
      if (code === 256) {
        largeur = 9;
        suivant = 258;
        ancien = -1;
        continue;
      }
      if (ancien < 0) {
        if (code > 255) throw new Error('données LZW abîmées');
        ecrire(code);
      } else if (code < suivant) {
        ecrire(code);
        ajouter(ancien, premier[code]);
      } else if (code === suivant) {
        ajouter(ancien, premier[ancien]);
        ecrire(code);
      } else throw new Error('données LZW abîmées');
      ancien = code;
    }
    return out.subarray(0, Math.min(op, attendu));
  }

  async function lireTiff(nom, contenu) {
    const o = octetsDe(contenu);
    const { tags, le } = lireEtiquettes(nom, o);
    const un = (k, d) => (tags[k] && tags[k].length ? tags[k][0] : d);
    const L = un(256);
    const H = un(257);
    const bits = un(258, 1);
    const fmt = un(339, 1);
    const comp = un(259, 1);
    const pred = un(317, 1);
    if (!L || !H) throw new Error(`${nom} : dimensions absentes`);
    if (un(277, 1) !== 1) throw new Error(`${nom} : une seule bande d’altitudes attendue`);
    let type;
    if (fmt === 3 && bits === 32) type = 'f32';
    else if (fmt === 2 && bits === 16) type = 'i16';
    else if (fmt === 1 && bits === 16) type = 'u16';
    else if (fmt === 2 && bits === 32) type = 'i32';
    else throw new Error(`${nom} : type de données non pris en charge (entier 16 bits ou flottant 32 bits attendu)`);
    if (![1, 5, 8, 32946].includes(comp)) throw new Error(`${nom} : compression ${comp} non prise en charge (acceptées : aucune, LZW, Deflate)`);
    if (![1, 2, 3].includes(pred) || (pred === 3 && type !== 'f32')) throw new Error(`${nom} : prédicteur ${pred} non pris en charge`);

    // Géoréférencement
    const echelle = tags[33550];
    const ancre = tags[33922];
    if (!echelle || !ancre || ancre.length < 6) throw new Error(`${nom} : géoréférencement absent (GeoTIFF en WGS 84 géographique attendu)`);
    const cles = {};
    const gk = tags[34735] || [];
    for (let i = 4; i + 3 < gk.length; i += 4) if (gk[i + 1] === 0) cles[gk[i]] = gk[i + 3];
    if (cles[1024] !== undefined && cles[1024] !== 2) throw new Error(`${nom} : projection non prise en charge ; exportez le fichier en WGS 84 géographique (EPSG:4326)`);
    if (cles[2048] !== undefined && cles[2048] !== 4326) throw new Error(`${nom} : système géodésique ${cles[2048]} non pris en charge ; WGS 84 (EPSG:4326) attendu`);
    const aire = cles[1025] !== 2; // PixelIsArea par défaut : coordonnée = coin du pixel
    const sx = echelle[0];
    const sy = echelle[1];
    const lon0 = ancre[3] - ancre[0] * sx + (aire ? sx / 2 : 0);
    const lat0 = ancre[4] + ancre[1] * sy - (aire ? sy / 2 : 0);
    let vide = null;
    if (typeof tags[42113] === 'string' && tags[42113].trim() !== '') {
      const v = parseFloat(tags[42113]);
      if (Number.isFinite(v)) vide = type === 'f32' ? Math.fround(v) : v;
    }

    // Blocs (tuiles TIFF) ou bandes
    let bw;
    let bh;
    let offs;
    let lens;
    if (tags[322]) {
      bw = un(322);
      bh = un(323);
      offs = tags[324];
      lens = tags[325];
    } else {
      bw = L;
      bh = Math.min(un(278, H), H);
      offs = tags[273];
      lens = tags[279];
    }
    if (!offs || !lens || offs.length !== lens.length) throw new Error(`${nom} : fichier TIFF abîmé (blocs de données absents)`);
    const parLigne = Math.ceil(L / bw);
    const nb = parLigne * Math.ceil(H / bh);
    if (offs.length < nb) throw new Error(`${nom} : fichier TIFF abîmé (blocs manquants)`);
    if (L * H > MAX_POINTS) throw new Error(`${nom} : fichier trop grand (${Math.round((L * H) / 1e6)} millions de points) ; découpez-le en tuiles de 1°`);
    const bps = bits / 8;
    const donnees = type === 'i16' ? new Int16Array(L * H) : new Float32Array(L * H);
    const taches = [];
    for (let b = 0; b < nb; b++) {
      taches.push(
        (async () => {
          const bx = (b % parLigne) * bw;
          const by = Math.floor(b / parLigne) * bh;
          const lignes = tags[322] ? bh : Math.min(bh, H - by);
          const attendu = bw * lignes * bps;
          if (offs[b] + lens[b] > o.length) throw new Error(`${nom} : fichier TIFF abîmé (fichier tronqué ?)`);
          let brut = o.subarray(offs[b], offs[b] + lens[b]);
          if (comp === 5) brut = lzw(brut, attendu);
          else if (comp === 8 || comp === 32946) brut = await decompresser(brut, 'deflate');
          if (brut.length < attendu) throw new Error(`${nom} : fichier TIFF abîmé (bloc incomplet)`);
          const dv = new DataView(brut.buffer, brut.byteOffset, attendu);
          const ligne = new Float64Array(bw);
          const tmp = pred === 3 ? new Uint8Array(bw * 4) : null;
          const dvt = tmp ? new DataView(tmp.buffer) : null;
          const dvt2 = new DataView(new ArrayBuffer(4));
          for (let r = 0; r < lignes; r++) {
            const y = by + r;
            const base = r * bw * bps;
            if (pred === 3) {
              // Prédicteur flottant : différences d'octets, puis octets rangés par poids
              const t = brut.subarray(base, base + bw * 4);
              const acc = new Uint8Array(t);
              for (let i = 1; i < acc.length; i++) acc[i] = (acc[i] + acc[i - 1]) & 255;
              for (let i = 0; i < bw; i++) for (let k = 0; k < 4; k++) tmp[4 * i + k] = acc[k * bw + i];
              for (let i = 0; i < bw; i++) ligne[i] = dvt.getFloat32(4 * i, false);
            } else if (pred === 2 && type === 'f32') {
              // Prédicteur horizontal sur flottants : différences des mots de 32 bits
              let acc = 0;
              for (let i = 0; i < bw; i++) {
                acc = (acc + dv.getUint32(base + 4 * i, le)) >>> 0;
                dvt2.setUint32(0, acc);
                ligne[i] = dvt2.getFloat32(0);
              }
            } else {
              for (let i = 0; i < bw; i++) {
                const p = base + i * bps;
                ligne[i] = type === 'f32' ? dv.getFloat32(p, le) : type === 'i16' ? dv.getInt16(p, le) : type === 'u16' ? dv.getUint16(p, le) : dv.getInt32(p, le);
              }
              if (pred === 2) {
                // Prédicteur horizontal : chaque valeur = écart avec la précédente (arithmétique modulo 2^bits)
                const m = bits === 16 ? 65536 : 4294967296;
                const signe = type === 'u16' ? 0 : m / 2;
                for (let i = 1; i < bw; i++) {
                  let v = (ligne[i] + ligne[i - 1]) % m;
                  if (v < 0) v += m;
                  if (signe && v >= signe) v -= m;
                  ligne[i] = v;
                }
              }
            }
            if (y >= H) continue;
            const n = Math.min(bw, L - bx);
            for (let i = 0; i < n; i++) donnees[y * L + bx + i] = ligne[i];
          }
        })()
      );
    }
    await Promise.all(taches);
    const source = /copernicus|_DSM_/i.test(nom) ? 'Copernicus' : /srtm/i.test(nom) ? 'SRTM' : 'GeoTIFF';
    const c = caseDuNom(nom);
    const t = { nom: '', source, lat0, lon0, pasLat: sy, pasLon: sx, nx: L, ny: H, donnees, vide };
    // Nom : la case de 1° si le fichier en couvre exactement une
    if (c && Math.abs(lat0 - (c.lat + 1)) < sy && Math.abs(lon0 - c.lon) < sx) t.nom = c.nom;
    return tuile(t);
  }

  /* ------------------------------------------------------------------
   * 4. ARCHIVES ZIP ET LECTURE D'UN FICHIER
   * ------------------------------------------------------------------ */
  function entreesZip(nom, o) {
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    let fin = -1;
    for (let p = o.length - 22; p >= Math.max(0, o.length - 65557); p--) {
      if (dv.getUint32(p, true) === 0x06054b50) {
        fin = p;
        break;
      }
    }
    if (fin < 0) throw new Error(`${nom} : archive ZIP abîmée`);
    const n = dv.getUint16(fin + 10, true);
    let p = dv.getUint32(fin + 16, true);
    if (p === 0xffffffff) throw new Error(`${nom} : archive ZIP64 non prise en charge`);
    const res = [];
    for (let i = 0; i < n; i++) {
      if (p + 46 > o.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error(`${nom} : archive ZIP abîmée`);
      const p0 = p;
      const methode = dv.getUint16(p + 10, true);
      const taille = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true);
      const le = dv.getUint16(p + 30, true);
      const lc = dv.getUint16(p + 32, true);
      const loc = dv.getUint32(p + 42, true);
      let s = '';
      for (let k = 0; k < ln; k++) s += String.fromCharCode(o[p + 46 + k]);
      p += 46 + ln + le + lc;
      if (loc + 30 > o.length || dv.getUint32(loc, true) !== 0x04034b50) throw new Error(`${nom} : archive ZIP abîmée`);
      const debut = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
      if (debut + taille > o.length) throw new Error(`${nom} : archive ZIP abîmée (fichier tronqué ?)`);
      res.push({ nom: s, methode, taille: dv.getUint32(p0 + 24, true), donnees: o.subarray(debut, debut + taille) });
    }
    return res;
  }

  /**
   * Fichiers d'une archive ZIP (KMZ…) : [{ nom, donnees (décompressées) }].
   * garder(nom, taille) facultatif : seuls les fichiers retenus sont
   * décompressés (taille : octets une fois décompressé).
   */
  async function lireZip(nom, contenu, garder) {
    const res = [];
    for (const e of entreesZip(nom, octetsDe(contenu))) {
      if (garder && !garder(e.nom, e.taille)) continue;
      if (e.methode === 0) res.push({ nom: e.nom, donnees: e.donnees });
      else if (e.methode === 8) res.push({ nom: e.nom, donnees: await decompresser(e.donnees, 'deflate-raw') });
    }
    return res;
  }

  /**
   * Lit un fichier d'altitudes. Rend une promesse d'une liste de tuiles
   * (une archive peut en contenir plusieurs). Erreur claire sinon.
   */
  async function lire(nom, contenu) {
    const o = octetsDe(contenu);
    if (o.length < 8) throw new Error(`${nom} : fichier vide ou tronqué`);
    if (o[0] === 0x50 && o[1] === 0x4b && o[2] === 3 && o[3] === 4) {
      const res = [];
      for (const e of entreesZip(nom, o)) {
        if (!/\.(hgt|tiff?)(\.gz)?$/i.test(e.nom)) continue;
        let d;
        if (e.methode === 0) d = e.donnees;
        else if (e.methode === 8) d = await decompresser(e.donnees, 'deflate-raw');
        else throw new Error(`${e.nom} : méthode de compression ZIP ${e.methode} non prise en charge`);
        res.push(...(await lire(e.nom.replace(/^.*\//, ''), d)));
      }
      if (!res.length) throw new Error(`${nom} : aucune tuile d’altitudes (.hgt ou .tif) dans l’archive`);
      return res;
    }
    if (o[0] === 0x1f && o[1] === 0x8b) return lire(nom.replace(/\.gz$/i, ''), await decompresser(o, 'gzip'));
    if ((o[0] === 0x49 && o[1] === 0x49 && o[2] === 42 && o[3] === 0) || (o[0] === 0x4d && o[1] === 0x4d && o[2] === 0 && (o[3] === 42 || o[3] === 43)) || (o[0] === 0x49 && o[1] === 0x49 && o[2] === 43)) return [await lireTiff(nom, o)];
    if (/\.hgt$/i.test(nom)) return [lireHgt(nom, o)];
    throw new Error(`${nom} : format non reconnu (attendus : .hgt, .hgt.gz, .zip, GeoTIFF .tif)`);
  }

  /* ------------------------------------------------------------------
   * 5. MAGASIN : tuiles en mémoire et altitude d'un point
   * ------------------------------------------------------------------ */
  function Magasin() {
    this.tuiles = [];
    this.n = 0;
    this.version = 0; // change à chaque ajout ou retrait (profils à recalculer)
  }
  Magasin.prototype = {
    /** Ajoute (ou remplace) une tuile. */
    ajouter(t) {
      this.tuiles = this.tuiles.filter((x) => x.id !== t.id);
      t.ordre = ++this.n;
      this.tuiles.push(t);
      this.tuiles.sort((a, b) => a.pasLat - b.pasLat || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || b.ordre - a.ordre);
      this.version++;
      return t;
    },
    retirer(id) {
      const n = this.tuiles.length;
      this.tuiles = this.tuiles.filter((x) => x.id !== id);
      if (this.tuiles.length !== n) this.version++;
    },
    vider() {
      this.tuiles = [];
      this.version++;
    },
    a(id) {
      return this.tuiles.some((x) => x.id === id);
    },
    /** Valeur du point de grille (i, j) d'une tuile, cherché au besoin dans une tuile voisine de même pas. */
    point(t, i, j) {
      if (i < t.nx && j < t.ny) {
        const v = t.donnees[j * t.nx + i];
        return estVide(t, v) ? null : v;
      }
      const lat = t.lat0 - j * t.pasLat;
      const lon = t.lon0 + i * t.pasLon;
      for (const o of this.tuiles) {
        if (o === t || Math.abs(o.pasLat - t.pasLat) > 1e-12 || Math.abs(o.pasLon - t.pasLon) > 1e-12) continue;
        const ii = Math.round((lon - o.lon0) / o.pasLon);
        const jj = Math.round((o.lat0 - lat) / o.pasLat);
        if (ii < 0 || jj < 0 || ii >= o.nx || jj >= o.ny) continue;
        if (Math.abs(o.lon0 + ii * o.pasLon - lon) > o.pasLon * 1e-3 || Math.abs(o.lat0 - jj * o.pasLat - lat) > o.pasLat * 1e-3) continue;
        const v = o.donnees[jj * o.nx + ii];
        return estVide(o, v) ? null : v;
      }
      // Bord du fichier sans voisine : point ignoré (l'interpolation garde les points de la tuile)
      return null;
    },
    /** Altitude d'un point dans une tuile (bilinéaire), ou null (hors tuile ou maille vide). */
    dans(t, lat, lon) {
      const fx = (lon - t.lon0) / t.pasLon;
      const fy = (t.lat0 - lat) / t.pasLat;
      const e = 1e-7;
      if (fx < -e || fy < -e || fx > t.nx - e || fy > t.ny - e) return null;
      const i = Math.min(Math.max(Math.floor(fx + e), 0), t.nx - 1);
      const j = Math.min(Math.max(Math.floor(fy + e), 0), t.ny - 1);
      const u = Math.min(Math.max(fx - i, 0), 1);
      const v = Math.min(Math.max(fy - j, 0), 1);
      let s = 0;
      let w = 0;
      const coins = [
        [0, 0, (1 - u) * (1 - v)],
        [1, 0, u * (1 - v)],
        [0, 1, (1 - u) * v],
        [1, 1, u * v],
      ];
      for (const [di, dj, p] of coins) {
        if (p <= 1e-12) continue;
        const z = this.point(t, i + di, j + dj);
        if (z === null) continue;
        s += p * z;
        w += p;
      }
      return w > 1e-9 ? s / w : null;
    },
    /** Altitude et origine : { altitudeM, tuile, source, resolutionM } ou null (aucune tuile). */
    interroger(lat, lon) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      for (const t of this.tuiles) {
        if (lat > t.nord + t.pasLat * 1e-6 || lat < t.sud - t.pasLat || lon < t.ouest - t.pasLon * 1e-6 || lon > t.est + t.pasLon) continue;
        const z = this.dans(t, lat, lon);
        if (z !== null) return { altitudeM: z, tuile: t.id, source: t.source, resolutionM: t.resolutionM };
      }
      // Terrain d'exercice (île fictive, en mer) : toujours disponible, fabriqué à la première demande
      if (dansExercice(lat, lon) && !this.a(ID_EXERCICE)) {
        this.ajouter(exercice());
        return this.interroger(lat, lon);
      }
      return null;
    },
    altitude(lat, lon) {
      const r = this.interroger(lat, lon);
      return r ? r.altitudeM : null;
    },
    /**
     * Profil du terrain entre deux points { lat, lon } : n + 1 altitudes à pas
     * régulier sur l'arc de grand cercle. Rend { h, sources, resolutionM } ou
     * { manquantes } (cases de 1° sans altitude) si un point n'a pas d'altitude.
     */
    profil(a, b, n) {
      const h = new Array(n + 1);
      const sources = new Set();
      const manquantes = new Set();
      let res = Infinity;
      for (let i = 0; i <= n; i++) {
        const p = pointSurArc(a, b, i / n);
        const r = this.interroger(p.lat, p.lon);
        if (!r) {
          manquantes.add(nomCase(p.lat, p.lon));
          continue;
        }
        h[i] = r.altitudeM;
        sources.add(r.source);
        res = Math.min(res, r.resolutionM);
      }
      if (manquantes.size) return { manquantes: [...manquantes].sort() };
      return { h, sources: [...sources], resolutionM: res };
    },
  };

  /** Point à la fraction t (0 → a, 1 → b) de l'arc de grand cercle entre deux points. */
  function pointSurArc(a, b, t) {
    const R = Math.PI / 180;
    const p1 = a.lat * R;
    const l1 = a.lon * R;
    const p2 = b.lat * R;
    const l2 = b.lon * R;
    const dd = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
    if (dd < 1e-12) return { lat: a.lat, lon: a.lon };
    const A = Math.sin((1 - t) * dd) / Math.sin(dd);
    const B = Math.sin(t * dd) / Math.sin(dd);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    return { lat: Math.atan2(z, Math.hypot(x, y)) / R, lon: Math.atan2(y, x) / R };
  }
  /** Points (environ tous les 0,05°) d'un trajet : pour savoir quelles tuiles mettre en mémoire. */
  function pointsDuTrajet(a, b) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b.lat - a.lat), Math.abs(b.lon - a.lon)) / 0.05));
    const out = [];
    for (let i = 0; i <= n; i++) out.push(pointSurArc(a, b, i / n));
    return out;
  }

  /** Description d'une tuile sans ses données (pour la liste et le stockage). */
  function fiche(t) {
    const f = {};
    for (const k of ['id', 'nom', 'source', 'lat0', 'lon0', 'pasLat', 'pasLon', 'nx', 'ny', 'vide', 'nord', 'sud', 'ouest', 'est', 'resolutionM', 'cases', 'type', 'min', 'max', 'vides', 'importe', 'fichier', 'origine']) f[k] = t[k];
    f.octets = t.donnees ? t.donnees.byteLength : t.octets;
    return f;
  }

  /* ------------------------------------------------------------------
   * 6. STOCK : tuiles gardées sur le poste (IndexedDB), jamais envoyées
   * ------------------------------------------------------------------ */
  const Stock = {
    disponible() {
      return !!root.indexedDB;
    },
    base() {
      if (!root.indexedDB) return Promise.reject(new Error('ce navigateur ne permet pas de garder les altitudes sur le poste'));
      if (Stock._db) return Stock._db;
      Stock._db = new Promise((ok, ko) => {
        let r;
        try {
          r = root.indexedDB.open(BASE, 3);
        } catch (e) {
          return ko(new Error('stockage des altitudes refusé par le navigateur (navigation privée ?)'));
        }
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('fiches')) db.createObjectStore('fiches', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('donnees')) db.createObjectStore('donnees');
          if (!db.objectStoreNames.contains('cartes')) db.createObjectStore('cartes', { keyPath: 'id' }); // version 2 : fonds de carte
          if (!db.objectStoreNames.contains('vecteurs')) db.createObjectStore('vecteurs', { keyPath: 'id' }); // version 3 : paquets de carte OSM
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(new Error('stockage des altitudes indisponible (' + (r.error && r.error.name) + ')'));
        r.onblocked = () => ko(new Error('stockage des altitudes bloqué : fermez les autres onglets de l’application'));
      });
      Stock._db.catch(() => (Stock._db = null));
      return Stock._db;
    },
    _tx(magasins, mode, f) {
      return Stock.base().then(
        (db) =>
          new Promise((ok, ko) => {
            const tx = db.transaction(magasins, mode);
            let res;
            tx.oncomplete = () => ok(res);
            const erreur = () => {
              const n = tx.error && tx.error.name;
              ko(new Error(n === 'QuotaExceededError' ? 'espace de stockage insuffisant sur ce poste : supprimez des tuiles' : 'stockage des altitudes impossible (' + n + ')'));
            };
            tx.onerror = erreur;
            tx.onabort = erreur;
            f(tx, (v) => (res = v));
          })
      );
    },
    /** Fiches des tuiles gardées (sans les altitudes), triées par nom. */
    liste() {
      return Stock._tx(['fiches'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('fiches').getAll();
        r.onsuccess = () => rendre(r.result.sort((a, b) => (a.nom + a.source).localeCompare(b.nom + b.source)));
      });
    },
    enregistrer(t) {
      const f = fiche(t);
      const buf = t.donnees.buffer.slice(t.donnees.byteOffset, t.donnees.byteOffset + t.donnees.byteLength);
      return Stock._tx(['fiches', 'donnees'], 'readwrite', (tx) => {
        tx.objectStore('donnees').put(buf, t.id);
        tx.objectStore('fiches').put(f);
      });
    },
    supprimer(id) {
      return Stock._tx(['fiches', 'donnees'], 'readwrite', (tx) => {
        tx.objectStore('fiches').delete(id);
        tx.objectStore('donnees').delete(id);
      });
    },
    /** Cartes de fond importées : { id, nom, emprise, largeur, hauteur, type, octets (fichier image), importe }. */
    listeCartes() {
      return Stock._tx(['cartes'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('cartes').getAll();
        r.onsuccess = () => rendre(r.result.map((c) => Object.assign({}, c, { octets: undefined, taille: c.octets ? c.octets.byteLength : 0 })).sort((a, b) => a.nom.localeCompare(b.nom)));
      });
    },
    enregistrerCarte(c) {
      return Stock._tx(['cartes'], 'readwrite', (tx) => tx.objectStore('cartes').put(c));
    },
    supprimerCarte(id) {
      return Stock._tx(['cartes'], 'readwrite', (tx) => tx.objectStore('cartes').delete(id));
    },
    /** Paquets de carte vectorielle (.mbvcarte) : { id, nom, emprise, attribution, dateDonnees, octets (fichier), importe }. */
    listeVecteurs() {
      return Stock._tx(['vecteurs'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('vecteurs').getAll();
        r.onsuccess = () => rendre(r.result.map((c) => Object.assign({}, c, { octets: undefined, taille: c.octets ? c.octets.byteLength : 0 })).sort((a, b) => a.nom.localeCompare(b.nom)));
      });
    },
    enregistrerVecteurs(c) {
      return Stock._tx(['vecteurs'], 'readwrite', (tx) => tx.objectStore('vecteurs').put(c));
    },
    supprimerVecteurs(id) {
      return Stock._tx(['vecteurs'], 'readwrite', (tx) => tx.objectStore('vecteurs').delete(id));
    },
    chargerVecteurs(id) {
      return Stock._tx(['vecteurs'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('vecteurs').get(id);
        r.onsuccess = () => rendre(r.result || null);
      });
    },
    chargerCarte(id) {
      return Stock._tx(['cartes'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('cartes').get(id);
        r.onsuccess = () => rendre(r.result || null);
      });
    },
    charger(f) {
      return Stock._tx(['donnees'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('donnees').get(f.id);
        r.onsuccess = () => {
          if (!r.result) return rendre(null);
          const t = Object.assign({}, f);
          t.donnees = f.type === 'i16' ? new Int16Array(r.result) : new Float32Array(r.result);
          rendre(t);
        };
      });
    },
  };

  /**
   * Met en mémoire (magasin) les tuiles gardées qui couvrent ces points
   * [{ lat, lon }]. Rend { chargees, manquantes } (cases de 1° sans tuile).
   */
  async function preparer(magasin, points) {
    const fiches = await Stock.liste();
    const cases = [...new Set(points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => nomCase(p.lat, p.lon)))];
    const manquantes = [];
    const utiles = new Set();
    let chargees = 0;
    for (const c of cases) {
      const ici = fiches.filter((f) => f.cases.includes(c));
      if (!ici.length && c !== EXERCICE.case) manquantes.push(c);
      for (const f of ici) {
        utiles.add(f.id);
        if (magasin.a(f.id)) continue;
        const t = await Stock.charger(f);
        if (t) {
          magasin.ajouter(t);
          chargees++;
        }
      }
    }
    // Mémoire bornée : on libère les tuiles inutiles ici, les plus anciennes d'abord
    const libres = magasin.tuiles.filter((t) => !utiles.has(t.id) && t.id !== ID_EXERCICE).sort((a, b) => a.ordre - b.ordre);
    while (magasin.tuiles.length > EN_MEMOIRE && libres.length) magasin.retirer(libres.shift().id);
    return { chargees, manquantes };
  }

  /* ------------------------------------------------------------------
   * Téléchargement facultatif des tuiles (carte façon Pathloss, étape 4).
   * Désactivé par défaut ; l'application ne le propose que sur demande de
   * l'utilisateur (réglage du poste), jamais pendant un examen. Source par
   * défaut : « Terrain Tiles » (AWS Open Data, format SRTM .hgt.gz, cases
   * de 1°, d'après SRTM / NASA), qui autorise les requêtes d'une page web.
   * ------------------------------------------------------------------ */
  const URL_MNT_EN_LIGNE = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/{lat}/{case}.hgt.gz';
  const MAX_OCTETS_EN_LIGNE = 60 * 1048576; // une case de 1° pèse de 2 à 10 Mo compressée
  const MAX_CASES_EN_LIGNE = 9; // cases téléchargées par demande
  /** Adresse contrôlée : https (ou http local pour les essais), {case} obligatoire ({lat} facultatif). */
  function controlerUrlMnt(u) {
    const s = String(u || '').trim();
    if (!/^https:\/\/[^\s/]+\/\S*$/i.test(s) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/\S*$/i.test(s)) throw new Error('adresse des altitudes : https://… attendue');
    if (!s.includes('{case}')) throw new Error('adresse des altitudes : {case} attendu (ex. ' + URL_MNT_EN_LIGNE + ')');
    if (/[<>"'`\s]/.test(s)) throw new Error('adresse des altitudes : caractère interdit');
    return s;
  }
  /** Adresse d'une case : {case} = N12W002, {lat} = N12. */
  const urlCase = (modele, nom) => modele.split('{case}').join(nom).split('{lat}').join(nom.slice(0, 3));
  /**
   * Télécharge et lit la tuile d'une case. o : { url (modèle), fetch?, signal? }.
   * @returns tuiles lues (au moins une couvrant la case), source « en ligne » notée dans `origine`
   */
  async function telecharger(nom, o = {}) {
    const modele = controlerUrlMnt(o.url || URL_MNT_EN_LIGNE);
    const f = o.fetch || root.fetch;
    if (typeof f !== 'function') throw new Error('téléchargement impossible dans ce navigateur');
    const adresse = urlCase(modele, nom);
    let r;
    try {
      r = await f(adresse, { signal: o.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    } catch (e) {
      throw new Error(`${nom} : serveur injoignable (connexion, adresse ou autorisation du serveur)`);
    }
    if (r.status === 404 || r.status === 403) throw new Error(`${nom} : case absente du serveur (mer, ou hors de la couverture)`);
    if (!r.ok) throw new Error(`${nom} : réponse ${r.status} du serveur`);
    const taille = Number(r.headers && r.headers.get ? r.headers.get('content-length') : 0);
    if (taille > MAX_OCTETS_EN_LIGNE) throw new Error(`${nom} : fichier trop gros (${Math.round(taille / 1048576)} Mo)`);
    const octets = await r.arrayBuffer();
    if (octets.byteLength > MAX_OCTETS_EN_LIGNE) throw new Error(`${nom} : fichier trop gros`);
    const fichier = adresse.replace(/[?#].*$/, '').replace(/^.*\//, '') || nom + '.hgt';
    const tuiles = await lire(fichier, octets);
    if (!tuiles.some((t) => t.cases.includes(nom))) throw new Error(`${nom} : le fichier reçu ne couvre pas cette case`);
    const hote = /^https?:\/\/([^/]+)/i.exec(adresse)[1];
    for (const t of tuiles) {
      t.fichier = fichier;
      t.origine = 'téléchargée (' + hote + ')';
    }
    return tuiles;
  }

  /* ------------------------------------------------------------------
   * Terrain d'exercice (carte façon Pathloss, étape 6 : tutoriel T6, TP 26).
   * Île FICTIVE placée en plein Atlantique (case N05W025, aucune terre réelle :
   * pas de conflit avec les tuiles importées), fabriquée par le code (aucun
   * fichier) : présente dans tous les paquets, hors ligne, identique partout.
   * Plateau côtier, chaîne centrale nord-sud (Pic central, 640 m environ),
   * colline de l'Ouest et colline du Nord-Est ; mer à 0 m.
   * ------------------------------------------------------------------ */
  const EXERCICE = { case: 'N05W025', nom: 'Île d’exercice (fictive)', source: 'Exercice', n: 1201 };
  const ID_EXERCICE = 'Exercice N05W025 93 m';
  const dansExercice = (lat, lon) => lat >= 5 && lat <= 6 && lon >= -25 && lon <= -24;
  const cloche = (la, lo, la0, lo0, sla, slo) => Math.exp(-(((la - la0) / sla) ** 2 + ((lo - lo0) / slo) ** 2));
  /** Altitude (m) du terrain d'exercice, avant arrondi au mètre (fonction connue : vérifiable). */
  function altitudeExercice(la, lo) {
    const u = (lo + 24.5) / 0.22;
    const v = (la - 5.5) / 0.14;
    const r2 = u * u + v * v;
    if (r2 >= 1) return 0;
    const cote = 1 - r2; // 0 sur le rivage, 1 au centre
    let z = 120 * cote;
    z += 520 * cloche(la, lo, 5.5, -24.5, 0.1, 0.025); // chaîne centrale (Pic central)
    z += 200 * cloche(la, lo, 5.47, -24.62, 0.015, 0.015); // colline de l'Ouest
    z += 230 * cloche(la, lo, 5.58, -24.4, 0.016, 0.016); // colline du Nord-Est
    z += 6 * Math.sin(la * 157) * Math.cos(lo * 131); // modelé du terrain
    return Math.max(1, z * Math.min(1, cote * 8)); // côte en pente douce, île au-dessus de la mer
  }
  let tuileExercice = null;
  /** Tuile du terrain d'exercice (3″, 1201 × 1201 points, mètres entiers), fabriquée une fois. */
  function exercice() {
    if (tuileExercice) return tuileExercice;
    const n = EXERCICE.n;
    const d = new Int16Array(n * n);
    for (let j = 0; j < n; j++) {
      const la = 6 - j / (n - 1);
      if (la < 5.3 || la > 5.7) continue;
      for (let i = 0; i < n; i++) {
        const lo = -25 + i / (n - 1);
        if (lo < -24.75 || lo > -24.25) continue;
        d[j * n + i] = Math.round(altitudeExercice(la, lo));
      }
    }
    tuileExercice = tuile({ nom: EXERCICE.case, source: EXERCICE.source, lat0: 6, lon0: -25, pasLat: 1 / (n - 1), pasLon: 1 / (n - 1), nx: n, ny: n, donnees: d, vide: -32768 });
    tuileExercice.origine = 'terrain d’exercice fictif (fabriqué par l’application)';
    tuileExercice.fichier = '';
    return tuileExercice;
  }

  const magasin = new Magasin();

  MBV.Terrain = {
    EXERCICE,
    ID_EXERCICE,
    altitudeExercice,
    exercice,
    URL_MNT_EN_LIGNE,
    MAX_OCTETS_EN_LIGNE,
    MAX_CASES_EN_LIGNE,
    controlerUrlMnt,
    urlCase,
    telecharger,
    SOURCES,
    MAX_POINTS,
    nomCase,
    caseDuNom,
    lire,
    lireZip,
    lireHgt,
    lireTiff,
    lzw,
    fiche,
    Magasin,
    magasin,
    Stock,
    pointSurArc,
    pointsDuTrajet,
    preparer: (points, m) => preparer(m || magasin, points),
    altitude: (lat, lon) => magasin.altitude(lat, lon),
    interroger: (lat, lon) => magasin.interroger(lat, lon),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Terrain;
})(typeof window !== 'undefined' ? window : globalThis);
