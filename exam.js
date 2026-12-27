/* =====================================================================
 * exam.js — Mode examen avec correction automatique
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre « Examen » (bouton de la barre supérieure, toutes versions) :
 *
 *  1. CRÉER UN SUJET (enseignant, code requis, version enseignant) :
 *     choix des exercices et des TP, durée, documentation autorisée,
 *     barème par champ / étape / question. Export « sujet.json » qui ne
 *     contient AUCUNE réponse (seulement des références et le barème).
 *
 *  2. PASSER L'EXAMEN (élève, toutes versions — de préférence la
 *     « version examen » sans réponses) : chargement du sujet, identité,
 *     chronomètre, réponses aux exercices, TP réalisés dans le simulateur
 *     (vérifications masquées), questions rédigées. Remise : fichier
 *     « copie-NOM-PRENOM.json ». Reprise automatique après un rechargement.
 *
 *  3. CORRIGER LES COPIES (enseignant, code requis, version enseignant —
 *     la seule qui contient les réponses) : correction automatique des
 *     exercices (tolérances) et des étapes de TP, notation manuelle des
 *     questions rédigées avec le corrigé affiché, note /20, tableau de
 *     classe CSV, corrigés individuels et corrigé type imprimables.
 *
 *  4. DÉPANNAGE PRATIQUE (facultatif dans un sujet) : le réseau du canevas
 *     de l'enseignant, avec ses pannes cachées, est remis à l'élève verrouillé
 *     (mode Dépannage). Correction automatique : pannes réparées, services
 *     rétablis, méthode (mesure avant intervention), pénalité par
 *     intervention inutile. La topologie, les pannes et le journal sont
 *     ENCODÉS dans le sujet et la copie (illisibles dans un éditeur de texte ;
 *     ce n'est pas un chiffrement).
 *
 *  5. SUJETS INDIVIDUELS (enseignant) : un sujet nominatif par élève, avec
 *     ses propres pannes cachées tirées au hasard (en plus des pannes communes
 *     du canevas). Archive .zip (un sujet par élève + CORRIGE-ne-pas-distribuer.csv)
 *     ou écriture dans un dossier (Chrome / Edge). À la correction, une copie
 *     rendue avec le sujet d'un autre élève est signalée, les copies manquantes
 *     sont listées.
 *
 * Pendant l'épreuve, la barre supérieure affiche : élève, temps restant,
 * « Consignes », « Ma copie » et « Rendre ma copie » (aussi Ctrl+S). Le bouton
 * « Ouvrir » reconnaît un fichier sujet (et, dans la version enseignant, une copie).
 *
 * Interface : MBV.Exam = { render({ nav, detail, api }), openJson(json), submitAsk(), active() }
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});
  const fmt = (v, d = 2) => (MBV.Util ? MBV.Util.fmt(v, d) : String(Math.round(v * 100) / 100));
  const { html, brut, joindre, poser } = MBV.Html; // gabarit sûr (copies et sujets reçus : toujours échappés)
  const LS_EXAM = 'mbv-examen-en-cours-v1';
  const LS_GRADES = 'mbv-examen-notes-v1';
  const SUJET_FORMAT = 'mbv-exam-sujet';
  const COPIE_FORMAT = 'mbv-exam-copie';
  const CORRIGE_FORMAT = 'mbv-exam-corrige'; // corrigé du dépannage (audit S2) : gardé par l'examinateur, jamais distribué
  const LS_SERIES = 'mbv-examen-series-v1'; // listes d'apprenants des sujets individuels (copies manquantes)

  let ctx = null; // { nav, detail, api }
  let exam = null; // examen en cours (apprenant)
  let lastCopie = null; // dernière copie rendue (pour la télécharger à nouveau)
  let teacherOk = false; // espace examinateur déverrouillé (session)
  let view = 'home'; // home | create | grade
  let pendingSujet = null; // sujet chargé, examen pas encore commencé
  const grading = { sujet: null, copies: [], selected: null, bareme: null, corriges: {} };
  let timer = null;

  /* ------------------------------------------------------------------
   * Outils
   * ------------------------------------------------------------------ */
  function lsGet(k, d) {
    try {
      const v = root.localStorage.getItem(k);
      return v ? JSON.parse(v) : d;
    } catch (err) {
      return d;
    }
  }
  function lsSet(k, v) {
    try {
      root.localStorage.setItem(k, JSON.stringify(v));
    } catch (err) {
      /* stockage indisponible */
    }
  }
  function lsDel(k) {
    try {
      root.localStorage.removeItem(k);
    } catch (err) {
      /* stockage indisponible */
    }
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }
  /* Encodage du dépannage pratique (XOR + base64 : pas un chiffrement, seulement illisible à l'œil). */
  const XKEY = 'MBV-BLR-VSAT-examen';
  function xor(s) {
    let o = '';
    for (let i = 0; i < s.length; i++) o += String.fromCharCode(s.charCodeAt(i) ^ XKEY.charCodeAt(i % XKEY.length));
    return o;
  }
  const enc = (obj) => root.btoa(xor(unescape(encodeURIComponent(JSON.stringify(obj)))));
  const dec = (str) => JSON.parse(decodeURIComponent(escape(xor(root.atob(str)))));
  const PREUVES_MAX = 40; // topologies gardées par TP (une par groupe d'étapes atteintes ensemble)
  const PRATIQUE_BAREME = { pannes: 12, services: 4, methode: 4, penalite: 1 };
  const pratiqueMax = (p) => {
    const b = Object.assign({}, PRATIQUE_BAREME, (p && p.bareme) || {});
    return b.pannes + b.services + b.methode;
  };

  function slug(s) {
    return (
      String(s || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .toUpperCase() || 'ELEVE'
    );
  }
  function parseNum(str) {
    const t = String(str === undefined || str === null ? '' : str)
      .trim()
      .replace(/\s/g, '')
      .replace(',', '.')
      .replace('−', '-');
    return t === '' ? NaN : Number(t);
  }
  const hhmm = (t) => (t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—');
  const dateFr = (t) => (t ? new Date(t).toLocaleString('fr-FR') : '—');
  const clock = (sec) => {
    const s = Math.max(0, Math.round(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(ss).padStart(2, '0');
  };
  const round05 = (v) => Math.round(v * 2) / 2;
  function readFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        try {
          resolve(JSON.parse(r.result));
        } catch (err) {
          reject(new Error(file.name + ' : fichier JSON illisible.'));
        }
      };
      r.onerror = () => reject(new Error(file.name + ' : lecture impossible.'));
      r.readAsText(file, 'utf-8');
    });
  }

  /** Vérifie un sujet à son chargement : un fichier abîmé est refusé avant l'épreuve (aucun détail du réseau n'est affiché). */
  function controlerSujet(j) {
    const casse = new Error('fichier abîmé : sujet incomplet ou illisible. Demandez une nouvelle copie du fichier.');
    if (!Array.isArray(j.exercises) || !Array.isArray(j.tps) || !(Number(j.durationMin) > 0)) throw casse;
    if (Number(j.version) > 1) throw new Error('ce sujet vient d’une version plus récente : mettez l’application à jour.');
    if (!j.pratique) return;
    try {
      MBV.Projet.lire(dec(j.pratique.data).topo);
    } catch (err) {
      throw casse;
    }
  }
  /** Index des exercices : id → { exo, serie, num } (avec ou sans réponses selon la version). */
  function exoIndex() {
    const idx = {};
    const series = (MBV.Exercises && MBV.Exercises.series) || [];
    for (const s of series) s.exercises.forEach((e, i) => (idx[e.id] = { exo: e, serie: s, num: `${s.num}-${i + 1}` }));
    return idx;
  }
  const labsList = () => (MBV.Labs && MBV.Labs.list) || [];
  const labById = (id) => labsList().find((l) => l.id === id) || null;
  const hasExerciseAnswers = () => {
    const idx = exoIndex();
    const any = Object.values(idx)[0];
    return !!(any && any.exo.fields && any.exo.fields.every((f) => typeof f.answer === 'number'));
  };

  /* ------------------------------------------------------------------
   * Rendu principal
   * ------------------------------------------------------------------ */
  function render(opts) {
    ctx = opts;
    renderNav();
    if (exam) return renderExam();
    if (lastCopie && view === 'done') return renderDone();
    if (EX && teacherOk && EX.vues[view]) return EX.vues[view]();
    view = 'home';
    return renderHome();
  }
  function renderNav() {
    const teacher = ctx.api.hasAnswerKeys();
    const items = [['home', exam ? '⏱ Mon examen en cours' : '🎓 Passer un examen', exam ? 'Reprendre la composition' : 'Charger un sujet et composer']];
    if (EX && teacher && !exam) items.push(...EX.menu(teacherOk));
    poser(ctx.nav, items
      .map(([v, t, sub]) => html`<button class="nav-item ${(view === v || (exam && v === 'home')) ? 'active' : ''}" data-examview="${v}">${(t)}<small>${(sub)}</small></button>`)
      );
    ctx.nav.querySelectorAll('[data-examview]').forEach((b) =>
      b.addEventListener('click', () => {
        view = b.dataset.examview;
        render(ctx);
      })
    );
  }

  /* ------------------------------------------------------------------
   * 1. ACCUEIL : passer un examen / accès examinateur
   * ------------------------------------------------------------------ */
  function renderHome() {
    const teacher = ctx.api.hasAnswerKeys();
    const s = pendingSujet;
    const h = [html`<div class="lab-header"><div><div class="small-muted">Mode examen</div><h3>Passer un examen</h3></div></div>
      <ol class="exam-howto"><li>Chargez le fichier <b>sujet</b> fourni par votre professeur (clé USB, dossier partagé…) : ci-dessous, ou bouton <b>Ouvrir</b> de la barre supérieure.</li><li>Indiquez votre nom, votre prénom et votre classe, puis cliquez sur <b>Commencer</b> : le chronomètre démarre.</li><li>Pendant l’examen, les corrections, les indices et les vérifications automatiques sont masqués. Les <b>consignes</b> restent accessibles dans la barre supérieure.</li><li>À la fin, cliquez sur <b>Rendre ma copie</b> (barre supérieure, ou <kbd>Ctrl</kbd>+<kbd>S</kbd>) : un fichier <code>copie-NOM-PRENOM.json</code> est enregistré. Remettez-le à votre professeur.</li></ol>
      <div class="exam-box">
        <div class="field"><label>Fichier sujet</label><input type="file" id="ex-sujet-file" accept=".json,application/json"></div>
        ${s ? html`<div class="verdict ok">Sujet chargé : <b>${(s.title)}</b> — durée ${(s.durationMin)} min · ${s.exercises.length} exercice(s) · ${s.tps.length} TP${s.pratique ? ' · dépannage pratique' : ''} · documentation ${s.docAllowed ? 'autorisée' : html`<b>non autorisée</b>`}</div>` : ''}
        ${s && s.nominatif ? html`<div class="verdict warn" id="ex-nominatif">Sujet nominatif : <b>${(s.nominatif.nom)} ${(s.nominatif.prenom)}</b>${s.nominatif.classe ? ' (' + (s.nominatif.classe) + ')' : ''}. Si ce n’est pas votre nom, signalez-le au professeur.</div>` : ''}
        ${s && s.consignes ? consignesHtml(s) : ''}
        <div class="field"><label>Nom</label><input type="text" id="ex-nom" autocomplete="off" value="${s && s.nominatif ? (s.nominatif.nom) : ''}" ${s && s.nominatif ? 'readonly' : ''}></div>
        <div class="field"><label>Prénom</label><input type="text" id="ex-prenom" autocomplete="off" value="${s && s.nominatif ? (s.nominatif.prenom) : ''}" ${s && s.nominatif ? 'readonly' : ''}></div>
        <div class="field"><label>Classe</label><input type="text" id="ex-classe" autocomplete="off" value="${s && s.nominatif && s.nominatif.classe ? (s.nominatif.classe) : ''}"></div>
        <div class="btn-row"><button class="btn btn-accent" id="ex-start" ${s ? '' : 'disabled'}>▶ Commencer l’examen</button></div>
        <div id="ex-home-msg"></div>
      </div>`];
    if (EX && teacher) h.push(EX.boite(teacherOk));
    poser(ctx.detail, joindre(h));
    const msg = ctx.detail.querySelector('#ex-home-msg');
    ctx.detail.querySelector('#ex-sujet-file').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const j = await readFile(f);
        if (j.format !== SUJET_FORMAT) throw new Error('ce fichier n’est pas un sujet d’examen MicroWave, BLR & VSAT Lab.');
        controlerSujet(j);
        pendingSujet = j;
        render(ctx);
      } catch (err) {
        poser(msg, html`<div class="verdict err">Sujet refusé : ${(err.message)}</div>`);
      }
    });
    ctx.detail.querySelector('#ex-start').addEventListener('click', () => {
      const nom = ctx.detail.querySelector('#ex-nom').value.trim();
      const prenom = ctx.detail.querySelector('#ex-prenom').value.trim();
      const classe = ctx.detail.querySelector('#ex-classe').value.trim();
      if (!nom || !prenom || !classe) {
        poser(msg, html`<div class="verdict warn">Indiquez votre nom, votre prénom et votre classe.</div>`);
        return;
      }
      if (!root.confirm(`Commencer l’examen « ${pendingSujet.title} » (${pendingSujet.durationMin} min) ? Le chronomètre démarre immédiatement.`)) return;
      startExam(pendingSujet, { nom, prenom, classe });
    });
    const unlock = ctx.detail.querySelector('#ex-unlock');
    if (unlock) {
      const go = () => {
        if (ctx.api.checkTeacherCode(ctx.detail.querySelector('#ex-code').value)) {
          teacherOk = true;
          if (grading.copies.length) view = 'grade';
          ctx.api.log('Espace examinateur déverrouillé.', 'ok');
          render(ctx);
        } else ctx.api.toast('Code incorrect.', 'error');
      };
      unlock.addEventListener('click', go);
      ctx.detail.querySelector('#ex-code').addEventListener('keydown', (e) => e.key === 'Enter' && go());
    }
  }

  /* ------------------------------------------------------------------
   * 2. ÉLÈVE : composition
   * ------------------------------------------------------------------ */
  function startExam(sujet, student) {
    exam = { sujet, student, startedAt: Date.now(), exercises: {}, tps: {} };
    for (const t of sujet.tps) exam.tps[t.id] = { steps: [], questions: [], evaluatedAt: null, topology: null };
    if (sujet.pratique) {
      const d = dec(sujet.pratique.data);
      exam.pratique = { topo: d.topo, faults: d.faults || [], journal: [], active: false, opened: false };
    }
    pendingSujet = null;
    save();
    ctx.api.setExamActive(true, { docAllowed: sujet.docAllowed });
    startTimer();
    ctx.api.log(`🎓 Examen « ${sujet.title} » commencé par ${student.prenom} ${student.nom} (${student.classe}).`, 'info');
    if (exam.pratique && !sujet.exercises.length && !sujet.tps.length) openPratique();
    render(ctx);
  }
  function save() {
    if (exam) lsSet(LS_EXAM, exam);
  }
  const remaining = () => (exam ? exam.sujet.durationMin * 60 - (Date.now() - exam.startedAt) / 1000 : 0);

  function startTimer() {
    stopTimer();
    ensureBanner();
    timer = setInterval(tick, 1000);
    tick();
  }
  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  let tickN = 0;
  function tick() {
    if (!exam) return stopTimer();
    if (++tickN % 5 === 0) capturePratique();
    const r = remaining();
    const txt = clock(r);
    document.querySelectorAll('.exam-clock').forEach((el) => {
      el.textContent = txt;
      el.classList.toggle('late', r < 300);
    });
    if (r <= 0) {
      stopTimer();
      ctx.api.toast('Temps écoulé : votre copie est rendue automatiquement.', 'warn');
      submit(true);
    }
  }
  function ensureBanner() {
    let b = document.getElementById('exam-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'exam-banner';
      const bar = document.querySelector('.topbar');
      const last = bar.lastElementChild;
      bar.insertBefore(b, last);
    }
    poser(b, html`<span>🎓 ${(exam.student.prenom)} ${(exam.student.nom)}</span><span class="exam-clock">—</span><button class="btn btn-xs" id="exam-banner-consignes" title="Consignes de l’épreuve">📋 Consignes</button><button class="btn btn-xs" id="exam-banner-open" title="Exercices, TP et dépannage de l’épreuve">Ma copie</button><button class="btn btn-xs btn-danger" id="exam-banner-submit" title="Terminer l’épreuve et rendre la copie (Ctrl+S)">📤 Rendre ma copie</button>`);
    b.querySelector('#exam-banner-open').addEventListener('click', () => ctx.api.openLabs(undefined, 'exam'));
    b.querySelector('#exam-banner-consignes').addEventListener('click', showConsignes);
    b.querySelector('#exam-banner-submit').addEventListener('click', submitAsk);
  }
  function consignesHtml(s) {
    return html`<div class="exam-consignes"><b>📋 Consignes</b><div>${joindre(String(s.consignes).split('\n'), '<br>')}</div></div>`;
  }
  /** Fenêtre « Consignes » (barre supérieure pendant l'épreuve). */
  function showConsignes() {
    if (!exam) return;
    const s = exam.sujet;
    ctx.api.dialog(
      'Consignes — ' + s.title,
      html`<p><b>${(exam.student.prenom)} ${(exam.student.nom)}</b> (${(exam.student.classe)}) · durée ${(s.durationMin)} min · temps restant <b class="exam-clock">${clock(remaining())}</b></p>
      <p>${s.exercises.length} exercice(s) · ${s.tps.length} TP${s.pratique ? ' · dépannage pratique (réseau verrouillé : seuls les réglages, les mesures et les interventions sont permis)' : ''} · documentation ${s.docAllowed ? 'autorisée' : html`<b>non autorisée</b>`}.</p>
      ${s.consignes ? consignesHtml(s) : html`<p class="small-muted">Pas de consigne particulière.</p>`}
      <p class="small-muted">Pour terminer : <b>Rendre ma copie</b> dans la barre supérieure, ou <kbd>Ctrl</kbd>+<kbd>S</kbd>. À la fin du temps, la copie est rendue automatiquement.</p>`
    );
  }
  /** Demande confirmation puis rend la copie (bouton de la barre supérieure, Ctrl+S). */
  function submitAsk() {
    if (!exam) return false;
    const left = clock(remaining());
    if (root.confirm(`Rendre votre copie maintenant ? (temps restant : ${left})\nVous ne pourrez plus la modifier.`)) submit(false);
    return true;
  }
  /**
   * Fichier ouvert par le bouton « Ouvrir » : sujet (élève) ou copie (enseignant).
   * Renvoie true si le fichier a été reconnu et traité.
   */
  function openJson(j) {
    if (!j || (j.format !== SUJET_FORMAT && j.format !== COPIE_FORMAT && j.format !== CORRIGE_FORMAT)) return false;
    const api = MBV.App;
    if (!ctx) ctx = { nav: document.getElementById('labs-list'), detail: document.getElementById('labs-detail'), api };
    if (j.format === SUJET_FORMAT) {
      if (exam) {
        api.toast('Un examen est déjà en cours : rendez d’abord votre copie.', 'warn');
        return true;
      }
      try {
        controlerSujet(j);
      } catch (err) {
        api.toast('Sujet refusé : ' + err.message, 'error');
        return true;
      }
      pendingSujet = j;
      view = 'home';
      api.openLabs(undefined, 'exam');
      api.toast('Sujet chargé : indiquez votre identité, puis « Commencer l’examen ».', 'ok');
      return true;
    }
    if (EX && j.format === CORRIGE_FORMAT && api.hasAnswerKeys()) {
      try {
        const n = EX.ajouterCorrige(j);
        view = teacherOk ? 'grade' : 'home';
        api.openLabs(undefined, 'exam');
        api.toast(`Corrigé du dépannage chargé (${n} sujet(s)).`, 'ok');
      } catch (err) {
        api.toast(err.message, 'error');
      }
      return true;
    }
    if (EX && j.format === COPIE_FORMAT && api.hasAnswerKeys()) {
      try {
        EX.addCopy(j, 'copie');
      } catch (err) {
        api.toast(err.message, 'error');
        return true;
      }
      view = teacherOk ? 'grade' : 'home';
      api.openLabs(undefined, 'exam');
      api.toast(teacherOk ? 'Copie ajoutée à la correction.' : 'Copie chargée : saisissez le code enseignant pour la corriger.', 'info');
      return true;
    }
    api.toast('Ce fichier est une copie d’examen : elle se corrige dans la version enseignant.', 'warn');
    return true;
  }
  function removeBanner() {
    const b = document.getElementById('exam-banner');
    if (b) b.remove();
  }

  /** Fusionne des résultats d'étapes : une étape atteinte reste acquise. */
  function mergeSteps(tp, steps) {
    let changed = false;
    steps.forEach((ok, i) => {
      if (ok && !tp.steps[i]) {
        tp.steps[i] = true;
        changed = true;
      } else if (tp.steps[i] === undefined) tp.steps[i] = false;
    });
    return changed;
  }
  /** Appelé par le simulateur à chaque recalcul pendant l'examen (étapes atteintes). */
  function onProgress(labId, steps) {
    if (!exam || !exam.tps[labId]) return;
    const tp = exam.tps[labId];
    const nouvelles = steps.map((ok, i) => (ok && !tp.steps[i] ? i : -1)).filter((i) => i >= 0);
    if (!mergeSteps(tp, steps)) return;
    // Preuve (audit S1) : topologie du moment où l'étape est atteinte pour la première fois ; l'examinateur y
    // recalcule l'étape (une étape passagère, pluie montée puis redescendue, reste ainsi vérifiable)
    if (nouvelles.length && ctx && ctx.api.serialize) {
      tp.preuves = tp.preuves || [];
      if (tp.preuves.length < PREUVES_MAX) tp.preuves.push({ t: Date.now(), etapes: nouvelles, topo: ctx.api.serialize() });
    }
    save();
  }
  /** Enregistre l'état du TP actuellement chargé (étapes atteintes + topologie). */
  function captureCurrent() {
    if (!exam) return;
    const cur = ctx.api.currentLabId();
    if (!cur || !exam.tps[cur]) return;
    const r = ctx.api.evaluateSteps(cur);
    if (!r) return;
    onProgress(cur, r.steps);
    Object.assign(exam.tps[cur], { topology: r.topology, evaluatedAt: Date.now() });
    save();
  }
  /** Enregistre l'état du dépannage pratique (topologie + journal) s'il est ouvert. */
  function capturePratique() {
    if (!exam || !exam.pratique || !exam.pratique.active) return;
    exam.pratique.topo = ctx.api.serialize();
    exam.pratique.journal = ctx.api.journal();
    save();
  }
  /** Charge le réseau du dépannage dans le simulateur : mode Dépannage, topologie verrouillée. */
  function loadPratique() {
    ctx.api.setLocked(false);
    ctx.api.load(exam.pratique.topo);
    ctx.api.setMode('diag');
    ctx.api.journalSet(exam.pratique.journal);
    ctx.api.setLocked(true);
  }
  function openPratique() {
    if (!exam || !exam.pratique) return;
    captureCurrent();
    loadPratique();
    const first = !exam.pratique.opened;
    exam.pratique.active = true;
    exam.pratique.opened = true;
    save();
    ctx.api.closeModals();
    ctx.api.log(first ? '🚨 Examen pratique : le réseau présente des pannes. Mesurez, localisez, puis intervenez ou corrigez les réglages (topologie verrouillée).' : 'Examen pratique : dépannage repris.', first ? 'error' : 'info');
  }
  function leavePratique() {
    if (!exam || !exam.pratique || !exam.pratique.active) return;
    capturePratique();
    exam.pratique.active = false;
    ctx.api.setLocked(false);
    save();
  }
  function openTp(id) {
    leavePratique();
    captureCurrent();
    const saved = exam.tps[id] && exam.tps[id].topology;
    ctx.api.startLab(id);
    if (ctx.api.currentLabId() !== id) return; // chargement annulé par l'apprenant
    if (saved) ctx.api.load(saved);
    exam.tps[id].evaluatedAt = exam.tps[id].evaluatedAt || Date.now();
    save();
    ctx.api.log(`Examen : TP ${(labById(id) || {}).num || id} ouvert${saved ? ' (travail précédent restauré)' : ''}.`, 'info');
  }

  function renderExam() {
    const s = exam.sujet;
    const idx = exoIndex();
    const h = [html`<div class="lab-header"><div><div class="small-muted">Examen en cours · ${(exam.student.prenom)} ${(exam.student.nom)} · ${(exam.student.classe)} · commencé à ${hhmm(exam.startedAt)}</div><h3>${(s.title)}</h3></div><div class="exam-timer">⏱ <span class="exam-clock">—</span></div></div>
      <div class="note">Les corrections, indices et vérifications automatiques sont masqués. Vos réponses sont enregistrées automatiquement sur ce poste (même en cas de rechargement de la page). Pour terminer : <b>Rendre ma copie</b> (barre supérieure ou <kbd>Ctrl</kbd>+<kbd>S</kbd>).</div>${s.nominatif ? html`<div class="small-muted">Sujet nominatif : ${(s.nominatif.nom)} ${(s.nominatif.prenom)}</div>` : ''}${s.consignes ? consignesHtml(s) : ''}`];
    if (s.exercises.length) {
      h.push(html`<h4>Exercices</h4>`);
      s.exercises.forEach((it, n) => {
        const d = idx[it.id];
        if (!d) {
          h.push(html`<div class="exo-card"><b>Exercice ${it.id} introuvable dans cette version du simulateur.</b></div>`);
          return;
        }
        const vals = exam.exercises[it.id] || [];
        const tot = it.points.reduce((a, b) => a + b, 0);
        h.push(html`<div class="exo-card"><div class="exo-head"><span class="exo-num">Ex. ${n + 1}</span><b>${(d.exo.title)}</b><span class="small-muted">${fmt(tot, tot % 1 ? 1 : 0)} pt${tot > 1 ? 's' : ''}</span></div>
          <div class="doc exo-statement">${brut(d.exo.statement)}</div>
          <div class="exo-fields">${d.exo.fields
            .map((fd, i) => html`<label class="exo-field"><span>${(fd.label)}</span><input type="text" inputmode="decimal" data-exo="${it.id}" data-i="${i}" value="${(vals[i] !== undefined ? vals[i] : '')}" autocomplete="off"><em>${(fd.unit)}</em></label>`)
            }</div></div>`);
      });
    }
    if (s.tps.length) {
      h.push(html`<h4>Travaux pratiques</h4>`);
      for (const t of s.tps) {
        const lab = labById(t.id);
        if (!lab) continue;
        const st = exam.tps[t.id];
        const cur = ctx.api.currentLabId() === t.id;
        const auto = t.steps.reduce((a, b) => a + b, 0);
        const qs = lab.steps.map((stp, i) => ({ stp, i, pts: t.questions[i] || 0 })).filter((q) => q.stp.question && q.pts > 0);
        h.push(html`<div class="exo-card"><div class="exo-head"><span class="exo-num">${(lab.num)}</span><b>${(lab.title)}</b><span class="small-muted">${cur ? '● ouvert dans le simulateur' : st.evaluatedAt ? 'travail enregistré à ' + hhmm(st.evaluatedAt) : 'pas encore commencé'}</span></div>
          <p class="small-muted">${(lab.subtitle || '')} — réalisation dans le simulateur : ${fmt(auto, auto % 1 ? 1 : 0)} pt(s) ; chaque étape est acquise dès que son objectif est atteint.</p>
          <div class="btn-row"><button class="btn btn-xs btn-accent" data-opentp="${t.id}">${cur ? '↺ Revenir au simulateur' : st.topology ? '▶ Reprendre ce TP' : '▶ Ouvrir ce TP dans le simulateur'}</button></div>
          ${qs
            .map(
              (q) =>
                html`<div class="exam-q"><div class="question">❓ <b>Étape ${q.i + 1} — ${(q.stp.title)}</b> (${fmt(q.pts, q.pts % 1 ? 1 : 0)} pt${q.pts > 1 ? 's' : ''})<br>${brut(q.stp.question)}</div><textarea rows="4" data-tpq="${t.id}" data-i="${q.i}" placeholder="Votre réponse…">${(st.questions[q.i] || '')}</textarea></div>`
            )
            }</div>`);
      }
    }
    if (s.pratique && exam.pratique) {
      const p = exam.pratique;
      const j = (p.active ? ctx.api.journal() : p.journal) || [];
      const nm = j.filter((x) => x.kind === 'mesure' || x.kind === 'ping').length;
      const ni = j.filter((x) => x.kind === 'intervention').length;
      const tot = pratiqueMax(s.pratique);
      h.push(html`<h4>Dépannage pratique</h4><div class="exo-card"><div class="exo-head"><span class="exo-num">Dépannage</span><b>${(s.pratique.title || 'Réseau à dépanner')}</b><span class="small-muted">${p.active ? '● ouvert dans le simulateur' : p.opened ? 'commencé' : 'non commencé'} · ${fmt(tot, tot % 1 ? 1 : 0)} pts</span></div>
        <p class="small-muted">Le réseau du sujet présente des <b>pannes cachées</b>. En mode <b>Dépannage</b> : mesurez (bilans, voyants, ping), localisez, puis intervenez (inspecteur) ou corrigez les réglages. La topologie est verrouillée. Notation : pannes réparées, services rétablis, méthode (une mesure avant chaque intervention) ; chaque intervention inutile retire des points.</p>
        <p class="small-muted">Votre journal : ${nm} mesure(s), ${ni} intervention(s).</p>
        <div class="btn-row"><button class="btn btn-xs btn-accent" id="ex-pratique">${p.active ? '↺ Revenir au réseau' : p.opened ? '▶ Reprendre le dépannage' : '▶ Commencer le dépannage'}</button></div></div>`);
    }
    h.push(html`<div class="btn-row exam-submit"><button class="btn" id="ex-capture">💾 Enregistrer le TP en cours</button><button class="btn btn-danger" id="ex-submit">📤 Rendre ma copie</button></div>`);
    poser(ctx.detail, joindre(h));
    tick();
    ctx.detail.querySelectorAll('input[data-exo]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const id = inp.dataset.exo;
        exam.exercises[id] = exam.exercises[id] || [];
        exam.exercises[id][Number(inp.dataset.i)] = inp.value;
        save();
      })
    );
    ctx.detail.querySelectorAll('textarea[data-tpq]').forEach((ta) =>
      ta.addEventListener('input', () => {
        exam.tps[ta.dataset.tpq].questions[Number(ta.dataset.i)] = ta.value;
        save();
      })
    );
    ctx.detail.querySelectorAll('[data-opentp]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.opentp;
        if (ctx.api.currentLabId() === id) return ctx.api.closeModals();
        openTp(id);
      })
    );
    const bp = ctx.detail.querySelector('#ex-pratique');
    if (bp)
      bp.addEventListener('click', () => {
        if (exam.pratique.active) return ctx.api.closeModals();
        openPratique();
      });
    ctx.detail.querySelector('#ex-capture').addEventListener('click', () => {
      captureCurrent();
      ctx.api.toast(ctx.api.currentLabId() && exam.tps[ctx.api.currentLabId()] ? 'TP enregistré.' : 'Aucun TP de l’examen n’est ouvert.', 'info');
      renderExam();
    });
    ctx.detail.querySelector('#ex-submit').addEventListener('click', () => {
      const empty = exam.sujet.exercises.filter((it) => !(exam.exercises[it.id] || []).some((v) => String(v || '').trim())).length;
      const warn = empty ? `\n\nAttention : ${empty} exercice(s) sans réponse.` : '';
      if (root.confirm(`Rendre définitivement votre copie ?${warn}\n\nVous ne pourrez plus la modifier.`)) submit(false);
    });
  }

  function submit(auto) {
    if (!exam) return;
    captureCurrent();
    let pratique;
    if (exam.pratique) {
      capturePratique();
      loadPratique();
      const result = { faults: ctx.api.faultStatus(exam.pratique.faults || []), flows: ctx.api.flowStatus() };
      if (ctx.api.recetteRows && (ctx.api.recetteOn() || ctx.api.recetteRows().some((r) => r.mesure !== null))) result.recette = ctx.api.recetteRows();
      pratique = { data: enc({ topo: exam.pratique.topo, journal: exam.pratique.journal, result }) };
      ctx.api.setLocked(false);
    }
    const copie = {
      format: COPIE_FORMAT,
      version: 1,
      sujet: exam.sujet,
      student: exam.student,
      startedAt: exam.startedAt,
      submittedAt: Date.now(),
      autoSubmitted: !!auto,
      exercises: exam.exercises,
      tps: exam.tps,
    };
    if (pratique) copie.pratique = pratique;
    lastCopie = copie;
    const name = `copie-${slug(exam.student.nom)}-${slug(exam.student.prenom)}.json`;
    download(name, JSON.stringify(copie, null, 1));
    ctx.api.log(`📤 Copie rendue${auto ? ' automatiquement (temps écoulé)' : ''} : ${name}.`, 'ok');
    exam = null;
    lsDel(LS_EXAM);
    stopTimer();
    removeBanner();
    ctx.api.setExamActive(false);
    view = 'done';
    if (ctx) render(ctx);
  }
  function renderDone() {
    const c = lastCopie;
    const name = `copie-${slug(c.student.nom)}-${slug(c.student.prenom)}.json`;
    poser(ctx.detail, html`<div class="lab-header"><div><div class="small-muted">Examen terminé</div><h3>Copie rendue ✔</h3></div></div>
      <div class="verdict ok">${(c.student.prenom)} ${(c.student.nom)} (${(c.student.classe)}) — « ${(c.sujet.title)} » — rendue à ${hhmm(c.submittedAt)}${c.autoSubmitted ? ' (temps écoulé)' : ''}.</div>
      <p>Le fichier <code>${(name)}</code> a été téléchargé (dossier « Téléchargements »). Remettez-le à votre professeur selon ses consignes : dépôt dans le dossier des copies de la classe, clé USB…</p>
      <div class="btn-row">${root.showSaveFilePicker ? html`<button class="btn btn-accent" id="ex-depot" title="Enregistrer la copie dans le dossier indiqué par le professeur (ex. Copies\\classe sur le partage) : il sera proposé la fois suivante">📁 Déposer dans le dossier de la classe…</button>` : ''}<button class="btn" id="ex-redl">⬇ Télécharger à nouveau ma copie</button></div>
      <div id="ex-depot-msg"></div>`);
    ctx.detail.querySelector('#ex-redl').addEventListener('click', () => download(name, JSON.stringify(c, null, 1)));
    const dep = ctx.detail.querySelector('#ex-depot');
    if (dep)
      dep.addEventListener('click', async () => {
        const msg = ctx.detail.querySelector('#ex-depot-msg');
        try {
          const h = await root.showSaveFilePicker({ id: 'mbv-copies', suggestedName: name, types: [{ description: 'Copie d’examen', accept: { 'application/json': ['.json'] } }] });
          const w = await h.createWritable();
          await w.write(JSON.stringify(c, null, 1));
          await w.close();
          poser(msg, html`<div class="verdict ok">Copie déposée (${(h.name)}). Le dossier sera proposé la prochaine fois.</div>`);
          ctx.api.log('📤 Copie déposée dans le dossier choisi : ' + h.name, 'ok');
        } catch (e) {
          if (!e || e.name !== 'AbortError') poser(msg, html`<div class="verdict err">Dépôt impossible dans ce dossier (droits ?) : remettez le fichier téléchargé à votre professeur.</div>`);
        }
      });
  }

  /* Création des sujets, sujets individuels et correction des copies : ui/enseignant/examinateur.js (EX ci-dessous). */

  /* ------------------------------------------------------------------
   * Reprise d'un examen interrompu (rechargement de la page)
   * ------------------------------------------------------------------ */
  function resume() {
    const st = lsGet(LS_EXAM, null);
    if (!st || !st.sujet || !MBV.App) return;
    exam = st;
    ctx = ctx || { nav: document.getElementById('labs-list'), detail: document.getElementById('labs-detail'), api: MBV.App };
    ctx.api.setExamActive(true, { docAllowed: exam.sujet.docAllowed });
    if (exam.pratique && exam.pratique.active) loadPratique();
    ctx.api.log(`🎓 Examen « ${exam.sujet.title} » repris (${exam.student.prenom} ${exam.student.nom}).`, 'warn');
    if (remaining() <= 0) {
      submit(true);
      return;
    }
    startTimer();
  }
  root.addEventListener('load', () => setTimeout(resume, 50));

  /** Accès au contexte de la fenêtre (variable réaffectée par render et par les tests). */
  const lireCtx = () => ctx;
  const poserCtx = (v) => {
    ctx = v;
  };
  /** Version enseignant : espace examinateur (ui/enseignant/examinateur.js) ; null dans les paquets élève et examen. */
  const EX = MBV.Edition.enseignant('examinateur', { fmt, html, brut, joindre, poser, LS_GRADES, SUJET_FORMAT, COPIE_FORMAT, CORRIGE_FORMAT, LS_SERIES, lireCtx, poserCtx, grading, lsGet, lsSet, download, enc, dec, PREUVES_MAX, PRATIQUE_BAREME, pratiqueMax, slug, parseNum, hhmm, dateFr, round05, readFile, exoIndex, labsList, labById, hasExerciseAnswers });

  MBV.Exam = Object.assign({
    render,
    onProgress,
    openJson,
    submitAsk,
    active: () => !!exam,
    /* accès pour les tests et l'intégration */
    _state: () => ({ exam, view, teacherOk, grading }),
  }, EX ? EX.essais : {}); // accès des tests à la correction : version enseignant seulement
})(typeof window !== 'undefined' ? window : globalThis);
