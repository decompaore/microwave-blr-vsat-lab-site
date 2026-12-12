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
 * Étape 5 : journaux de supervision (historiques du NMS) des bonds FH comparés à la P.530 (voir plus bas).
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
    if (!estObjet(m) || (m.rsl !== undefined && !Array.isArray(m.rsl)) || (m.parcours !== undefined && !Array.isArray(m.parcours)) || (m.recalages !== undefined && !Array.isArray(m.recalages)) || (m.journaux !== undefined && !Array.isArray(m.journaux))) {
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
    // Journaux de supervision des bonds FH du fichier (format 7)
    const journaux = [];
    let jIllisibles = 0;
    let jOrphelins = 0;
    let jTotal = 0;
    for (const x of m.journaux || []) {
      const o = journalDeFiche(x);
      if (!o) jIllisibles++;
      else if (!ok.has(o.lien)) jOrphelins++;
      else if (jTotal + o.points.length > MAX_POINTS_JOURNAUX) jIllisibles++;
      else {
        if (ids.has(o.id)) o.id = nouvelId();
        ids.add(o.id);
        jTotal += o.points.length;
        journaux.push(o);
      }
    }
    if (jIllisibles) avertissements.push(`Mesures de terrain : ${jIllisibles} ${jIllisibles > 1 ? 'journaux' : 'journal'} de supervision illisible${jIllisibles > 1 ? 's' : ''} ou trop grand${jIllisibles > 1 ? 's' : ''}, écarté${jIllisibles > 1 ? 's' : ''}.`);
    if (jOrphelins) avertissements.push(`Mesures de terrain : ${jOrphelins} ${jOrphelins > 1 ? 'journaux' : 'journal'} de supervision d’un bond FH absent du fichier, écarté${jOrphelins > 1 ? 's' : ''}.`);
    const out = {};
    if (rsl.length) out.rsl = rsl;
    if (parcours.length) out.parcours = parcours;
    if (recalages.length) out.recalages = recalages;
    if (journaux.length) out.journaux = journaux;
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
    const journaux = (m.journaux || []).filter((j) => ok.has(j.lien)).map((j) => JSON.parse(JSON.stringify(j)));
    const out = {};
    if (rsl.length) out.rsl = rsl;
    if (parcours.length) out.parcours = parcours;
    if (recalages.length) out.recalages = recalages;
    if (journaux.length) out.journaux = journaux;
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

  /* ==================================================================
   * Étape 5 : journaux de supervision (historiques du NMS) des bonds FH
   * Deux genres, de valeur statistique différente :
   *   - « echantillons » : RSL instantané relevé à pas fixe (enregistreur, interrogation SNMP) ;
   *     la part des échantillons sous un niveau estime la part du TEMPS sous ce niveau :
   *     courbe comparable dans les deux sens à la distribution de la P.530 ;
   *   - « intervalles » : compteurs de performance du NMS par intervalle (15 min, 24 h) : RSL min,
   *     max, moyen facultatif, ES / SES / UAS (UIT-T G.826) ; un évanouissement d'une seconde marque
   *     tout l'intervalle : la part des intervalles touchés n'est qu'un MAJORANT de la part du temps
   *     (comparaison dans un seul sens : le calcul est-il pessimiste ?) ; les UAS donnent, elles,
   *     une indisponibilité mesurée en secondes.
   * Profondeur d'évanouissement = niveau de référence (médiane des RSL moyens, à défaut des
   * maximums, ou des échantillons) − RSL (minimum de l'intervalle, ou échantillon).
   * Mois le plus défavorable : pour chaque profondeur, le mois civil où elle est la plus souvent
   * dépassée (définition de l'UIT-R P.581), mois couverts à moitié au moins.
   * Projet : mesures.journaux = [{ id, nom, lien, sens, genre, debut ('AAAA-MM-JJTHH:MM:SS'),
   *   periodeS, source?, points }] ; points = [[dt (s depuis debut), rsl]] (échantillons) ou
   *   [[dt, min, max, moy, es, ses, uas]] (intervalles, null = non fourni).
   * Les courbes de la P.530 viennent du moteur (journalCalc) : aucune formule de propagation ici.
   * ================================================================== */
  const GENRES_JOURNAL = { echantillons: 'échantillons du RSL', intervalles: 'intervalles du NMS (RSL min / max)' };
  const MAX_POINTS_JOURNAL = 100000;
  const MAX_POINTS_JOURNAUX = 300000;
  const PERIODE_MAX_S = 86400;
  /** Profondeurs comparées à la P.530 : au-delà des variations lentes du niveau et de la résolution des appareils. */
  const A_MIN_COMPARAISON = 10;
  /** Nombre d'échantillons (ou d'intervalles) du mois au-delà d'une profondeur pour retenir ce point de la courbe. */
  const N_MIN_COMPARAISON = 5;
  const MOIS_COUVERTURE_MIN = 0.5;
  /** Écart-type de l'erreur de prévision des trajets multiples, variabilité d'une année à l'autre comprise (UIT-R P.530-17 § 2.3.1). */
  const DISPERSION_P530_DB = 5.7;
  const COLONNES_NMS = {
    date: COLONNES.date.concat(['debut', 'debut periode', 'debut de periode', 'debut intervalle', 'start', 'start time', 'period start', 'begin time']),
    emission: COLONNES.emission,
    reception: COLONNES.reception,
    liaison: COLONNES.liaison,
    rslMin: ['rsl min', 'rsl mini', 'rsl minimum', 'min rsl', 'rx level min', 'min rx level', 'rxlevmin', 'rx min', 'prx min', 'niveau recu min', 'rsl min dbm', 'minimum rsl'],
    rslMax: ['rsl max', 'rsl maxi', 'rsl maximum', 'max rsl', 'rx level max', 'max rx level', 'rxlevmax', 'rx max', 'prx max', 'niveau recu max', 'rsl max dbm', 'maximum rsl'],
    rslMoy: ['rsl moy', 'rsl moyen', 'rsl moyenne', 'rsl avg', 'rsl mean', 'avg rsl', 'mean rsl', 'rx level avg', 'rx level mean', 'rxlevavg', 'prx moy', 'niveau recu moyen', 'rsl moy dbm'],
    rsl: COLONNES.rsl,
    es: ['es', 'es s', 'errored seconds', 'secondes erronees'],
    ses: ['ses', 'ses s', 'severely errored seconds', 'secondes gravement erronees'],
    uas: ['uas', 'uas s', 'unavailable seconds', 'secondes indisponibles', 'secondes d indisponibilite'],
    duree: ['duree', 'duree min', 'periode', 'periode min', 'granularite', 'granularity', 'interval', 'intervalle', 'duree intervalle'],
  };

  /**
   * Instant d'un journal → secondes depuis le 1er janvier 1970 (heure du fichier lue comme temps universel :
   * aucun fuseau, aucun changement d'heure). Formes de lireDate, avec les secondes ; date seule = minuit.
   * Vide → '' ; illisible → null.
   */
  function lireInstant(x) {
    const s = String(x == null ? '' : x).trim();
    if (!s) return '';
    let a, mo, j, h = '0', mi = '0', se = '0';
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2})[:h](\d{2})(?::(\d{2})(?:[.,]\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(s);
    if (m) [, a, mo, j] = m, (h = m[4] || '0'), (mi = m[5] || '0'), (se = m[6] || '0');
    else if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ T]+(\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/.exec(s))) [, j, mo, a] = m, (h = m[4] || '0'), (mi = m[5] || '0'), (se = m[6] || '0');
    else if (/^\d{5}(?:[.,]\d+)?$/.test(s)) {
      const v = Number(s.replace(',', '.'));
      return v >= 20000 && v <= 80000 ? Math.round((v - 25569) * 86400) : null;
    } else return null;
    const A = Number(a), M = Number(mo), J = Number(j), H = Number(h), Mi = Number(mi), Se = Number(se);
    const d = new Date(Date.UTC(A, M - 1, J));
    if (!(A >= 1990 && A <= 2100) || d.getUTCMonth() !== M - 1 || d.getUTCDate() !== J || H > 23 || Mi > 59 || Se > 59) return null;
    return Date.UTC(A, M - 1, J, H, Mi, Se) / 1000;
  }
  /** Secondes depuis 1970 → « AAAA-MM-JJTHH:MM:SS ». */
  function texteInstant(t) {
    const d = new Date(t * 1000);
    return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}T${deux(d.getUTCHours())}:${deux(d.getUTCMinutes())}:${deux(d.getUTCSeconds())}`;
  }
  const mediane = (v) => {
    if (!v.length) return null;
    const s = v.slice().sort((x, y) => x - y);
    const k = s.length >> 1;
    return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
  };

  /**
   * Tableau d'un journal (première ligne non vide = en-tête) → { genre, lignes, erreurs }.
   * Intervalles : colonne rsl_min (rsl_max, rsl_moy, es, ses, uas, duree_min facultatives) ;
   * échantillons : colonne rsl (ou rsl_moy) sans rsl_min. Bond : site_emission / site_reception ou liaison.
   */
  function lireJournalTableau(lignes, o = {}) {
    const tete = lignes.findIndex((l) => l && l.some((x) => String(x).trim() !== ''));
    if (tete < 0) return { genre: null, lignes: [], erreurs: ['Fichier vide.'] };
    const en = lignes[tete].map(normEntete);
    const col = {};
    for (const [k, noms] of Object.entries(COLONNES_NMS)) col[k] = en.findIndex((x) => noms.includes(x) || noms.includes(x.replace(/\s+dbm$/, '')));
    if (col.date < 0) return { genre: null, lignes: [], erreurs: ['En-tête : colonne « date » introuvable (début de chaque intervalle ou instant de l’échantillon).'] };
    if (col.reception < 0 && col.liaison < 0) return { genre: null, lignes: [], erreurs: ['En-tête : il faut la colonne « site_reception » (avec « site_emission ») ou la colonne « liaison ».'] };
    if (col.rslMin < 0 && col.rslMax >= 0) return { genre: null, lignes: [], erreurs: ['En-tête : colonne « rsl_max » sans « rsl_min » : le minimum de chaque intervalle est indispensable (profondeur des évanouissements).'] };
    const genre = col.rslMin >= 0 ? 'intervalles' : col.rsl >= 0 || col.rslMoy >= 0 ? 'echantillons' : null;
    if (!genre) return { genre: null, lignes: [], erreurs: [`En-tête : ni « rsl_min » (compteurs du NMS par intervalle) ni « rsl » (échantillons) (première ligne : ${lignes[tete].join(' | ').slice(0, 80)}).`] };
    const erreurs = [];
    const out = [];
    const txt = (c, k, max = 80) => (col[k] >= 0 ? String(c[col[k]] == null ? '' : c[col[k]]).trim().slice(0, max) : '');
    const kEch = col.rsl >= 0 ? 'rsl' : 'rslMoy';
    for (let i = tete + 1; i < lignes.length; i++) {
      const c = lignes[i];
      if (!c || !c.some((x) => String(x).trim() !== '')) continue;
      if (out.length >= MAX_POINTS_JOURNAUX) {
        erreurs.push(`Plus de ${MAX_POINTS_JOURNAUX.toLocaleString('fr-FR')} lignes : la suite du fichier est ignorée.`);
        break;
      }
      const n = i + 1;
      const r = { ligne: n, emission: txt(c, 'emission'), reception: txt(c, 'reception'), liaison: txt(c, 'liaison', 120), t: null, min: null, max: null, moy: null, es: null, ses: null, uas: null, dureeS: null };
      const t = lireInstant(c[col.date]);
      if (t === '' || t === null) {
        erreurs.push(`Ligne ${n} : date ${t === '' ? 'vide' : `illisible (${c[col.date]})`}.`);
        continue;
      }
      r.t = t;
      if (!r.reception && !r.liaison) {
        erreurs.push(`Ligne ${n} : ni site de réception ni bond.`);
        continue;
      }
      let ok = true;
      const lire = (k, plage, nomTxt) => {
        if (!ok || col[k] < 0) return null;
        const v = nombre(c[col[k]], o.pointDecimal);
        if (v === null) return null;
        if (!(v >= plage[0] && v <= plage[1])) {
          erreurs.push(`Ligne ${n} : ${nomTxt} illisible ou hors plage (${c[col[k]]}).`);
          ok = false;
          return null;
        }
        return v;
      };
      if (genre === 'echantillons') {
        r.min = lire(kEch, PLAGES.rslDbm, 'RSL');
        if (ok && r.min === null) {
          erreurs.push(`Ligne ${n} : RSL vide.`);
          continue;
        }
      } else {
        r.min = lire('rslMin', PLAGES.rslDbm, 'RSL minimum');
        r.max = lire('rslMax', PLAGES.rslDbm, 'RSL maximum');
        r.moy = lire('rslMoy', PLAGES.rslDbm, 'RSL moyen');
        for (const k of ['es', 'ses', 'uas']) r[k] = lire(k, [0, PERIODE_MAX_S], k.toUpperCase());
        const d = lire('duree', [1 / 60, PERIODE_MAX_S / 60], 'durée de l’intervalle');
        if (d !== null) r.dureeS = Math.round(d * 60);
        if (ok && r.min === null) {
          erreurs.push(`Ligne ${n} : RSL minimum vide.`);
          continue;
        }
        if (ok && ((r.max !== null && r.max < r.min) || (r.moy !== null && (r.moy < r.min || (r.max !== null && r.moy > r.max))))) {
          erreurs.push(`Ligne ${n} : RSL minimum, moyen et maximum incohérents (min ≤ moyen ≤ max attendu).`);
          continue;
        }
        if (ok && r.dureeS && [r.es, r.ses, r.uas].some((v) => v !== null && v > r.dureeS)) {
          erreurs.push(`Ligne ${n} : compteur ES, SES ou UAS plus grand que la durée de l’intervalle.`);
          continue;
        }
      }
      if (ok) out.push(r);
    }
    if (!out.length && !erreurs.length) erreurs.push('Aucune ligne de journal dans le fichier.');
    return { genre, lignes: out, erreurs };
  }
  function lireJournalCsv(texte) {
    const t = MBV.Projet.lireTableauCsv(texte);
    return t.lignes ? lireJournalTableau(t.lignes, { pointDecimal: t.pointDecimal }) : { genre: null, lignes: [], erreurs: [t.erreur] };
  }
  function lireJournalXlsx(fichiers) {
    const t = MBV.Projet.lireTableauXlsx(fichiers);
    return t.lignes ? lireJournalTableau(t.lignes, { pointDecimal: false }) : { genre: null, lignes: [], erreurs: [t.erreur] };
  }

  /**
   * Lignes lues → journaux du projet, un par bond et par sens (bonds : voir rattacher).
   * Période : durée des intervalles si elle est donnée, sinon pas le plus fréquent entre deux lignes.
   * o.nom : nom donné aux journaux (sinon « Journal du AAAA-MM-JJ ») ; o.source.
   * @returns {object} { journaux, erreurs }
   */
  function grouperJournaux(lu, bonds, o = {}) {
    const erreurs = [];
    const groupes = new Map();
    const resolus = new Map();
    const refus = new Map();
    for (const r of lu.lignes) {
      const cle = [normNom(r.emission), normNom(r.reception), normNom(r.liaison)].join('|');
      if (!resolus.has(cle)) {
        const ra = rattacher([{ ligne: r.ligne, date: '', emission: r.emission, reception: r.reception, liaison: r.liaison, rslDbm: 0, ptxDbm: null, pluieMmH: null, source: '', note: '' }], bonds);
        resolus.set(cle, ra.releves.length ? { lien: ra.releves[0].lien, sens: ra.releves[0].sens } : null);
        if (!ra.releves.length) refus.set(cle, { texte: ra.erreurs[0], n: 0 });
      }
      const x = resolus.get(cle);
      if (!x) {
        refus.get(cle).n++;
        continue;
      }
      const k = x.lien + ':' + x.sens;
      if (!groupes.has(k)) groupes.set(k, Object.assign({ lignes: [] }, x));
      groupes.get(k).lignes.push(r);
    }
    for (const { texte, n } of refus.values()) erreurs.push(n > 1 ? texte.replace(/\.$/, '') + ` (${n} lignes).` : texte);
    const journaux = [];
    const nomDe = new Map(bonds.map((b) => [b.id, b]));
    for (const g of groupes.values()) {
      const ls = g.lignes.slice().sort((a, b) => a.t - b.t);
      const uniq = [];
      let doublons = 0;
      for (const r of ls) {
        if (uniq.length && uniq[uniq.length - 1].t === r.t) doublons++;
        else uniq.push(r);
      }
      const b = nomDe.get(g.lien);
      const qui = b ? (g.sens === 'ab' ? `${b.a} → ${b.b}` : `${b.b} → ${b.a}`) : g.lien;
      if (doublons) erreurs.push(`${qui} : ${doublons} ligne${doublons > 1 ? 's' : ''} à une date déjà lue, ignorée${doublons > 1 ? 's' : ''}.`);
      const durees = uniq.map((r) => r.dureeS).filter((v) => v);
      const pas = [];
      for (let i = 1; i < uniq.length; i++) pas.push(uniq[i].t - uniq[i - 1].t);
      // Pas le plus fréquent (les trous du journal ne comptent pas)
      let periodeS = durees.length ? mediane(durees) : null;
      if (!periodeS && pas.length) {
        const freq = new Map();
        for (const v of pas) freq.set(v, (freq.get(v) || 0) + 1);
        periodeS = [...freq.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
      }
      if (!periodeS) periodeS = lu.genre === 'intervalles' ? 900 : 60;
      periodeS = Math.round(periodeS);
      if (!(periodeS >= 1 && periodeS <= PERIODE_MAX_S)) {
        erreurs.push(`${qui} : période du journal hors plage (${periodeS} s ; 1 s à 24 h).`);
        continue;
      }
      const chevauche = pas.filter((v) => v < periodeS).length;
      if (chevauche && lu.genre === 'intervalles') erreurs.push(`${qui} : ${chevauche} intervalle${chevauche > 1 ? 's' : ''} commençant avant la fin du précédent (période ${periodeS / 60} min) : vérifiez la colonne « duree_min ».`);
      let garde = uniq;
      if (garde.length > MAX_POINTS_JOURNAL) {
        erreurs.push(`${qui} : plus de ${MAX_POINTS_JOURNAL.toLocaleString('fr-FR')} lignes ; seules les premières sont gardées (exportez un pas plus long, par exemple 1 min ou 15 min).`);
        garde = garde.slice(0, MAX_POINTS_JOURNAL);
      }
      const t0 = garde[0].t;
      const points = garde.map((r) => (lu.genre === 'echantillons' ? [r.t - t0, r.min] : [r.t - t0, r.min, r.max, r.moy, r.es, r.ses, r.uas]));
      const j = { id: nouvelId(), nom: (o.nom || `Journal du ${texteInstant(t0).slice(0, 10)}`).slice(0, 80), lien: g.lien, sens: g.sens, genre: lu.genre, debut: texteInstant(t0), periodeS, points };
      if (o.source) j.source = String(o.source).slice(0, 60);
      journaux.push(j);
    }
    return { journaux, erreurs };
  }
  const cleJournal = (j) => [j.lien, j.sens, j.genre, j.debut, j.periodeS, j.points.length, j.points.length ? j.points[j.points.length - 1].join() : ''].join('|');
  /** Ajoute les journaux (même bond, sens, genre, début, période et contenu final : doublon ignoré). */
  function fusionnerJournaux(liste, nouveaux) {
    const vus = new Set(liste.map(cleJournal));
    const out = liste.slice();
    let doublons = 0;
    let total = liste.reduce((s, j) => s + j.points.length, 0);
    let tropGrand = 0;
    for (const j of nouveaux) {
      const k = cleJournal(j);
      if (vus.has(k)) doublons++;
      else if (total + j.points.length > MAX_POINTS_JOURNAUX) tropGrand++;
      else vus.add(k), out.push(j), (total += j.points.length);
    }
    return { liste: out, ajoutes: out.length - liste.length, doublons, tropGrand };
  }
  /** Un journal du fichier projet, contrôlé (null s'il est illisible). */
  function journalDeFiche(j) {
    if (!estObjet(j) || typeof j.lien !== 'string' || !['ab', 'ba'].includes(j.sens) || !GENRES_JOURNAL[j.genre] || !Array.isArray(j.points) || !j.points.length || j.points.length > MAX_POINTS_JOURNAL) return null;
    const t0 = lireInstant(j.debut);
    if (typeof t0 !== 'number' || !Number.isInteger(j.periodeS) || !(j.periodeS >= 1 && j.periodeS <= PERIODE_MAX_S)) return null;
    const ech = j.genre === 'echantillons';
    const rsl = (v) => typeof v === 'number' && v >= PLAGES.rslDbm[0] && v <= PLAGES.rslDbm[1];
    const rslN = (v) => v === null || rsl(v);
    const cpt = (v) => v === null || (typeof v === 'number' && v >= 0 && v <= j.periodeS);
    let avant = -1;
    const points = [];
    for (const q of j.points) {
      if (!Array.isArray(q) || q.length !== (ech ? 2 : 7) || !Number.isInteger(q[0]) || q[0] <= avant || !rsl(q[1])) return null;
      if (!ech && (!rslN(q[2]) || !rslN(q[3]) || !cpt(q[4]) || !cpt(q[5]) || !cpt(q[6]) || (q[2] !== null && q[2] < q[1]) || (q[3] !== null && (q[3] < q[1] || (q[2] !== null && q[3] > q[2]))))) return null;
      avant = q[0];
      points.push(q.slice());
    }
    if (points[0][0] !== 0) return null;
    const o = { id: typeof j.id === 'string' && j.id ? j.id.slice(0, 40) : nouvelId(), nom: typeof j.nom === 'string' && j.nom.trim() ? j.nom.trim().slice(0, 80) : 'Journal', lien: j.lien, sens: j.sens, genre: j.genre, debut: texteInstant(t0), periodeS: j.periodeS, points };
    if (typeof j.source === 'string' && j.source.trim()) o.source = j.source.trim().slice(0, 60);
    return o;
  }

  /**
   * Analyse d'un journal, comparée au calcul.
   * calc (moteur, journalCalc) : { nom, recepteur, calcDbm, seuilLienDbm, margeLien, margeNom, indispoLienPct, indispoMoisPct, p0, methode,
   *   courbe(As) → [{ A, mpMois, mpAn, pluieMois, pluieAn, totalMois, totalAn }] } ou null (bond sans bilan).
   */
  function analyserJournal(j, calc) {
    const ech = j.genre === 'echantillons';
    const T = j.periodeS;
    const t0 = lireInstant(j.debut);
    const pts = j.points;
    const n = pts.length;
    const fin = t0 + pts[n - 1][0] + T;
    const couverture = Math.min(1, (n * T) / (fin - t0));
    // Niveau de référence (ciel clair, sans évanouissement)
    let refSource = 'echantillons';
    let vals = pts.map((q) => q[1]);
    if (!ech) {
      const moy = pts.map((q) => q[3]).filter((v) => v !== null);
      const max = pts.map((q) => q[2]).filter((v) => v !== null);
      if (moy.length >= n / 2) (vals = moy), (refSource = 'moyens');
      else if (max.length >= n / 2) (vals = max), (refSource = 'maximums');
      else refSource = 'minimums';
    }
    const ref = mediane(vals);
    const fades = pts.map((q) => Math.max(0, ref - q[1]));
    const Amax = Math.max(...fades);
    const haut = Math.min(70, Math.ceil(Math.max(Amax, calc ? calc.margeNom : 0, A_MIN_COMPARAISON) + 5));
    const As = [];
    for (let a = 0; a <= haut; a++) As.push(a);
    // Comptes par profondeur entière : fade ≥ A ⇔ floor(fade) ≥ A
    const compter = (idx) => {
      const h = new Array(haut + 2).fill(0);
      for (const i of idx) h[Math.min(haut + 1, Math.floor(fades[i]))]++;
      const c = new Array(haut + 1).fill(0);
      let s = h[haut + 1];
      for (let a = haut; a >= 0; a--) (s += h[a]), (c[a] = s);
      return c;
    };
    const tous = pts.map((q, i) => i);
    const cP = compter(tous);
    const pPeriode = cP.map((c) => (100 * c) / n);
    // Mois civils
    const mois = new Map();
    pts.forEach((q, i) => {
      const k = texteInstant(t0 + q[0]).slice(0, 7);
      if (!mois.has(k)) mois.set(k, []);
      mois.get(k).push(i);
    });
    const listeMois = [...mois.entries()].map(([k, idx]) => {
      const [a, m] = k.split('-').map(Number);
      const jours = new Date(Date.UTC(a, m, 0)).getUTCDate();
      return { mois: k, n: idx.length, couverture: Math.min(1, (idx.length * T) / (jours * 86400)), c: compter(idx) };
    });
    let retenus = listeMois.filter((m) => m.couverture >= MOIS_COUVERTURE_MIN);
    const moisPartiels = !retenus.length;
    if (moisPartiels) retenus = listeMois;
    const pMois = [];
    const nMois = [];
    const moisDe = [];
    for (let a = 0; a <= haut; a++) {
      let best = null;
      for (const m of retenus) if (!best || m.c[a] / m.n > best.c[a] / best.n) best = m;
      pMois.push((100 * best.c[a]) / best.n);
      nMois.push(best.c[a]);
      moisDe.push(best);
    }
    const r = {
      journal: j,
      nom: calc ? calc.nom : '',
      recepteur: calc ? calc.recepteur : '',
      genre: j.genre,
      n,
      periodeS: T,
      debut: texteInstant(t0),
      fin: texteInstant(fin),
      dureeJours: (fin - t0) / 86400,
      couverture,
      ref,
      refSource,
      Amax,
      As,
      pPeriode,
      pMois,
      nMois,
      mois: listeMois.map((m) => ({ mois: m.mois, n: m.n, couverture: m.couverture, retenu: retenus.includes(m) })),
      moisPartiels,
      calcDbm: null,
      ecartRef: null,
      niveau: { code: 'aucun', texte: 'bond sans bilan calculé' },
      courbe: null,
      comparaison: { code: 'aucun', texte: 'bond sans bilan calculé', deltaDb: null, points: [] },
      sousSeuil: null,
      uas: null,
    };
    // Compteurs G.826 (intervalles)
    if (!ech) {
      const avec = pts.filter((q) => q[6] !== null);
      if (avec.length) {
        const obs = avec.length * T;
        const uas = avec.reduce((s, q) => s + q[6], 0);
        const es = pts.filter((q) => q[4] !== null);
        const ses = pts.filter((q) => q[5] !== null);
        const dispo = obs - uas;
        r.uas = {
          intervalles: avec.length,
          observeS: obs,
          uasS: uas,
          indispoPct: (100 * uas) / obs,
          esS: es.length ? es.reduce((s, q) => s + q[4], 0) : null,
          sesS: ses.length ? ses.reduce((s, q) => s + q[5], 0) : null,
        };
        r.uas.esr = r.uas.esS !== null && dispo > 0 ? r.uas.esS / dispo : null;
        r.uas.sesr = r.uas.sesS !== null && dispo > 0 ? r.uas.sesS / dispo : null;
      }
    }
    if (!calc || !Number.isFinite(calc.calcDbm)) return r;
    r.calcDbm = calc.calcDbm;
    r.ecartRef = ref - calc.calcDbm;
    const e = r.ecartRef;
    r.niveau =
      Math.abs(e) <= TOLERANCE_DB
        ? { code: 'conforme', texte: `niveau de référence dans ± ${TOLERANCE_DB} dB du RSL calculé en ciel clair` }
        : e < 0
        ? { code: 'ecart', texte: 'niveau de référence plus faible que le calcul : pertes non prévues (connecteurs, guide d’onde, pointage, obstacle, puissance réglée)' }
        : { code: 'ecart', texte: 'niveau de référence plus fort que le calcul : pertes comptées en trop dans le projet, ou puissance d’émission différente' };
    r.seuilLienDbm = calc.seuilLienDbm;
    r.margeLien = calc.margeLien;
    r.margeNom = calc.margeNom;
    r.p0Calc = calc.p0;
    r.methode = calc.methode;
    r.sousSeuil = Number.isFinite(calc.seuilLienDbm) ? pts.filter((q) => q[1] < calc.seuilLienDbm).length : null;
    r.indispoCalcPct = calc.indispoLienPct;
    r.indispoMoisCalcPct = calc.indispoMoisPct;
    const courbe = calc.courbe(As);
    r.courbe = courbe;
    // Profondeur prévue A' où la P.530 (mois le plus défavorable) donne le pourcentage p (interpolation en log p)
    const lp = courbe.map((x) => (x.totalMois > 0 ? Math.log10(x.totalMois) : -Infinity));
    const profondeurPour = (p) => {
      const l = Math.log10(p);
      for (let a = 1; a < lp.length; a++) {
        if (lp[a - 1] >= l && lp[a] <= l) {
          if (!Number.isFinite(lp[a])) return a;
          if (lp[a - 1] === lp[a]) return a - 1;
          return a - 1 + (lp[a - 1] - l) / (lp[a - 1] - lp[a]);
        }
      }
      return null;
    };
    const points = [];
    if (ech) {
      for (let a = A_MIN_COMPARAISON; a <= haut; a++) {
        if (nMois[a] < N_MIN_COMPARAISON || !(courbe[a].totalMois > 0)) continue;
        const aEq = profondeurPour(pMois[a]);
        if (aEq === null) continue;
        points.push({ A: a, mes: pMois[a], pred: courbe[a].totalMois, aEq, delta: a - aEq });
      }
      if (!points.length)
        r.comparaison = { code: 'aucun', texte: `pas assez d’évanouissements de plus de ${A_MIN_COMPARAISON} dB (${N_MIN_COMPARAISON} échantillons au moins dans un mois) pour juger la distribution : journal trop court, ou bond peu exposé aux trajets multiples`, deltaDb: null, points };
      else {
        const d = mediane(points.map((x) => x.delta));
        const p0Eq = calc.p0 * Math.pow(10, d / 10);
        const court = r.dureeJours < 28 ? ' (moins d’un mois observé : conclusion fragile)' : '';
        const base = { deltaDb: d, p0Eq, points };
        if (Math.abs(d) <= DISPERSION_P530_DB) r.comparaison = Object.assign({ code: 'conforme', texte: `distribution mesurée à ${r1(Math.abs(d)).toLocaleString('fr-FR')} dB de la P.530, dans la dispersion de la méthode (± ${DISPERSION_P530_DB.toLocaleString('fr-FR')} dB)${court}` }, base);
        else if (d > 0) r.comparaison = Object.assign({ code: 'ecart', texte: `évanouissements plus fréquents que prévu (${r1(d).toLocaleString('fr-FR')} dB de marge manquent) : climat plus sévère que la carte (dN1, dN75, K), dégagement insuffisant, réflexion sur le sol ou l’eau${court}` }, base);
        else r.comparaison = Object.assign({ code: 'moins', texte: `évanouissements moins fréquents que prévu (${r1(-d).toLocaleString('fr-FR')} dB) : mois observés peu défavorables (observez la saison chaude et humide), ou calcul pessimiste${court}` }, base);
      }
    } else {
      // Majorant : la P.530 ne doit pas prévoir plus de temps d'évanouissement que les intervalles touchés n'en contiennent
      // (au moins un intervalle du mois), au-delà de la dispersion de la méthode
      const facteur = Math.pow(10, DISPERSION_P530_DB / 10);
      let pire = null;
      for (let a = A_MIN_COMPARAISON; a <= haut; a++) {
        const m = moisDe[a];
        const borne = Math.max(pMois[a], 100 / m.n);
        const pred = courbe[a].totalMois;
        points.push({ A: a, mes: pMois[a], borne, pred });
        if (pred > borne * facteur && (!pire || pred / borne > pire.pred / pire.borne)) pire = { A: a, pred, borne };
      }
      if (pire) {
        const f = pire.pred / pire.borne;
        r.comparaison = { code: 'pessimiste', texte: `calcul pessimiste, ou mois observés moins défavorables que le pire mois de l’année : la P.530 prévoit ${f >= 10 ? 'plus de ' + Math.floor(f) + ' fois' : r1(f).toLocaleString('fr-FR') + ' fois'} plus de temps d’évanouissement de ${pire.A} dB que les intervalles du journal n’en contiennent au plus (au-delà de la dispersion de la méthode, ± ${DISPERSION_P530_DB.toLocaleString('fr-FR')} dB)`, deltaDb: null, points, pire };
      } else r.comparaison = { code: 'compatible', texte: `journal compatible avec la P.530 : les intervalles touchés ne donnent qu’un majorant du temps d’évanouissement (comparaison dans un seul sens ; un journal d’échantillons permet de conclure dans les deux sens)`, deltaDb: null, points };
    }
    return r;
  }

  /** Série du journal pour un graphe : au plus « colonnes » paquets { t (s depuis le début), min, max }. */
  function serieJournal(j, colonnes = 600) {
    const pts = j.points;
    const duree = pts[pts.length - 1][0] + j.periodeS;
    const pas = Math.max(j.periodeS, duree / colonnes);
    const out = [];
    let cur = null;
    for (const q of pts) {
      const k = Math.floor(q[0] / pas);
      const hi = j.genre === 'echantillons' ? q[1] : q[2] === null ? (q[3] === null ? q[1] : q[3]) : q[2];
      if (!cur || cur.k !== k) out.push((cur = { k, t: k * pas, min: q[1], max: hi }));
      else (cur.min = Math.min(cur.min, q[1])), (cur.max = Math.max(cur.max, hi));
    }
    return out.map(({ t, min, max }) => ({ t, min, max }));
  }

  /** Courbes d'un journal analysé → CSV (profondeur, mesure, P.530). */
  function ecrireJournalCsv(a) {
    const ech = a.genre === 'echantillons';
    const t = [`profondeur_db;${ech ? 'temps_periode_pct;temps_mois_defavorable_pct' : 'intervalles_periode_pct;intervalles_mois_defavorable_pct'};nombre_mois_defavorable;p530_trajets_multiples_mois_pct;p530_pluie_mois_pct;p530_total_mois_pct;p530_total_annee_pct`];
    a.As.forEach((A, i) => {
      const c = a.courbe ? a.courbe[i] : null;
      const nb = (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(6))).replace('.', ',') : '');
      t.push([A, nb(a.pPeriode[i]), nb(a.pMois[i]), a.nMois[i], c ? nb(c.mpMois) : '', c ? nb(c.pluieMois) : '', c ? nb(c.totalMois) : '', c ? nb(c.totalAn) : ''].join(';'));
    });
    return '﻿' + t.join('\r\n') + '\r\n';
  }
  /** Modèle de journal du NMS (compteurs de 15 min). */
  const MODELE_JOURNAL_CSV =
    '﻿date;site_emission;site_reception;rsl_min_dbm;rsl_max_dbm;rsl_moy_dbm;es;ses;uas;duree_min\r\n' +
    '2026-12-10 00:00;Site A;Site B;-44,8;-43,9;-44,3;0;0;0;15\r\n' +
    '2026-12-10 00:15;Site A;Site B;-61,2;-43,8;-44,6;3;0;0;15\r\n';

  /* =====================================================================
   * Étape 6 : résumé des mesures de terrain pour le dossier technique et le banc de validation
   * ===================================================================== */
  /**
   * Écart moyen d'un parcours au modèle utilisé par le projet : modèle recalé (correction C(d) retirée
   * point par point) si un recalage est donné, sinon modèle brut. null sans point comparé.
   */
  function ecartModele(comparaison, recalage) {
    const ok = comparaison ? comparaison.lignes.filter((l) => !l.exclu) : [];
    if (!ok.length) return null;
    return recalage ? ok.reduce((s, l) => s + l.ecart - correction(recalage, l.dKm), 0) / ok.length : comparaison.stats.moyenne;
  }
  /**
   * Résumé des mesures d'un projet (données sans page, pour le dossier technique) :
   * o = { rsl: { stats } (moteur : comparaisonMesures), parcours: [{ parcours, comparaison }],
   *       journaux: [{ journal, analyse }], recalages (topo.mesures.recalages), recaleActif }.
   * null si le projet n'a aucune mesure comparée.
   */
  function resumeDossier(o) {
    const st = o.rsl && o.rsl.stats;
    const rsl = ((st && st.groupes) || []).filter((g) => g.n).map((g) => ({ nom: g.nom, recepteur: g.recepteur, n: g.n, exclus: g.exclus, calc: g.calc, moyenne: g.moyenne, ecartType: g.ecartType, verdict: g.verdict }));
    const parcours = (o.parcours || [])
      .filter((x) => x.comparaison && x.comparaison.stats.n)
      .map(({ parcours: p, comparaison: c }) => {
        const s = c.stats;
        const rc = (o.recalages || []).find((r) => r.emetteur === p.emetteur) || null;
        return {
          nom: p.nom,
          emetteur: c.emetteur ? c.emetteur.nom : p.emetteur,
          grandeur: GRANDEURS[p.grandeur] || p.grandeur,
          source: p.source || '',
          n: s.n,
          exclus: s.exclus,
          debut: p.points.length ? p.points[0][0] : '',
          fin: p.points.length ? p.points[p.points.length - 1][0] : '',
          dMinKm: s.dMinKm,
          dMaxKm: s.dMaxKm,
          moyenne: s.moyenne,
          ecartType: s.ecartType,
          rms: s.rms,
          correlation: s.correlation,
          penteDbDecade: s.penteDbDecade,
          verdict: s.verdict,
          recalage: rc ? { texte: texteRecalage(rc), modele: MODELES_RECALAGE[rc.modele], rmsAvant: rc.rmsAvant, rmsValidation: rc.rmsValidation, actif: !!o.recaleActif, date: rc.date || '' } : null,
          ecartUtilise: ecartModele(c, rc && o.recaleActif ? rc : null),
        };
      });
    const journaux = (o.journaux || [])
      .filter((x) => x.analyse)
      .map(({ journal: j, analyse: a }) => ({
        nom: j.nom,
        bond: a.nom,
        recepteur: a.recepteur,
        genre: GENRES_JOURNAL[a.genre] || a.genre,
        echantillons: a.genre === 'echantillons',
        source: j.source || '',
        debut: a.debut,
        fin: a.fin,
        periodeS: a.periodeS,
        n: a.n,
        ref: a.ref,
        refSource: a.refSource,
        calcDbm: a.calcDbm,
        ecartRef: a.ecartRef,
        niveau: a.niveau,
        comparaison: { code: a.comparaison.code, texte: a.comparaison.texte, deltaDb: a.comparaison.deltaDb === undefined ? null : a.comparaison.deltaDb, p0Eq: a.comparaison.p0Eq === undefined ? null : a.comparaison.p0Eq },
        p0Calc: a.p0Calc,
        methode: a.methode,
        indispoPct: a.uas ? a.uas.indispoPct : null,
        indispoMoisCalcPct: a.indispoMoisCalcPct,
        indispoCalcPct: a.indispoCalcPct,
      }));
    if (!rsl.length && !parcours.length && !journaux.length) return null;
    return { tolerance: TOLERANCE_DB, dispersion: DISPERSION_P530_DB, rsl, parcours, journaux };
  }

  MBV.Mesures = { TOLERANCE_DB, DISPERSION_DB, MAX_RELEVES, PLAGES, COLONNES, normEntete, normNom, lireDate, lireTableau, lireCsv, lireXlsx, rattacher, fusionner, releveDeFiche, lireProjet, ecrireProjet, comparer, stats, verdict, statistiques, ecrireCsv, MODELE_CSV, MAX_POINTS, MAX_POINTS_PROJET, DISTANCE_MIN_KM, RECEPTEUR_DEFAUT, GRANDEURS, COLONNES_DT, lireParcoursTableau, lireParcoursCsv, lireParcoursXlsx, grouperParcours, parcoursDeFiche, comparerParcours, regression, correlation, statsParcours, verdictParcours, histogramme, ecrireParcoursCsv, MODELE_PARCOURS_CSV, MODELES_RECALAGE, BLOCS_VALIDATION, POINTS_MIN_RECALAGE, GAIN_MIN_DB, ajuster, correction, recaler, recalagesPossibles, recalageRetenu, recalageDeFiche, texteRecalage, GENRES_JOURNAL, MAX_POINTS_JOURNAL, MAX_POINTS_JOURNAUX, A_MIN_COMPARAISON, N_MIN_COMPARAISON, MOIS_COUVERTURE_MIN, DISPERSION_P530_DB, COLONNES_NMS, lireInstant, texteInstant, mediane, lireJournalTableau, lireJournalCsv, lireJournalXlsx, grouperJournaux, fusionnerJournaux, journalDeFiche, analyserJournal, serieJournal, ecrireJournalCsv, MODELE_JOURNAL_CSV, ecartModele, resumeDossier };
  if (typeof module !== 'undefined' && module.exports) module.exports = MBV.Mesures;
})(typeof window !== 'undefined' ? window : globalThis);
