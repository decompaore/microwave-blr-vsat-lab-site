/* =====================================================================
 * cartes-uit.js — Cartes numériques de l'UIT-R (sans page ni réseau)
 * MicroWave, BLR & VSAT Lab
 *
 * Les recommandations de propagation de l'UIT-R (P.837 pluie, P.839 hauteur
 * de pluie, P.453 réfractivité, P.530, P.836 vapeur d'eau, P.840 nuages…)
 * fournissent leurs données sous forme de grilles mondiales : un fichier de
 * valeurs et deux fichiers de mêmes dimensions donnant la latitude et la
 * longitude de chaque point (matrices de texte, dans l'archive .zip de la
 * recommandation). Le sens des latitudes (nord → sud ou sud → nord) et la
 * convention des longitudes (−180 à 180 ou 0 à 360) changent d'une
 * recommandation à l'autre : ils sont lus dans ces deux fichiers, jamais
 * supposés.
 *
 * Contenu (MBV.CartesUIT) :
 *   - lireMatrice(texte) : matrice de nombres d'un fichier texte ;
 *   - assembler(fichiers, rec) : cartes formées des fichiers de valeurs et de
 *     leurs grilles de latitudes / longitudes ;
 *   - lire(nom, octets) : cartes d'une archive .zip de l'UIT, ou d'un groupe
 *     de fichiers texte (valeurs + LAT + LON) ;
 *   - Carte.valeur(lat, lon, methode) : interpolation de l'UIT-R P.1144
 *     (bilinéaire, bicubique, plus proche voisin) ;
 *   - Magasin (cartes en mémoire), Stock (IndexedDB « mbv-uit », rien n'est
 *     envoyé), preparer() (charge les cartes gardées sur le poste).
 *
 * Les cartes ne sont jamais dans le dépôt ni dans les paquets (reproduction
 * soumise à l'accord de l'UIT) : l'utilisateur les importe sur chaque poste.
 * Utilise MBV.Terrain.lireZip (terrain.js, chargé avant) pour les archives.
 * Fonctionne sous Node 18+.
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const BASE = 'mbv-uit';
  const MAX_VALEURS = 30e6; // points d'une carte au plus (R0,01 de la P.837-7 : 4,2 millions)
  const TOL = 1e-6; // tolérance sur les pas de grille (degrés)
  const MAX_IMBRIQUEE = 200e6; // archive contenue dans une autre : au-delà (logiciel, documents), elle n'est pas ouverte

  /**
   * Cartes connues : clé utilisée par les calculs, recommandation, motif du
   * nom de fichier (sans extension), libellé, unité, interpolation prescrite.
   * Dans une archive de l'UIT, seules ces cartes (et leurs grilles) sont
   * lues ; une carte absente de cette liste, donnée en fichiers texte, est
   * gardée sous son nom (clé « autre »).
   */
  const CATALOGUE = [
    { cle: 'r001', rec: 'P.837', motif: /^R001$/i, libelle: 'Intensité de pluie dépassée 0,01 % du temps (R0,01)', unite: 'mm/h', interp: 'bilineaire' },
    { cle: 'h0', rec: 'P.839', motif: /^(ESA0HEIGHT|H0)$/i, libelle: 'Hauteur moyenne de l’isotherme 0 °C (h0)', unite: 'km', interp: 'bilineaire' },
    { cle: 'dn50', rec: 'P.453', motif: /^DN50$/i, libelle: 'Gradient de réfractivité médian du 1er km (ΔN)', unite: 'N/km', interp: 'bilineaire' },
    { cle: 'n050', rec: 'P.453', motif: /^N050$/i, libelle: 'Réfractivité médiane au niveau de la mer (N0)', unite: 'N', interp: 'bilineaire' },
    { cle: 'dn1', rec: 'P.453', motif: /^(DN65M_01D00(_V1)?|DNDZ_01)$/i, libelle: 'Gradient de réfractivité des 65 premiers mètres non dépassé 1 % du temps (dN1)', unite: 'N/km', interp: 'bilineaire' },
    { cle: 'nwet', rec: 'P.453', motif: /^NWET_ANNUAL_50$/i, libelle: 'Terme humide de la réfractivité au sol, médiane annuelle (Nwet)', unite: 'N', interp: 'bilineaire' },
    { cle: 'rho50', rec: 'P.836', motif: /^RHO_?50(_V\d+)?$/i, libelle: 'Densité de vapeur d’eau au sol dépassée 50 % du temps (ρ)', unite: 'g/m³', interp: 'bilineaire' },
    { cle: 'vsch50', rec: 'P.836', motif: /^VSCH_?50(_V\d+)?$/i, libelle: 'Hauteur d’échelle de la vapeur d’eau (50 %)', unite: 'km', interp: 'bilineaire' },
    { cle: 'topo836', rec: 'P.836', motif: /^TOPO_?0DOT5$/i, libelle: 'Altitude de référence des cartes de vapeur d’eau', unite: 'km', interp: 'bicubique' },
    { cle: 't1510', rec: 'P.1510', motif: /^T_?ANNUAL$/i, libelle: 'Température moyenne annuelle au sol', unite: 'K', interp: 'bilineaire' },
    { cle: 'ml840', rec: 'P.840', motif: /^(ML|M_L|MLOGNORMAL|LOGNORMAL_?M(EAN)?)(_V\d+)?$/i, libelle: 'Paramètre log-normal mL de l’eau liquide des nuages', unite: '', interp: 'bilineaire' },
    { cle: 'sl840', rec: 'P.840', motif: /^(SL|S_L|SLOGNORMAL|LOGNORMAL_?S(TDEV)?)(_V\d+)?$/i, libelle: 'Paramètre log-normal sL de l’eau liquide des nuages', unite: '', interp: 'bilineaire' },
    { cle: 'pl840', rec: 'P.840', motif: /^(PL|P_L|PCLW|LOGNORMAL_?P(CLW)?)(_V\d+)?$/i, libelle: 'Probabilité de nuages PL', unite: '%', interp: 'bilineaire' },
    { cle: 'dn75', rec: 'P.530', motif: /^DN75$/i, libelle: 'Gradient de réfractivité dN75 (trajets multiples)', unite: 'N/km', interp: 'bilineaire' },
    { cle: 'logk', rec: 'P.530', motif: /^LOGK$/i, libelle: 'Facteur géoclimatique log K (trajets multiples)', unite: '', interp: 'bilineaire' },
    { cle: 'sa', rec: 'P.530', motif: /^GTOPO_30$/i, libelle: 'Écart type des altitudes du terrain (sa)', unite: 'm', interp: 'bilineaire' },
  ];
  /**
   * Grilles décrites par le texte d'une recommandation dont les archives ne
   * contiennent pas de fichiers LAT / LON : utilisées seulement pour cette
   * recommandation et ces dimensions exactes (jamais supposées ailleurs).
   */
  const GRILLES_DECRITES = [
    // UIT-R P.840-9, partie 15 (« Readme »), tableau 1 : première rangée à −90°, +0,25° ; première colonne à −180°, +0,25°
    { rec: 'P.840', lignes: 721, colonnes: 1441, lat0: -90, dlat: 0.25, lon0: -180, dlon: 0.25, source: 'grille décrite par la P.840-9 (partie 15, tableau 1)' },
  ];
  const INTERPOLATIONS = { bilineaire: 'bilinéaire', bicubique: 'bicubique', proche: 'plus proche voisin' };

  /* ------------------------------------------------------------------
   * 1. LECTURE DES FICHIERS TEXTE
   * ------------------------------------------------------------------ */
  function texteDe(x) {
    if (typeof x === 'string') return x;
    const o = x instanceof Uint8Array ? x : new Uint8Array(x.buffer || x, x.byteOffset || 0, x.byteLength);
    return new TextDecoder('utf-8').decode(o);
  }

  /**
   * Matrice de nombres d'un fichier texte (séparateurs : espaces, tabulations,
   * virgules ou points-virgules ; une ligne par rangée). Toutes les rangées
   * doivent avoir le même nombre de valeurs. « NaN » : point sans donnée
   * (P.836-6 près du pôle Nord), jamais lu comme une valeur.
   * @returns {{ lignes: number, colonnes: number, valeurs: Float64Array }}
   */
  function lireMatrice(texte, nom = 'fichier') {
    const t = texteDe(texte).replace(/^﻿/, '');
    const rangees = t.split(/\r\n|\n|\r/);
    let colonnes = -1;
    let lignes = 0;
    let valeurs = new Float64Array(1024);
    let n = 0;
    for (let i = 0; i < rangees.length; i++) {
      const r = rangees[i].trim();
      if (!r) continue;
      const champs = r.split(/[\s,;]+/);
      if (colonnes < 0) colonnes = champs.length;
      else if (champs.length !== colonnes) throw new Error(`${nom} : ligne ${i + 1} de ${champs.length} valeurs au lieu de ${colonnes}`);
      if (n + colonnes > MAX_VALEURS) throw new Error(`${nom} : carte trop grande (plus de ${MAX_VALEURS / 1e6} millions de points)`);
      if (n + colonnes > valeurs.length) {
        const v = new Float64Array(Math.max(valeurs.length * 2, n + colonnes));
        v.set(valeurs.subarray(0, n));
        valeurs = v;
      }
      for (const c of champs) {
        const vide = /^nan$/i.test(c); // point sans donnée
        const x = vide ? NaN : Number(c);
        if (!vide && !Number.isFinite(x)) throw new Error(`${nom} : ligne ${i + 1}, « ${c.slice(0, 20)} » n’est pas un nombre`);
        valeurs[n++] = x;
      }
      lignes++;
    }
    if (!lignes) throw new Error(`${nom} : fichier vide`);
    return { lignes, colonnes, valeurs: valeurs.slice(0, n) };
  }

  /* ------------------------------------------------------------------
   * 2. GRILLES DE LATITUDES ET DE LONGITUDES
   * ------------------------------------------------------------------ */
  /** Valeurs d'une matrice constantes le long des rangées (latitudes) ou des colonnes (longitudes) ? */
  function constante(m, sens) {
    const { lignes: L, colonnes: C, valeurs: v } = m;
    if (sens === 'rangee') {
      for (let i = 0; i < L; i++) for (let j = 1; j < C; j++) if (Math.abs(v[i * C + j] - v[i * C]) > TOL) return false;
    } else {
      for (let j = 0; j < C; j++) for (let i = 1; i < L; i++) if (Math.abs(v[i * C + j] - v[j]) > TOL) return false;
    }
    return true;
  }
  /** Suite régulière : { debut, pas } ou null. */
  function reguliere(x, nom) {
    if (x.length < 2) throw new Error(`${nom} : grille d’un seul point`);
    const pas = (x[x.length - 1] - x[0]) / (x.length - 1);
    if (!(Math.abs(pas) > TOL)) throw new Error(`${nom} : pas de grille nul`);
    for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - (x[0] + i * pas)) > 1e-4 * Math.abs(pas) + TOL) throw new Error(`${nom} : grille irrégulière (pas non constant)`);
    return { debut: x[0], pas };
  }
  /**
   * Axe d'une grille (latitudes le long des rangées, longitudes le long des
   * colonnes), lu dans un fichier compagnon : matrice de même taille que les
   * valeurs, ou vecteur de la bonne longueur.
   */
  function axe(m, quoi, L, C, nom) {
    const n = quoi === 'lat' ? L : C;
    let x = null;
    if (m.lignes === L && m.colonnes === C && L > 1 && C > 1) {
      if (quoi === 'lat' && constante(m, 'rangee')) x = Array.from({ length: L }, (_, i) => m.valeurs[i * C]);
      if (quoi === 'lon' && constante(m, 'colonne')) x = Array.from(m.valeurs.subarray(0, C));
    } else if (m.lignes * m.colonnes === n && (m.lignes === 1 || m.colonnes === 1)) x = Array.from(m.valeurs);
    if (!x) return null;
    return reguliere(x, nom);
  }
  /** Rôle probable d'un fichier d'après son nom : 'lat', 'lon' ou 'valeurs'. */
  function role(nom) {
    const b = base(nom);
    if (/(^|_)LAT|LAT($|_)|^ESALAT/i.test(b)) return 'lat';
    if (/(^|_)LON|LON($|_)|^ESALON/i.test(b)) return 'lon';
    return 'valeurs';
  }
  const base = (nom) => String(nom).replace(/^.*[\\/]/, '').replace(/\.(txt|csv|dat)$/i, '');

  /** Recommandation et version d'après un nom d'archive (R-REC-P.837-7-201706-I…) : { rec, version } ou null. */
  function recDuNom(nom) {
    const m = /P\.?\s?(\d{3,4})(?:-(\d{1,2}))?/i.exec(String(nom));
    return m ? { rec: 'P.' + m[1], version: m[2] ? Number(m[2]) : null } : null;
  }
  function entreeCatalogue(nom, rec) {
    const b = base(nom);
    return CATALOGUE.find((c) => c.motif.test(b) && (!rec || c.rec === rec)) || CATALOGUE.find((c) => c.motif.test(b)) || null;
  }

  /* ------------------------------------------------------------------
   * 3. CARTE ET INTERPOLATION (UIT-R P.1144)
   * ------------------------------------------------------------------ */
  /** Noyau bicubique de Keys (a = −0,5), UIT-R P.1144 annexe 1. */
  function K(d) {
    d = Math.abs(d);
    if (d <= 1) return 1.5 * d * d * d - 2.5 * d * d + 1;
    if (d < 2) return -0.5 * d * d * d + 2.5 * d * d - 4 * d + 2;
    return 0;
  }

  /**
   * Carte : grille régulière en degrés. o : { id, nom, cle, rec, version,
   * libelle, unite, interp, lat0, dlat, lon0, dlon, lignes, colonnes, donnees }.
   */
  function Carte(o) {
    Object.assign(this, o);
    const etendue = Math.abs(o.dlon) * o.colonnes;
    // Tour complet en longitude (avec ou sans colonne répétée à 360°) : les colonnes se raccordent
    this.tour = Math.abs(etendue - 360) < Math.abs(o.dlon) * 0.5 + TOL || Math.abs(etendue - Math.abs(o.dlon) - 360) < TOL;
    this.repetee = this.tour && Math.abs(etendue - Math.abs(o.dlon) - 360) < TOL; // dernière colonne = première
  }
  Carte.prototype = {
    /** Position fractionnaire (rangée, colonne) d'un point, ou null hors de la carte. */
    position(lat, lon) {
      const r = (lat - this.lat0) / this.dlat;
      if (r < -TOL || r > this.lignes - 1 + TOL) return null;
      let c = (lon - this.lon0) / this.dlon;
      const nTour = this.repetee ? this.colonnes - 1 : this.colonnes;
      if (this.tour) c = ((c % nTour) + nTour) % nTour;
      else {
        // longitude donnée dans l'autre convention (0 à 360 ou −180 à 180)
        if (c < -TOL || c > this.colonnes - 1 + TOL) {
          const c2 = (lon + (lon < 0 ? 360 : -360) - this.lon0) / this.dlon;
          if (c2 < -TOL || c2 > this.colonnes - 1 + TOL) return null;
          c = c2;
        }
      }
      return { r: Math.min(Math.max(r, 0), this.lignes - 1), c };
    },
    /** Valeur brute au point de grille (i, j), colonnes raccordées sur le tour complet. */
    brut(i, j) {
      i = Math.min(Math.max(i, 0), this.lignes - 1);
      const nTour = this.repetee ? this.colonnes - 1 : this.colonnes;
      if (this.tour) j = ((j % nTour) + nTour) % nTour;
      else j = Math.min(Math.max(j, 0), this.colonnes - 1);
      return this.donnees[i * this.colonnes + j];
    },
    /**
     * Les 4 points de grille qui entourent (lat, lon), avec leur poids
     * bilinéaire : [{ lat, lon, poids, valeur }], ou null hors carte
     * (méthodes qui corrigent chaque point avant d'interpoler : P.836).
     */
    voisins(lat, lon) {
      const p = this.position(lat, lon);
      if (!p) return null;
      const R = Math.floor(p.r);
      const C = Math.floor(p.c);
      const fr = p.r - R;
      const fc = p.c - C;
      const pt = (i, j, poids) => ({ lat: this.lat0 + this.dlat * Math.min(Math.max(i, 0), this.lignes - 1), lon: this.lon0 + this.dlon * j, poids, valeur: this.brut(i, j) });
      return [pt(R, C, (1 - fr) * (1 - fc)), pt(R + 1, C, fr * (1 - fc)), pt(R, C + 1, (1 - fr) * fc), pt(R + 1, C + 1, fr * fc)];
    },
    /**
     * Valeur interpolée (UIT-R P.1144) au point (lat, lon en degrés, sud et
     * ouest négatifs ; longitude acceptée de −180 à 360). null hors carte.
     */
    valeur(lat, lon, methode) {
      const p = this.position(lat, lon);
      if (!p) return null;
      const m = methode || this.interp || 'bilineaire';
      const { r, c } = p;
      if (m === 'proche') {
        const v = this.brut(Math.round(r), Math.round(c));
        return Number.isNaN(v) ? null : v;
      }
      const R = Math.floor(r);
      const C = Math.floor(c);
      if (m === 'bicubique') {
        let s = 0;
        for (let a = -1; a <= 2; a++) {
          let ligne = 0;
          for (let b = -1; b <= 2; b++) ligne += this.brut(R + a, C + b) * K(c - (C + b));
          s += ligne * K(r - (R + a));
        }
        return Number.isNaN(s) ? null : s;
      }
      const fr = r - R;
      const fc = c - C;
      const v =
        this.brut(R, C) * (1 - fr) * (1 - fc) +
        this.brut(R + 1, C) * fr * (1 - fc) +
        this.brut(R, C + 1) * (1 - fr) * fc +
        this.brut(R + 1, C + 1) * fr * fc;
      return Number.isNaN(v) ? null : v; // un point sans donnée parmi les voisins
    },
  };

  /** Description d'une carte sans ses valeurs (liste, stockage). */
  function fiche(c) {
    const f = {};
    for (const k of ['id', 'nom', 'cle', 'rec', 'version', 'libelle', 'unite', 'interp', 'lat0', 'dlat', 'lon0', 'dlon', 'lignes', 'colonnes', 'min', 'max', 'fichier', 'importe', 'grille']) if (c[k] !== undefined) f[k] = c[k];
    f.octets = c.donnees ? c.donnees.byteLength : c.octets || 0;
    return f;
  }

  /**
   * Forme les cartes d'un groupe de fichiers [{ nom, texte | matrice, dossier }] :
   * chaque fichier de valeurs est associé aux grilles de latitudes et de
   * longitudes de mêmes dimensions, de son dossier d'abord (une archive peut
   * contenir des grilles de mêmes dimensions mais d'orientations
   * différentes : P.453-14) ; si plusieurs grilles possibles se
   * contredisent, la carte est écartée. rec : { rec, version } (nom de l'archive).
   */
  function assembler(fichiers, rec, nomGroupe = 'cartes') {
    const m = fichiers.map((f) => ({ nom: base(f.nom), dossier: f.dossier || '', role: role(f.nom), mat: f.matrice || lireMatrice(f.texte, base(f.nom)) }));
    const lats = m.filter((f) => f.role === 'lat');
    const lons = m.filter((f) => f.role === 'lon');
    const cartes = [];
    const ignores = [];
    /** Carte d'un fichier de valeurs sur la grille (la, lo) ; grille : source de la grille si elle vient du texte de la recommandation. */
    const nouvelle = (f, la, lo, grille) => {
      const { lignes: L, colonnes: C } = f.mat;
      // Une maille de marge au-delà des limites est admise (grille TOPO de la P.836-6 : 90,5° à −90,5°, −0,5° à 360,5°)
      const mLat = Math.abs(la.pas) + TOL;
      const mLon = Math.abs(lo.pas) + TOL;
      if (Math.abs(la.debut) > 90 + mLat || Math.abs(la.debut + la.pas * (L - 1)) > 90 + mLat) throw new Error(`${f.nom} : latitudes hors de −90 à 90°`);
      if (Math.min(lo.debut, lo.debut + lo.pas * (C - 1)) < -180 - mLon || Math.max(lo.debut, lo.debut + lo.pas * (C - 1)) > 360 + mLon) throw new Error(`${f.nom} : longitudes hors de −180 à 360°`);
      const cat = entreeCatalogue(f.nom, rec && rec.rec);
      let min = Infinity;
      let max = -Infinity;
      const donnees = new Float32Array(f.mat.valeurs);
      for (const v of donnees) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const r = (rec && rec.rec) || (cat && cat.rec) || '';
      return new Carte({
        id: (r ? r + (rec && rec.version !== null && rec.version !== undefined ? '-' + rec.version : '') + '/' : '') + f.nom.toUpperCase(),
        nom: f.nom,
        cle: cat ? cat.cle : 'autre',
        rec: r,
        version: rec && rec.version !== undefined ? rec.version : null,
        libelle: cat ? cat.libelle : f.nom,
        unite: cat ? cat.unite : '',
        interp: cat ? cat.interp : 'bilineaire',
        lat0: la.debut,
        dlat: la.pas,
        lon0: lo.debut,
        dlon: lo.pas,
        lignes: L,
        colonnes: C,
        min,
        max,
        donnees,
        ...(grille ? { grille } : {}),
      });
    };
    for (const f of m.filter((x) => x.role === 'valeurs')) {
      const { lignes: L, colonnes: C } = f.mat;
      const choisir = (grilles, quoi) => {
        const lire = (gs) => gs.map((g) => axe(g.mat, quoi, L, C, g.nom)).filter(Boolean);
        let c = lire(grilles.filter((g) => g.dossier === f.dossier));
        if (!c.length) c = lire(grilles);
        if (c.some((x) => Math.abs(x.debut - c[0].debut) > TOL || Math.abs(x.pas - c[0].pas) > TOL)) return 'ambigu';
        return c[0] || null;
      };
      const la = choisir(lats, 'lat');
      const lo = choisir(lons, 'lon');
      const decrite = (!la || !lo) && GRILLES_DECRITES.find((g) => rec && g.rec === rec.rec && g.lignes === L && g.colonnes === C);
      if (decrite && !lats.length && !lons.length) {
        cartes.push(nouvelle(f, { debut: decrite.lat0, pas: decrite.dlat }, { debut: decrite.lon0, pas: decrite.dlon }, decrite.source));
        continue;
      }
      if (la === 'ambigu' || lo === 'ambigu') {
        ignores.push(`${f.nom} (${L} × ${C}) : plusieurs grilles de ${la === 'ambigu' ? 'latitudes' : 'longitudes'} différentes possibles (donnez les fichiers de cette carte seuls)`);
        continue;
      }
      if (!la || !lo) {
        ignores.push(`${f.nom} (${L} × ${C}) : ${!la && !lo ? 'grilles de latitudes et de longitudes' : !la ? 'grille de latitudes' : 'grille de longitudes'} de mêmes dimensions absente`);
        continue;
      }
      cartes.push(nouvelle(f, la, lo));
    }
    if (!cartes.length) throw new Error(`${nomGroupe} : aucune carte complète (un fichier de valeurs avec ses fichiers de latitudes et de longitudes)` + (ignores.length ? ' — ' + ignores.join(' ; ') : ''));
    return { cartes, ignores };
  }

  /**
   * Lit des fichiers de cartes : archive .zip de l'UIT (éventuellement
   * imbriquée) ou fichiers texte (.txt, .csv) donnés ensemble.
   * fichiers : [{ nom, octets }]. Rend { cartes, ignores }.
   * Dans une archive, seules les cartes du catalogue et les grilles de
   * latitudes et de longitudes sont décompressées (les archives de l'UIT
   * contiennent aussi des centaines de cartes mensuelles, des notices et des
   * logiciels) ; une archive contenue de plus de maxImbriquee octets n'est
   * pas ouverte. options.aussi : expression régulière de noms de cartes hors
   * catalogue à lire quand même (banc de validation).
   */
  async function lire(fichiers, options = {}) {
    const maxImbriquee = options.maxImbriquee || MAX_IMBRIQUEE;
    const textes = [];
    const ignores = [];
    let horsCatalogue = 0;
    let rec = null;
    const zip = MBV.Terrain && MBV.Terrain.lireZip;
    const garder = (profondeur) => (n, taille) => {
      if (/\/$/.test(n) || /(^|\/)__MACOSX\//.test(n)) return false;
      if (/\.zip$/i.test(n)) {
        if (profondeur >= 2) return false;
        if (taille > maxImbriquee) {
          ignores.push(`${n.replace(/^.*\//, '')} : archive de ${Math.round(taille / 1e6)} Mo non ouverte (logiciel ou documents)`);
          return false;
        }
        return true;
      }
      if (!/\.(txt|csv|dat)$/i.test(n)) return false;
      if (role(n) !== 'valeurs' || entreeCatalogue(n) || (options.aussi && options.aussi.test(base(n)))) return true;
      horsCatalogue++;
      return false;
    };
    async function ajouter(nom, octets, profondeur, contenant) {
      const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
      if (o.length >= 4 && o[0] === 0x50 && o[1] === 0x4b && o[2] === 3 && o[3] === 4) {
        if (!zip) throw new Error(`${nom} : lecture des archives ZIP indisponible (terrain.js absent)`);
        if (profondeur > 2) return;
        rec = rec || recDuNom(nom);
        for (const e of await zip(nom, o, garder(profondeur))) {
          rec = rec || recDuNom(e.nom);
          await ajouter(e.nom, e.donnees, profondeur + 1, nom);
        }
        return;
      }
      if (/\.(txt|csv|dat)$/i.test(nom)) textes.push({ nom, texte: texteDe(o), dossier: (contenant || '') + '|' + nom.replace(/[^\\/]*$/, '') });
    }
    for (const f of fichiers) await ajouter(f.nom, f.octets, 0);
    const noms = fichiers.map((f) => f.nom).join(', ');
    if (horsCatalogue) ignores.push(`${horsCatalogue} autre${horsCatalogue > 1 ? 's' : ''} fichier${horsCatalogue > 1 ? 's' : ''} de l’archive non lu${horsCatalogue > 1 ? 's' : ''} (cartes non utilisées par le simulateur, notices)`);
    if (!textes.some((t) => role(t.nom) === 'valeurs')) {
      if (horsCatalogue) throw new Error(`${noms} : aucune carte utilisée par le simulateur dans l’archive (${horsCatalogue} autre${horsCatalogue > 1 ? 's' : ''} fichier${horsCatalogue > 1 ? 's' : ''} non lu${horsCatalogue > 1 ? 's' : ''})`);
      if (!textes.length) throw new Error(`${noms} : aucun fichier de carte (.txt ou .csv), attendu : l’archive .zip de la recommandation UIT-R ou ses fichiers texte`);
    }
    const r = assembler(textes, rec, noms);
    r.ignores.push(...ignores);
    return r;
  }

  /* ------------------------------------------------------------------
   * 4. MAGASIN : cartes en mémoire
   * ------------------------------------------------------------------ */
  function Magasin() {
    this.cartes = [];
    this._version = 0;
  }
  Magasin.prototype = {
    ajouter(c) {
      if (!(c instanceof Carte)) c = new Carte(c);
      this.cartes = this.cartes.filter((x) => x.id !== c.id).concat(c);
      this._version++;
      return c;
    },
    retirer(id) {
      const n = this.cartes.length;
      this.cartes = this.cartes.filter((x) => x.id !== id);
      if (this.cartes.length !== n) this._version++;
    },
    vider() {
      this.cartes = [];
      this._version++;
    },
    a(id) {
      return this.cartes.some((c) => c.id === id);
    },
    version() {
      return this._version;
    },
    /** Carte d'une clé du catalogue (la version la plus récente de la recommandation d'abord). */
    carte(cle) {
      const l = this.cartes.filter((c) => c.cle === cle);
      if (!l.length) return null;
      return l.sort((a, b) => (b.version || 0) - (a.version || 0))[0];
    },
    /** { valeur, carte } au point, ou null (carte absente ou point hors carte). */
    valeur(cle, lat, lon, methode) {
      const c = this.carte(cle);
      if (!c) return null;
      const v = c.valeur(lat, lon, methode);
      return v === null ? null : { valeur: v, carte: c };
    },
  };

  /* ------------------------------------------------------------------
   * 5. STOCK : cartes gardées sur le poste (IndexedDB), jamais envoyées
   * ------------------------------------------------------------------ */
  const Stock = {
    disponible() {
      return !!root.indexedDB;
    },
    base() {
      if (!root.indexedDB) return Promise.reject(new Error('ce navigateur ne permet pas de garder les cartes UIT sur le poste'));
      if (Stock._db) return Stock._db;
      Stock._db = new Promise((ok, ko) => {
        let r;
        try {
          r = root.indexedDB.open(BASE, 1);
        } catch (e) {
          return ko(new Error('stockage des cartes UIT refusé par le navigateur (navigation privée ?)'));
        }
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('fiches')) db.createObjectStore('fiches', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('donnees')) db.createObjectStore('donnees');
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(new Error('stockage des cartes UIT indisponible (' + (r.error && r.error.name) + ')'));
        r.onblocked = () => ko(new Error('stockage des cartes UIT bloqué : fermez les autres onglets de l’application'));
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
              ko(new Error(n === 'QuotaExceededError' ? 'espace de stockage insuffisant sur ce poste : supprimez des cartes ou des tuiles' : 'stockage des cartes UIT impossible (' + n + ')'));
            };
            tx.onerror = erreur;
            tx.onabort = erreur;
            f(tx, (v) => (res = v));
          })
      );
    },
    /** Fiches des cartes gardées (sans les valeurs), triées par recommandation puis nom. */
    liste() {
      return Stock._tx(['fiches'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('fiches').getAll();
        r.onsuccess = () => rendre(r.result.sort((a, b) => a.id.localeCompare(b.id)));
      });
    },
    enregistrer(c) {
      const f = fiche(c);
      const buf = c.donnees.buffer.slice(c.donnees.byteOffset, c.donnees.byteOffset + c.donnees.byteLength);
      return Stock._tx(['fiches', 'donnees'], 'readwrite', (tx) => {
        tx.objectStore('donnees').put(buf, c.id);
        tx.objectStore('fiches').put(f);
      });
    },
    supprimer(id) {
      return Stock._tx(['fiches', 'donnees'], 'readwrite', (tx) => {
        tx.objectStore('fiches').delete(id);
        tx.objectStore('donnees').delete(id);
      });
    },
    charger(f) {
      return Stock._tx(['donnees'], 'readonly', (tx, rendre) => {
        const r = tx.objectStore('donnees').get(f.id);
        r.onsuccess = () => rendre(r.result ? new Carte(Object.assign({}, f, { donnees: new Float32Array(r.result) })) : null);
      });
    },
  };

  /** Met en mémoire toutes les cartes gardées sur le poste (une fois). Rend le nombre de cartes chargées. */
  async function preparer(magasin) {
    const fiches = await Stock.liste();
    let n = 0;
    const ids = new Set(fiches.map((f) => f.id));
    for (const c of magasin.cartes.slice()) if (!ids.has(c.id)) magasin.retirer(c.id); // supprimée ailleurs
    for (const f of fiches) {
      if (magasin.a(f.id)) continue;
      const c = await Stock.charger(f);
      if (c) {
        magasin.ajouter(c);
        n++;
      }
    }
    return n;
  }

  const magasin = new Magasin();

  MBV.CartesUIT = {
    CATALOGUE,
    INTERPOLATIONS,
    MAX_VALEURS,
    MAX_IMBRIQUEE,
    lireMatrice,
    assembler,
    lire,
    recDuNom,
    entreeCatalogue,
    noyauBicubique: K,
    Carte,
    fiche,
    Magasin,
    magasin,
    Stock,
    preparer: (m) => preparer(m || magasin),
    valeur: (cle, lat, lon, methode) => magasin.valeur(cle, lat, lon, methode),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.CartesUIT;
})(typeof window !== 'undefined' ? window : globalThis);
