/* =====================================================================
 * catalogue.js — Catalogues constructeurs (sans page ni réseau)
 * MicroWave, BLR & VSAT Lab
 *
 * Phase 4, étape 1 : lecture des fichiers d'antennes des constructeurs.
 *   - format Planet « .msi » : en-tête (NAME, MAKE, FREQUENCY en MHz, GAIN
 *     en dBi ou dBd, H_WIDTH, V_WIDTH, FRONT_TO_BACK, POLARIZATION…), puis
 *     les diagrammes HORIZONTAL n et VERTICAL n : « angle affaiblissement »,
 *     affaiblissement en dB par rapport au maximum (≥ 0) ;
 *   - format NSMA (TIA/EIA-804, « .ant », « .nsm ») : champs « CLÉ:,valeur »
 *     (ANTMAN, MODNUM, LOWFRQ / HGHFRQ en MHz, MDGAIN, GUNITS, AZWIDT…),
 *     puis des coupes PATCUT (HH, HV, VV, VH…) de lignes « angle,valeur »,
 *     valeurs relatives (dBr, ≤ 0) ou absolues (dBi) selon GUNITS ;
 *   - archives .zip de plusieurs fichiers (MBV.Terrain.lireZip).
 * Chaque antenne garde ses diagrammes en affaiblissement (dB ≥ 0) par
 * rapport au gain maximal, angles de 0 à 360° ; attenuation(coupe, angle)
 * interpole linéairement, en raccordant 359° et 0°.
 *
 * Phase 4, étape 3 : fiches radio des constructeurs (JSON ou CSV, modèle
 * MODELE_CSV) : seuils à TEB 10⁻⁶, puissance d'émission et débit par largeur
 * de canal et par modulation, Kn, XPIF ; contrôles (seuils croissants avec la
 * modulation, valeurs plausibles) ; magasin.radios, Stock.radios.
 *
 * Phase 4, étape 4 : copie des équipements utilisés dans le projet (format de
 * fichier 5 : completer, equipementsDe, lireEquipements, trouverPour : copie
 * du projet, puis catalogue du poste), empreinte du contenu, bibliothèque
 * modifiable (modifierAntenne, modifierRadio, dupliquer) et export
 * (ecrireRadiosCsv, ecrireMsi, ecrireNsma : relus à l'identique).
 *
 * Phase 4, étape 5 : contrôle à ± 0,5 dB contre la documentation du
 * constructeur (gain système = puissance − seuil, cas de bilan publiés
 * reproduits par le moteur, fidélité du bilan), comparaison indicative au
 * modèle générique, résumé pour le dossier technique.
 *
 * Phase 4, étape 6 : catalogue de démonstration (demonstration : antennes
 * d'après l'enveloppe UIT-R F.699 et fiches radio typiques, marquées
 * « DÉMONSTRATION », fabriquées par le code), utilisé par le TP 23.
 *
 * Contenu (MBV.Catalogue) : lireMsi, lireNsma, lire, Antenne, Magasin,
 * Stock (IndexedDB « mbv-catalogue », rien n'est envoyé), preparer().
 *
 * Les fichiers des constructeurs ne vont jamais dans le dépôt ni dans les
 * paquets : l'utilisateur les importe sur chaque poste. Étape 1 : consultation
 * seulement, aucun résultat de calcul changé. Fonctionne sous Node 18+.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  const BASE = 'mbv-catalogue';
  const COUPES = ['H', 'V', 'HH', 'HV', 'VV', 'VH'];
  const EXTENSIONS = /\.(msi|pln|ant|nsm|adf|txt)$/i;

  /* ------------------------------------------------------------------
   * 1. OUTILS
   * ------------------------------------------------------------------ */
  function texteDe(x) {
    if (typeof x === 'string') return x;
    const o = x instanceof Uint8Array ? x : new Uint8Array(x);
    // UTF-8 si possible, sinon Latin-1 (fichiers anciens des constructeurs)
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(o);
    } catch (e) {
      return new TextDecoder('latin1').decode(o);
    }
  }
  const nombre = (s) => {
    const x = Number(String(s).trim().replace(',', '.'));
    return Number.isFinite(x) ? x : NaN;
  };
  const base = (nom) => String(nom).replace(/^.*[\\/]/, '');
  /** Critère d'accord avec la documentation du constructeur (dB, phase 4, étape 5). */
  const TOLERANCE_DB = 0.5;
  /** Nombre à une décimale, virgule décimale et signe moins typographique (messages). */
  const arr1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',').replace('-', '−');
  /** Angle ramené à [0, 360). */
  const norm = (a) => ((a % 360) + 360) % 360;

  /**
   * Diagramme : liste [angle, affaiblissement ≥ 0] → { angles, att } triés sur [0, 360),
   * doublons d'angle (−180 et 180, 0 et 360) fusionnés.
   */
  function diagramme(points, nom, coupe) {
    if (points.length < 3) throw new Error(`${nom} : diagramme ${coupe} incomplet (${points.length} point${points.length > 1 ? 's' : ''})`);
    const m = new Map();
    for (const [a, v] of points) {
      if (!Number.isFinite(a) || !Number.isFinite(v)) throw new Error(`${nom} : diagramme ${coupe}, valeur illisible`);
      if (v < -0.5) throw new Error(`${nom} : diagramme ${coupe}, affaiblissement négatif (${v} dB à ${a}°)`);
      const k = Math.round(norm(a) * 1000) / 1000;
      if (!m.has(k)) m.set(k, Math.max(0, v));
    }
    const angles = [...m.keys()].sort((x, y) => x - y);
    return { angles, att: angles.map((a) => m.get(a)) };
  }

  /* ------------------------------------------------------------------
   * 2. FORMAT PLANET (.msi)
   * ------------------------------------------------------------------ */
  function lireMsi(texte, nom = 'antenne.msi') {
    const lignes = texteDe(texte).replace(/^﻿/, '').split(/\r\n|\n|\r/);
    const tete = {};
    const diagrammes = {};
    let i = 0;
    for (; i < lignes.length; i++) {
      const l = lignes[i].trim();
      if (!l) continue;
      const m = /^(HORIZONTAL|VERTICAL)\s+(\d+)\s*$/i.exec(l);
      if (m) {
        const coupe = m[1].toUpperCase() === 'HORIZONTAL' ? 'H' : 'V';
        const n = Number(m[2]);
        const pts = [];
        let j = i + 1;
        for (; j < lignes.length && pts.length < n; j++) {
          const t = lignes[j].trim();
          if (!t) continue;
          const c = t.split(/[\s;,]+/);
          if (c.length < 2 || !Number.isFinite(nombre(c[0]))) break;
          pts.push([nombre(c[0]), nombre(c[1])]);
        }
        if (pts.length !== n) throw new Error(`${nom} : diagramme ${m[1].toUpperCase()} annoncé avec ${n} points, ${pts.length} lus`);
        diagrammes[coupe] = diagramme(pts, nom, coupe);
        i = j - 1;
        continue;
      }
      const k = /^([A-Z_]+)\s*(.*)$/i.exec(l);
      if (k && !Object.keys(diagrammes).length) tete[k[1].toUpperCase()] = k[2].trim();
    }
    if (!diagrammes.H && !diagrammes.V) throw new Error(`${nom} : aucun diagramme HORIZONTAL ou VERTICAL (format .msi attendu)`);
    const g = /^\s*([-\d.,]+)\s*(dBd|dBi)?/i.exec(tete.GAIN || '');
    if (!g) throw new Error(`${nom} : gain (GAIN) absent ou illisible`);
    const gainDbi = nombre(g[1]) + (g[2] && /dbd/i.test(g[2]) ? 2.15 : 0);
    const f = nombre(tete.FREQUENCY);
    if (!(f > 0)) throw new Error(`${nom} : fréquence (FREQUENCY, MHz) absente ou illisible`);
    return new Antenne({
      format: 'msi',
      fichier: base(nom),
      fabricant: tete.MAKE || '',
      modele: tete.NAME || base(nom).replace(EXTENSIONS, ''),
      fMHz: f,
      fMinMHz: f,
      fMaxMHz: f,
      gainDbi,
      ouvertureH: nombre(tete.H_WIDTH),
      ouvertureV: nombre(tete.V_WIDTH),
      avantArriere: nombre(tete.FRONT_TO_BACK),
      polarisation: tete.POLARIZATION || '',
      commentaire: tete.COMMENT || '',
      diagrammes,
    });
  }

  /* ------------------------------------------------------------------
   * 3. FORMAT NSMA (TIA/EIA-804)
   * ------------------------------------------------------------------ */
  function lireNsma(texte, nom = 'antenne.ant') {
    const lignes = texteDe(texte).replace(/^﻿/, '').split(/\r\n|\n|\r/);
    const champ = {};
    const coupes = [];
    let courante = null;
    for (const brute of lignes) {
      const l = brute.trim();
      if (!l) continue;
      const k = /^([A-Z0-9_]+)\s*:\s*,?\s*(.*)$/i.exec(l);
      if (k) {
        const cle = k[1].toUpperCase();
        const val = k[2].replace(/,\s*$/, '').trim();
        if (cle === 'PATCUT') {
          courante = { coupe: val.toUpperCase().replace(/[^A-Z]/g, ''), pts: [] };
          coupes.push(courante);
        } else if (cle === 'ENDFIL') break;
        else if (courante && (cle === 'POLARI' || cle === 'NUPOIN' || cle === 'NUPOINTS' || cle === 'FSTLST')) courante[cle] = val;
        else champ[cle] = val;
        continue;
      }
      if (courante) {
        const c = l.split(/[\s,;]+/).filter(Boolean);
        if (c.length >= 2 && Number.isFinite(nombre(c[0])) && Number.isFinite(nombre(c[1]))) courante.pts.push([nombre(c[0]), nombre(c[1])]);
      }
    }
    if (!coupes.length) throw new Error(`${nom} : aucune coupe PATCUT (format NSMA attendu)`);
    const unites = String(champ.GUNITS || 'DBI/DBR').toUpperCase().split('/');
    const g = nombre(champ.MDGAIN !== undefined && champ.MDGAIN !== '' ? champ.MDGAIN : champ.HGGAIN || champ.LWGAIN);
    if (!Number.isFinite(g)) throw new Error(`${nom} : gain (MDGAIN) absent ou illisible`);
    const gainDbi = g + (unites[0] === 'DBD' ? 2.15 : 0);
    const relatif = (unites[1] || 'DBR') !== 'DBI' && (unites[1] || 'DBR') !== 'DBD';
    const diagrammes = {};
    for (const c of coupes) {
      // Coupes reconnues : HH, HV, VV, VH (azimut), ELHH… (élévation) ; autres gardées sous leur nom
      const id = /^EL(HH|VV|HV|VH)$/.test(c.coupe) ? 'V' + c.coupe.slice(2) : c.coupe;
      const pts = c.pts.map(([a, v]) => [a, relatif ? -v : gainDbi - v]);
      if (!diagrammes[id]) diagrammes[id] = diagramme(pts, nom, c.coupe);
    }
    // Copolarisation dans les coupes H / V habituelles (pour les calculs)
    if (!diagrammes.H) diagrammes.H = diagrammes.HH || diagrammes.VV;
    const lo = nombre(champ.LOWFRQ);
    const hi = nombre(champ.HGHFRQ);
    const f = nombre(champ.PATFRE) || (lo > 0 && hi > 0 ? (lo + hi) / 2 : lo || hi);
    if (!(f > 0)) throw new Error(`${nom} : fréquence (LOWFRQ / HGHFRQ / PATFRE, MHz) absente ou illisible`);
    return new Antenne({
      format: 'nsma',
      fichier: base(nom),
      fabricant: champ.ANTMAN || '',
      modele: champ.MODNUM || base(nom).replace(EXTENSIONS, ''),
      fMHz: f,
      fMinMHz: lo > 0 ? lo : f,
      fMaxMHz: hi > 0 ? hi : f,
      gainDbi,
      ouvertureH: nombre(champ.AZWIDT),
      ouvertureV: nombre(champ.ELWIDT),
      avantArriere: nombre(champ.FRTOBA),
      polarisation: (coupes.find((c) => c.POLARI) || {}).POLARI || '',
      commentaire: [champ.DESCR1, champ.DESCR2].filter(Boolean).join(' '),
      diagrammes,
    });
  }

  /* ------------------------------------------------------------------
   * 4. ANTENNE
   * ------------------------------------------------------------------ */
  function Antenne(o) {
    Object.assign(this, o);
    this.id = this.id || `${this.fabricant || 'sans-fabricant'}/${this.modele}@${Math.round(this.fMHz)}${this.polarisation ? '/' + this.polarisation : ''}`;
  }
  Antenne.prototype = {
    /** Affaiblissement (dB ≥ 0) par rapport au maximum dans la coupe, à l'angle donné (°) ; null si la coupe manque. */
    attenuation(coupe, angleDeg) {
      const d = this.diagrammes[coupe];
      if (!d) return null;
      const a = norm(angleDeg);
      const A = d.angles;
      const n = A.length;
      // Intervalle [A[k], A[k+1]] contenant a, avec raccord 359° → 0°
      let k = n - 1;
      for (let i = 0; i < n; i++)
        if (A[i] > a) {
          k = i - 1;
          break;
        }
      const i0 = k < 0 ? n - 1 : k;
      const i1 = (i0 + 1) % n;
      const a0 = A[i0];
      let a1 = A[i1];
      let x = a;
      if (a1 <= a0) a1 += 360;
      if (x < a0) x += 360;
      const t = a1 === a0 ? 0 : (x - a0) / (a1 - a0);
      return d.att[i0] + t * (d.att[i1] - d.att[i0]);
    },
    /** Gain (dBi) dans la coupe à l'angle donné. */
    gain(coupe, angleDeg) {
      const at = this.attenuation(coupe, angleDeg);
      return at === null ? null : this.gainDbi - at;
    },
    /** Diamètre équivalent d'une parabole de même gain (rendement 0,55), en m : indication seulement. */
    diametreEquivalentM() {
      const lambda = 299.792458 / this.fMHz;
      return (lambda / Math.PI) * Math.sqrt(Math.pow(10, this.gainDbi / 10) / 0.55);
    },
  };
  /** Description pour la liste et le stockage (objet simple, diagrammes compris). */
  function fiche(a) {
    const o = {};
    for (const k of ['id', 'format', 'fichier', 'fabricant', 'modele', 'fMHz', 'fMinMHz', 'fMaxMHz', 'gainDbi', 'ouvertureH', 'ouvertureV', 'avantArriere', 'polarisation', 'commentaire', 'importe', 'modifie', 'origine']) if (a[k] !== undefined && !(typeof a[k] === 'number' && Number.isNaN(a[k]))) o[k] = a[k];
    o.diagrammes = {};
    for (const [c, d] of Object.entries(a.diagrammes || {})) o.diagrammes[c] = { angles: Array.from(d.angles), att: Array.from(d.att) };
    return o;
  }

  /* ------------------------------------------------------------------
   * 4 bis. FICHES RADIO (phase 4, étape 3) : JSON ou CSV
   *   Une fiche = fabricant, modèle, bandes (GHz), XPIF (dB, facultatif) et,
   *   pour chaque largeur de canal et chaque modulation : seuil de réception
   *   à TEB 10⁻⁶ (dBm), puissance d'émission maximale (dBm), débit radio
   *   (Mbit/s), signature normalisée Kn (facultative).
   * ------------------------------------------------------------------ */
  const EXT_RADIOS = /\.(json|csv)$/i;
  /** Nom de modulation normalisé (4QAM = QPSK) pour comparer deux tables. */
  const canonMod = (id) => {
    const s = String(id || '').toUpperCase().replace(/[\s_-]+/g, '');
    return s === '4QAM' ? 'QPSK' : s;
  };
  /** Bits par symbole d'après le nom (QPSK, 4QAM → 2 ; 8PSK → 3 ; 1024QAM → 10 ; 4096QAM → 12), null si inconnu. */
  function bitsDe(id) {
    const s = canonMod(id);
    if (/^BPSK/.test(s)) return 1;
    if (/^QPSK/.test(s)) return 2;
    const m = /^(\d+)(QAM|APSK|PSK)/.exec(s);
    if (!m) return null;
    const b = Math.log2(Number(m[1]));
    return Number.isInteger(b) && b > 0 ? b : null;
  }
  /**
   * Indice de la modulation d'une table (triée par ordre croissant) qui correspond à « id » :
   * même nom, sinon la plus élevée qui n'a pas plus de bits ; id absent → la plus élevée.
   */
  function plafond(mods, id) {
    if (id === undefined || id === null || id === '') return mods.length - 1;
    const c = canonMod(id);
    const i = mods.findIndex((m) => canonMod(m.id) === c);
    if (i >= 0) return i;
    const b = bitsDe(id);
    if (b === null) return mods.length - 1;
    let k = 0;
    mods.forEach((m, j) => {
      const bm = Number.isFinite(m.bits) ? m.bits : bitsDe(m.id);
      if (bm !== null && bm <= b) k = j;
    });
    return k;
  }
  function Radio(o) {
    Object.assign(this, o);
    this.id = this.id || (this.fabricant ? `${this.fabricant}/${this.modele}` : this.modele);
  }
  Radio.prototype = {
    /** Modulations d'une largeur de canal (MHz), par ordre croissant, ou null. */
    canal(mhz) {
      const l = this.canaux[String(Math.round(Number(mhz) * 1000) / 1000)];
      return l && l.length ? l : null;
    },
    largeurs() {
      return Object.keys(this.canaux)
        .map(Number)
        .sort((a, b) => a - b);
    },
    /** La fréquence (GHz) est-elle dans une des bandes de la fiche ? (vrai si la fiche n'en donne pas) */
    couvre(fGHz) {
      return !this.bandes.length || this.bandes.some((b) => fGHz >= b.minGHz - 1e-9 && fGHz <= b.maxGHz + 1e-9);
    },
  };
  function ficheRadio(r) {
    const o = {};
    for (const k of ['id', 'format', 'fichier', 'fabricant', 'modele', 'xpifDb', 'ber', 'importe', 'modifie', 'origine']) if (r[k] !== undefined && r[k] !== null) o[k] = r[k];
    o.bandes = r.bandes.map((b) => ({ minGHz: b.minGHz, maxGHz: b.maxGHz }));
    o.notes = (r.notes || []).slice();
    o.canaux = {};
    for (const [c, l] of Object.entries(r.canaux)) o.canaux[c] = l.map((m) => Object.assign({}, m));
    return o;
  }
  /**
   * Construit et contrôle une fiche : o = { fabricant, modele, bandes, xpifDb, lignes : [{ canal,
   * modulation, seuil, puissance, debit, kn, bits, ou }] } (ou = « ligne 7 » ou « canal 28 MHz »).
   */
  function construireRadio(o, nom, format) {
    const err = [];
    const notes = [];
    const modele = String(o.modele || '').trim();
    if (!modele) throw new Error(`${base(nom)} : modèle de radio absent`);
    const dans = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
    const bandes = [];
    for (const b of o.bandes || []) {
      if (!dans(b.minGHz, 0.3, 300) || !dans(b.maxGHz, 0.3, 300) || b.maxGHz < b.minGHz) err.push(`bande ${b.minGHz} – ${b.maxGHz} GHz illisible ou inversée`);
      else if (!bandes.some((x) => x.minGHz === b.minGHz && x.maxGHz === b.maxGHz)) bandes.push({ minGHz: b.minGHz, maxGHz: b.maxGHz });
    }
    if (!bandes.length) notes.push('aucune bande de fréquences : fiche proposée pour toutes les bandes');
    const xpif = o.xpifDb;
    if (xpif !== undefined && xpif !== null && !dans(xpif, 0, 45)) err.push(`XPIF ${xpif} dB hors de 0 à 45 dB`);
    const canaux = {};
    let sansP = 0;
    let sansD = 0;
    let deduites = 0;
    const ecartsGs = [];
    for (const l of o.lignes) {
      const ou = l.ou ? l.ou + ' : ' : '';
      if (!dans(l.canal, 1, 5000)) {
        err.push(`${ou}largeur de canal illisible`);
        continue;
      }
      const id = String(l.modulation || '').trim();
      const bits = Number.isFinite(l.bits) ? l.bits : bitsDe(id);
      if (!id) err.push(`${ou}modulation absente`);
      else if (!dans(bits, 1, 16)) err.push(`${ou}modulation « ${id} » non reconnue (ajoutez une colonne bits)`);
      if (!dans(l.seuil, -130, -10)) err.push(`${ou}seuil ${Number.isFinite(l.seuil) ? l.seuil + ' dBm hors de −130 à −10 dBm' : 'absent ou illisible'}`);
      if (l.puissance !== undefined && l.puissance !== null && !dans(l.puissance, -20, 45)) err.push(`${ou}puissance ${l.puissance} dBm hors de −20 à 45 dBm`);
      if (l.debit !== undefined && l.debit !== null && !dans(l.debit, 0.01, 100000)) err.push(`${ou}débit ${l.debit} Mbit/s illisible`);
      if (l.kn !== undefined && l.kn !== null && !dans(l.kn, 0, 10)) err.push(`${ou}Kn ${l.kn} hors de 0 à 10`);
      if (l.gainSys !== undefined && l.gainSys !== null && !dans(l.gainSys, 40, 200)) err.push(`${ou}gain système ${l.gainSys} dB hors de 40 à 200 dB`);
      const m = { id, bits, seuilDbm: l.seuil };
      // Gain système de la documentation (puissance − seuil) : contrôle à ± 0,5 dB, ou puissance déduite s'il manque
      const gs = Number.isFinite(l.gainSys) ? l.gainSys : undefined;
      if (gs !== undefined) m.gainSysDb = gs;
      if (Number.isFinite(l.puissance)) {
        m.ptxDbm = l.puissance;
        if (gs !== undefined && Number.isFinite(l.seuil) && Math.abs(l.puissance - l.seuil - gs) > TOLERANCE_DB + 1e-9) ecartsGs.push(`${String(Math.round(l.canal * 1000) / 1000)} MHz ${id} (${arr1(l.puissance - l.seuil - gs)} dB)`);
      } else if (gs !== undefined && Number.isFinite(l.seuil)) {
        m.ptxDbm = Math.round((gs + l.seuil) * 1000) / 1000;
        deduites++;
      } else sansP++;
      if (Number.isFinite(l.debit)) m.debitMbps = l.debit;
      else sansD++;
      if (Number.isFinite(l.kn) && l.kn > 0) m.kn = l.kn;
      const c = String(Math.round(l.canal * 1000) / 1000);
      canaux[c] = canaux[c] || [];
      if (id && canaux[c].some((x) => canonMod(x.id) === canonMod(id))) err.push(`${ou}modulation ${id} en double pour le canal de ${c} MHz`);
      else canaux[c].push(m);
    }
    if (!Object.keys(canaux).length && !err.length) err.push('aucune modulation');
    for (const [c, l] of Object.entries(canaux)) {
      // Ordre des modulations : bits croissants (ordre du fichier à bits égaux : « 1024QAM Light » après « 1024QAM »)
      l.sort((a, b) => a.bits - b.bits);
      for (let i = 1; i < l.length; i++) {
        const [p, q] = [l[i - 1], l[i]];
        if (!(q.seuilDbm > p.seuilDbm)) err.push(`canal ${c} MHz : seuil de ${q.id} (${q.seuilDbm} dBm) pas plus élevé que celui de ${p.id} (${p.seuilDbm} dBm) ; une modulation plus élevée demande plus de signal`);
        if (Number.isFinite(p.debitMbps) && Number.isFinite(q.debitMbps) && q.debitMbps < p.debitMbps) err.push(`canal ${c} MHz : débit de ${q.id} (${q.debitMbps} Mbit/s) inférieur à celui de ${p.id}`);
        if (Number.isFinite(p.ptxDbm) && Number.isFinite(q.ptxDbm) && q.ptxDbm > p.ptxDbm + 1e-9 && !notes.some((n) => /puissance croissante/.test(n))) notes.push(`canal ${c} MHz : puissance croissante avec la modulation (${p.id} ${p.ptxDbm} dBm, ${q.id} ${q.ptxDbm} dBm) : à vérifier`);
      }
    }
    if (err.length) throw new Error(`${base(nom)} : ${modele} : ${err.slice(0, 4).join(' ; ')}${err.length > 4 ? ` (et ${err.length - 4} autre(s))` : ''}`);
    if (sansP) notes.push(`puissance d’émission absente pour ${sansP} modulation(s) : puissance réglée sur l’ODU, sans écart entre modulations`);
    if (deduites) notes.push(`puissance d’émission déduite du gain système pour ${deduites} modulation(s) (puissance = gain système + seuil)`);
    if (ecartsGs.length) notes.push(`gain système de la documentation différent de puissance − seuil de plus de ${arr1(TOLERANCE_DB)} dB : ${ecartsGs.slice(0, 4).join(', ')}${ecartsGs.length > 4 ? ` (et ${ecartsGs.length - 4} autre(s))` : ''} : à vérifier (faute de saisie, colonne décalée ?)`);
    if (sansD) notes.push(`débit absent pour ${sansD} modulation(s) : débit calculé par le simulateur`);
    const fab = String(o.fabricant || '').trim();
    return new Radio({ format, fichier: base(nom), fabricant: fab || undefined, modele, bandes, xpifDb: Number.isFinite(xpif) ? xpif : undefined, ber: o.ber || '1e-6', canaux, notes });
  }
  const val = (v) => (v === undefined || v === null || v === '' ? undefined : typeof v === 'number' ? v : nombre(v));
  /** Fiche(s) au format JSON : un objet, un tableau, ou { radios : […] }. */
  function lireRadiosJson(texte, nom) {
    let o;
    try {
      o = JSON.parse(texte);
    } catch (e) {
      throw new Error(`${base(nom)} : JSON illisible (${e.message})`);
    }
    const liste = Array.isArray(o) ? o : Array.isArray(o.radios) ? o.radios : [o];
    const radios = [];
    const erreurs = [];
    for (const r of liste) {
      try {
        if (!r || typeof r !== 'object' || !Array.isArray(r.canaux)) throw new Error(`${base(nom)} : fiche radio attendue (champs « modele » et « canaux »)`);
        const bandes = (r.bandesGHz || r.bandes || []).map((b) => (Array.isArray(b) ? { minGHz: val(b[0]), maxGHz: val(b[1]) } : { minGHz: val(b.minGHz), maxGHz: val(b.maxGHz) }));
        const lignes = [];
        for (const c of r.canaux)
          for (const m of c.modulations || [])
            lignes.push({ ou: `canal ${c.largeurMHz} MHz, ${m.modulation || '?'}`, canal: val(c.largeurMHz), modulation: m.modulation, seuil: val(m.seuilDbm), puissance: val(m.puissanceDbm), debit: val(m.debitMbps), kn: val(m.kn), bits: val(m.bits), gainSys: val(m.gainSystemeDb !== undefined ? m.gainSystemeDb : m.gainSysDb) });
        radios.push(construireRadio({ fabricant: r.fabricant, modele: r.modele, bandes, xpifDb: val(r.xpifDb), ber: r.ber, lignes }, nom, 'json'));
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    return { radios, erreurs };
  }
  const COLONNES_RADIO = {
    fabricant: ['fabricant', 'constructeur', 'manufacturer'],
    modele: ['modele', 'model', 'radio'],
    bmin: ['bande_min_ghz', 'f_min_ghz', 'fmin_ghz'],
    bmax: ['bande_max_ghz', 'f_max_ghz', 'fmax_ghz'],
    canal: ['canal_mhz', 'largeur_mhz', 'largeur_de_canal_mhz', 'channel_mhz'],
    modulation: ['modulation'],
    seuil: ['seuil_dbm', 'seuil_teb_1e_6_dbm', 'threshold_dbm', 'rx_threshold_dbm'],
    puissance: ['puissance_dbm', 'ptx_dbm', 'tx_power_dbm'],
    debit: ['debit_mbps', 'debit_mbit_s', 'capacite_mbps', 'capacity_mbps'],
    kn: ['kn'],
    xpif: ['xpif_db', 'xpif'],
    bits: ['bits'],
    gainSys: ['gain_systeme_db', 'gain_systeme', 'system_gain_db', 'system_gain'],
  };
  /** Découpe une ligne CSV (guillemets « " » admis). */
  function champsCsv(ligne, sep) {
    const r = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < ligne.length; i++) {
      const ch = ligne[i];
      if (q) {
        if (ch === '"' && ligne[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) {
        r.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    r.push(cur.trim());
    return r;
  }
  /** Fiche(s) au format CSV : une ligne par largeur de canal et par modulation, en-tête obligatoire, « ; » ou « , ». */
  function lireRadiosCsv(texte, nom) {
    const lignes = texte.replace(/^﻿/, '').split(/\r?\n/);
    const utiles = lignes.map((l, i) => [l, i + 1]).filter(([l]) => l.trim() && !/^\s*#/.test(l));
    if (!utiles.length) throw new Error(`${base(nom)} : fichier vide`);
    const t0 = utiles[0][0];
    const sep = (t0.match(/;/g) || []).length ? ';' : (t0.match(/\t/g) || []).length ? '\t' : ',';
    const cle = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const tete = champsCsv(t0, sep).map(cle);
    const col = {};
    for (const [k, noms] of Object.entries(COLONNES_RADIO)) {
      const i = tete.findIndex((h) => noms.includes(h));
      if (i >= 0) col[k] = i;
    }
    const manque = ['modele', 'canal', 'modulation', 'seuil'].filter((k) => col[k] === undefined);
    if (manque.length) throw new Error(`${base(nom)} : colonne(s) absente(s) : ${manque.map((k) => COLONNES_RADIO[k][0]).join(', ')} (voir le modèle de fiche)`);
    const num = (v) => {
      if (v === undefined || v === '') return undefined;
      const x = Number(String(v).replace(/\s/g, '').replace(sep === ',' ? /^$/ : ',', '.'));
      return Number.isFinite(x) ? x : NaN;
    };
    const groupes = new Map();
    for (const [l, n] of utiles.slice(1)) {
      const c = champsCsv(l, sep);
      const g = (k) => (col[k] === undefined ? undefined : c[col[k]]);
      const k = `${g('fabricant') || ''}/${g('modele') || ''}`;
      if (!groupes.has(k)) groupes.set(k, { fabricant: g('fabricant'), modele: g('modele'), bandes: [], lignes: [], xpif: undefined });
      const G = groupes.get(k);
      const [bmin, bmax] = [num(g('bmin')), num(g('bmax'))];
      if (bmin !== undefined || bmax !== undefined) G.bandes.push({ minGHz: bmin, maxGHz: bmax });
      const x = num(g('xpif'));
      if (x !== undefined && G.xpif === undefined) G.xpif = x;
      G.lignes.push({ ou: `ligne ${n}`, canal: num(g('canal')), modulation: g('modulation'), seuil: num(g('seuil')), puissance: num(g('puissance')), debit: num(g('debit')), kn: num(g('kn')), bits: num(g('bits')), gainSys: num(g('gainSys')) });
    }
    const radios = [];
    const erreurs = [];
    for (const G of groupes.values()) {
      try {
        radios.push(construireRadio({ fabricant: G.fabricant, modele: G.modele, bandes: G.bandes, xpifDb: G.xpif, lignes: G.lignes }, nom, 'csv'));
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    if (!radios.length && !erreurs.length) throw new Error(`${base(nom)} : aucune ligne de modulation`);
    return { radios, erreurs };
  }
  function lireRadios(texte, nom) {
    const t = texteDe(texte);
    return /\.json$/i.test(nom) || /^\s*[[{]/.test(t) ? lireRadiosJson(t, nom) : lireRadiosCsv(t, nom);
  }
  /** Modèle de fiche à remplir (CSV, « ; » et virgule décimale, ouvrable dans un tableur). Valeurs d'exemple fictives. */
  const MODELE_CSV = (() => {
    const t = [
      '# Fiche radio pour MicroWave, BLR & VSAT Lab : une ligne par largeur de canal et par modulation.',
      '# seuil_dbm : seuil de réception à TEB 10^-6 (dBm) ; puissance_dbm : puissance d’émission maximale de la modulation (dBm) ;',
      '# debit_mbps : débit radio (Mbit/s) ; kn : signature normalisée (facultative) ; xpif_db : gain du XPIC (facultatif) ;',
      '# gain_systeme_db : gain système de la documentation (puissance − seuil, facultatif) : contrôlé à ± 0,5 dB ; puissance déduite s’il est seul.',
      '# Les lignes commençant par # sont ignorées. Valeurs d’EXEMPLE fictives : remplacez-les par celles de la fiche du constructeur.',
      'fabricant;modele;bande_min_ghz;bande_max_ghz;canal_mhz;modulation;seuil_dbm;puissance_dbm;debit_mbps;kn;xpif_db;gain_systeme_db',
    ];
    const mods = [
      ['QPSK', -88.5, 27, 41],
      ['16QAM', -82, 25, 83],
      ['32QAM', -79, 24, 104],
      ['64QAM', -76, 24, 125],
      ['128QAM', -73, 23, 146],
      ['256QAM', -70, 22, 167],
      ['512QAM', -67, 21, 188],
      ['1024QAM', -64, 20, 209],
    ];
    const v = (x) => String(x).replace('.', ',');
    for (const [c, dS, fD] of [
      [28, 0, 1],
      [56, 3, 2],
    ])
      for (const [m, s, p, d] of mods) t.push(`EXEMPLE;RADIO-7-8;7,125;8,5;${c};${m};${v(s + dS)};${p};${d * fD};;20;${v(p - s - dS)}`);
    return t.join('\r\n') + '\r\n';
  })();

  /* ------------------------------------------------------------------
   * 5. LECTURE D'UN GROUPE DE FICHIERS (archives comprises)
   * ------------------------------------------------------------------ */
  /** Lit un fichier d'antenne : format reconnu au contenu (.msi ou NSMA). */
  function lireAntenne(texte, nom) {
    const t = texteDe(texte);
    if (/^\s*(REVNUM|ANTMAN|PATCUT)\s*:/im.test(t)) return lireNsma(t, nom);
    if (/^\s*(HORIZONTAL|VERTICAL)\s+\d+\s*$/im.test(t)) return lireMsi(t, nom);
    throw new Error(`${base(nom)} : format d’antenne non reconnu (attendus : Planet .msi, NSMA .ant)`);
  }
  /**
   * fichiers : [{ nom, octets }] (.msi, .pln, .ant, .nsm, .adf, .txt, ou .zip).
   * Fiches radio : .json, .csv. Rend { antennes, radios, ignores } ; un fichier illisible est
   * signalé, les autres sont lus.
   */
  async function lire(fichiers) {
    const antennes = [];
    const radios = [];
    const ignores = [];
    const zip = MBV.Terrain && MBV.Terrain.lireZip;
    async function ajouter(nom, octets, profondeur) {
      const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
      if (o.length >= 4 && o[0] === 0x50 && o[1] === 0x4b && o[2] === 3 && o[3] === 4) {
        if (!zip) throw new Error(`${nom} : lecture des archives ZIP indisponible (terrain.js absent)`);
        if (profondeur > 1) return;
        const garder = (n) => !/\/$/.test(n) && !/(^|\/)__MACOSX\//.test(n) && (EXTENSIONS.test(n) || EXT_RADIOS.test(n) || /\.zip$/i.test(n));
        for (const e of await zip(nom, o, garder)) await ajouter(e.nom, e.donnees, profondeur + 1);
        return;
      }
      if (EXT_RADIOS.test(nom)) {
        if (/\.csv$/i.test(nom) && estCasBilan(o)) {
          ignores.push(`${base(nom)} : fichier de cas de bilan (banc de validation : node tools/validation.js --fiches), pas une fiche radio`);
          return;
        }
        try {
          const r = lireRadios(o, nom);
          radios.push(...r.radios);
          ignores.push(...r.erreurs);
        } catch (e) {
          ignores.push(e.message);
        }
        return;
      }
      if (!EXTENSIONS.test(nom)) {
        ignores.push(`${base(nom)} : type de fichier non lu`);
        return;
      }
      try {
        antennes.push(lireAntenne(o, nom));
      } catch (e) {
        ignores.push(e.message);
      }
    }
    for (const f of fichiers) await ajouter(f.nom, f.octets, 0);
    if (!antennes.length && !radios.length) throw new Error(`${fichiers.map((f) => f.nom).join(', ')} : aucune antenne ni fiche radio lue${ignores.length ? ' — ' + ignores.join(' ; ') : ''}`);
    return { antennes, radios, ignores };
  }

  /* ------------------------------------------------------------------
   * 6. MAGASIN ET STOCKAGE SUR LE POSTE
   * ------------------------------------------------------------------ */
  function Magasin() {
    this.antennes = [];
    this.radios = [];
    this._version = 0;
  }
  Magasin.prototype = {
    ajouter(a) {
      if (!(a instanceof Antenne)) a = new Antenne(a);
      this.antennes = this.antennes.filter((x) => x.id !== a.id).concat(a);
      this._version++;
      return a;
    },
    retirer(id) {
      const n = this.antennes.length;
      this.antennes = this.antennes.filter((x) => x.id !== id);
      if (this.antennes.length !== n) this._version++;
    },
    ajouterRadio(r) {
      if (!(r instanceof Radio)) r = new Radio(r);
      this.radios = this.radios.filter((x) => x.id !== r.id).concat(r);
      this._version++;
      return r;
    },
    retirerRadio(id) {
      const n = this.radios.length;
      this.radios = this.radios.filter((x) => x.id !== id);
      if (this.radios.length !== n) this._version++;
    },
    trouverRadio(id) {
      return this.radios.find((r) => r.id === id) || null;
    },
    vider() {
      this.antennes = [];
      this.radios = [];
      this._version++;
    },
    trouver(id) {
      return this.antennes.find((a) => a.id === id) || null;
    },
    version() {
      return this._version;
    },
  };

  const Stock = {
    disponible() {
      return !!root.indexedDB;
    },
    base() {
      if (!root.indexedDB) return Promise.reject(new Error('ce navigateur ne permet pas de garder un catalogue sur le poste'));
      if (Stock._db) return Stock._db;
      Stock._db = new Promise((ok, ko) => {
        let r;
        try {
          r = root.indexedDB.open(BASE, 2);
        } catch (e) {
          return ko(new Error('stockage du catalogue refusé par le navigateur (navigation privée ?)'));
        }
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('antennes')) db.createObjectStore('antennes', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('radios')) db.createObjectStore('radios', { keyPath: 'id' }); // version 2 : fiches radio
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(new Error('stockage du catalogue indisponible (' + (r.error && r.error.name) + ')'));
        r.onblocked = () => ko(new Error('stockage du catalogue bloqué : fermez les autres onglets de l’application'));
      });
      Stock._db.catch(() => (Stock._db = null));
      return Stock._db;
    },
    _tx(mode, f, table = 'antennes') {
      return Stock.base().then(
        (db) =>
          new Promise((ok, ko) => {
            const tx = db.transaction([table], mode);
            let res;
            tx.oncomplete = () => ok(res);
            const erreur = () => {
              const n = tx.error && tx.error.name;
              ko(new Error(n === 'QuotaExceededError' ? 'espace de stockage insuffisant sur ce poste' : 'stockage du catalogue impossible (' + n + ')'));
            };
            tx.onerror = erreur;
            tx.onabort = erreur;
            f(tx.objectStore(table), (v) => (res = v));
          })
      );
    },
    /** Antennes gardées (objets simples), triées par fabricant puis modèle. */
    liste() {
      return Stock._tx('readonly', (s, rendre) => {
        const r = s.getAll();
        r.onsuccess = () => rendre(r.result.sort((a, b) => a.id.localeCompare(b.id)));
      });
    },
    enregistrer(a) {
      return Stock._tx('readwrite', (s) => s.put(fiche(a)));
    },
    supprimer(id) {
      return Stock._tx('readwrite', (s) => s.delete(id));
    },
    /** Fiches radio gardées sur le poste. */
    radios: {
      liste() {
        return Stock._tx('readonly', (s, rendre) => {
          const r = s.getAll();
          r.onsuccess = () => rendre(r.result.sort((a, b) => a.id.localeCompare(b.id)));
        }, 'radios');
      },
      enregistrer(r) {
        return Stock._tx('readwrite', (s) => s.put(ficheRadio(r)), 'radios');
      },
      supprimer(id) {
        return Stock._tx('readwrite', (s) => s.delete(id), 'radios');
      },
    },
  };
  /** Met en mémoire les antennes et les fiches radio gardées sur le poste (et retire celles supprimées ailleurs). */
  async function preparer(magasin) {
    const l = await Stock.liste();
    const ids = new Set(l.map((x) => x.id));
    for (const a of magasin.antennes.slice()) if (!ids.has(a.id)) magasin.retirer(a.id);
    for (const f of l) if (!magasin.trouver(f.id)) magasin.ajouter(new Antenne(f));
    const r = await Stock.radios.liste();
    const idr = new Set(r.map((x) => x.id));
    for (const x of magasin.radios.slice()) if (!idr.has(x.id)) magasin.retirerRadio(x.id);
    for (const f of r) if (!magasin.trouverRadio(f.id)) magasin.ajouterRadio(new Radio(f));
    return magasin;
  }

  /* ------------------------------------------------------------------
   * 7. ÉQUIPEMENTS DU PROJET ET BIBLIOTHÈQUE MODIFIABLE (phase 4, étape 4)
   *   Un projet garde une copie des antennes et des fiches radio qu'il
   *   utilise (topo.equipements, format de fichier 5). Recherche : copie du
   *   projet, puis catalogue du poste, puis modèle générique (moteur.js).
   * ------------------------------------------------------------------ */
  const GENRES = { antenne: 'antennes', radio: 'radios' };
  const NUM_ANTENNE = ['fMHz', 'fMinMHz', 'fMaxMHz', 'gainDbi', 'ouvertureH', 'ouvertureV', 'avantArriere'];
  /**
   * Antenne enregistrée (catalogue du poste, copie d'un projet, modification) → Antenne contrôlée.
   * Mêmes contrôles des diagrammes qu'à l'import ; lève une erreur claire sinon.
   */
  function antenneDeFiche(o, nom) {
    nom = nom || `antenne « ${(o && o.id) || '?'} »`;
    if (!o || typeof o !== 'object') throw new Error(`${nom} : antenne illisible`);
    const f = fiche(o);
    for (const k of NUM_ANTENNE) if (f[k] === null || f[k] === '') delete f[k]; // NaN enregistré en JSON (null) : valeur absente
    f.modele = String(f.modele || '').trim();
    if (!f.modele) throw new Error(`${nom} : modèle d’antenne absent`);
    if (!(f.fMHz > 0 && f.fMHz < 400000)) throw new Error(`${nom} : fréquence ${f.fMHz} MHz illisible`);
    if (!(Number.isFinite(f.gainDbi) && f.gainDbi > -20 && f.gainDbi < 80)) throw new Error(`${nom} : gain ${f.gainDbi} dBi hors de −20 à 80 dBi`);
    for (const k of ['fMinMHz', 'fMaxMHz']) if (f[k] !== undefined && !(f[k] > 0)) throw new Error(`${nom} : ${k === 'fMinMHz' ? 'fréquence basse' : 'fréquence haute'} illisible`);
    if (f.fMinMHz > f.fMaxMHz) throw new Error(`${nom} : plage de fréquences inversée (${f.fMinMHz} – ${f.fMaxMHz} MHz)`);
    for (const k of ['ouvertureH', 'ouvertureV', 'avantArriere']) if (f[k] !== undefined && !Number.isFinite(f[k])) delete f[k];
    const d = o.diagrammes;
    if (!d || typeof d !== 'object' || !Object.keys(d).length) throw new Error(`${nom} : aucun diagramme de rayonnement`);
    f.diagrammes = {};
    for (const [c, x] of Object.entries(d)) {
      if (!x || !x.angles || !x.att || x.angles.length !== x.att.length) throw new Error(`${nom} : diagramme ${c} illisible`);
      f.diagrammes[c] = diagramme(Array.from(x.angles, (a, i) => [Number(a), Number(x.att[i])]), nom, c);
    }
    return new Antenne(f);
  }
  /** Fiche radio enregistrée → Radio contrôlée (mêmes contrôles qu'à l'import ; identifiant et dates gardés). */
  function radioDeFiche(o, nom) {
    nom = nom || `fiche radio « ${(o && o.id) || '?'} »`;
    if (!o || typeof o !== 'object' || !o.canaux || typeof o.canaux !== 'object' || Array.isArray(o.canaux)) throw new Error(`${nom} : fiche radio illisible`);
    const lignes = [];
    for (const [c, l] of Object.entries(o.canaux)) {
      if (!Array.isArray(l)) throw new Error(`${nom} : canal ${c} MHz illisible`);
      for (const m of l) {
        const x = m && typeof m === 'object' ? m : {};
        const v = (k) => (x[k] === null || x[k] === undefined || x[k] === '' ? undefined : Number(x[k]));
        lignes.push({ ou: `canal ${c} MHz, ${x.id || '?'}`, canal: Number(c), modulation: x.id, seuil: v('seuilDbm'), puissance: v('ptxDbm'), debit: v('debitMbps'), kn: v('kn'), bits: v('bits'), gainSys: v('gainSysDb') });
      }
    }
    const bandes = (Array.isArray(o.bandes) ? o.bandes : []).map((b) => ({ minGHz: b && Number(b.minGHz), maxGHz: b && Number(b.maxGHz) }));
    const xp = o.xpifDb === null || o.xpifDb === undefined || o.xpifDb === '' ? undefined : Number(o.xpifDb);
    const r = construireRadio({ fabricant: o.fabricant, modele: o.modele, bandes, xpifDb: xp, ber: o.ber, lignes }, nom, o.format === 'csv' ? 'csv' : 'json');
    if (typeof o.id === 'string' && o.id) r.id = o.id;
    for (const k of ['fichier', 'importe', 'modifie', 'origine']) {
      if (typeof o[k] === 'string') r[k] = o[k];
      else delete r[k];
    }
    return r;
  }
  /** Texte canonique (clés triées) : deux équipements de même contenu ont le même texte. */
  function canon(v) {
    if (Array.isArray(v) || ArrayBuffer.isView(v)) return '[' + Array.from(v, canon).join(',') + ']';
    if (v && typeof v === 'object')
      return (
        '{' +
        Object.keys(v)
          .filter((k) => v[k] !== undefined && typeof v[k] !== 'function')
          .sort()
          .map((k) => JSON.stringify(k) + ':' + canon(v[k]))
          .join(',') +
        '}'
      );
    if (typeof v === 'number' && !Number.isFinite(v)) return 'null';
    return JSON.stringify(v);
  }
  const estRadio = (x) => x instanceof Radio || !!(x && x.canaux && !x.diagrammes);
  /**
   * Empreinte du contenu technique (hors identifiant, fichier, dates, origine et remarques) :
   * deux FNV-1a 32 bits → 16 caractères hexadécimaux. Gardée sur l'objet (les équipements ne sont
   * jamais modifiés en place : une modification crée un nouvel objet).
   */
  function empreinte(x) {
    if (x._empreinte) return x._empreinte;
    const f = estRadio(x) ? ficheRadio(x) : fiche(x);
    for (const k of ['id', 'format', 'fichier', 'importe', 'modifie', 'origine', 'notes']) delete f[k];
    const t = canon(f);
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193 ^ t.length;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x5bd1e995);
    }
    const e = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    Object.defineProperty(x, '_empreinte', { value: e, enumerable: false, configurable: true });
    return e;
  }
  /** Identifiants utilisés par un projet : antennes (props.catalogueId), fiches radio (props.radioId). */
  function references(topo) {
    const antennes = new Set();
    const radios = new Set();
    for (const n of (topo && topo.nodes) || []) {
      const p = n.props || {};
      if (typeof p.catalogueId === 'string' && p.catalogueId) antennes.add(p.catalogueId);
      if (typeof p.radioId === 'string' && p.radioId) radios.add(p.radioId);
    }
    return { antennes, radios };
  }
  /** Copie gardée dans le projet (ou null). genre : 'antenne' | 'radio'. */
  function duProjet(topo, genre, id) {
    const l = topo && topo.equipements && topo.equipements[GENRES[genre]];
    return (l && l.find((x) => x.id === id)) || null;
  }
  const duPoste = (m, genre, id) => (m ? (genre === 'antenne' ? m.trouver(id) : m.trouverRadio(id)) : null);
  /** Équipement d'un projet : copie du projet d'abord, puis catalogue du poste ; null sinon. */
  function trouverPour(topo, genre, id, m = magasin) {
    if (!id) return null;
    return duProjet(topo, genre, id) || duPoste(m, genre, id);
  }
  /** Ajoute (ou remplace) la copie d'un équipement dans le projet. */
  function garderDansProjet(topo, genre, x) {
    const e = (topo.equipements = topo.equipements || { antennes: [], radios: [] });
    const k = GENRES[genre];
    e[k] = (e[k] || []).filter((y) => y.id !== x.id).concat(x);
    return x;
  }
  /**
   * Copie dans le projet les équipements qu'il utilise et qui n'y sont pas encore, depuis le catalogue
   * du poste. Une copie déjà présente n'est jamais remplacée (c'est elle qui fait foi).
   * @returns {string[]} identifiants copiés
   */
  function completer(topo, m = magasin) {
    const refs = references(topo);
    const copies = [];
    for (const [genre, ids] of [
      ['antenne', refs.antennes],
      ['radio', refs.radios],
    ])
      for (const id of ids) {
        if (duProjet(topo, genre, id)) continue;
        const x = duPoste(m, genre, id);
        if (x) copies.push(garderDansProjet(topo, genre, x).id);
      }
    return copies;
  }
  /** Bloc « equipements » d'un fichier : copies utilisées seulement, triées ; null si aucune. */
  function equipementsDe(topo) {
    const e = topo && topo.equipements;
    if (!e) return null;
    const refs = references(topo);
    const tri = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const antennes = (e.antennes || []).filter((x) => refs.antennes.has(x.id)).sort(tri).map(fiche);
    const radios = (e.radios || []).filter((x) => refs.radios.has(x.id)).sort(tri).map(ficheRadio);
    return antennes.length || radios.length ? { antennes, radios } : null;
  }
  /**
   * Bloc « equipements » lu dans un fichier → { antennes, radios } contrôlés. Une copie abîmée est
   * écartée (avertissement) : le calcul prend alors le catalogue du poste, sinon le modèle générique.
   */
  function lireEquipements(brut, avertissements = []) {
    if (brut === undefined || brut === null) return null;
    if (typeof brut !== 'object' || Array.isArray(brut)) {
      avertissements.push('Équipements du projet (antennes, fiches radio) illisibles : ignorés.');
      return null;
    }
    const res = { antennes: [], radios: [] };
    for (const [k, lireUn, quoi] of [
      ['antennes', antenneDeFiche, 'Antenne'],
      ['radios', radioDeFiche, 'Fiche radio'],
    ]) {
      const l = brut[k];
      if (l === undefined) continue;
      if (!Array.isArray(l)) {
        avertissements.push(`Équipements du projet : liste des ${k} illisible, ignorée.`);
        continue;
      }
      for (const o of l) {
        const id = o && typeof o.id === 'string' ? o.id : '';
        try {
          if (!id) throw new Error('identifiant absent');
          if (res[k].some((x) => x.id === id)) throw new Error('en double');
          res[k].push(lireUn(o, `${quoi.toLowerCase()} « ${id} »`));
        } catch (e) {
          avertissements.push(`${quoi} du projet${id ? ' « ' + id + ' »' : ''} écartée (${e.message.replace(/^.*?» : /, '')}) : catalogue du poste ou modèle générique.`);
        }
      }
    }
    return res;
  }
  /**
   * État des équipements utilisés par le projet, comparés au catalogue du poste :
   * [{ genre, id, projet, poste, etat }] ; etat : 'identique', 'differente', 'absente-poste'
   * (copie du projet seulement), 'poste-seul' (pas encore copiée), 'manquante'.
   */
  function etatEquipements(topo, m = magasin) {
    const refs = references(topo);
    const out = [];
    for (const [genre, ids] of [
      ['antenne', refs.antennes],
      ['radio', refs.radios],
    ])
      for (const id of [...ids].sort()) {
        const projet = duProjet(topo, genre, id);
        const poste = duPoste(m, genre, id);
        const etat = projet && poste ? (empreinte(projet) === empreinte(poste) ? 'identique' : 'differente') : projet ? 'absente-poste' : poste ? 'poste-seul' : 'manquante';
        out.push({ genre, id, projet, poste, etat });
      }
    return out;
  }
  const maintenant = () => new Date().toISOString();
  /** Antenne modifiée (fabricant, modèle, gain, fréquences, polarisation, commentaire) : nouvel objet, même identifiant. */
  function modifierAntenne(a, champs) {
    const o = Object.assign(fiche(a), champs, { id: a.id, modifie: maintenant() });
    return antenneDeFiche(o, `antenne « ${a.id} »`);
  }
  /** Fiche radio modifiée (fabricant, modèle, bandes, XPIF, canaux) : nouvel objet, même identifiant. */
  function modifierRadio(r, champs) {
    const o = Object.assign(ficheRadio(r), champs, { id: r.id, modifie: maintenant() });
    return radioDeFiche(o, `fiche « ${r.id} »`);
  }
  /** Copie sous un autre nom de modèle : nouvel identifiant, origine « copie de … ». */
  function dupliquer(x, modele) {
    const nom = String(modele || '').trim();
    if (!nom) throw new Error('nom du nouveau modèle absent');
    if (estRadio(x)) {
      const o = Object.assign(ficheRadio(x), { modele: nom, origine: 'copie de ' + x.id, modifie: maintenant() });
      delete o.id;
      return radioDeFiche(o, `fiche « ${nom} »`);
    }
    const o = Object.assign(fiche(x), { modele: nom, origine: 'copie de ' + x.id, modifie: maintenant() });
    delete o.id;
    return antenneDeFiche(o, `antenne « ${nom} »`);
  }

  /** Fiches radio → CSV du modèle (« ; », virgule décimale), relu à l'identique par lireRadiosCsv. */
  function ecrireRadiosCsv(radios) {
    const v = (x) => (Number.isFinite(x) ? String(x).replace('.', ',') : '');
    const t = (s) => {
      const x = String(s === undefined || s === null ? '' : s);
      return /[;"\r\n]/.test(x) ? '"' + x.replace(/"/g, '""').replace(/[\r\n]+/g, ' ') + '"' : x;
    };
    const l = ['# Fiche(s) radio exportée(s) par MicroWave, BLR & VSAT Lab (seuils à TEB 10^-6).', 'fabricant;modele;bande_min_ghz;bande_max_ghz;canal_mhz;modulation;seuil_dbm;puissance_dbm;debit_mbps;kn;xpif_db;bits;gain_systeme_db'];
    for (const r of radios) {
      let i = 0;
      for (const c of r.largeurs())
        for (const m of r.canal(c)) {
          const b = r.bandes[i] || {};
          const bits = bitsDe(m.id) === m.bits ? '' : m.bits;
          l.push([t(r.fabricant || ''), t(r.modele), v(b.minGHz), v(b.maxGHz), v(c), t(m.id), v(m.seuilDbm), v(m.ptxDbm), v(m.debitMbps), v(m.kn), v(r.xpifDb), v(bits), v(m.gainSysDb)].join(';'));
          i++;
        }
    }
    return l.join('\r\n') + '\r\n';
  }
  /** Format d'export d'une antenne : .msi si elle n'a que les coupes H / V et une seule fréquence, sinon NSMA (.ant). */
  function formatExport(a) {
    const coupes = Object.keys(a.diagrammes);
    const uneFreq = (a.fMinMHz === undefined || a.fMinMHz === a.fMHz) && (a.fMaxMHz === undefined || a.fMaxMHz === a.fMHz);
    return coupes.every((c) => c === 'H' || c === 'V') && uneFreq ? 'msi' : 'nsma';
  }
  const ligne1 = (s) => String(s === undefined || s === null ? '' : s).replace(/[\r\n]+/g, ' ');
  /** Antenne → texte .msi (Planet) relu à l'identique par lireMsi. */
  function ecrireMsi(a) {
    const l = [`NAME ${ligne1(a.modele)}`];
    if (a.fabricant) l.push(`MAKE ${ligne1(a.fabricant)}`);
    l.push(`FREQUENCY ${a.fMHz}`, `GAIN ${a.gainDbi} dBi`);
    if (Number.isFinite(a.ouvertureH)) l.push(`H_WIDTH ${a.ouvertureH}`);
    if (Number.isFinite(a.ouvertureV)) l.push(`V_WIDTH ${a.ouvertureV}`);
    if (Number.isFinite(a.avantArriere)) l.push(`FRONT_TO_BACK ${a.avantArriere}`);
    if (a.polarisation) l.push(`POLARIZATION ${ligne1(a.polarisation)}`);
    if (a.commentaire) l.push(`COMMENT ${ligne1(a.commentaire)}`);
    for (const [c, mot] of [
      ['H', 'HORIZONTAL'],
      ['V', 'VERTICAL'],
    ]) {
      const d = a.diagrammes[c];
      if (!d) continue;
      l.push(`${mot} ${d.angles.length}`);
      for (let i = 0; i < d.angles.length; i++) l.push(`${d.angles[i]} ${d.att[i]}`);
    }
    return l.join('\r\n') + '\r\n';
  }
  /** Antenne → texte NSMA (TIA/EIA-804, dBi / dBr) relu à l'identique par lireNsma. */
  function ecrireNsma(a) {
    const l = ['REVNUM:,TIA/EIA-804-B', `ANTMAN:,${ligne1(a.fabricant)}`, `MODNUM:,${ligne1(a.modele)}`];
    if (a.commentaire) l.push(`DESCR1:,${ligne1(a.commentaire)}`);
    l.push(`LOWFRQ:,${a.fMinMHz !== undefined ? a.fMinMHz : a.fMHz}`, `HGHFRQ:,${a.fMaxMHz !== undefined ? a.fMaxMHz : a.fMHz}`, `PATFRE:,${a.fMHz}`, 'GUNITS:,DBI/DBR', `MDGAIN:,${a.gainDbi}`);
    if (Number.isFinite(a.ouvertureH)) l.push(`AZWIDT:,${a.ouvertureH}`);
    if (Number.isFinite(a.ouvertureV)) l.push(`ELWIDT:,${a.ouvertureV}`);
    if (Number.isFinite(a.avantArriere)) l.push(`FRTOBA:,${a.avantArriere}`);
    const D = a.diagrammes;
    const pareil = (x, y) => x && y && canon(x) === canon(y);
    let premiere = true;
    for (const c of Object.keys(D)) {
      // Coupe H reconstruite à la lecture (HH, sinon VV) : écrite seulement si elle en diffère
      if (c === 'H' && (D.HH ? pareil(D.H, D.HH) : pareil(D.H, D.VV))) continue;
      const nom = /^V(HH|VV|HV|VH)$/.test(c) ? 'EL' + c.slice(1) : c;
      l.push(`PATCUT:,${nom}`);
      if (premiere && a.polarisation) l.push(`POLARI:,${ligne1(a.polarisation)}`);
      premiere = false;
      const d = D[c];
      l.push(`NUPOINTS:,${d.angles.length}`, `FSTLST:,${d.angles[0]},${d.angles[d.angles.length - 1]}`);
      for (let i = 0; i < d.angles.length; i++) l.push(`${d.angles[i]},${d.att[i] ? -d.att[i] : 0}`);
    }
    l.push('ENDFIL:,EOF');
    return l.join('\r\n') + '\r\n';
  }
  /** { nom, texte } du fichier d'export d'une antenne. */
  function exporterAntenne(a) {
    const msi = formatExport(a) === 'msi';
    const nom = `${a.fabricant ? a.fabricant + '-' : ''}${a.modele}`.replace(/[^\p{L}\p{N}_.-]+/gu, '_') + (msi ? '.msi' : '.ant');
    return { nom, texte: msi ? ecrireMsi(a) : ecrireNsma(a), format: msi ? 'msi' : 'nsma' };
  }

  /* ------------------------------------------------------------------
   * 8. CONTRÔLE CONTRE LA DOCUMENTATION DU CONSTRUCTEUR (± 0,5 dB, phase 4, étape 5)
   *    - cohérence d'une fiche : gain système de la documentation = puissance − seuil ;
   *    - fidélité du simulateur : seuils, débits et marges du bilan = valeurs de la fiche
   *      et calcul indépendant ;
   *    - cas de bilan publiés (constructeur, logiciel de planification) reproduits ;
   *    - à titre indicatif : écart aux seuils génériques du simulateur.
   *    Aucun résultat de calcul n'est changé par cette section.
   * ------------------------------------------------------------------ */
  const RPhy = () => (root.MBV && root.MBV.RadioPhysics) || null;
  /** Gains système de la documentation comparés à puissance − seuil, modulation par modulation. */
  function controleGainSysteme(r) {
    const lignes = [];
    for (const c of r.largeurs())
      for (const m of r.canal(c)) {
        if (!Number.isFinite(m.gainSysDb)) continue;
        const calcule = Number.isFinite(m.ptxDbm) ? m.ptxDbm - m.seuilDbm : null;
        const ecart = calcule === null ? null : calcule - m.gainSysDb;
        lignes.push({ canalMHz: c, id: m.id, ptxDbm: m.ptxDbm, seuilDbm: m.seuilDbm, gainSysDb: m.gainSysDb, calcule, ecart, ok: ecart !== null && Math.abs(ecart) <= TOLERANCE_DB + 1e-9 });
      }
    const ecarts = lignes.filter((l) => l.ecart !== null).map((l) => Math.abs(l.ecart));
    return { lignes, n: lignes.length, ko: lignes.filter((l) => !l.ok).length, ecartMax: ecarts.length ? Math.max(...ecarts) : null, tolerance: TOLERANCE_DB };
  }
  /** Bande FH générique du simulateur la plus proche de la fiche (facteur de bruit des seuils génériques). */
  function bandeGenerique(r) {
    const RP = RPhy();
    if (!RP) return null;
    const b = r.bandes[0];
    if (!b) return null;
    const fc = (b.minGHz + b.maxGHz) / 2;
    const dans = RP.FH_BANDS.filter((x) => x.f >= b.minGHz - 1e-9 && x.f <= b.maxGHz + 1e-9);
    const l = dans.length ? dans : RP.FH_BANDS;
    return l.reduce((a, x) => (Math.abs(x.f - fc) < Math.abs(a.f - fc) ? x : a));
  }
  /**
   * À titre indicatif : seuils et débits de la fiche comparés au modèle générique du simulateur
   * (même largeur de canal, facteur de bruit de la bande la plus proche, ou nfDb).
   */
  function comparerGenerique(r, canalMHz, nfDb) {
    const RP = RPhy();
    const mods = r.canal(canalMHz);
    if (!RP || !mods) return null;
    const bande = bandeGenerique(r);
    const nf = Number.isFinite(nfDb) ? nfDb : bande ? bande.nf : 5;
    const gen = RP.thresholdTable(Number(canalMHz), nf, 'FH');
    const lignes = mods.map((m) => {
      const g = gen.find((x) => canonMod(x.id) === canonMod(m.id)) || null;
      return { id: m.id, seuilFiche: m.seuilDbm, seuilGenerique: g ? g.thresholdDbm : null, ecart: g ? m.seuilDbm - g.thresholdDbm : null, debitFiche: Number.isFinite(m.debitMbps) ? m.debitMbps : null, debitGenerique: g ? g.capacityMbps : null };
    });
    return { canalMHz: Number(canalMHz), nfDb: nf, bande: bande ? bande.label : null, lignes };
  }
  /** Écarts de puissance d'émission par modulation (comme le moteur : par rapport à la modulation de référence). */
  function ecartsTx(mods, ref) {
    if (!Number.isFinite(ref.ptxDbm)) return undefined;
    const d = {};
    for (const m of mods) if (Number.isFinite(m.ptxDbm)) d[m.id] = m.ptxDbm - ref.ptxDbm;
    return d;
  }
  /** RSL ciel clair calculé à la main (formule de l'UIT-R P.525), pour le contrôle du moteur. */
  const rslMain = (o) => o.tx - (o.ltx || 0) + o.gtx - (92.45 + 20 * Math.log10(o.d) + 20 * Math.log10(o.f)) - o.gaz - (o.autres || 0) + o.grx - (o.lrx || 0);
  /**
   * Fidélité du simulateur pour une fiche : pour chaque canal et chaque modulation prise comme
   * référence, le bilan du moteur (bond de 20 km, antennes de 40 dBi) doit reprendre le seuil et
   * le débit de la fiche et donner la marge calculée indépendamment.
   */
  function fideliteFiche(r) {
    const RP = RPhy();
    if (!RP) return null;
    const b = r.bandes[0];
    const f = b ? (b.minGHz + b.maxGHz) / 2 : 8;
    let n = 0;
    let ecartMax = 0;
    const defauts = [];
    for (const c of r.largeurs()) {
      const mods = r.canal(c);
      mods.forEach((ref) => {
        const tx = Number.isFinite(ref.ptxDbm) ? ref.ptxDbm : 20;
        const B = RP.computeLinkBudget({ kind: 'FH', fGHz: f, distanceKm: 20, txPowerDbm: tx, gTxDbi: 40, gRxDbi: 40, lossTxDb: 0, lossRxDb: 0, rainMmH: 0, polarization: 'V', channelMHz: c, nfDb: 5, maxModulation: ref.id, acm: true, radioRx: mods, deltaTxDb: ecartsTx(mods, ref) });
        mods.forEach((m, i) => {
          const t = B.thresholds[i];
          n++;
          const eS = Math.abs(t.thresholdDbm - m.seuilDbm);
          const eD = Number.isFinite(m.debitMbps) ? Math.abs(t.capacityMbps - m.debitMbps) : 0;
          ecartMax = Math.max(ecartMax, eS, eD);
          if (t.id !== m.id || eS > 1e-9 || eD > 1e-9) defauts.push(`${c} MHz ${m.id} : seuil ou débit du bilan différent de la fiche`);
        });
        const main = rslMain({ tx, gtx: 40, grx: 40, d: 20, f, gaz: B.gas }) - ref.seuilDbm;
        const e = Math.abs(B.fadeMarginRef - main);
        ecartMax = Math.max(ecartMax, e);
        n++;
        if (e > 1e-6) defauts.push(`${c} MHz ${ref.id} : marge du bilan ${B.fadeMarginRef} dB, calcul indépendant ${main} dB`);
      });
    }
    return { n, ecartMax, ok: !defauts.length, defauts };
  }
  /** Colonnes d'un fichier de cas de bilan (CSV, une ligne par cas). */
  const COLONNES_CAS = {
    cas: ['cas', 'case', 'nom'],
    radio: ['radio', 'fiche', 'modele'],
    canal: ['canal_mhz', 'largeur_mhz', 'channel_mhz'],
    modulation: ['modulation'],
    f: ['f_ghz', 'frequence_ghz', 'frequency_ghz'],
    d: ['d_km', 'distance_km'],
    gtx: ['g_tx_dbi', 'gain_tx_dbi'],
    grx: ['g_rx_dbi', 'gain_rx_dbi'],
    ltx: ['pertes_tx_db', 'branchement_tx_db'],
    lrx: ['pertes_rx_db', 'branchement_rx_db'],
    ptx: ['ptx_dbm', 'puissance_dbm'],
    gaz: ['gaz_db', 'absorption_db'],
    autres: ['autres_db', 'pertes_autres_db'],
    fsl: ['fsl_attendu_db'],
    rsl: ['rsl_attendu_dbm'],
    marge: ['marge_attendue_db'],
  };
  const cleCsv = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const premiereLigne = (t) => (texteDe(t).replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim() && !/^\s*#/.test(l)) || '');
  /** Le fichier CSV est-il un fichier de cas de bilan (et non une fiche radio) ? */
  function estCasBilan(texte) {
    const t0 = premiereLigne(texte);
    const sep = /;/.test(t0) ? ';' : /\t/.test(t0) ? '\t' : ',';
    const tete = champsCsv(t0, sep).map(cleCsv);
    return tete.some((h) => COLONNES_CAS.rsl.includes(h) || COLONNES_CAS.marge.includes(h));
  }
  /** Modèle de fichier de cas de bilan (valeurs d'EXEMPLE fictives, cohérentes avec MODELE_CSV). */
  const MODELE_CAS = [
    '# Cas de bilan publiés (exemple du constructeur, rapport d’un logiciel de planification) : une ligne par cas.',
    '# radio : identifiant (FABRICANT/MODELE) ou modèle de la fiche ; ptx_dbm vide = puissance de la fiche pour la modulation ;',
    '# gaz_db vide = absorption calculée par le simulateur ; valeurs attendues vides = non comparées. Tolérance : ± 0,5 dB.',
    'cas;radio;canal_mhz;modulation;f_ghz;d_km;g_tx_dbi;g_rx_dbi;pertes_tx_db;pertes_rx_db;ptx_dbm;gaz_db;autres_db;fsl_attendu_db;rsl_attendu_dbm;marge_attendue_db',
    'EXEMPLE 1;EXEMPLE/RADIO-7-8;28;256QAM;7,5;30;38,5;38,5;1;1;;0,3;0;139,5;-42,8;27,2',
    '',
  ].join('\r\n');
  /** Lit un fichier de cas de bilan → { cas : [{ ou, cas, radio, canal, modulation, f, d, gtx, grx, ltx, lrx, ptx, gaz, autres, fsl, rsl, marge }], erreurs }. */
  function lireCasBilan(texte, nom) {
    const utiles = texteDe(texte).replace(/^﻿/, '').split(/\r?\n/).map((l, i) => [l, i + 1]).filter(([l]) => l.trim() && !/^\s*#/.test(l));
    if (!utiles.length) throw new Error(`${base(nom)} : fichier vide`);
    const t0 = utiles[0][0];
    const sep = /;/.test(t0) ? ';' : /\t/.test(t0) ? '\t' : ',';
    const tete = champsCsv(t0, sep).map(cleCsv);
    const col = {};
    for (const [k, noms] of Object.entries(COLONNES_CAS)) {
      const i = tete.findIndex((h) => noms.includes(h));
      if (i >= 0) col[k] = i;
    }
    const manque = ['radio', 'canal', 'f', 'd', 'gtx', 'grx'].filter((k) => col[k] === undefined);
    if (manque.length) throw new Error(`${base(nom)} : colonne(s) absente(s) : ${manque.map((k) => COLONNES_CAS[k][0]).join(', ')} (voir le modèle de cas)`);
    if (col.fsl === undefined && col.rsl === undefined && col.marge === undefined) throw new Error(`${base(nom)} : aucune valeur attendue (fsl_attendu_db, rsl_attendu_dbm, marge_attendue_db)`);
    const num = (v) => {
      if (v === undefined || v === '') return undefined;
      const x = Number(String(v).replace(/\s/g, '').replace(sep === ',' ? /^$/ : ',', '.').replace('−', '-'));
      return Number.isFinite(x) ? x : NaN;
    };
    const cas = [];
    const erreurs = [];
    for (const [l, n] of utiles.slice(1)) {
      const c = champsCsv(l, sep);
      const g = (k) => (col[k] === undefined ? undefined : c[col[k]]);
      const o = { ou: `${base(nom)}, ligne ${n}`, cas: g('cas') || `ligne ${n}`, radio: g('radio') || '', modulation: g('modulation') || '' };
      for (const k of ['canal', 'f', 'd', 'gtx', 'grx', 'ltx', 'lrx', 'ptx', 'gaz', 'autres', 'fsl', 'rsl', 'marge']) o[k] = num(g(k));
      const bad = ['canal', 'f', 'd', 'gtx', 'grx'].filter((k) => !Number.isFinite(o[k])).concat(['ltx', 'lrx', 'ptx', 'gaz', 'autres', 'fsl', 'rsl', 'marge'].filter((k) => Number.isNaN(o[k])));
      if (!o.radio) bad.unshift('radio');
      if (bad.length) erreurs.push(`${o.ou} : ${bad.map((k) => (COLONNES_CAS[k] || [k])[0]).join(', ')} absent(s) ou illisible(s)`);
      else if (!(o.d > 0 && o.f > 0)) erreurs.push(`${o.ou} : distance et fréquence doivent être positives`);
      else cas.push(o);
    }
    return { cas, erreurs };
  }
  /** Fiche d'un cas : identifiant exact, sinon modèle (sans tenir compte de la casse). */
  function radioDuCas(radios, nom) {
    const k = String(nom).trim().toLowerCase();
    return radios.find((r) => r.id.toLowerCase() === k) || radios.find((r) => r.modele.toLowerCase() === k) || radios.find((r) => `${r.fabricant || ''} ${r.modele}`.trim().toLowerCase() === k) || null;
  }
  /**
   * Reproduit un cas de bilan avec le moteur du simulateur (ciel clair) → { cas, radio, mesures :
   * [{ grandeur, unite, attendu, calcule, ecart, ok }], independant (écart au calcul à la main), ok,
   * erreur }. Absorption des gaz : celle du cas si elle est donnée, sinon celle du simulateur.
   */
  function verifierCas(c, radios) {
    const RP = RPhy();
    const out = { cas: c.cas, ou: c.ou, radio: c.radio, mesures: [], ok: false };
    const r = radioDuCas(radios, c.radio);
    if (!r) return Object.assign(out, { erreur: `fiche radio « ${c.radio} » absente` });
    out.radio = r.id;
    const mods = r.canal(c.canal);
    if (!mods) return Object.assign(out, { erreur: `la fiche ${r.id} ne décrit pas le canal de ${c.canal} MHz` });
    const i = c.modulation ? mods.findIndex((m) => canonMod(m.id) === canonMod(c.modulation)) : mods.length - 1;
    if (i < 0) return Object.assign(out, { erreur: `modulation ${c.modulation} absente du canal de ${c.canal} MHz de la fiche ${r.id}` });
    const ref = mods[i];
    const tx = Number.isFinite(c.ptx) ? (Number.isFinite(ref.ptxDbm) ? Math.min(c.ptx, ref.ptxDbm) : c.ptx) : ref.ptxDbm;
    if (!Number.isFinite(tx)) return Object.assign(out, { erreur: `puissance d’émission absente (cas et fiche) pour ${ref.id}` });
    const B = RP.computeLinkBudget({ kind: 'FH', fGHz: c.f, distanceKm: c.d, txPowerDbm: tx, gTxDbi: c.gtx, gRxDbi: c.grx, lossTxDb: c.ltx || 0, lossRxDb: c.lrx || 0, rainMmH: 0, polarization: 'V', channelMHz: c.canal, nfDb: 5, maxModulation: ref.id, acm: true, radioRx: mods, deltaTxDb: ecartsTx(mods, ref), extraLossDb: c.autres || 0, extraLossLabel: 'Pertes additionnelles du cas' });
    const gaz = Number.isFinite(c.gaz) ? c.gaz : B.gas;
    const rsl = B.rslClear + B.gas - gaz;
    const marge = B.fadeMarginRef + B.gas - gaz;
    const m = (grandeur, unite, attendu, calcule) => {
      if (!Number.isFinite(attendu)) return;
      const ecart = calcule - attendu;
      out.mesures.push({ grandeur, unite, attendu, calcule, ecart, ok: Math.abs(ecart) <= TOLERANCE_DB + 1e-9 });
    };
    m('Affaiblissement en espace libre', 'dB', c.fsl, B.fsl);
    m('Niveau reçu (RSL)', 'dBm', c.rsl, rsl);
    m(`Marge (${ref.id}, seuil ${arr1(ref.seuilDbm)} dBm)`, 'dB', c.marge, marge);
    out.independant = Math.abs(rsl - rslMain({ tx, ltx: c.ltx, gtx: c.gtx, grx: c.grx, lrx: c.lrx, d: c.d, f: c.f, gaz, autres: c.autres }));
    out.gaz = { utilise: gaz, simulateur: B.gas, impose: Number.isFinite(c.gaz) };
    out.modulation = ref.id;
    out.ptxDbm = tx;
    out.ok = out.mesures.every((x) => x.ok) && out.independant < 1e-6;
    return out;
  }
  /**
   * Résumé des équipements des constructeurs d'un projet, pour le dossier technique : antennes et
   * fiches radio utilisées (copie du projet, sinon poste), où elles sont utilisées, contrôle ± 0,5 dB.
   */
  function resumeDossier(topo, m = magasin) {
    const nodes = (topo && topo.nodes) || [];
    const etats = etatEquipements(topo, m);
    const source = (e) => (e.projet ? 'projet' : e.poste ? 'poste' : null);
    const antennes = [];
    const radios = [];
    for (const e of etats) {
      const x = e.projet || e.poste;
      const base0 = { id: e.id, etat: e.etat, source: source(e), empreinte: x ? empreinte(x) : null };
      if (!x) {
        (e.genre === 'antenne' ? antennes : radios).push(Object.assign(base0, { absente: true, usages: [] }));
        continue;
      }
      Object.assign(base0, { fabricant: x.fabricant || '', modele: x.modele, fichier: x.fichier || '', modifie: x.modifie || '', origine: x.origine || '' });
      if (e.genre === 'antenne') {
        antennes.push(Object.assign(base0, { gainDbi: x.gainDbi, fMHz: x.fMHz, polarisation: x.polarisation || '', diametreM: x.diametreEquivalentM ? x.diametreEquivalentM() : null, usages: nodes.filter((n) => n.props && n.props.catalogueId === e.id).map((n) => n.name) }));
      } else {
        const usages = nodes
          .filter((n) => n.props && n.props.radioId === e.id)
          .map((n) => {
            const c = Number.isFinite(Number(n.props.channelMHz)) ? Number(n.props.channelMHz) : 28;
            const mods = x.canal(c);
            return { equipement: n.name, canalMHz: c, decrit: !!mods, de: mods ? mods[0] : null, a: mods ? mods[mods.length - 1] : null };
          });
        radios.push(Object.assign(base0, { xpifDb: Number.isFinite(x.xpifDb) ? x.xpifDb : null, bandes: x.bandes.slice(), canaux: x.largeurs(), controle: controleGainSysteme(x), usages }));
      }
    }
    return { antennes, radios, tolerance: TOLERANCE_DB };
  }

  /* ------------------------------------------------------------------
   * 9. CATALOGUE DE DÉMONSTRATION (phase 4, étape 6)
   *    Équipements fabriqués par le simulateur, sans fichier de constructeur :
   *    valeurs typiques, clairement marquées « DÉMONSTRATION ». Antennes : gain
   *    d'une parabole de rendement 60 %, diagramme d'après l'enveloppe de
   *    référence UIT-R F.699 (D/λ < 100), rapport avant / arrière au-delà de 100° ;
   *    polarisation croisée : XPD dans l'axe, jamais meilleure que la
   *    copolarisation hors axe. Fiches radio : seuils, puissances, débits et
   *    gains système typiques, de QPSK à 1024QAM, canaux de 28 et 56 MHz.
   * ------------------------------------------------------------------ */
  const FAB_DEMO = 'DÉMONSTRATION';
  /** Gain (dBi) de l'enveloppe UIT-R F.699 à l'angle φ (°) ; r = D/λ, g = gain maximal. */
  function gainF699(phi, r, g) {
    const g1 = 2 + 15 * Math.log10(r);
    const phiM = (20 / r) * Math.sqrt(Math.max(0, g - g1));
    if (phi < phiM) return g - 2.5e-3 * (r * phi) ** 2;
    if (r >= 100) {
      const phiR = 15.85 * r ** -0.6;
      if (phi < phiR) return g1;
      if (phi < 48) return 32 - 25 * Math.log10(phi);
      return -10;
    }
    if (phi < 100 / r) return g1;
    if (phi < 48) return 52 - 10 * Math.log10(r) - 25 * Math.log10(phi);
    return 10 - 10 * Math.log10(r);
  }
  /** Antenne parabolique de démonstration (double polarisation, coupes HH, HV, VV, VH). */
  function antenneDemo(o) {
    const lambda = 0.299792458 / (o.fMHz / 1000);
    const r = o.diametreM / lambda;
    const gain = Math.round((10 * Math.log10(0.6) + 20 * Math.log10((Math.PI * o.diametreM) / lambda)) * 10) / 10;
    const angles = [];
    for (let a = 0; a < 10; a += 0.5) angles.push(a);
    for (let a = 10; a < 350; a++) angles.push(a);
    for (let a = 350; a < 360; a += 0.5) angles.push(a);
    const co = angles.map((a) => {
      const phi = Math.min(a, 360 - a);
      // Hémisphère arrière (au-delà de 100°) : rapport avant / arrière de l'antenne (l'enveloppe F.699 est un gabarit de pire cas)
      if (phi >= 100) return o.avantArriere;
      return Math.round(Math.min(o.avantArriere, Math.max(0, gain - gainF699(phi, r, gain))) * 100) / 100;
    });
    const x = co.map((v) => Math.min(o.avantArriere, Math.max(v, o.xpd)));
    const d = (att) => ({ angles: angles.slice(), att });
    return antenneDeFiche(
      {
        fabricant: FAB_DEMO,
        modele: o.modele,
        fMHz: o.fMHz,
        fMinMHz: o.fMinMHz,
        fMaxMHz: o.fMaxMHz,
        gainDbi: gain,
        ouvertureH: Math.round((70 * lambda * 10) / o.diametreM) / 10,
        ouvertureV: Math.round((70 * lambda * 10) / o.diametreM) / 10,
        avantArriere: o.avantArriere,
        polarisation: '', // double polarisation (comme les lecteurs : chaîne vide)
        commentaire: `Antenne de démonstration du simulateur (parabole de ${String(o.diametreM).replace('.', ',')} m, enveloppe UIT-R F.699, XPD ${o.xpd} dB) : valeurs typiques, pas celles d’un constructeur.`,
        format: 'demo',
        fichier: 'catalogue de démonstration',
        // Coupe H = copolarisation, comme à la lecture d'un fichier NSMA (export relu à l'identique)
        diagrammes: { HH: d(co), VV: d(co.slice()), HV: d(x), VH: d(x.slice()), H: d(co.slice()) },
      },
      `antenne de démonstration ${o.modele}`
    );
  }
  /** Fiche radio de démonstration : canaux de 28 et 56 MHz, QPSK à 1024QAM, gain système. */
  function radioDemo(o) {
    const MODS = [
      ['QPSK', -88.5, 0, 41, 0.02],
      ['16QAM', -82, -1, 83, 0.04],
      ['32QAM', -79, -1, 104, 0.06],
      ['64QAM', -76, -2, 125, 0.1],
      ['128QAM', -73, -2, 146, 0.18],
      ['256QAM', -70, -3, 167, 0.3],
      ['512QAM', -67, -4, 188, 0.55],
      ['1024QAM', -64, -5, 209, 1],
    ];
    const lignes = [];
    for (const [c, dS, fD] of [
      [28, 0, 1],
      [56, 3, 2],
    ])
      for (const [m, s, dP, deb, kn] of MODS) {
        const seuil = s + dS + o.dSeuil;
        const p = o.ptx + dP;
        lignes.push({ ou: `canal ${c} MHz, ${m}`, canal: c, modulation: m, seuil, puissance: p, debit: deb * fD, kn, gainSys: p - seuil });
      }
    const r = construireRadio({ fabricant: FAB_DEMO, modele: o.modele, bandes: [o.bande], xpifDb: 25, lignes }, 'catalogue de démonstration', 'demo');
    r.fichier = 'catalogue de démonstration';
    return r;
  }
  let demo = null;
  /**
   * Catalogue de démonstration : { antennes, radios } (mêmes objets à chaque appel). Identifiants
   * « DÉMONSTRATION/… » : jamais confondus avec un équipement importé.
   */
  function demonstration() {
    if (demo) return demo;
    demo = {
      antennes: [
        antenneDemo({ modele: 'PAR-0,6-18', diametreM: 0.6, fMHz: 18700, fMinMHz: 17700, fMaxMHz: 19700, avantArriere: 62, xpd: 30 }),
        antenneDemo({ modele: 'PAR-1,2-18', diametreM: 1.2, fMHz: 18700, fMinMHz: 17700, fMaxMHz: 19700, avantArriere: 68, xpd: 33 }),
        antenneDemo({ modele: 'PAR-1,2-8', diametreM: 1.2, fMHz: 8000, fMinMHz: 7725, fMaxMHz: 8500, avantArriere: 64, xpd: 33 }),
      ],
      radios: [radioDemo({ modele: 'RADIO-18', bande: { minGHz: 17.7, maxGHz: 19.7 }, ptx: 22, dSeuil: 1 }), radioDemo({ modele: 'RADIO-8', bande: { minGHz: 7.725, maxGHz: 8.5 }, ptx: 28, dSeuil: 0 })],
    };
    return demo;
  }
  /** Équipement de démonstration ? */
  const estDemo = (x) => !!x && typeof x.id === 'string' && x.id.startsWith(FAB_DEMO + '/');

  const magasin = new Magasin();
  MBV.Catalogue = {
    COUPES,
    EXTENSIONS,
    EXT_RADIOS,
    bitsDe,
    canonMod,
    plafond,
    lireRadios,
    lireRadiosJson,
    lireRadiosCsv,
    Radio,
    ficheRadio,
    MODELE_CSV,
    lireMsi,
    lireNsma,
    lireAntenne,
    lire,
    Antenne,
    fiche,
    Magasin,
    magasin,
    Stock,
    preparer: (m) => preparer(m || magasin),
    antenneDeFiche,
    radioDeFiche,
    empreinte,
    references,
    duProjet,
    trouverPour: (topo, genre, id, m) => trouverPour(topo, genre, id, m || magasin),
    garderDansProjet,
    completer: (topo, m) => completer(topo, m || magasin),
    equipementsDe,
    lireEquipements,
    etatEquipements: (topo, m) => etatEquipements(topo, m || magasin),
    modifierAntenne,
    modifierRadio,
    dupliquer,
    ecrireRadiosCsv,
    ecrireMsi,
    ecrireNsma,
    exporterAntenne,
    TOLERANCE_DB,
    controleGainSysteme,
    comparerGenerique,
    fideliteFiche,
    estCasBilan,
    lireCasBilan,
    MODELE_CAS,
    verifierCas,
    resumeDossier: (topo, m) => resumeDossier(topo, m || magasin),
    FAB_DEMO,
    demonstration,
    estDemo,
    gainF699,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Catalogue;
})(typeof window !== 'undefined' ? window : globalThis);
