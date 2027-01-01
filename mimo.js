/**
 * mimo.js — Antennes actives Massive MIMO (réseau d'antennes, formation de faisceau), sans page ni réseau
 * MicroWave, BLR & VSAT Lab — phase « Massive MIMO », étape 1
 *
 * Modèle du panneau d'antennes d'une station de base 5G NR (gNodeB) ou BLR / FWA :
 *   - diagramme d'un élément rayonnant : 3GPP TR 38.901 V17 § 7.3, tableau 7.3-1
 *     (θ3dB = φ3dB = 65°, SLAV = Amax = 30 dB, GE,max = 8 dBi) ;
 *   - panneau rectangulaire uniforme (URA) : M lignes × N colonnes d'éléments par polarisation,
 *     double polarisation croisée ±45° (P = 2), pas dH et dV en longueurs d'onde ;
 *   - émetteurs-récepteurs (TRX, « ports ») : chacun alimente un sous-réseau de kV × kH éléments.
 *     Mode « fixe » (FR1 : 8T8R, 32T32R, 64T64R) : déphasage fixe dans le sous-réseau (inclinaison
 *     électrique), formation de faisceau NUMÉRIQUE entre les ports. Mode « hybride » (FR2, 26 GHz) :
 *     déphaseurs analogiques à chaque élément (le sous-réseau suit le faisceau) et numérique entre ports ;
 *   - gain dans une direction : G = GE,max + A″(θ″, φ″) + 10·log10 |AF|² − pertes, poids de norme 1
 *     (|AF|² ≤ Ne : nombre d'éléments par polarisation) ;
 *   - inclinaison mécanique (rotation du panneau), pointage du faisceau (azimut, élévation) ;
 *   - caractéristiques mesurées sur le diagramme : gain maximal et sa direction, ouvertures à 3 dB
 *     horizontale et verticale, premier lobe secondaire, lobes de réseau (« grating lobes ») ;
 *   - faisceaux de balayage SSB (TS 38.213 § 4.1 : 8 en FR1 à 3,5 GHz, 64 en FR2) et leur enveloppe ;
 *   - livre de codes de type I (TS 38.214 § 5.2.2.2.1 : faisceaux DFT suréchantillonnés O1, O2),
 *     meilleur faisceau vers une direction et perte de quantification ;
 *   - étapes de calcul pas à pas étiquetées par niveau (bac, licence, master).
 *
 * Repère : x = axe du panneau (devant), y = horizontale vers la droite, z = verticale vers le haut.
 * Directions (azDeg, elDeg) : azimut relatif à l'axe du panneau (positif à droite), élévation positive
 * vers le haut (un terminal au sol est vu sous une élévation négative). Inclinaisons (mécanique,
 * électrique) positives vers le BAS, comme sur le terrain.
 * Étape 2 : cellule 5G NR à antenne active (celluleNr : propagation 3GPP TR 38.901, SS-RSRP par les faisceaux
 * SSB, débit par le faisceau de trafic du livre de codes) et gain vers un terminal (gainsVers). Fonctionne sous Node.
 */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  const RAD = Math.PI / 180;
  const C = 299792458;

  /** Élément rayonnant : 3GPP TR 38.901 tableau 7.3-1. */
  const ELEMENT = { gMaxDbi: 8, theta3dB: 65, phi3dB: 65, slaV: 30, aMax: 30 };

  /**
   * Configurations types. trxV × trxH ports par polarisation, chacun relié à kV × kH éléments ;
   * pol = 2 (±45°). Mode 'fixe' : sous-réseau à inclinaison électrique fixe ; 'hybride' : déphaseurs
   * analogiques par élément. pertesDb : alimentation et couplage mutuel (valeur typique, réglable).
   */
  const CONFIGS = [
    { id: '8T8R', libelle: '8T8R : 4 colonnes × 2 polarisations (antenne « intelligente » FR1)', mode: 'fixe', trxV: 1, trxH: 4, kV: 8, kH: 1, pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5, puissanceW: 160, pertesDb: 2, inclinaisonElecDeg: 6 },
    { id: '32T32R', libelle: '32T32R : 192 éléments, 2 rangées de ports × 8 colonnes', mode: 'fixe', trxV: 2, trxH: 8, kV: 6, kH: 1, pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5, puissanceW: 200, pertesDb: 2, inclinaisonElecDeg: 6 },
    { id: '64T64R', libelle: '64T64R : 192 éléments, 4 rangées de ports × 8 colonnes', mode: 'fixe', trxV: 4, trxH: 8, kV: 3, kH: 1, pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5, puissanceW: 200, pertesDb: 2, inclinaisonElecDeg: 6 },
    { id: 'mmw-384', libelle: '26 GHz hybride : 384 éléments, 4 TRX (2 sous-panneaux × 2 polarisations)', mode: 'hybride', trxV: 1, trxH: 2, kV: 16, kH: 6, pol: 2, dH: 0.5, dV: 0.5, fGHz: 26, puissanceW: 4, pertesDb: 3, inclinaisonElecDeg: 0 },
  ];
  /** Bornes d'une configuration personnalisée. */
  const BORNES = { trxV: [1, 8], trxH: [1, 16], kV: [1, 16], kH: [1, 8], pol: [1, 2], dH: [0.3, 1.5], dV: [0.3, 1.5], fGHz: [0.4, 100], puissanceW: [0.01, 1000], pertesDb: [0, 10], inclinaisonElecDeg: [-15, 30], lignes: [1, 32], colonnes: [1, 32] };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fmt = (v, d = 1) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const s = Number(v).toFixed(d).replace('.', ',');
    return s.startsWith('-') ? '−' + s.slice(1) : s;
  };
  const st = (niveau, label, formula, substituted, value, unit, note) => ({ label, formula, substituted, value, unit, note: note || '', niveau });

  /**
   * Configuration complète (copie) : identifiant d'une configuration type ou objet (personnalisée).
   * Ajoute lignes, colonnes, Ne (éléments par polarisation), ports (par polarisation), nTrx, λ (m).
   * Lève une erreur si une valeur est hors des bornes.
   */
  function config(c) {
    const base = typeof c === 'string' ? CONFIGS.find((x) => x.id === c) : c;
    if (!base) throw new Error('Configuration d’antenne active inconnue : ' + c);
    const k = Object.assign({ mode: 'fixe', pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5, puissanceW: 200, pertesDb: 2, inclinaisonElecDeg: 6 }, base);
    for (const p of ['trxV', 'trxH', 'kV', 'kH', 'pol']) {
      if (!Number.isInteger(k[p])) throw new Error(`Antenne active : ${p} doit être un nombre entier`);
    }
    for (const p of Object.keys(BORNES)) {
      if (p === 'lignes' || p === 'colonnes') continue;
      const v = k[p];
      if (!Number.isFinite(v) || v < BORNES[p][0] || v > BORNES[p][1]) throw new Error(`Antenne active : ${p} = ${v} hors de [${BORNES[p][0]} ; ${BORNES[p][1]}]`);
    }
    if (k.mode !== 'fixe' && k.mode !== 'hybride') throw new Error('Antenne active : mode « fixe » ou « hybride »');
    k.lignes = k.trxV * k.kV;
    k.colonnes = k.trxH * k.kH;
    if (k.lignes > BORNES.lignes[1] || k.colonnes > BORNES.colonnes[1]) throw new Error(`Antenne active : ${k.lignes} lignes × ${k.colonnes} colonnes (32 × 32 au plus)`);
    k.ne = k.lignes * k.colonnes;
    k.ports = k.trxV * k.trxH;
    k.nTrx = k.ports * k.pol;
    k.lambdaM = C / (k.fGHz * 1e9);
    if (!k.id) k.id = 'personnalisee';
    if (!k.libelle) k.libelle = `Personnalisée : ${k.nTrx}T${k.nTrx}R, ${k.ne * k.pol} éléments`;
    return k;
  }

  /** Diagramme de l'élément (dB, ≤ 0) en coordonnées du panneau : θ″ zénithal (90° = axe), φ″ azimut. */
  function element(thetaDeg, phiDeg, el = ELEMENT) {
    const aV = -Math.min(12 * Math.pow((thetaDeg - 90) / el.theta3dB, 2), el.slaV);
    const aH = -Math.min(12 * Math.pow(phiDeg / el.phi3dB, 2), el.aMax);
    return -Math.min(-(aV + aH), el.aMax);
  }

  /** Vecteur unitaire (repère du site, panneau non incliné) d'une direction (azDeg, elDeg). */
  function vecteur(azDeg, elDeg) {
    const a = azDeg * RAD;
    const e = elDeg * RAD;
    return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  }
  /** Direction dans le repère du panneau incliné mécaniquement de β vers le bas. */
  function versPanneau(v, inclinaisonMecaDeg) {
    const b = (inclinaisonMecaDeg || 0) * RAD;
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    return [v[0] * cb - v[2] * sb, v[1], v[0] * sb + v[2] * cb];
  }
  /** Angles 3GPP (θ″, φ″ en degrés) d'un vecteur du repère du panneau. */
  function angles(d) {
    return { theta: Math.acos(clamp(d[2], -1, 1)) / RAD, phi: Math.atan2(d[1], d[0]) / RAD };
  }

  /**
   * Poids du panneau (une polarisation) : tableau { y, z, re, im } (positions en λ, centrées).
   * reglage : { pointage?: { azDeg, elDeg } (repère du site), inclinaisonMecaDeg?, inclinaisonElecDeg?,
   *             numerique?: { u, v } (cosinus directeurs imposés aux ports : livre de codes),
   *             analogique?: { u, v } (imposés aux sous-réseaux hybrides), actifs?: [booléen par port],
   *             phasesDeg?: [erreur de phase de chaque voie d'émission, en degrés] (panneau décalibré) }.
   * Sans pointage : faisceau dans l'axe, incliné électriquement.
   */
  function poids(cfg, reglage = {}) {
    const k = cfg.ne ? cfg : config(cfg);
    const tiltE = reglage.inclinaisonElecDeg !== undefined ? reglage.inclinaisonElecDeg : k.inclinaisonElecDeg;
    // Sous-réseau à inclinaison fixe : visée électrique vers −tiltE dans le repère du panneau
    const vFixe = -Math.sin(tiltE * RAD);
    let u0 = 0;
    let v0 = vFixe;
    if (reglage.pointage) {
      const d = versPanneau(vecteur(reglage.pointage.azDeg, reglage.pointage.elDeg), reglage.inclinaisonMecaDeg);
      u0 = d[1];
      v0 = d[2];
    }
    let ua = 0;
    let va = vFixe;
    if (k.mode === 'hybride') {
      ua = reglage.analogique ? reglage.analogique.u : u0;
      va = reglage.analogique ? reglage.analogique.v : v0;
    }
    const ud = reglage.numerique ? reglage.numerique.u : u0;
    const vd = reglage.numerique ? reglage.numerique.v : v0;
    const y0 = ((k.colonnes - 1) * k.dH) / 2;
    const z0 = ((k.lignes - 1) * k.dV) / 2;
    const actifs = reglage.actifs || null;
    const w = [];
    let n2 = 0;
    for (let pV = 0; pV < k.trxV; pV++)
      for (let pH = 0; pH < k.trxH; pH++) {
        const port = pV * k.trxH + pH;
        const on = !actifs || actifs[port] !== false;
        const zc = (pV * k.kV + (k.kV - 1) / 2) * k.dV - z0;
        const yc = (pH * k.kH + (k.kH - 1) / 2) * k.dH - y0;
        for (let iV = 0; iV < k.kV; iV++)
          for (let iH = 0; iH < k.kH; iH++) {
            const z = (pV * k.kV + iV) * k.dV - z0;
            const y = (pH * k.kH + iH) * k.dH - y0;
            const ph = -2 * Math.PI * ((y - yc) * ua + (z - zc) * va + yc * ud + zc * vd) + (reglage.phasesDeg ? (reglage.phasesDeg[port] || 0) * RAD : 0);
            w.push({ y, z, re: on ? Math.cos(ph) : 0, im: on ? Math.sin(ph) : 0 });
            n2++;
          }
      }
    // Norme 1 sur l'ensemble des éléments, voies éteintes comprises : chaque voie garde sa puissance ;
    // une voie éteinte retire la sienne et sa part du gain cohérent (PIRE − 20·log(N / (N − 1)))
    const s = 1 / Math.sqrt(n2);
    for (const e of w) {
      e.re *= s;
      e.im *= s;
    }
    return w;
  }

  /** |AF|² dans la direction du panneau d (cosinus directeurs d[1] = u, d[2] = v). */
  function facteurReseau2(w, d) {
    let re = 0;
    let im = 0;
    const u = d[1];
    const v = d[2];
    for (const e of w) {
      const ph = 2 * Math.PI * (e.y * u + e.z * v);
      const c = Math.cos(ph);
      const s = Math.sin(ph);
      re += e.re * c - e.im * s;
      im += e.re * s + e.im * c;
    }
    return re * re + im * im;
  }

  /**
   * Gain (dBi) dans une direction du site { azDeg, elDeg }.
   * reglage : voir poids(), plus pertesDb (sinon celles de la configuration) ; w : poids déjà calculés.
   */
  function gainDbi(cfg, dir, reglage = {}, w) {
    const k = cfg.ne ? cfg : config(cfg);
    const ww = w || poids(k, reglage);
    const d = versPanneau(vecteur(dir.azDeg, dir.elDeg), reglage.inclinaisonMecaDeg);
    const a = angles(d);
    const af2 = facteurReseau2(ww, d);
    const pertes = reglage.pertesDb !== undefined ? reglage.pertesDb : k.pertesDb;
    return ELEMENT.gMaxDbi + element(a.theta, a.phi) + 10 * Math.log10(Math.max(af2, 1e-30)) - pertes;
  }

  /** Gain dans l'axe électrique (faisceau non dépointé, sans perte de sous-réseau) : GE,max + 10·log Ne − pertes. */
  function gainAxeDbi(cfg, pertesDb) {
    const k = cfg.ne ? cfg : config(cfg);
    return ELEMENT.gMaxDbi + 10 * Math.log10(k.ne) - (pertesDb !== undefined ? pertesDb : k.pertesDb);
  }

  /**
   * Coupe du diagramme : 'H' (azimut de −180 à 180° à l'élévation elDeg) ou 'V' (élévation de −90 à 90°
   * à l'azimut azDeg). Rend [{ angle, gainDbi }].
   */
  function coupe(cfg, reglage, sens, { azDeg = 0, elDeg = 0, pas = 0.5 } = {}, w) {
    const k = cfg.ne ? cfg : config(cfg);
    const ww = w || poids(k, reglage);
    const out = [];
    if (sens === 'H') for (let a = -180; a <= 180 + 1e-9; a += pas) out.push({ angle: a, gainDbi: gainDbi(k, { azDeg: a, elDeg }, reglage, ww) });
    else for (let e = -90; e <= 90 + 1e-9; e += pas) out.push({ angle: e, gainDbi: gainDbi(k, { azDeg, elDeg: e }, reglage, ww) });
    return out;
  }

  /** Recherche locale du maximum autour d'une direction (pas de 1°, 0,25°, 0,05°, 0,01°). */
  function maximum(k, reglage, w, depart) {
    let az = depart.azDeg;
    let el = depart.elDeg;
    let g = gainDbi(k, { azDeg: az, elDeg: el }, reglage, w);
    for (const p of [1, 0.25, 0.05, 0.01]) {
      let mieux = true;
      let n = 0;
      while (mieux && n++ < 200) {
        mieux = false;
        for (const [da, de] of [[p, 0], [-p, 0], [0, p], [0, -p]]) {
          const a2 = az + da;
          const e2 = clamp(el + de, -90, 90);
          const g2 = gainDbi(k, { azDeg: a2, elDeg: e2 }, reglage, w);
          if (g2 > g + 1e-12) {
            g = g2;
            az = a2;
            el = e2;
            mieux = true;
          }
        }
      }
    }
    return { azDeg: az, elDeg: el, gainDbi: g };
  }

  /** Maximum sur tout le demi-espace avant (grille de 2°, puis recherche locale ; aussi depuis la visée). */
  function maximumGlobal(k, reglage, w, vise) {
    let best = { azDeg: 0, elDeg: 0, gainDbi: -Infinity };
    for (let az = -90; az <= 90; az += 2)
      for (let el = -88; el <= 88; el += 2) {
        const g = gainDbi(k, { azDeg: az, elDeg: el }, reglage, w);
        if (g > best.gainDbi) best = { azDeg: az, elDeg: el, gainDbi: g };
      }
    const a = maximum(k, reglage, w, best);
    const b = maximum(k, reglage, w, vise);
    return b.gainDbi >= a.gainDbi - 1e-9 ? b : a;
  }
  /** Angle (°) entre deux directions. */
  function ecartDeg(a, b) {
    const u = vecteur(a.azDeg, a.elDeg);
    const v = vecteur(b.azDeg, b.elDeg);
    return Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1)) / RAD;
  }

  /** Demi-ouverture à 3 dB d'un côté (pas fin, interpolation linéaire) ; null si non atteinte avant 90°. */
  function demiOuverture(f, g0) {
    const pas = 0.02;
    let prev = g0;
    for (let x = pas; x <= 90; x += pas) {
      const g = f(x);
      if (g <= g0 - 3) return x - pas + (pas * (prev - (g0 - 3))) / (prev - g);
      prev = g;
    }
    return null;
  }

  /**
   * Lobes d'une coupe : le lobe principal est délimité par les premiers minima de part et d'autre du
   * maximum ; rend le plus fort lobe hors du lobe principal (dB relatifs) et sa position.
   */
  function lobes(points, angle0) {
    let i0 = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].angle - angle0) < Math.abs(points[i0].angle - angle0)) i0 = i;
    // Remonter au maximum le plus proche
    while (i0 > 0 && points[i0 - 1].gainDbi > points[i0].gainDbi) i0--;
    while (i0 < points.length - 1 && points[i0 + 1].gainDbi > points[i0].gainDbi) i0++;
    let g = i0;
    while (g > 0 && points[g - 1].gainDbi < points[g].gainDbi) g--;
    let d = i0;
    while (d < points.length - 1 && points[d + 1].gainDbi < points[d].gainDbi) d++;
    let best = null;
    for (let i = 1; i < points.length - 1; i++) {
      if (i >= g && i <= d) continue;
      const p = points[i];
      if (p.gainDbi >= points[i - 1].gainDbi && p.gainDbi >= points[i + 1].gainDbi && (!best || p.gainDbi > best.gainDbi)) best = p;
    }
    return best ? { angle: best.angle, relatifDb: best.gainDbi - points[i0].gainDbi } : null;
  }

  /** Seuil (dB relatifs) au-delà duquel un lobe secondaire est un lobe de réseau. */
  const SEUIL_LOBE_RESEAU_DB = -6;

  /**
   * Caractéristiques du faisceau : { gainVise (dBi dans la direction visée), max { azDeg, elDeg, gainDbi },
   * ecartDeg (visée ↔ maximum), faisceauForme, gainAxe, pertePointageDb, ouvertureH, ouvertureV,
   * lobeH, lobeV { angle, relatifDb } | null, lobeReseau (booléen), coupeH / coupeV (coupes par le maximum,
   * pas de 0,25°), poids, etapes }.
   */
  function caracteristiques(cfg, reglage = {}) {
    const k = cfg.ne ? cfg : config(cfg);
    const w = poids(k, reglage);
    const tiltE = reglage.inclinaisonElecDeg !== undefined ? reglage.inclinaisonElecDeg : k.inclinaisonElecDeg;
    const vise = reglage.pointage || { azDeg: 0, elDeg: -(tiltE + (reglage.inclinaisonMecaDeg || 0)) };
    const gainVise = gainDbi(k, vise, reglage, w);
    const max = maximumGlobal(k, reglage, w, vise);
    const fH = (s) => (x) => gainDbi(k, { azDeg: max.azDeg + s * x, elDeg: max.elDeg }, reglage, w);
    const fV = (s) => (x) => gainDbi(k, { azDeg: max.azDeg, elDeg: clamp(max.elDeg + s * x, -90, 90) }, reglage, w);
    const oH = [demiOuverture(fH(1), max.gainDbi), demiOuverture(fH(-1), max.gainDbi)];
    const oV = [demiOuverture(fV(1), max.gainDbi), demiOuverture(fV(-1), max.gainDbi)];
    const ouvertureH = oH[0] !== null && oH[1] !== null ? oH[0] + oH[1] : null;
    const ouvertureV = oV[0] !== null && oV[1] !== null ? oV[0] + oV[1] : null;
    const cH = coupe(k, reglage, 'H', { elDeg: max.elDeg, pas: 0.25 }, w);
    const cV = coupe(k, reglage, 'V', { azDeg: max.azDeg, pas: 0.25 }, w);
    const lobeH = lobes(cH, max.azDeg);
    const lobeV = lobes(cV, max.elDeg);
    // Faisceau formé : le maximum du diagramme est dans la direction visée (à une demi-ouverture près)
    const ecart = ecartDeg(vise, max);
    const faisceauForme = ecart <= 0.5 * Math.max(ouvertureH || 0, ouvertureV || 0, 1);
    const lobeReseau = !faisceauForme || !!((lobeH && lobeH.relatifDb > SEUIL_LOBE_RESEAU_DB) || (lobeV && lobeV.relatifDb > SEUIL_LOBE_RESEAU_DB));
    const gainAxe = gainAxeDbi(k, reglage.pertesDb);
    const r = { config: k, vise, gainVise, max, ecartDeg: ecart, faisceauForme, gainAxe, pertePointageDb: gainAxe - gainVise, ouvertureH, ouvertureV, lobeH, lobeV, lobeReseau, coupeH: cH, coupeV: cV, poids: w };
    r.etapes = etapes(k, reglage, r);
    return r;
  }

  /** Facteur de sous-réseau (dB, ≤ 0) : écart Δv entre la visée et l'inclinaison fixe du sous-réseau. */
  function facteurSousReseauDb(kV, dV, dv) {
    const x = Math.PI * dV * dv;
    if (Math.abs(Math.sin(x)) < 1e-12) return 0;
    const r = Math.sin(kV * x) / (kV * Math.sin(x));
    return 10 * Math.log10(Math.max(r * r, 1e-30));
  }

  /** Étapes de calcul pas à pas (niveaux bac, licence, master). */
  function etapes(k, reglage, r) {
    const out = [];
    const lam = k.lambdaM;
    const pertes = reglage.pertesDb !== undefined ? reglage.pertesDb : k.pertesDb;
    const tiltE = reglage.inclinaisonElecDeg !== undefined ? reglage.inclinaisonElecDeg : k.inclinaisonElecDeg;
    out.push(st('bac', 'Longueur d’onde', 'λ = c / f', `λ = 3·10⁸ / (${fmt(k.fGHz, 2)}·10⁹)`, lam * 100, 'cm'));
    out.push(
      st('bac', 'Nombre d’éléments rayonnants', 'Nél = lignes × colonnes × polarisations', `Nél = ${k.lignes} × ${k.colonnes} × ${k.pol}`, k.ne * k.pol, 'éléments', `${k.ne} éléments par polarisation ; ${k.nTrx} émetteurs-récepteurs (${k.nTrx}T${k.nTrx}R), chacun relié à ${k.kV * k.kH} élément(s).`)
    );
    out.push(st('bac', 'Dimensions du panneau (largeur)', 'L = colonnes × dH × λ', `L = ${k.colonnes} × ${fmt(k.dH, 2)} × ${fmt(lam * 100, 2)} cm`, k.colonnes * k.dH * lam * 100, 'cm'));
    out.push(st('bac', 'Dimensions du panneau (hauteur)', 'H = lignes × dV × λ', `H = ${k.lignes} × ${fmt(k.dV, 2)} × ${fmt(lam * 100, 2)} cm`, k.lignes * k.dV * lam * 100, 'cm'));
    out.push(
      st('bac', 'Gain dans l’axe électrique', 'G = GE,max + 10·log10(Ne) − pertes', `G = ${ELEMENT.gMaxDbi} + 10·log10(${k.ne}) − ${fmt(pertes, 1)}`, r.gainAxe, 'dBi', 'GE,max = 8 dBi : élément du 3GPP TR 38.901 (tableau 7.3-1). Chaque polarisation forme son faisceau avec ses Ne éléments.')
    );
    const pDbm = 10 * Math.log10((reglage.puissanceW !== undefined ? reglage.puissanceW : k.puissanceW) * 1000);
    out.push(st('bac', 'PIRE du faisceau', 'PIRE = Ptotale + G(direction visée)', `PIRE = ${fmt(pDbm, 1)} dBm ${r.gainVise < 0 ? '−' : '+'} ${fmt(Math.abs(r.gainVise), 1)} dBi`, pDbm + r.gainVise, 'dBm', 'Toute la puissance des émetteurs (deux polarisations) est concentrée dans le faisceau.'));
    const thH = (0.886 / (k.colonnes * k.dH)) / RAD;
    out.push(
      st('licence', 'Ouverture horizontale (approchée)', 'θ3dB ≈ 0,886 / (N × dH) rad', `θ3dB ≈ 0,886 / (${k.colonnes} × ${fmt(k.dH, 2)}) = ${fmt(thH, 1)}°`, r.ouvertureH, '°', 'Valeur mesurée sur le diagramme (affichée) ; la formule vaut pour un réseau uniforme dans l’axe, sans l’élément.')
    );
    const thV = (0.886 / (k.lignes * k.dV)) / RAD;
    out.push(st('licence', 'Ouverture verticale (approchée)', 'θ3dB ≈ 0,886 / (M × dV) rad', `θ3dB ≈ 0,886 / (${k.lignes} × ${fmt(k.dV, 2)}) = ${fmt(thV, 1)}°`, r.ouvertureV, '°'));
    out.push(
      st('licence', 'Gain dans la direction visée', 'G(θ, φ) = GE,max + A″(θ, φ) + 10·log10|AF|² − pertes', `visée : azimut ${fmt(r.vise.azDeg, 1)}°, élévation ${fmt(r.vise.elDeg, 1)}°`, r.gainVise, 'dBi', `Perte de pointage par rapport à l’axe : ${fmt(r.pertePointageDb, 2)} dB.`)
    );
    if (!r.faisceauForme)
      out.push(
        st('licence', 'Maximum du diagramme hors de la visée', 'écart = angle(visée, maximum)', `maximum à azimut ${fmt(r.max.azDeg, 1)}°, élévation ${fmt(r.max.elDeg, 1)}° (${fmt(r.max.gainDbi, 1)} dBi)`, r.ecartDeg, '°', 'Le panneau ne sait pas former un faisceau dans cette direction : l’essentiel de la puissance part ailleurs (lobe de réseau).')
      );
    // Pas des ports : la formation numérique n'agit qu'entre les ports
    const dHp = k.mode === 'fixe' ? k.kH * k.dH : k.dH;
    const dVp = k.mode === 'fixe' ? k.kV * k.dV : k.dV;
    out.push(
      st(
        'master',
        'Pointage sans lobe de réseau (horizontal)',
        'sin θmax = 1/d − 1 (d en λ, pas des éléments pilotés)',
        `d = ${fmt(dHp, 2)} λ`,
        dHp <= 0.5 ? 90 : dHp >= 1 ? 0 : Math.asin(1 / dHp - 1) / RAD,
        '°',
        k.mode === 'fixe' ? 'Formation numérique : les voies sont espacées de kH × dH.' : 'Hybride : chaque élément a son déphaseur.'
      )
    );
    out.push(
      st(
        'master',
        'Pointage sans lobe de réseau (vertical)',
        'sin θmax = 1/d − 1',
        `d = ${k.mode === 'fixe' ? `${k.kV} × ${fmt(k.dV, 2)} = ` : ''}${fmt(dVp, 2)} λ`,
        dVp <= 0.5 ? 90 : dVp >= 1 ? 0 : Math.asin(1 / dVp - 1) / RAD,
        '°',
        k.mode === 'fixe' && k.kV > 1 ? 'Le sous-réseau vertical (déphasage fixe) atténue les lobes de réseau mais limite le pointage vertical autour de l’inclinaison électrique.' : ''
      )
    );
    if (k.mode === 'fixe' && k.kV > 1) {
      const dPan = versPanneau(vecteur(r.vise.azDeg, r.vise.elDeg), reglage.inclinaisonMecaDeg);
      const dv = dPan[2] + Math.sin(tiltE * RAD);
      out.push(
        st(
          'master',
          'Perte du sous-réseau vertical',
          'Fsr = [sin(π·kV·dV·Δv) / (kV·sin(π·dV·Δv))]², Δv = sin(éltilt) − sin(élvisée)',
          `kV = ${k.kV}, dV = ${fmt(k.dV, 2)} λ, Δv = ${fmt(dv, 4)}`,
          facteurSousReseauDb(k.kV, k.dV, dv),
          'dB',
          'Le sous-réseau est incliné une fois pour toutes : plus la visée s’en écarte verticalement, plus le gain baisse.'
        )
      );
    }
    if (r.lobeH || r.lobeV) {
      const l = !r.lobeV || (r.lobeH && r.lobeH.relatifDb >= r.lobeV.relatifDb) ? ['horizontale', r.lobeH] : ['verticale', r.lobeV];
      out.push(st('master', 'Plus fort lobe secondaire', 'SLL = Globe − Gmax', `coupe ${l[0]}, à ${fmt(l[1].angle, 1)}°`, l[1].relatifDb, 'dB', r.lobeReseau ? 'Lobe de réseau : une partie de la puissance part dans une autre direction (brouillage, perte).' : ''));
    }
    return out;
  }

  /* ------------------------------------------------------------------
   * Faisceaux de balayage SSB et livre de codes de type I
   * ------------------------------------------------------------------ */

  /**
   * Faisceaux SSB (balayage du secteur) : FR1 (f ≤ 7,125 GHz) 8 faisceaux en azimut ; FR2 64 faisceaux
   * (16 en azimut × 4 en élévation). Rend [{ azDeg, elDeg }] (repère du site).
   */
  function faisceauxSsb(cfg, reglage = {}, secteurDeg = 120) {
    const k = cfg.ne ? cfg : config(cfg);
    const tiltE = reglage.inclinaisonElecDeg !== undefined ? reglage.inclinaisonElecDeg : k.inclinaisonElecDeg;
    const el0 = -(tiltE + (reglage.inclinaisonMecaDeg || 0));
    const fr2 = k.fGHz > 7.125;
    const nAz = fr2 ? 16 : 8;
    const els = fr2 ? [el0 + 3, el0 - 1, el0 - 5, el0 - 10] : [el0];
    const out = [];
    for (const el of els) for (let i = 0; i < nAz; i++) out.push({ azDeg: -secteurDeg / 2 + ((i + 0.5) * secteurDeg) / nAz, elDeg: el });
    return out;
  }
  /** Enveloppe des faisceaux SSB dans une direction : gain du meilleur faisceau et son numéro. */
  function enveloppeSsb(cfg, dir, reglage = {}, faisceaux, poidsSsb) {
    const k = cfg.ne ? cfg : config(cfg);
    const fs = faisceaux || faisceauxSsb(k, reglage);
    const ws = poidsSsb || fs.map((f) => poids(k, Object.assign({}, reglage, { pointage: f })));
    let best = { indice: -1, gainDbi: -Infinity };
    ws.forEach((w, i) => {
      const g = gainDbi(k, dir, reglage, w);
      if (g > best.gainDbi) best = { indice: i, gainDbi: g };
    });
    return best;
  }

  /**
   * Livre de codes de type I (un panneau) : N1 = ports horizontaux, N2 = ports verticaux par polarisation
   * (mode fixe) ; en hybride, faisceaux DFT sur toute l'ouverture. Rend { n1, n2, o1, o2, faisceaux: [{ l, m, u, v }] }
   * (cosinus directeurs dans le repère du panneau, seulement ceux de la région visible u² + v² ≤ 1).
   */
  function livreCodes(cfg, { o1 = 4, o2 = 4 } = {}) {
    const k = cfg.ne ? cfg : config(cfg);
    const hyb = k.mode === 'hybride';
    const n1 = hyb ? k.colonnes : k.trxH;
    const n2 = hyb ? k.lignes : k.trxV;
    const dHp = hyb ? k.dH : k.kH * k.dH;
    const dVp = hyb ? k.dV : k.kV * k.dV;
    const out = [];
    const L = n1 * o1;
    const M = n2 * o2;
    for (let l = 0; l < L; l++)
      for (let m = 0; m < M; m++) {
        // Indice ramené dans [−L/2, L/2[ : déphasage par port 2π·l/(O1·N1) ⇔ u = l / (O1·N1·dHp)
        const lc = l >= L / 2 ? l - L : l;
        const mc = m >= M / 2 ? m - M : m;
        const u = lc / (L * dHp);
        const v = mc / (M * dVp);
        if (u * u + v * v <= 1) out.push({ l, m, u, v });
      }
    return { n1, n2, o1, o2, total: L * M, faisceaux: out };
  }

  /** Mémoire des poids des faisceaux du livre de codes : clé = panneau et réglage (sans le pointage). */
  const MEMO_POIDS_LIVRE = new Map();
  function poidsFaisceauxDe(k, reglage, lc) {
    const r0 = Object.assign({}, reglage);
    delete r0.pointage;
    const cle = JSON.stringify([k.id, k.trxV, k.trxH, k.kV, k.kH, k.dH, k.dV, k.lignes, k.colonnes, k.mode, k.fGHz, k.inclinaisonElecDeg, k.pertesDb, r0]);
    let ws = MEMO_POIDS_LIVRE.get(cle);
    if (!ws) {
      ws = lc.faisceaux.map((f) => {
        const r = Object.assign({}, r0, { numerique: { u: f.u, v: f.v } });
        if (k.mode === 'hybride') r.analogique = { u: f.u, v: f.v };
        return poids(k, r);
      });
      if (MEMO_POIDS_LIVRE.size > 50) MEMO_POIDS_LIVRE.clear();
      MEMO_POIDS_LIVRE.set(cle, ws);
    }
    return ws;
  }
  /**
   * Meilleur faisceau du livre de codes vers une direction (repère du site) et perte de quantification
   * par rapport au faisceau idéal pointé exactement sur elle.
   */
  function meilleurFaisceau(cfg, dir, reglage = {}, livre) {
    const k = cfg.ne ? cfg : config(cfg);
    const lc = livre || livreCodes(k);
    // Poids de chaque faisceau : ne dépendent que du panneau et du réglage (pas de la direction visée), gardés en mémoire
    const pf = livre ? null : poidsFaisceauxDe(k, reglage, lc);
    let best = null;
    lc.faisceaux.forEach((f, i) => {
      const r = Object.assign({}, reglage, { numerique: { u: f.u, v: f.v } });
      if (k.mode === 'hybride') r.analogique = { u: f.u, v: f.v };
      delete r.pointage;
      const g = gainDbi(k, dir, r, pf ? pf[i] : undefined);
      if (!best || g > best.gainDbi) best = { l: f.l, m: f.m, u: f.u, v: f.v, gainDbi: g };
    });
    const ideal = gainDbi(k, dir, Object.assign({}, reglage, { pointage: dir }));
    return Object.assign(best, { idealDbi: ideal, perteQuantifDb: ideal - best.gainDbi, nombre: lc.faisceaux.length, total: lc.total });
  }

  /* ------------------------------------------------------------------
   * Cellule 5G NR à antenne active (étape 2) : propagation 3GPP TR 38.901, SS-RSRP, débit
   * ------------------------------------------------------------------ */

  /**
   * Bandes NR des antennes actives. nrb : blocs de ressources par largeur de canal (3GPP TS 38.101-1
   * tableau 5.3.2-1 à 30 kHz, TS 38.101-2 tableau 5.3.2-1 à 120 kHz). oh : surdébit de signalisation
   * (TS 38.306 § 4.1.2 : 0,14 en FR1, 0,18 en FR2, sens descendant).
   */
  const BANDES_NR = {
    n78: { id: 'n78', label: 'n78 — 3,5 GHz (TDD)', fGHz: 3.5, scsKHz: 30, nrb: { 20: 51, 40: 106, 50: 133, 60: 162, 80: 217, 100: 273 }, defautMHz: 100, oh: 0.14 },
    n258: { id: 'n258', label: 'n258 — 26 GHz (TDD, ondes millimétriques)', fGHz: 26, scsKHz: 120, nrb: { 50: 32, 100: 66, 200: 132, 400: 264 }, defautMHz: 200, oh: 0.18 },
  };
  /** Bande NR d'une configuration : n258 au-delà de 7,125 GHz (FR2), sinon n78. */
  const bandeNrDe = (k) => (k.fGHz > 7.125 ? BANDES_NR.n258 : BANDES_NR.n78);
  /** Part du temps en sens descendant d'une trame TDD (hypothèse : 7 créneaux sur 10, motif DDDSU). */
  const PART_DL_TDD = 0.7;
  /** Gain de l'antenne du terminal en ondes millimétriques (module à 4 éléments, hypothèse). */
  const GAIN_UE_FR2_DBI = 8;

  /**
   * Tableau des CQI n° 2 de la 5G NR (3GPP TS 38.214 tableau 5.2.2.1-3, jusqu'au 256QAM) : efficacité
   * spectrale (bit/s/Hz). Seuils de SINR pour un taux d'erreur de bloc de 10 % : valeurs typiques de
   * simulations de niveau lien (mêmes que le tableau LTE jusqu'au 64QAM ; 256QAM extrapolés, à titre pédagogique).
   */
  const CQI_NR = [
    { cqi: 1, mod: 'QPSK', eff: 0.1523, snr: -6.7 },
    { cqi: 2, mod: 'QPSK', eff: 0.377, snr: -2.3 },
    { cqi: 3, mod: 'QPSK', eff: 0.877, snr: 2.4 },
    { cqi: 4, mod: '16QAM', eff: 1.4766, snr: 5.9 },
    { cqi: 5, mod: '16QAM', eff: 1.9141, snr: 8.1 },
    { cqi: 6, mod: '16QAM', eff: 2.4063, snr: 10.3 },
    { cqi: 7, mod: '64QAM', eff: 2.7305, snr: 11.7 },
    { cqi: 8, mod: '64QAM', eff: 3.3223, snr: 14.1 },
    { cqi: 9, mod: '64QAM', eff: 3.9023, snr: 16.3 },
    { cqi: 10, mod: '64QAM', eff: 4.5234, snr: 18.7 },
    { cqi: 11, mod: '64QAM', eff: 5.1152, snr: 21.0 },
    { cqi: 12, mod: '256QAM', eff: 5.5547, snr: 22.7 },
    { cqi: 13, mod: '256QAM', eff: 6.2266, snr: 24.6 },
    { cqi: 14, mod: '256QAM', eff: 6.9141, snr: 26.8 },
    { cqi: 15, mod: '256QAM', eff: 7.4063, snr: 28.6 },
  ];
  const cqiNr = (snr) => CQI_NR.filter((c) => c.snr <= snr).pop() || null;

  /** Scénario 3GPP TR 38.901 d'après l'environnement de la station : urbain / suburbain → UMa, rural → RMa. */
  const scenarioDe = (terrain) => (terrain === 'rural' ? 'RMa' : 'UMa');
  const SCENARIOS = { UMa: 'UMa (macrocellule urbaine)', UMi: 'UMi (microcellule, rue canyon)', RMa: 'RMa (macrocellule rurale)' };

  /** Probabilité de visibilité directe (TR 38.901 tableau 7.4.2-1, terminal à moins de 13 m). */
  function probaLos(scenario, d2) {
    if (scenario === 'RMa') return d2 <= 10 ? 1 : Math.exp(-(d2 - 10) / 1000);
    const a = scenario === 'UMi' ? 36 : 63;
    return d2 <= 18 ? 1 : 18 / d2 + Math.exp(-d2 / a) * (1 - 18 / d2);
  }

  /**
   * Affaiblissement de parcours du 3GPP TR 38.901 V17 tableau 7.4.1-1 (dB), visibilité directe (LOS) et
   * non directe (NLOS) : { los, nlos, sigmaLos, sigmaNlos, dBp, d3 }. d2 en m, f en GHz, hauteurs en m.
   * RMa : hauteur moyenne des bâtiments 5 m, largeur des rues 20 m (valeurs par défaut du TR).
   */
  function perteTr38901(scenario, d2, fGHz, hBS, hUT) {
    const lg = Math.log10;
    const d3 = Math.sqrt(d2 * d2 + (hBS - hUT) * (hBS - hUT));
    const c = 3e8;
    if (scenario === 'RMa') {
      const h = 5;
      const W = 20;
      const dBp = (2 * Math.PI * hBS * hUT * fGHz * 1e9) / c;
      const pl1 = (dd) => 20 * lg((40 * Math.PI * dd * fGHz) / 3) + Math.min(0.03 * Math.pow(h, 1.72), 10) * lg(dd) - Math.min(0.044 * Math.pow(h, 1.72), 14.77) + 0.002 * lg(h) * dd;
      const los = d2 <= dBp ? pl1(d3) : pl1(dBp) + 40 * lg(d3 / dBp);
      const nl = 161.04 - 7.1 * lg(W) + 7.5 * lg(h) - (24.37 - 3.7 * Math.pow(h / hBS, 2)) * lg(hBS) + (43.42 - 3.1 * lg(hBS)) * (lg(d3) - 3) + 20 * lg(fGHz) - (3.2 * Math.pow(lg(11.75 * hUT), 2) - 4.97);
      return { los, nlos: Math.max(los, nl), sigmaLos: d2 <= dBp ? 4 : 6, sigmaNlos: 8, dBp, d3 };
    }
    const hE = 1;
    const dBp = (4 * (hBS - hE) * (hUT - hE) * fGHz * 1e9) / c;
    let los;
    let nl;
    if (scenario === 'UMi') {
      los = d2 <= dBp ? 32.4 + 21 * lg(d3) + 20 * lg(fGHz) : 32.4 + 40 * lg(d3) + 20 * lg(fGHz) - 9.5 * lg(dBp * dBp + (hBS - hUT) * (hBS - hUT));
      nl = 35.3 * lg(d3) + 22.4 + 21.3 * lg(fGHz) - 0.3 * (hUT - 1.5);
      return { los, nlos: Math.max(los, nl), sigmaLos: 4, sigmaNlos: 7.82, dBp, d3 };
    }
    los = d2 <= dBp ? 28 + 22 * lg(d3) + 20 * lg(fGHz) : 28 + 40 * lg(d3) + 20 * lg(fGHz) - 9 * lg(dBp * dBp + (hBS - hUT) * (hBS - hUT));
    nl = 13.54 + 39.08 * lg(d3) + 20 * lg(fGHz) - 0.6 * (hUT - 1.5);
    return { los, nlos: Math.max(los, nl), sigmaLos: 4, sigmaNlos: 6, dBp, d3 };
  }
  /** Domaine de validité de la distance (m) du TR 38.901 par scénario. */
  const DMAX_M = { UMa: 5000, UMi: 5000, RMa: 10000 };

  /** Mémoire des faisceaux du livre de codes (calcul coûteux) : clé = configuration, réglage, direction arrondie. */
  const MEMO_FAISCEAU = new Map();
  function faisceauTrafic(k, dir, reglage) {
    const cle = JSON.stringify([k.id, k.trxV, k.trxH, k.kV, k.kH, k.dH, k.dV, k.mode, k.inclinaisonElecDeg, k.pertesDb, reglage.inclinaisonMecaDeg || 0, reglage.actifs || null, reglage.phasesDeg || null, Math.round(dir.azDeg * 20), Math.round(dir.elDeg * 20)]);
    let r = MEMO_FAISCEAU.get(cle);
    if (!r) {
      r = meilleurFaisceau(k, dir, reglage);
      if (MEMO_FAISCEAU.size > 4000) MEMO_FAISCEAU.clear();
      MEMO_FAISCEAU.set(cle, r);
    }
    return r;
  }
  const MEMO_SSB = new Map();
  function poidsSsbDe(k, reglage) {
    const cle = JSON.stringify([k.id, k.trxV, k.trxH, k.kV, k.kH, k.dH, k.dV, k.mode, k.fGHz, k.inclinaisonElecDeg, reglage.inclinaisonMecaDeg || 0, reglage.actifs || null, reglage.phasesDeg || null]);
    let r = MEMO_SSB.get(cle);
    if (!r) {
      const fs = faisceauxSsb(k, reglage);
      r = { fs, ws: fs.map((f) => poids(k, Object.assign({}, reglage, { pointage: f }))) };
      if (MEMO_SSB.size > 200) MEMO_SSB.clear();
      MEMO_SSB.set(cle, r);
    }
    return r;
  }

  /**
   * Gain du panneau vers un point vu de la station : faisceaux SSB (enveloppe), faisceau de trafic du livre
   * de codes, faisceau idéal. dir = { azDeg (relatif à l'axe du panneau), elDeg }.
   */
  function gainsVers(k, dir, reglage = {}, ssbSeul = false) {
    const s = poidsSsbDe(k, reglage);
    const ssb = enveloppeSsb(k, dir, reglage, s.fs, s.ws);
    if (ssbSeul) return { ssbDbi: ssb.gainDbi, ssbIndice: ssb.indice, nSsb: s.fs.length };
    const tr = faisceauTrafic(k, dir, reglage);
    return { ssbDbi: ssb.gainDbi, ssbIndice: ssb.indice, nSsb: s.fs.length, traficDbi: tr.gainDbi, idealDbi: tr.idealDbi, quantifDb: tr.perteQuantifDb, faisceau: { l: tr.l, m: tr.m, total: tr.total } };
  }

  /** Élévation (°) d'un point à d2 m et à la différence de hauteur dh (m, + = plus haut que l'antenne). */
  const elevationDeg = (d2, dh) => Math.atan2(dh, Math.max(d2, 0.01)) / RAD;

  /**
   * Cellule NR servie par une antenne active, vers un terminal (sens descendant) :
   *   SS-RSRP = Ptotale − 10·log(12·NRB) + G_SSB − PL − M_SF + G_term − L_corps − L_env − pertes cachées
   *   SNR (par élément de ressource) = même chose avec G_trafic, − N_RE (bruit dans une sous-porteuse)
   *   débit = couches × efficacité(CQI) × 12·NRB·SCS × (1 − OH) × part DL (TDD)
   * o : { cfg (configuration complète), reglage { inclinaisonMecaDeg, actifs }, puissanceW, canalMHz,
   *       terrain, hBS (m, au-dessus du sol), dKm, azDeg (terminal vu depuis l'axe du panneau), dhM (hauteur du
   *       terminal − hauteur de l'antenne, m, altitudes comprises ; sinon 1,5 − hBS), hUT (1,5 m),
   *       terminal { gainDbi, bodyLossDb, nfDb, rx (antennes) }, envLossDb, thresholdDbm, mediane, hiddenLossDb,
   *       recalage { a, b, dMinKm, dMaxKm }, sansRayon, reliefDb (diffraction due au relief au point, dB), reliefTexte }.
   * Rend { band, rsrp (SS-RSRP), snr, rate { kbps, cqi, couches }, radiusKm, lossDb, nRb, gains, scenario, los, steps }.
   */
  function celluleNr(o) {
    const k = o.cfg;
    const B = bandeNrDe(k);
    const ch = B.nrb[o.canalMHz] ? o.canalMHz : B.defautMHz;
    const nRb = B.nrb[ch];
    const reglage = o.reglage || {};
    const scen = scenarioDe(o.terrain);
    const hBS = clamp(o.hBS || 25, 10, 200);
    const hUT = o.hUT || 1.5;
    const pDbm = 10 * Math.log10(o.puissanceW * 1000);
    const epre = pDbm - 10 * Math.log10(12 * nRb);
    const term = o.terminal || { gainDbi: 0, bodyLossDb: 0, nfDb: 7, rx: 4 };
    const gUe = (term.gainDbi || 0) + (B.id === 'n258' ? GAIN_UE_FR2_DBI : 0);
    const nfUe = term.nfDb + (B.id === 'n258' ? 3 : 0);
    const nRe = -174 + 10 * Math.log10(B.scsKHz * 1000) + nfUe;
    const rx = Math.max(1, term.rx || 2);
    const fixe = (gAnt) => epre + gAnt + gUe - (term.bodyLossDb || 0) - (o.envLossDb || 0) - (o.hiddenLossDb || 0);
    // Point courant
    const evalPoint = (dKm, azDeg, dh, avecMarge) => {
      const d2 = Math.max(10, dKm * 1000);
      const pl = perteTr38901(scen, d2, B.fGHz, hBS, hUT);
      const pLos = probaLos(scen, d2);
      const los = pLos >= 0.5;
      // Affaiblissement moyen pondéré par la probabilité de visibilité directe (puissances reçues moyennées)
      const plDb = -10 * Math.log10(pLos * Math.pow(10, -pl.los / 10) + (1 - pLos) * Math.pow(10, -pl.nlos / 10));
      const sigma = pLos * pl.sigmaLos + (1 - pLos) * pl.sigmaNlos;
      const msf = o.mediane || !avecMarge ? 0 : 1.28 * sigma;
      const rc = o.recalage;
      const dRc = rc ? Math.min(Math.max(dKm, rc.dMinKm), rc.dMaxKm) : dKm;
      const cRc = rc ? rc.a + rc.b * Math.log10(dRc) : 0;
      const dir = { azDeg, elDeg: elevationDeg(d2, dh) };
      return { d2, pl, pLos, los, plDb, sigma, msf, cRc, dir };
    };
    const dh = o.dhM !== undefined ? o.dhM : hUT - hBS;
    const p = evalPoint(o.dKm, o.azDeg || 0, dh, true);
    // Diffraction due au relief au point (au-delà de la Terre lisse), si le projet l'ajoute ; jamais dans le rayon
    const relDb = o.reliefDb || 0;
    // rsrpSeul (prédiction des mesures en roulant) : SS-RSRP seulement, sans recherche du faisceau de trafic
    if (o.rsrpSeul) {
      const gs = gainsVers(k, p.dir, reglage, true);
      return { nr: true, band: { id: B.id, label: B.label, dlMHz: B.fGHz * 1000 }, rsrp: fixe(gs.ssbDbi) - p.plDb - relDb - p.msf + p.cRc, lossDb: p.plDb + relDb, gains: gs, scenario: scen, los: p.los, direction: p.dir };
    }
    const g = gainsVers(k, p.dir, reglage);
    const rsrp = fixe(g.ssbDbi) - p.plDb - relDb - p.msf + p.cRc;
    const sTr = fixe(g.traficDbi) - p.plDb - relDb - p.msf + p.cRc;
    const snr = sTr - nRe;
    const rate = debitNr(k, nRb, snr, rx);
    const thr = o.thresholdDbm !== undefined ? o.thresholdDbm : -115;
    // Rayon de couverture : SS-RSRP au seuil dans l'axe du panneau (balayage logarithmique puis dichotomie)
    let radiusKm = null;
    if (!o.sansRayon) {
      const s0 = poidsSsbDe(k, reglage);
      const f = (dKm) => {
        const q = evalPoint(dKm, 0, hUT - hBS, true);
        return fixe(enveloppeSsb(k, q.dir, reglage, s0.fs, s0.ws).gainDbi) - q.plDb - q.msf + q.cRc - thr;
      };
      // Plus grande distance couverte : balayage logarithmique de 20 m à 50 km, puis dichotomie après le dernier point couvert
      const N = 90;
      const dI = (i) => 0.02 * Math.pow(2500, i / N);
      let dernier = -1;
      for (let i = 0; i <= N; i++) if (f(dI(i)) >= 0) dernier = i;
      if (dernier < 0) radiusKm = 0;
      else if (dernier === N) radiusKm = dI(N);
      else {
        let a = dI(dernier);
        let b = dI(dernier + 1);
        for (let j = 0; j < 30; j++) {
          const m = (a + b) / 2;
          if (f(m) >= 0) a = m;
          else b = m;
        }
        radiusKm = a;
      }
    }
    const f1 = (v) => fmt(v, 1);
    const steps = [
      st('bac', 'Antenne active de la cellule', `${k.nTrx}T${k.nTrx}R, ${k.ne * k.pol} éléments`, `bande ${B.label}, canal ${ch} MHz (${nRb} blocs de ressources à ${B.scsKHz} kHz)`, gainAxeDbi(k), 'dBi', 'Gain du panneau dans l’axe électrique. Pas de câble : la radio est dans l’antenne.'),
      st('licence', `Affaiblissement de parcours (3GPP TR 38.901, ${SCENARIOS[scen]})`, 'PL = −10·log[P_LOS·10^(−PL_LOS/10) + (1 − P_LOS)·10^(−PL_NLOS/10)]', `f = ${fmt(B.fGHz, 1)} GHz ; h_BS = ${fmt(hBS, 0)} m ; d = ${fmt(o.dKm, 2)} km ; P(LOS) = ${fmt(p.pLos * 100, 0)} % ; PL_LOS = ${f1(p.pl.los)} dB ; PL_NLOS = ${f1(p.pl.nlos)} dB`, p.plDb, 'dB', `${p.los ? 'Visibilité directe probable' : 'Sans visibilité directe le plus souvent'} ; ${p.d2 > DMAX_M[scen] ? `au-delà du domaine du modèle (${DMAX_M[scen] / 1000} km) : extrapolé.` : `point de rupture ${fmt(p.pl.dBp / 1000, 2)} km.`}`),
      st('master', 'Direction du terminal vue du panneau', 'azimut relatif, élévation = atan(Δh / d)', `Δh = ${fmt(dh, 0)} m`, p.dir.elDeg, '°', `Azimut ${f1(p.dir.azDeg)}° par rapport à l’axe du panneau.`),
      st('licence', 'Gain du meilleur faisceau SSB vers le terminal', 'G_SSB = max sur les faisceaux de balayage', `${g.nSsb} faisceaux SSB ; n° ${g.ssbIndice}`, g.ssbDbi, 'dBi'),
      st('licence', 'Gain du faisceau de trafic vers le terminal', 'G_trafic = faisceau du livre de codes (type I)', `meilleur faisceau parmi ${g.faisceau.total} ; idéal ${f1(g.idealDbi)} dBi`, g.traficDbi, 'dBi', `Perte de quantification ${fmt(g.quantifDb, 2)} dB.`),
      ...(o.reliefDb !== undefined ? [st('licence', 'Diffraction due au relief (au-delà de la Terre lisse)', 'L_relief = max(L_diffraction(relief) − L_diffraction(Terre lisse), 0)', o.reliefTexte || '', relDb, 'dB', 'Le modèle du 3GPP suppose un terrain à peu près plat : seul l’affaiblissement ajouté par le relief lui est ajouté.')] : []),
      ...(o.recalage ? [st('licence', 'Correction du modèle recalé sur les mesures', 'C = a + b·log(d), d borné à la plage mesurée', `C = ${fmt(o.recalage.a, 2)} + ${fmt(o.recalage.b, 2)} × log(${fmt(Math.min(Math.max(o.dKm, o.recalage.dMinKm), o.recalage.dMaxKm), 2)})`, p.cRc, 'dB')] : []),
      st('master', 'Marge d’ombrage (90 % des emplacements)', 'M_SF = 1,28 × σ_SF, σ_SF = P_LOS·σ_LOS + (1 − P_LOS)·σ_NLOS', `σ_SF = ${fmt(p.sigma, 2)} dB`, p.msf, 'dB'),
      st('bac', 'SS-RSRP au terminal', `SS-RSRP = P_tot − 10·log(12·N_RB) + G_SSB − PL${o.reliefDb !== undefined ? ' − L_relief' : ''} − M_SF + G_term − L_corps − L_env`, `= ${f1(pDbm)} − 10·log(12 × ${nRb}) + ${f1(g.ssbDbi)} − ${f1(p.plDb)}${o.reliefDb !== undefined ? ` − ${f1(relDb)}` : ''} − ${f1(p.msf)} + ${f1(gUe)} − ${f1(term.bodyLossDb || 0)} − ${f1(o.envLossDb || 0)}`, rsrp, 'dBm', rsrp >= thr ? 'Couverture suffisante : le terminal reste sur la cellule.' : 'Sous le seuil de couverture.'),
      st('licence', 'Rapport signal sur bruit (faisceau de trafic)', 'SNR = P_RE + G_trafic − PL − M_SF + G_term − pertes − N_RE ; N_RE = −174 + 10·log(SCS) + NF', `N_RE = −174 + 10·log(${B.scsKHz}·10³) + ${f1(nfUe)} = ${f1(nRe)} dBm`, snr, 'dB', `Gain du faisceau de trafic sur le faisceau SSB : ${fmt(g.traficDbi - g.ssbDbi, 1)} dB.`),
      st('bac', 'Débit descendant', 'D = couches × efficacité(CQI) × 12·N_RB·SCS × (1 − OH) × part DL', rate.cqi ? `${rate.couches} couche(s) × ${fmt(rate.cqi.eff, 3)} × 12 × ${nRb} × ${B.scsKHz} kHz × ${fmt(1 - B.oh, 2)} × ${fmt(PART_DL_TDD, 1)}` : 'SNR insuffisant', rate.kbps / 1000, 'Mbit/s', rate.cqi ? `CQI ${rate.cqi.cqi} (${rate.cqi.mod}) ; ${rate.couches === 2 ? 'deux couches (une par polarisation)' : 'une couche'}.` : ''),
    ];
    if (radiusKm !== null) steps.push(st('licence', 'Rayon de couverture (SS-RSRP, dans l’axe du panneau)', 'd_max tel que SS-RSRP(d_max) = seuil', `seuil ${fmt(thr, 0)} dBm`, radiusKm, 'km'));
    return { band: { id: B.id, label: B.label, dlMHz: B.fGHz * 1000 }, rsrp, snr, rate, radiusKm, lossDb: p.plDb + relDb, nRb, gains: g, scenario: scen, los: p.los, direction: p.dir, steps, nr: true, rx };
  }

  /**
   * Débit descendant NR (kbit/s) pour un rapport signal sur bruit (ou SINR) snr : 1 couche, ou 2 (une par
   * polarisation, puissance partagée : − 3 dB chacune) si le terminal a 2 antennes et que le débit y gagne.
   * part : fraction du temps accordée à l'utilisateur (partage entre groupes, 1 par défaut).
   */
  function debitNr(k, nRb, snr, rx, part = 1) {
    const B = bandeNrDe(k);
    const debit = (s, n) => {
      const c = cqiNr(s);
      return c ? { kbps: n * c.eff * 12 * nRb * B.scsKHz * (1 - B.oh) * PART_DL_TDD * part, cqi: c, couches: n } : { kbps: 0, cqi: null, couches: n };
    };
    let rate = debit(snr, 1);
    if (rx >= 2 && k.pol === 2) {
      const r2 = debit(snr - 3.01, 2);
      if (r2.kbps > rate.kbps) rate = r2;
    }
    return rate;
  }

  /* ------------------------------------------------------------------
   * MU-MIMO (étape 3) : canal par port, précodage MRT / ZF, groupes d'utilisateurs, contamination des pilotes
   * ------------------------------------------------------------------ */

  /** Couches simultanées par défaut (utilisateurs servis ensemble sur les mêmes ressources, une polarisation). */
  const COUCHES_DEFAUT = { '8T8R': 4, '32T32R': 8, '64T64R': 16, 'mmw-384': 1 };
  const couchesDefaut = (k) => COUCHES_DEFAUT[k.id] || Math.max(1, Math.min(16, Math.floor(k.trxV * k.trxH / 2)));
  const PRECODAGES = { zf: 'ZF (forçage à zéro)', mrt: 'MRT (rayonnement maximal)', aucun: 'Aucun : un utilisateur à la fois (SU-MIMO, livre de codes)' };

  /**
   * Réponse du panneau (une polarisation) vers une direction, port par port : vecteur complexe a tel que,
   * pour des poids de ports x de norme 1, le gain (linéaire) vaut |aᵀx|². Avec x = a* / |a| (MRT), |a|² est le
   * gain du faisceau pointé exactement vers la direction (gainDbi avec pointage). Hybride : un seul faisceau
   * analogique à la fois (pas de MU-MIMO numérique) : null.
   *   a_p = √(G_E(θ,φ) · 10^(−pertes/10)) / √K · Σ_(éléments du port) e^(j2π[(y−y_c)u + (z−z_c)(v − v_fixe)]) · e^(j2π(y_c u + z_c v))
   */
  function signature(cfg, dir, reglage = {}) {
    const k = cfg.ne ? cfg : config(cfg);
    if (k.mode === 'hybride') return null;
    const d = versPanneau(vecteur(dir.azDeg, dir.elDeg), reglage.inclinaisonMecaDeg);
    const a = angles(d);
    const pertes = reglage.pertesDb !== undefined ? reglage.pertesDb : k.pertesDb;
    const ge = Math.pow(10, (ELEMENT.gMaxDbi + element(a.theta, a.phi) - pertes) / 10);
    const tiltE = reglage.inclinaisonElecDeg !== undefined ? reglage.inclinaisonElecDeg : k.inclinaisonElecDeg;
    const vFixe = -Math.sin(tiltE * RAD);
    const u = d[1];
    const v = d[2];
    const K = k.kV * k.kH;
    const y0 = ((k.colonnes - 1) * k.dH) / 2;
    const z0 = ((k.lignes - 1) * k.dV) / 2;
    const amp = Math.sqrt(ge / K);
    const actifs = reglage.actifs || null;
    const out = [];
    for (let pV = 0; pV < k.trxV; pV++)
      for (let pH = 0; pH < k.trxH; pH++) {
        const port = pV * k.trxH + pH;
        if (actifs && actifs[port] === false) {
          out.push([0, 0]);
          continue;
        }
        const zc = (pV * k.kV + (k.kV - 1) / 2) * k.dV - z0;
        const yc = (pH * k.kH + (k.kH - 1) / 2) * k.dH - y0;
        let re = 0;
        let im = 0;
        for (let iV = 0; iV < k.kV; iV++)
          for (let iH = 0; iH < k.kH; iH++) {
            const ph = 2 * Math.PI * ((iH - (k.kH - 1) / 2) * k.dH * u + (iV - (k.kV - 1) / 2) * k.dV * (v - vFixe));
            re += Math.cos(ph);
            im += Math.sin(ph);
          }
        const ph0 = 2 * Math.PI * (yc * u + zc * v);
        const c0 = Math.cos(ph0);
        const s0 = Math.sin(ph0);
        out.push([amp * (re * c0 - im * s0), amp * (re * s0 + im * c0)]);
      }
    // Une voie éteinte garde sa part de la norme (cohérent avec poids()) : facteur √(N_actifs / N) déjà dans x
    return out;
  }

  /* Calcul complexe minimal : [re, im] */
  const cMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cConj = (a) => [a[0], -a[1]];
  const cAbs2 = (a) => a[0] * a[0] + a[1] * a[1];
  /** Produit scalaire sans conjugaison Σ a_i·b_i. */
  function cDot(a, b) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < a.length; i++) {
      re += a[i][0] * b[i][0] - a[i][1] * b[i][1];
      im += a[i][0] * b[i][1] + a[i][1] * b[i][0];
    }
    return [re, im];
  }
  const norme2 = (a) => a.reduce((s, x) => s + cAbs2(x), 0);
  /** Inverse d'une matrice complexe carrée (Gauss-Jordan, pivot partiel) ; null si singulière. */
  function inverseComplexe(A) {
    const n = A.length;
    const M = A.map((r, i) => r.map((x) => [x[0], x[1]]).concat(Array.from({ length: n }, (_, j) => (i === j ? [1, 0] : [0, 0]))));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (cAbs2(M[r][c]) > cAbs2(M[p][c])) p = r;
      if (cAbs2(M[p][c]) < 1e-24) return null;
      [M[c], M[p]] = [M[p], M[c]];
      const piv = M[c][c];
      const d = cAbs2(piv);
      const inv = [piv[0] / d, -piv[1] / d];
      M[c] = M[c].map((x) => cMul(x, inv));
      for (let r = 0; r < n; r++)
        if (r !== c) {
          const f = M[r][c];
          if (f[0] === 0 && f[1] === 0) continue;
          M[r] = M[r].map((x, j) => {
            const y = cMul(f, M[c][j]);
            return [x[0] - y[0], x[1] - y[1]];
          });
        }
    }
    return M.map((r) => r.slice(n));
  }

  /**
   * Précodage d'un groupe d'utilisateurs de signatures H (lignes h_u) : poids w_u de norme 1 (colonnes).
   *   MRT : w_u = h_u* / |h_u| ;  ZF : W = Hᴴ (H Hᴴ)⁻¹, colonnes normalisées (H W diagonale).
   * Rend { W, mode } (ZF impossible, matrice singulière : MRT et mode 'mrt').
   */
  function precodage(H, mode) {
    const mrt = () => H.map((h) => {
      const n = Math.sqrt(norme2(h)) || 1;
      return h.map((x) => [x[0] / n, -x[1] / n]);
    });
    if (mode !== 'zf' || H.length === 1) return { W: mrt(), mode: H.length === 1 && mode === 'zf' ? 'zf' : 'mrt' };
    const K = H.length;
    // G = H Hᴴ (K × K) : G_ij = Σ h_i · conj(h_j)
    const G = H.map((hi) => H.map((hj) => cDot(hi, hj.map(cConj))));
    const Gi = inverseComplexe(G);
    if (!Gi) return { W: mrt(), mode: 'mrt' };
    const W = [];
    for (let u = 0; u < K; u++) {
      // colonne u de Hᴴ Gi : Σ_j conj(h_j) · Gi[j][u]
      const w = H[0].map(() => [0, 0]);
      for (let j = 0; j < K; j++) {
        const g = Gi[j][u];
        H[j].forEach((x, i) => {
          const y = cMul(cConj(x), g);
          w[i][0] += y[0];
          w[i][1] += y[1];
        });
      }
      const n = Math.sqrt(norme2(w)) || 1;
      W.push(w.map((x) => [x[0] / n, x[1] / n]));
    }
    return { W, mode: 'zf' };
  }

  /** Corrélation spatiale |h_iᴴ h_j| / (|h_i|·|h_j|) de deux utilisateurs (0 : orthogonaux, 1 : indiscernables). */
  function correlation(hi, hj) {
    const d = cDot(hi, hj.map(cConj));
    return Math.sqrt(cAbs2(d) / Math.max(norme2(hi) * norme2(hj), 1e-300));
  }

  /**
   * MU-MIMO descendant d'un panneau. o : { cfg, reglage, directions [{ azDeg, elDeg }], mode ('zf' | 'mrt' |
   * 'aucun'), couchesMax }. Les utilisateurs sont triés par azimut puis répartis en G = ⌈K / couchesMax⌉ groupes
   * entrelacés (voisins en azimut dans des groupes différents) ; chaque groupe dispose de 1/G du temps et partage
   * la puissance du panneau en parts égales. Pour chaque utilisateur (dans l'ordre des directions) :
   *   gainDbi = 10·log|h_uᵀ w_u|² (gain du faisceau formé), idealDbi = 10·log|h_u|², perteDb = ideal − gain,
   *   sirDb = |h_uᵀ w_u|² / Σ_(j≠u) |h_uᵀ w_j|² (∞ : null), groupe, taille du groupe Kg, part du temps 1/G,
   *   sirUlDb (montant : même faisceau en réception, puissances des terminaux réglées pour arriver au même niveau,
   *   brouillage Σ_(j≠u) |h_jᵀ w_u|²), corrMax : plus forte corrélation avec un autre utilisateur du groupe.
   * mode 'aucun' ou panneau hybride : un utilisateur à la fois (G = K, partage du temps), sans brouillage.
   */
  function muMimo(o) {
    const k = o.cfg.ne ? o.cfg : config(o.cfg);
    const reglage = o.reglage || {};
    const K = o.directions.length;
    const hyb = k.mode === 'hybride';
    const mode = hyb || o.mode === 'aucun' ? 'aucun' : o.mode === 'mrt' ? 'mrt' : 'zf';
    const cmax = mode === 'aucun' ? 1 : Math.max(1, Math.min(o.couchesMax || couchesDefaut(k), k.trxV * k.trxH));
    const ordre = o.directions.map((d, i) => i).sort((a, b) => o.directions[a].azDeg - o.directions[b].azDeg || a - b);
    const G = Math.max(1, Math.ceil(K / cmax));
    const groupes = Array.from({ length: G }, () => []);
    ordre.forEach((i, r) => groupes[r % G].push(i));
    const res = new Array(K);
    for (let gi = 0; gi < G; gi++) {
      const membres = groupes[gi];
      if (mode === 'aucun') {
        for (const u of membres) res[u] = { groupe: gi, kg: 1, part: 1 / G, gainDbi: null, idealDbi: null, perteDb: 0, sirDb: null, sirUlDb: null, corrMax: 0, mode };
        continue;
      }
      // Canal estimé sur les pilotes montants (H) ; en descendant, chaque voie d'émission ajoute son erreur de
      // phase (panneau décalibré) : Hd = H ∘ e^(jε). Le précodage est calculé sur H, appliqué à travers Hd.
      const H = membres.map((u) => signature(k, o.directions[u], reglage));
      const eps = reglage.phasesDeg ? reglage.phasesDeg.map((x) => [Math.cos((x || 0) * RAD), Math.sin((x || 0) * RAD)]) : null;
      const Hd = eps ? H.map((h) => h.map((x, p) => cMul(x, eps[p]))) : H;
      const { W, mode: m } = precodage(H, mode);
      // Voies éteintes : leur amplificateur ne rayonne plus, sa part de puissance est perdue (comme dans poids())
      const nPorts = k.trxV * k.trxH;
      const fracP = reglage.actifs ? reglage.actifs.slice(0, nPorts).filter((x) => x !== false).length / nPorts : 1;
      membres.forEach((u, a) => {
        const s = fracP * cAbs2(cDot(Hd[a], W[a]));
        const sUl = cAbs2(cDot(H[a], W[a]));
        let i = 0;
        let iUl = 0;
        let corrMax = 0;
        membres.forEach((v, b) => {
          if (b === a) return;
          i += fracP * cAbs2(cDot(Hd[a], W[b]));
          iUl += cAbs2(cDot(H[b], W[a]));
          corrMax = Math.max(corrMax, correlation(H[a], H[b]));
        });
        const ideal = norme2(H[a]);
        const sir = (x, ref) => (x > ref * 1e-12 ? 10 * Math.log10(ref / x) : null);
        res[u] = { groupe: gi, kg: membres.length, part: 1 / G, gainDbi: 10 * Math.log10(Math.max(s, 1e-30)), gainUlDbi: 10 * Math.log10(Math.max(sUl, 1e-30)), idealDbi: 10 * Math.log10(Math.max(ideal, 1e-30)), perteDb: 10 * Math.log10(Math.max(ideal, 1e-30) / Math.max(s, 1e-30)), sirDb: sir(i, s), sirUlDb: sir(iUl, sUl), corrMax, mode: m };
      });
    }
    return { mode, hybride: hyb, couchesMax: cmax, groupes: G, utilisateurs: res };
  }

  /**
   * Contamination des pilotes (réseau à réutilisation des séquences SRS) : L cellules voisines ont chacune un
   * utilisateur sur la même séquence, reçu Δ dB plus faible que l'utilisateur servi. Le faisceau formé sur
   * l'estimation contaminée vise aussi ces utilisateurs : terme cohérent qui croît avec le gain du réseau, comme
   * le signal (Marzetta 2010). Rapport (linéaire) au signal : c = L · 10^(−2Δ/10) ; SINR plafonné à 1/c.
   */
  const contamination = (L, deltaDb) => (L > 0 ? L * Math.pow(10, (-2 * deltaDb) / 10) : 0);

  /** SINR (dB) à partir du SNR, du SIR (null = aucun brouillage) et de la contamination c (linéaire). */
  function sinrDb(snrDb, sirDb, c = 0) {
    const inv = Math.pow(10, -snrDb / 10) + (sirDb === null || sirDb === undefined ? 0 : Math.pow(10, -sirDb / 10)) + c;
    return -10 * Math.log10(inv);
  }

  /* ------------------------------------------------------------------
   * Exposition aux champs électromagnétiques (étape 4) : périmètre de sécurité (IEC 62232, méthode de l'enveloppe)
   * et niveaux de référence de l'ICNIRP 2020 (tableau 5 : densité de puissance incidente, moyenne sur 30 min)
   * ------------------------------------------------------------------ */

  /** Niveau de référence (W/m²) : public 400 MHz – 2 GHz f/200, 2 – 300 GHz 10 ; travailleurs f/40 et 50 (f en MHz). */
  function limiteIcnirp(fGHz, qui = 'public') {
    const fM = fGHz * 1000;
    if (qui === 'travailleurs') return fGHz < 2 ? fM / 40 : 50;
    return fGHz < 2 ? fM / 200 : 10;
  }
  /** Facteur de puissance réelle par défaut des antennes actives (IEC 62232:2022, approche statistique) et part TDD. */
  const F_PR_DEFAUT = 0.25;

  /**
   * Gain de l'enveloppe des faisceaux de trafic (dBi) : dans chaque direction, gain du faisceau pointé exactement
   * vers elle (|h|²) ; panneau hybride : faisceau analogique pointé (gainDbi avec pointage).
   */
  function enveloppeTrafic(k, dir, reglage = {}) {
    const a = signature(k, dir, reglage);
    if (a) return 10 * Math.log10(Math.max(norme2(a), 1e-30));
    return gainDbi(k, dir, Object.assign({}, reglage, { pointage: dir }));
  }

  /**
   * Périmètre de sécurité d'une station. o : { cfg (antenne active) ou passive { gainDbi, ouvertureHDeg,
   * ouvertureVDeg, inclinaisonDeg }, puissanceW (totale, toutes polarisations), fGHz, hauteurM (au-dessus du sol),
   * fpr (facteur de puissance réelle, actives : 0,25 par défaut ; 1 = puissance maximale théorique), tdd (part
   * d'émission, actives 0,7 ; passives 1), reglage }.
   *   S(r, direction) = P · F · G(direction) / (4π r²) ; F = F_TDD × F_PR
   *   distance de conformité dans une direction : r = √(P · F · G / (4π S_lim))
   * Rend { limites, distances { public, travailleurs } (dans la direction du maximum), contours (vue de dessus :
   * azimut −90° à 90° ; vue de côté : élévation −90° à 90°, en m), sol [{ x, sPct }] (public, le long de l'axe),
   * solMaxPct, gMaxDbi, pireW, F, etapes }.
   */
  function exposition(o) {
    const k = o.cfg ? (o.cfg.ne ? o.cfg : config(o.cfg)) : null;
    const reglage = o.reglage || {};
    const fGHz = k ? k.fGHz : o.fGHz;
    const P = o.puissanceW;
    const tdd = o.tdd !== undefined ? o.tdd : k ? PART_DL_TDD : 1;
    const fpr = o.fpr !== undefined ? o.fpr : k ? F_PR_DEFAUT : 1;
    const F = tdd * fpr;
    const h = o.hauteurM || 30;
    // Gain dans une direction (site) : enveloppe des faisceaux (active) ou diagramme du secteur (passive, 3GPP)
    const pas = o.passive || {};
    const gain = k
      ? (dir) => enveloppeTrafic(k, dir, reglage)
      : (dir) => {
          const aH = Math.min(12 * Math.pow(dir.azDeg / (pas.ouvertureHDeg || 65), 2), 25);
          const aV = Math.min(12 * Math.pow((dir.elDeg + (pas.inclinaisonDeg || 0)) / (pas.ouvertureVDeg || 7), 2), 20);
          return pas.gainDbi - Math.min(aH + aV, 25);
        };
    const lim = { public: limiteIcnirp(fGHz, 'public'), travailleurs: limiteIcnirp(fGHz, 'travailleurs') };
    const dist = (gDbi, sLim) => Math.sqrt((P * F * Math.pow(10, gDbi / 10)) / (4 * Math.PI * sLim));
    // Maximum de l'enveloppe : grille de 2° dans le secteur balayé
    let gMax = -Infinity;
    let dMax = { azDeg: 0, elDeg: 0 };
    for (let az = -60; az <= 60; az += 2)
      for (let el = -30; el <= 10; el += 1) {
        const g = gain({ azDeg: az, elDeg: el });
        if (g > gMax) {
          gMax = g;
          dMax = { azDeg: az, elDeg: el };
        }
      }
    // Affinage autour du maximum de la grille (pas de 0,1°)
    const g0 = dMax;
    for (let az = g0.azDeg - 2; az <= g0.azDeg + 2 + 1e-9; az += 0.2)
      for (let el = g0.elDeg - 1; el <= g0.elDeg + 1 + 1e-9; el += 0.1) {
        const dir = { azDeg: +az.toFixed(2), elDeg: +el.toFixed(2) };
        const g = gain(dir);
        if (g > gMax) {
          gMax = g;
          dMax = dir;
        }
      }
    const distances = { public: dist(gMax, lim.public), travailleurs: dist(gMax, lim.travailleurs) };
    // Contours (enveloppe) : vue de dessus à l'élévation du maximum, vue de côté à l'azimut du maximum
    const contour = (vue, sLim) => {
      const pts = [];
      for (let a = -90; a <= 90; a += 2) {
        const dir = vue === 'dessus' ? { azDeg: a, elDeg: dMax.elDeg } : { azDeg: dMax.azDeg, elDeg: a };
        pts.push({ angle: a, r: dist(gain(dir), sLim) });
      }
      return pts;
    };
    const contours = { dessus: { public: contour('dessus', lim.public), travailleurs: contour('dessus', lim.travailleurs) }, cote: { public: contour('cote', lim.public), travailleurs: contour('cote', lim.travailleurs) } };
    const etendue = (pts, axe) => pts.reduce((m, q) => Math.max(m, Math.abs(q.r * (axe === 'x' ? Math.cos(q.angle * RAD) : Math.sin(q.angle * RAD)))), 0);
    const boite = {
      public: { profondeur: etendue(contours.dessus.public, 'x'), demiLargeur: etendue(contours.dessus.public, 'y'), dessous: Math.max(0, ...contours.cote.public.filter((q) => q.angle < 0).map((q) => -q.r * Math.sin(q.angle * RAD))), dessus: Math.max(0, ...contours.cote.public.filter((q) => q.angle > 0).map((q) => q.r * Math.sin(q.angle * RAD))) },
    };
    // Exposition au sol (1,5 m) le long de l'azimut du maximum
    const sol = [];
    let solMax = 0;
    let solMaxX = 0;
    for (let i = 1; i <= 120; i++) {
      const x = Math.pow(10, Math.log10(2) + (i / 120) * (Math.log10(2000) - Math.log10(2)));
      const dz = h - 1.5;
      const r = Math.hypot(x, dz);
      const sW = (P * F * Math.pow(10, gain({ azDeg: dMax.azDeg, elDeg: -Math.atan2(dz, x) / RAD }) / 10)) / (4 * Math.PI * r * r);
      const pct = (100 * sW) / lim.public;
      sol.push({ x, sWm2: sW, pct });
      if (pct > solMax) {
        solMax = pct;
        solMaxX = x;
      }
    }
    const f2 = (v) => fmt(v, 2);
    const pire = P * Math.pow(10, gMax / 10);
    const etapes = [
      st('bac', 'Niveau de référence de l’ICNIRP 2020 (public)', fGHz < 2 ? 'S_lim = f(MHz) / 200' : 'S_lim = 10 W/m² (2 à 300 GHz)', `f = ${fmt(fGHz, 1)} GHz ; travailleurs : ${fmt(lim.travailleurs, 1)} W/m²`, lim.public, 'W/m²', 'Densité de puissance incidente moyennée sur 30 minutes, corps entier (ICNIRP 2020, tableau 5).'),
      st('licence', k ? 'Gain maximal de l’enveloppe des faisceaux' : 'Gain de l’antenne de secteur', k ? 'G_env(θ, φ) = gain du faisceau pointé vers (θ, φ) = |h(θ, φ)|²' : 'G = gain dans l’axe', k ? `maximum vers l’azimut ${fmt(dMax.azDeg, 0)}°, l’élévation ${fmt(dMax.elDeg, 0)}°` : '', gMax, 'dBi', k ? 'Méthode de l’enveloppe (IEC 62232) : tous les faisceaux que le panneau peut former, pas un seul.' : ''),
      st('bac', 'PIRE maximale', 'PIRE = P_tot × G', `${fmt(P, P < 10 ? 2 : 0)} W × 10^(${f2(gMax)}/10)`, 10 * Math.log10(pire * 1000), 'dBm', `${fmt(pire / 1000, 1)} kW`),
      st('licence', 'Facteur de puissance réelle', 'F = F_TDD × F_PR', k ? `F_TDD = ${fmt(tdd, 2)} (part du temps en émission) ; F_PR = ${fmt(fpr, 2)} (${fpr < 1 ? 'puissance moyenne réelle sur 6 min, IEC 62232 : un faisceau ne reste pas sur le même point' : 'puissance maximale théorique'})` : 'antenne passive à pleine charge', F, '', k && fpr < 1 ? 'Le facteur F_PR doit être garanti par un dispositif de contrôle de la puissance de la station (IEC 62232:2022).' : ''),
      st('bac', 'Distance de conformité (public), devant le panneau', 'D = √(P_tot · F · G / (4π · S_lim))', `= √(${fmt(P, P < 10 ? 2 : 0)} × ${fmt(F, 3)} × ${fmt(Math.pow(10, gMax / 10), 0)} / (4π × ${fmt(lim.public, 1)}))`, distances.public, 'm', 'En deçà, l’accès du public est interdit (balisage, zone réservée).'),
      st('bac', 'Distance de conformité (travailleurs)', 'D = √(P_tot · F · G / (4π · S_lim,trav))', `S_lim,trav = ${fmt(lim.travailleurs, 1)} W/m²`, distances.travailleurs, 'm', 'Intervention plus près : coupure ou réduction de la puissance de la station.'),
      st('master', 'Périmètre public : boîte englobante', 'contour r(θ, φ) = √(P · F · G_env(θ, φ) / (4π S_lim))', `largeur ${fmt(2 * boite.public.demiLargeur, 1)} m ; au-dessus de l’antenne ${fmt(boite.public.dessus, 1)} m ; en dessous ${fmt(boite.public.dessous, 1)} m`, boite.public.profondeur, 'm', 'Profondeur devant le panneau (IEC 62232 : forme de la zone de conformité).'),
      st('licence', 'Exposition maximale au sol (public)', 'S_sol = P · F · G(θ) / (4π r²), r = √(x² + (h − 1,5)²)', `antenne à ${fmt(h, 0)} m ; maximum à ${fmt(solMaxX, 0)} m du pied du pylône`, solMax, '% de la limite', solMax < 100 ? 'Conforme au sol : le périmètre est en hauteur, hors de portée du public.' : 'Dépassement au sol : relever l’antenne, l’incliner moins ou réduire la puissance.'),
    ];
    return { limites: lim, F, tdd, fpr, gMaxDbi: gMax, direction: dMax, pireW: pire, distances, contours, boite, sol, solMaxPct: solMax, solMaxX, hauteurM: h, fGHz, etapes };
  }

  /**
   * Ouverture horizontale à 3 dB d'un faisceau pointé à azDeg de l'axe (réseau linéaire uniforme de C colonnes
   * au pas dH λ) : θ3dB ≈ 0,886 / (C · dH · cos az) rad, bornée à l'ouverture de l'élément (65°). Pour l'affichage.
   */
  function ouvertureHApproxDeg(cfg, azDeg = 0) {
    const k = cfg.ne ? cfg : config(cfg);
    const c = Math.max(0.2, Math.cos(Math.min(80, Math.abs(azDeg)) * RAD));
    return Math.min(ELEMENT.phi3dB, (0.886 / (k.colonnes * k.dH * c)) / RAD);
  }

  MBV.Mimo = {
    ouvertureHApproxDeg,
    limiteIcnirp,
    F_PR_DEFAUT,
    enveloppeTrafic,
    exposition,
    debitNr,
    COUCHES_DEFAUT,
    couchesDefaut,
    PRECODAGES,
    signature,
    inverseComplexe,
    precodage,
    correlation,
    muMimo,
    contamination,
    sinrDb,
    ELEMENT,
    CONFIGS,
    BORNES,
    SEUIL_LOBE_RESEAU_DB,
    config,
    element,
    vecteur,
    versPanneau,
    angles,
    poids,
    facteurReseau2,
    gainDbi,
    gainAxeDbi,
    coupe,
    maximum,
    maximumGlobal,
    ecartDeg,
    caracteristiques,
    facteurSousReseauDb,
    faisceauxSsb,
    enveloppeSsb,
    livreCodes,
    meilleurFaisceau,
    BANDES_NR,
    bandeNrDe,
    PART_DL_TDD,
    GAIN_UE_FR2_DBI,
    CQI_NR,
    cqiNr,
    SCENARIOS,
    scenarioDe,
    probaLos,
    perteTr38901,
    DMAX_M,
    gainsVers,
    elevationDeg,
    celluleNr,
  };
})(typeof window !== 'undefined' ? window : globalThis);
