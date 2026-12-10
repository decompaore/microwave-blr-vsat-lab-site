/**
 * mesures.js — Mesures de terrain (sans page ni réseau)
 * MicroWave, BLR & VSAT Lab — phase 5 « Calibration par la mesure »
 *
 * Étape 2 : relevés RSL ponctuels des bonds FH (logiciel de gestion de l'IDU, appareil de mesure).
 *   - lireTableau : tableau (CSV, feuille Excel) → relevés, colonnes reconnues par leur en-tête ;
 *   - rattacher : relevé → bond et sens (noms des sites d'émission et de réception, ou nom du bond) ;
 *   - fusionner : ajout sans doublon ;
 *   - lireProjet / ecrireProjet : rubrique « mesures » du fichier projet (format 6) ;
 *   - comparer / statistiques : écart mesure − calcul (calcul en ciel clair, corrigé de la puissance
 *     d'émission relevée si elle est donnée), écart moyen et écart-type par bond et par sens ;
 *   - ecrireCsv, MODELE_CSV.
 * Étape 3 : mesures en roulant (drive test) d'une cellule 4G ou d'une station BLR (voir plus bas).
 * Étape 4 : recalage du modèle d'un émetteur sur ses mesures en roulant, validation croisée (voir plus bas).
 * Le calcul lui-même vient du moteur (moteur.js : bondsMesurables, calculReleve, predirePoint) : aucune formule de propagation ici.
 * Les relevés sont ceux saisis ou importés par l'utilisateur : rien n'est tiré au hasard, rien n'est envoyé.
 * Lit les tableaux avec MBV.Projet (lireTableauCsv, lireTableauXlsx) au moment de l'appel. Fonctionne sous Node.
 */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  /** Critère de la phase 5 : écart moyen mesure − calcul de moins de 2 dB. */
  const TOLERANCE_DB = 2;
  /** Au-delà, les relevés d'un même bond sont trop dispersés pour conclure (évanouissements, relevés à reprendre). */
  const DISPERSION_DB = 3;
  const MAX_RELEVES = 20000;
  const PLAGES = { rslDbm: [-120, 0], ptxDbm: [-20, 40], pluieMmH: [0, 300] };

  /** En-têtes reconnus (minuscules, sans accents ni unité entre parenthèses). */
  const COLONNES = {
    date: ['date', 'horodatage', 'date heure', 'heure', 'timestamp', 'time', 'date et heure'],
    emission: ['site emission', 'emission', 'emetteur', 'site emetteur', 'de', 'from', 'site tx', 'tx site', 'site a'],
    reception: ['site reception', 'reception', 'recepteur', 'site recepteur', 'vers', 'to', 'site rx', 'rx site', 'site b', 'site de mesure', 'mesure a'],
    liaison: ['liaison', 'bond', 'lien', 'link', 'hop', 'nom du bond'],
    rsl: ['rsl', 'rsl dbm', 'niveau recu', 'rx level', 'rxlevel', 'rx level dbm', 'prx', 'puissance recue', 'rsl mesure'],
    ptx: ['ptx', 'ptx dbm', 'puissance emise', 'tx power', 'tx level', 'txlevel', 'puissance d emission'],
    pluie: ['pluie', 'pluie mm h', 'rain', 'intensite de pluie'],
    source: ['source', 'instrument', 'appareil', 'releve par', 'operateur', 'technicien'],
    note: ['remarque', 'note', 'commentaire', 'comment', 'observations'],
  };
  const sansAccent = (x) => String(x == null ? '' : x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  /** En-tête normalisé : « RSL (dBm) » → « rsl », « Site_émission » → « site emission ». */
  const normEntete = (x) =>
    sansAccent(x)
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/[_\-/'’.:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  /** Nom de site ou de bond comparable (casse, accents, espaces). */
  const normNom = (x) => sansAccent(x).replace(/\s+/g, ' ');

  const estObjet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const nombre = (x, pointDecimal) => {
    if (x === undefined || x === null || String(x).trim() === '') return null;
    const s = String(x).trim().replace(/\s+/g, '').replace(/dbm$/i, '');
    const v = Number(pointDecimal ? s : s.replace(',', '.'));
    return Number.isFinite(v) ? v : NaN;
  };
  const deux = (n) => String(n).padStart(2, '0');

  /**
   * Date d'un relevé → « AAAA-MM-JJ » ou « AAAA-MM-JJTHH:MM » (heure locale du relevé, sans fuseau).
   * Formes lues : ISO (2026-12-10 14:30, 2026-12-10T14:30:00), française (10/12/2026 14h30),
   * numéro de série Excel (46001,6042). Vide → '' ; illisible → null.
   */
  function lireDate(x) {
    const s = String(x == null ? '' : x).trim();
    if (!s) return '';
    let a, mo, j, h, mi;
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2})[:h](\d{2})(?::\d{2}(?:[.,]\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(s);
    if (m) [, a, mo, j, h, mi] = m;
    else if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ T]+(\d{1,2})[:h](\d{2})(?::\d{2})?)?$/.exec(s))) [, j, mo, a, h, mi] = m;
    else if (/^\d{5}(?:[.,]\d+)?$/.test(s)) {
      // Numéro de série Excel (jours depuis le 30/12/1899), en temps universel pour ne dépendre d'aucun fuseau
      const v = Number(s.replace(',', '.'));
      if (!(v >= 20000 && v <= 80000)) return null;
      const d = new Date(Math.round((v - 25569) * 86400) * 1000);
      const date = `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
      return v % 1 ? `${date}T${deux(d.getUTCHours())}:${deux(d.getUTCMinutes())}` : date;
    } else return null;
    const A = Number(a), M = Number(mo), J = Number(j);
    const d = new Date(Date.UTC(A, M - 1, J));
    if (!(A >= 1990 && A <= 2100) || d.getUTCMonth() !== M - 1 || d.getUTCDate() !== J) return null;
    const date = `${a}-${deux(M)}-${deux(J)}`;
    if (h === undefined) return date;
    if (!(Number(h) <= 23 && Number(mi) <= 59)) return null;
    return `${date}T${deux(Number(h))}:${mi}`;
  }

  /**
   * Tableau de relevés (lignes[i] = cases de la ligne i + 1, null = vide ; première ligne non vide = en-tête)
   * → { releves: [{ ligne, date, emission, reception, liaison, rslDbm, ptxDbm, pluieMmH, source, note }], erreurs }.
   * o.pointDecimal : nombres avec un point seulement (CSV séparé par des virgules).
   */
  function lireTableau(lignes, o = {}) {
    const tete = lignes.findIndex((l) => l && l.some((x) => String(x).trim() !== ''));
    if (tete < 0) return { releves: [], erreurs: ['Fichier vide.'] };
    const en = lignes[tete].map(normEntete);
    const col = {};
    for (const [k, noms] of Object.entries(COLONNES)) col[k] = en.findIndex((x) => noms.includes(x));
    const erreurs = [];
    if (col.rsl < 0) return { releves: [], erreurs: [`En-tête : colonne « rsl_dbm » introuvable (première ligne : ${lignes[tete].join(' | ').slice(0, 80)}).`] };
    if (col.reception < 0 && col.liaison < 0) return { releves: [], erreurs: ['En-tête : il faut la colonne « site_reception » (avec « site_emission ») ou la colonne « liaison ».'] };
    const releves = [];
    const txt = (c, k, max = 80) => (col[k] >= 0 ? String(c[col[k]] == null ? '' : c[col[k]]).trim().slice(0, max) : '');
    for (let i = tete + 1; i < lignes.length; i++) {
      const c = lignes[i];
      if (!c || !c.some((x) => String(x).trim() !== '')) continue;
      if (releves.length >= MAX_RELEVES) {
        erreurs.push(`Plus de ${MAX_RELEVES} relevés : la suite du fichier est ignorée.`);
        break;
      }
      const n = i + 1;
      const r = { ligne: n, date: '', emission: txt(c, 'emission'), reception: txt(c, 'reception'), liaison: txt(c, 'liaison', 120), rslDbm: null, ptxDbm: null, pluieMmH: null, source: txt(c, 'source', 60), note: txt(c, 'note', 200) };
      const qui = r.liaison || [r.emission, r.reception].filter(Boolean).join(' → ');
      const lieu = `Ligne ${n}${qui ? ` (${qui})` : ''}`;
      const d = col.date >= 0 ? lireDate(c[col.date]) : '';
      if (d === null) {
        erreurs.push(`${lieu} : date illisible (${c[col.date]}).`);
        continue;
      }
      r.date = d;
      let ok = true;
      for (const [k, cle] of [['rsl', 'rslDbm'], ['ptx', 'ptxDbm'], ['pluie', 'pluieMmH']]) {
        if (col[k] < 0) continue;
        const v = nombre(c[col[k]], o.pointDecimal);
        if (v === null) continue;
        if (!(v >= PLAGES[cle][0] && v <= PLAGES[cle][1])) {
          erreurs.push(`${lieu} : ${{ rsl: 'RSL', ptx: 'puissance d’émission', pluie: 'pluie' }[k]} illisible ou hors plage (${c[col[k]]}).`);
          ok = false;
          break;
        }
        r[cle] = v;
      }
      if (!ok) continue;
      if (r.rslDbm === null) {
        erreurs.push(`${lieu} : RSL vide.`);
        continue;
      }
      if (!r.reception && !r.liaison) {
        erreurs.push(`Ligne ${n} : ni site de réception ni bond.`);
        continue;
      }
      releves.push(r);
    }
    if (!releves.length && !erreurs.length) erreurs.push('Aucun relevé dans le fichier.');
    return { releves, erreurs };
  }

  /** Fichier de relevés → { releves, erreurs } : CSV / TXT (texte) ou classeur .xlsx (fichiers de l'archive extraits). */
  function lireCsv(texte) {
    const P = MBV.Projet;
    const t = P.lireTableauCsv(texte);
    return t.lignes ? lireTableau(t.lignes, { pointDecimal: t.pointDecimal }) : { releves: [], erreurs: [t.erreur] };
  }
  function lireXlsx(fichiers) {
    const t = MBV.Projet.lireTableauXlsx(fichiers);
    return t.lignes ? lireTableau(t.lignes, { pointDecimal: false }) : { releves: [], erreurs: [t.erreur] };
  }

  let compteur = 0;
  const nouvelId = () => 'm' + Date.now().toString(36) + (compteur++).toString(36) + Math.floor(Math.random() * 1296).toString(36);

  /**
   * Relevés lus → relevés du projet, rattachés à un bond et à un sens.
   * bonds : [{ id, nom, a, b }] (a, b : noms des sites des extrémités ; sens 'ab' = reçu en b).
   * @returns {object} { releves: [{ id, lien, sens, date, rslDbm, ptxDbm?, pluieMmH?, source?, note? }], erreurs }
   */
  function rattacher(lus, bonds) {
    const erreurs = [];
    const releves = [];
    const B = bonds.map((b) => ({ b, a: normNom(b.a), z: normNom(b.b), nom: normNom(b.nom), id: b.id }));
    const coupe = (s) => normNom(s).replace(/^fh\s+/, '').split(/\s*(?:↔|<->|->|→|–|—|\s-\s|\/|\|)\s*/).filter(Boolean);
    for (const r of lus) {
      const lieu = `Ligne ${r.ligne}`;
      const em = normNom(r.emission);
      const rec = normNom(r.reception);
      let cands;
      if (r.liaison) {
        const l = normNom(r.liaison);
        cands = B.filter((x) => x.id === r.liaison || x.nom === l);
        if (!cands.length) {
          const p = coupe(r.liaison);
          if (p.length === 2) cands = B.filter((x) => (x.a === p[0] && x.z === p[1]) || (x.a === p[1] && x.z === p[0]));
        }
        if (!cands.length) {
          erreurs.push(`${lieu} : bond « ${r.liaison} » introuvable dans le projet.`);
          continue;
        }
      } else if (em) cands = B.filter((x) => (x.a === em && x.z === rec) || (x.a === rec && x.z === em));
      else cands = B.filter((x) => x.a === rec || x.z === rec);
      if (!r.liaison && !cands.length) {
        erreurs.push(`${lieu} : aucun bond FH ${em ? `entre « ${r.emission} » et « ${r.reception} »` : `n’arrive à « ${r.reception} »`} dans le projet.`);
        continue;
      }
      if (cands.length > 1) {
        erreurs.push(`${lieu} : plusieurs bonds possibles (${cands.map((x) => x.b.nom).join(', ')}) : précisez la colonne « liaison ».`);
        continue;
      }
      const x = cands[0];
      let sens = null;
      if (rec) sens = rec === x.z ? 'ab' : rec === x.a ? 'ba' : null;
      else if (em) sens = em === x.a ? 'ab' : em === x.z ? 'ba' : null;
      if (!sens || (rec && em && (sens === 'ab' ? em !== x.a : em !== x.z))) {
        erreurs.push(`${lieu} : sens du relevé inconnu sur le bond ${x.b.nom} (site de réception « ${r.reception || '—'} »).`);
        continue;
      }
      const o = { id: nouvelId(), lien: x.id, sens, date: r.date, rslDbm: r.rslDbm };
      if (r.ptxDbm !== null) o.ptxDbm = r.ptxDbm;
      if (r.pluieMmH !== null) o.pluieMmH = r.pluieMmH;
      if (r.source) o.source = r.source;
      if (r.note) o.note = r.note;
      releves.push(o);
    }
    return { releves, erreurs };
  }

  const cleReleve = (r) => [r.lien, r.sens, r.date, r.rslDbm, r.ptxDbm === undefined ? '' : r.ptxDbm].join('|');
  /** Ajoute les nouveaux relevés à la liste (même bond, sens, date, RSL et Ptx : doublon ignoré). */
  function fusionner(liste, nouveaux) {
    const vus = new Set(liste.map(cleReleve));
    const out = liste.slice();
    let doublons = 0;
    for (const r of nouveaux) {
      const k = cleReleve(r);
      if (vus.has(k)) doublons++;
      else vus.add(k), out.push(r);
    }
    return { liste: out, ajoutes: out.length - liste.length, doublons };
  }

  /** Un relevé du fichier projet, contrôlé (null s'il est illisible). */
  function releveDeFiche(r) {
    if (!estObjet(r) || typeof r.lien !== 'string' || !['ab', 'ba'].includes(r.sens)) return null;
    const o = { id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : nouvelId(), lien: r.lien, sens: r.sens, date: '', rslDbm: Number(r.rslDbm) };
    if (r.date !== undefined && r.date !== '') {
      const d = lireDate(r.date);
      if (!d) return null;
      o.date = d;
    }
    if (typeof r.rslDbm !== 'number' || !(o.rslDbm >= PLAGES.rslDbm[0] && o.rslDbm <= PLAGES.rslDbm[1])) return null;
    for (const k of ['ptxDbm', 'pluieMmH']) {
      if (r[k] === undefined || r[k] === null) continue;
      if (typeof r[k] !== 'number' || !(r[k] >= PLAGES[k][0] && r[k] <= PLAGES[k][1])) return null;
      o[k] = r[k];
    }
    for (const [k, max] of [['source', 60], ['note', 200]]) if (typeof r[k] === 'string' && r[k].trim()) o[k] = r[k].trim().slice(0, max);
    return o;
  }

  /**
   * Rubrique « mesures » d'un fichier (format 6) → { rsl } ou null.
   * liens : identifiants des liens FH du projet ; relevé illisible ou d'un bond absent : écarté avec avertissement.
   */
  function lireProjet(m, liens, avertissements, emetteurs = []) {
    if (m === undefined) return null;
    if (!estObjet(m) || (m.rsl !== undefined && !Array.isArray(m.rsl)) || (m.parcours !== undefined && !Array.isArray(m.parcours)) || (m.recalages !== undefined && !Array.isArray(m.recalages))) {
      avertissements.push('Mesures de terrain illisibles : ignorées.');
      return null;
    }
    const ok = new Set(liens);
    const rsl = [];
    let illisibles = 0;
    let orphelins = 0;
    const ids = new Set();
    for (const r of (m.rsl || []).slice(0, MAX_RELEVES)) {
      const o = releveDeFiche(r);
      if (!o) illisibles++;
      else if (!ok.has(o.lien)) orphelins++;
      else {
        if (ids.has(o.id)) o.id = nouvelId();
        ids.add(o.id);
        rsl.push(o);
      }
    }
    if (illisibles) avertissements.push(`Mesures de terrain : ${illisibles} relevé${illisibles > 1 ? 's' : ''} RSL illisible${illisibles > 1 ? 's' : ''}, écarté${illisibles > 1 ? 's' : ''}.`);
    if (orphelins) avertissements.push(`Mesures de terrain : ${orphelins} relevé${orphelins > 1 ? 's' : ''} RSL d’un bond FH absent du fichier, écarté${orphelins > 1 ? 's' : ''}.`);
    // Mesures en roulant : parcours d'une station BLR ou d'une cellule 4G du fichier
    const emOk = new Set(emetteurs);
    const parcours = [];
    let pIllisibles = 0;
    let pOrphelins = 0;
    let total = 0;
    for (const p of m.parcours || []) {
      const o = parcoursDeFiche(p);
      if (!o) pIllisibles++;
      else if (!emOk.has(o.emetteur)) pOrphelins++;
      else if (total + o.points.length > MAX_POINTS_PROJET) pIllisibles++;
      else {
        if (ids.has(o.id)) o.id = nouvelId();
        ids.add(o.id);
        total += o.points.length;
        parcours.push(o);
      }
    }
    if (pIllisibles) avertissements.push(`Mesures de terrain : ${pIllisibles} parcours illisible${pIllisibles > 1 ? 's' : ''} ou trop grand${pIllisibles > 1 ? 's' : ''}, écarté${pIllisibles > 1 ? 's' : ''}.`);
    if (pOrphelins) avertissements.push(`Mesures de terrain : ${pOrphelins} parcours d’un émetteur absent du fichier, écarté${pOrphelins > 1 ? 's' : ''}.`);
    // Recalages retenus : un par émetteur du fichier
    const recalages = [];
    let rIllisibles = 0;
    for (const r of m.recalages || []) {
      const o = recalageDeFiche(r);
      if (!o || !emOk.has(o.emetteur) || recalages.some((x) => x.emetteur === o.emetteur)) rIllisibles++;
      else recalages.push(o);
    }
    if (rIllisibles) avertissements.push(`Mesures de terrain : ${rIllisibles} recalage${rIllisibles > 1 ? 's' : ''} illisible${rIllisibles > 1 ? 's' : ''} ou d’un émetteur absent, écarté${rIllisibles > 1 ? 's' : ''}.`);
    const out = {};
    if (rsl.length) out.rsl = rsl;
    if (parcours.length) out.parcours = parcours;
    if (recalages.length) out.recalages = recalages;
    return Object.keys(out).length ? out : null;
  }
  /** Mesures du projet → rubrique du fichier (null si aucune ; mesures des bonds ou émetteurs supprimés retirées). */
  function ecrireProjet(m, liens, emetteurs = []) {
    if (!m) return null;
    const ok = new Set(liens);
    const emOk = new Set(emetteurs);
    const rsl = (m.rsl || []).filter((r) => ok.has(r.lien)).map((r) => JSON.parse(JSON.stringify(r)));
    const parcours = (m.parcours || []).filter((p) => emOk.has(p.emetteur)).map((p) => JSON.parse(JSON.stringify(p)));
    const recalages = (m.recalages || []).filter((r) => emOk.has(r.emetteur)).map((r) => JSON.parse(JSON.stringify(r)));
    const out = {};
    if (rsl.length) out.rsl = rsl;
    if (parcours.length) out.parcours = parcours;
    if (recalages.length) out.recalages = recalages;
    return Object.keys(out).length ? out : null;
  }

  const r1 = (v) => Math.round(v * 10) / 10;
  /**
   * Écart de chaque relevé au calcul.
   * calc(lien, sens) → { nom, recepteur, calcDbm (RSL calculé en ciel clair), ptxDbm (puissance d'émission du calcul) } ou null.
   * Relevé sous la pluie (pluieMmH > 0) : comparé, mais exclu des statistiques (le calcul est en ciel clair).
   * @returns {object[]} { id, lien, sens, nom, recepteur, date, mesure, calc, corrPtx, attendu, ecart, exclu, source, note }
   */
  function comparer(releves, calc) {
    return (releves || []).map((r) => {
      const c = calc(r.lien, r.sens);
      const o = { id: r.id, lien: r.lien, sens: r.sens, nom: c ? c.nom : '', recepteur: c ? c.recepteur : '', date: r.date || '', mesure: r.rslDbm, ptxMes: r.ptxDbm === undefined ? null : r.ptxDbm, pluieMmH: r.pluieMmH === undefined ? null : r.pluieMmH, calc: null, ptxCalc: null, corrPtx: 0, attendu: null, ecart: null, exclu: '', source: r.source || '', note: r.note || '' };
      if (!c || !Number.isFinite(c.calcDbm)) {
        o.exclu = 'calcul';
        return o;
      }
      o.calc = c.calcDbm;
      o.ptxCalc = Number.isFinite(c.ptxDbm) ? c.ptxDbm : null;
      if (o.ptxMes !== null && o.ptxCalc !== null) o.corrPtx = o.ptxMes - o.ptxCalc;
      o.attendu = o.calc + o.corrPtx;
      o.ecart = o.mesure - o.attendu;
      if (o.pluieMmH > 0) o.exclu = 'pluie';
      return o;
    });
  }
  /** Moyenne, écart-type (échantillon), min, max, n d'une liste d'écarts. */
  function stats(v) {
    const n = v.length;
    if (!n) return { n: 0, moyenne: null, ecartType: null, min: null, max: null };
    const moy = v.reduce((s, x) => s + x, 0) / n;
    const et = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - moy) * (x - moy), 0) / (n - 1)) : null;
    return { n, moyenne: moy, ecartType: et, min: Math.min(...v), max: Math.max(...v) };
  }
  /**
   * Conclusion sur un ensemble d'écarts : code 'aucun' | 'conforme' | 'ecart' | 'disperse', texte.
   * Écart moyen négatif : pertes non prévues (connecteurs, guide d'onde, dépointage, obstacle, réglage de puissance) ;
   * positif : calcul pessimiste (pertes ou marges comptées en trop), ou relevé à contrôler.
   */
  function verdict(s, tol = TOLERANCE_DB) {
    if (!s.n) return { code: 'aucun', texte: 'aucun relevé exploitable' };
    const m = s.moyenne;
    if (s.n > 1 && s.ecartType > DISPERSION_DB) return { code: 'disperse', texte: `relevés dispersés (écart-type ${r1(s.ecartType).toLocaleString('fr-FR')} dB) : évanouissements pendant les relevés ou relevés à reprendre` };
    if (Math.abs(m) <= tol) return { code: 'conforme', texte: `écart moyen dans ± ${tol.toLocaleString('fr-FR')} dB : calcul confirmé par la mesure` };
    return m < 0
      ? { code: 'ecart', texte: `mesure plus faible que le calcul : pertes non prévues à rechercher (connecteurs, câble ou guide d’onde, pointage, obstacle sur le trajet, puissance réglée)` }
      : { code: 'ecart', texte: `mesure plus forte que le calcul : pertes comptées en trop dans le projet, ou relevé à contrôler (puissance, appareil)` };
  }
  /**
   * Statistiques des lignes de comparer() : par bond et par sens, et sur tout le projet.
   * @returns {object} { groupes: [{ lien, sens, nom, recepteur, calc, ...stats, verdict, exclus }], global: { ...stats, verdict, exclus } }
   */
  function statistiques(lignes, tol = TOLERANCE_DB) {
    const map = new Map();
    for (const l of lignes) {
      const k = l.lien + ':' + l.sens;
      if (!map.has(k)) map.set(k, { lien: l.lien, sens: l.sens, nom: l.nom, recepteur: l.recepteur, calc: l.calc, v: [], exclus: 0 });
      const g = map.get(k);
      if (l.exclu) g.exclus++;
      else g.v.push(l.ecart);
    }
    const groupes = [...map.values()].map((g) => {
      const s = stats(g.v);
      return Object.assign({ lien: g.lien, sens: g.sens, nom: g.nom, recepteur: g.recepteur, calc: g.calc, exclus: g.exclus }, s, { verdict: verdict(s, tol) });
    });
    const tous = lignes.filter((l) => !l.exclu).map((l) => l.ecart);
    const s = stats(tous);
    return { groupes, global: Object.assign(s, { exclus: lignes.length - tous.length, verdict: verdict(s, tol) }) };
  }

  /* --- Fichiers CSV --- */
  /** Texte d'une case : guillemets si besoin ; texte commençant par = + - @ neutralisé (tableur). */
  const caseCsv = (v, texte) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (texte && /^[=+\-@]/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const nbCsv = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '');
  /** Lignes de comparer() → CSV (« ; », virgule décimale), relu par lireTableau. */
  function ecrireCsv(lignes, bonds) {
    const sites = new Map((bonds || []).map((b) => [b.id, b]));
    const t = ['date;liaison;site_emission;site_reception;rsl_dbm;ptx_dbm;pluie_mm_h;source;remarque;rsl_calcule_dbm;correction_ptx_db;ecart_db;exclu'];
    for (const l of lignes) {
      const b = sites.get(l.lien);
      const em = b ? (l.sens === 'ab' ? b.a : b.b) : '';
      const rec = b ? (l.sens === 'ab' ? b.b : b.a) : l.recepteur;
      t.push([caseCsv(l.date), caseCsv(l.nom, true), caseCsv(em, true), caseCsv(rec, true), nbCsv(l.mesure), nbCsv(l.ptxMes), nbCsv(l.pluieMmH, 0), caseCsv(l.source, true), caseCsv(l.note, true), nbCsv(l.calc), l.corrPtx ? nbCsv(l.corrPtx) : '', nbCsv(l.ecart), { pluie: 'pluie', calcul: 'calcul indisponible' }[l.exclu] || ''].join(';'));
    }
    return '﻿' + t.join('\r\n') + '\r\n';
  }
  /** Modèle de fichier de relevés RSL (à remplir dans un tableur). */
  const MODELE_CSV =
    '﻿date;site_emission;site_reception;rsl_dbm;ptx_dbm;pluie_mm_h;source;remarque\r\n' +
    '2026-12-10 09:30;Site A;Site B;-41,5;18;0;IDU (logiciel de gestion);recette\r\n' +
    '2026-12-10 09:35;Site B;Site A;-42,0;18;0;IDU (logiciel de gestion);recette\r\n';

  /* ==================================================================
   * Étape 3 : mesures en roulant (drive test) BLR et 4G
   * Une ligne par point : date, latitude, longitude, niveau (RSRP pour une cellule 4G, RSL / RSSI
   * pour une station BLR), émetteur facultatif (nom de la cellule ou de son site). Les points sont
   * gardés dans le projet par parcours : { id, nom, emetteur, grandeur, recepteur, source?, points }
   * avec points = [[date, lat, lon, niveau], …] (forme compacte : fichiers de quelques milliers de points).
   * ================================================================== */
  const MAX_POINTS = 50000;
  const MAX_POINTS_PROJET = 200000;
  /** Distance en deçà de laquelle un point n'est pas comparé (champ proche, modèles hors domaine). */
  const DISTANCE_MIN_KM = 0.05;
  const RECEPTEUR_DEFAUT = { hauteurM: 1.5, gainDbi: 0, pertesDb: 0 };
  const GRANDEURS = { rsrp: 'RSRP', rsl: 'RSL' };
  const COLONNES_DT = {
    date: COLONNES.date.concat(['heure locale', 'temps']),
    lat: ['lat', 'latitude', 'gps lat', 'lat deg'],
    lon: ['lon', 'long', 'lng', 'longitude', 'gps lon', 'gps long', 'lon deg'],
    rsrp: ['rsrp', 'rsrp dbm', 'lte rsrp', 'nr rsrp', 'ss rsrp', 'serving rsrp'],
    rsl: ['rsl', 'rsl dbm', 'rssi', 'rssi dbm', 'rxlev', 'rx level', 'rxlevel', 'level', 'niveau', 'niveau recu', 'signal', 'signal dbm', 'puissance recue'],
    emetteur: ['emetteur', 'cellule', 'cell', 'cell name', 'cellname', 'cellid', 'cell id', 'nom de la cellule', 'station', 'station de base', 'bts', 'enodeb', 'gnodeb', 'site', 'secteur'],
  };

  /**
   * Tableau de points (lignes comme lireTableau) → { points: [{ ligne, date, lat, lon, val, emetteur }], grandeur, erreurs }.
   * Grandeur : 'rsrp' si une colonne RSRP est présente, sinon 'rsl' (RSL, RSSI, RxLev, niveau).
   */
  function lireParcoursTableau(lignes, o = {}) {
    const P = MBV.Projet;
    const tete = lignes.findIndex((l) => l && l.some((x) => String(x).trim() !== ''));
    if (tete < 0) return { points: [], grandeur: 'rsl', erreurs: ['Fichier vide.'] };
    const en = lignes[tete].map(normEntete);
    const col = {};
    for (const [k, noms] of Object.entries(COLONNES_DT)) col[k] = en.findIndex((x) => noms.includes(x));
    const grandeur = col.rsrp >= 0 ? 'rsrp' : 'rsl';
    const cv = col.rsrp >= 0 ? col.rsrp : col.rsl;
    const manque = [col.lat < 0 ? 'latitude' : '', col.lon < 0 ? 'longitude' : '', cv < 0 ? 'niveau (rsrp, rssi, rsl…)' : ''].filter(Boolean);
    if (manque.length) return { points: [], grandeur, erreurs: [`En-tête : colonne${manque.length > 1 ? 's' : ''} ${manque.join(', ')} introuvable${manque.length > 1 ? 's' : ''} (première ligne : ${lignes[tete].join(' | ').slice(0, 80)}).`] };
    const points = [];
    const erreurs = [];
    let refus = 0;
    const signaler = (t) => (++refus <= 50 ? erreurs.push(t) : null);
    for (let i = tete + 1; i < lignes.length; i++) {
      const c = lignes[i];
      if (!c || !c.some((x) => String(x).trim() !== '')) continue;
      if (points.length >= MAX_POINTS) {
        erreurs.push(`Plus de ${MAX_POINTS} points : la suite du fichier est ignorée.`);
        break;
      }
      const n = i + 1;
      const lat = P.lireAngle(o.pointDecimal ? c[col.lat] : String(c[col.lat] || '').replace(/^(-?\d+),(\d+)$/, '$1.$2'), 'lat');
      const lon = P.lireAngle(o.pointDecimal ? c[col.lon] : String(c[col.lon] || '').replace(/^(-?\d+),(\d+)$/, '$1.$2'), 'lon');
      const val = nombre(c[cv], o.pointDecimal);
      const d = col.date >= 0 ? lireDate(c[col.date]) : '';
      if (lat === null || lon === null || (lat === 0 && lon === 0)) signaler(`Ligne ${n} : position illisible ou sans GPS (${c[col.lat] || 'vide'} ; ${c[col.lon] || 'vide'}).`);
      else if (val === null) signaler(`Ligne ${n} : niveau vide.`);
      else if (!(val >= -150 && val <= 0)) signaler(`Ligne ${n} : niveau illisible ou hors plage (${c[cv]}).`);
      else points.push({ ligne: n, date: d || '', lat, lon, val, emetteur: col.emetteur >= 0 ? String(c[col.emetteur] || '').trim().slice(0, 80) : '' });
    }
    if (refus > 50) erreurs.push(`… et ${refus - 50} autre(s) ligne(s) refusée(s).`);
    if (!points.length && !erreurs.length) erreurs.push('Aucun point dans le fichier.');
    return { points, grandeur, erreurs };
  }
  function lireParcoursCsv(texte) {
    const t = MBV.Projet.lireTableauCsv(texte);
    return t.lignes ? lireParcoursTableau(t.lignes, { pointDecimal: t.pointDecimal }) : { points: [], grandeur: 'rsl', erreurs: [t.erreur] };
  }
  function lireParcoursXlsx(fichiers) {
    const t = MBV.Projet.lireTableauXlsx(fichiers);
    return t.lignes ? lireParcoursTableau(t.lignes, { pointDecimal: false }) : { points: [], grandeur: 'rsl', erreurs: [t.erreur] };
  }

  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  /**
   * Points lus → parcours du projet, un par émetteur.
   * emetteurs : [{ id, noms: [nom de l'équipement, nom du site…], genre: 'gnodeb' | 'blrBts' }] ;
   * o.emetteur : identifiant choisi pour les points sans émetteur ; o.nom : nom du parcours ; o.recepteur ; o.source.
   * @returns {object} { parcours: [...], erreurs }
   */
  function grouperParcours(lu, emetteurs, o = {}) {
    const erreurs = [];
    const parNom = new Map();
    for (const e of emetteurs) for (const n of e.noms) if (n) parNom.set(normNom(n), parNom.has(normNom(n)) && parNom.get(normNom(n)) !== e.id ? null : e.id);
    const groupes = new Map();
    const inconnus = new Map();
    for (const p of lu.points) {
      let id = null;
      if (p.emetteur) {
        id = parNom.get(normNom(p.emetteur));
        if (id === undefined) id = o.emetteur || null;
        if (id === null || id === undefined) {
          inconnus.set(p.emetteur, (inconnus.get(p.emetteur) || 0) + 1);
          continue;
        }
      } else id = o.emetteur || null;
      if (!id) {
        inconnus.set('', (inconnus.get('') || 0) + 1);
        continue;
      }
      if (!groupes.has(id)) groupes.set(id, []);
      groupes.get(id).push([p.date, r6(p.lat), r6(p.lon), Math.round(p.val * 100) / 100]);
    }
    for (const [nom, n] of inconnus) erreurs.push(nom ? `${n} point${n > 1 ? 's' : ''} de l’émetteur « ${nom} » : aucune station BLR ni cellule 4G de ce nom dans le projet (choisissez l’émetteur avant l’import, ou renommez-la).` : `${n} point${n > 1 ? 's' : ''} sans émetteur : choisissez l’émetteur avant l’import.`);
    const recepteur = Object.assign({}, RECEPTEUR_DEFAUT, o.recepteur || {});
    const parcours = [...groupes].map(([id, pts]) => {
      const e = emetteurs.find((x) => x.id === id);
      const p = { id: nouvelId(), nom: String(o.nom || 'Parcours').slice(0, 80) + (groupes.size > 1 ? ` (${e ? e.noms[0] : id})` : ''), emetteur: id, grandeur: lu.grandeur === 'rsrp' ? 'rsrp' : 'rsl', recepteur, points: pts };
      if (o.source) p.source = String(o.source).slice(0, 80);
      if (e && e.genre === 'blrBts' && p.grandeur === 'rsrp') erreurs.push(`Émetteur « ${e.noms[0]} » (station BLR) : la grandeur RSRP est comparée au RSL calculé de la station.`);
      return p;
    });
    return { parcours, erreurs };
  }

  /** Un parcours du fichier projet, contrôlé (null s'il est illisible). */
  function parcoursDeFiche(p) {
    if (!estObjet(p) || typeof p.emetteur !== 'string' || !Array.isArray(p.points) || !GRANDEURS[p.grandeur]) return null;
    const rc = estObjet(p.recepteur) ? p.recepteur : {};
    const recepteur = {};
    for (const [k, min, max] of [['hauteurM', 0.5, 50], ['gainDbi', -10, 30], ['pertesDb', 0, 40]]) {
      const v = rc[k] === undefined ? RECEPTEUR_DEFAUT[k] : rc[k];
      if (typeof v !== 'number' || !(v >= min && v <= max)) return null;
      recepteur[k] = v;
    }
    const points = [];
    for (const q of p.points.slice(0, MAX_POINTS)) {
      if (!Array.isArray(q) || q.length !== 4) return null;
      const [d, la, lo, v] = q;
      if (typeof d !== 'string' || (d && !lireDate(d)) || typeof la !== 'number' || !(la >= -90 && la <= 90) || typeof lo !== 'number' || !(lo >= -180 && lo <= 180) || typeof v !== 'number' || !(v >= -150 && v <= 0)) return null;
      points.push([d, la, lo, v]);
    }
    if (!points.length) return null;
    const o = { id: typeof p.id === 'string' && p.id ? p.id.slice(0, 40) : nouvelId(), nom: typeof p.nom === 'string' && p.nom.trim() ? p.nom.trim().slice(0, 80) : 'Parcours', emetteur: p.emetteur, grandeur: p.grandeur, recepteur, points };
    if (typeof p.source === 'string' && p.source.trim()) o.source = p.source.trim().slice(0, 80);
    return o;
  }

  /**
   * Écart de chaque point au calcul : predire(lat, lon) → { pred, dKm } ou null.
   * Point à moins de DISTANCE_MIN_KM de l'émetteur, ou sans prédiction : exclu.
   * @returns {object} { lignes: [{ i, date, lat, lon, mesure, pred, dKm, ecart, exclu }], stats }
   */
  function comparerParcours(p, predire) {
    const lignes = p.points.map(([date, lat, lon, mesure], i) => {
      const r = predire(lat, lon);
      const o = { i, date, lat, lon, mesure, pred: null, dKm: null, ecart: null, exclu: '' };
      if (!r || !Number.isFinite(r.pred)) o.exclu = 'calcul';
      else {
        o.pred = r.pred;
        o.dKm = r.dKm;
        o.ecart = mesure - r.pred;
        if (r.dKm < DISTANCE_MIN_KM) o.exclu = 'proche';
      }
      return o;
    });
    return { lignes, stats: statsParcours(lignes) };
  }
  /** Droite des moindres carrés y = a + b·x : { a, b } (null si moins de 2 points ou x constant). */
  function regression(x, y) {
    const n = x.length;
    if (n < 2) return null;
    const mx = x.reduce((s, v) => s + v, 0) / n;
    const my = y.reduce((s, v) => s + v, 0) / n;
    let sxy = 0;
    let sxx = 0;
    for (let i = 0; i < n; i++) (sxy += (x[i] - mx) * (y[i] - my)), (sxx += (x[i] - mx) ** 2);
    if (!(sxx > 1e-12)) return null;
    const b = sxy / sxx;
    return { a: my - b * mx, b };
  }
  /** Coefficient de corrélation de Pearson (null si moins de 3 points ou série constante). */
  function correlation(x, y) {
    const n = x.length;
    if (n < 3) return null;
    const mx = x.reduce((s, v) => s + v, 0) / n;
    const my = y.reduce((s, v) => s + v, 0) / n;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < n; i++) (sxy += (x[i] - mx) * (y[i] - my)), (sxx += (x[i] - mx) ** 2), (syy += (y[i] - my) ** 2);
    return sxx > 1e-12 && syy > 1e-12 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  /**
   * Statistiques d'un parcours : celles de stats() sur les écarts, plus erreur quadratique moyenne (rms),
   * corrélation mesure / calcul, pente de l'écart en fonction de log10(d) (dB par décade : un modèle dont
   * l'affaiblissement croît trop vite ou trop lentement avec la distance), verdict.
   */
  function statsParcours(lignes, tol = TOLERANCE_DB) {
    const ok = lignes.filter((l) => !l.exclu);
    const e = ok.map((l) => l.ecart);
    const s = stats(e);
    s.rms = e.length ? Math.sqrt(e.reduce((t, v) => t + v * v, 0) / e.length) : null;
    s.correlation = correlation(ok.map((l) => l.pred), ok.map((l) => l.mesure));
    const reg = regression(ok.map((l) => Math.log10(l.dKm)), e);
    s.penteDbDecade = reg ? reg.b : null;
    s.dMinKm = ok.length ? Math.min(...ok.map((l) => l.dKm)) : null;
    s.dMaxKm = ok.length ? Math.max(...ok.map((l) => l.dKm)) : null;
    s.exclus = lignes.length - ok.length;
    s.verdict = verdictParcours(s, tol);
    return s;
  }
  /**
   * Conclusion d'un parcours. Les mesures en roulant varient de 6 à 10 dB d'un point à l'autre
   * (évanouissements, ombrage) : seul l'écart moyen est comparé à ± 2 dB ; l'écart-type renseigne sur
   * l'ombrage du lieu (étape suivante : recalage du modèle).
   */
  function verdictParcours(s, tol = TOLERANCE_DB) {
    if (!s.n) return { code: 'aucun', texte: 'aucun point exploitable' };
    if (s.n < 10) return { code: 'disperse', texte: 'trop peu de points pour conclure (10 au moins)' };
    const m = s.moyenne;
    const pente = s.penteDbDecade !== null && Math.abs(s.penteDbDecade) > 10 && s.dMaxKm / s.dMinKm >= 3 ? ` ; l’écart ${s.penteDbDecade < 0 ? 'se creuse' : 'diminue'} avec la distance (${(Math.round(s.penteDbDecade * 10) / 10).toLocaleString('fr-FR')} dB par décade) : pente du modèle à revoir` : '';
    if (Math.abs(m) <= tol) return { code: pente ? 'ecart' : 'conforme', texte: `écart moyen dans ± ${tol.toLocaleString('fr-FR')} dB${pente || ' : modèle confirmé en moyenne'}` };
    return { code: 'ecart', texte: (m < 0 ? 'mesure plus faible que le calcul : le modèle est optimiste pour ce lieu (encombrement, végétation, bâti non comptés)' : 'mesure plus forte que le calcul : le modèle est pessimiste pour ce lieu') + pente };
  }
  /** Histogramme des écarts : classes de « pas » dB centrées sur 0 → [{ de, a, n }]. */
  function histogramme(ecarts, pas = 2) {
    if (!ecarts.length) return [];
    const k0 = Math.floor(Math.min(...ecarts) / pas + 0.5);
    const k1 = Math.floor(Math.max(...ecarts) / pas + 0.5);
    const out = [];
    for (let k = k0; k <= k1; k++) out.push({ de: (k - 0.5) * pas, a: (k + 0.5) * pas, n: 0 });
    for (const e of ecarts) out[Math.floor(e / pas + 0.5) - k0].n++;
    return out;
  }
  /** Points d'un parcours comparés → CSV (relu par l'import). */
  function ecrireParcoursCsv(p, lignes, nomEmetteur) {
    const t = [`date;latitude;longitude;${p.grandeur === 'rsrp' ? 'rsrp_dbm' : 'rsl_dbm'};emetteur;distance_km;calcul_dbm;ecart_db;exclu`];
    for (const l of lignes) t.push([caseCsv(l.date), l.lat.toFixed(6).replace('.', ','), l.lon.toFixed(6).replace('.', ','), nbCsv(l.mesure, 2), caseCsv(nomEmetteur || '', true), nbCsv(l.dKm, 3), nbCsv(l.pred), nbCsv(l.ecart), { proche: 'trop près', calcul: 'calcul indisponible' }[l.exclu] || ''].join(';'));
    return '﻿' + t.join('\r\n') + '\r\n';
  }
  const MODELE_PARCOURS_CSV =
    '﻿date;latitude;longitude;rsrp_dbm;cellule\r\n' +
    '2026-12-10 09:30:00;12,371400;-1,519700;-78,5;gNodeB 1\r\n' +
    '2026-12-10 09:30:01;12,371520;-1,519410;-79,0;gNodeB 1\r\n';

  /* ==================================================================
   * Étape 4 : recalage du modèle d'un émetteur sur ses mesures en roulant
   * Écart e = mesure − calcul modélisé par C(d) = a (« decalage ») ou a + b·log10(d) (« pente » :
   * correction de la pente d'Okumura-Hata ou de la loi en distance de la BLR), d borné à la plage
   * des mesures (aucune extrapolation de la pente). Validation croisée en K blocs CONTIGUS du trajet
   * (des points voisins sont corrélés : un tirage au hasard surestimerait la qualité du recalage).
   * ================================================================== */
  const MODELES_RECALAGE = { decalage: 'décalage seul', pente: 'décalage et pente' };
  const BLOCS_VALIDATION = 5;
  const POINTS_MIN_RECALAGE = 20;
  /** Gain minimal (dB d'erreur quadratique sur les points de contrôle) pour conseiller un recalage. */
  const GAIN_MIN_DB = 0.3;
  /** Coefficients d'un modèle sur des points { dKm, ecart } → { modele, a, b, dMinKm, dMaxKm } (null si impossible). */
  function ajuster(pts, modele) {
    if (!pts.length) return null;
    const dMinKm = Math.min(...pts.map((p) => p.dKm));
    const dMaxKm = Math.max(...pts.map((p) => p.dKm));
    if (modele === 'pente') {
      const r = dMaxKm / dMinKm >= 2 ? regression(pts.map((p) => Math.log10(p.dKm)), pts.map((p) => p.ecart)) : null;
      if (!r) return null;
      return { modele, a: r.a, b: r.b, dMinKm, dMaxKm };
    }
    return { modele: 'decalage', a: pts.reduce((s, p) => s + p.ecart, 0) / pts.length, b: 0, dMinKm, dMaxKm };
  }
  /** Correction C(d) d'un recalage (dB, ajoutée au niveau calculé). */
  function correction(r, dKm) {
    const d = Math.min(Math.max(dKm, r.dMinKm), r.dMaxKm);
    return r.a + r.b * Math.log10(d);
  }
  const rmsDe = (v) => (v.length ? Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length) : null);
  /**
   * Recalage d'un modèle sur les points comparés d'un émetteur (ordre du trajet), avec validation croisée.
   * @returns {object} { modele, a, b, dMinKm, dMaxKm, n, rmsAvant, rmsApres, ecartTypeApres, rmsValidation, moyenneValidation, gainDb, utile, texte } ou { erreur }
   */
  function recaler(pts, modele, k = BLOCS_VALIDATION) {
    if (pts.length < POINTS_MIN_RECALAGE) return { modele, erreur: `${POINTS_MIN_RECALAGE} points au moins (${pts.length} comparés)` };
    const r = ajuster(pts, modele);
    if (!r) return { modele, erreur: 'distances trop groupées pour estimer une pente (rapport d’au moins 2 entre le point le plus proche et le plus lointain)' };
    const apres = pts.map((p) => p.ecart - correction(r, p.dKm));
    // Validation croisée : chaque bloc contigu est prévu par le recalage des autres blocs
    const residus = [];
    for (let j = 0; j < k; j++) {
      const i0 = Math.floor((j * pts.length) / k);
      const i1 = Math.floor(((j + 1) * pts.length) / k);
      const rj = ajuster(pts.slice(0, i0).concat(pts.slice(i1)), modele);
      for (let i = i0; i < i1; i++) residus.push(rj ? pts[i].ecart - correction(rj, pts[i].dKm) : pts[i].ecart);
    }
    const rmsAvant = rmsDe(pts.map((p) => p.ecart));
    const rmsValidation = rmsDe(residus);
    const sApres = stats(apres);
    const gainDb = rmsAvant - rmsValidation;
    const utile = gainDb >= GAIN_MIN_DB;
    const f = (v) => (Math.round(v * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return Object.assign(r, {
      n: pts.length,
      rmsAvant,
      rmsApres: rmsDe(apres),
      ecartTypeApres: sApres.ecartType,
      rmsValidation,
      moyenneValidation: residus.reduce((s, v) => s + v, 0) / residus.length,
      gainDb,
      utile,
      texte: utile ? `erreur sur les points de contrôle ramenée de ${f(rmsAvant)} à ${f(rmsValidation)} dB : recalage utile` : `erreur sur les points de contrôle ${f(rmsAvant)} → ${f(rmsValidation)} dB : recalage inutile (gain de moins de ${f(GAIN_MIN_DB)} dB)`,
    });
  }
  /**
   * Recalages possibles d'un émetteur à partir des lignes comparées de ses parcours (ordre conservé) :
   * { pts, decalage, pente, conseil } ; conseil = modèle utile de plus faible erreur de validation, ou null.
   */
  function recalagesPossibles(lignesParcours) {
    const pts = [];
    for (const lignes of lignesParcours) for (const l of lignes) if (!l.exclu) pts.push({ dKm: l.dKm, ecart: l.ecart });
    const decalage = recaler(pts, 'decalage');
    const pente = recaler(pts, 'pente');
    const ok = [decalage, pente].filter((r) => !r.erreur && r.utile);
    // La pente n'est conseillée que si elle apporte au moins GAIN_MIN_DB de plus que le décalage seul
    let conseil = null;
    if (ok.length === 2) conseil = pente.rmsValidation <= decalage.rmsValidation - GAIN_MIN_DB ? 'pente' : 'decalage';
    else if (ok.length) conseil = ok[0].modele;
    return { pts, decalage, pente, conseil };
  }
  /** Recalage retenu pour le projet (forme enregistrée). */
  function recalageRetenu(emetteur, r, date) {
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    return { emetteur, modele: r.modele, a: r4(r.a), b: r4(r.b), dMinKm: r4(r.dMinKm), dMaxKm: r4(r.dMaxKm), n: r.n, rmsAvant: r4(r.rmsAvant), rmsValidation: r4(r.rmsValidation), date: date || '' };
  }
  /** Un recalage du fichier projet, contrôlé (null s'il est illisible). */
  function recalageDeFiche(r) {
    if (!estObjet(r) || typeof r.emetteur !== 'string' || !MODELES_RECALAGE[r.modele]) return null;
    const nb = (v, min, max) => typeof v === 'number' && v >= min && v <= max;
    if (!nb(r.a, -60, 60) || !nb(r.b, -80, 80) || (r.modele === 'decalage' && r.b !== 0) || !nb(r.dMinKm, 0, 500) || !nb(r.dMaxKm, r.dMinKm, 500) || !Number.isInteger(r.n) || r.n < POINTS_MIN_RECALAGE || !nb(r.rmsAvant, 0, 200) || !nb(r.rmsValidation, 0, 200)) return null;
    if (r.date !== undefined && r.date !== '' && !lireDate(r.date)) return null;
    return { emetteur: r.emetteur, modele: r.modele, a: r.a, b: r.b, dMinKm: r.dMinKm, dMaxKm: r.dMaxKm, n: r.n, rmsAvant: r.rmsAvant, rmsValidation: r.rmsValidation, date: r.date ? lireDate(r.date) : '' };
  }
  /** Texte d'un recalage : « C = −4,2 + 1,3·log(d) dB (0,6 à 5,2 km) ». */
  function texteRecalage(r) {
    const f = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
    return `C = ${f(r.a)}${r.modele === 'pente' ? ` ${r.b < 0 ? '−' : '+'} ${f(Math.abs(r.b))}·log(d)` : ''} dB (mesures de ${f(r.dMinKm, 2)} à ${f(r.dMaxKm, 2)} km)`;
  }

  MBV.Mesures = { TOLERANCE_DB, DISPERSION_DB, MAX_RELEVES, PLAGES, COLONNES, normEntete, normNom, lireDate, lireTableau, lireCsv, lireXlsx, rattacher, fusionner, releveDeFiche, lireProjet, ecrireProjet, comparer, stats, verdict, statistiques, ecrireCsv, MODELE_CSV, MAX_POINTS, MAX_POINTS_PROJET, DISTANCE_MIN_KM, RECEPTEUR_DEFAUT, GRANDEURS, COLONNES_DT, lireParcoursTableau, lireParcoursCsv, lireParcoursXlsx, grouperParcours, parcoursDeFiche, comparerParcours, regression, correlation, statsParcours, verdictParcours, histogramme, ecrireParcoursCsv, MODELE_PARCOURS_CSV, MODELES_RECALAGE, BLOCS_VALIDATION, POINTS_MIN_RECALAGE, GAIN_MIN_DB, ajuster, correction, recaler, recalagesPossibles, recalageRetenu, recalageDeFiche, texteRecalage };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Mesures;
})(typeof window !== 'undefined' ? window : globalThis);
