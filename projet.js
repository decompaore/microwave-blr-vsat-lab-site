/* =====================================================================
 * projet.js — Modèle de projet (sans page ni affichage)
 * MicroWave, BLR & VSAT Lab
 *
 * Contenu (MBV.Projet) :
 *   - constantes du plan et catalogue des équipements (valeurs par défaut) ;
 *   - emptyTopology, lire (fichier ou TP → projet), ecrire (projet → objet), enregistrer (projet → fichier),
 *     ouvrir (texte d'un fichier → projet) : format versionné, migrations, contrôles ;
 *   - modele(etat) : géométrie, hauteurs, distances, voisinage, obstacles et
 *     règles de raccordement d'un projet. `etat` fournit :
 *       topo   le projet { nodes, links, flows, settings } ;
 *       t      horloge de simulation (s), pour les terminaux mobiles ;
 *       cable  'ethernet' | 'fiber' : câble posé entre deux équipements IP.
 *     Les fonctions relisent `etat` à chaque appel : plusieurs modèles peuvent
 *     coexister (un par projet).
 *
 * Dépend de : radio_physics.js, d2d_physics.js, pannes.js (types connus), terrain.js (relief réel, facultatif), catalogue.js (équipements du projet, format 5), mesures.js (mesures de terrain, formats 6 et 7) ; moteur.js (version, à l'enregistrement). Fonctionne sous Node.
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const U = MBV.Util;
  const D2 = MBV.D2D;
  const num = (v, d = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };

  /* ------------------------------------------------------------------
   * 1. CONSTANTES & CATALOGUE
   * ------------------------------------------------------------------ */
  const GRID = 50; // px monde par carreau
  const HORIZON_Y = 260; // séparation espace / sol
  const GROUND_MIN_Y = 310;
  const ORBIT_Y = { GEO: 60, MEO: 130, LEO: 200 };
  const REF = { lat: 12.37, lon: -1.53 }; // Ouagadougou : origine du plan
  const TOWER_MIN_M = 15; // hauteur minimale d'un pylône (m)
  const TOWER_MAX_M = 150; // hauteur maximale d'un pylône (m)
  const SITE_TYPES = ['tower', 'building', 'obstacle'];
  const isSiteType = (t) => SITE_TYPES.includes(t);
  const MOUNTABLE = ['antenna', 'odu', 'fullOutdoor', 'blrBts', 'blrCpe', 'vsatAntenna', 'buc', 'lnb'];
  const D2D_TERMINALS = ['ue', 'iotDevice', 'vehicle'];
  const ENDPOINT_TYPES = ['gnodeb', 'ruralSite', 'bankAgency', 'pc', 'server', 'internet'].concat(D2D_TERMINALS);
  const RADIO_MEDIA = ['fh', 'blr', 'vsat', 'd2d', 'feeder', 'cell'];

  const CATALOG = {
    tower: { label: 'Pylône', cat: 'site', size: 48, defaults: { groundM: 300, heightM: 40 } },
    building: { label: 'Immeuble', cat: 'site', size: 48, defaults: { groundM: 300, floors: 8 } },
    obstacle: { label: 'Obstacle', cat: 'site', size: 44, defaults: { kind: 'hill', heightM: 60, widthKm: 2 } },
    idu: { label: 'IDU', cat: 'fh', size: 40, defaults: { acm: true, maxMod: '256QAM', xpic: false, vlans: 'all' } },
    odu: { label: 'ODU', cat: 'fh', size: 38, defaults: { band: '18', txPowerDbm: 20, channelMHz: 28, lossDb: 0.5, channelNo: 1, txHalf: 'auto' } },
    fullOutdoor: {
      label: 'Full-Outdoor',
      cat: 'fh',
      size: 40,
      defaults: { band: '23', txPowerDbm: 18, channelMHz: 56, diameterM: 0.6, polarization: 'V', acm: true, maxMod: '512QAM', xpic: false, uplink: 'rj45', vlans: 'all', heightM: 30, azErrDeg: 0, channelNo: 1, txHalf: 'auto' },
    },
    antenna: { label: 'Antenne FH', cat: 'fh', size: 38, defaults: { diameterM: 0.6, polarization: 'V', heightM: 35, azErrDeg: 0 } },
    blrBts: {
      label: 'BTS BLR',
      cat: 'blr',
      size: 42,
      defaults: { band: '3.5', channelMHz: 20, txPowerDbm: 30, sectorDeg: 90, azimuthDeg: 90, heightM: 30, acm: true, maxMod: '256QAM 5/6', vlans: 'all' },
    },
    blrCpe: { label: 'CPE', cat: 'blr', size: 38, defaults: { install: 'outdoor', txPowerDbm: 23, heightM: 12, accessVlan: 0, azErrDeg: 0, wallLossDb: 12 } },
    satellite: { label: 'Satellite', cat: 'vsat', size: 46, defaults: { orbit: 'GEO', band: 'Ku', lonDeg: 7, elevationDeg: 60, outputBackoffDb: 1, motion: 'fixed', satsPerPlane: 24, passMaxElevDeg: 75 } },
    hub: {
      label: 'Hub',
      cat: 'vsat',
      size: 46,
      defaults: { dishM: 7.3, hpaW: 200, lnbNfDb: 0.6, coordMode: 'plan', lat: REF.lat, lon: REF.lon, groundM: 300, fwdSymbolRate: 30, fwdMaxModcod: '32APSK 9/10', localRain: false, vlans: 'all' },
    },
    vsatAntenna: {
      label: 'Antenne VSAT',
      cat: 'vsat',
      size: 40,
      defaults: { dishM: 1.8, coordMode: 'plan', lat: REF.lat, lon: REF.lon, groundM: 300, autoPoint: true, azimuthDeg: 0, elevationDeg: 0, skewDeg: 0 },
    },
    buc: { label: 'BUC', cat: 'vsat', size: 34, defaults: { powerW: 4 } },
    lnb: { label: 'LNB', cat: 'vsat', size: 34, defaults: { nfDb: 0.8 } },
    vsatModem: { label: 'Modem VSAT', cat: 'vsat', size: 40, defaults: { retSymbolRate: 2, retMaxModcod: '8PSK 3/4', acm: true, accessVlan: 0, vlans: 'all' } },
    router: { label: 'Routeur', cat: 'ip', size: 44, defaults: { loopback: '', mpls: true, frr: true, interVlan: true, vlans: 'all' } },
    switch: { label: 'Switch', cat: 'ip', size: 42, defaults: { vlans: 'all', erps: false, rplOwner: false, l3: false } },
    gnodeb: { label: 'BTS/gNodeB', cat: 'ip', size: 42, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0, cellBand: 'B20', cellTxDbm: 46, cellGainDbi: 17, cellHeightM: 30, cellChannelMHz: 10, terrain: 'rural' } },
    ruralSite: { label: 'Site rural', cat: 'ip', size: 42, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0 } },
    bankAgency: { label: 'Agence', cat: 'ip', size: 42, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0 } },
    pc: { label: 'PC', cat: 'ip', size: 38, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0 } },
    server: { label: 'Serveur', cat: 'ip', size: 40, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0 } },
    internet: { label: 'Internet', cat: 'ip', size: 46, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0 } },
    // Direct-to-Device / NTN
    d2dSat: { label: 'Satellite D2D', cat: 'd2d', size: 46, defaults: { profile: 'D2C_LTE', band: '', channelMHz: 0, beamPowerW: 0, reuse: 0, elevationDeg: 50, motion: 'fixed', satsPerPlane: 0, passMaxElevDeg: 80, satsTotal: 0, backgroundUsers: 30 } },
    ntnGateway: { label: 'Station sol NTN', cat: 'd2d', size: 44, defaults: { groundM: 300, localRain: false, vlans: 'all' } },
    mobileCore: { label: 'Cœur mobile', cat: 'd2d', size: 46, defaults: { loopback: '', mpls: false, frr: false, interVlan: true, vlans: 'all', ntnAgreement: true, thresholdDbm: -115 } },
    ue: { label: 'Smartphone', cat: 'd2d', size: 38, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0, terminal: 'smartphone', environment: 'exterieur', los: true, beamPos: 0.5, ulRb: 0, ntnChip: false, simNtn: true, coordMode: 'plan', lat: REF.lat, lon: REF.lon, motion: 'fixed', routeKm: 50, routeHeadingDeg: 90, speedKmh: 90 } },
    iotDevice: { label: 'Capteur IoT', cat: 'd2d', size: 36, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0, environment: 'exterieur', los: true, beamPos: 0.5, ulTonesKHz: 3.75, ntnChip: true, simNtn: true, reportsPerDay: 24, payloadBytes: 50, capacityMAh: 5000, gnssFixS: 5, rai: true, ephemerisAgeS: 60, coordMode: 'plan', lat: REF.lat, lon: REF.lon } },
    vehicle: { label: 'Véhicule', cat: 'd2d', size: 40, defaults: { ip: '', prefix: 24, gateway: '', vlan: 0, antenna: 'toit', los: true, beamPos: 0.5, ulRb: 0, ntnChip: false, simNtn: true, coordMode: 'plan', lat: REF.lat, lon: REF.lon, motion: 'fixed', routeKm: 50, routeHeadingDeg: 90, speedKmh: 90 } },
  };

  const MEDIUM_LABEL = {
    ethernet: 'Câble Ethernet (RJ45)',
    fiber: 'Fibre optique',
    if: 'Câble IF / montage direct',
    coax: 'Câble coaxial (bande L)',
    fh: 'Faisceau hertzien',
    blr: 'Liaison BLR (PMP)',
    vsat: 'Liaison satellite',
    d2d: 'Liaison directe satellite ↔ terminal (NTN)',
    feeder: 'Liaison de connexion satellite ↔ station sol (feeder)',
    cell: 'Accès radio terrestre 4G (cellule)',
  };
  const CLS_LABEL = { voice: 'Voix', video: 'Vidéo', data: 'Données' };

  /* ------------------------------------------------------------------
   * 1 bis. COORDONNÉES GÉOGRAPHIQUES (WGS 84)
   * ------------------------------------------------------------------ */
  const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
  /**
   * Distance et azimuts sur l'ellipsoïde WGS 84 (problème inverse de Vincenty, 1975).
   * @returns {{ km, azimutDeg, azimutRetourDeg }} azimut au départ (de a vers b) et azimut de b vers a, en degrés depuis le nord
   */
  function geodesique(a, b) {
    const rad = Math.PI / 180;
    const { a: A, f } = WGS84;
    const B = A * (1 - f);
    const L = (b.lon - a.lon) * rad;
    const U1 = Math.atan((1 - f) * Math.tan(a.lat * rad));
    const U2 = Math.atan((1 - f) * Math.tan(b.lat * rad));
    const sU1 = Math.sin(U1);
    const cU1 = Math.cos(U1);
    const sU2 = Math.sin(U2);
    const cU2 = Math.cos(U2);
    let lam = L;
    let sS = 0;
    let cS = 1;
    let sig = 0;
    let ca2 = 1;
    let c2m = 0;
    let sL = 0;
    let cL = 1;
    for (let it = 0; it < 200; it++) {
      sL = Math.sin(lam);
      cL = Math.cos(lam);
      sS = Math.sqrt((cU2 * sL) ** 2 + (cU1 * sU2 - sU1 * cU2 * cL) ** 2);
      if (sS === 0) return { km: 0, azimutDeg: 0, azimutRetourDeg: 180 };
      cS = sU1 * sU2 + cU1 * cU2 * cL;
      sig = Math.atan2(sS, cS);
      const sa = (cU1 * cU2 * sL) / sS;
      ca2 = 1 - sa * sa;
      c2m = ca2 !== 0 ? cS - (2 * sU1 * sU2) / ca2 : 0;
      const C = (f / 16) * ca2 * (4 + f * (4 - 3 * ca2));
      const prec = lam;
      lam = L + (1 - C) * f * sa * (sig + C * sS * (c2m + C * cS * (-1 + 2 * c2m * c2m)));
      if (Math.abs(lam - prec) < 1e-12) break;
    }
    const u2 = (ca2 * (A * A - B * B)) / (B * B);
    const kA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
    const kB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
    const dS = kB * sS * (c2m + (kB / 4) * (cS * (-1 + 2 * c2m * c2m) - (kB / 6) * c2m * (-3 + 4 * sS * sS) * (-3 + 4 * c2m * c2m)));
    const m = B * kA * (sig - dS);
    const deg = (x) => ((x / rad) % 360 + 360) % 360;
    return { km: m / 1000, azimutDeg: deg(Math.atan2(cU2 * sL, cU1 * sU2 - sU1 * cU2 * cL)), azimutRetourDeg: deg(Math.atan2(cU1 * sL, -sU1 * cU2 + cU1 * sU2 * cL) + Math.PI) };
  }

  /**
   * Lit une latitude ou une longitude : degrés décimaux (virgule ou point) ou degrés,
   * minutes, secondes (12°21'54,3"N ; 12 21 54.3 N ; N12.365 ; -1,5124). null si illisible.
   */
  function lireAngle(txt, axe) {
    let t = String(txt === undefined || txt === null ? '' : txt).trim().toUpperCase().replace(/,/g, '.');
    if (!t) return null;
    let signe = 1;
    const h = /[NSEWO]/.exec(t);
    if (h) {
      if (/[SWO]/.test(h[0])) signe = -1;
      if ((axe === 'lat' && /[EWO]/.test(h[0])) || (axe === 'lon' && /[NS]/.test(h[0]))) return null;
      t = t.replace(/[NSEWO]/g, ' ');
    }
    t = t.replace(/[°º'’′"”″]/g, ' ').trim();
    if (t.startsWith('-')) {
      signe = -signe;
      t = t.slice(1);
    } else if (t.startsWith('+')) t = t.slice(1);
    const parts = t.split(/\s+/).filter(Boolean);
    if (!parts.length || parts.length > 3 || !parts.every((x) => /^\d+(\.\d+)?$/.test(x))) return null;
    const [d, mi = 0, se = 0] = parts.map(Number);
    if (mi >= 60 || se >= 60 || (parts.length > 1 && !Number.isInteger(d)) || (parts.length > 2 && !Number.isInteger(mi))) return null;
    const v = signe * (d + mi / 60 + se / 3600);
    return Math.abs(v) <= (axe === 'lat' ? 90 : 180) ? v : null;
  }
  /** Angle en degrés, minutes, secondes : 12°21'54,3" N. */
  function angleDms(v, axe) {
    const h = axe === 'lat' ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E';
    let x = Math.round(Math.abs(v) * 36000);
    const d = Math.floor(x / 36000);
    x -= d * 36000;
    const m = Math.floor(x / 600);
    const sec = (x - m * 600) / 10;
    return `${d}°${String(m).padStart(2, '0')}'${sec.toFixed(1).padStart(4, '0').replace('.', ',')}" ${h}`;
  }

  /** En-têtes reconnus dans un fichier de sites (minuscules, sans accents). */
  const CSV_COLONNES = { nom: ['nom', 'name', 'site', 'id', 'identifiant'], lat: ['lat', 'latitude'], lon: ['lon', 'long', 'lng', 'longitude'], sol: ['altitude', 'alt', 'sol', 'altitude du sol', 'elevation', 'ground'], hauteur: ['hauteur', 'height', 'pylone', 'hauteur du pylone', 'mat'], type: ['type', 'nature'] };
  const sansAccent = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  /**
   * Fichier CSV de sites → { sites: [{ ligne, nom, lat, lon, groundM, heightM, type }], erreurs: [texte] }.
   * Séparateur ; , ou tabulation (détecté), virgule décimale acceptée avec ; ou tabulation,
   * colonnes reconnues par leur en-tête (nom, latitude, longitude ; altitude, hauteur, type facultatifs).
   */
  function lireSitesCsv(texte) {
    const t = lireTableauCsv(texte);
    return t.lignes ? lireSitesTableau(t.lignes, { pointDecimal: t.pointDecimal }) : { sites: [], erreurs: [t.erreur] };
  }
  /**
   * Texte CSV → { lignes, pointDecimal } ou { erreur } : séparateur ; , ou tabulation (le plus fréquent dans
   * la première ligne non vide), lignes[i] = cases de la ligne i + 1 (null : ligne vide). Sites, relevés de mesure.
   */
  function lireTableauCsv(texte) {
    const lignes = String(texte).replace(/^\uFEFF/, '').split(/\r?\n/);
    const tete = lignes.findIndex((l) => l.trim() !== '');
    if (tete < 0) return { erreur: 'Fichier vide.' };
    const sep = ['\t', ';', ','].map((c) => [c, lignes[tete].split(c).length]).sort((x, y) => y[1] - x[1])[0][0];
    return { lignes: lignes.map((l) => (l.trim() ? casesCsv(l, sep) : null)), pointDecimal: sep === ',' };
  }
  /** Cases d'une ligne CSV (guillemets doublés ; guillemet ouvrant seulement en début de case). */
  function casesCsv(l, sep) {
    const out = [];
    let c = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) {
        if (ch === '"' && l[i + 1] === '"') (c += '"'), i++;
        else if (ch === '"') q = false;
        else c += ch;
      } else if (ch === '"' && c.trim() === '') q = true; // guillemet ouvrant seulement en début de case (sinon : secondes d'arc)
      else if (ch === sep) out.push(c), (c = '');
      else c += ch;
    }
    out.push(c);
    return out.map((x) => x.trim());
  }
  /**
   * Tableau de sites (CSV, feuille Excel, repères KML) → { sites, erreurs }.
   * lignes[i] = cases de la ligne i + 1 (null : ligne vide), la première non vide est l'en-tête.
   * o.pointDecimal : nombres avec un point seulement (CSV séparé par des virgules) ;
   * o.quoi : « Ligne » (défaut) ou « Repère » ; o.decalage : retiré des numéros (repères comptés sans l'en-tête).
   */
  function lireSitesTableau(lignes, o = {}) {
    const quoi = o.quoi || 'Ligne';
    const tete = lignes.findIndex((l) => l && l.some((x) => String(x).trim() !== ''));
    if (tete < 0) return { sites: [], erreurs: ['Fichier vide.'] };
    const en = lignes[tete].map(sansAccent);
    const col = {};
    for (const [k, noms] of Object.entries(CSV_COLONNES)) col[k] = en.findIndex((x) => noms.includes(x));
    const manque = ['nom', 'lat', 'lon'].filter((k) => col[k] < 0);
    if (manque.length) return { sites: [], erreurs: [`En-tête : colonne${manque.length > 1 ? 's' : ''} ${manque.map((k) => ({ nom: 'nom', lat: 'latitude', lon: 'longitude' }[k])).join(', ')} introuvable${manque.length > 1 ? 's' : ''} (première ligne : ${lignes[tete].join(' | ').slice(0, 80)}).`] };
    const sites = [];
    const erreurs = [];
    const vus = new Set();
    const nombre = (x) => (x === undefined || x === '' ? null : Number(o.pointDecimal ? x : String(x).replace(',', '.')));
    for (let i = tete + 1; i < lignes.length; i++) {
      const c = lignes[i];
      if (!c || !c.some((x) => String(x).trim() !== '')) continue;
      const n = i + 1 - (o.decalage || 0);
      const nom = String(c[col.nom] || '').slice(0, 60);
      const lat = lireAngle(c[col.lat], 'lat');
      const lon = lireAngle(c[col.lon], 'lon');
      if (!nom) erreurs.push(`${quoi} ${n} : nom vide.`);
      else if (vus.has(nom)) erreurs.push(`${quoi} ${n} : « ${nom} » en double.`);
      else if (lat === null) erreurs.push(`${quoi} ${n} (« ${nom} ») : latitude illisible (${c[col.lat] || 'vide'}).`);
      else if (lon === null) erreurs.push(`${quoi} ${n} (« ${nom} ») : longitude illisible (${c[col.lon] || 'vide'}).`);
      else {
        const sol = col.sol >= 0 ? nombre(c[col.sol]) : null;
        const ht = col.hauteur >= 0 ? nombre(c[col.hauteur]) : null;
        if (sol !== null && !(sol >= -500 && sol <= 9000)) erreurs.push(`${quoi} ${n} (« ${nom} ») : altitude illisible (${c[col.sol]}), ignorée.`);
        if (ht !== null && !(ht >= 0 && ht <= 500)) erreurs.push(`${quoi} ${n} (« ${nom} ») : hauteur illisible (${c[col.hauteur]}), ignorée.`);
        const ty = col.type >= 0 ? sansAccent(c[col.type] || '') : '';
        vus.add(nom);
        sites.push({ ligne: n, nom, lat, lon, groundM: sol !== null && sol >= -500 && sol <= 9000 ? sol : null, heightM: ht !== null && ht >= 0 && ht <= 500 ? ht : null, type: /immeuble|batiment|toit|building/.test(ty) ? 'building' : 'tower' });
      }
    }
    if (!sites.length && !erreurs.length) erreurs.push('Aucun site dans le fichier.');
    return { sites, erreurs };
  }

  /* --- Sites en KML / KMZ (Google Earth) et en classeur Excel (.xlsx) --- */
  const XML_ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  /** Texte d'un nœud XML : entités et sections CDATA décodées. */
  function texteXml(s) {
    return String(s || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;'))
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
        if (e[0] !== '#') return XML_ENTITES[e] !== undefined ? XML_ENTITES[e] : m;
        const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '';
      });
  }
  /**
   * Repères (Placemark) d'un fichier KML → { sites, erreurs } (mêmes règles que le CSV).
   * Point : longitude, latitude[, altitude] ; altitude prise comme altitude du sol si
   * altitudeMode = absolute. Données étendues (Data / SimpleData) : altitude, hauteur, type.
   * Lignes et polygones ignorés (signalés).
   */
  function lireSitesKml(texte) {
    const t = String(texte).replace(/^﻿/, '');
    if (!/<kml[\s>]/i.test(t)) return { sites: [], erreurs: ['Ce n’est pas un fichier KML (balise <kml> absente).'] };
    const lignes = [['nom', 'latitude', 'longitude', 'altitude', 'hauteur', 'type']];
    const ignores = [];
    let n = 0;
    for (const m of t.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi)) {
      n++;
      const p = m[1];
      const nomM = /<name>([\s\S]*?)<\/name>/i.exec(p);
      const nom = nomM ? texteXml(nomM[1]).trim() : '';
      const pt = /<Point\b[^>]*>([\s\S]*?)<\/Point>/i.exec(p);
      if (!pt) {
        ignores.push(`Repère ${n} (« ${nom || 'sans nom'} ») : ligne ou polygone, ignoré (un site est un point).`);
        lignes.push(null);
        continue;
      }
      const co = /<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pt[1]);
      const v = co ? texteXml(co[1]).trim().split(/\s+/)[0].split(',') : [];
      const donnee = (cle) => {
        const re = new RegExp(`<(?:Data|SimpleData)\\b[^>]*name\\s*=\\s*["']([^"']*)["'][^>]*>([\\s\\S]*?)</(?:Data|SimpleData)>`, 'gi');
        for (const d of p.matchAll(re)) {
          if (!CSV_COLONNES[cle].includes(sansAccent(d[1]))) continue;
          const val = /<value>([\s\S]*?)<\/value>/i.exec(d[2]);
          return texteXml(val ? val[1] : d[2]).trim();
        }
        return '';
      };
      let sol = donnee('sol');
      if (!sol && /<altitudeMode>\s*absolute\s*<\/altitudeMode>/i.test(p) && v[2] !== undefined && Number(v[2]) !== 0) sol = v[2];
      lignes.push([nom, v[1] !== undefined ? v[1].trim() : '', v[0] !== undefined ? v[0].trim() : '', sol, donnee('hauteur'), donnee('type')]);
    }
    if (!n) return { sites: [], erreurs: ['Aucun repère (Placemark) dans le fichier KML.'] };
    const r = lireSitesTableau(lignes, { quoi: 'Repère', decalage: 1 });
    r.erreurs = ignores.concat(r.erreurs);
    return r;
  }

  /** Lettres de colonne Excel (A, B… AA) → indice (0, 1… 26). */
  function colonneExcel(ref) {
    const m = /^([A-Z]+)/i.exec(String(ref || ''));
    if (!m) return -1;
    let c = 0;
    for (const ch of m[1].toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
    return c - 1;
  }
  /**
   * Classeur Excel (.xlsx, fichiers de l'archive déjà extraits : [{ nom, donnees }]) →
   * { sites, erreurs } : première feuille, mêmes colonnes que le CSV.
   */
  function lireSitesXlsx(fichiers) {
    const t = lireTableauXlsx(fichiers);
    return t.lignes ? lireSitesTableau(t.lignes, { pointDecimal: false }) : { sites: [], erreurs: [t.erreur] };
  }
  /** Première feuille d'un classeur .xlsx → { lignes } (numéros de ligne d'Excel) ou { erreur }. */
  function lireTableauXlsx(fichiers) {
    const dec = (n) => {
      const f = fichiers.find((x) => x.nom.replace(/^\/+/, '').toLowerCase() === n.toLowerCase());
      return f ? new TextDecoder().decode(f.donnees) : null;
    };
    const wb = dec('xl/workbook.xml');
    if (!wb) return { erreur: 'Ce n’est pas un classeur Excel .xlsx (xl/workbook.xml absent) : enregistrez-le au format « Classeur Excel (.xlsx) » ou en CSV.' };
    // Première feuille dans l'ordre du classeur, retrouvée par sa relation
    const feuille = /<sheet\b[^>]*?\br:id\s*=\s*"([^"]+)"/i.exec(wb) || /<sheet\b[^>]*?\bid\s*=\s*"([^"]+)"/i.exec(wb);
    let chemin = 'xl/worksheets/sheet1.xml';
    const rels = dec('xl/_rels/workbook.xml.rels');
    if (feuille && rels) {
      for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
        const id = /\bId\s*=\s*"([^"]+)"/.exec(m[1]);
        const cible = /\bTarget\s*=\s*"([^"]+)"/.exec(m[1]);
        if (id && cible && id[1] === feuille[1]) chemin = cible[1].startsWith('/') ? cible[1].slice(1) : 'xl/' + cible[1].replace(/^\.\//, '');
      }
    }
    const xml = dec(chemin);
    if (!xml) return { erreur: `Classeur Excel : feuille introuvable (${chemin}).` };
    const partages = [];
    const ss = dec('xl/sharedStrings.xml');
    if (ss) for (const m of ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)) partages.push([...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/gi, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((x) => texteXml(x[1])).join(''));
    const lignes = [];
    let numLigne = 0;
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gi)) {
      const rn = /\br\s*=\s*"(\d+)"/.exec(r[1]);
      numLigne = rn ? Number(rn[1]) : numLigne + 1;
      if (numLigne > 100000) break;
      const cases = [];
      let col = 0;
      for (const c of (r[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi)) {
        const ref = /\br\s*=\s*"([A-Z]+\d+)"/i.exec(c[1]);
        if (ref) col = colonneExcel(ref[1]);
        const type = (/\bt\s*=\s*"(\w+)"/.exec(c[1]) || [])[1] || 'n';
        const corps = c[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/i.exec(corps);
        let val = '';
        if (type === 's') val = v ? partages[Number(v[1])] || '' : '';
        else if (type === 'inlineStr') val = [...corps.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((x) => texteXml(x[1])).join('');
        else if (type === 'b') val = v ? (v[1] === '1' ? 'VRAI' : 'FAUX') : '';
        else val = v ? texteXml(v[1]) : '';
        if (col >= 0 && col < 200) cases[col] = val.trim();
        col++;
      }
      for (let k = 0; k < cases.length; k++) if (cases[k] === undefined) cases[k] = '';
      lignes[numLigne - 1] = cases;
    }
    for (let k = 0; k < lignes.length; k++) if (!lignes[k]) lignes[k] = null;
    return { lignes };
  }

  /* ------------------------------------------------------------------
   * 2. LECTURE ET ÉCRITURE
   * ------------------------------------------------------------------ */
  function emptyTopology() {
    return {
      nodes: [],
      links: [],
      flows: [],
      settings: { title: 'Topologie sans titre', scaleKm: 2, rainMmH: 0, refLat: REF.lat, refLon: REF.lon, labId: null },
    };
  }

  const FORMAT = 'mbv-lab';
  const VERSION = 7; // version du format de fichier (augmentée quand une migration devient nécessaire)

  /** Projet → objet enregistrable en JSON (historique, session, examen). */
  function ecrire(topo) {
    const j = {
      format: FORMAT,
      version: VERSION,
      settings: JSON.parse(JSON.stringify(topo.settings)),
      nodes: topo.nodes.map((n) => ({ id: n.id, type: n.type, name: n.name, x: Math.round(n.x * 10) / 10, y: Math.round(n.y * 10) / 10, props: JSON.parse(JSON.stringify(n.props)) })),
      links: topo.links.map((l) => ({ id: l.id, a: l.a, b: l.b, medium: l.medium, props: JSON.parse(JSON.stringify(l.props || {})) })),
      flows: JSON.parse(JSON.stringify(topo.flows)),
    };
    // Format 5 : copie des antennes et fiches radio utilisées (absente si le projet n'en utilise aucune)
    const K = MBV.Catalogue;
    const eq = K && K.equipementsDe ? K.equipementsDe(topo) : null;
    if (eq) j.equipements = eq;
    // Format 6 : mesures de terrain (relevés RSL des bonds FH, parcours en roulant BLR / 4G ; format 7 : journaux de supervision ; absente s'il n'y en a aucune)
    const MS = MBV.Mesures;
    const mes = MS && topo.mesures ? MS.ecrireProjet(topo.mesures, topo.links.map((l) => l.id), topo.nodes.filter((n) => n.type === 'gnodeb' || n.type === 'blrBts').map((n) => n.id)) : null;
    if (mes) j.mesures = mes;
    return j;
  }

  /** Projet → fichier : en plus, version du moteur et méthodes de calcul (champs ignorés par les anciennes versions). */
  function enregistrer(topo, date = new Date()) {
    const j = ecrire(topo);
    const MO = MBV.Moteur || {};
    if (topo.settings.sansEquipements === true) delete j.equipements; // réglage du projet : fichier sans données des constructeurs
    const { format, version, ...reste } = j;
    return Object.assign({ format, version, application: { moteur: MO.VERSION || '', methodes: MO.methodes ? MO.methodes(topo.settings) : Object.assign({}, MO.METHODES), enregistreLe: date.toISOString() } }, reste);
  }

  const estObjet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const CASSE = 'Fichier abîmé : ';

  /** Contrôle de la structure : lève une erreur claire si le projet ne peut pas être ouvert sans risque. */
  function controler(json) {
    if (!estObjet(json) || !Array.isArray(json.nodes) || !Array.isArray(json.links)) throw new Error('Format de fichier invalide (nodes / links manquants).');
    if (json.format !== undefined && json.format !== FORMAT) throw new Error('Ce fichier n’est pas une topologie MicroWave, BLR & VSAT Lab.');
    if (json.version !== undefined && !(Number.isInteger(json.version) && json.version >= 1)) throw new Error(CASSE + 'numéro de version illisible.');
    if (json.settings !== undefined && !estObjet(json.settings)) throw new Error(CASSE + 'réglages du projet illisibles.');
    if (json.flows !== undefined && !Array.isArray(json.flows)) throw new Error(CASSE + 'liste des flux illisible.');
    for (const [liste, nom] of [[json.nodes, 'équipement'], [json.links, 'lien'], [json.flows || [], 'flux']]) {
      const ids = new Set();
      liste.forEach((x, i) => {
        if (!estObjet(x)) throw new Error(`${CASSE}${nom} n° ${i + 1} illisible.`);
        if (x.props !== undefined && !estObjet(x.props)) throw new Error(`${CASSE}réglages illisibles (${nom} n° ${i + 1}).`);
        if (x.id === undefined) return;
        if (typeof x.id !== 'string' || !x.id) throw new Error(`${CASSE}identifiant illisible (${nom} n° ${i + 1}).`);
        if (ids.has(x.id)) throw new Error(`${CASSE}identifiant en double (${nom} n° ${i + 1}).`);
        ids.add(x.id);
      });
    }
    json.nodes.forEach((n, i) => {
      if (typeof n.type !== 'string' || !n.type) throw new Error(`${CASSE}équipement n° ${i + 1} sans type.`);
      if (n.name !== undefined && typeof n.name !== 'string') throw new Error(`${CASSE}nom illisible (équipement n° ${i + 1}).`);
    });
  }

  /**
   * Réglages apparus au fil des fichiers de version 1, avec la valeur qui laisse leurs résultats inchangés.
   * Valeurs figées : elles ne suivent pas le catalogue si celui-ci change un jour.
   */
  const APPORTS_V1 = {
    odu: { channelNo: 1, txHalf: 'auto' },
    fullOutdoor: { channelNo: 1, txHalf: 'auto' },
    satellite: { motion: 'fixed', satsPerPlane: 24, passMaxElevDeg: 75 },
    gnodeb: { cellBand: 'B20', cellTxDbm: 46, cellGainDbi: 17, cellHeightM: 30, cellChannelMHz: 10, terrain: 'rural' },
  };
  /** Migrations : MIGRATIONS[v] fait passer un fichier de la version v à la version v + 1. */
  const MIGRATIONS = {
    1: (j) => Object.assign({}, j, { nodes: j.nodes.map((n) => (Object.prototype.hasOwnProperty.call(APPORTS_V1, n.type) ? Object.assign({}, n, { props: Object.assign({}, APPORTS_V1[n.type], n.props) }) : n)) }),
    // Version 3 : réglage « relief » (dessiné ou réel) ; absent = relief dessiné, résultats inchangés
    2: (j) => j,
    // Version 4 : réglage « modeles » (pédagogiques ou UIT complets) ; absent = pédagogiques, résultats inchangés
    3: (j) => j,
    // Version 5 : copie des antennes et fiches radio du projet (« equipements ») ; absente = catalogue du poste, résultats inchangés
    4: (j) => j,
    // Version 6 : mesures de terrain (« mesures » : relevés RSL des bonds FH, parcours en roulant) ; absentes = aucune, résultats inchangés
    5: (j) => j,
    // Version 7 : journaux de supervision des bonds FH (« mesures.journaux ») ; absents = aucun, résultats inchangés
    6: (j) => j,
  };
  const RELIEFS = ['dessine', 'reel'];
  const MODELES = ['pedagogique', 'uit'];
  /** Amène un projet à la version actuelle (l'objet reçu n'est pas modifié). Sans numéro de version (TP, exemple) : déjà actuel. */
  function migrer(json) {
    let j = json;
    for (let v = json.version === undefined ? VERSION : json.version; v < VERSION; v++) j = Object.assign({}, MIGRATIONS[v](j), { version: v + 1 });
    return j;
  }

  /** Remet à leur valeur par défaut les nombres illisibles d'un équipement. */
  function reparerNombres(n, avertissements) {
    const def = CATALOG[n.type].defaults;
    for (const k of Object.keys(def)) {
      if (typeof def[k] !== 'number' || n.props[k] === undefined) continue;
      const v = n.props[k];
      if ((typeof v === 'number' || typeof v === 'string') && Number.isFinite(Number(v))) continue;
      n.props[k] = def[k];
      avertissements.push(`« ${n.name || CATALOG[n.type].label} » : valeur illisible (${k}), valeur par défaut rétablie.`);
    }
  }

  /**
   * Texte d'un fichier → projet, avec un message clair si le fichier est abîmé.
   * @returns {object} celui de lire, avec recent (fichier plus récent que l'application) et moteur (version du moteur, '' si inconnue)
   */
  function ouvrir(texte, opts = {}) {
    let json;
    try {
      json = JSON.parse(String(texte).replace(/^\uFEFF/, ''));
    } catch (err) {
      throw new Error(String(texte).trim() ? CASSE + 'contenu incomplet ou illisible (JSON).' : 'Fichier vide.');
    }
    return lire(json, opts);
  }

  /**
   * Objet JSON (fichier, TP, exemple) → projet. Les références peuvent être des noms ou des identifiants.
   * @param {object} opts cable ('ethernet' | 'fiber')
   * @returns {object} { topo, ignores, avertissements, version, recent, moteur } ; ignores : liens refusés (motif) ; avertissements : éléments écartés ou corrigés
   */
  function lire(json, opts = {}) {
    controler(json);
    const version = json.version === undefined ? VERSION : json.version;
    const moteur = estObjet(json.application) && typeof json.application.moteur === 'string' ? json.application.moteur : '';
    const avertissements = [];
    json = migrer(json);
    const topo = emptyTopology();
    Object.assign(topo.settings, json.settings || {});
    if (!(num(topo.settings.scaleKm, 0) > 0)) {
      topo.settings.scaleKm = 2;
      avertissements.push('Échelle du plan illisible : 2 km par carreau rétablis.');
    }
    const fd = topo.settings.fond;
    if (fd !== undefined && (!estObjet(fd) || (fd.carte !== undefined && typeof fd.carte !== 'string') || (fd.vecteurs !== undefined && typeof fd.vecteurs !== 'string') || (fd.opacite !== undefined && !(Number(fd.opacite) >= 0.1 && Number(fd.opacite) <= 1)))) {
      delete topo.settings.fond;
      avertissements.push('Fond de carte illisible : retiré.');
    }
    if (topo.settings.relief !== undefined && !RELIEFS.includes(topo.settings.relief)) {
      delete topo.settings.relief;
      avertissements.push('Relief du terrain illisible : relief dessiné rétabli.');
    }
    if (topo.settings.modeles !== undefined && !MODELES.includes(topo.settings.modeles)) {
      delete topo.settings.modeles;
      avertissements.push('Modèles de propagation illisibles : modèles pédagogiques rétablis.');
    }
    if (topo.settings.modeleRecale !== undefined && typeof topo.settings.modeleRecale !== 'boolean') {
      delete topo.settings.modeleRecale;
      avertissements.push('Réglage « modèle recalé » illisible : modèle de propagation sans recalage.');
    }
    if (topo.settings.sansEquipements !== undefined && typeof topo.settings.sansEquipements !== 'boolean') {
      delete topo.settings.sansEquipements;
      avertissements.push('Réglage « équipements dans le fichier » illisible : équipements inclus.');
    }
    // Format 5 : équipements du projet (antennes, fiches radio), contrôlés comme à l'import
    if (json.equipements !== undefined) {
      const K = MBV.Catalogue;
      if (!K || !K.lireEquipements) avertissements.push('Équipements du projet ignorés (catalogue indisponible) : modèles génériques.');
      else {
        const eq = K.lireEquipements(json.equipements, avertissements);
        if (eq && (eq.antennes.length || eq.radios.length)) topo.equipements = eq;
      }
    }
    const M = modele({ topo, t: 0, cable: opts.cable || 'ethernet' });
    const ignores = [];
    // Résolution des références par nom (TP) ou par id
    const byKey = new Map();
    for (const raw of json.nodes) {
      if (!Object.prototype.hasOwnProperty.call(CATALOG, raw.type)) {
        avertissements.push(`Équipement écarté : type inconnu${raw.name ? ' (« ' + raw.name + ' »)' : ''}.`);
        continue;
      }
      if (![raw.x, raw.y].every((v) => v !== null && Number.isFinite(Number(v)))) avertissements.push(`« ${raw.name || CATALOG[raw.type].label} » : position illisible.`);
      const n = M.ensureDefaults({ id: raw.id || U.uid('n'), type: raw.type, name: raw.name, x: num(raw.x), y: num(raw.y), props: JSON.parse(JSON.stringify(raw.props || {})) });
      reparerNombres(n, avertissements);
      topo.nodes.push(n);
      byKey.set(n.id, n);
      if (n.name) byKey.set(n.name, n);
    }
    const ref = (k) => (byKey.get(k) ? byKey.get(k).id : null);
    for (const n of topo.nodes) {
      if (n.props.siteId && !ref(n.props.siteId)) avertissements.push(`« ${n.name} » : le site qui le porte est absent du fichier.`);
      if (n.props.siteId) n.props.siteId = ref(n.props.siteId) || undefined;
      if (!n.props.siteId) delete n.props.siteId;
      if (n.props.coordMode === 'manual' && isSiteType(n.type) && (lireAngle(n.props.lat, 'lat') === null || lireAngle(n.props.lon, 'lon') === null)) {
        avertissements.push(`« ${n.name} » : coordonnées illisibles, position sur le plan conservée.`);
        n.props.coordMode = 'plan';
      }
      M.clampPos(n);
    }
    M.projeterSites();
    for (const raw of json.links) {
      const a = ref(raw.a);
      const b = ref(raw.b);
      if (!a || !b) {
        avertissements.push('Lien écarté : une extrémité est absente du fichier.');
        continue;
      }
      let medium = raw.medium;
      if (medium && !Object.prototype.hasOwnProperty.call(MEDIUM_LABEL, medium)) {
        avertissements.push(`Lien écarté : type inconnu (${M.nodeName(a)} – ${M.nodeName(b)}).`);
        continue;
      }
      if (!medium) {
        const d = M.decideMedium(M.nodeById(a), M.nodeById(b));
        if (d.error) {
          ignores.push(d.error);
          continue;
        }
        medium = d.medium;
      }
      topo.links.push({ id: raw.id || U.uid('l'), a, b, medium, props: JSON.parse(JSON.stringify(raw.props || {})) });
    }
    for (const raw of json.flows || []) {
      const src = ref(raw.src);
      const dst = ref(raw.dst);
      if (!src || !dst) {
        avertissements.push(`Flux écarté${raw.name ? ' (« ' + raw.name + ' »)' : ''} : une extrémité est absente du fichier.`);
        continue;
      }
      topo.flows.push({ id: raw.id || U.uid('f'), name: raw.name || M.nodeName(src) + ' → ' + M.nodeName(dst), src, dst, rateMbps: num(raw.rateMbps, 10), cls: raw.cls || 'data' });
    }
    // Panne inconnue de cette version : retirée sans rien révéler (ni équipement, ni nature)
    const PN = MBV.Pannes;
    let inconnus = 0;
    for (const o of topo.nodes.concat(topo.links)) {
      const f = o.props.fault;
      if (f === undefined || (estObjet(f) && PN && PN.def(f.type))) continue;
      delete o.props.fault;
      if (f) inconnus++;
    }
    if (inconnus) avertissements.push('Des données non reconnues par cette version ont été ignorées.');
    // Format 6 : mesures de terrain, rattachées aux bonds FH du fichier
    if (json.mesures !== undefined) {
      const MS = MBV.Mesures;
      if (!MS) avertissements.push('Mesures de terrain ignorées (module indisponible).');
      else {
        const mes = MS.lireProjet(json.mesures, topo.links.filter((l) => l.medium === 'fh').map((l) => l.id), avertissements, topo.nodes.filter((n) => n.type === 'gnodeb' || n.type === 'blrBts').map((n) => n.id));
        if (mes) topo.mesures = mes;
      }
    }
    return { topo, ignores, avertissements, version, recent: version > VERSION, moteur };
  }

  /* ------------------------------------------------------------------
   * 3. GÉOMÉTRIE & RACCORDEMENTS D'UN PROJET
   * ------------------------------------------------------------------ */
  function modele(e) {
    const kmPerPx = () => num(e.topo.settings.scaleKm, 2) / GRID;
    const nodeById = (id) => e.topo.nodes.find((n) => n.id === id);
    const linkById = (id) => e.topo.links.find((l) => l.id === id);
    const catOf = (n) => (CATALOG[n.type] ? CATALOG[n.type].cat : 'ip');
    const sizeOf = (n) => (CATALOG[n.type] ? CATALOG[n.type].size : 40) * (n.props && n.props.siteId ? 0.9 : 1);
    const isEndpoint = (n) => ENDPOINT_TYPES.includes(n.type);
    const isSite = (n) => SITE_TYPES.includes(n.type);

    function ensureDefaults(n) {
      const def = CATALOG[n.type] ? CATALOG[n.type].defaults : {};
      n.props = Object.assign({}, JSON.parse(JSON.stringify(def)), n.props || {});
      if (!n.name) n.name = nextName(n.type);
      return n;
    }

    function nextName(type) {
      const base = CATALOG[type] ? CATALOG[type].label : type;
      let i = 1;
      const names = new Set(e.topo.nodes.map((n) => n.name));
      while (names.has(base + ' ' + i)) i++;
      return base + ' ' + i;
    }

    function nextIp() {
      const used = new Set(e.topo.nodes.map((n) => n.props && n.props.ip).filter(Boolean));
      for (let i = 10; i < 250; i++) {
        const ip = '10.0.0.' + i;
        if (!used.has(ip)) return ip;
      }
      return '10.0.1.10';
    }

    function clampPos(n) {
      if (n.type === 'satellite') {
        n.y = ORBIT_Y[n.props.orbit] || ORBIT_Y.GEO;
      } else if (n.type === 'd2dSat') {
        n.y = ORBIT_Y[D2.getProfile(n.props.profile).orbit] || ORBIT_Y.LEO;
      } else if (n.y < GROUND_MIN_Y) n.y = GROUND_MIN_Y;
    }
    function nodeName(id) {
      const n = nodeById(id);
      return n ? n.name : id;
    }
    function siteOf(n) {
      return n && n.props && n.props.siteId ? nodeById(n.props.siteId) : null;
    }
    function anchorOf(n) {
      return siteOf(n) || (onRoute(n) ? routePos(n) : n);
    }
    /** Terminal mobile qui suit un trajet (aller-retour) au rythme de l'horloge de simulation. */
    const onRoute = (n) => !!n && D2D_TERMINALS.includes(n.type) && n.props && n.props.motion === 'route' && num(n.props.routeKm, 0) > 0;
    function routeKmAt(n, t = e.t) {
      const L = num(n.props.routeKm, 0);
      const d = (Math.max(0, num(n.props.speedKmh, 60)) * t) / 3600;
      const m = d % (2 * L);
      return { s: m <= L ? m : 2 * L - m, back: m > L, L };
    }
    function routePos(n, t) {
      const r = routeKmAt(n, t);
      const hd = U.deg2rad(num(n.props.routeHeadingDeg, 90));
      const px = r.s / kmPerPx();
      return { id: n.id, type: n.type, name: n.name, props: n.props, x: n.x + px * Math.sin(hd), y: Math.max(GROUND_MIN_Y, n.y - px * Math.cos(hd)) };
    }
    function routeEnd(n) {
      const hd = U.deg2rad(num(n.props.routeHeadingDeg, 90));
      const px = num(n.props.routeKm, 0) / kmPerPx();
      return { x: n.x + px * Math.sin(hd), y: Math.max(GROUND_MIN_Y, n.y - px * Math.cos(hd)) };
    }
    function siteHeightM(site) {
      if (!site) return 0;
      if (site.type === 'tower') return num(site.props.heightM, 40);
      if (site.type === 'building') return (num(site.props.floors, 8) + 1) * 3;
      return 0;
    }
    /** Relief réel : altitudes du sol lues dans les tuiles importées (terrain.js), sinon saisies. */
    const reliefReel = () => e.topo.settings.relief === 'reel' && !!MBV.Terrain;
    /** Altitude du sol lue dans le MNT sous un équipement (ou son site), null si aucune tuile. */
    function altitudeMnt(n) {
      if (!MBV.Terrain) return null;
      const g = geoOf(siteOf(n) || n);
      return MBV.Terrain.altitude(g.lat, g.lon);
    }
    function groundOf(n) {
      const s = siteOf(n);
      if (reliefReel()) {
        const z = altitudeMnt(n);
        if (z !== null) return z;
      }
      if (s) return num(s.props.groundM, 300);
      return num(n.props.groundM, 300);
    }
    function heightOf(n) {
      const s = siteOf(n);
      let h = num(n.props.heightM, 10);
      if (s && s.type === 'tower') h = Math.min(h, siteHeightM(s));
      if (s && s.type === 'building') h = Math.min(h, siteHeightM(s) + 10);
      return Math.max(1, h);
    }
    /** Site placé par ses coordonnées géographiques (saisies ou importées) : sa position sur le plan en découle. */
    const enCoordonnees = (n) => !!n && isSite(n) && n.props.coordMode === 'manual';
    /** Les deux extrémités ont des coordonnées réelles : distance et azimut géodésiques (WGS 84). */
    function geodesiqueEntre(a, b) {
      const pa = anchorOf(a);
      const pb = anchorOf(b);
      if (!enCoordonnees(pa) || !enCoordonnees(pb) || pa === pb) return null;
      return geodesique(geoOf(pa), geoOf(pb));
    }
    function distKm(a, b) {
      const g = geodesiqueEntre(a, b);
      if (g) return Math.max(0.05, g.km);
      const pa = anchorOf(a);
      const pb = anchorOf(b);
      return Math.max(0.05, Math.hypot(pb.x - pa.x, pb.y - pa.y) * kmPerPx());
    }
    function bearingDeg(a, b) {
      const g = geodesiqueEntre(a, b);
      if (g) return g.azimutDeg;
      const pa = anchorOf(a);
      const pb = anchorOf(b);
      return U.bearingDeg({ x: pa.x, y: pa.y }, { x: pb.x, y: pb.y });
    }
    /** Position sur le plan d'un point géographique (inverse de geoOf). */
    function planDe(lat, lon) {
      const st = e.topo.settings;
      return { x: ((lon - num(st.refLon, REF.lon)) * 111.32 * Math.cos(U.deg2rad(lat))) / kmPerPx(), y: HORIZON_Y + ((num(st.refLat, REF.lat) - lat) * 111.32) / kmPerPx() };
    }
    /** Replace sur le plan les sites en coordonnées réelles (après lecture, changement d'origine ou d'échelle). */
    function projeterSites() {
      for (const n of e.topo.nodes) {
        if (!enCoordonnees(n)) continue;
        const p = planDe(num(n.props.lat, REF.lat), num(n.props.lon, REF.lon));
        const x = Math.round(p.x * 1000) / 1000;
        const y = Math.max(GROUND_MIN_Y, Math.round(p.y * 1000) / 1000);
        if (x === n.x && y === n.y) continue;
        // Les équipements fixés sur le site le suivent
        for (const c of e.topo.nodes) {
          if (c.props.siteId !== n.id) continue;
          c.x += x - n.x;
          c.y += y - n.y;
        }
        n.x = x;
        n.y = y;
      }
    }
    /** Coordonnées géographiques d'une station (depuis le plan ou saisies) ; un équipement prend celles de son site. */
    function geoOf(n) {
      if (n.props.coordMode === 'manual') return { lat: num(n.props.lat, REF.lat), lon: num(n.props.lon, REF.lon) };
      const s = siteOf(n);
      if (enCoordonnees(s)) return geoOf(s);
      const a = anchorOf(n);
      return geoDuPlan(a.x, a.y);
    }
    /** Sites (pylônes, immeubles) en CSV : point-virgule, virgule décimale (relu par lireSitesCsv). */
    function ecrireSitesCsv() {
      const v = (x, d) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',') : '');
      const q = (t) => (/[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);
      const lignes = ['nom;latitude;longitude;altitude;hauteur;type'];
      for (const n of e.topo.nodes) {
        if (n.type !== 'tower' && n.type !== 'building') continue;
        const g = geoOf(n);
        lignes.push([q(/^[=+\-@]/.test(n.name) ? "'" + n.name : n.name), v(g.lat, 6), v(g.lon, 6), v(groundOf(n), 1), v(siteHeightM(n), 1), n.type === 'tower' ? 'pylône' : 'immeuble'].join(';'));
      }
      return '\uFEFF' + lignes.join('\r\n') + '\r\n';
    }
    /** Point géographique d'une position sur le plan (origine du plan, échelle). */
    function geoDuPlan(x, y) {
      const st = e.topo.settings;
      const lat = num(st.refLat, REF.lat) - ((y - HORIZON_Y) * kmPerPx()) / 111.32;
      const lon = num(st.refLon, REF.lon) + (x * kmPerPx()) / (111.32 * Math.cos(U.deg2rad(lat)));
      return { lat, lon };
    }
    function neighbors(n, media) {
      const out = [];
      for (const l of e.topo.links) {
        if (media && !media.includes(l.medium)) continue;
        if (l.a === n.id) out.push({ link: l, node: nodeById(l.b) });
        else if (l.b === n.id) out.push({ link: l, node: nodeById(l.a) });
      }
      return out.filter((x) => x.node);
    }
    function neighborOfType(n, type, media) {
      const x = neighbors(n, media).find((v) => v.node.type === type);
      return x ? x.node : null;
    }
    function radioLinksOf(n) {
      return e.topo.links.filter((l) => RADIO_MEDIA.includes(l.medium) && (l.a === n.id || l.b === n.id));
    }

    /** Décide du type de lien entre deux équipements, ou renvoie une erreur pédagogique. */
    function decideMedium(na, nb) {
      const ta = na.type;
      const tb = nb.type;
      const has = (t) => ta === t || tb === t;
      const pair = (x, y) => (ta === x && tb === y) || (ta === y && tb === x);
      if (isSite(na) || isSite(nb)) {
        return { error: 'Les sites et obstacles ne se relient pas : déposez les équipements SUR un pylône ou un immeuble pour les y fixer.' };
      }
      const FH = ['antenna', 'fullOutdoor'];
      if (FH.includes(ta) && FH.includes(tb)) return { medium: 'fh' };
      if (pair('blrBts', 'blrCpe')) return { medium: 'blr' };
      if (pair('blrBts', 'blrBts')) return { error: 'Une liaison BLR relie une station de base BLR à un terminal abonné (CPE).' };
      if (pair('blrCpe', 'blrCpe')) return { error: 'Deux CPE ne communiquent pas directement : chacun vise la station de base BLR.' };
      if (has('d2dSat')) {
        const other = ta === 'd2dSat' ? nb : na;
        if (D2D_TERMINALS.includes(other.type)) return { medium: 'd2d' };
        if (other.type === 'ntnGateway') return { medium: 'feeder' };
        if (other.type === 'd2dSat' || other.type === 'satellite') return { error: 'Les liaisons inter-satellites ne sont pas simulées : chaque satellite descend vers une station sol NTN.' };
        return { error: 'Un satellite Direct-to-Device dessert des terminaux (smartphone, capteur IoT, véhicule) et se raccorde à une station sol NTN (liaison de connexion).' };
      }
      if (D2D_TERMINALS.includes(ta) || D2D_TERMINALS.includes(tb)) {
        const other = D2D_TERMINALS.includes(ta) ? nb : na;
        if (other.type === 'gnodeb') return { medium: 'cell' };
        if (D2D_TERMINALS.includes(other.type)) return { error: 'Deux terminaux mobiles ne communiquent pas directement : chacun passe par une cellule (BTS terrestre ou satellite D2D).' };
        if (other.type === 'satellite') return { error: 'Un satellite VSAT demande une parabole et un modem : un terminal mobile se rattache à un « Satellite D2D ».' };
        return { error: 'Un terminal mobile se rattache par radio : à une BTS / gNodeB terrestre (accès 4G) ou à un satellite D2D (liaison directe).' };
      }
      if (pair('ntnGateway', 'satellite')) return { error: 'La station sol NTN dialogue avec un « Satellite D2D », pas avec un satellite VSAT.' };
      if (has('satellite')) {
        const other = ta === 'satellite' ? nb : na;
        if (other.type === 'vsatAntenna' || other.type === 'hub') return { medium: 'vsat' };
        if (other.type === 'satellite') return { error: 'Les liaisons inter-satellites ne sont pas simulées.' };
        return { error: 'Un satellite communique uniquement avec une antenne VSAT ou un Hub / Téléport.' };
      }
      if (pair('odu', 'antenna') || pair('odu', 'idu')) return { medium: 'if' };
      if (has('odu')) return { error: 'L’ODU se raccorde uniquement à son IDU (câble IF) et à son antenne parabolique.' };
      if (has('antenna')) return { error: 'L’antenne FH se raccorde à une ODU, ou vise une autre antenne FH / Full-Outdoor (faisceau).' };
      if ((has('buc') || has('lnb')) && (has('vsatAntenna') || has('vsatModem'))) return { medium: 'coax' };
      if (has('buc') || has('lnb')) return { error: 'BUC et LNB se raccordent en coaxial entre l’antenne VSAT et le modem satellite.' };
      if (pair('vsatAntenna', 'vsatModem')) return { error: 'Placez un BUC (émission) et un LNB (réception) entre le modem et l’antenne VSAT.' };
      if (has('vsatAntenna')) return { error: 'L’antenne VSAT vise un satellite et se raccorde au BUC / LNB (coaxial).' };
      if (FH.includes(ta) && (tb === 'blrBts' || tb === 'blrCpe')) return { error: 'Équipements incompatibles : une radio FH ne peut pas viser un équipement BLR.' };
      if (FH.includes(tb) && (ta === 'blrBts' || ta === 'blrCpe')) return { error: 'Équipements incompatibles : une radio FH ne peut pas viser un équipement BLR.' };
      return { medium: e.cable === 'fiber' ? 'fiber' : 'ethernet' };
    }

    /** Obstacles (et immeubles) qui coupent le trajet entre deux équipements. */
    function obstaclesOnPath(na, nb) {
      const A = anchorOf(na);
      const B = anchorOf(nb);
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const len2 = dx * dx + dy * dy;
      const D = distKm(na, nb);
      const out = [];
      if (len2 < 1) return out;
      for (const o of e.topo.nodes) {
        if (o.type !== 'obstacle' && o.type !== 'building') continue;
        if (o.id === A.id || o.id === B.id) continue;
        if (reliefReel() && o.type === 'obstacle' && (o.props.kind || 'hill') === 'hill') continue; // le relief réel remplace les collines dessinées
        const t = ((o.x - A.x) * dx + (o.y - A.y) * dy) / len2;
        if (t <= 0.01 || t >= 0.99) continue;
        const px = A.x + t * dx;
        const py = A.y + t * dy;
        const dPerpKm = Math.hypot(o.x - px, o.y - py) * kmPerPx();
        const r = o.type === 'obstacle' ? num(o.props.widthKm, 2) / 2 : 0.06;
        if (dPerpKm >= r) continue;
        const chord = 2 * Math.sqrt(r * r - dPerpKm * dPerpKm);
        out.push({
          dKm: t * D,
          heightM: o.type === 'obstacle' ? num(o.props.heightM, 60) : siteHeightM(o),
          widthKm: Math.max(0.03, chord),
          type: o.type === 'obstacle' ? o.props.kind || 'hill' : 'building',
          name: o.name,
        });
      }
      return out;
    }

    return { kmPerPx, nodeById, linkById, catOf, sizeOf, isEndpoint, isSite, ensureDefaults, nextName, nextIp, clampPos, nodeName, siteOf, anchorOf, onRoute, routeKmAt, routePos, routeEnd, siteHeightM, reliefReel, altitudeMnt, groundOf, heightOf, distKm, bearingDeg, geoOf, geoDuPlan, ecrireSitesCsv, enCoordonnees, geodesiqueEntre, planDe, projeterSites, neighbors, neighborOfType, radioLinksOf, decideMedium, obstaclesOnPath };
  }

  MBV.Projet = { GRID, HORIZON_Y, GROUND_MIN_Y, ORBIT_Y, REF, TOWER_MIN_M, TOWER_MAX_M, SITE_TYPES, MOUNTABLE, D2D_TERMINALS, ENDPOINT_TYPES, RADIO_MEDIA, CATALOG, MEDIUM_LABEL, CLS_LABEL, RELIEFS, MODELES, WGS84, geodesique, lireAngle, angleDms, lireSitesCsv, lireSitesTableau, lireSitesKml, lireSitesXlsx, lireTableauCsv, lireTableauXlsx, num, FORMAT, VERSION, emptyTopology, lire, ecrire, enregistrer, ouvrir, migrer, modele };
})(typeof window !== 'undefined' ? window : globalThis);
