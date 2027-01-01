/* =====================================================================
 * moteur.js — Moteur de simulation (sans page, sans journal, sans affichage)
 * MicroWave, BLR & VSAT Lab
 *
 * MBV.Moteur.calculer(projet, opts) : calcul complet d'un projet (JSON).
 * MBV.Moteur.creer(etat, modele) : fonctions de calcul sur un état donné.
 *   - FH : extrémités, plan de fréquences, brouillage, bilan, disponibilité ;
 *   - BLR : secteur, CPE, bilans descendant et montant ;
 *   - satellite (VSAT) : chaîne, pointage, bilans, constellations défilantes ;
 *   - Direct-to-Device : liaisons de connexion, accès terrestre / satellite ;
 *   - câbles, enchaînement complet, changements d'état, couche réseau ;
 *   - contexte et tirage des pannes, lignes et verdicts de recette.
 * `etat` : celui de projet.js (topo, t, cable), avec fhTx (émetteurs FH du
 * réseau, pour le brouillage), suivi { track, hist, vis } (satellites défilants),
 * prevLinkStatus (Map), reseau, analyse, et evenement(ev) facultatif (handover,
 * trou de couverture, changement d'état d'une liaison ou du réseau). `modele` : MBV.Projet.modele(etat).
 *
 * Règle des pannes cachées : aucun message produit ici ne nomme une panne
 * cachée, seuls ses symptômes apparaissent.
 * Dépend de : radio_physics.js, sat_physics.js, d2d_physics.js,
 * ip_network.js, pannes.js, projet.js. Fonctionne sous Node.
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const U = MBV.Util;
  const RP = MBV.RadioPhysics;
  const SP = MBV.SatPhysics;
  const D2 = MBV.D2D;
  const NET = MBV.IpNetwork;
  const { REF, CATALOG, D2D_TERMINALS, RADIO_MEDIA, num } = MBV.Projet;
  const fmt = U.fmt;
  /** Version du moteur : à augmenter à chaque changement VOULU d'un résultat (enregistrée dans les fichiers). */
  const VERSION = '1.11';
  /** Méthodes de calcul (enregistrées dans les fichiers). */
  const METHODES = {
    espaceLibre: 'UIT-R P.525',
    gaz: 'UIT-R P.676 (approchée)',
    pluieLineique: 'UIT-R P.838-3',
    pluieTerrestre: 'UIT-R P.530-19',
    trajetsMultiples: 'UIT-R P.530-17 (planification rapide)',
    diffraction: 'UIT-R P.526 (arête unique)',
    diffractionRelief: 'UIT-R P.526 (delta-Bullington, relief réel)',
    pluieSatellite: 'UIT-R P.618 (simplifiée)',
  };
  /** Méthodes avec les modèles UIT complets (réglage du projet settings.modeles = 'uit'). */
  const METHODES_UIT = Object.assign({}, METHODES, {
    gaz: 'UIT-R P.676-13 (annexe 1, raie par raie), P.835, P.836-6, P.1510',
    trajetsMultiples: 'UIT-R P.530-19 (cartes log K et dN75), P.841-7',
    interruptions: 'UIT-R P.530-19 § 7 (temps clair : Pns, Ps, PXP, diversité d’espace ; pluie : Ppluie, PXPR), P.841-7',
    climat: 'Cartes numériques UIT-R (P.837, P.839, P.453, P.530, P.836, P.840, P.1510), UIT-R P.1144',
    pluieSatellite: 'UIT-R P.618-14 (pluie, nuages P.840-9, scintillation, gaz P.676-13 annexe 1, affaiblissement total, disponibilité)',
    directVersMobile: '3GPP TR 38.811 § 6.6 (visibilité directe, ombrage et encombrement par scénario, scintillation ionosphérique), UIT-R P.2109-2, P.531-16 (retard, Faraday), P.676-13',
  });
  /** Méthodes de calcul d'un projet selon ses réglages (enregistrées dans les fichiers). */
  const METHODE_RECALAGE = 'Modèle recalé sur des mesures en roulant : C = a + b·log10(d), d borné à la plage mesurée, validation croisée en blocs contigus';
  /** Diffraction due au relief ajoutée aux cellules 4G / 5G (réglage du projet settings.diffractionCellules). */
  const METHODE_DIFFRACTION_CELLULES = 'Okumura-Hata, COST-231 et 3GPP TR 38.901 + excès de diffraction dû au relief sur la Terre lisse (UIT-R P.452-17 § 4.2, Bullington ; relief dessiné : UIT-R P.526, arête unique)';
  const methodes = (settings) => Object.assign({}, settings && settings.modeles === 'uit' ? METHODES_UIT : METHODES, settings && settings.modeleRecale === true ? { recalage: METHODE_RECALAGE } : {}, settings && settings.diffractionCellules === true ? { diffractionCellules: METHODE_DIFFRACTION_CELLULES } : {});
  const RHO_DEFAUT = 7.5; // g/m³ : densité de vapeur d'eau de l'atmosphère de référence (UIT-R P.835) si la carte P.836 manque
  const C_KM_MS = 299.792458; // km par ms
  const STATUS_RANK = { optimal: 0, degraded: 1, down: 2 };
  const RECETTE_TOL = 3; // écart toléré entre mesure et calcul (dB)
  const RECETTE_ECART_MAX = 2.5; // écart de terrain maximal d'une liaison saine (dB), sous la tolérance par défaut

  const D2D_MEDIA = ['d2d', 'feeder', 'cell'];

  /**
   * Densité de vapeur d'eau au sol dépassée 50 % du temps à l'altitude altKm (UIT-R P.836-6, annexe 2) :
   * chaque point de grille ρi est ramené à l'altitude par ρi·exp(−(alt − alti)/VSCHi), puis interpolation
   * bilinéaire. Sans les cartes VSCH et TOPO : valeur de la carte ρ sans correction. null sans carte ρ.
   */
  function rhoP836(mag, lat, lon, altKm) {
    const cr = mag && mag.carte('rho50');
    if (!cr) return null;
    const cv = mag.carte('vsch50');
    const ct = mag.carte('topo836');
    if (!cv || !ct) {
      const v = cr.valeur(lat, lon);
      return v === null ? null : { valeur: v, source: `${cr.id} (sans correction d’altitude)` };
    }
    const vs = cr.voisins(lat, lon);
    if (!vs) return null;
    let s = 0;
    for (const q of vs) {
      const alt = ct.valeur(q.lat, q.lon, 'bicubique');
      const h = cv.valeur(q.lat, q.lon, 'proche');
      if (alt === null || !(h > 0)) return null;
      s += q.poids * q.valeur * Math.exp(-(altKm - alt) / h);
    }
    if (!Number.isFinite(s)) return null; // point sans donnée (NaN) parmi les voisins
    return { valeur: s, source: `${cr.id}, ${cv.id}, ${ct.id}` };
  }
  /** Conclusion d'une ligne de recette : écart = mesure − calcul. */
  function recetteVerdict(r, tol = RECETTE_TOL) {
    if (r.mesure === null || r.calc === null) return { code: 'nc', ecart: null, txt: r.mesure === null ? 'à mesurer' : '—' };
    const e = r.mesure - r.calc;
    if (e < -tol) return { code: 'los', ecart: e, txt: 'Non conforme : perte anormale à localiser' };
    if (e > tol) return { code: 'weak', ecart: e, txt: 'Suspect : mesure meilleure que le calcul, vérifier la lecture' };
    return { code: 'ok', ecart: e, txt: 'Conforme' };
  }

  function creer(etat, modele) {
    const { geoOf, kmPerPx, nodeById, linkById, siteOf, anchorOf, groundOf, heightOf, distKm, bearingDeg, neighbors, neighborOfType, radioLinksOf, obstaclesOnPath } = modele;

    const worst = (...st) => st.reduce((w, s) => (STATUS_RANK[s] > STATUS_RANK[w] ? s : w), 'optimal');
    const rain = () => num(etat.topo.settings.rainMmH, 0);

    /** Climat de propagation du projet (UIT-R P.453 / P.837) et objectif de disponibilité. */
    function climate() {
      const st = etat.topo.settings;
      const c = RP.getClimate(st.climate || 'soudanien');
      const custom = c.id === 'custom';
      return { id: c.id, label: c.label, dN1: custom ? num(st.dN1, -300) : c.dN1, r001: custom ? num(st.r001, 90) : c.r001, objective: num(st.availObjective, 99.99), lat: num(st.refLat, REF.lat) };
    }
    const modelesUit = () => etat.topo.settings.modeles === 'uit';
    /**
     * Modèles UIT : paramètres lus dans les cartes numériques (cartes-uit.js) au centre du trajet.
     * Une carte absente : valeur du climat choisi (pluie), méthode P.530-17 (trajets multiples) ou
     * atmosphère de référence (gaz), avec un avertissement.
     */
    function climatUit(na, nb, profile) {
      const mag = MBV.CartesUIT && MBV.CartesUIT.magasin;
      const ga = geoOf(na);
      const gb = geoOf(nb);
      let dl = gb.lon - ga.lon;
      if (dl > 180) dl -= 360;
      if (dl < -180) dl += 360;
      const lat = (ga.lat + gb.lat) / 2;
      const lon = ga.lon + dl / 2;
      const lire = (cle, m) => (mag ? mag.valeur(cle, lat, lon, m) : null);
      const cl = climate();
      const manquantes = [];
      const src = (r) => r.carte.id;
      const r = lire('r001');
      if (!r) manquantes.push('R0,01 (P.837)');
      const lk = lire('logk');
      const dn = lire('dn75');
      if (!lk || !dn) manquantes.push('log K et dN75 (P.530-19)');
      const pts = profile.points;
      const ht = pts.reduce((s, q) => s + q.baseGround + (q.obstacleType === 'hill' ? q.obstacle : 0), 0) / pts.length;
      // Atmosphère au centre du trajet : pression P.835 à l'altitude moyenne des antennes, température P.1510, vapeur d'eau P.836-6
      const hm = (profile.hA + profile.hB) / 2;
      const ref = RP.atmosphereP835(hm);
      const t = lire('t1510');
      if (!t) manquantes.push('température (P.1510)');
      const TK = t ? t.valeur : ref.TK;
      const rh = rhoP836(mag, lat, lon, hm / 1000);
      if (!rh) manquantes.push('vapeur d’eau (P.836)');
      const rho = rh ? rh.valeur : RHO_DEFAUT;
      const e = (rho * TK) / 216.7;
      const issues = manquantes.length
        ? [{ level: 'warn', text: `Modèles UIT : carte${manquantes.length > 1 ? 's' : ''} absente${manquantes.length > 1 ? 's' : ''} pour ${manquantes.join(', ')} au centre du trajet (${fmt(lat, 2)}°, ${fmt(lon, 2)}°) ; ${[!r ? 'pluie du climat choisi' : '', !lk || !dn ? 'trajets multiples P.530-17' : '', !t || !rh ? 'atmosphère de référence P.835' : ''].filter(Boolean).join(', ')}. Importez les cartes (réglages du projet → Gérer les cartes UIT…).` }]
        : [];
      return {
        lat,
        lon,
        r001: r ? r.valeur : cl.r001,
        r001Source: r ? src(r) : 'climat choisi',
        p53019: lk && dn ? { logK: lk.valeur, dN75: dn.valeur, ht, sources: `${src(lk)}, ${src(dn)}` } : null,
        atmosphere: { pHpa: ref.pHpa - e, TK, rho, sources: [t ? src(t) : 'T : P.835', rh ? rh.source : `ρ = ${fmt(RHO_DEFAUT, 1)} g/m³ : P.835`].join(', ') },
        issues,
      };
    }
    /**
     * Modèles UIT : climat d'une station terrienne (cartes au point de la station) pour la P.618-14 :
     * R0,01 (P.837), hR = h0 + 0,36 km (P.839), Nwet (P.453), ρ (P.836) à l'altitude, T (P.1510),
     * nuages log-normaux (P.840 : mL, sL, PL ; nuls si PL ≤ 0,02 % à l'un des 4 points voisins).
     */
    function climatStation(lat, lon, altKm) {
      const mag = MBV.CartesUIT && MBV.CartesUIT.magasin;
      const lire = (cle) => (mag ? mag.valeur(cle, lat, lon) : null);
      const manquantes = [];
      const r = lire('r001');
      if (!r) manquantes.push('R0,01 (P.837)');
      const h0 = lire('h0');
      if (!h0) manquantes.push('hauteur de pluie (P.839)');
      const nw = lire('nwet');
      if (!nw) manquantes.push('Nwet (P.453)');
      const rh = rhoP836(mag, lat, lon, altKm);
      if (!rh) manquantes.push('vapeur d’eau (P.836)');
      const t = lire('t1510');
      if (!t) manquantes.push('température (P.1510)');
      const ml = lire('ml840');
      const sl = lire('sl840');
      const cpl = mag && mag.carte('pl840');
      const vpl = cpl && cpl.voisins(lat, lon);
      let nuages = null;
      if (ml && sl && vpl) nuages = vpl.some((q) => !(q.valeur > 0.02)) ? { mL: 0, sL: 0, PL: 0 } : { mL: ml.valeur, sL: sl.valeur, PL: cpl.valeur(lat, lon) };
      else manquantes.push('nuages (P.840)');
      return { cl: { r001: r ? r.valeur : climate().r001, hRKm: h0 ? h0.valeur + 0.36 : 5.0, nwet: nw ? nw.valeur : null, rho: rh ? rh.valeur : RHO_DEFAUT, TK: t ? t.valeur : null, nuages }, manquantes };
    }
    const interferenceOn = () => !!etat.topo.settings.interference;
    const angDiff = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
    const HALF_TXT = { low: 'basse', high: 'haute' };
    const oppHalf = (h) => (h === 'high' ? 'low' : 'high');
    /** Demi-bandes d'émission des deux extrémités d'un bond (null si les deux émettent dans la même). */
    function resolveHalves(a, b) {
      const ea = a === 'low' || a === 'high';
      const eb = b === 'low' || b === 'high';
      if (ea && eb) return a !== b ? { a, b } : null;
      if (ea) return { a, b: oppHalf(a) };
      if (eb) return { a: oppHalf(b), b };
      return { a: 'low', b: 'high' };
    }
    const endName = (n) => (siteOf(n) ? siteOf(n).name : n.name);
    /**
     * Relief réel entre deux équipements (altitudes du MNT, terrain.js, sur l'arc de grand cercle,
     * un point tous les 30 m environ). { relief: { d, h, source } } ; relief null en relief dessiné ;
     * { relief: null, issue } si des altitudes manquent (le profil reste celui du relief dessiné).
     */
    const reliefCache = new Map();
    function reliefEntre(na, nb, d) {
      if (!modele.reliefReel || !modele.reliefReel()) return { relief: null };
      const T = MBV.Terrain;
      const ga = geoOf(na);
      const gb = geoOf(nb);
      const n = Math.min(2000, Math.max(100, Math.ceil(d / 0.03)));
      const key = [ga.lat, ga.lon, gb.lat, gb.lon, d, n, T.magasin.version].join('|');
      let r = reliefCache.get(key);
      if (!r) {
        const p = T.magasin.profil(ga, gb, n);
        r = p.manquantes ? { manquantes: p.manquantes } : { relief: { d: p.h.map((_, i) => (d * i) / n), h: p.h, source: `MNT ${p.sources.join(' + ')}, ${p.resolutionM} m` } };
        if (reliefCache.size > 300) reliefCache.clear();
        reliefCache.set(key, r);
      }
      if (r.manquantes) return { relief: null, issue: { level: 'warn', text: `Relief réel indisponible : altitudes manquantes (case${r.manquantes.length > 1 ? 's' : ''} ${r.manquantes.join(', ')}). Importez les tuiles (réglages du projet → Gérer les altitudes…) ; profil calculé avec le relief dessiné.` } };
      return { relief: r.relief };
    }
    /** Niveau de brouillage reçu par l'extrémité R (récepteur pointé vers « wanted ») sur la fréquence fRx. */
    function interferenceAt(link, R, wanted, fRxGHz, ch) {
      const list = [];
      const pr = anchorOf(R.node);
      for (const t of etat.fhTx || []) {
        if (t.linkId === link.id) continue;
        const nfd = RP.nfd((t.fGHz - fRxGHz) * 1000, Math.max(ch, t.chMHz));
        if (!nfd) continue;
        const pt = anchorOf(t.node);
        const raw = Math.hypot(pt.x - pr.x, pt.y - pr.y) * kmPerPx();
        const coloc = raw < 0.06;
        const dKm = coloc ? 0.01 : raw;
        const offTx = coloc ? 90 : angDiff(bearingDeg(t.node, R.node), bearingDeg(t.node, t.partner) + t.azErr);
        const offRx = coloc ? 90 : angDiff(bearingDeg(R.node, t.node), bearingDeg(R.node, wanted) + R.ant.azErrDeg);
        const rp = R.ant.polarization;
        let xpd = t.pol === 'V+H' || rp === 'V+H' || t.pol === rp ? 0 : RP.OFFAXIS_XPD_DB;
        // Diagrammes du catalogue : gains hors axe réels ; polarisations croisées → diagramme de polarisation croisée (émetteur d'abord)
        let gTxC;
        let gRxC;
        if ((t.ant && t.ant.cat) || R.ant.cat) {
          const croisee = xpd > 0;
          const xTx = croisee && t.ant ? horsAxe(t.ant, t.fGHz, offTx, true) : null;
          const xRx = croisee && xTx === null ? horsAxe(R.ant, t.fGHz, offRx, true) : null;
          gTxC = xTx !== null ? xTx : t.ant ? horsAxe(t.ant, t.fGHz, offTx, false) : undefined;
          gRxC = xRx !== null ? xRx : horsAxe(R.ant, t.fGHz, offRx, false);
          if (xTx !== null || xRx !== null) xpd = 0;
        }
        const lvl = RP.interferenceLevelDbm({ txDbm: t.txDbm, lossTxDb: t.lossDb, diamTxM: t.diamM, offTxDeg: offTx, dKm, fGHz: t.fGHz, diamRxM: R.ant.diameterM, offRxDeg: offRx, lossRxDb: num(R.rf.props.lossDb, 0.5), nfdDb: nfd.db, xpdDb: xpd, gTxDbi: gTxC, gRxDbi: gRxC });
        const rainDb = coloc ? 0 : RP.rainAttenuation(dKm, t.fGHz, rain(), rp === 'H' ? 'H' : 'V').total;
        list.push({ from: t.name, to: t.toName, coloc, dKm, offTx, offRx, gTx: lvl.gTx, gRx: lvl.gRx, nfd: nfd.label, nfdDb: nfd.db, xpdDb: xpd, half: t.half, ch: t.ch, iClearDbm: lvl.iDbm, iDbm: lvl.iDbm - rainDb });
      }
      list.sort((x, y) => y.iDbm - x.iDbm);
      return { list, iDbm: RP.sumDbm(list.map((x) => x.iDbm)), iClearDbm: RP.sumDbm(list.map((x) => x.iClearDbm)) };
    }
    const failed = (n) => !!(n && n.props && n.props.failed);
    const PN = () => MBV.Pannes;
    /** Effet physique d'une panne matérielle (cachée ou révélée) sur un équipement ou un câble. */
    const hw = (o) => (PN() && o && PN().effects(o)) || {};
    const deadHw = (o) => !!hw(o).dead;
    const cableCut = (l) => !!(l && hw(l).cut);
    const isDead = (n) => failed(n) || deadHw(n);
    const faultOf = (o) => (o && o.props && o.props.fault) || null;
    const isHidden = (o) => !!(faultOf(o) && faultOf(o).hidden);
    /** Message d'une panne RÉVÉLÉE (version enseignant) ; une panne cachée n'est jamais nommée. */
    function revealedIssue(o) {
      const f = faultOf(o);
      if (!f || f.hidden) return null;
      const d = PN().def(f.type);
      return { level: 'error', text: `Panne révélée : ${d ? d.label : f.type} — ${o.name || linkName(o)}.` };
    }
    /** Câbles IF de la chaîne radio d'une extrémité FH (antenne – ODU, ODU – IDU). */
    function ifCablesOf(E) {
      const ids = new Set();
      const out = [];
      for (const n of [E.node, E.rf]) {
        if (!n || n.type === 'fullOutdoor') continue;
        for (const x of neighbors(n, ['if'])) if (!ids.has(x.link.id)) ids.add(x.link.id) && out.push(x.link);
      }
      return out;
    }
    /** Extrémité FH sans émission ni réception (équipement mort, câble IF coupé). */
    const endDead = (E) => isDead(E.rf) || (E.modem && E.modem !== E.rf && isDead(E.modem)) || ifCablesOf(E).some(cableCut);
    /** Perte supplémentaire due à un dépointage caché (dB). */
    const hiddenPointDb = (azVis, azHid, bw, cap) => (azHid ? RP.pointingLossDb(azVis + azHid, bw, cap) - RP.pointingLossDb(azVis, bw, cap) : 0);
    function downState(kind, issues, extra) {
      return Object.assign({ kind, up: false, status: 'down', capacityMbps: 0, capacityDir: { ab: 0, ba: 0 }, latencyMs: 0, issues }, extra || {});
    }
    function lowerMod(table, a, b) {
      const ia = table.findIndex((m) => m.id === a);
      const ib = table.findIndex((m) => m.id === b);
      if (ia < 0) return b;
      if (ib < 0) return a;
      return table[Math.min(ia, ib)].id;
    }

    /**
     * Équipement du catalogue constructeur d'un projet (phase 4, étape 4) : copie gardée dans le projet
     * d'abord (elle fait foi : mêmes résultats sur tous les postes), puis catalogue du poste ; null sinon.
     * Copie du projet différente de celle du poste : information (le calcul garde la copie du projet).
     */
    function equipement(genre, id, r) {
      const K = MBV.Catalogue;
      if (!K || !K.trouverPour) return null;
      const x = K.trouverPour(etat.topo, genre, id);
      if (x && K.duProjet(etat.topo, genre, id) === x) {
        const y = genre === 'antenne' ? K.magasin.trouver(id) : K.magasin.trouverRadio(id);
        if (y && y !== x && K.empreinte(y) !== K.empreinte(x)) r.issues.push({ level: 'info', text: `${genre === 'antenne' ? 'Antenne' : 'Fiche radio'} « ${id} » : la copie enregistrée dans le projet diffère de celle du catalogue de ce poste ; le calcul utilise celle du projet (Gérer les catalogues… → Équipements du projet).` });
      }
      return x;
    }
    /**
     * Antenne d'une extrémité FH : diamètre, polarisation, dépointage et, si elle porte une référence
     * du catalogue constructeur (props.catalogueId), l'antenne du catalogue (catalogue.js). Référence
     * absente du projet et du catalogue du poste : modèle générique et avertissement.
     */
    function antenneFh(p, r) {
      const ant = { diameterM: num(p.diameterM, 0.6), polarization: p.polarization || 'V', azErrDeg: num(p.azErrDeg, 0) }; // ant.cat seulement avec une référence (état inchangé sans catalogue)
      if (p.catalogueId) {
        ant.cat = equipement('antenne', p.catalogueId, r);
        if (!ant.cat) r.issues.push({ level: 'warn', text: `Antenne « ${p.catalogueId} » absente du projet et du catalogue de ce poste : modèle générique (Ø ${fmt(ant.diameterM, 1)} m, UIT-R F.699). Importez-la (réglages du projet → Gérer les catalogues…).` });
      }
      return ant;
    }
    /**
     * Fiche radio du constructeur d'une ODU ou d'une Full-Outdoor (props.radioId, phase 4, étape 3),
     * ou null. Référence absente du projet et du catalogue du poste : avertissement et modèle générique.
     */
    function radioFh(p, r) {
      if (!p.radioId) return null;
      const f = equipement('radio', p.radioId, r);
      if (!f) r.issues.push({ level: 'warn', text: `Fiche radio « ${p.radioId} » absente du projet et du catalogue de ce poste : seuils, puissances et débits génériques du simulateur. Importez-la (réglages du projet → Gérer les catalogues…).` });
      return f;
    }
    /** Coupe de copolarisation et de polarisation croisée d'une antenne du catalogue, selon sa polarisation. */
    const coupeCo = (ant) => {
      const v = ant.polarization === 'H' ? 'HH' : 'VV';
      return ant.cat.diagrammes[v] ? v : 'H';
    };
    const coupeX = (ant) => {
      const d = ant.cat.diagrammes;
      const v = ant.polarization === 'H' ? 'HV' : 'VH';
      return d[v] ? v : d.HV ? 'HV' : d.VH ? 'VH' : null;
    };
    /** Gain dans l'axe (dBi) : catalogue (gain du fichier ramené à la fréquence, 20·log(f/f0)) ou diamètre. */
    const gainAnt = (ant, fGHz) => (ant.cat ? ant.cat.gainDbi + 20 * Math.log10((fGHz * 1000) / ant.cat.fMHz) : RP.dishGainDbi(ant.diameterM, fGHz));
    /** Perte de dépointage (dB) : diagramme du catalogue, sinon modèle gaussien sur l'ouverture. */
    const pointAnt = (ant, errDeg, bw) => (ant.cat ? ant.cat.attenuation(coupeCo(ant), errDeg) : RP.pointingLossDb(errDeg, bw));
    /** XPD de l'antenne dans l'axe (dB) : polarisation croisée du catalogue, sinon valeur type. */
    const xpdAnt = (ant) => (ant.cat && coupeX(ant) ? ant.cat.attenuation(coupeX(ant), 0) : RP.ANTENNA_XPD_DB);
    /** Gain hors axe (dBi), en copolarisation ou en polarisation croisée (null si le catalogue ne la donne pas). */
    const horsAxe = (ant, fGHz, off, croisee) => {
      if (!ant.cat) return croisee ? null : RP.dishOffAxisGainDbi(ant.diameterM, fGHz, off);
      const c = croisee ? coupeX(ant) : coupeCo(ant);
      return c ? gainAnt(ant, fGHz) - ant.cat.attenuation(c, off) : null;
    };
    /** Résout une extrémité de faisceau FH : antenne (+ ODU + IDU) ou Full-Outdoor. */
    function fhEnd(n) {
      const r = { node: n, issues: [], equipment: [n] };
      const p = n.props;
      if (n.type === 'fullOutdoor') {
        r.rf = n;
        r.modem = n;
        r.ant = antenneFh(p, r);
      } else {
        r.ant = antenneFh(p, r);
        r.rf = neighborOfType(n, 'odu', ['if']);
        r.modem = r.rf ? neighborOfType(r.rf, 'idu', ['if']) : null;
        if (!r.rf) r.issues.push({ level: 'error', text: `« ${n.name} » n’est raccordée à aucune ODU : pas d’émetteur-récepteur.` });
        else r.equipment.push(r.rf);
        if (r.rf && !r.modem) r.issues.push({ level: 'warn', text: `ODU « ${r.rf.name} » sans IDU : réglages modem par défaut, aucun port Ethernet.` });
        if (r.modem) r.equipment.push(r.modem);
      }
      if (r.rf) {
        const rd = radioFh(r.rf.props, r);
        if (rd) r.radio = rd; // seulement avec une fiche (état inchangé sans catalogue)
      }
      const site = siteOf(n);
      if (!site) r.issues.push({ level: 'info', text: `« ${n.name} » n’est fixée sur aucun pylône : hauteur ${fmt(heightOf(n), 0)} m au-dessus du sol.` });
      r.ground = groundOf(n);
      r.height = heightOf(n);
      // Pannes matérielles : dépointage caché, branchement dégradé (jamais affichés comme cause)
      r.hiddenAz = num(hw(n).azErrDeg, 0);
      r.extraHwLossDb = r.rf ? num(hw(r.rf).extraLossDb, 0) : 0;
      for (const o of [n, r.rf, r.modem].filter(Boolean).concat(ifCablesOf(r))) {
        const iss = revealedIssue(o);
        if (iss && !r.issues.some((x) => x.text === iss.text)) r.issues.push(iss);
      }
      return r;
    }

    /** Puissance d'émission retenue par le dernier calcul de chaque bond FH (sens ab, ba). */
    const ptxBond = new Map();
    /** Entrées du calcul de disponibilité de chaque bond FH (sens ab, ba) : courbes de la P.530 des journaux de supervision (hors de l'état du bond). */
    const entreesP530 = new Map();
    function computeFh(link, opts = {}) {
      const na = nodeById(link.a);
      const nb = nodeById(link.b);
      const A = fhEnd(na);
      const B = fhEnd(nb);
      const issues = [...A.issues, ...B.issues];
      if (!A.rf || !B.rf) return downState('fh', issues);
      const bandA = RP.getFhBand(A.rf.props.band);
      const bandB = RP.getFhBand(B.rf.props.band);
      if (bandA.id !== bandB.id) {
        issues.push({ level: 'error', text: `Bandes différentes aux deux extrémités (${bandA.label} / ${bandB.label}).` });
        return downState('fh', issues);
      }
      const chA = num(A.rf.props.channelMHz, 28);
      const chB = num(B.rf.props.channelMHz, 28);
      if (chA !== chB) {
        issues.push({ level: 'error', text: `Largeurs de canal différentes (${chA} / ${chB} MHz) : les modems ne se synchronisent pas.` });
        return downState('fh', issues);
      }
      const d = distKm(na, nb);
      const f = bandA.f;
      const chNoA = Math.round(num(A.rf.props.channelNo, 1));
      const chNoB = Math.round(num(B.rf.props.channelNo, 1));
      if (chNoA !== chNoB) {
        issues.push({ level: 'error', text: `Numéros de canal différents (canal ${chNoA} / canal ${chNoB}) : les deux extrémités d’un bond doivent utiliser la même paire de canaux.` });
        return downState('fh', issues);
      }
      const halves = resolveHalves(A.rf.props.txHalf, B.rf.props.txHalf);
      if (!halves) {
        issues.push({ level: 'error', text: `Les deux extrémités émettent dans la demi-bande ${HALF_TXT[A.rf.props.txHalf]} : chaque récepteur écoute l’autre demi-bande, aucun ne reçoit rien.` });
        return downState('fh', issues);
      }
      const freq = {
        A: { half: halves.a, ch: chNoA, txGHz: RP.fhChannelGHz(bandA.id, halves.a, chNoA, chA) },
        B: { half: halves.b, ch: chNoB, txGHz: RP.fhChannelGHz(bandA.id, halves.b, chNoB, chA) },
      };
      const mA = A.modem ? A.modem.props : CATALOG.idu.defaults;
      const mB = B.modem ? B.modem.props : CATALOG.idu.defaults;
      const K = MBV.Catalogue;
      const enGen = (x) => RP.FH_MODULATIONS.some((m) => m.id === x);
      // Modulation maximale la plus basse des deux modems (bits par symbole si une fiche radio en propose d'autres)
      const maxMod = K && mA.maxMod && mB.maxMod && (!enGen(mA.maxMod) || !enGen(mB.maxMod)) ? ((K.bitsDe(mB.maxMod) || 99) < (K.bitsDe(mA.maxMod) || 99) ? mB.maxMod : mA.maxMod) : lowerMod(RP.FH_MODULATIONS, mA.maxMod, mB.maxMod);
      // Fiches radio du constructeur (phase 4, étape 3) : modulations de la largeur de canal
      const modsDe = (E) => {
        if (!E.radio) return null;
        const R = E.radio;
        const nomR = `${R.fabricant ? R.fabricant + ' ' : ''}${R.modele}`;
        const mods = R.canal(chA);
        if (!mods) {
          issues.push({ level: 'warn', text: `${E.rf.name} : la fiche radio ${nomR} ne décrit pas le canal de ${fmt(chA, 0)} MHz (canaux : ${R.largeurs().join(', ')} MHz) : seuils et débits génériques du simulateur.` });
          return null;
        }
        issues.push({ level: 'info', text: `${E.rf.name} : fiche radio ${nomR} — canal ${fmt(chA, 0)} MHz, ${mods.length} modulation(s) de ${mods[0].id} à ${mods[mods.length - 1].id} : seuils${mods.some((m) => Number.isFinite(m.ptxDbm)) ? ', puissances' : ''} et débits du constructeur${R.couvre(f) ? '' : ` ; ATTENTION : ${fmt(f, 2)} GHz hors des bandes de la fiche (${R.bandes.map((b) => fmt(b.minGHz, 3) + ' – ' + fmt(b.maxGHz, 3)).join(', ')} GHz)`}.` });
        return mods;
      };
      const modsA = modsDe(A);
      const modsB = modsDe(B);
      /**
       * Un sens de transmission avec fiche(s) radio : modulation maximale prise dans la table du récepteur,
       * puissance réglée = puissance de la modulation de référence (plafonnée par la fiche de l'émetteur),
       * écart de puissance des autres modulations d'après la fiche (même réduction pour toutes).
       */
      const sensFiche = (Tx, Rx, modsTx, modsRx, txReg) => {
        if (!modsTx && !modsRx) return { tx: txReg, p: {} };
        const tab = modsRx || RP.FH_MODULATIONS;
        const idMax = tab[K.plafond(tab, maxMod)].id;
        const p = { maxModulation: idMax };
        if (modsRx) {
          p.radioRx = modsRx;
          if (Number.isFinite(Rx.radio.xpifDb)) p.xpifDb = Rx.radio.xpifDb;
        }
        let tx = txReg;
        const ref = modsTx ? modsTx[K.plafond(modsTx, idMax)] : null;
        if (ref && Number.isFinite(ref.ptxDbm)) {
          const brut = num(Tx.rf.props.txPowerDbm, 20);
          if (brut > ref.ptxDbm + 1e-9) issues.push({ level: 'info', text: `${Tx.rf.name} : puissance réglée ${fmt(brut, 1)} dBm, limitée à ${fmt(ref.ptxDbm, 1)} dBm (maximum de la fiche radio en ${ref.id}).` });
          tx = Math.min(brut, ref.ptxDbm);
          const d = {};
          for (const m of tab) {
            const mt = modsTx[K.plafond(modsTx, m.id)];
            if (Number.isFinite(mt.ptxDbm)) d[m.id] = mt.ptxDbm - ref.ptxDbm;
          }
          p.deltaTxDb = d;
        }
        return { tx, p };
      };
      const ficheAb = sensFiche(A, B, modsA, modsB, Math.min(num(A.rf.props.txPowerDbm, 20), bandA.txMax));
      const ficheBa = sensFiche(B, A, modsB, modsA, Math.min(num(B.rf.props.txPowerDbm, 20), bandB.txMax));
      const txA = ficheAb.tx;
      const txB = ficheBa.tx;
      if (!opts.probe) ptxBond.set(link.id, { ab: txA, ba: txB }); // puissance du calcul, comparée aux relevés de terrain (hors de l'état du bond)
      if (opts.probe) {
        const tx = (E, partner, q, p) => ({ linkId: link.id, node: E.node, partner, fGHz: q.txGHz, chMHz: chA, txDbm: p, lossDb: num(E.rf.props.lossDb, 0.5), diamM: E.ant.diameterM, ant: E.ant, pol: E.ant.polarization, azErr: E.ant.azErrDeg, half: q.half, ch: q.ch, name: endName(E.node), toName: endName(partner) });
        return { tx: [endDead(A) ? null : tx(A, nb, freq.A, txA), endDead(B) ? null : tx(B, na, freq.B, txB)].filter(Boolean) };
      }
      // Bande E : duplex de 10 GHz, chaque sens est calculé à sa propre fréquence (sinon, centre de bande)
      const eBand = RP.isEBand(bandA.id);
      const fAb = eBand ? freq.A.txGHz : f;
      const fBa = eBand ? freq.B.txGHz : f;
      const gA = gainAnt(A.ant, f);
      const gB = gainAnt(B.ant, f);
      const gain = (E, fr) => gainAnt(E.ant, fr);
      const bwA = RP.dishBeamwidthDeg(A.ant.diameterM, f);
      const bwB = RP.dishBeamwidthDeg(B.ant.diameterM, f);
      const pointing = pointAnt(A.ant, A.ant.azErrDeg, bwA) + pointAnt(B.ant, B.ant.azErrDeg, bwB);
      const cache = (E, bw) => (E.ant.cat ? (E.hiddenAz ? pointAnt(E.ant, E.ant.azErrDeg + E.hiddenAz, bw) - pointAnt(E.ant, E.ant.azErrDeg, bw) : 0) : hiddenPointDb(E.ant.azErrDeg, E.hiddenAz, bw));
      const hiddenLoss = cache(A, bwA) + cache(B, bwB) + A.extraHwLossDb + B.extraHwLossDb;
      for (const [E, gE] of [
        [A, gA],
        [B, gB],
      ])
        if (E.ant.cat) issues.push({ level: 'info', text: `${E.node.name} : antenne du catalogue ${E.ant.cat.fabricant ? E.ant.cat.fabricant + ' ' : ''}${E.ant.cat.modele} — ${fmt(gE, 1)} dBi à ${fmt(f, 2)} GHz (${fmt(E.ant.cat.gainDbi, 1)} dBi à ${fmt(E.ant.cat.fMHz / 1000, 3)} GHz dans le fichier)${(f * 1000 < E.ant.cat.fMinMHz * 0.95 || f * 1000 > E.ant.cat.fMaxMHz * 1.05) && E.ant.cat.fMaxMHz > E.ant.cat.fMinMHz ? ' ; ATTENTION : hors de la bande de l’antenne' : ''}, diagramme du constructeur pour le dépointage et les interférences.` });
      const pa = A.ant.polarization;
      const pb = B.ant.polarization;
      let dualPol = pa === 'V+H' && pb === 'V+H';
      let pol = 'V';
      let extra = 0;
      if (dualPol) pol = 'H';
      else if (pa === 'V+H' || pb === 'V+H') {
        pol = pa === 'V+H' ? pb : pa;
        issues.push({ level: 'warn', text: 'Double polarisation V+H configurée d’un seul côté : une seule polarisation exploitée.' });
      } else if (pa !== pb) {
        extra = 25;
        pol = pa;
        issues.push({ level: 'error', text: `Polarisations croisées (${pa} ≠ ${pb}) : perte de découplage ≈ 25 dB.` });
      } else pol = pa;

      const rel = reliefEntre(na, nb, d);
      if (rel.issue) issues.push(rel.issue);
      const profile = RP.buildProfile({
        distanceKm: d,
        fGHz: f,
        siteA: { groundM: A.ground, antennaM: A.height },
        siteB: { groundM: B.ground, antennaM: B.height },
        obstacles: obstaclesOnPath(na, nb),
        relief: rel.relief,
        pol: pol === 'H' ? 'H' : 'V',
      });
      if (mA.maxMod !== mB.maxMod) issues.push({ level: 'info', text: `Modulations max différentes : la plus basse (${maxMod}) s’applique.` });
      const acm = mA.acm !== false && mB.acm !== false;
      const common = {
        kind: 'FH',
        fGHz: f,
        distanceKm: d,
        channelMHz: chA,
        rainMmH: rain(),
        polarization: pol,
        maxModulation: maxMod,
        acm,
        dualPol,
        diffractionLossDb: profile.diffractionLossDb,
        pointingLossDb: pointing,
        hiddenLossDb: hiddenLoss,
        extraLossDb: extra,
        extraLossLabel: 'Désadaptation de polarisation',
        ...(A.ant.cat || B.ant.cat ? { xpdAntenneDb: Math.min(xpdAnt(A.ant), xpdAnt(B.ant)) } : {}),
      };
      // Modèles UIT : cartes numériques au centre du trajet (gaz P.676 raie par raie, pluie R0,01, trajets multiples P.530-19)
      const uit = modelesUit() ? climatUit(na, nb, profile) : null;
      if (uit) {
        common.atmosphere = uit.atmosphere;
        issues.push(...uit.issues);
      }
      const interf = interferenceOn() ? { atB: interferenceAt(link, B, na, freq.A.txGHz, chA), atA: interferenceAt(link, A, nb, freq.B.txGHz, chA) } : null;
      const iLvl = (at) => (at && at.list.length ? at.iDbm : undefined);
      const ab = RP.computeLinkBudget(Object.assign({}, common, { fGHz: fAb, txPowerDbm: txA, gTxDbi: gain(A, fAb), gRxDbi: gain(B, fAb), lossTxDb: num(A.rf.props.lossDb, 0.5), lossRxDb: num(B.rf.props.lossDb, 0.5), nfDb: bandB.nf, xpic: !!mB.xpic, interferenceDbm: iLvl(interf && interf.atB), hiddenLossDb: hiddenLoss - recetteDelta(link, A.node, B.node, 'ab') }, ficheAb.p));
      const ba = RP.computeLinkBudget(Object.assign({}, common, { fGHz: fBa, txPowerDbm: txB, gTxDbi: gain(B, fBa), gRxDbi: gain(A, fBa), lossTxDb: num(B.rf.props.lossDb, 0.5), lossRxDb: num(A.rf.props.lossDb, 0.5), nfDb: bandA.nf, xpic: !!mA.xpic, interferenceDbm: iLvl(interf && interf.atA), hiddenLossDb: hiddenLoss - recetteDelta(link, B.node, A.node, 'ba') }, ficheBa.p));
      const nameA = endName(na);
      const nameB = endName(nb);
      if (interf) {
        for (const [bud, at, rxName] of [
          [ab, interf.atB, nameB],
          [ba, interf.atA, nameA],
        ]) {
          if (!at.list.length || bud.ciExtDb === null || bud.ciExtDb >= 30) continue;
          const w = at.list[0];
          issues.push({ level: bud.ciExtDb < 15 ? 'error' : 'warn', text: `Brouillage à la réception de ${rxName} : C/I = ${fmt(bud.ciExtDb, 1)} dB. Principal brouilleur : l’émetteur de ${w.from} vers ${w.to} (${w.nfd}${w.coloc ? ', même site : règle haut / bas non respectée ?' : `, ${fmt(w.offTx, 0)}° hors de son axe`}).` });
        }
      }

      // Diversité d'espace (1+1 SD) : antenne de réception supplémentaire S mètres plus bas à chaque extrémité
      const protection = String((link.props && link.props.protection) || '1+0');
      let div = null;
      if (protection === '1+1 SD') {
        const sM = num(link.props.sdSpacingM, 10);
        const dDiam = num(link.props.sdDiamM, 0);
        const obst = obstaclesOnPath(na, nb);
        const lowAtB = RP.buildProfile({ distanceKm: d, fGHz: f, siteA: { groundM: A.ground, antennaM: A.height }, siteB: { groundM: B.ground, antennaM: B.height - sM }, obstacles: obst, relief: rel.relief, pol: pol === 'H' ? 'H' : 'V' });
        const lowAtA = RP.buildProfile({ distanceKm: d, fGHz: f, siteA: { groundM: A.ground, antennaM: A.height - sM }, siteB: { groundM: B.ground, antennaM: B.height }, obstacles: obst, relief: rel.relief, pol: pol === 'H' ? 'H' : 'V' });
        const g2A = dDiam ? RP.dishGainDbi(dDiam, f) : gainAnt(A.ant, f);
        const g2B = dDiam ? RP.dishGainDbi(dDiam, f) : gainAnt(B.ant, f);
        if (Math.min(A.height, B.height) - sM < 5) {
          issues.push({ level: 'error', text: `Diversité d’espace inopérante : avec S = ${fmt(sM, 0)} m, l’antenne de diversité serait à moins de 5 m du sol (antennes principales à ${fmt(A.height, 0)} m et ${fmt(B.height, 0)} m).` });
        } else {
          div = {
            sM,
            diamM: dDiam || null,
            ab: { vDb: Math.abs(gB - profile.diffractionLossDb - (g2B - lowAtB.diffractionLossDb)), h2: B.height - sM, profile: lowAtB, g2: g2B },
            ba: { vDb: Math.abs(gA - profile.diffractionLossDb - (g2A - lowAtA.diffractionLossDb)), h2: A.height - sM, profile: lowAtA, g2: g2A },
          };
          for (const [k, nm] of [
            ['ab', nameB],
            ['ba', nameA],
          ]) {
            const pr = div[k].profile;
            if (pr.verdict !== 'clear') issues.push({ level: 'warn', text: `Antenne de diversité de ${nm} (${fmt(div[k].h2, 0)} m) : 1ère zone de Fresnel dégagée à ${fmt(pr.minRatio * 100, 0)} % (diffraction ${fmt(pr.diffractionLossDb, 1)} dB), l’amélioration est réduite.` });
          }
        }
      }

      // Disponibilité annuelle (UIT-R P.530)
      const cl = climate();
      const iClr = (at) => (at && at.list.length ? at.iClearDbm : undefined);
      // Modèles UIT : données d'équipement de la P.530-19 § 7 (récepteur de chaque sens)
      const knDe = (m) => (m && Number(m.signatureKn) > 0 ? Number(m.signatureKn) : null);
      // Fiche radio du récepteur : Kn par modulation (lignes des seuils) et XPIF
      const p530 = (mRx, xpif) => (uit ? { modelesUit: true, symbolRateMBd: chA / (1 + RP.FH_ROLLOFF), kn: knDe(mRx), dualPol: !!dualPol, xpic: !!mRx.xpic, xpdgDb: Math.min(xpdAnt(A.ant), xpdAnt(B.ant)), xpifDb: Number.isFinite(xpif) ? xpif : RP.XPIC_IMPROVEMENT_DB } : {});
      // Diversité de fréquence (1+1 FD) : P.530-19 § 6.2.5.2, en modèles UIT seulement
      const fdGHz = protection === '1+1 FD' ? num(link.props.fdSpacingMHz, 300) / 1000 : 0;
      if (protection === '1+1 FD' && !uit) issues.push({ level: 'info', text: 'Diversité de fréquence : amélioration calculée en modèles UIT-R complets (P.530-19 § 6.2.5.2) ; ici, protection 1+1 HSB seule.' });
      const entrees = {};
      const avail = (sens, bud, dv, at, fr, mRx, xpif) =>
        RP.computeAvailability((entrees[sens] = { dKm: d, fGHz: fr, polarization: pol, heA: A.ground + A.height, heB: B.ground + B.height, dN1: cl.dN1, r001: uit ? uit.r001 : cl.r001, r001Source: uit ? uit.r001Source : undefined, p53019: uit && uit.p53019 ? uit.p53019 : undefined, latDeg: uit ? uit.lat : cl.lat, rslClearDbm: bud.rslClear, noiseDbm: bud.noise, interferenceDbm: iClr(at), thresholds: bud.thresholds, maxModulation: bud.maxModulation.id, acm, diversity: fdGHz && uit ? { fdGHz } : dv ? { sM: div.sM, vDb: dv.vDb } : null, objectivePct: cl.objective, ...p530(mRx, xpif) }));
      const availability = { ab: avail('ab', ab, div && div.ab, interf && interf.atB, fAb, mB, ficheAb.p.xpifDb), ba: avail('ba', ba, div && div.ba, interf && interf.atA, fBa, mA, ficheBa.p.xpifDb) };
      if (!opts.probe) entreesP530.set(link.id, entrees);
      if (profile.verdict === 'blocked') issues.push({ level: 'error', text: `Visibilité directe obstruée : diffraction ${fmt(profile.diffractionLossDb, 1)} dB.` });
      else if (profile.verdict === 'partial') issues.push({ level: 'warn', text: `1ère zone de Fresnel dégagée à ${fmt(profile.minRatio * 100, 0)} % seulement (objectif ≥ 60 %).` });
      if (pointing > 0.5) issues.push({ level: 'warn', text: `Dépointage d’antenne : ${fmt(pointing, 1)} dB de pertes.` });

      let status = worst(ab.status, ba.status);
      let note = '';
      const broken = [...A.equipment, ...B.equipment].filter(failed);
      const hidDead = [...A.equipment, ...B.equipment].filter((x) => deadHw(x) && !failed(x));
      const cuts = ifCablesOf(A).concat(ifCablesOf(B)).filter(cableCut);
      if (broken.length || hidDead.length || cuts.length) {
        const prot = protection.startsWith('1+1');
        const all = broken.concat(hidDead);
        if (prot && !cuts.length && all.every((x) => x.type === 'odu' || x.type === 'idu' || x.type === 'fullOutdoor')) {
          note = 'Protection 1+1 HSB : équipement de secours actif' + (broken.length ? ' (' + broken.map((b) => b.name).join(', ') + ' en panne)' : '') + '.';
          issues.push({ level: 'info', text: note + (hidDead.some(isHidden) ? ' Alarme de basculement sur l’IDU : un équipement radio est défaillant.' : '') });
        } else {
          if (broken.length) issues.push({ level: 'error', text: 'Équipement en panne : ' + broken.map((b) => b.name).join(', ') + '.' });
          if (hidDead.concat(cuts).some(isHidden)) issues.push({ level: 'error', text: 'Liaison coupée : aucun signal reçu (RSL non mesurable). Contrôlez les équipements, le câblage et l’alimentation à chaque extrémité.' });
          status = 'down';
        }
      }
      const up = status !== 'down';
      return {
        kind: 'fh',
        up,
        status,
        capacityMbps: up ? Math.min(ab.capacityMbps, ba.capacityMbps) : 0,
        capacityDir: { ab: up ? ab.capacityMbps : 0, ba: up ? ba.capacityMbps : 0 },
        latencyMs: d / C_KM_MS + 0.1,
        distanceKm: d,
        band: bandA,
        fGHz: f,
        channelMHz: chA,
        budgets: { ab, ba },
        profile,
        ends: { A, B },
        gains: { gA, gB, bwA, bwB },
        dualPol,
        freq,
        interference: interf,
        diversity: div,
        availability,
        availWorst: Math.min(availability.ab.nominal.availPct, availability.ba.nominal.availPct),
        issues,
        label: up ? `${bandA.id} GHz · ${(ab.activeModulation || ba.activeModulation || {}).id || '—'} · ${fmt(Math.min(ab.capacityMbps, ba.capacityMbps), 0)} Mb/s` : 'COUPÉ',
      };
    }

    /* --- Antennes actives Massive MIMO (mimo.js) --- */
    const MIMO = MBV.Mimo;
    /**
     * Antenne active d'une gNodeB ou d'une BTS BLR (props.antenne = identifiant d'une configuration de MIMO.CONFIGS),
     * ou null : antenne passive (propriété absente ou 'passive' : calcul historique). fGHz : bande de la BTS BLR, à
     * laquelle la configuration doit correspondre (sinon message et antenne de secteur). Réglages : inclinaisonElecDeg,
     * inclinaisonMecaDeg, puissanceW (absents : ceux de la configuration ; inclinaison mécanique nulle).
     */
    function antenneActive(n, fGHz, issues, opts = {}) {
      const id = n.props.antenne;
      if (!MIMO || !id || id === 'passive') return null;
      const base = MIMO.CONFIGS.find((c) => c.id === id);
      if (!base) {
        if (issues) issues.push({ level: 'warn', text: `Antenne « ${id} » inconnue : antenne de secteur utilisée.` });
        return null;
      }
      if (fGHz !== undefined && Math.abs(base.fGHz - fGHz) > 1) {
        if (issues) issues.push({ level: 'warn', text: `Antenne active ${base.id} prévue pour ${fmt(base.fGHz, 1)} GHz : elle ne convient pas à la bande ${fmt(fGHz, 1)} GHz de la station ; antenne de secteur utilisée.` });
        return null;
      }
      const p = n.props;
      const o = Object.assign({}, base);
      const te = Number(p.inclinaisonElecDeg);
      if (p.inclinaisonElecDeg !== undefined && p.inclinaisonElecDeg !== '' && Number.isFinite(te)) o.inclinaisonElecDeg = U.clamp(te, -15, 30);
      const pw = Number(p.puissanceW);
      const puissanceW = p.puissanceW !== undefined && p.puissanceW !== '' && Number.isFinite(pw) && pw > 0 ? U.clamp(pw, 0.01, 1000) : base.puissanceW;
      const cfg = MIMO.config(o);
      // MU-MIMO : précodage (ZF par défaut), couches simultanées, contamination des pilotes (cellules voisines L, écart Δ)
      const mu = {
        mode: ['zf', 'mrt', 'aucun'].includes(p.muMimo) ? p.muMimo : 'zf',
        couchesMax: Math.round(U.clamp(num(p.couchesMax, MIMO.couchesDefaut(cfg)), 1, cfg.trxV * cfg.trxH)),
        L: Math.round(U.clamp(num(p.pilotesCellules, 0), 0, 6)),
        deltaDb: U.clamp(num(p.pilotesEcartDb, 10), 0, 40),
      };
      const reglage = { inclinaisonMecaDeg: U.clamp(num(p.inclinaisonMecaDeg, 0), -15, 30) };
      // Pannes matérielles du panneau (réseau réel) : voies éteintes, phases dérivées, support desserré.
      // sansPannes : projet tel que conçu (bilan théorique affiché, prédictions des mesures).
      const e = opts.sansPannes ? {} : hw(n);
      let pannes = false;
      const nPorts = cfg.trxV * cfg.trxH;
      if (e.trxHs && e.trxHs.length) {
        reglage.actifs = Array.from({ length: nPorts }, (_, i) => !e.trxHs.includes(i));
        pannes = true;
      }
      if (e.phasesDeg && e.phasesDeg.length) {
        reglage.phasesDeg = e.phasesDeg.slice(0, nPorts);
        pannes = true;
      }
      if (Number.isFinite(e.tiltErrDeg)) {
        reglage.inclinaisonMecaDeg += e.tiltErrDeg;
        pannes = true;
      }
      return { cfg, puissanceW, mu, reglage, pannes };
    }
    /**
     * Site tri-sectoriel d'une gNodeB à antennes actives : trois panneaux à az, az + 120° et az + 240° (azimuthDeg,
     * 0° par défaut) ; le terminal est servi par le panneau le plus proche : azimut relatif ramené dans [−60°, 60°[.
     */
    const azimutPanneau = (relDeg) => ((((relDeg + 60) % 120) + 120) % 120) - 60;
    /** Nombre d'antennes de réception d'un terminal mobile (5G NR à 3,5 GHz : 4 pour un smartphone). */
    const RX_TERMINAL = { smartphone: 4, smartphoneHpue: 4, vehicle: 2, iot: 1 };
    /** Le projet ajoute-t-il la diffraction due au relief aux cellules 4G / 5G (settings.diffractionCellules) ? */
    const diffractionCellules = () => !!(etat.topo.settings && etat.topo.settings.diffractionCellules === true);
    /** Collines dessinées (relief seulement : ni immeubles ni forêts, déjà dans les modèles statistiques) entre deux points du plan. */
    function collinesEntre(A, B, D) {
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const len2 = dx * dx + dy * dy;
      const out = [];
      if (len2 < 1) return out;
      for (const o of etat.topo.nodes) {
        if (o.type !== 'obstacle' || (o.props.kind || 'hill') !== 'hill') continue;
        const t = ((o.x - A.x) * dx + (o.y - A.y) * dy) / len2;
        if (t <= 0.01 || t >= 0.99) continue;
        const dPerpKm = Math.hypot(o.x - (A.x + t * dx), o.y - (A.y + t * dy)) * kmPerPx();
        const r = num(o.props.widthKm, 2) / 2;
        if (dPerpKm >= r) continue;
        out.push({ dKm: t * D, heightM: num(o.props.heightM, 60), widthKm: Math.max(0.03, 2 * Math.sqrt(r * r - dPerpKm * dPerpKm)), type: 'hill', name: o.name });
      }
      return out;
    }
    const reliefCelluleCache = new Map();
    /**
     * Excès de diffraction dû au relief entre une station de cellule et un point (réglage settings.diffractionCellules) :
     * les modèles statistiques (Okumura-Hata, COST-231, 3GPP TR 38.901) supposent un terrain à peu près plat ; seul
     * l'affaiblissement ajouté par le relief à celui d'une Terre lisse leur est ajouté (immeubles et forêts exclus).
     *  - relief réel (MNT) : L = max(L_Bullington(profil réel) − L_Bullington(Terre lisse équivalente), 0)
     *    (UIT-R P.452-17 § 4.2.1 et 4.2.2, mêmes fonctions que les bonds FH) ;
     *  - relief dessiné : L = max(L(collines) − L(sans colline), 0), arête unique au point critique (UIT-R P.526).
     * c : { geo { lat, lon }, plan { x, y }, solM, hM, dKm }. Rend null si le réglage est inactif, sinon
     * { db, relief ('reel' | 'dessine'), texte, issue? }.
     */
    function reliefCellule(bts, c, fGHz) {
      if (!diffractionCellules()) return null;
      const d = Math.max(c.dKm, 0.05);
      const hb = num(bts.props.cellHeightM, 30);
      const solA = groundOf(bts);
      const ga = geoOf(bts);
      const T = MBV.Terrain;
      const reel = !!(modele.reliefReel && modele.reliefReel() && T && c.geo);
      const cle = [bts.id, solA, hb, fGHz, d, c.solM, c.hM, c.pasKm || 0, reel ? `${ga.lat}|${ga.lon}|${c.geo.lat}|${c.geo.lon}|${T.magasin.version}` : `${c.plan.x}|${c.plan.y}|${anchorOf(bts).x}|${anchorOf(bts).y}|${collinesEntre(anchorOf(bts), c.plan, d).map((o) => `${o.dKm}:${o.heightM}:${o.widthKm}`).join(',')}`].join('|');
      const deja = reliefCelluleCache.get(cle);
      if (deja) return deja;
      let r = null;
      let issue = null;
      if (reel) {
        const n = Math.min(2000, Math.max(c.pasKm ? 20 : 100, Math.ceil(d / Math.max(0.03, c.pasKm || 0))));
        const p = T.magasin.profil(ga, c.geo, n);
        if (!p.manquantes) {
          const xs = p.h.map((_, i) => (d * i) / n);
          const b = RP.deltaBullington(xs, p.h, solA + hb, p.h[n] + c.hM, RP.EARTH_RADIUS_KM * RP.K_FACTOR_DEFAULT, fGHz);
          const db = Math.max(b.reel.L - b.lisse.L, 0);
          r = { db, relief: 'reel', texte: `relief réel (MNT ${p.sources.join(' + ')}) : L_Bullington réel ${fmt(b.reel.L, 1)} dB − Terre lisse ${fmt(b.lisse.L, 1)} dB` };
        } else issue = `Relief réel indisponible au point (case${p.manquantes.length > 1 ? 's' : ''} ${p.manquantes.join(', ')}) : collines dessinées.`;
      }
      if (!r) {
        const obstacles = collinesEntre(anchorOf(bts), c.plan, d);
        const base = { distanceKm: d, fGHz, siteA: { groundM: solA, antennaM: hb }, siteB: { groundM: c.solM, antennaM: c.hM }, samples: 60 };
        let db = 0;
        let texte = 'relief dessiné : aucune colline sur le trajet';
        if (obstacles.length) {
          const avec = RP.buildProfile(Object.assign({ obstacles }, base)).diffractionLossDb;
          const sans = RP.buildProfile(Object.assign({ obstacles: [] }, base)).diffractionLossDb;
          db = Math.max(avec - sans, 0);
          texte = `relief dessiné (${obstacles.map((o) => o.name).join(', ')}) : arête ${fmt(avec, 1)} dB − sans colline ${fmt(sans, 1)} dB`;
        }
        r = { db, relief: 'dessine', texte };
      }
      if (issue) r.issue = issue;
      if (reliefCelluleCache.size > 5000) reliefCelluleCache.clear();
      reliefCelluleCache.set(cle, r);
      return r;
    }
    /** Fréquence descendante (GHz) d'une cellule : bande NR de l'antenne active, sinon bande LTE. */
    function frequenceCellule(bts, aa) {
      if (aa) return MIMO.bandeNrDe(aa.cfg).fGHz;
      const b = D2.getBand(bts.props.cellBand || 'B20');
      return b.dlMHz / 1000;
    }

    /**
     * Cellule terrestre d'une gNodeB vue d'un terminal : antenne passive (4G LTE, D2.terrestrialCell, calcul historique)
     * ou antenne active (5G NR, MIMO.celluleNr). o : { dKm, azDeg, dhM, thresholdDbm, hiddenLossDb, recalage, mediane,
     * recepteur { gainDbi, pertesDb } (antenne de mesure), sansRayon } ; t peut être null si dKm, azDeg et dhM sont donnés.
     * Diffraction due au relief (settings.diffractionCellules) : vers t, ou vers o.cible { geo, plan, solM, hM, dKm } ;
     * o.relief (résultat de reliefCellule, ou null) évite de la recalculer.
     */
    function celluleDe(bts, t, o = {}) {
      const bp = bts.props;
      const tp = t ? d2dTermParams(t, { tech: 'LTE' }) : { terminal: undefined, environment: undefined };
      const dKm = o.dKm !== undefined ? o.dKm : distKm(t, bts);
      const aa = antenneActive(bts, undefined, null, { sansPannes: o.sansPannes });
      // Diffraction due au relief : vers le terminal, ou vers le point donné (o.cible) ; o.relief déjà calculé
      let rel = o.relief !== undefined ? o.relief : null;
      if (o.relief === undefined && diffractionCellules() && (t || o.cible)) {
        const cible = o.cible || { geo: geoOf(t), plan: anchorOf(t), solM: groundOf(t), hM: 1.5, dKm };
        rel = reliefCellule(bts, cible, frequenceCellule(bts, aa));
      }
      if (!aa) {
        const cp = { band: bp.cellBand || 'B20', txDbm: num(bp.cellTxDbm, 46), gainDbi: num(bp.cellGainDbi, 17), hbM: num(bp.cellHeightM, 30), channelMHz: num(bp.cellChannelMHz, 10), terrain: bp.terrain || 'rural', dKm };
        if (t) Object.assign(cp, { terminal: tp.terminal, environment: tp.environment });
        for (const k of ['thresholdDbm', 'recalage', 'mediane', 'recepteur', 'hiddenLossDb']) if (o[k] !== undefined) cp[k] = o[k];
        if (rel) Object.assign(cp, { reliefDb: rel.db, reliefTexte: rel.texte });
        const c = D2.terrestrialCell(cp);
        if (rel) c.relief = rel;
        return c;
      }
      const term = D2.getTerminal(tp.terminal);
      const env = D2.getEnvironment(tp.environment);
      const hBS = num(bp.cellHeightM, 30);
      const terminal = o.recepteur ? { gainDbi: o.recepteur.gainDbi, bodyLossDb: o.recepteur.pertesDb, nfDb: 7, rx: 1 } : { gainDbi: term.gainDbi, bodyLossDb: term.bodyLossDb, nfDb: term.nfDb, rx: RX_TERMINAL[term.id] || 2 };
      const relAz = o.azDeg !== undefined ? o.azDeg : U.angleDiff(bearingDeg(bts, t), num(bp.azimuthDeg, 0));
      const cell = MIMO.celluleNr({
        cfg: aa.cfg,
        reglage: aa.reglage,
        puissanceW: aa.puissanceW,
        canalMHz: num(bp.nrCanalMHz, 0),
        terrain: bp.terrain || 'rural',
        hBS,
        dKm,
        azDeg: azimutPanneau(relAz),
        dhM: o.dhM !== undefined ? o.dhM : groundOf(t) + 1.5 - (groundOf(bts) + hBS),
        terminal,
        envLossDb: o.recepteur ? 0 : env.lossDb,
        thresholdDbm: o.thresholdDbm,
        hiddenLossDb: o.hiddenLossDb,
        recalage: o.recalage,
        mediane: o.mediane,
        sansRayon: o.sansRayon,
        rsrpSeul: o.rsrpSeul,
        reliefDb: rel ? rel.db : undefined,
        reliefTexte: rel ? rel.texte : undefined,
      });
      if (rel) cell.relief = rel;
      // Panneau du site tri-sectoriel qui sert le terminal (0 : azimut, 1 : + 120°, 2 : + 240°)
      cell.panneau = (((Math.round(relAz / 120) % 3) + 3) % 3);
      return cell;
    }

    /**
     * Applique le MU-MIMO du panneau à la cellule 5G d'un terminal : puissance partagée entre les Kg utilisateurs
     * du groupe, gain du faisceau formé (ZF / MRT) au lieu du faisceau du livre de codes, brouillage entre faisceaux
     * (SIR), contamination des pilotes, part du temps du groupe. Sans MU-MIMO : temps partagé entre les K
     * utilisateurs du panneau. Modifie cell (rate, mu, steps).
     */
    /**
     * Périmètre de sécurité (exposition du public et des travailleurs) d'une gNodeB ou d'une BTS BLR, active ou
     * passive, telle que conçue (sans panne). fpr : facteur de puissance réelle (props.facteurPuissance, sinon
     * MIMO.F_PR_DEFAUT pour une antenne active ; 1 = puissance maximale théorique). null pour un autre équipement.
     */
    function expositionDe(n, fprImpose) {
      if (!MIMO || !n || (n.type !== 'gnodeb' && n.type !== 'blrBts')) return null;
      const p = n.props;
      const blr = n.type === 'blrBts';
      const band = blr ? RP.getBlrBand(p.band) : null;
      const aa = antenneActive(n, blr ? band.f : undefined, null, { sansPannes: true });
      const hauteurM = blr ? heightOf(n) : num(p.cellHeightM, 30);
      const fp = Number(p.facteurPuissance);
      const fpr = fprImpose !== undefined ? fprImpose : p.facteurPuissance !== undefined && Number.isFinite(fp) ? U.clamp(fp, 0.05, 1) : undefined;
      if (aa) {
        // BLR : puissance dans le canal (densité spectrale du panneau) ; gNodeB : puissance totale du panneau
        const part = blr ? Math.min(1, num(p.channelMHz, band.channels[0]) / MIMO.bandeNrDe(aa.cfg).defautMHz) : 1;
        return Object.assign(MIMO.exposition({ cfg: aa.cfg, reglage: aa.reglage, puissanceW: aa.puissanceW * part, hauteurM, fpr }), { active: true, nom: n.name });
      }
      if (blr) {
        const sec = num(p.sectorDeg, 90);
        return Object.assign(MIMO.exposition({ passive: { gainDbi: RP.sectorGainDbi(sec), ouvertureHDeg: sec, ouvertureVDeg: 10, inclinaisonDeg: 2 }, puissanceW: Math.pow(10, Math.min(num(p.txPowerDbm, 30), band.txMax) / 10) / 1000, fGHz: band.f, hauteurM, fpr }), { active: false, nom: n.name });
      }
      const b = D2.getBand ? D2.getBand(p.cellBand || 'B20') : null;
      return Object.assign(MIMO.exposition({ passive: { gainDbi: num(p.cellGainDbi, 17), ouvertureHDeg: 65, ouvertureVDeg: 7, inclinaisonDeg: 3 }, puissanceW: Math.pow(10, num(p.cellTxDbm, 46) / 10) / 1000, fGHz: (b ? b.dlMHz : 806) / 1000, hauteurM, fpr }), { active: false, nom: n.name });
    }
    /**
     * Faisceaux formés par les antennes actives vers leurs terminaux en service (dernier calcul, projet tel que
     * conçu : gains et groupes du bilan théorique, jamais ceux d'une panne cachée). Rend [{ station, terminal, lien,
     * azDeg (azimut du plan, 0 = nord), ecartDeg (écart à l'axe du panneau), ouvertureDeg (3 dB, horizontale),
     * distanceKm, gainDbi, groupe (null : un à la fois), groupes, mode, statut, config }].
     */
    function faisceauxActifs() {
      const out = [];
      if (!MIMO) return out;
      for (const l of etat.topo.links) {
        const st = l.state;
        if (!st || !st.up || st.cut) continue;
        let bts;
        let term;
        let ecart;
        let gain;
        let mu;
        if (l.medium === 'blr' && st.mimo) {
          bts = nodeById(l.a);
          term = nodeById(l.b);
          if (bts && bts.type !== 'blrBts') [bts, term] = [term, bts];
          ecart = st.mimo.direction.azDeg;
          mu = st.mimo.mu;
          gain = mu.mode === 'aucun' ? st.mimo.gains.traficDbi : mu.gainDbi;
        } else if (l.medium === 'cell' && st.cell && st.cell.nr && st.bts) {
          const cd = st.cell.design || st.cell;
          bts = st.bts;
          term = st.term;
          ecart = cd.direction.azDeg;
          mu = cd.mu || null;
          gain = mu && mu.mode !== 'aucun' ? mu.gainDbi : cd.gains.traficDbi;
        } else continue;
        if (!bts || !term) continue;
        const band = bts.type === 'blrBts' ? RP.getBlrBand(bts.props.band) : null;
        const aa = antenneActive(bts, band ? band.f : undefined, null, { sansPannes: true });
        if (!aa) continue;
        const unAUn = !mu || mu.mode === 'aucun' || mu.hybride;
        out.push({ station: bts, terminal: term, lien: l, azDeg: bearingDeg(bts, term), ecartDeg: ecart, ouvertureDeg: MIMO.ouvertureHApproxDeg(aa.cfg, ecart), distanceKm: distKm(bts, term), gainDbi: gain, groupe: unAUn ? null : mu.groupe, groupes: mu ? mu.groupes : 1, mode: mu ? mu.mode : 'aucun', statut: st.status, config: aa.cfg.id });
      }
      return out;
    }
    /** SIR entre faisceaux MU-MIMO sous lequel un message est donné (dB). */
    const SIR_MU_MIN_DB = 6;
    function appliquerMuCellule(cell, r, i, aa, noms) {
      const u = r.utilisateurs[i];
      const K = r.utilisateurs.length;
      const c = r.mode === 'aucun' ? 0 : MIMO.contamination(aa.mu.L, aa.mu.deltaDb);
      const st = (niveau, ...a) => Object.assign(U.step(...a), { niveau });
      const rateSu = cell.rate;
      let sinr;
      const steps = [];
      if (r.mode === 'aucun') {
        sinr = cell.snr;
        steps.push(st('licence', 'Partage de la cellule (sans MU-MIMO)', 'D = D_seul / K (un utilisateur à la fois)', `${K} terminal(aux) servi(s) par ce panneau${r.hybride ? ' (antenne hybride : un faisceau analogique à la fois)' : ''}`, 100 / r.groupes, '%', `Chaque terminal a ${fmt(100 / r.groupes, 0)} % du temps.`));
      } else {
        const snrMu = cell.snr - cell.gains.traficDbi + u.gainDbi - 10 * Math.log10(u.kg);
        sinr = MIMO.sinrDb(snrMu, u.sirDb, c);
        steps.push(
          st('licence', `MU-MIMO : ${u.kg} utilisateur(s) servis ensemble (${MIMO.PRECODAGES[u.mode]})`, 'groupes G = ⌈K / couches max⌉ ; puissance par utilisateur = P / K_g', `K = ${K} terminal(aux) sur ce panneau, couches max ${r.couchesMax} → ${r.groupes} groupe(s) ; groupe n° ${u.groupe + 1} : ${u.kg} utilisateur(s)`, -10 * Math.log10(u.kg), 'dB', `Part de puissance de chacun : ${fmt(100 / u.kg, 0)} % ; part du temps du groupe : ${fmt(100 * u.part, 0)} %.`),
          st('master', 'Gain du faisceau formé vers le terminal', u.mode === 'zf' ? 'G = |h_uᵀ w_u|², W = Hᴴ(HHᴴ)⁻¹ (colonnes normalisées)' : 'G = |h_uᵀ w_u|², w_u = h_u* / |h_u|', `gain idéal ${fmt(u.idealDbi, 1)} dBi ; corrélation max avec un autre utilisateur ${fmt(u.corrMax, 2)}`, u.gainDbi, 'dBi', u.mode === 'zf' ? `Perte du forçage à zéro : ${fmt(u.perteDb, 1)} dB (le faisceau s’écarte de l’idéal pour annuler les autres).` : 'Faisceau idéal (estimation du canal par les pilotes SRS, réciprocité TDD).'),
          st('master', 'Rapport signal sur brouillage entre faisceaux (SIR)', 'SIR = |h_uᵀ w_u|² / Σ_(j≠u) |h_uᵀ w_j|²', u.sirDb === null ? 'aucun brouillage (ZF ou utilisateur seul)' : `${u.kg - 1} autre(s) faisceau(x)`, u.sirDb === null ? null : u.sirDb, 'dB'),
          ...(c > 0 ? [st('master', 'Contamination des pilotes', 'c = L · 10^(−2Δ/10) ; SINR ≤ 1 / c', `L = ${aa.mu.L} cellule(s) voisine(s) sur la même séquence, Δ = ${fmt(aa.mu.deltaDb, 1)} dB`, -10 * Math.log10(c), 'dB', 'Plafond du SINR : il ne baisse pas en ajoutant des antennes (terme cohérent, comme le signal).')] : []),
          st('licence', 'SINR du terminal', '1/SINR = 1/SNR + 1/SIR + c', `SNR = ${fmt(snrMu, 1)} dB${u.sirDb === null ? '' : ` ; SIR = ${fmt(u.sirDb, 1)} dB`}${c > 0 ? ` ; c = ${fmt(-10 * Math.log10(c), 1)} dB` : ''}`, sinr, 'dB')
        );
      }
      const rate = MIMO.debitNr(aa.cfg, cell.nRb, sinr, cell.rx, u.part);
      steps.push(st('bac', 'Débit du terminal (cellule partagée)', 'D = couches × efficacité(SINR) × 12·N_RB·SCS × (1 − OH) × part DL × part du temps', rate.cqi ? `${rate.couches} couche(s), CQI ${rate.cqi.cqi} (${rate.cqi.mod}), part du temps ${fmt(100 * u.part, 0)} %` : 'SINR insuffisant', rate.kbps / 1000, 'Mbit/s', `Seul sur la cellule : ${fmt(rateSu.kbps / 1000, 0)} Mbit/s.`));
      cell.rateSeul = rateSu;
      cell.rate = rate;
      cell.mu = { mode: r.mode, hybride: r.hybride, K, groupes: r.groupes, couchesMax: r.couchesMax, groupe: u.groupe, kg: u.kg, gainDbi: u.gainDbi, perteDb: u.perteDb, sirDb: u.sirDb, corrMax: u.corrMax, contaminationDb: c > 0 ? -10 * Math.log10(c) : null, sinrDb: sinr, part: u.part, noms, autres: noms.filter((_, j) => j !== i && r.utilisateurs[j].groupe === u.groupe) };
      cell.steps = cell.steps.concat(steps);
    }

    function computeBlr(link) {
      const na = nodeById(link.a);
      const nb = nodeById(link.b);
      const bts = na.type === 'blrBts' ? na : nb;
      const cpe = bts === na ? nb : na;
      const issues = [];
      const band = RP.getBlrBand(bts.props.band);
      const ch = num(bts.props.channelMHz, band.channels[0]);
      const d = distKm(bts, cpe);
      const brg = bearingDeg(bts, cpe);
      const off = U.angleDiff(brg, num(bts.props.azimuthDeg, 0));
      const sectorDeg = num(bts.props.sectorDeg, 90);
      // Antenne active (Massive MIMO) : faisceau de trafic pointé vers le CPE, à la place du secteur
      const aa = antenneActive(bts, band.f, issues, { sansPannes: true });
      const aaReel = aa ? antenneActive(bts, band.f) : null;
      let offLoss;
      let gBts;
      let mimo = null;
      if (aa) {
        const dirDe = (c) => {
          const dc = Math.max(distKm(bts, c), 0.001);
          return { azDeg: U.angleDiff(bearingDeg(bts, c), num(bts.props.azimuthDeg, 0)), elDeg: MIMO.elevationDeg(dc * 1000, groundOf(c) + heightOf(c) - (groundOf(bts) + heightOf(bts))) };
        };
        const dir = dirDe(cpe);
        const g = MIMO.gainsVers(aa.cfg, dir, aa.reglage);
        offLoss = 0;
        // MU-MIMO : tous les CPE de la station (même ordre que la liste des liaisons), faisceaux formés ensemble
        const cpes = radioLinksOf(bts).filter((l) => l.medium === 'blr').map((l) => nodeById(l.a === bts.id ? l.b : l.a));
        const iCpe = Math.max(0, cpes.findIndex((c) => c.id === cpe.id));
        const mu = MIMO.muMimo({ cfg: aa.cfg, reglage: aa.reglage, directions: cpes.map(dirDe), mode: aa.mu.mode, couchesMax: aa.mu.couchesMax });
        const u = mu.utilisateurs[iCpe];
        gBts = mu.mode === 'aucun' ? g.traficDbi : u.gainDbi;
        // Panneau en panne (caché) : mêmes grandeurs sur le réseau réel, écart passé au bilan comme perte cachée
        let reel = null;
        if (aaReel && aaReel.pannes) {
          const muR = MIMO.muMimo({ cfg: aaReel.cfg, reglage: aaReel.reglage, directions: cpes.map(dirDe), mode: aaReel.mu.mode, couchesMax: aaReel.mu.couchesMax });
          const uR = muR.utilisateurs[iCpe];
          if (mu.mode === 'aucun') {
            const gR = MIMO.gainsVers(aaReel.cfg, dir, aaReel.reglage).traficDbi;
            reel = { dDl: gBts - gR, dUl: gBts - gR, sirDl: null, sirUl: null };
          } else reel = { dDl: u.gainDbi - uR.gainDbi, dUl: u.gainUlDbi - uR.gainUlDbi, sirDl: uR.sirDb, sirUl: uR.sirUlDb };
        }
        mimo = { cfg: aa.cfg, puissanceW: aa.puissanceW, reglage: aa.reglage, direction: dir, gains: g, reel, mu: Object.assign({ mode: mu.mode, hybride: mu.hybride, K: cpes.length, groupes: mu.groupes, couchesMax: mu.couchesMax, noms: cpes.map((c) => c.name) }, u) };
        if (Math.abs(off) > 60) issues.push({ level: 'warn', text: `CPE à ${fmt(off, 0)}° de l’axe du panneau (au-delà de ± 60°) : faisceau de ${fmt(g.traficDbi, 1)} dBi seulement.` });
      } else {
        offLoss = RP.sectorPatternLossDb(off, sectorDeg);
        if (Math.abs(off) > sectorDeg / 2) issues.push({ level: 'warn', text: `CPE hors du secteur de la BTS (écart ${fmt(off, 0)}° pour un secteur de ${sectorDeg}°) : ${fmt(offLoss, 1)} dB de pertes.` });
        gBts = RP.sectorGainDbi(sectorDeg);
      }
      const indoor = cpe.props.install === 'indoor';
      const gCpe = indoor ? 7 : band.cpeGainOutdoor;
      const cpeBw = Math.sqrt((41253 * 0.6) / Math.pow(10, gCpe / 10));
      const cpePoint = RP.pointingLossDb(num(cpe.props.azErrDeg, 0), cpeBw, 25);
      const cpeHidden = hiddenPointDb(num(cpe.props.azErrDeg, 0), num(hw(cpe).azErrDeg, 0), cpeBw, 25);
      const revCpe = revealedIssue(cpe);
      if (revCpe) issues.push(revCpe);
      const wall = indoor ? num(cpe.props.wallLossDb, 12) : 0;
      if (indoor) issues.push({ level: 'info', text: `CPE intérieur : traversée de mur ${fmt(wall, 0)} dB, gain d’antenne réduit (${gCpe} dBi).` });
      const rel = reliefEntre(bts, cpe, d);
      if (rel.issue) issues.push(rel.issue);
      const profile = RP.buildProfile({
        distanceKm: d,
        fGHz: band.f,
        siteA: { groundM: groundOf(bts), antennaM: heightOf(bts) },
        siteB: { groundM: groundOf(cpe), antennaM: heightOf(cpe) },
        obstacles: obstaclesOnPath(bts, cpe),
        relief: rel.relief,
      });
      const common = {
        kind: 'BLR',
        fGHz: band.f,
        distanceKm: d,
        channelMHz: ch,
        rainMmH: rain(),
        polarization: 'V',
        maxModulation: bts.props.maxMod,
        acm: bts.props.acm !== false,
        diffractionLossDb: profile.diffractionLossDb,
        pointingLossDb: offLoss + cpePoint,
        hiddenLossDb: cpeHidden,
        extraLossDb: wall,
        extraLossLabel: 'Traversée de mur (CPE intérieur)',
        lossTxDb: 0.5,
        lossRxDb: 0.5,
        nfDb: band.nf,
      };
      const rcb = recalageBudget(bts, d);
      if (rcb) common.recalage = rcb;
      // Antenne active : la radio est dans le panneau (pas de branchement côté station) ; puissance totale des émetteurs
      // (densité spectrale de la configuration conservée : puissance × B / B_réf, B_réf = 100 MHz à 3,5 GHz, 200 MHz à 26 GHz)
      const bRef = mimo ? MIMO.bandeNrDe(mimo.cfg).defautMHz : 0;
      const partCanal = mimo ? Math.min(1, ch / bRef) : 1;
      const txBts = mimo ? 10 * Math.log10(mimo.puissanceW * 1000 * partCanal) : Math.min(num(bts.props.txPowerDbm, 30), band.txMax);
      // MU-MIMO : puissance partagée entre les K_g CPE du groupe ; brouillage entre faisceaux = niveau reçu − SIR
      const mu = mimo && mimo.mu.mode !== 'aucun' ? mimo.mu : null;
      const txDl = mu ? txBts - 10 * Math.log10(mu.kg) : txBts;
      const pDl = Object.assign({}, common, mimo ? { lossTxDb: 0 } : {}, { txPowerDbm: txDl, gTxDbi: gBts, gRxDbi: gCpe, hiddenLossDb: cpeHidden - recetteDelta(link, bts, cpe, 'dl') });
      const pUl = Object.assign({}, common, mimo ? { lossRxDb: 0 } : {}, { txPowerDbm: Math.min(num(cpe.props.txPowerDbm, 23), 27), gTxDbi: gCpe, gRxDbi: gBts, hiddenLossDb: cpeHidden - recetteDelta(link, cpe, bts, 'ul') });
      let dl = RP.computeLinkBudget(pDl);
      let ul = RP.computeLinkBudget(pUl);
      const brouillage = { libelle: 'Brouillage entre faisceaux MU-MIMO (autres CPE du groupe)', formule: 'I = RSL − SIR (SIR du précodage) ; C/I = RSL − I' };
      if (mu && mu.sirDb !== null) dl = RP.computeLinkBudget(Object.assign(pDl, { interferenceDbm: dl.rsl - mu.sirDb, brouillage }));
      if (mu && mu.sirUlDb !== null) ul = RP.computeLinkBudget(Object.assign(pUl, { interferenceDbm: ul.rsl - mu.sirUlDb, brouillage }));
      // Panne cachée du panneau : perte de gain du faisceau → perte cachée du niveau reçu ; brouillage entre
      // faisceaux supplémentaire (zéros du précodage déplacés) → C/I caché, tel que C/I affiché ⊕ C/I caché = SIR réel
      const reel = mimo && mimo.reel;
      if (reel) {
        const ciCache = (sirD, dG, sirR) => {
          if (sirR === null || sirR === undefined) return null;
          const reste = Math.pow(10, -sirR / 10) - (sirD === null || sirD === undefined ? 0 : Math.pow(10, -(sirD - dG) / 10));
          return reste > 0 ? -10 * Math.log10(reste) : null;
        };
        const fin = (pp, dG, ci) => Object.assign(pp, { hiddenLossDb: pp.hiddenLossDb + dG }, ci === null ? {} : { hiddenCiDb: ci });
        dl = RP.computeLinkBudget(fin(pDl, reel.dDl, ciCache(mu ? mu.sirDb : null, reel.dDl, reel.sirDl)));
        ul = RP.computeLinkBudget(fin(pUl, reel.dUl, ciCache(mu ? mu.sirUlDb : null, reel.dUl, reel.sirUl)));
      }
      if (mu) {
        const pire = [mu.sirDb, mu.sirUlDb].filter((x) => x !== null);
        if (pire.length && Math.min(...pire) < SIR_MU_MIN_DB) issues.push({ level: 'warn', text: `Brouillage entre faisceaux MU-MIMO : SIR ${fmt(Math.min(...pire), 1)} dB (${mu.sirDb !== null && mu.sirDb <= (mu.sirUlDb === null ? Infinity : mu.sirUlDb) ? 'descendant' : 'montant'}) ; CPE trop proches en direction ou loin de l’axe du panneau : essayer le ZF ou moins de couches simultanées.` });
      }
      if (mimo) {
        const k = mimo.cfg;
        const g = mimo.gains;
        const pas = (sens) => [
          Object.assign(U.step(`Antenne active ${k.nTrx}T${k.nTrx}R de la station (${k.ne * k.pol} éléments)`, 'G_axe = GE,max + 10·log(Ne) − pertes', `G_axe = 8 + 10·log(${k.ne}) − ${fmt(k.pertesDb, 1)}`, MIMO.gainAxeDbi(k), 'dBi', sens === 'dl' ? `Puissance totale des émetteurs : ${fmt(mimo.puissanceW, mimo.puissanceW < 10 ? 2 : 0)} W pour ${bRef} MHz, soit ${fmt(txBts, 1)} dBm dans le canal de ${ch} MHz (même densité spectrale) ; radio intégrée au panneau (aucune perte de branchement côté station).` : 'Même panneau en réception (TDD : réciprocité du canal).'), { niveau: 'bac' }),
          Object.assign(U.step('Direction du CPE vue du panneau', 'azimut relatif ; élévation = atan(Δh / d)', `azimut ${fmt(mimo.direction.azDeg, 1)}°`, mimo.direction.elDeg, '°'), { niveau: 'licence' }),
          Object.assign(U.step(`Gain du faisceau ${sens === 'dl' ? 'd’émission' : 'de réception'} vers le CPE`, 'G = faisceau du livre de codes (type I) pointé vers le CPE', `meilleur faisceau parmi ${g.faisceau.total} ; idéal ${fmt(g.idealDbi, 1)} dBi ; faisceau SSB ${fmt(g.ssbDbi, 1)} dBi`, g.traficDbi, 'dBi', `Perte de quantification ${fmt(g.quantifDb, 2)} dB ; le faisceau remplace l’antenne de secteur (ni ouverture ni perte hors secteur).`), { niveau: 'licence' }),
        ];
        const m = mimo.mu;
        const pasMu = (sens) =>
          m.mode === 'aucun'
            ? [Object.assign(U.step('Partage de la station (sans MU-MIMO)', 'un CPE à la fois : part du temps = 1 / K', `${m.K} CPE${m.hybride ? ' (antenne hybride : un faisceau analogique à la fois)' : ''}`, 100 * m.part, '%'), { niveau: 'licence' })]
            : [
                Object.assign(U.step(`MU-MIMO : ${m.kg} CPE servis ensemble (${MIMO.PRECODAGES[m.mode]})`, 'groupes G = ⌈K / couches max⌉', `K = ${m.K} CPE, couches max ${m.couchesMax} → ${m.groupes} groupe(s) ; groupe n° ${m.groupe + 1}`, 100 * m.part, '%', sens === 'dl' ? `Part du temps du groupe ; puissance partagée entre ${m.kg} CPE : − ${fmt(10 * Math.log10(m.kg), 1)} dB chacun.` : 'Part du temps du groupe ; puissances des CPE réglées pour arriver au même niveau.'), { niveau: 'licence' }),
                Object.assign(U.step('Gain du faisceau formé vers le CPE', m.mode === 'zf' ? 'G = |h_uᵀ w_u|², W = Hᴴ(HHᴴ)⁻¹' : 'G = |h_uᵀ w_u|², w_u = h_u* / |h_u|', `gain idéal ${fmt(m.idealDbi, 1)} dBi ; corrélation max ${fmt(m.corrMax, 2)}`, m.gainDbi, 'dBi', m.mode === 'zf' ? `Perte du forçage à zéro : ${fmt(m.perteDb, 1)} dB.` : 'Faisceau idéal (réciprocité TDD).'), { niveau: 'master' }),
                Object.assign(U.step('Rapport signal sur brouillage entre faisceaux (SIR)', sens === 'dl' ? 'SIR = |h_uᵀ w_u|² / Σ_(j≠u) |h_uᵀ w_j|²' : 'SIR = |h_uᵀ w_u|² / Σ_(j≠u) |h_jᵀ w_u|²', (sens === 'dl' ? m.sirDb : m.sirUlDb) === null ? 'aucun brouillage (ZF ou CPE seul)' : `${m.kg - 1} autre(s) faisceau(x) ; brouillage pris comme I dans le bilan`, sens === 'dl' ? m.sirDb : m.sirUlDb, 'dB'), { niveau: 'master' }),
              ];
        dl.steps.unshift(...pas('dl'));
        ul.steps.unshift(...pas('ul'));
        // Étapes MU-MIMO juste après les trois étapes de l'antenne active
        dl.steps.splice(3, 0, ...pasMu('dl'));
        ul.steps.splice(3, 0, ...pasMu('ul'));
      }
      const nCpe = Math.max(1, radioLinksOf(bts).filter((l) => l.medium === 'blr').length);
      // Partage du temps : entre tous les CPE (antenne passive, ou active sans MU-MIMO), sinon entre les groupes
      const part = mimo ? mimo.mu.part : 1 / nCpe;
      const dlCap = dl.capacityMbps * 0.7 * part;
      const ulCap = ul.capacityMbps * 0.3 * part;
      if (profile.verdict === 'blocked') issues.push({ level: 'error', text: `Trajet obstrué : diffraction ${fmt(profile.diffractionLossDb, 1)} dB.` });
      else if (profile.verdict === 'partial') issues.push({ level: 'warn', text: `Fresnel dégagée à ${fmt(profile.minRatio * 100, 0)} % seulement.` });
      let status = worst(dl.status, ul.status);
      const broken = [bts, cpe].filter(failed);
      if (broken.length) {
        status = 'down';
        issues.push({ level: 'error', text: 'Équipement en panne : ' + broken.map((b) => b.name).join(', ') + '.' });
      }
      if (deadHw(cpe) && !failed(cpe)) {
        status = 'down';
        if (isHidden(cpe)) issues.push({ level: 'error', text: 'Terminal non enregistré sur la station de base : aucun signal reçu de l’abonné.' });
      }
      const up = status !== 'down';
      const btsIsA = link.a === bts.id;
      return {
        kind: 'blr',
        up,
        status,
        capacityMbps: up ? Math.min(dlCap, ulCap) : 0,
        capacityDir: { ab: up ? (btsIsA ? dlCap : ulCap) : 0, ba: up ? (btsIsA ? ulCap : dlCap) : 0 },
        latencyMs: 2 + d / C_KM_MS,
        distanceKm: d,
        band,
        fGHz: band.f,
        channelMHz: ch,
        budgets: { dl, ul },
        dlCap,
        ulCap,
        nCpe,
        bts,
        cpe,
        offAxisDeg: off,
        offLoss,
        gains: { gBts, gCpe },
        ...(mimo ? { mimo } : {}),
        profile,
        issues,
        label: up ? `↓${(dl.activeModulation || {}).id || '—'} ${fmt(dlCap, 1)} · ↑${fmt(ulCap, 1)} Mb/s` : 'COUPÉ',
      };
    }


    /* --- Recette réaliste : écarts de terrain reproductibles (graine) --- */
    function recetteCfg() {
      return etat.topo.settings.recette || null;
    }
    const recetteOn = () => !!(recetteCfg() && recetteCfg().actif);
    function hash32(str) {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    }
    /** Tirage reproductible dans [a, b] pour une clé (graine de la recette). */
    function recU(key, a, b) {
      let t = (hash32(String(recetteCfg().seed) + '|' + key) + 0x6d2b79f5) >>> 0;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return a + (b - a) * u;
    }
    /**
     * Écart réel − calcul (dB, > 0 = mieux que le calcul) d'une liaison FH ou BLR, de l'émetteur tx vers le récepteur rx :
     * tolérance de puissance d'émission, gains réels des antennes, pertes de branchement, propagation par ciel clair.
     * Borné à ± RECETTE_ECART_MAX : une liaison sans défaut reste conforme avec la tolérance par défaut.
     */
    function recetteDelta(link, txNode, rxNode, dir) {
      if (!recetteOn() || !txNode || !rxNode) return 0;
      const g = (n) => recU('g' + n.id, -0.6, 0.3);
      const br = (n) => recU('b' + n.id, -0.2, 0.7);
      const e = recU('tx' + txNode.id, -1, 1) + g(txNode) + g(rxNode) - br(txNode) - br(rxNode) + recU('air' + link.id + dir, -0.5, 0.5);
      return U.clamp(e, -RECETTE_ECART_MAX, RECETTE_ECART_MAX);
    }
    /** Écarts réels d'une station VSAT (montant : BUC et antenne ; descendant : LNB et antenne). */
    function recetteVsat(ant, buc, lnb) {
      if (!recetteOn() || !ant) return { up: 0, down: 0 };
      const g = recU('g' + ant.id, -0.6, 0.3);
      return { up: g + (buc ? recU('buc' + buc.id, -1, 0.5) : 0), down: g + (lnb ? recU('lnb' + lnb.id, -0.8, 0.4) : 0) };
    }
    function linkName(l) {
      if (l.props && l.props.name) return l.props.name;
      const a = nodeById(l.a);
      const b = nodeById(l.b);
      const an = a ? (siteOf(a) ? siteOf(a).name : a.name) : '?';
      const bn = b ? (siteOf(b) ? siteOf(b).name : b.name) : '?';
      const prefix = { fh: 'FH', blr: 'BLR', vsat: 'VSAT', d2d: 'D2D', feeder: 'Feeder', cell: '4G' }[l.medium] || '';
      return (prefix ? prefix + ' ' : '') + an + ' ↔ ' + bn;
    }

    /* --- Satellite (VSAT) et Direct-to-Device --- */
    /** Événement signalé à l'appelant (journal de l'interface) ; sans effet sous Node par défaut. */
    const evenement = (ev) => etat.evenement && etat.evenement(ev);
    /** Chaîne d'une station VSAT distante : antenne → BUC/LNB → modem. */
    function vsatChain(ant) {
      const coax = neighbors(ant, ['coax']).map((x) => x.node);
      const buc = coax.find((x) => x.type === 'buc') || null;
      const lnb = coax.find((x) => x.type === 'lnb') || null;
      let modem = null;
      for (const c of [buc, lnb]) {
        if (!c) continue;
        const m = neighborOfType(c, 'vsatModem', ['coax']);
        if (m) {
          modem = m;
          break;
        }
      }
      return { ant, buc, lnb, modem };
    }

    function satGeometryFor(sat) {
      return { orbit: sat.props.orbit || 'GEO', band: sat.props.band || 'Ku', lon: num(sat.props.lonDeg, 7), el: num(sat.props.elevationDeg, 60) };
    }

    /** Calcule toutes les liaisons VSAT d'un satellite (distants + hub). */
    function computeSatellite(sat, states) {
      const links = radioLinksOf(sat).filter((l) => l.medium === 'vsat');
      const remoteLinks = links.filter((l) => nodeById(l.a === sat.id ? l.b : l.a).type === 'vsatAntenna');
      const hubLinks = links.filter((l) => nodeById(l.a === sat.id ? l.b : l.a).type === 'hub');
      const g = satGeometryFor(sat);
      const orbit = SP.getOrbit(g.orbit);
      // Constellation défilante : élévation du satellite servant à l'instant de simulation
      let cstate = null;
      if (orbit.id !== 'GEO' && sat.props.motion === 'moving') {
        cstate = constellationOf(sat, etat.t);
        trackServing(sat, cstate);
        if (cstate.serving) g.el = cstate.serving.el;
      } else {
        delete etat.suivi.vis[sat.id];
        delete etat.suivi.track[sat.id];
      }
      if (cstate && !cstate.serving) {
        const gap = [{ level: 'error', text: `Aucun satellite visible au-dessus de ${fmt(cstate.minEl, 0)}° : trou de couverture (${cstate.satsPerPlane} satellites par plan, un passage toutes les ${fmt(cstate.spacingMin, 1)} min pour ${fmt(cstate.passDurationMin, 1)} min de visibilité).` }];
        for (const l of links) states.set(l.id, downState('vsat', gap, { sat, constellation: cstate }));
        return;
      }
      const hubLink = hubLinks[0];
      const hub = hubLink ? nodeById(hubLink.a === sat.id ? hubLink.b : hubLink.a) : null;
      const results = [];
      for (const hl of hubLinks.slice(1)) {
        states.set(hl.id, downState('vsat', [{ level: 'warn', text: 'Un seul Hub par satellite est simulé : ce Hub supplémentaire est ignoré.' }]));
      }
      for (const rl of remoteLinks) {
        const ant = nodeById(rl.a === sat.id ? rl.b : rl.a);
        const chain = vsatChain(ant);
        const issues = [];
        if (!hub) {
          states.set(rl.id, downState('vsat', [{ level: 'error', text: 'Aucun Hub / Téléport n’est relié à ce satellite : pas de passerelle vers le réseau.' }], { chain }));
          continue;
        }
        if (!chain.buc) issues.push({ level: 'error', text: 'Pas de BUC raccordé à l’antenne VSAT : la station ne peut pas émettre (voie retour coupée).' });
        if (!chain.lnb) issues.push({ level: 'error', text: 'Pas de LNB raccordé à l’antenne VSAT : la station ne peut pas recevoir (voie aller coupée).' });
        if (!chain.modem) issues.push({ level: 'warn', text: 'Pas de modem satellite IP raccordé au BUC/LNB : aucune sortie Ethernet.' });
        const geoR = geoOf(ant);
        const geoH = geoOf(hub);
        // Pointage : idéal calculé vs valeurs réglées par l'élève
        let azErr = 0;
        let elErr = 0;
        let skewErr = 0;
        let ideal = null;
        if (orbit.id === 'GEO') {
          ideal = SP.geoLookAngles(geoR.lat, geoR.lon, g.lon);
          if (ant.props.autoPoint === false) {
            azErr = U.angleDiff(num(ant.props.azimuthDeg, 0), ideal.azimuth);
            elErr = num(ant.props.elevationDeg, 0) - ideal.elevation;
            skewErr = num(ant.props.skewDeg, 0) - ideal.skew;
          }
        }
        const modemP = chain.modem ? chain.modem.props : CATALOG.vsatModem.defaults;
        // Pannes cachées : dépointage de la parabole, LNB dégradé (pertes appliquées sans être détaillées)
        let hidUp = 0;
        let hidDown = 0;
        const hAnt = hw(ant);
        if (ideal && (hAnt.azErrDeg || hAnt.elErrDeg)) {
          const bandX = SP.getBand(g.band);
          const dish = num(ant.props.dishM, 1.8);
          const vis = SP.pointingErrorDeg(azErr, elErr, ideal.elevation);
          const tot = SP.pointingErrorDeg(azErr + num(hAnt.azErrDeg, 0), elErr + num(hAnt.elErrDeg, 0), ideal.elevation);
          const bu = RP.dishBeamwidthDeg(dish, bandX.upGHz);
          const bd = RP.dishBeamwidthDeg(dish, bandX.downGHz);
          hidUp += RP.pointingLossDb(tot, bu, 40) - RP.pointingLossDb(vis, bu, 40);
          hidDown += RP.pointingLossDb(tot, bd, 40) - RP.pointingLossDb(vis, bd, 40);
        }
        if (chain.lnb && hw(chain.lnb).nfAddDb) {
          const nf = num(chain.lnb.props.nfDb, 0.8);
          const t0 = 60;
          hidDown += 10 * Math.log10((t0 + SP.lnbNoiseTempK(nf + hw(chain.lnb).nfAddDb)) / (t0 + SP.lnbNoiseTempK(nf)));
        }
        const rcv = recetteVsat(ant, chain.buc, chain.lnb);
        const hidUp0 = hidUp;
        const hidDown0 = hidDown;
        // Modèles UIT : climat de chaque station (cartes numériques) pour la P.618-14
        const csR = modelesUit() ? climatStation(geoR.lat, geoR.lon, groundOf(ant) / 1000) : null;
        const csH = modelesUit() ? climatStation(geoH.lat, geoH.lon, groundOf(hub) / 1000) : null;
        const satArgs = (hidUp, hidDown) => ({
          uit: csR ? { remote: csR.cl, hub: csH.cl, tauDeg: SP.getBand(g.band).polarization === 'circulaire' ? 45 : 0 } : undefined,
          orbit: orbit.id,
          band: g.band,
          satLonDeg: g.lon,
          outputBackoffDb: num(sat.props.outputBackoffDb, 1),
          acm: modemP.acm !== false,
          remote: {
            lat: geoR.lat,
            lon: geoR.lon,
            altKm: groundOf(ant) / 1000,
            elevationDeg: g.el,
            dishM: num(ant.props.dishM, 1.8),
            bucW: chain.buc ? num(chain.buc.props.powerW, 4) : 2,
            lnbNfDb: chain.lnb ? num(chain.lnb.props.nfDb, 0.8) : 0.8,
            rainMmH: rain(),
            azErrDeg: azErr,
            elErrDeg: elErr,
            skewErrDeg: skewErr,
            hiddenLossUpDb: hidUp,
            hiddenLossDownDb: hidDown,
          },
          hub: {
            lat: geoH.lat,
            lon: geoH.lon,
            altKm: groundOf(hub) / 1000,
            elevationDeg: g.el,
            dishM: num(hub.props.dishM, 7.3),
            hpaW: num(hub.props.hpaW, 200),
            lnbNfDb: num(hub.props.lnbNfDb, 0.6),
            rainMmH: hub.props.localRain ? rain() : 0,
          },
          forward: { symbolRateMsps: num(hub.props.fwdSymbolRate, 30), maxModcod: hub.props.fwdMaxModcod },
          ret: { symbolRateMsps: num(modemP.retSymbolRate, 2), maxModcod: modemP.retMaxModcod },
        });
        const res = SP.computeSatLink(satArgs(hidUp0 - rcv.up, hidDown0 - rcv.down));
        const resCalc = hidUp0 || hidDown0 || rcv.up || rcv.down ? SP.computeSatLink(satArgs(0, 0)) : res;
        if (cstate) {
          const fd = SP.dopplerKHz(SP.getBand(g.band).downGHz, cstate.serving.rangeRateKmS);
          const fu = SP.dopplerKHz(SP.getBand(g.band).upGHz, cstate.serving.rangeRateKmS);
          res.remoteGeometry.steps = res.remoteGeometry.steps.concat([
            U.step(
              `Satellite servant n° ${cstate.serving.index} sur ${cstate.satsPerPlane}`,
              'le terminal suit le satellite visible le plus haut (handover au croisement)',
              `T+${clockTxt(etat.t)} · ${cstate.visibleCount} satellite(s) visible(s) au-dessus de ${fmt(cstate.minEl, 0)}°`,
              cstate.serving.el,
              '°'
            ),
            U.step('Vitesse radiale (rapprochement < 0, éloignement > 0)', 'v_r = d(distance)/dt', `distance ${fmt(cstate.serving.slantKm, 0)} km`, cstate.serving.rangeRateKmS, 'km/s'),
            U.step('Décalage Doppler descendant', 'Δf = −f·v_r / c', `f = ${fmt(SP.getBand(g.band).downGHz, 2)} GHz`, fd, 'kHz', 'Le modem doit compenser ce décalage en permanence (il change de signe au passage du satellite).'),
            U.step('Décalage Doppler montant', 'Δf = −f·v_r / c', `f = ${fmt(SP.getBand(g.band).upGHz, 2)} GHz`, fu, 'kHz'),
          ]);
          issues.unshift({ level: 'info', text: `Satellite n° ${cstate.serving.index} : élévation ${fmt(cstate.serving.el, 1)}°, distance ${fmt(cstate.serving.slantKm, 0)} km, Doppler ${fmt(fd, 0)} kHz.` });
          const hist = satHist(sat);
          hist.rttMin = Math.min(hist.rttMin, res.latency.rttMs);
          hist.rttMax = Math.max(hist.rttMax, res.latency.rttMs);
          hist.elMin = Math.min(hist.elMin, cstate.serving.el);
          hist.elMax = Math.max(hist.elMax, cstate.serving.el);
          hist.dopplerMaxKHz = Math.max(hist.dopplerMaxKHz, Math.abs(fd));
        }
        let fwdUp = res.forward.status !== 'down' && !!chain.lnb;
        let retUp = res.ret.status !== 'down' && !!chain.buc;
        const broken = [sat, hub, ant, chain.buc, chain.lnb, chain.modem].filter(failed);
        if (broken.length) {
          issues.push({ level: 'error', text: 'Équipement en panne : ' + broken.map((b) => b.name).join(', ') + '.' });
          fwdUp = false;
          retUp = false;
        }
        const coaxOf = (c) => (c ? neighbors(c, ['coax']).map((x) => x.link) : []);
        const deadPath = (c) => !!c && ((deadHw(c) && !failed(c)) || coaxOf(c).some(cableCut));
        const hidOf = (c) => !!c && (isHidden(c) || coaxOf(c).some((l) => cableCut(l) && isHidden(l)));
        for (const o of [ant, chain.buc, chain.lnb, chain.modem].filter(Boolean).concat(coaxOf(chain.buc), coaxOf(chain.lnb))) {
          const iss = revealedIssue(o);
          if (iss && !issues.some((x) => x.text === iss.text)) issues.push(iss);
        }
        if (deadPath(chain.modem)) {
          fwdUp = false;
          retUp = false;
          if (hidOf(chain.modem)) issues.push({ level: 'error', text: 'Station distante muette : modem satellite sans voyant, aucune communication.' });
        }
        if (deadPath(chain.buc)) {
          retUp = false;
          if (hidOf(chain.buc)) issues.push({ level: 'error', text: 'Voie retour coupée : le Hub ne reçoit aucune porteuse de cette station.' });
        }
        if (deadPath(chain.lnb)) {
          fwdUp = false;
          if (hidOf(chain.lnb)) issues.push({ level: 'error', text: 'Voie aller coupée : le modem n’accroche pas la porteuse du satellite (alarme « Rx unlock »).' });
        }
        if (hidUp + hidDown > 0.5 && (isHidden(ant) || isHidden(chain.lnb))) {
          issues.push({ level: 'warn', text: `Niveau reçu inférieur au calcul (${fmt(hidUp, 1)} dB en montant, ${fmt(hidDown, 1)} dB en descendant) : une anomalie est à localiser.` });
        }
        if (!res.remoteGeometry.visible) issues.push({ level: 'error', text: `Satellite sous l’élévation minimale (${fmt(res.remoteGeometry.elevation, 1)}°).` });
        if (res.pointing.errorDeg > 0.05) issues.push({ level: res.pointing.lossUpDb > 3 ? 'error' : 'warn', text: `Erreur de pointage ${fmt(res.pointing.errorDeg, 2)}° : −${fmt(res.pointing.lossUpDb, 1)} dB (montant), −${fmt(res.pointing.lossDownDb, 1)} dB (descendant).` });
        if (res.pointing.skewLossDb > 0.3) issues.push({ level: 'warn', text: `Skew mal réglé : ${fmt(res.pointing.skewLossDb, 1)} dB de pertes de polarisation.` });
        if (csR) {
          const manq = [...new Set(csR.manquantes.concat(csH.manquantes))];
          const SECOURS = { 'R0,01 (P.837)': 'pluie du climat choisi', 'hauteur de pluie (P.839)': 'hR = 5 km', 'Nwet (P.453)': 'sans scintillation', 'vapeur d’eau (P.836)': 'ρ = 7,5 g/m³', 'température (P.1510)': 'T de la P.835', 'nuages (P.840)': 'sans nuages' };
          if (manq.length) issues.push({ level: 'warn', text: `Modèles UIT : carte${manq.length > 1 ? 's' : ''} absente${manq.length > 1 ? 's' : ''} pour ${manq.join(', ')} aux stations ; ${manq.map((m) => SECOURS[m]).join(', ')}. Importez les cartes (réglages du projet → Gérer les cartes UIT…).` });
          const obj = climate().objective;
          for (const [d, nom] of [
            [res.forward.dispoUit, 'aller'],
            [res.ret.dispoUit, 'retour'],
          ])
            if (d) issues.push({ level: d.dispo >= obj ? 'info' : 'warn', text: `Disponibilité UIT-R P.618-14 (${nom}) : ${fmt(d.dispo, 4)} % (objectif ${fmt(obj, 3)} %).` });
        }
        let status = 'optimal';
        if (!fwdUp || !retUp) status = 'down';
        else status = worst(res.forward.status, res.ret.status);
        const up = status !== 'down';
        const fwdCap = fwdUp ? res.forward.throughputMbps : 0;
        const retCap = retUp ? res.ret.throughputMbps : 0;
        const antIsA = rl.a === ant.id;
        const st = {
          kind: 'vsat',
          role: 'remote',
          up,
          status,
          capacityMbps: up ? Math.min(fwdCap, retCap) : 0,
          capacityDir: { ab: up ? (antIsA ? retCap : fwdCap) : 0, ba: up ? (antIsA ? fwdCap : retCap) : 0 },
          latencyMs: res.remoteGeometry.slantRangeKm / C_KM_MS,
          sat,
          hub,
          chain,
          constellation: cstate,
          measure: { fwdEsn0: res.forward.esn0, fwdEsn0Calc: resCalc.forward.esn0 },
          geo: geoR,
          ideal,
          errors: { azErr, elErr, skewErr },
          result: res,
          fwdCap,
          retCap,
          issues,
          label: up
            ? `${g.band} ${orbit.id} · ↓${res.forward.modcod ? res.forward.modcod.id : '—'} · ↑${res.ret.modcod ? res.ret.modcod.id : '—'} · RTT ${fmt(res.latency.rttMs, 0)} ms`
            : 'COUPÉ',
        };
        states.set(rl.id, st);
        results.push(st);
      }
      if (hubLink) {
        const issues = [];
        const geoH = geoOf(hub);
        let visible = true;
        let slant;
        if (orbit.id === 'GEO') {
          const la = SP.geoLookAngles(geoH.lat, geoH.lon, g.lon);
          visible = la.visible;
          slant = la.slantRangeKm;
        } else slant = SP.slantRangeFromElevationKm(orbit.altitudeKm, g.el);
        if (!visible) issues.push({ level: 'error', text: 'Le Hub ne voit pas le satellite (élévation trop faible).' });
        const ups = results.filter((r) => r.up);
        let status;
        if (!visible || failed(hub) || failed(sat)) status = 'down';
        else if (!results.length) status = 'optimal';
        else if (!ups.length) status = 'down';
        else status = results.every((r) => r.status === 'optimal') ? 'optimal' : 'degraded';
        const fwd = Math.max(0, ...ups.map((r) => r.fwdCap));
        const ret = ups.reduce((s, r) => s + r.retCap, 0);
        const hubIsA = hubLink.a === hub.id;
        const up = status !== 'down';
        states.set(hubLink.id, {
          kind: 'vsat',
          role: 'hub',
          up,
          status,
          capacityMbps: up ? Math.max(fwd, ret, results.length ? 0 : 100) : 0,
          capacityDir: { ab: up ? (hubIsA ? fwd || 100 : ret || 100) : 0, ba: up ? (hubIsA ? ret || 100 : fwd || 100) : 0 },
          latencyMs: slant / C_KM_MS + orbit.processingMs / 2,
          sat,
          hub,
          remotes: results,
          issues,
          label: `${g.band} ${orbit.id} · Hub · ${results.length} station(s)`,
        });
      }
    }

    /* --- Constellations défilantes --- */
    function constellationOf(sat, t) {
      return SP.constellationState(sat.props.orbit, t, { satsPerPlane: num(sat.props.satsPerPlane, 24), maxElevationDeg: num(sat.props.passMaxElevDeg, 75) });
    }
    function satHist(sat) {
      return (etat.suivi.hist[sat.id] = etat.suivi.hist[sat.id] || { handovers: 0, gaps: 0, rttMin: Infinity, rttMax: -Infinity, elMin: Infinity, elMax: -Infinity, dopplerMaxKHz: 0 });
    }
    /** Détecte les handovers et les trous de couverture (événements + compteurs). */
    function trackServing(sat, cs) {
      const cur = cs.serving ? cs.serving.index : 0;
      const prev = etat.suivi.track[sat.id];
      const hist = satHist(sat);
      if (prev !== undefined && prev !== cur) {
        if (cur === 0) {
          hist.gaps++;
          evenement({ type: 'coverageGap', niveau: 'error', texte: `⛔ ${sat.name} : trou de couverture à T+${clockTxt(etat.t)} (aucun satellite au-dessus de ${fmt(cs.minEl, 0)}°).` });
        } else if (prev === 0) {
          evenement({ type: 'retablissement', niveau: 'ok', texte: `✔ ${sat.name} : couverture rétablie par le satellite n° ${cur} à T+${clockTxt(etat.t)}.` });
        } else {
          hist.handovers++;
          evenement({ type: 'handover', niveau: 'warn', texte: `↷ ${sat.name} : handover du satellite n° ${prev} vers le n° ${cur} à T+${clockTxt(etat.t)} (coupure de quelques dizaines de ms).` });
        }
      }
      etat.suivi.track[sat.id] = cur;
      // Position visuelle : le satellite servant traverse la bande orbitale de droite à gauche
      etat.suivi.vis[sat.id] = cs.serving ? U.clamp(-cs.serving.alongDeg / Math.max(cs.halfVisibleDeg, 0.5), -1.3, 1.3) * 170 : 0;
    }
    function clockTxt(t) {
      const s = Math.max(0, Math.floor(t));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s % 60).padStart(2, '0');
    }
    /* --- Direct-to-Device (NTN) : terminaux mobiles, satellites D2D, cellules terrestres --- */
    const isD2dTerm = (n) => !!n && D2D_TERMINALS.includes(n.type);
    const d2dProfileOf = (sat) => D2.getProfile(sat.props.profile);
    /** Satellites par plan orbital par défaut : continu (D2C), clairsemé (grandes antennes, IoT LEO). */
    const d2dDefaultSats = (prof) => (prof.id === 'D2C_LTE' ? 28 : prof.id === 'D2D_BB' ? 2 : 1);
    function d2dConstellation(sat, t) {
      const prof = d2dProfileOf(sat);
      return SP.constellationState('LEO', t, {
        altitudeKm: prof.altitudeKm,
        satsPerPlane: num(sat.props.satsPerPlane, 0) || d2dDefaultSats(prof),
        maxElevationDeg: num(sat.props.passMaxElevDeg, 80),
        minElevationDeg: prof.minElevationDeg,
      });
    }
    const d2dMoving = (sat) => sat.props.motion === 'moving' && d2dProfileOf(sat).orbit !== 'GEO';
    /** Paramètres radio d'un terminal pour le moteur D2D. */
    function d2dTermParams(t, prof) {
      const p = t.props;
      const tech = prof.tech === 'NB-IoT' ? 'NB-IoT' : t.type === 'iotDevice' ? 'LTE-M' : prof.tech;
      const base = { tech, los: p.los !== false, beamPos: U.clamp(num(p.beamPos, 0.5), 0, 1.5) };
      if (t.type === 'iotDevice') return Object.assign(base, { terminal: 'iot', environment: p.environment || 'exterieur', ulTonesKHz: num(p.ulTonesKHz, 3.75), ulRb: 1, ephemerisAgeS: num(p.ephemerisAgeS, 60) });
      if (t.type === 'vehicle') return Object.assign(base, p.antenna === 'interieur' ? { terminal: 'smartphone', environment: 'vehicule' } : { terminal: 'vehicle', environment: 'exterieur' }, { ulRb: num(p.ulRb, 0) || 1 });
      return Object.assign(base, { terminal: p.terminal || 'smartphone', environment: p.environment || 'exterieur', ulRb: num(p.ulRb, 0) || 1 });
    }
    /** Le terminal possède-t-il une puce NTN 3GPP (Rel-17) ? */
    const ntnChip = (t) => (t.props.ntnChip !== undefined ? !!t.props.ntnChip : t.type === 'iotDevice');
    /** Parcours des liens en service (hors accès radio des terminaux) depuis un équipement. */
    function reachUp(start, accept) {
      const seen = new Set([start.id]);
      const queue = [start];
      while (queue.length) {
        const u = queue.shift();
        for (const l of etat.topo.links) {
          if (l.medium === 'd2d' || l.medium === 'cell' || l.medium === 'mount') continue;
          if (l.a !== u.id && l.b !== u.id) continue;
          if (!l.state || !l.state.up) continue;
          const o = nodeById(l.a === u.id ? l.b : l.a);
          if (!o || seen.has(o.id) || isDead(o)) continue;
          if (accept(o)) return o;
          seen.add(o.id);
          queue.push(o);
        }
      }
      return null;
    }
    /** Cœur mobile joignable (EPC / 5GC) ; à défaut d'un cœur dans le projet, un routeur ou Internet. */
    function coreFrom(n) {
      const hasCore = etat.topo.nodes.some((x) => x.type === 'mobileCore');
      return reachUp(n, (o) => (hasCore ? o.type === 'mobileCore' : ['router', 'internet', 'server'].includes(o.type)));
    }
    function d2dCut(l, st) {
      if (!(l.props && l.props.cut)) return st;
      const c = Object.assign({}, st, { up: false, status: 'down', standby: false, capacityMbps: 0, capacityDir: { ab: 0, ba: 0 }, cut: true, label: 'COUPÉ' });
      c.issues = [{ level: 'error', text: 'Lien coupé manuellement (mode Diagnostic).' }].concat(st.issues || []);
      return c;
    }
    /** Capacité orientée d'un lien terminal ↔ réseau : ab = de l.a vers l.b. */
    const dirCap = (l, term, upMbps, downMbps) => (l.a === term.id ? { ab: upMbps, ba: downMbps } : { ab: downMbps, ba: upMbps });

    /** Liaisons de connexion (feeder) satellite D2D ↔ station sol. */
    function computeFeeders() {
      for (const l of etat.topo.links.filter((x) => x.medium === 'feeder')) {
        const sat = [nodeById(l.a), nodeById(l.b)].find((n) => n && n.type === 'd2dSat');
        const gw = [nodeById(l.a), nodeById(l.b)].find((n) => n && n.type === 'ntnGateway');
        if (!sat || !gw) {
          l.state = downState('feeder', [{ level: 'error', text: 'Liaison de connexion incomplète.' }]);
          continue;
        }
        const prof = d2dProfileOf(sat);
        const fb = SP.getBand(prof.feederBand || 'Ka');
        const elev = prof.gatewayElevationDeg || 40;
        const r = gw.props.localRain ? rain() : 0;
        const ar = SP.slantRainAttenuation(fb.downGHz, r, elev, num(gw.props.groundM, 300) / 1000, fb.polarization);
        const gwLoss = hw(gw).extraLossDb || 0; // panne cachée : jamais nommée
        const cn = (prof.feederCnDb || 22) - ar.total - gwLoss;
        const slant = prof.orbit === 'GEO' ? SP.slantRangeFromElevationKm(prof.altitudeKm, elev) : SP.slantRangeFromElevationKm(prof.altitudeKm, elev);
        const issues = [];
        let st;
        const rainTxt = r > 0 ? ` (pluie ${fmt(r, 0)} mm/h sur la station sol, −${fmt(ar.total, 1)} dB en bande ${fb.id})` : '';
        if (isDead(sat) || isDead(gw)) {
          const shown = [sat, gw].filter((x) => failed(x)).map((x) => x.name);
          const rev = [sat, gw].map(revealedIssue).find(Boolean);
          st = downState('feeder', [rev || { level: 'error', text: shown.length ? 'Équipement hors service : ' + shown.join(', ') + '.' : 'Liaison de connexion : aucun signal reçu de la station sol.' }], { cnDb: cn, rainDb: ar.total, sat, gw, label: 'COUPÉ' });
        } else if (cn < 3) st = downState('feeder', [{ level: 'error', text: `Liaison de connexion coupée : C/N ${fmt(cn, 1)} dB${rainTxt}.` }], { cnDb: cn, rainDb: ar.total, sat, gw, label: 'COUPÉ' });
        else {
          if (cn < 10) issues.push({ level: 'warn', text: `Liaison de connexion dégradée : C/N ${fmt(cn, 1)} dB${rainTxt}${prof.payload === 'transparent' ? ' ; tous les terminaux du satellite en souffrent (charge utile transparente).' : ' ; le débit vers le cœur baisse.'}` });
          st = { kind: 'feeder', up: true, status: cn < 10 ? 'degraded' : 'optimal', capacityMbps: cn < 10 ? 200 : 1000, latencyMs: slant / C_KM_MS, cnDb: cn, rainDb: ar.total, band: fb, sat, gw, issues, label: `Feeder ${fb.id} · C/N ${fmt(cn, 1)} dB` };
        }
        l.state = d2dCut(l, st);
      }
    }

    /** Géométrie commune d'un satellite D2D à l'instant de simulation (LEO figé ou défilant). */
    function d2dSatGeometry(sat) {
      const prof = d2dProfileOf(sat);
      if (prof.orbit === 'GEO') return { prof, el: null, moving: false };
      if (!d2dMoving(sat)) return { prof, el: U.clamp(num(sat.props.elevationDeg, 50), 0, 90), moving: false };
      const cs = d2dConstellation(sat, etat.t);
      trackServing(sat, cs);
      return { prof, el: cs.serving ? cs.serving.el : 0, moving: true, cs };
    }

    /** Bilan satellite d'un terminal relié à un satellite D2D (sans arbitrage d'accès). */
    function d2dBudget(t, sat, g) {
      const prof = g.prof;
      const tp = d2dTermParams(t, prof);
      const sp = sat.props;
      // Diversité de stations sol : le satellite descend vers une station sol dont le feeder est en service
      const feeders = etat.topo.links.filter((l) => l.medium === 'feeder' && (l.a === sat.id || l.b === sat.id));
      const gwLink = feeders.find((l) => l.state && l.state.up && coreFrom(nodeById(l.a === sat.id ? l.b : l.a))) || feeders.find((l) => l.state && l.state.up) || feeders[0] || null;
      const gw = gwLink ? nodeById(gwLink.a === sat.id ? gwLink.b : gwLink.a) : null;
      const geo = geoOf(t);
      const p = Object.assign({}, tp, {
        profile: prof.id,
        band: sp.band || prof.band,
        channelMHz: num(sp.channelMHz, 0) || prof.channelMHz,
        beamPowerW: num(sp.beamPowerW, 0) || prof.beamPowerW,
        reuse: num(sp.reuse, 0) || prof.reuse,
        elevationDeg: g.el,
        latDeg: geo.lat,
        lonDeg: geo.lon,
        gatewayRainMmH: gw && gw.props.localRain ? rain() : 0,
      });
      if (prof.precomp === 'gnss') p.ntnCapable = true;
      // Modèles UIT : TR 38.811 (scénario du terminal), P.2109 (bâtiment), climat du point (gaz P.676, scintillation P.618)
      if (modelesUit()) {
        const cs = climatStation(geo.lat, geo.lon, groundOf(t) / 1000);
        p.uit = { zone: t.props.zone || 'rural', batiment: t.props.batiment || 'traditionnel', rho: cs.cl.rho, TK: cs.cl.TK, nwet: cs.cl.nwet, altKm: groundOf(t) / 1000, manquantes: cs.manquantes.filter((m) => /P\.836|P\.1510/.test(m)) };
      }
      // Pertes cachées (panne matérielle du terminal) et écart de recette : symptômes seulement
      const link = etat.topo.links.find((l) => l.medium === 'd2d' && ((l.a === t.id && l.b === sat.id) || (l.b === t.id && l.a === sat.id)));
      const hidden = (hw(t).extraLossDb || 0) - (link ? recetteDelta(link, sat, t, 'dl') : 0);
      if (hidden) p.hiddenLossDb = hidden;
      const res = D2.computeD2DLink(p);
      if (hidden) res.design = D2.computeD2DLink(Object.assign({}, p, { hiddenLossDb: 0 }));
      if (p.uit && p.uit.manquantes.length) res.messages.push({ level: 'warn', text: `Modèles UIT : carte${p.uit.manquantes.length > 1 ? 's' : ''} absente${p.uit.manquantes.length > 1 ? 's' : ''} pour ${p.uit.manquantes.join(', ')} au point du terminal ; gaz calculés avec l’atmosphère de référence (P.835, ρ = 7,5 g/m³).` });
      if (g.moving && g.cs.serving) res.instDopplerKHz = SP.dopplerKHz(res.band.ulMHz / 1000, g.cs.serving.rangeRateKmS);
      return { res, prof, gwLink, params: p };
    }

    /** Arbitrage terrestre / satellite de chaque terminal, puis états des liens d2d et cell. */
    function computeD2d() {
      const satGeo = new Map();
      for (const sat of etat.topo.nodes.filter((n) => n.type === 'd2dSat')) satGeo.set(sat.id, d2dSatGeometry(sat));
      const decisions = [];
      for (const t of etat.topo.nodes.filter(isD2dTerm)) {
        if (isDead(t)) {
          const rev = revealedIssue(t);
          const txt = failed(t) ? 'Terminal en panne (simulée).' : rev ? rev.text : 'Le terminal n’affiche aucun réseau.';
          for (const l of radioLinksOf(t).filter((x) => x.medium === 'd2d' || x.medium === 'cell')) l.state = d2dCut(l, downState(l.medium, [{ level: 'error', text: txt }], { term: t, label: 'pas de service' }));
          continue;
        }
        const cells = [];
        for (const l of etat.topo.links.filter((x) => x.medium === 'cell' && (x.a === t.id || x.b === t.id))) {
          const bts = nodeById(l.a === t.id ? l.b : l.a);
          const bp = bts.props;
          const cellP = { thresholdDbm: coreThreshold() };
          const rcc = recalageDe(bts);
          if (rcc) cellP.recalage = { a: rcc.a, b: rcc.b, dMinKm: rcc.dMinKm, dMaxKm: rcc.dMaxKm };
          const hidC = (hw(bts).extraLossDb || 0) + (hw(t).extraLossDb || 0) - recetteDelta(l, bts, t, 'dl');
          const cell = celluleDe(bts, t, Object.assign({}, cellP, { hiddenLossDb: hidC }));
          const panneAa = cell.nr && antenneActive(bts).pannes;
          if (hidC || panneAa) cell.design = celluleDe(bts, t, Object.assign({}, cellP, { sansRayon: true, sansPannes: true }));
          // Rayon de couverture : celui du projet tel que conçu (une panne cachée ne change pas l'affichage du rayon)
          if (panneAa) cell.radiusKm = celluleDe(bts, t, Object.assign({}, cellP, { sansPannes: true })).radiusKm;
          const reasons = [];
          const rev = revealedIssue(bts);
          if (failed(bts)) reasons.push('station de base hors service');
          else if (isDead(bts) || hw(bts).cellOff) reasons.push(rev ? rev.text.replace(/\.$/, '') : 'aucun signal reçu de cette cellule');
          else if (!coreFrom(bts)) reasons.push('station de base sans transmission vers le cœur (cellule hors antenne)');
          if (l.props && l.props.cut) reasons.push('lien coupé');
          cells.push({ l, bts, cell, onAir: !reasons.length, reasons });
        }
        const sats = [];
        for (const l of etat.topo.links.filter((x) => x.medium === 'd2d' && (x.a === t.id || x.b === t.id))) {
          const sat = nodeById(l.a === t.id ? l.b : l.a);
          const g = satGeo.get(sat.id);
          const b = d2dBudget(t, sat, g);
          const reasons = [];
          const compatible = !(b.prof.precomp === 'gnss' && !ntnChip(t));
          const core = !isDead(sat) && b.gwLink && b.gwLink.state && b.gwLink.state.up ? coreFrom(sat) : null;
          if (isDead(sat)) reasons.push('satellite hors service');
          else if (!b.gwLink) reasons.push('satellite sans liaison de connexion vers une station sol NTN');
          else if (!b.gwLink.state.up) reasons.push('liaison de connexion vers la station sol hors service');
          else if (!core) reasons.push('aucun cœur mobile joignable derrière la station sol');
          if (l.props && l.props.cut) reasons.push('lien coupé');
          const subscriptionOk = t.props.simNtn !== false && !(core && core.type === 'mobileCore' && core.props.ntnAgreement === false);
          sats.push({ l, sat, b, radioOk: b.res.ok, ok: b.res.ok && !reasons.length, compatible, subscriptionOk, reasons, core });
        }
        const bestCell = cells.filter((c) => c.onAir).sort((x, y) => y.cell.rsrp - x.cell.rsrp)[0] || null;
        const bestSat = sats.filter((s) => s.ok && s.compatible && s.subscriptionOk).sort((x, y) => y.b.res.dl.sinrDb - x.b.res.dl.sinrDb)[0] || sats.filter((s) => s.ok).sort((x, y) => y.b.res.dl.sinrDb - x.b.res.dl.sinrDb)[0] || null;
        const acc = D2.selectAccess({
          terrestrialRsrpDbm: bestCell ? bestCell.cell.rsrp : null,
          thresholdDbm: coreThreshold(),
          satelliteOk: !!bestSat,
          terminalCompatible: bestSat ? bestSat.compatible : true,
          subscriptionOk: bestSat ? bestSat.subscriptionOk : true,
        });
        decisions.push({ t, cells, sats, bestCell, bestSat, acc });
      }
      // Charge des satellites : terminaux rattachés + abonnés simulés du faisceau
      const load = new Map();
      for (const d of decisions) if (d.acc.access === 'satellite') load.set(d.bestSat.sat.id, (load.get(d.bestSat.sat.id) || 0) + 1);
      // MU-MIMO des gNodeB à antenne active : terminaux servis par un même panneau, faisceaux formés ensemble
      const panneaux = new Map();
      for (const d of decisions)
        if (d.acc.access === 'terrestre' && d.bestCell && d.bestCell.cell.nr && !d.bestCell.cell.rsrpSeul) {
          const cle = d.bestCell.bts.id + '/' + d.bestCell.cell.panneau;
          if (!panneaux.has(cle)) panneaux.set(cle, []);
          panneaux.get(cle).push(d);
        }
      for (const liste of panneaux.values()) {
        const bts = liste[0].bestCell.bts;
        const aa = antenneActive(bts);
        if (!aa) continue;
        const r = MIMO.muMimo({ cfg: aa.cfg, reglage: aa.reglage, directions: liste.map((d) => d.bestCell.cell.direction), mode: aa.mu.mode, couchesMax: aa.mu.couchesMax });
        const noms = liste.map((d) => d.t.name);
        liste.forEach((d, i) => appliquerMuCellule(d.bestCell.cell, r, i, aa, noms));
        // Bilan affiché (projet tel que conçu) : même calcul sur le panneau sans panne
        const avecTheorie = liste.filter((d) => d.bestCell.cell.design && d.bestCell.cell.design.nr);
        if (avecTheorie.length === liste.length) {
          const aaTh = aa.pannes ? antenneActive(bts, undefined, null, { sansPannes: true }) : aa;
          const rTh = aa.pannes ? MIMO.muMimo({ cfg: aaTh.cfg, reglage: aaTh.reglage, directions: liste.map((d) => d.bestCell.cell.design.direction), mode: aaTh.mu.mode, couchesMax: aaTh.mu.couchesMax }) : r;
          liste.forEach((d, i) => appliquerMuCellule(d.bestCell.cell.design, rTh, i, aaTh, noms));
        }
      }
      for (const d of decisions) {
        const t = d.t;
        for (const c of d.cells) {
          const chosen = d.acc.access === 'terrestre' && c === d.bestCell;
          const issues = c.reasons.map((r) => ({ level: 'error', text: r.charAt(0).toUpperCase() + r.slice(1) + '.' }));
          if (c.cell.mu && c.cell.mu.sirDb !== null && c.cell.mu.sirDb < SIR_MU_MIN_DB) issues.push({ level: 'warn', text: `Brouillage entre faisceaux MU-MIMO : SIR ${fmt(c.cell.mu.sirDb, 1)} dB ; terminaux trop proches en direction : essayer le ZF ou moins de couches simultanées.` });
          if (c.cell.mu && c.cell.mu.contaminationDb !== null && c.cell.mu.sinrDb > c.cell.mu.contaminationDb - 1) issues.push({ level: 'info', text: `SINR limité par la contamination des pilotes (plafond ${fmt(c.cell.mu.contaminationDb, 1)} dB).` });
          // 5G NR : terminal hors du lobe vertical des faisceaux SSB (inclinaison électrique trop forte ou trop faible)
          const cTh = c.cell.design || c.cell;
          if (c.onAir && cTh.nr && cTh.gains.traficDbi - cTh.gains.ssbDbi > 10) {
            const g = cTh.gains;
            issues.push({ level: 'warn', text: `Faisceau SSB de ${fmt(g.ssbDbi, 1)} dBi seulement vers le terminal (faisceau de trafic ${fmt(g.traficDbi, 1)} dBi) : il est hors du lobe vertical des faisceaux de balayage (élévation ${fmt(c.cell.direction.elDeg, 1)}°) ; revoir l’inclinaison électrique du panneau.` });
          }
          let st;
          if (chosen) {
            const dl = c.cell.rate.kbps / 1000;
            st = { kind: 'cell', up: true, status: c.cell.rsrp >= -100 ? 'optimal' : 'degraded', capacityMbps: dl, capacityDir: dirCap(c.l, t, dl / 3, dl), latencyMs: 10, cell: c.cell, bts: c.bts, term: t, access: d.acc, issues, label: `${c.cell.nr ? '5G' : '4G'} · ${fmt(c.cell.rsrp, 0)} dBm` };
          } else {
            if (c.onAir && c.cell.rsrp < coreThreshold()) issues.push({ level: 'warn', text: `Couverture terrestre insuffisante (RSRP ${fmt(c.cell.rsrp, 0)} dBm < ${fmt(coreThreshold(), 0)} dBm).` });
            const standby = c.onAir && d.acc.access !== 'aucun' && c.cell.rsrp >= coreThreshold() - 20;
            st = downState('cell', issues, { cell: c.cell, bts: c.bts, term: t, access: d.acc, standby, label: c.onAir ? (standby ? 'veille' : 'hors couverture') : 'hors service' });
          }
          c.l.state = d2dCut(c.l, st);
        }
        for (const s of d.sats) {
          const chosen = d.acc.access === 'satellite' && s === d.bestSat;
          const res = s.b.res;
          const issues = s.reasons.map((r) => ({ level: 'error', text: r.charAt(0).toUpperCase() + r.slice(1) + '.' })).concat(res.messages.map((m) => ({ level: m.level === 'err' ? 'error' : m.level, text: m.text })));
          if (!s.compatible) issues.push({ level: 'error', text: 'Aucune cellule utilisable : ce système satellite demande un terminal équipé d’une puce NTN (3GPP Rel-17).' });
          else if (!s.subscriptionOk && s.ok) issues.push({ level: 'error', text: 'Cellule satellite détectée mais inscription refusée : appels d’urgence seulement.' });
          const users = (load.get(s.sat.id) || 0) + Math.max(0, num(s.sat.props.backgroundUsers, 30));
          const cov = D2.coverage({ profile: s.b.prof.id, satsTotal: num(s.sat.props.satsTotal, 0) || undefined });
          const services = D2.services(res, { activeUsers: Math.max(1, users), coverage: d2dMoving(s.sat) ? null : cov });
          const extra = { result: res, sat: s.sat, term: t, prof: s.b.prof, access: d.acc, services, users, coverage: cov, gwLink: s.b.gwLink };
          let st;
          if (chosen) {
            const dl = res.dl.rate.kbps / 1000 / Math.max(1, users);
            const ul = res.ul.best.kbps / 1000 / Math.max(1, Math.ceil(users / 4));
            const voice = services.find((x) => x.id === 'voix');
            const status = voice && voice.state === 'ok' ? 'optimal' : 'degraded';
            st = Object.assign({ kind: 'd2d', up: true, status, standby: false, capacityMbps: dl, capacityDir: dirCap(s.l, t, ul, dl), latencyMs: res.timing.rttAppMs / 2, issues, label: `${s.b.prof.short} · ${rateTxt(res.dl.rate.kbps / Math.max(1, users))}` }, extra);
          } else {
            const standby = s.ok && d.acc.access === 'terrestre';
            if (standby) issues.unshift({ level: 'info', text: 'En veille : le réseau terrestre est prioritaire tant que sa couverture est suffisante.' });
            st = downState('d2d', issues, Object.assign(extra, { standby, label: standby ? 'veille' : res.geometry.visible ? 'pas de service' : 'satellite non visible' }));
          }
          s.l.state = d2dCut(s.l, st);
        }
      }
      // Liens d'accès d'un terminal absent ou incomplet
      for (const l of etat.topo.links.filter((x) => (x.medium === 'd2d' || x.medium === 'cell') && !x.state)) l.state = downState(l.medium, [{ level: 'error', text: 'Liaison incomplète.' }]);
    }
    function coreThreshold() {
      const core = etat.topo.nodes.find((n) => n.type === 'mobileCore');
      return core ? num(core.props.thresholdDbm, -115) : -115;
    }
    function rateTxt(kbps) {
      if (!Number.isFinite(kbps) || kbps <= 0) return '0 kbit/s';
      return kbps >= 1000 ? fmt(kbps / 1000, kbps >= 10000 ? 0 : 1) + ' Mbit/s' : fmt(kbps, kbps >= 100 ? 0 : 1) + ' kbit/s';
    }

    /* --- Enchaînement complet, pannes et recette --- */
    /* --- Contexte du moteur de pannes : qui est relié à quoi --- */
    function fhRadioEnd(o) {
      if (!o) return null;
      if (o.type === 'antenna' || o.type === 'fullOutdoor') return o;
      if (o.type === 'odu') return neighborOfType(o, 'antenna', ['if']);
      if (o.type === 'idu') {
        const odu = neighborOfType(o, 'odu', ['if']);
        return odu ? neighborOfType(odu, 'antenna', ['if']) : null;
      }
      return null;
    }
    function fhLinkOfNode(o) {
      const end = fhRadioEnd(o);
      return end ? radioLinksOf(end).find((l) => l.medium === 'fh') || null : null;
    }
    function faultCtx() {
      const partnerEnd = (o) => {
        const end = fhRadioEnd(o);
        const l = end && fhLinkOfNode(end);
        return l ? nodeById(l.a === end.id ? l.b : l.a) : null;
      };
      const rfOfEnd = (end) => (!end ? null : end.type === 'fullOutdoor' ? end : neighborOfType(end, 'odu', ['if']));
      const vsatOf = (o) => {
        let ant = null;
        if (o.type === 'vsatAntenna') ant = o;
        else if (o.type === 'buc' || o.type === 'lnb') ant = neighborOfType(o, 'vsatAntenna', ['coax']);
        else if (o.type === 'vsatModem') {
          const c = neighbors(o, ['coax']).map((x) => x.node).find((x) => x.type === 'buc' || x.type === 'lnb');
          ant = c ? neighborOfType(c, 'vsatAntenna', ['coax']) : null;
        }
        const link = ant && radioLinksOf(ant).find((l) => l.medium === 'vsat');
        if (!link) return null;
        const sat = nodeById(link.a === ant.id ? link.b : link.a);
        return { ant, link, sat, fixedPointing: !!sat && (sat.props.orbit || 'GEO') === 'GEO' };
      };
      return {
        fhLinkOf: fhLinkOfNode,
        fhLinkOfCable: (l) => [nodeById(l.a), nodeById(l.b)].map(fhLinkOfNode).find(Boolean) || null,
        fhPartnerAntenna: partnerEnd,
        fhPartnerRf: (o) => rfOfEnd(partnerEnd(o)),
        bandChannels: (o) => RP.getFhBand(o.props.band).channels.slice(),
        beamwidthDeg: (o) => {
          const rf = o.type === 'fullOutdoor' ? o : neighborOfType(o, 'odu', ['if']);
          const f = RP.getFhBand(rf ? rf.props.band : '18').f;
          return RP.dishBeamwidthDeg(num(o.props.diameterM, 0.6), f);
        },
        vsatOf,
        vsatOfCable: (l) => [nodeById(l.a), nodeById(l.b)].filter(Boolean).map(vsatOf).find(Boolean) || null,
        blrLinkOf: (o) => radioLinksOf(o).find((l) => l.medium === 'blr') || null,
        // Direct-to-Device
        cellLinksOf: (o) => radioLinksOf(o).filter((l) => l.medium === 'cell'),
        // Antennes actives : panneau numérique (pas hybride), nombre de ports par polarisation, terminaux servis
        mimoNumerique: (o) => {
          const a = antenneActive(o, o.type === 'blrBts' ? RP.getBlrBand(o.props.band).f : undefined);
          return !!a && a.cfg.mode !== 'hybride';
        },
        mimoPorts: (o) => {
          const a = antenneActive(o, o.type === 'blrBts' ? RP.getBlrBand(o.props.band).f : undefined);
          return a ? a.cfg.trxV * a.cfg.trxH : 0;
        },
        terminauxDe: (o) => radioLinksOf(o).filter((l) => l.medium === 'cell' || l.medium === 'blr').length,
        feedersOf: (o) => radioLinksOf(o).filter((l) => l.medium === 'feeder'),
        accessLinksOf: (o) => radioLinksOf(o).filter((l) => l.medium === 'd2d' || l.medium === 'cell'),
        satLinksOf: (o) => radioLinksOf(o).filter((l) => l.medium === 'd2d'),
        hasD2d: () => etat.topo.links.some((l) => l.medium === 'd2d'),
        hasCellAndSat: () => etat.topo.nodes.some((t) => isD2dTerm(t) && radioLinksOf(t).some((l) => l.medium === 'cell') && radioLinksOf(t).some((l) => l.medium === 'd2d')),
        ntnChip: (o) => ntnChip(o),
        needsNtn: (o) => radioLinksOf(o).some((l) => l.medium === 'd2d' && d2dProfileOf(nodeById(l.a === o.id ? l.b : l.a)).precomp === 'gnss'),
        onLeo: (o) => radioLinksOf(o).some((l) => l.medium === 'd2d' && d2dProfileOf(nodeById(l.a === o.id ? l.b : l.a)).orbit !== 'GEO'),
      };
    }
    /** Signature de l'état du réseau (flux en service, état des liaisons radio) pour juger l'effet d'une panne. */
    function healthSignature() {
      computeAll();
      const rank = { optimal: 2, degraded: 1, down: 0 };
      const flows = (etat.analyse ? etat.analyse.flows : []).map((f) => !!(f.ok || (f.result && f.result.ok) || f.status === 'ok'));
      const radio = etat.topo.links.filter((l) => RADIO_MEDIA.includes(l.medium)).map((l) => rank[(l.state || {}).status] || 0);
      return { flows, radio };
    }
    const worse = (a, b) => b.flows.some((v, i) => a.flows[i] && !v) || b.radio.some((v, i) => v < a.radio[i]);
    /**
     * Tire au hasard n pannes (cachées) qui dégradent réellement le réseau, sur des objets distincts
     * et au plus une par bond radio. opts.kinds : ['hw', 'cfg'].
     */
    function tirerPannes(n, opts = {}) {
      const ctx = faultCtx();
      const rnd = opts.rnd || Math.random;
      const base = healthSignature();
      const cands = PN().candidates(etat.topo, ctx, opts);
      for (let i = cands.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [cands[i], cands[j]] = [cands[j], cands[i]];
      }
      // Variété : un type de panne différent pour chaque tirage, tant que c'est possible
      const seenType = new Set();
      const firstOfType = [];
      const rest = [];
      for (const c of cands) (seenType.has(c.type) ? rest : firstOfType).push(c) && seenType.add(c.type);
      cands.splice(0, cands.length, ...firstOfType, ...rest);
      const done = [];
      const usedHops = new Set();
      for (const c of cands) {
        if (done.length >= n) break;
        if (faultOf(c.obj)) continue;
        const hop = c.obj.medium ? ctx.fhLinkOfCable(c.obj) || ctx.vsatOfCable(c.obj) : fhLinkOfNode(c.obj) || (ctx.vsatOf(c.obj) || {}).link || ctx.blrLinkOf(c.obj);
        const hopId = hop ? hop.id || (hop.link && hop.link.id) : null;
        if (hopId && usedHops.has(hopId)) continue;
        PN().inject(c.obj, c.type, ctx, rnd, opts.hidden !== false);
        if (worse(base, healthSignature())) {
          done.push({ obj: c.obj, type: c.type });
          if (hopId) usedHops.add(hopId);
        } else PN().repair(c.obj);
      }
      return done;
    }

    /** Lignes de la fiche de recette : une grandeur mesurable par sens de chaque liaison radio. */
    function recetteRows() {
      const rc = recetteCfg() || {};
      const mes = rc.mesures || {};
      const rows = [];
      const add = (l, dir, what, unit, calc, real) => {
        const key = `${l.id}:${dir}`;
        rows.push({ key, link: linkName(l), what, unit, calc: Number.isFinite(calc) ? calc : null, real: Number.isFinite(real) ? real : null, mesure: Number.isFinite(mes[key]) ? mes[key] : null });
      };
      for (const l of etat.topo.links) {
        const st = l.state;
        if (!st) continue;
        if (l.medium === 'fh' && st.budgets && st.ends) {
          add(l, 'ab', `RSL reçu à ${endName(st.ends.B.node)}`, 'dBm', st.budgets.ab.rslCalc, st.up ? st.budgets.ab.rsl : null);
          add(l, 'ba', `RSL reçu à ${endName(st.ends.A.node)}`, 'dBm', st.budgets.ba.rslCalc, st.up ? st.budgets.ba.rsl : null);
        } else if (l.medium === 'blr' && st.budgets) {
          add(l, 'dl', `RSL reçu au CPE ${st.cpe.name}`, 'dBm', st.budgets.dl.rslCalc, st.up ? st.budgets.dl.rsl : null);
          add(l, 'ul', `RSL reçu à la BTS ${st.bts.name}`, 'dBm', st.budgets.ul.rslCalc, st.up ? st.budgets.ul.rsl : null);
        } else if (l.medium === 'd2d' && st.up && st.result) {
          add(l, 'dl', `RSRP satellite au terminal ${st.term.name}`, 'dBm', (st.result.design || st.result).dl.rsrpDbm, st.result.dl.rsrpDbm);
        } else if (l.medium === 'cell' && st.up && st.cell) {
          add(l, 'dl', `RSRP terrestre au terminal ${st.term.name}`, 'dBm', (st.cell.design || st.cell).rsrp, st.cell.rsrp);
        } else if (l.medium === 'vsat' && st.role === 'remote' && st.measure) {
          add(l, 'fwd', `Es/N0 voie aller au modem${st.chain && st.chain.modem ? ' ' + st.chain.modem.name : ''}`, 'dB', st.measure.fwdEsn0Calc, st.up ? st.measure.fwdEsn0 : null);
        }
      }
      return rows;
    }
    /**
     * Profil rapide entre deux points du plan (outil Règle de la carte) : rien n'est créé ni modifié.
     * pa, pb : positions { x, y } ; o : { hA, hB (m au-dessus du sol), fGHz, k, solA, solB (m, sans tuile d'altitudes) }.
     * Relief : tuiles d'altitudes en mémoire si elles couvrent tout le trajet (collines dessinées alors écartées,
     * immeubles et forêts gardés), sinon sol plat entre solA et solB avec les obstacles dessinés.
     * @returns {{ ga, gb, geo, distanceKm, profil, source, manquantes }}
     */
    function profilRapide(pa, pb, o = {}) {
      const ga = modele.geoDuPlan(pa.x, pa.y);
      const gb = modele.geoDuPlan(pb.x, pb.y);
      const geo = MBV.Projet.geodesique(ga, gb);
      const d = Math.max(0.05, geo.km);
      const T = MBV.Terrain;
      let relief = null;
      let manquantes = [];
      if (T) {
        const n = Math.min(2000, Math.max(100, Math.ceil(d / 0.03)));
        const p = T.magasin.profil(ga, gb, n);
        if (p.manquantes) manquantes = p.manquantes;
        else relief = { d: p.h.map((_, i) => (d * i) / n), h: p.h, source: `MNT ${p.sources.join(' + ')}, ${p.resolutionM} m` };
      }
      const point = (q, id) => ({ id, type: 'point', name: '', x: q.x, y: q.y, props: {} });
      const dPlan = Math.max(1e-9, Math.hypot(pb.x - pa.x, pb.y - pa.y) * kmPerPx());
      const obstacles = obstaclesOnPath(point(pa, 'regle-a'), point(pb, 'regle-b'))
        .filter((x) => !relief || x.type !== 'hill')
        .map((x) => Object.assign({}, x, { dKm: (x.dKm * d) / Math.max(dPlan, 0.05) }));
      const gA = relief ? relief.h[0] : num(o.solA, 0);
      const gB = relief ? relief.h[relief.h.length - 1] : num(o.solB, 0);
      const profil = RP.buildProfile({ distanceKm: d, fGHz: num(o.fGHz, 8), k: num(o.k, RP.K_FACTOR_DEFAULT), siteA: { groundM: gA, antennaM: num(o.hA, 30) }, siteB: { groundM: gB, antennaM: num(o.hB, 30) }, obstacles, relief });
      return { ga, gb, geo, distanceKm: d, profil, source: relief ? relief.source : null, manquantes };
    }
    /**
     * Données de l'export Google Earth (kml.js) d'après le dernier calcul (computeAll) : sites (pylônes,
     * immeubles, extrémités radio hors site), bonds FH et BLR avec leur rayon radio et leurs principaux
     * résultats. Rayon : profil du calcul, altitude au-dessus de la mer = visée − renflement (courbure k),
     * le long de l'arc de grand cercle entre les deux extrémités. Seuls les symptômes d'une panne cachée
     * apparaissent (état, RSL reçu), jamais la panne. Ne modifie rien.
     * Étape 2 (option fresnel, par défaut) : enveloppe de la 1ère zone de Fresnel (dessus, dessous, côtés,
     * sections), limite des 60 %, point critique ; secteurs des stations BLR ; pointage des antennes VSAT
     * (géostationnaire : direction réglée, et direction du satellite si l'élève s'en écarte ; un dépointage
     * caché n'est pas dessiné).
     */
    function donneesKml(opts = {}) {
      const K = MBV.Kml;
      const avecFresnel = opts.fresnel !== false && !!K;
      const fresnel = [];
      const T = MBV.Terrain;
      const topo = etat.topo;
      const sites = [];
      const vus = new Set();
      const typeDe = (n) => (n.type === 'tower' ? 'pylone' : n.type === 'building' ? 'immeuble' : 'equipement');
      const ajouterSite = (n) => {
        if (!n || vus.has(n.id)) return;
        vus.add(n.id);
        const g = geoOf(n);
        const site = n.type === 'tower' || n.type === 'building';
        sites.push({ id: n.id, nom: n.name, type: typeDe(n), lat: g.lat, lon: g.lon, solM: groundOf(n), hauteurM: site ? modele.siteHeightM(n) : heightOf(n) });
      };
      for (const n of topo.nodes) if (n.type === 'tower' || n.type === 'building') ajouterSite(n);
      const pct = (v) => fmt(v, 4) + ' %';
      const db = (v) => (Number.isFinite(v) ? fmt(v, 1) : '—');
      const liaisons = [];
      for (const l of topo.links) {
        const st = l.state;
        if (!st || (l.medium !== 'fh' && l.medium !== 'blr') || !st.profile) continue;
        const nA = l.medium === 'fh' ? st.ends.A.node : st.bts;
        const nB = l.medium === 'fh' ? st.ends.B.node : st.cpe;
        ajouterSite(siteOf(nA) || nA);
        ajouterSite(siteOf(nB) || nB);
        const ga = geoOf(nA);
        const gb = geoOf(nB);
        const pr = st.profile;
        const d = Math.max(1e-9, pr.points[pr.points.length - 1].x);
        const arc = (t) => (T && T.pointSurArc ? T.pointSurArc(ga, gb, t) : { lat: ga.lat + (gb.lat - ga.lat) * t, lon: ga.lon + (gb.lon - ga.lon) * t });
        const points = pr.points.map((p) => {
          const g = arc(p.x / d);
          return [g.lat, g.lon, p.los - p.bulge];
        });
        const infos = [
          ['Distance', fmt(st.distanceKm, 2) + ' km'],
          ['Fréquence', fmt(st.fGHz, 2) + ' GHz · canal ' + fmt(st.channelMHz, 0) + ' MHz'],
          ['Dégagement minimal', fmt(pr.minRatio * 100, 0) + ' % de la 1ère zone de Fresnel (k = ' + fmt(pr.k, 2) + ')'],
        ];
        if (l.medium === 'fh') {
          const nomA = endName(nA);
          const nomB = endName(nB);
          for (const [sens, de, vers] of [
            ['ab', nomA, nomB],
            ['ba', nomB, nomA],
          ]) {
            const b = st.budgets[sens];
            infos.push([`${de} → ${vers}`, `RSL ${db(b.rsl)} dBm · ${(b.activeModulation || {}).id || 'aucune modulation'} · ${fmt(st.capacityDir[sens], 0)} Mbit/s`]);
          }
          infos.push(['Marge au fading', `${db(Math.min(st.budgets.ab.fadeMarginRef, st.budgets.ba.fadeMarginRef))} dB`]);
          if (st.availability) infos.push(['Disponibilité annuelle', pct(st.availWorst)]);
        } else {
          infos.push(['Descendant (BTS → CPE)', `RSL ${db(st.budgets.dl.rsl)} dBm · ${(st.budgets.dl.activeModulation || {}).id || 'aucune modulation'} · ${fmt(st.dlCap, 1)} Mbit/s`]);
          infos.push(['Montant (CPE → BTS)', `RSL ${db(st.budgets.ul.rsl)} dBm · ${(st.budgets.ul.activeModulation || {}).id || 'aucune modulation'} · ${fmt(st.ulCap, 1)} Mbit/s`]);
        }
        liaisons.push({ id: l.id, nom: linkName(l), medium: l.medium, statut: st.status, etat: st.label, points, infos });
        if (avecFresnel) fresnel.push(Object.assign({ id: l.id }, enveloppeFresnel(linkName(l), ga, gb, pr, arc)));
      }
      const secteurs = avecFresnel && K ? secteursBlr() : [];
      const pointages = avecFresnel && K ? pointagesVsat() : [];
      for (const p of pointages) for (const n of p.sites) ajouterSite(siteOf(n) || n);
      const avertissements = [];
      const st = topo.settings;
      const auPlan = sites.some((s) => {
        const n = topo.nodes.find((x) => x.name === s.nom);
        return n && n.props.coordMode !== 'manual';
      });
      if (auPlan && num(st.refLat, REF.lat) === REF.lat && num(st.refLon, REF.lon) === REF.lon)
        avertissements.push('Sites placés sur le plan à partir de l’origine par défaut (Ouagadougou) : si le réseau est ailleurs, réglez l’origine du plan ou les coordonnées des sites.');
      if (st.relief !== 'reel') avertissements.push('Relief dessiné : les altitudes viennent des réglages des sites et les collines du plan ne sont pas reprises ; Google Earth montre le vrai relief, qui peut en différer.');
      // Faisceaux des antennes actives : éventail de l'ouverture à 3 dB, jusqu'à 10 % au-delà du terminal
      const faisceaux = [];
      if (avecFresnel)
        for (const f of faisceauxActifs()) {
          const g = geoOf(f.station);
          const alt = groundOf(f.station) + heightOf(f.station);
          const r = Math.max(0.05, f.distanceKm * 1.1) * 1000;
          const poly = [[g.lat, g.lon, alt]];
          const n = Math.max(4, Math.ceil(f.ouvertureDeg / 2));
          for (let i = 0; i <= n; i++) {
            const q = K.deplacer(g.lat, g.lon, f.azDeg - f.ouvertureDeg / 2 + (f.ouvertureDeg * i) / n, r);
            poly.push([q.lat, q.lon, alt]);
          }
          faisceaux.push({ id: f.lien.id, nom: `Faisceau ${f.station.name} → ${f.terminal.name}`, statut: f.statut, groupe: f.groupe, polygone: poly, infos: [['Antenne', f.config], ['Gain du faisceau', fmt(f.gainDbi, 1) + ' dBi'], ['Ouverture à 3 dB', fmt(f.ouvertureDeg, 1) + '°'], ['Écart à l’axe du panneau', fmt(f.ecartDeg, 0) + '°'], ['MU-MIMO', f.groupe === null ? 'un terminal à la fois' : `groupe ${f.groupe + 1} sur ${f.groupes} (${MIMO.PRECODAGES[f.mode] || f.mode})`]] });
        }
      return { titre: st.title || 'Réseau', sites, liaisons, fresnel, secteurs, faisceaux, pointages: pointages.map((p) => ({ nom: p.nom, statut: p.statut, points: p.points, ideal: p.ideal, infos: p.infos })), avertissements };
    }
    /** Enveloppe de la 1ère zone de Fresnel autour du rayon (altitude = visée − renflement), limite des 60 %, point critique. */
    function enveloppeFresnel(nom, ga, gb, pr, arc) {
      const K = MBV.Kml;
      const d = Math.max(1e-9, pr.points[pr.points.length - 1].x);
      const az = MBV.Projet.geodesique(ga, gb).azimutDeg;
      const z = { nom, haut: [], bas: [], gauche: [], droite: [], bas60: [], anneaux: [] };
      const pas = Math.max(1, Math.ceil(pr.points.length / 120));
      const centre = (p) => {
        const g = arc(p.x / d);
        return { lat: g.lat, lon: g.lon, alt: p.los - p.bulge };
      };
      for (let i = 0; i < pr.points.length; i += pas) {
        const p = pr.points[i];
        const c = centre(p);
        z.haut.push([c.lat, c.lon, c.alt + p.r1]);
        z.bas.push([c.lat, c.lon, c.alt - p.r1]);
        z.bas60.push([c.lat, c.lon, c.alt - 0.6 * p.r1]);
        const g = K.deplacer(c.lat, c.lon, az - 90, p.r1);
        const dr = K.deplacer(c.lat, c.lon, az + 90, p.r1);
        z.gauche.push([g.lat, g.lon, c.alt]);
        z.droite.push([dr.lat, dr.lon, c.alt]);
      }
      // Dernier point toujours repris (extrémité B)
      const fin = pr.points[pr.points.length - 1];
      if ((pr.points.length - 1) % pas) {
        const c = centre(fin);
        for (const k of ['haut', 'bas', 'bas60']) z[k].push([c.lat, c.lon, c.alt]);
        z.gauche.push([c.lat, c.lon, c.alt]);
        z.droite.push([c.lat, c.lon, c.alt]);
      }
      // Sections circulaires (plan vertical perpendiculaire au trajet) aux huitièmes du bond
      for (let k = 1; k < 8; k++) {
        const cible = (d * k) / 8;
        const p = pr.points.reduce((a, b) => (Math.abs(b.x - cible) < Math.abs(a.x - cible) ? b : a));
        const c = centre(p);
        const anneau = [];
        for (let j = 0; j <= 24; j++) {
          const t = (2 * Math.PI * j) / 24;
          const lat = p.r1 * Math.cos(t);
          const q = K.deplacer(c.lat, c.lon, az + 90, lat);
          anneau.push([q.lat, q.lon, c.alt + p.r1 * Math.sin(t)]);
        }
        z.anneaux.push(anneau);
      }
      const w = pr.worst;
      if (w && Number.isFinite(w.ratio)) {
        const c = centre(w);
        z.critique = {
          lat: c.lat,
          lon: c.lon,
          solM: w.ground,
          rayonM: c.alt,
          infos: [
            ['Distance depuis l’extrémité A', fmt(w.x, 2) + ' km'],
            ['Dégagement', fmt(w.ratio * 100, 0) + ' % de F1 (rayon de F1 : ' + fmt(w.r1, 1) + ' m)'],
            ['Sol', fmt(w.ground, 0) + ' m' + (w.obstacleName ? ' (' + w.obstacleName + ')' : '')],
            ['Rayon radio', fmt(c.alt, 0) + ' m (courbure k = ' + fmt(pr.k, 2) + ')'],
          ],
        };
      }
      return z;
    }
    /** Secteurs des stations de base BLR : éventail à la hauteur de l'antenne, rayon = CPE la plus lointaine + 15 % (3 km sans CPE). */
    function secteursBlr() {
      const K = MBV.Kml;
      const out = [];
      for (const bts of etat.topo.nodes.filter((n) => n.type === 'blrBts')) {
        const liens = etat.topo.links.filter((l) => l.medium === 'blr' && (l.a === bts.id || l.b === bts.id) && l.state);
        const dMax = liens.reduce((m, l) => Math.max(m, num(l.state.distanceKm, 0)), 0);
        const r = (dMax > 0 ? dMax * 1.15 : 3) * 1000;
        const g = geoOf(bts);
        const alt = groundOf(bts) + heightOf(bts);
        const az = num(bts.props.azimuthDeg, 90);
        // Antenne active : zone balayée par les faisceaux du panneau (± 60°), à la place du secteur
        const actif = !!antenneActive(bts, RP.getBlrBand(bts.props.band).f, null, { sansPannes: true });
        const ouv = actif ? 120 : Math.min(360, Math.max(1, num(bts.props.sectorDeg, 90)));
        const poly = ouv < 360 ? [[g.lat, g.lon, alt]] : [];
        const n = Math.max(4, Math.ceil(ouv / 3));
        for (let i = 0; i <= n; i++) {
          const q = K.deplacer(g.lat, g.lon, az - ouv / 2 + (ouv * i) / n, r);
          poly.push([q.lat, q.lon, alt]);
        }
        const statut = liens.length ? liens.map((l) => l.state.status).reduce((a, b) => worst(a, b), 'optimal') : 'optimal';
        const band = RP.getBlrBand(bts.props.band);
        out.push({ id: bts.id, nom: `${actif ? 'Panneau' : 'Secteur'} ${bts.name}`, statut, polygone: poly, infos: [['Bande', band ? band.label || bts.props.band + ' GHz' : bts.props.band], ['Azimut', fmt(az, 0) + '°'], ['Ouverture', fmt(ouv, 0) + '°'], ['Terminaux (CPE)', String(liens.length)]] });
      }
      return out;
    }
    /** Pointage des antennes VSAT et des hubs vers un satellite géostationnaire (30 km de rayon tracés). */
    function pointagesVsat() {
      const K = MBV.Kml;
      const out = [];
      const L = 30000;
      const rayon = (g, alt, az, el) => {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const s = (L * i) / 10;
          const q = K.deplacer(g.lat, g.lon, az, s * Math.cos((el * Math.PI) / 180));
          pts.push([q.lat, q.lon, alt + s * Math.sin((el * Math.PI) / 180)]);
        }
        return pts;
      };
      const vus = new Set();
      for (const l of etat.topo.links) {
        const st = l.state;
        if (l.medium !== 'vsat' || !st || !st.sat) continue;
        const gs = satGeometryFor(st.sat);
        if (gs.orbit !== 'GEO') continue;
        const stations = st.role === 'hub' ? [st.hub] : [nodeById(l.a === st.sat.id ? l.b : l.a)];
        for (const n of stations) {
          if (!n || vus.has(n.id)) continue;
          vus.add(n.id);
          const g = geoOf(n);
          const ideal = SP.geoLookAngles(g.lat, g.lon, gs.lon);
          if (!ideal || ideal.elevation <= 0) continue;
          const err = st.role === 'remote' && st.errors ? st.errors : { azErr: 0, elErr: 0 };
          const az = ideal.azimuth + err.azErr;
          const el = Math.max(0, ideal.elevation + err.elErr);
          const alt = groundOf(n) + Math.max(2, heightOf(n));
          const ecart = Math.abs(err.azErr) > 0.05 || Math.abs(err.elErr) > 0.05;
          out.push({
            nom: `Pointage ${n.name}`,
            statut: st.status,
            sites: [n],
            points: rayon(g, alt, az, el),
            ideal: ecart ? rayon(g, alt, ideal.azimuth, ideal.elevation) : null,
            infos: [
              ['Satellite', `${st.sat.name} (${fmt(Math.abs(gs.lon), 1)}° ${gs.lon < 0 ? 'W' : 'E'}, bande ${gs.band})`],
              ['Azimut réglé', fmt(az, 1) + '°' + (ecart ? ` (satellite : ${fmt(ideal.azimuth, 1)}°)` : '')],
              ['Élévation réglée', fmt(el, 1) + '°' + (ecart ? ` (satellite : ${fmt(ideal.elevation, 1)}°)` : '')],
              ['Polarisation (skew)', fmt(ideal.skew, 1) + '°'],
            ],
          });
        }
      }
      return out;
    }
    /**
     * Bonds FH auxquels un relevé de terrain peut être rattaché : [{ id, nom, a, b }]
     * (a, b : noms des sites des extrémités A et B du calcul ; sens 'ab' = reçu en b).
     */
    function bondsMesurables() {
      return etat.topo.links
        .filter((l) => l.medium === 'fh' && l.state && l.state.ends)
        .map((l) => ({ id: l.id, nom: linkName(l), a: endName(l.state.ends.A.node), b: endName(l.state.ends.B.node) }));
    }
    /**
     * Calcul auquel comparer un relevé RSL : RSL en ciel clair du projet (sans écart de recette ni panne simulée),
     * puissance d'émission du calcul. null si le bond n'a pas de bilan.
     */
    function calculReleve(lien, sens) {
      const l = linkById(lien);
      const st = l && l.state;
      if (!st || l.medium !== 'fh' || !st.budgets || !st.budgets[sens] || !st.ends) return null;
      const b = st.budgets[sens];
      return { nom: linkName(l), recepteur: endName((sens === 'ab' ? st.ends.B : st.ends.A).node), calcDbm: b.rslClear + b.hiddenLossDb, ptxDbm: (ptxBond.get(lien) || {})[sens] };
    }
    /** Comparaison des relevés RSL du projet au calcul (mesures.js) : { lignes, stats }. */
    function comparaisonMesures() {
      const MS = MBV.Mesures;
      const rel = ((etat.topo.mesures && etat.topo.mesures.rsl) || []).filter((r) => linkById(r.lien)); // bond supprimé : relevé ignoré (retiré à l'enregistrement)
      if (!MS) return { lignes: [], stats: null };
      const lignes = MS.comparer(rel, calculReleve);
      return { lignes, stats: MS.statistiques(lignes) };
    }
    /* --- Mesures en roulant (phase 5, étape 3) : niveau prédit en un point quelconque --- */
    const GENRES_EMETTEURS = { gnodeb: 'Cellule 4G', blrBts: 'Station BLR' };
    /** Émetteurs auxquels un parcours peut être rattaché : [{ id, noms (équipement, site), genre, nom, grandeur }]. */
    function emetteursMesurables() {
      return etat.topo.nodes
        .filter((n) => GENRES_EMETTEURS[n.type])
        .map((n) => ({ id: n.id, noms: [n.name, siteOf(n) ? siteOf(n).name : ''].filter(Boolean), genre: n.type, nom: `${GENRES_EMETTEURS[n.type]} ${n.name}${siteOf(n) ? ' (' + siteOf(n).name + ')' : ''}`, grandeur: n.type === 'gnodeb' ? 'rsrp' : 'rsl' }));
    }
    const predCache = new Map();
    /**
     * Prédiction du niveau médian reçu en (lat, lon) par l'antenne de mesure rc { hauteurM, gainDbi, pertesDb } :
     *  - cellule 4G : RSRP d'Okumura-Hata / COST-231 (D2.terrestrialCell, médiane : sans marge d'ombrage) ;
     *  - station BLR : RSL = Ptx − 0,5 + G_secteur − perte hors secteur − FSL − gaz − diffraction (profil,
     *    relief réel si le projet l'utilise) + G_rx − pertes.
     * Réglages du projet seulement (ni recette ni pannes matérielles simulées). null si l'émetteur est inconnu.
     * opts : { pasProfilKm (pas du profil), detail, recale } ; detail (carte de couverture, serveur du point) : rend aussi
     * snrDb (rapport signal sur bruit) et debitMbps(sinrDb) (débit crête d'un utilisateur seul en 4G / 5G, capacité radio
     * en BLR) ; recale (carte de couverture) : modèle recalé sur les mesures si le projet l'utilise (recalageDe), correction
     * C(d) rendue dans recaleDb. Sans recale : modèle brut (comparaison aux mesures en roulant, recalage).
     */
    function predirePoint(em, lat, lon, rc, opts = {}) {
      const g0 = geoOf(em);
      const geo = MBV.Projet.geodesique(g0, { lat, lon });
      const dKm = geo.km;
      const bp = em.props;
      if (em.type === 'gnodeb') {
        const aa = antenneActive(em);
        const extra = aa ? { azDeg: U.angleDiff(geo.azimutDeg, num(bp.azimuthDeg, 0)), dhM: rc.hauteurM - num(bp.cellHeightM, 30), sansRayon: true, rsrpSeul: true } : {};
        let cible;
        if (diffractionCellules()) {
          const T = MBV.Terrain;
          const z = modele.reliefReel && modele.reliefReel() && T ? T.altitude(lat, lon) : null;
          cible = { geo: { lat, lon }, plan: modele.planDe(lat, lon), solM: Number.isFinite(z) ? z : groundOf(em), hM: rc.hauteurM, dKm, pasKm: opts.pasProfilKm };
        }
        // detail (carte de couverture, serveur du point) : faisceau de trafic d'une antenne active, SNR et débit
        if (opts.detail && aa) delete extra.rsrpSeul;
        const rcc = opts.recale ? recalageDe(em) : null;
        if (rcc) extra.recalage = { a: rcc.a, b: rcc.b, dMinKm: rcc.dMinKm, dMaxKm: rcc.dMaxKm };
        const c = celluleDe(em, null, Object.assign({ dKm, mediane: true, recepteur: rc, sansPannes: true, cible }, extra));
        const r = { pred: c.rsrp, dKm, perteDb: c.lossDb, reliefManquant: c.relief && c.relief.issue ? c.relief.issue : null };
        if (rcc) r.recaleDb = MBV.Mesures.correction(rcc, dKm);
        if (opts.detail) {
          r.snrDb = c.snr;
          r.debitMbps = aa ? (s) => MIMO.debitNr(aa.cfg, c.nRb, s, c.rx).kbps / 1000 : (s) => D2.linkRate(s, c.nRb * 180, 'LTE', 'dl').kbps / 1000;
        }
        return r;
      }
      if (em.type !== 'blrBts') return null;
      const band = RP.getBlrBand(bp.band);
      const sectorDeg = num(bp.sectorDeg, 90);
      const off = U.angleDiff(geo.azimutDeg, num(bp.azimuthDeg, 0));
      const offLoss = RP.sectorPatternLossDb(off, sectorDeg);
      const d = Math.max(dKm, 0.01);
      const fsl = RP.fslDb(d, band.f);
      const gaz = RP.gasSpecificDbPerKm(band.f) * d;
      // Profil : sol du point lu dans le MNT en relief réel, sinon au niveau du site
      let relief = null;
      let reliefManquant = null;
      let solPoint = groundOf(em);
      if (modele.reliefReel && modele.reliefReel()) {
        const T = MBV.Terrain;
        const n = opts.pasProfilKm ? Math.min(2000, Math.max(20, Math.ceil(d / Math.max(0.05, opts.pasProfilKm)))) : Math.min(300, Math.max(50, Math.ceil(d / 0.05)));
        const pr = T.magasin.profil(g0, { lat, lon }, n);
        if (!pr.manquantes) {
          relief = { d: pr.h.map((_, i) => (d * i) / n), h: pr.h };
          solPoint = pr.h[pr.h.length - 1];
        } else reliefManquant = pr.manquantes;
      }
      const prof = RP.buildProfile({ distanceKm: d, fGHz: band.f, siteA: { groundM: groundOf(em), antennaM: heightOf(em) }, siteB: { groundM: solPoint, antennaM: rc.hauteurM }, obstacles: [], relief, samples: 60 });
      const aa = antenneActive(em, band.f, null, { sansPannes: true });
      if (aa) {
        // Antenne active : faisceau pointé vers le point de mesure, puissance totale, sans perte de branchement
        const g = MIMO.gainsVers(aa.cfg, { azDeg: off, elDeg: MIMO.elevationDeg(d * 1000, solPoint + rc.hauteurM - groundOf(em) - heightOf(em)) }, aa.reglage);
        const pa = 10 * Math.log10(aa.puissanceW * 1000) + g.traficDbi - fsl - gaz - prof.diffractionLossDb + rc.gainDbi - rc.pertesDb;
        return detailBlr(em, { pred: pa, dKm, perteDb: fsl + gaz + prof.diffractionLossDb, reliefManquant }, opts);
      }
      const pred = Math.min(num(bp.txPowerDbm, 30), band.txMax) - 0.5 + RP.sectorGainDbi(sectorDeg) - offLoss - fsl - gaz - prof.diffractionLossDb + rc.gainDbi - rc.pertesDb;
      return detailBlr(em, { pred, dKm, perteDb: fsl + gaz + prof.diffractionLossDb + offLoss, reliefManquant }, opts);
    }
    /** Station BLR, option detail : SNR (bruit du canal) et capacité de la modulation la plus élevée que le SINR permet. */
    function detailBlr(em, r, opts) {
      const rcc = opts.recale ? recalageDe(em) : null;
      if (rcc) {
        r.recaleDb = MBV.Mesures.correction(rcc, r.dKm);
        r.pred += r.recaleDb;
        r.perteDb -= r.recaleDb;
      }
      if (!opts.detail) return r;
      const band = RP.getBlrBand(em.props.band);
      const ch = num(em.props.channelMHz, band.channels[0]);
      const table = RP.thresholdTable(ch, band.nf, 'BLR');
      r.snrDb = r.pred - RP.noiseFloorDbm(ch, band.nf, 'BLR');
      r.debitMbps = (s) => table.reduce((m, t) => (s >= t.snr && t.capacityMbps > m ? t.capacityMbps : m), 0);
      return r;
    }
    /** Comparaison d'un parcours au calcul (mémoire : réglages de l'émetteur, position, relief, points). */
    function comparaisonParcours(p) {
      const MS = MBV.Mesures;
      const em = nodeById(p.emetteur);
      if (!MS || !em) return null;
      const T = MBV.Terrain;
      const cle = [p.id, p.points.length, p.points.length ? p.points[0].join() + p.points[p.points.length - 1].join() : '', JSON.stringify(p.recepteur), em.type, JSON.stringify(em.props), JSON.stringify(geoOf(em)), groundOf(em), heightOf(em), modele.reliefReel && modele.reliefReel() && T ? T.magasin.version : 'dessine'].join('|');
      const deja = predCache.get(p.id);
      if (deja && deja.cle === cle) return deja.r;
      const rc = Object.assign({}, MS.RECEPTEUR_DEFAUT, p.recepteur || {});
      const r = MS.comparerParcours(p, (lat, lon) => predirePoint(em, lat, lon, rc));
      r.emetteur = emetteursMesurables().find((e) => e.id === em.id);
      if (predCache.size > 50) predCache.clear();
      predCache.set(p.id, { cle, r });
      return r;
    }
    /* --- Carte de couverture sur zone (couverture, étape 1) --- */
    const COUVERTURE_POINTS_MAX = 40000; // points de la grille choisie automatiquement (pas arrondi au-dessus)
    const COUVERTURE_PAS_MIN_M = 30;
    const COUVERTURE_MARGE_KM = 10;
    /**
     * Récepteur par défaut d'une carte de couverture : smartphone à 1,5 m pour une cellule 4G / 5G (RSRP),
     * CPE extérieur à 6 m pointé vers la station (gain de la bande) pour une station BLR (RSL).
     */
    function recepteurCouverture(em) {
      if (em.type === 'blrBts') return { hauteurM: 6, gainDbi: RP.getBlrBand(em.props.band).cpeGainOutdoor, pertesDb: 0, nom: 'CPE extérieur à 6 m, pointé vers la station' };
      return { hauteurM: 1.5, gainDbi: 0, pertesDb: 0, nom: 'smartphone à 1,5 m' };
    }
    /** Seuil de couverture d'un émetteur (dBm) : seuil du cœur mobile (RSRP) ou seuil de la modulation la plus robuste du canal (BLR). */
    function seuilCouverture(em) {
      if (em.type !== 'blrBts') return coreThreshold();
      const band = RP.getBlrBand(em.props.band);
      return RP.thresholdTable(num(em.props.channelMHz, band.channels[0]), band.nf, 'BLR')[0].thresholdDbm;
    }
    /**
     * Canal d'un émetteur pour le brouillage de la carte de couverture : deux émetteurs se brouillent s'ils ont le même
     * canal (réutilisation 1 : même technologie, même bande, même largeur ; aucun plan de fréquences entre stations).
     */
    function canalCouverture(em) {
      const p = em.props;
      if (em.type === 'blrBts') {
        const band = RP.getBlrBand(p.band);
        return `blr:${band.id}:${num(p.channelMHz, band.channels[0])}`;
      }
      const aa = antenneActive(em, undefined, null, { sansPannes: true });
      if (aa) return `nr:${MIMO.bandeNrDe(aa.cfg).id}:${p.nrCanalMHz || ''}`;
      return `lte:${p.cellBand || 'B20'}:${p.cellChannelMHz || ''}`;
    }
    /** Diamètre de la parabole équivalente à une antenne de gain G (rendement 0,55) : diagramme UIT-R F.699 du CPE. */
    const diametreEquivalentM = (gDbi, fGHz) => (RP.wavelengthM(fGHz) / Math.PI) * Math.sqrt(Math.pow(10, gDbi / 10) / 0.55);
    /** Azimut approché (degrés) de a vers b, sur une petite zone. */
    const azimutApproche = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(U.deg2rad((a.lat + b.lat) / 2)), b.lat - a.lat) * 180) / Math.PI;
    /** Emprise par défaut : boîte des émetteurs, élargie de margeKm de chaque côté. */
    function empriseCouverture(ems, margeKm) {
      const gs = ems.map(geoOf);
      const latC = gs.reduce((a, g) => a + g.lat, 0) / gs.length;
      const dLat = margeKm / 111.32;
      const dLon = margeKm / (111.32 * Math.cos(U.deg2rad(latC)));
      return { sud: Math.min(...gs.map((g) => g.lat)) - dLat, nord: Math.max(...gs.map((g) => g.lat)) + dLat, ouest: Math.min(...gs.map((g) => g.lon)) - dLon, est: Math.max(...gs.map((g) => g.lon)) + dLon };
    }
    /**
     * Prépare une carte de couverture, calculée ligne par ligne par avancer() (l'interface la calcule par tranches,
     * sans figer la page). Une seule technologie par carte. o : { genre ('gnodeb' | 'blrBts'), emetteurs (ids ;
     * défaut : tous ceux du genre ; genre du premier si o.genre manque), emprise { sud, nord,
     * ouest, est } (degrés ; défaut : émetteurs + margeKm, 10 km, et terminaux du projet + 2 km), pasM (défaut : au plus pointsMax points, 40 000 au plus, 30 m au moins),
     * recepteurs { id : { hauteurM, gainDbi, pertesDb } } (défaut : recepteurCouverture), seuils { id : dBm } }.
     * Niveau prédit = predirePoint (réglages du projet tel que conçu : ni panne ni recette ; diffraction du relief des
     * cellules si le projet l'ajoute ; relief réel si réglé), profil échantillonné au pas de la grille (30 m au moins).
     * Rend { grille, avancer(nLignes) → true quand tout est calculé, resultat() } ; le résultat d'une grille complète
     * donne aussi les terminaux du projet (terminauxCarte).
     */
    function preparerCouverture(o = {}) {
      // Une technologie par carte (un CPE BLR et un smartphone ne se comparent pas) : o.genre, sinon celle du premier
      // émetteur donné, sinon les cellules 4G / 5G s'il y en a, sinon les stations BLR
      const tous = (o.emetteurs ? o.emetteurs.map((id) => nodeById(id)) : etat.topo.nodes).filter((n) => n && GENRES_EMETTEURS[n.type]);
      const genre = o.genre || (o.emetteurs && tous.length ? tous[0].type : tous.some((n) => n.type === 'gnodeb') ? 'gnodeb' : 'blrBts');
      const ems = tous.filter((n) => n.type === genre);
      if (!ems.length) return null;
      // Terminaux du projet de cette technologie (CPE BLR ; terminaux reliés à une cellule), avec leur station de rattachement
      const idxEm = new Map(ems.map((em, k) => [em.id, k]));
      const liste = [];
      const vus = new Set();
      for (const l of etat.topo.links) {
        if (l.medium !== (genre === 'blrBts' ? 'blr' : 'cell')) continue;
        const ka = idxEm.has(l.a) ? idxEm.get(l.a) : idxEm.has(l.b) ? idxEm.get(l.b) : -1;
        if (ka < 0) continue;
        const t = nodeById(l.a === ems[ka].id ? l.b : l.a);
        if (!t || vus.has(t.id) || GENRES_EMETTEURS[t.type]) continue;
        vus.add(t.id);
        liste.push([t, ka]);
      }
      if (genre === 'blrBts') for (const t of etat.topo.nodes) if (t.type === 'blrCpe' && !vus.has(t.id)) liste.push([t, -1]);
      // Emprise par défaut : émetteurs élargis de margeKm, et terminaux du projet élargis de 2 km
      let E = o.emprise || empriseCouverture(ems, o.margeKm !== undefined ? o.margeKm : COUVERTURE_MARGE_KM);
      if (!o.emprise && liste.length) {
        const Et = empriseCouverture(liste.map(([t]) => t), 2);
        E = { sud: Math.min(E.sud, Et.sud), nord: Math.max(E.nord, Et.nord), ouest: Math.min(E.ouest, Et.ouest), est: Math.max(E.est, Et.est) };
      }
      const latC = (E.sud + E.nord) / 2;
      const hKm = (E.nord - E.sud) * 111.32;
      const lKm = (E.est - E.ouest) * 111.32 * Math.cos(U.deg2rad(latC));
      const pasM = o.pasM || Math.max(COUVERTURE_PAS_MIN_M, Math.ceil(Math.sqrt((hKm * lKm * 1e6) / Math.min(o.pointsMax || COUVERTURE_POINTS_MAX, COUVERTURE_POINTS_MAX)) / 10) * 10);
      const ny = Math.max(1, Math.round((hKm * 1000) / pasM));
      const nx = Math.max(1, Math.round((lKm * 1000) / pasM));
      const dLat = (E.nord - E.sud) / ny;
      const dLon = (E.est - E.ouest) / nx;
      const nE = ems.length;
      const rcs = ems.map((em) => Object.assign(recepteurCouverture(em), (o.recepteurs || {})[em.id] || {}));
      const seuils = ems.map((em) => (o.seuils && Number.isFinite(o.seuils[em.id]) ? o.seuils[em.id] : seuilCouverture(em)));
      const niveaux = new Float32Array(nx * ny * nE).fill(NaN);
      // Serveur de chaque point : SNR, C/I (émetteurs du même canal, à pleine charge), SINR, débit
      const N = nx * ny;
      const snrs = new Float32Array(N).fill(NaN);
      const cis = new Float32Array(N).fill(NaN);
      const sinrs = new Float32Array(N).fill(NaN);
      const debits = new Float32Array(N).fill(NaN);
      const canaux = ems.map(canalCouverture);
      const geos = ems.map(geoOf);
      // CPE BLR pointé vers son serveur : les autres stations sont reçues hors de l'axe (diagramme F.699)
      const fBlr = ems.map((em) => (em.type === 'blrBts' ? RP.getBlrBand(em.props.band).f : 0));
      const dEq = ems.map((em, k) => (em.type === 'blrBts' && rcs[k].gainDbi > 0 ? diametreEquivalentM(rcs[k].gainDbi, fBlr[k]) : 0));
      const pasProfilKm = Math.max(COUVERTURE_PAS_MIN_M, pasM / 2) / 1000;
      const manquantes = new Set();
      let ligne = 0;
      const grille = { genre, grandeur: genre === 'gnodeb' ? 'rsrp' : 'rsl', emprise: E, nx, ny, pasM, dLat, dLon, emetteurs: ems.map((em, k) => ({ id: em.id, nom: em.name, genre: em.type, grandeur: em.type === 'gnodeb' ? 'rsrp' : 'rsl', seuilDbm: seuils[k], recepteur: rcs[k], lat: geos[k].lat, lon: geos[k].lon, recalage: recalageDe(em) ? Object.assign({}, recalageDe(em)) : null })) };
      /**
       * Un point (lat, lon) : niveau de chaque émetteur (NaN hors de portée du modèle), serveur kb (plus grande marge
       * au-dessus de son seuil, −1 sinon), et pour le serveur : SNR, C/I (Infinity sans brouilleur), SINR, débit.
       */
      function calculerPoint(lat, lon) {
        const niv = new Array(nE).fill(NaN);
        let kb = -1;
        let mb = -Infinity;
        for (let k = 0; k < nE; k++) {
          const p = predirePoint(ems[k], lat, lon, rcs[k], { pasProfilKm, recale: true });
          if (!p) continue;
          niv[k] = p.pred;
          if (p.reliefManquant) manquantes.add(Array.isArray(p.reliefManquant) ? p.reliefManquant.join(', ') : 'au point');
          if (p.pred >= seuils[k] && p.pred - seuils[k] > mb) {
            mb = p.pred - seuils[k];
            kb = k;
          }
        }
        const r = { niv, kb, marge: kb < 0 ? NaN : mb, snr: NaN, ci: NaN, sinr: NaN, debit: NaN };
        if (kb < 0) return r;
        const d = predirePoint(ems[kb], lat, lon, rcs[kb], { pasProfilKm, detail: true, recale: true });
        const pt = { lat, lon };
        const azS = dEq[kb] ? azimutApproche(pt, geos[kb]) : 0;
        const brouilleurs = [];
        for (let k = 0; k < nE; k++) {
          const v = niv[k];
          if (k === kb || canaux[k] !== canaux[kb] || Number.isNaN(v)) continue;
          brouilleurs.push(dEq[kb] ? v - rcs[k].gainDbi + RP.dishOffAxisGainDbi(dEq[kb], fBlr[kb], U.angleDiff(azimutApproche(pt, geos[k]), azS)) : v);
        }
        r.ci = brouilleurs.length ? d.pred - RP.sumDbm(brouilleurs) : Infinity;
        r.snr = d.snrDb;
        r.sinr = RP.combineSnrDb(d.snrDb, r.ci);
        r.debit = d.debitMbps(r.sinr);
        return r;
      }
      /** Calcule nLignes lignes de la grille (du nord vers le sud) ; true quand la grille est complète. */
      function avancer(nLignes = ny) {
        const fin = Math.min(ny, ligne + nLignes);
        for (; ligne < fin; ligne++) {
          const lat = E.nord - (ligne + 0.5) * dLat;
          for (let i = 0; i < nx; i++) {
            const j = ligne * nx + i;
            const c = calculerPoint(lat, E.ouest + (i + 0.5) * dLon);
            for (let k = 0; k < nE; k++) niveaux[j * nE + k] = c.niv[k];
            snrs[j] = c.snr;
            cis[j] = c.ci;
            sinrs[j] = c.sinr;
            debits[j] = c.debit;
          }
        }
        return ligne >= ny;
      }
      /**
       * Terminaux du projet de la technologie de la carte (CPE BLR ; terminaux reliés à une cellule) évalués à leur
       * position exacte avec le récepteur de la carte : rattachement (station du projet), meilleur serveur, niveau,
       * marge, C/I, débit, couvert. Calculés une fois la grille complète (mémoire).
       */
      /**
       * Mesures en roulant des émetteurs de la carte, comparées au modèle de la carte (recalé si le projet l'utilise) :
       * { nom, emetteur, grandeur, n, ecartMoyenDb, rmsDb, ecartBrutDb, recale, verdict } (écart = mesure − modèle,
       * récepteur du parcours ; points à moins de 50 m exclus). Calculées une fois la grille complète (mémoire).
       */
      let mesures = null;
      function mesuresCarte() {
        if (mesures) return mesures;
        const MS = MBV.Mesures;
        mesures = [];
        if (!MS) return mesures;
        for (const p of (etat.topo.mesures && etat.topo.mesures.parcours) || []) {
          const k = idxEm.get(p.emetteur);
          if (k === undefined) continue;
          const c = comparaisonParcours(p);
          const ok = c ? c.lignes.filter((l) => !l.exclu) : [];
          if (!ok.length) continue;
          const rcc = recalageDe(ems[k]);
          const e = ok.map((l) => l.ecart - (rcc ? MS.correction(rcc, l.dKm) : 0));
          const moy = e.reduce((a, x) => a + x, 0) / e.length;
          const rms = Math.sqrt(e.reduce((a, x) => a + x * x, 0) / e.length);
          mesures.push({ nom: p.nom, emetteur: ems[k].name, grandeur: p.grandeur, n: e.length, ecartMoyenDb: moy, rmsDb: rms, ecartBrutDb: c.stats.moyenne, recale: !!rcc, verdict: Math.abs(moy) <= MS.TOLERANCE_DB ? 'conforme' : moy > 0 ? 'pessimiste' : 'optimiste' });
        }
        return mesures;
      }
      let terminaux = null;
      function terminauxCarte() {
        if (terminaux) return terminaux;
        terminaux = liste.map(([t, ka]) => {
          const g = geoOf(t);
          const c = calculerPoint(g.lat, g.lon);
          return { id: t.id, nom: t.name, type: t.type, lat: g.lat, lon: g.lon, rattachement: ka >= 0 ? ems[ka].name : '', serveur: c.kb >= 0 ? ems[c.kb].name : '', niveauDbm: c.kb >= 0 ? c.niv[c.kb] : Math.max(...c.niv.filter((v) => !Number.isNaN(v)), -Infinity), margeDb: c.marge, ciDb: c.ci, sinrDb: c.sinr, debitMbps: c.debit, couvert: c.kb >= 0, autreServeur: c.kb >= 0 && ka >= 0 && c.kb !== ka };
        });
        return terminaux;
      }
      /**
       * Résultat (grille complète ou partielle) : niveaux par émetteur, meilleur serveur (niveau le plus haut au-dessus
       * de son seuil, sinon −1), marge du meilleur, nombre de serveurs au-dessus du seuil (recouvrement), statistiques.
       */
      function resultat() {
        const N = nx * ny;
        const meilleur = new Float32Array(N).fill(NaN);
        const serveur = new Int16Array(N).fill(-1);
        const marge = new Float32Array(N).fill(NaN);
        const nServeurs = new Uint8Array(N);
        const couverts = new Array(nE).fill(0);
        let calcules = 0;
        let couvertsTot = 0;
        let recouvrement = 0;
        for (let j = 0; j < N; j++) {
          let best = -Infinity;
          let kb = -1;
          let n = 0;
          let vu = false;
          for (let k = 0; k < nE; k++) {
            const v = niveaux[j * nE + k];
            if (Number.isNaN(v)) continue;
            vu = true;
            if (v > best) best = v;
            if (v >= seuils[k]) {
              n++;
              couverts[k]++;
              if (kb < 0 || v - seuils[k] > marge[j]) {
                kb = k;
                marge[j] = v - seuils[k];
              }
            }
          }
          if (!vu) continue;
          calcules++;
          meilleur[j] = best;
          serveur[j] = kb;
          nServeurs[j] = n;
          if (n) couvertsTot++;
          if (n > 1) recouvrement++;
        }
        // Surface d'une maille (km²), au centre de sa ligne
        const surface = (j) => (dLat * 111.32) * (dLon * 111.32 * Math.cos(U.deg2rad(E.nord - (Math.floor(j / nx) + 0.5) * dLat)));
        let sCalc = 0;
        let sCouv = 0;
        const sEm = new Array(nE).fill(0);
        for (let j = 0; j < N; j++) {
          if (Number.isNaN(meilleur[j])) continue;
          const s = surface(j);
          sCalc += s;
          if (nServeurs[j]) sCouv += s;
          if (serveur[j] >= 0) sEm[serveur[j]] += s;
        }
        // Débit : moyenne sur les points servis, part des points servis sans débit (brouillage trop fort)
        let nDeb = 0;
        let sDeb = 0;
        let maxDeb = 0;
        let sansDebit = 0;
        let brouilles = 0;
        for (let j = 0; j < N; j++) {
          if (Number.isNaN(debits[j])) continue;
          nDeb++;
          sDeb += debits[j];
          if (debits[j] > maxDeb) maxDeb = debits[j];
          if (!(debits[j] > 0)) sansDebit++;
          if (cis[j] < 10) brouilles++;
        }
        const avertissements = [];
        if (manquantes.size) avertissements.push(`Relief réel indisponible sur une partie de la zone (${[...manquantes].slice(0, 6).join(' ; ')}) : relief dessiné à ces points. Importez les tuiles (réglages du projet → Gérer les altitudes…).`);
        return {
          grille,
          complete: ligne >= ny,
          lignes: ligne,
          niveaux,
          meilleur,
          serveur,
          marge,
          nServeurs,
          snr: snrs,
          ci: cis,
          sinr: sinrs,
          debit: debits,
          stats: { debitMoyenMbps: nDeb ? sDeb / nDeb : 0, debitMaxMbps: maxDeb, servisSansDebit: sansDebit, ciSous10: brouilles, points: calcules, couverts: couvertsTot, recouvrement, surfaceKm2: sCalc, surfaceCouverteKm2: sCouv, partCouverte: sCalc ? sCouv / sCalc : 0, emetteurs: grille.emetteurs.map((e, k) => ({ id: e.id, nom: e.nom, points: couverts[k], surfaceServieKm2: sEm[k] })) },
          avertissements,
          terminaux: ligne >= ny ? terminauxCarte() : [],
          mesures: ligne >= ny ? mesuresCarte() : [],
        };
      }
      return { grille, avancer, resultat };
    }
    /** Carte de couverture calculée d'un coup (Node, essais) : voir preparerCouverture. null sans émetteur. */
    function couverture(o = {}) {
      const c = preparerCouverture(o);
      if (!c) return null;
      c.avancer();
      return c.resultat();
    }
    /** Recalage retenu de l'émetteur si le projet utilise le modèle recalé (settings.modeleRecale), sinon null. */
    function recalageDe(em) {
      const s = etat.topo.settings || {};
      if (s.modeleRecale !== true || !etat.topo.mesures || !etat.topo.mesures.recalages) return null;
      return etat.topo.mesures.recalages.find((r) => r.emetteur === em.id) || null;
    }
    /** Étape de bilan du recalage d'une station BLR à la distance dKm (null sans recalage). */
    function recalageBudget(em, dKm) {
      const r = recalageDe(em);
      const MS = MBV.Mesures;
      if (!r || !MS) return null;
      const dB = Math.min(Math.max(dKm, r.dMinKm), r.dMaxKm);
      const c = MS.correction(r, dKm);
      return { correctionDb: c, formule: 'C = a + b·log(d), d borné à la plage mesurée', substitution: `C = ${fmt(r.a, 2)} + ${fmt(r.b, 2)} × log(${fmt(dB, 2)})`, note: `Recalé sur ${r.n} points mesurés de ${fmt(r.dMinKm, 2)} à ${fmt(r.dMaxKm, 2)} km (erreur de contrôle ${fmt(r.rmsAvant, 1)} → ${fmt(r.rmsValidation, 1)} dB).` };
    }
    /** Recalages possibles d'un émetteur : toutes ses mesures en roulant (modèle brut), validation croisée. */
    function recalagesEmetteur(emId) {
      const MS = MBV.Mesures;
      const ps = ((etat.topo.mesures && etat.topo.mesures.parcours) || []).filter((p) => p.emetteur === emId);
      const lignes = [];
      for (const p of ps) {
        const c = comparaisonParcours(p);
        if (c) lignes.push(c.lignes);
      }
      return Object.assign(MS.recalagesPossibles(lignes), { parcours: ps.length });
    }
    /* --- Journaux de supervision (phase 5, étape 5) : distribution des évanouissements de la P.530 --- */
    /**
     * Calcul auquel comparer un journal du bond lien, sens : RSL en ciel clair (sans écart de recette ni panne),
     * seuils et marges, indisponibilité annuelle de la liaison (modulation la plus robuste), p0, et
     * courbe(As) : pourcentages du temps où la profondeur A (dB sous le niveau en ciel clair) est dépassée
     * (trajets multiples au mois le plus défavorable et à l'année, pluie à l'année et au mois par la P.841),
     * par les mêmes fonctions que la disponibilité (récepteur principal : sans diversité). null sans bilan.
     */
    function journalCalc(lien, sens) {
      const l = linkById(lien);
      const st = l && l.state;
      const e = entreesP530.get(lien);
      if (!st || l.medium !== 'fh' || !st.budgets || !st.budgets[sens] || !st.availability || !st.ends || !e || !e[sens]) return null;
      const b = st.budgets[sens];
      const av = st.availability[sens];
      const p = e[sens];
      const anUit = !!(p.p53019 || p.modelesUit);
      const courbe = (As) =>
        As.map((A) => {
          const mp = p.p53019 ? RP.multipathP53019(Object.assign({}, p.p53019, { dKm: p.dKm, fGHz: p.fGHz, heA: p.heA, heB: p.heB, marginDb: A })) : RP.multipathFading(Object.assign({}, p, { marginDb: A }));
          const mpMois = Math.min(100, mp.pwPct);
          const mpAn = Math.min(100, anUit ? RP.p841Annuel(mpMois) : mp.pYearPct);
          const pluieAn = RP.rainOutage({ dKm: p.dKm, fGHz: p.fGHz, r001: p.r001, polarization: p.polarization, marginDb: A }).pct;
          const pluieMois = Math.min(100, RP.p841Mois(pluieAn));
          return { A, mpMois, mpAn, pluieMois, pluieAn, totalMois: Math.min(100, mpMois + pluieMois), totalAn: Math.min(100, mpAn + pluieAn) };
        });
      return { nom: linkName(l), recepteur: endName((sens === 'ab' ? st.ends.B : st.ends.A).node), calcDbm: b.rslClear + b.hiddenLossDb, seuilLienDbm: av.link.thresholdDbm, seuilNomDbm: av.nominal.thresholdDbm, margeLien: av.link.margin, margeNom: av.nominal.margin, indispoLienPct: av.link.totalPct, indispoMoisPct: av.link.margin > 0 ? courbe([av.link.margin])[0].totalMois : 100, p0: av.nominal.mp.p0, methode: p.p53019 ? 'UIT-R P.530-19' : 'UIT-R P.530-17', diversite: !!st.diversity || !!p.diversity, courbe };
    }
    const jrnCache = new Map();
    /** Analyse d'un journal comparée au calcul (mémoire : contenu du journal et entrées du calcul du bond). */
    function comparaisonJournal(j) {
      const MS = MBV.Mesures;
      if (!MS || !linkById(j.lien)) return null;
      const c = journalCalc(j.lien, j.sens);
      const e = entreesP530.get(j.lien);
      const cle = [j.id, j.genre, j.debut, j.periodeS, j.points.length, j.points[j.points.length - 1].join(), c ? c.calcDbm : '', e ? JSON.stringify(e[j.sens]) : ''].join('|');
      const deja = jrnCache.get(j.id);
      if (deja && deja.cle === cle) return deja.r;
      const r = MS.analyserJournal(j, c);
      r.diversite = c ? c.diversite : false;
      if (jrnCache.size > 50) jrnCache.clear();
      jrnCache.set(j.id, { cle, r });
      return r;
    }
    function recetteTol() {
      const rc = recetteCfg();
      return rc && Number.isFinite(Number(rc.tol)) ? Number(rc.tol) : RECETTE_TOL;
    }
    function computeWired(link) {
      const na = nodeById(link.a);
      const nb = nodeById(link.b);
      const broken = [na, nb].filter(failed);
      const def = NET.WIRED_CAPACITY[link.medium] || 1000;
      const cap = num(link.props && link.props.capacityMbps, def) || def;
      if (broken.length) return downState(link.medium, [{ level: 'error', text: 'Équipement en panne : ' + broken.map((b) => b.name).join(', ') + '.' }]);
      // Panne cachée sur un câble réseau ou un équipement : voyants de port éteints (le câble IF / coaxial agit sur la chaîne radio)
      if (['ethernet', 'fiber'].includes(link.medium) && (cableCut(link) || [na, nb].some(deadHw))) {
        const rev = revealedIssue(link);
        return downState(link.medium, [rev || { level: 'error', text: 'Pas de lien : voyants de port éteints.' }]);
      }
      return { kind: link.medium, up: true, status: 'optimal', capacityMbps: cap, latencyMs: NET.DEFAULT_LATENCY[link.medium] || 0.05, issues: [] };
    }

    /** Recalcule tous les liens puis la couche réseau. */
    function computeAll() {
      if (modele.indexer) modele.indexer();
      try {
        calculerTout();
      } finally {
        if (modele.desindexer) modele.desindexer();
      }
    }
    function calculerTout() {
      const states = new Map();
      for (const sat of etat.topo.nodes.filter((n) => n.type === 'satellite')) computeSatellite(sat, states);
      etat.fhTx = [];
      if (interferenceOn()) {
        for (const l of etat.topo.links) {
          if (l.medium !== 'fh' || (l.props && l.props.cut)) continue;
          try {
            const p = computeFh(l, { probe: true });
            if (p && p.tx) etat.fhTx.push(...p.tx);
          } catch (err) {
            console.error(err);
          }
        }
      }
      for (const l of etat.topo.links) {
        let st;
        if (D2D_MEDIA.includes(l.medium)) {
          l.state = null;
          continue;
        }
        try {
          if (l.medium === 'fh') st = computeFh(l);
          else if (l.medium === 'blr') st = computeBlr(l);
          else if (l.medium === 'vsat') st = states.get(l.id) || downState('vsat', [{ level: 'error', text: 'Liaison satellite incomplète.' }]);
          else st = computeWired(l);
        } catch (err) {
          console.error(err);
          st = downState(l.medium, [{ level: 'error', text: 'Erreur de calcul : ' + err.message }]);
        }
        if (l.props && l.props.cut) {
          st = Object.assign({}, st, { up: false, status: 'down', capacityMbps: 0, capacityDir: { ab: 0, ba: 0 }, cut: true });
          st.issues = [{ level: 'error', text: 'Lien coupé manuellement (mode Diagnostic).' }].concat(st.issues || []);
          if (RADIO_MEDIA.includes(l.medium)) st.label = 'COUPÉ';
        }
        l.state = st;
      }
      // Direct-to-Device : liaisons de connexion, puis arbitrage terrestre / satellite des terminaux
      try {
        computeFeeders();
        computeD2d();
      } catch (err) {
        console.error(err);
        for (const l of etat.topo.links.filter((x) => D2D_MEDIA.includes(x.medium) && !x.state)) l.state = downState(l.medium, [{ level: 'error', text: 'Erreur de calcul : ' + err.message }]);
      }
      logLinkChanges();
      // Couche réseau
      const prev = etat.analyse;
      etat.reseau = new NET.NetworkEngine(etat.topo);
      etat.analyse = etat.reseau.analyze();
      if (prev) {
        for (const ev of NET.NetworkEngine.compare(prev, etat.analyse, etat.reseau)) evenement({ type: 'reseau', niveau: ev.level, texte: ev.text });
      }
    }

    function logLinkChanges() {
      for (const l of etat.topo.links) {
        if (!RADIO_MEDIA.includes(l.medium)) continue;
        const st = l.state;
        const key = st.status + '|' + modOf(st) + (st.standby ? '|veille' : '');
        const prev = etat.prevLinkStatus.get(l.id);
        if (prev !== undefined && prev !== key && (l.medium === 'd2d' || l.medium === 'cell')) {
          const name = linkName(l);
          if (st.up) evenement({ type: 'liaison', niveau: l.medium === 'd2d' ? 'warn' : 'ok', texte: `📶 ${name} : ${l.medium === 'd2d' ? 'terminal rattaché au satellite' : 'terminal rattaché à la cellule terrestre'} (${st.label}).` });
          else if (st.standby) evenement({ type: 'liaison', niveau: 'info', texte: `⏸ ${name} : en veille.` });
          else evenement({ type: 'liaison', niveau: 'error', texte: `✖ ${name} : pas de service.` });
        } else if (prev !== undefined && prev !== key) {
          const name = linkName(l);
          const r = rain();
          const ctx = r > 0 ? ` (pluie ${fmt(r, 0)} mm/h)` : '';
          if (st.status === 'down') evenement({ type: 'liaison', niveau: 'error', texte: `✖ ${name} : COUPURE${ctx}.` });
          else if (st.status === 'degraded') evenement({ type: 'liaison', niveau: 'warn', texte: `▼ ${name} : repli de modulation → ${modOf(st)}${ctx}.` });
          else evenement({ type: 'liaison', niveau: 'ok', texte: `▲ ${name} : modulation optimale ${modOf(st)}${ctx}.` });
        }
        etat.prevLinkStatus.set(l.id, key);
      }
      for (const id of [...etat.prevLinkStatus.keys()]) if (!linkById(id)) etat.prevLinkStatus.delete(id);
    }
    function modOf(st) {
      if (!st || !st.up) return '—';
      if (st.kind === 'fh') return (st.budgets.ab.activeModulation || {}).id || '—';
      if (st.kind === 'blr') return (st.budgets.dl.activeModulation || {}).id || '—';
      if (st.kind === 'vsat' && st.result) return (st.result.forward.modcod || {}).id || '—';
      if (st.kind === 'd2d' && st.result) return st.result.dl.rate.cqi ? 'CQI ' + st.result.dl.rate.cqi.cqi + (st.result.dl.rate.reps > 1 ? ' ×' + st.result.dl.rate.reps : '') : '—';
      if (st.kind === 'cell' && st.cell) return st.cell.rate.cqi ? 'CQI ' + st.cell.rate.cqi.cqi : '—';
      return '';
    }

    return { antenneActive, celluleDe, azimutPanneau, expositionDe, faisceauxActifs, worst, rain, climate, interferenceOn, angDiff, HALF_TXT, oppHalf, resolveHalves, endName, interferenceAt, failed, PN, hw, deadHw, cableCut, isDead, faultOf, isHidden, revealedIssue, ifCablesOf, endDead, hiddenPointDb, downState, lowerMod, fhEnd, computeFh, computeBlr, recetteCfg, recetteOn, hash32, recU, recetteDelta, recetteVsat, linkName, vsatChain, satGeometryFor, computeSatellite, constellationOf, satHist, trackServing, clockTxt, isD2dTerm, d2dProfileOf, d2dDefaultSats, d2dConstellation, d2dMoving, d2dTermParams, ntnChip, reachUp, coreFrom, d2dCut, dirCap, computeFeeders, d2dSatGeometry, d2dBudget, computeD2d, coreThreshold, rateTxt, fhRadioEnd, fhLinkOfNode, faultCtx, healthSignature, worse, tirerPannes, recetteRows, recetteVerdict, recetteTol, bondsMesurables, calculReleve, comparaisonMesures, emetteursMesurables, predirePoint, comparaisonParcours, recepteurCouverture, seuilCouverture, preparerCouverture, couverture, recalageDe, recalagesEmetteur, journalCalc, comparaisonJournal, computeWired, computeAll, logLinkChanges, modOf, profilRapide, donneesKml };
  }

  /** État minimal d'un projet, pour un calcul sans interface. */
  function nouvelEtat(topo, opts = {}) {
    const evenements = [];
    return {
      topo,
      t: num(opts.t, 0),
      cable: 'ethernet',
      fhTx: [],
      suivi: { track: {}, hist: {}, vis: {} },
      prevLinkStatus: new Map(),
      reseau: null,
      analyse: null,
      evenements,
      evenement: (ev) => evenements.push(ev),
    };
  }
  /**
   * Calcule un projet complet sans interface. Le projet reçu n'est pas modifié.
   * @param {object} projet objet JSON (fichier, TP, exemple)
   * @param {object} opts pluieMmH (celle du projet par défaut), t (horloge, s)
   * @returns {object} { topo, liaisons [{ id, nom, medium, etat }], reseau, recette, mesures { lignes, stats } (relevés de terrain), parcours [{ parcours, comparaison }] (mesures en roulant), journaux [{ journal, analyse }] (journaux de supervision), bonds, emetteurs, evenements, ignores, avertissements }
   */
  function calculer(projet, opts = {}) {
    const { topo, ignores, avertissements } = MBV.Projet.lire(JSON.parse(JSON.stringify(projet)));
    if (Number.isFinite(opts.pluieMmH)) topo.settings.rainMmH = opts.pluieMmH;
    const etat = nouvelEtat(topo, opts);
    const mod = MBV.Projet.modele(etat);
    const mot = creer(etat, mod);
    mod.indexer();
    try {
      return calculerSuite(mot, topo, etat, ignores, avertissements);
    } finally {
      mod.desindexer();
    }
  }
  function calculerSuite(mot, topo, etat, ignores, avertissements) {
    mot.computeAll();
    return { topo, liaisons: topo.links.map((l) => ({ id: l.id, nom: mot.linkName(l), medium: l.medium, etat: l.state })), reseau: etat.analyse, recette: mot.recetteRows(), mesures: mot.comparaisonMesures(), parcours: ((topo.mesures && topo.mesures.parcours) || []).map((p) => ({ parcours: p, comparaison: mot.comparaisonParcours(p) })), journaux: ((topo.mesures && topo.mesures.journaux) || []).map((j) => ({ journal: j, analyse: mot.comparaisonJournal(j) })), bonds: mot.bondsMesurables(), emetteurs: mot.emetteursMesurables(), recalages: mot.emetteursMesurables().filter((e) => ((topo.mesures && topo.mesures.parcours) || []).some((p) => p.emetteur === e.id)).map((e) => ({ emetteur: e, possibles: mot.recalagesEmetteur(e.id), retenu: ((topo.mesures && topo.mesures.recalages) || []).find((r) => r.emetteur === e.id) || null })), evenements: etat.evenements, ignores, avertissements };
  }

  /**
   * Carte de couverture d'un projet complet, sans interface (le projet reçu n'est pas modifié), sur le réseau tel
   * que conçu (pannes réparées, coupures et dépointages retirés, ciel clair). o : options de preparerCouverture
   * (genre, emetteurs, emprise, margeKm, pasM, recepteurs, seuils). Rend le résultat de couverture, ou null sans
   * émetteur du genre demandé ; avertissements de la lecture du fichier ajoutés.
   */
  function couvertureProjet(projet, o = {}) {
    const c = preparerCouvertureProjet(projet, o);
    if (!c) return null;
    c.avancer();
    return c.resultat();
  }
  /**
   * Même carte calculée par tranches (dossier technique : la page reste utilisable) : { grille, avancer(nLignes),
   * resultat() } sur le réseau tel que conçu, null sans émetteur du genre demandé.
   */
  function preparerCouvertureProjet(projet, o = {}) {
    const { topo, avertissements } = MBV.Projet.lire(telQueConcu(projet));
    const etat = nouvelEtat(topo, {});
    const mod = MBV.Projet.modele(etat);
    const mot = creer(etat, mod);
    const c = mot.preparerCouverture(o);
    if (!c) return null;
    const indexe = (f) => (...a) => {
      mod.indexer();
      try {
        return f(...a);
      } finally {
        mod.desindexer();
      }
    };
    return {
      grille: c.grille,
      avancer: indexe(c.avancer),
      resultat: indexe(() => {
        const r = c.resultat();
        r.avertissements = avertissements.concat(r.avertissements);
        return r;
      }),
    };
  }

  /**
   * Export Google Earth d'un projet complet, sans interface (le projet reçu n'est pas modifié).
   * opts : telQueConcu (pannes réparées, coupures et dépointages retirés, ciel clair), pluieMmH, t,
   * fresnel (éléments 3D, par défaut), etiquettes (noms des sites, par défaut), date.
   * @returns {{ donnees: object, texte: string }} données de kml.js et fichier KML
   */
  function exporterKml(projet, opts = {}) {
    const j = opts.telQueConcu ? telQueConcu(projet) : JSON.parse(JSON.stringify(projet));
    const { topo } = MBV.Projet.lire(j);
    if (Number.isFinite(opts.pluieMmH) && !opts.telQueConcu) topo.settings.rainMmH = opts.pluieMmH;
    const etat = nouvelEtat(topo, opts);
    const mod = MBV.Projet.modele(etat);
    const mot = creer(etat, mod);
    mot.computeAll();
    const donnees = Object.assign(mot.donneesKml({ fresnel: opts.fresnel }), { etiquettes: opts.etiquettes !== false, date: opts.date || '' });
    if (opts.telQueConcu) donnees.description = 'Réseau tel que conçu (sans panne, coupure ni dépointage, ciel clair).';
    // Cartes de couverture (opts.couverture : { genres, pasM, pointsMax, mode, hors, opacite }) : images jointes au KMZ
    const fichiers = [];
    if (opts.couverture) {
      const c = opts.couverture;
      donnees.couvertures = [];
      mod.indexer();
      try {
        for (const genre of c.genres || ['gnodeb', 'blrBts']) {
          const r = mot.couverture({ genre, pasM: c.pasM, pointsMax: c.pointsMax });
          if (!r) continue;
          const k = couvertureVersKml(r, Object.assign({}, c, { indice: fichiers.length + 1 }));
          donnees.couvertures.push(k.donnee);
          fichiers.push(k.fichier);
          for (const a of r.avertissements) donnees.avertissements.push('Couverture : ' + a);
        }
      } finally {
        mod.desindexer();
      }
    }
    return { donnees, texte: MBV.Kml.ecrire(donnees), fichiers };
  }
  /**
   * Carte de couverture → élément de Google Earth (GroundOverlay) et image du KMZ. o : { mode (défaut 'niveau'), hors,
   * opacite (défaut 0,6), indice }. Rend { donnee (pour Kml.ecrire, couvertures), fichier { nom, octets } }.
   */
  function couvertureVersKml(r, o = {}) {
    const CA = MBV.Carte;
    const mode = o.mode || 'niveau';
    const im = CA.couverturePng({ resultat: r, mode, hors: o.hors });
    const G = r.grille;
    const leg = CA.legendeCouverture(G, mode, r);
    const st = r.stats;
    const techno = G.genre === 'blrBts' ? 'stations BLR' : 'cellules 4G / 5G';
    const nom = `couverture-${o.indice || 1}-${G.genre === 'blrBts' ? 'blr' : 'cellules'}.png`;
    const description = `<b>${MBV.Kml.echapper(leg.titre)}</b> (${techno}, ${MBV.Kml.echapper(CA.MODES_COUVERTURE[mode] || mode)})<br>${leg.lignes.map((l) => `<span style="background:${l.couleur};display:inline-block;width:12px;height:12px"></span> ${MBV.Kml.echapper(l.texte)}`).join('<br>')}<br>Pas de la grille ${G.pasM} m · ${fmt(st.partCouverte * 100, 1)} % de la zone couverte · ${G.emetteurs.length} émetteur(s) : ${G.emetteurs.map((e) => MBV.Kml.echapper(e.nom)).join(', ')} · récepteur : ${MBV.Kml.echapper(G.emetteurs[0].recepteur.nom)} · sans pluie${G.emetteurs.some((e) => e.recalage) ? ' · modèle recalé sur les mesures de terrain' : ''}.`;
    return { donnee: { nom: `Couverture des ${techno} — ${CA.MODES_COUVERTURE[mode] || mode}`, fichier: nom, emprise: im.emprise, opacite: Number.isFinite(o.opacite) ? o.opacite : 0.6, description }, fichier: { nom, octets: im.octets } };
  }

  /* ------------------------------------------------------------------
   * Révisions du projet (format 8, phase 6, étape 1) : réseau « tel que conçu », résultats figés
   * ------------------------------------------------------------------ */
  /**
   * Projet au format de fichier → copie « telle que conçue » : pannes réparées exactement (réglages d'origine),
   * équipements en panne, coupures et dépointages retirés, ciel clair ; sans révisions ni en-tête d'application.
   * Même réseau que le dossier technique (withDesignNetwork de app.js). L'objet reçu n'est pas modifié.
   */
  function telQueConcu(json) {
    const j = JSON.parse(JSON.stringify(json));
    delete j.revisions;
    delete j.application;
    for (const o of (j.nodes || []).concat(j.links || [])) {
      if (!o || !o.props) continue;
      if (o.props.fault && MBV.Pannes) MBV.Pannes.repair(o);
      delete o.props.failed;
      delete o.props.cut;
      if (o.props.azErrDeg !== undefined) o.props.azErrDeg = 0;
    }
    j.settings = Object.assign({}, j.settings, { rainMmH: 0 });
    return j;
  }
  /** Projet → même projet relu et réécrit par cette version (réglages par défaut complétés), tel que conçu : base des comparaisons. */
  function normaliser(json) {
    return telQueConcu(MBV.Projet.ecrire(MBV.Projet.lire(telQueConcu(json)).topo));
  }
  const arr = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
  const nomMod = (m) => (m ? (typeof m === 'string' ? m : m.id || m.label || null) : null);
  const MEDIA_RADIO = ['fh', 'blr', 'vsat', 'feeder', 'd2d', 'cell'];
  /**
   * Résultats principaux d'un projet tel que conçu (ciel clair) : par liaison radio, statut, débit et valeurs par sens
   * (FH / BLR : RSL, marge, modulation maximale, débit, disponibilité ; VSAT : Es/N0, marge, MODCOD, débit, RTT) ; par service, statut et débit.
   * Aucune panne n'y figure (réseau tel que conçu).
   */
  function resultatsRevision(json) {
    const r = calculer(telQueConcu(json), {});
    const liaisons = r.liaisons
      .filter((l) => MEDIA_RADIO.includes(l.medium))
      .map((l) => {
        const e = l.etat || {};
        const v = {};
        if (e.budgets && (l.medium === 'fh' || l.medium === 'blr'))
          for (const s of Object.keys(e.budgets)) {
            const b = e.budgets[s] || {};
            v['rsl_' + s] = arr(b.rsl);
            v['marge_' + s] = arr(b.fadeMarginRef);
            v['modulation_' + s] = nomMod(b.maxModulation);
            v['debit_' + s] = arr(b.capacityMbps, 1);
            const a = e.availability && e.availability[s];
            if (a && a.nominal) v['dispo_' + s] = arr(a.nominal.availPct, 5);
          }
        const res = e.result;
        if (res && res.forward) {
          for (const [s, k] of [['aller', 'forward'], ['retour', 'ret']]) {
            const x = res[k];
            if (!x) continue;
            v['esn0_' + s] = arr(x.esn0);
            v['marge_' + s] = arr(x.marginDb);
            v['modcod_' + s] = nomMod(x.modcod);
            v['debit_' + s] = arr(x.throughputMbps, 1);
          }
          if (res.latency) v.rtt = arr(res.latency.rttMs, 1);
        }
        if (Number.isFinite(e.cnDb)) v.cn = arr(e.cnDb);
        return { id: l.id, nom: l.nom, medium: l.medium, statut: e.status || null, debitMbps: arr(e.capacityMbps, 1), distanceKm: arr(e.distanceKm, 3), valeurs: v };
      });
    const services = ((r.reseau && r.reseau.flows) || []).map((f) => ({ id: f.id, nom: f.name, statut: f.status, debitMbps: arr(f.deliveredMbps, 1), rttMs: arr(f.rttMs, 1) }));
    return { liaisons, services };
  }
  /**
   * Fige une révision du projet (format de fichier, révisions comprises ou non).
   * @param {object} o indice (obligatoire), objet, auteur (visa « établi par »), fonction, date (ISO, maintenant par défaut)
   */
  function figerRevision(json, o = {}) {
    const projet = telQueConcu(json);
    const date = o.date || new Date().toISOString();
    const r = { indice: o.indice, date, auteur: o.auteur || '', objet: o.objet || '', moteur: VERSION, methodes: methodes(projet.settings || {}), projet, resultats: resultatsRevision(projet), visas: [] };
    r.empreinte = MBV.Projet.empreinteRevision(r); // contenu scellé (phase 6, étape 3)
    // Visa « établi par » : l'auteur, s'il est nommé (phase 6, étape 2)
    if (r.auteur) MBV.Projet.viserRevision(r, { nom: r.auteur, fonction: o.fonction, date });
    return r;
  }
  const NORMALISEES = new WeakMap(); // projet figé → normalisé (une révision ne change jamais)
  /** Empreinte du projet tel que conçu, normalisé (dossier de travail, phase 6, étape 3) : pannes, coupures et pluie n'y entrent pas. */
  function empreinteProjet(json) {
    return MBV.Projet.sha256('mbv-projet-1\n' + MBV.Projet.canonique(normaliser(json)));
  }
  /** Différences entre la dernière révision et le projet (format de fichier) : { derniere, differences } ; derniere null sans révision. */
  function etatRevisions(json) {
    const revs = Array.isArray(json.revisions) ? json.revisions : [];
    const derniere = revs[revs.length - 1] || null;
    if (!derniere) return { derniere: null, differences: [] };
    let base = NORMALISEES.get(derniere.projet);
    if (!base) NORMALISEES.set(derniere.projet, (base = normaliser(derniere.projet)));
    return { derniere, differences: MBV.Projet.differences(base, normaliser(json)) };
  }

  /* --- Vérification d'un projet reçu (phase 6, étape 5) : intégrité, signatures, recalcul --- */
  /** Écart admis entre une valeur figée et la même valeur recalculée (unité d'arrondi de resultatsRevision). */
  const TOLERANCE_VERIF = (cle) => (/^dispo_/.test(cle) ? 1e-5 : /^(debit|rtt|debitMbps|rttMs)/.test(cle) ? 0.1 : cle === 'distanceKm' ? 0.001 : 0.01);
  /** Compare les résultats figés d'une révision à ceux recalculés : liste d'écarts { quoi, nom, cle, fige, calcule }. */
  function comparerResultats(fige, calc) {
    const ecarts = [];
    const egal = (cle, a, b) => (a === null || a === undefined ? b === null || b === undefined : typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= TOLERANCE_VERIF(cle) + 1e-9 : a === b);
    const comparer = (quoi, A, B, champs) => {
      const parId = new Map((B || []).map((x) => [x.id, x]));
      for (const a of A || []) {
        const b = parId.get(a.id);
        if (!b) {
          ecarts.push({ quoi, nom: a.nom, cle: '', fige: 'présent', calcule: 'absent' });
          continue;
        }
        parId.delete(a.id);
        for (const c of champs) if (!egal(c, a[c], b[c])) ecarts.push({ quoi, nom: a.nom, cle: c, fige: a[c], calcule: b[c] });
        if (a.valeurs || b.valeurs) for (const c of new Set(Object.keys(a.valeurs || {}).concat(Object.keys(b.valeurs || {})))) if (!egal(c, (a.valeurs || {})[c], (b.valeurs || {})[c])) ecarts.push({ quoi, nom: a.nom, cle: c, fige: (a.valeurs || {})[c], calcule: (b.valeurs || {})[c] });
      }
      for (const b of parId.values()) ecarts.push({ quoi, nom: b.nom, cle: '', fige: 'absent', calcule: 'présent' });
    };
    comparer('liaison', fige && fige.liaisons, calc.liaisons, ['statut', 'debitMbps', 'distanceKm']);
    comparer('service', fige && fige.services, calc.services, ['statut', 'debitMbps', 'rttMs']);
    return ecarts;
  }
  /**
   * Vérifie un projet reçu (objet du fichier), sans le modifier ni le charger :
   * pour chaque révision, intégrité (empreinte), signatures des visas (et clés reconnues), authenticité
   * (`authenticite` : visas signés par des clés reconnues ; approbation sans telle signature = à examiner), recalcul des résultats
   * par ce moteur ; pour le projet, modifications depuis le dernier indice et empreinte.
   * @param {object} o subtle (WebCrypto : sans lui, signatures non vérifiées), cles [{ nom, fonction, id }], recalcul (true par défaut)
   * @returns {Promise<object>} rapport ; verdict 'conforme' | 'a-examiner' | 'non-conforme' (et 'illisible' si le fichier ne se lit pas)
   */
  async function verifierProjet(entree, o = {}) {
    const PJ = MBV.Projet;
    let lu;
    try {
      lu = PJ.lire(JSON.parse(JSON.stringify(entree)));
    } catch (e) {
      return { verdict: 'illisible', erreur: e.message, revisions: [], avertissements: [] };
    }
    const cles = o.cles || [];
    const brutes = entree && Array.isArray(entree.revisions) ? entree.revisions.length : 0;
    const revs = lu.topo.revisions || [];
    const rapport = {
      verdict: 'conforme',
      fichier: { version: entree.version, application: entree.application || null, titre: (lu.topo.settings && lu.topo.settings.title) || '' },
      moteur: VERSION,
      avertissements: lu.avertissements.slice(),
      ecartees: brutes - revs.length,
      revisions: [],
      projet: null,
    };
    for (const r of revs) {
      const x = { indice: r.indice, date: r.date, auteur: r.auteur, statut: PJ.statutRevision(r), moteur: r.moteur, intacte: PJ.revisionIntacte(r), empreinte: r.empreinte || '', empreinteVisee: PJ.empreinteVisee(r), visas: [], authenticite: { visas: 0, signes: 0, reconnus: 0, etablie: false, notes: [] }, recalcul: null, problemes: [], remarques: [] };
      const sig = o.subtle ? await PJ.verifierRevision(r, o.subtle) : (r.visas || []).map((v) => (v.signature ? 'non vérifiée' : null));
      (r.visas || []).forEach((v, i) => {
        const k = v.signature ? cles.find((c) => c.id === v.signature.id) : null;
        x.visas.push({ role: v.role, nom: v.nom, fonction: v.fonction || '', date: v.date, signature: sig[i], cle: v.signature ? v.signature.id : '', reconnue: k ? k.nom : null, nomConcorde: k ? PJ.memeNomPersonne(k.nom, v.nom) : null });
        if (sig[i] === 'invalide') x.problemes.push(`signature du visa « ${PJ.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » invalide`);
        else if (sig[i] === 'non vérifiée') x.remarques.push(`signature du visa « ${PJ.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » non vérifiée (cryptographie indisponible)`);
        else if (sig[i] === 'valide' && cles.length && !k) x.remarques.push(`visa « ${PJ.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » signé par une clé inconnue`);
        else if (k && !x.visas[i].nomConcorde) x.problemes.push(`visa « ${PJ.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » signé par la clé de ${k.nom}`);
        // Authenticité : l'empreinte prouve l'intégrité, pas l'auteur. Seule une signature valide d'une clé
        // reconnue, au nom de la personne, établit l'identité ; l'approbation (qui fait foi) l'exige.
        const libelle = `${PJ.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom}`;
        if (!v.signature) {
          x.authenticite.notes.push(`visa « ${libelle} » non signé : identité non établie`);
          if (v.role === 'approuve') x.remarques.push(`approbation de « ${v.nom} » sans signature électronique : à confirmer auprès de l’approbateur`);
        } else if (sig[i] === 'valide' && !k) {
          if (!cles.length) x.authenticite.notes.push(`visa « ${libelle} » signé par une clé que ce poste ne connaît pas`);
          if (v.role === 'approuve' && !cles.length) x.remarques.push(`approbation de « ${v.nom} » signée par une clé que ce poste ne connaît pas : importez la clé publique de l’approbateur`);
        }
      });
      const reconnus = x.visas.filter((v) => v.signature === 'valide' && v.reconnue && v.nomConcorde).length;
      Object.assign(x.authenticite, { visas: x.visas.length, signes: x.visas.filter((v) => v.signature === 'valide').length, reconnus, etablie: x.visas.length > 0 && reconnus === x.visas.length });
      if (x.intacte === false) x.problemes.push('contenu modifié en dehors de l’application (empreinte différente)');
      else if (x.intacte === null) x.remarques.push('révision sans empreinte (figée avant le scellement)');
      if (o.recalcul !== false) {
        const calc = resultatsRevision(r.projet);
        const ecarts = comparerResultats(r.resultats, calc);
        const lr = PJ.lire(telQueConcu(r.projet));
        const m = methodes(lr.topo.settings || {});
        const methodesChangees = Object.keys(Object.assign({}, r.methodes, m)).filter((k) => JSON.stringify((r.methodes || {})[k]) !== JSON.stringify(m[k]));
        const ev = calculer(telQueConcu(r.projet), {}).evenements || [];
        x.recalcul = { ecarts, memeMoteur: r.moteur === VERSION, methodesChangees, avertissements: ev.filter((e) => e.niveau === 'warn' || e.niveau === 'error').map((e) => e.texte).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20) };
        if (ecarts.length) (x.recalcul.memeMoteur && !methodesChangees.length && !x.recalcul.avertissements.length ? x.problemes : x.remarques).push(`${ecarts.length} écart(s) entre les résultats figés et le recalcul${x.recalcul.memeMoteur ? '' : ` (moteur ${r.moteur} → ${VERSION})`}`);
      }
      x.verdict = x.problemes.length ? 'non-conforme' : x.remarques.length ? 'a-examiner' : 'conforme';
      rapport.revisions.push(x);
    }
    const e = etatRevisions(PJ.ecrire(lu.topo));
    rapport.projet = { empreinte: empreinteProjet(PJ.ecrire(lu.topo)), derniere: e.derniere ? e.derniere.indice : null, modifications: e.differences.length, texte: PJ.texteDifferences(e.differences, 30) };
    const v = rapport.revisions.map((x) => x.verdict);
    rapport.verdict = rapport.ecartees > 0 || v.includes('non-conforme') ? 'non-conforme' : v.includes('a-examiner') || !revs.length ? 'a-examiner' : 'conforme';
    return rapport;
  }
  /** Cherche une empreinte saisie (complète ou ses 8 premiers caractères au moins) dans un rapport : [{ genre, indice }]. */
  function chercherEmpreinte(rapport, texte) {
    const h = MBV.Projet.lireEmpreinteSaisie(texte);
    if (!h) return [];
    const out = [];
    for (const x of rapport.revisions || []) {
      if (x.empreinteVisee.startsWith(h)) out.push({ genre: 'indice visé', indice: x.indice, statut: x.statut });
      if (x.empreinte && x.empreinte.startsWith(h)) out.push({ genre: 'contenu figé', indice: x.indice, statut: x.statut });
    }
    if (rapport.projet && rapport.projet.empreinte.startsWith(h)) out.push({ genre: 'projet (dossier de travail)', indice: null });
    return out;
  }

  MBV.Moteur = { TOLERANCE_VERIF, comparerResultats, verifierProjet, chercherEmpreinte, VERSION, METHODES, METHODES_UIT, methodes, rhoP836, C_KM_MS, STATUS_RANK, RECETTE_TOL, RECETTE_ECART_MAX, D2D_MEDIA, creer, nouvelEtat, calculer, exporterKml, couvertureVersKml, couvertureProjet, preparerCouvertureProjet, telQueConcu, normaliser, resultatsRevision, figerRevision, etatRevisions, empreinteProjet, verdictRecette: recetteVerdict };
})(typeof window !== 'undefined' ? window : globalThis);
