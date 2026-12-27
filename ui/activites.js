/* =====================================================================
 * ui/activites.js — activités : tutoriels, TP, exercices, fiches imprimables
 * MicroWave, BLR & VSAT Lab
 *
 * Bibliothèque des activités (consignes, étapes, questions ; corrigés entre marqueurs), fiches élèves
 * imprimables (jamais de corrigé).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.activites = function (ctx) {
  const { enseignant, tard, S, $, $$, html, brut, poser, esc, closeModals, loadTopology, lockedMsg, log, openDialog, openModal, pushHistory, randomFaults, setMode, stat, TEACHER, toast, U } = ctx;
  const lireAPI = () => tard.API; // liaison tardive (objet) : app.js
  function labsList() {
    return MBV.Labs && Array.isArray(MBV.Labs.list) ? MBV.Labs.list : [];
  }
  function tutoList() {
    return MBV.Tutorials && Array.isArray(MBV.Tutorials.list) ? MBV.Tutorials.list : [];
  }
  const ACT_TABS = [
    { id: 'tuto', label: 'Tutoriels', list: tutoList },
    { id: 'tp', label: 'Travaux pratiques', list: labsList },
    { id: 'ex', label: 'Exemples', list: () => (MBV.Labs && Array.isArray(MBV.Labs.examples) && !S.examActive ? MBV.Labs.examples : []) },
    {
      id: 'exo',
      label: 'Exercices corrigés',
      list: () => (MBV.Exercises && Array.isArray(MBV.Exercises.series) && typeof MBV.Exercises.render === 'function' && !S.examActive ? MBV.Exercises.series : []),
    },
    { id: 'exam', label: 'Examen', list: () => (MBV.Exam && typeof MBV.Exam.render === 'function' ? [MBV.Exam] : []), noCount: true },
  ];
  /** Retrouve une activité (tutoriel ou TP) par son identifiant. */
  function findActivity(id) {
    return tutoList().find((t) => t.id === id) || labsList().find((l) => l.id === id) || null;
  }
  function isTutorial(act) {
    return !!act && tutoList().includes(act);
  }

  /** Ouvre la fenêtre « Activités » sur un onglet et une activité. */
  function openLabs(id, tab) {
    if (!tab) tab = id && tutoList().some((t) => t.id === id) ? 'tuto' : id && labsList().some((l) => l.id === id) ? 'tp' : S.actTab || 'tp';
    const tabs = ACT_TABS.filter((t) => t.list().length);
    if (!tabs.some((t) => t.id === tab)) tab = tabs.length ? tabs[0].id : 'tp';
    if (tab !== 'exam') S.actTab = tab;
    $('#labs-title').textContent = tab === 'exam' ? 'Examen' : 'Activités pédagogiques';
    const nav = $('#labs-list');
    const det = $('#labs-detail');
    const tabsHtml = html`<div class="act-tabs">${tabs
      .filter((t) => t.id !== 'exam')
      .map((t) => html`<button class="act-tab ${t.id === tab ? 'active' : ''}" data-acttab="${t.id}">${(t.label)} ${t.noCount ? (S.examActive && t.id === 'exam' ? html`<span class="act-count exam-live">en cours</span>` : '') : html`<span class="act-count">${t.list().length}</span>`}</button>`)
      }</div>`;
    if (!tabs.length) {
      poser(nav, '');
      poser(det, html`<p>Aucune activité disponible : les fichiers <code>tutorials.js</code> et <code>labs.js</code> ne sont pas chargés.</p>`);
      openModal('modal-labs');
      return;
    }
    if (tab === 'exam' && MBV.Exam) {
      poser(nav, html`<div id="exam-nav"></div>`);
      MBV.Exam.render({ nav: $('#exam-nav'), detail: det, api: lireAPI() });
      openModal('modal-labs');
      return;
    }
    if (tab === 'exo' && MBV.Exercises && typeof MBV.Exercises.render === 'function') {
      poser(nav, [
      tabsHtml,
      html`<div id="exo-nav"></div>`,
    ]);
      bindActTabs(nav);
      MBV.Exercises.render({ nav: $('#exo-nav'), detail: det, id, api: lireAPI() });
      openModal('modal-labs');
      return;
    }
    const list = ACT_TABS.find((t) => t.id === tab).list();
    const cur = list.find((l) => l.id === id) || list[0];
    poser(nav, [
      tabsHtml,
      list
        .map((l) => html`<button class="nav-item ${l.id === cur.id ? 'active' : ''}" data-lab="${(l.id)}"><span class="nav-num">${(l.num)}</span>${(l.title)}<small>${(l.subtitle || '')}</small></button>`)
        ,
    ]);
    if (tab === 'tp') nav.insertAdjacentHTML('beforeend', html`<button class="btn btn-xs" id="lab-sheets-all" style="margin-top:8px;width:100%" title="Une fiche apprenant par TP, chacune sur une nouvelle page">📄 Imprimer toutes les fiches apprenants</button>`);
    bindActTabs(nav);
    $$('[data-lab]', nav).forEach((b) => b.addEventListener('click', () => openLabs(b.dataset.lab, tab)));
    if ($('#lab-sheets-all')) $('#lab-sheets-all').addEventListener('click', () => printStudentSheets(labsList()));
    if (tab === 'ex') {
      poser(det, html`<div class="lab-header"><div><div class="small-muted">Exemple ${(cur.num)} · réseau prêt à explorer, sans consignes</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="ex-load">Charger l’exemple</button></div></div>
        <p class="small-muted">${(cur.subtitle || '')}</p><div class="doc">${brut(cur.desc || '')}</div>
        <div class="tip">L’exemple remplace la topologie du canevas : sauvegardez d’abord votre travail. Vous pouvez ensuite le modifier librement et l’enregistrer sous un autre nom.</div>`);
      $('#ex-load').addEventListener('click', () => startExample(cur.id));
      openModal('modal-labs');
      return;
    }
    if (tab === 'tuto') {
      poser(det, html`<div class="lab-header"><div><div class="small-muted">Tutoriel ${(cur.num)} · durée ${(cur.duration || '15 min')} · ${cur.steps.length} étapes</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="lab-start">▶ Démarrer le tutoriel</button></div></div>
        ${cur.context ? html`<div class="doc">${brut(cur.context)}</div>` : ''}
        ${cur.objectives ? html`<h4>Vous allez apprendre à</h4><ul>${cur.objectives.map((o) => html`<li>${(o)}</li>`)}</ul>` : ''}
        <h4>Étapes</h4><ol class="lab-steps">${cur.steps.map((st) => html`<li><b>${(st.title)}</b><div class="doc" style="font-size:13px">${brut(st.html || '')}</div></li>`)}</ol>
        <div class="tip">Chaque geste est vérifié automatiquement dans le panneau de consignes : le bouton « Étape suivante » s’illumine quand l’étape est réussie.</div>`);
      $('#lab-start').addEventListener('click', () => startLab(cur.id));
      openModal('modal-labs');
      return;
    }
    let solBtn = '';
    if (codeEnseignant) solBtn = codeEnseignant.boutonCorrection(cur);
    poser(det, html`<div class="lab-header"><div><div class="small-muted">${(cur.num)} · durée ${(cur.duration || '2 h')} · niveau ${(cur.level || 'Bac Pro')}</div><h3>${(cur.title)}</h3><div class="lab-tags">${(cur.tags || []).map((t) => html`<span class="tag ${t}">${(t.toUpperCase())}</span>`)}</div></div><div class="btn-row" style="margin:0"><button class="btn btn-accent" id="lab-start">Charger la topologie du TP</button>${solBtn}${hasAnswerKeys() ? html`<button class="btn ${S.teacher ? 'btn-teacher-on' : ''}" id="lab-teacher" title="Afficher / masquer le corrigé (réservé à l’enseignant)">${S.teacher ? '🔓 Masquer le corrigé' : '🔒 Corrigé enseignant'}</button>` : ''}<button class="btn" id="lab-sheet" title="Fiche à distribuer aux apprenants : en-tête nominatif, relevés de mesures, questions avec lignes de réponse (jamais de corrigé)">📄 Fiche apprenant</button><button class="btn" id="lab-print" title="Imprimer cette page${S.teacher ? ' avec le corrigé' : ''}">🖨 Imprimer</button></div></div>
      ${S.teacher ? html`<div class="teacher-banner">Mode enseignant : le corrigé est affiché sous chaque question. Pensez à le masquer avant de laisser le poste aux apprenants.</div>` : ''}
      ${cur.context ? html`<h4>Contexte</h4><div class="doc">${brut(cur.context)}</div>` : ''}
      ${cur.objectives ? html`<h4>Objectifs</h4><ul>${cur.objectives.map((o) => html`<li>${(o)}</li>`)}</ul>` : ''}
      <h4>Déroulement pas à pas</h4><ol class="lab-steps">${cur.steps.map((st) => html`<li><b>${(st.title)}</b><div class="doc" style="font-size:13px">${brut(st.html || '')}</div>${st.question ? html`<div class="question">❓ ${brut(st.question)}</div>` : ''}${S.teacher && st.answer ? html`<div class="answer"><div class="answer-title">✔ Corrigé</div>${brut(st.answer)}</div>` : ''}</li>`)}</ol>
      ${cur.conclusion ? html`<h4>Synthèse</h4><div class="doc">${brut(cur.conclusion)}</div>` : ''}
      ${S.teacher && cur.answerKey ? html`<h4>Corrigé — fiche de synthèse attendue</h4><div class="answer">${brut(cur.answerKey)}</div>` : ''}`);
    $('#lab-start').addEventListener('click', () => startLab(cur.id));
    if (codeEnseignant) codeEnseignant.brancherFiche(cur, startLab);
    $('#lab-print').addEventListener('click', () => window.print());
    $('#lab-sheet').addEventListener('click', () => printStudentSheets([cur]));
    openModal('modal-labs');
  }
  /* --- Fiches élèves imprimables (jamais de corrigé) --- */
  function sheetLines(n) {
    let h = '';
    for (let i = 0; i < n; i++) h += '<span></span>';
    return `<div class="sh-lines">${h}</div>`;
  }
  function studentSheetHtml(lab) {
    const rel = (lab.releves || [])
      .map((r) => `<tr><td>${esc(r[0])}</td><td class="sh-val"></td><td class="sh-unit">${esc(r[1] || '')}</td></tr>`)
      .join('');
    const steps = lab.steps
      .map(
        (st) =>
          `<li><h3>${esc(st.title)}</h3><div class="sh-text">${st.html || ''}</div>${st.question ? `<div class="sh-q"><b>Question.</b> ${st.question}</div>${sheetLines(4)}` : ''}</li>`
      )
      .join('');
    return `<section class="sheet">
      <header class="sh-head"><span>MicroWave, BLR &amp; VSAT Lab — Fiche apprenant</span><span>${esc(lab.num)} · ${esc(lab.duration || '2 h')}</span></header>
      <h1>${esc(lab.num)} — ${esc(lab.title)}</h1>
      ${lab.subtitle ? `<p class="sh-sub">${esc(lab.subtitle)}</p>` : ''}
      <table class="sh-id"><tr><td>Nom :</td><td></td><td>Prénom :</td><td></td></tr><tr><td>Classe :</td><td></td><td>Date :</td><td></td></tr><tr><td>Fichier sauvegardé :</td><td></td><td>Note :</td><td class="sh-note">/ 20</td></tr></table>
      ${lab.context ? `<h2>Contexte</h2><div class="sh-text">${lab.context}</div>` : ''}
      ${lab.objectives ? `<h2>Objectifs</h2><ul>${lab.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
      ${rel ? `<h2>Relevés de mesures</h2><p class="sh-hint">Complétez ce tableau au fur et à mesure du TP (valeurs lues dans l’inspecteur du simulateur).</p><table class="sh-rel"><thead><tr><th>Grandeur</th><th>Valeur mesurée</th><th>Unité</th></tr></thead><tbody>${rel}</tbody></table>` : ''}
      <h2>Travail demandé</h2><ol class="sh-steps">${steps}</ol>
      <h2>Synthèse</h2><p class="sh-hint">Rédigez en quelques lignes ce que vous retenez de ce TP.</p>${sheetLines(6)}
    </section>`;
  }
  /** Imprime une ou plusieurs fiches élèves (une par page), puis restaure l'affichage. */
  function printStudentSheets(labs) {
    if (!labs || !labs.length) return;
    let area = document.getElementById('print-sheets');
    if (!area) {
      area = document.createElement('div');
      area.id = 'print-sheets';
      document.body.appendChild(area);
    }
    poser(area, brut(labs.map(studentSheetHtml).join('')));
    document.body.classList.add('printing-sheets');
    const done = () => {
      document.body.classList.remove('printing-sheets');
      poser(area, '');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    stat('printSheet');
    log(`Fiche${labs.length > 1 ? 's' : ''} apprenant prête${labs.length > 1 ? 's' : ''} à imprimer (${labs.map((l) => l.num).join(', ')}).`, 'info');
    window.print();
  }

  /** Vrai si des corrigés enseignant sont présents (absents dans la version élève). */
  function hasAnswerKeys() {
    return TEACHER && labsList().some((l) => l.answerKey || (l.steps || []).some((st) => st.answer));
  }
  function bindActTabs(nav) {
    $$('[data-acttab]', nav).forEach((b) => b.addEventListener('click', () => openLabs(undefined, b.dataset.acttab)));
  }
  /** Code enseignant, corrigés affichés, réglage du code : ui/enseignant/code.js ; null dans les paquets élève et examen. */
  const codeEnseignant = enseignant('code', { $, html, S, evaluateLab, hasAnswerKeys, log, openDialog, openLabs, toast });

  function startLab(id, opts = {}) {
    if (lockedMsg()) return;
    const lab = findActivity(id);
    if (!lab) return;
    const tuto = isTutorial(lab);
    const sol = !!opts.solution && typeof lab.solution === 'function';
    const what = tuto ? `le tutoriel ${lab.num}` : sol ? `la correction du ${lab.num}` : `la topologie du ${lab.num}`;
    if (S.topo.nodes.length && !confirm(`Démarrer ${what} ? La topologie actuelle sera remplacée (pensez à la sauvegarder).`)) return;
    S.stats = {};
    S.lastPing = null;
    pushHistory();
    let topo = typeof lab.build === 'function' ? lab.build(lireAPI()) : lab.topology;
    if (sol) topo = lab.solution(topo) || topo;
    topo.settings = Object.assign({ title: `${lab.num} — ${lab.title}${sol ? ' (correction)' : ''}`, labId: lab.id }, topo.settings || {});
    loadTopology(topo);
    if (lab.mode) setMode(lab.mode);
    else setMode('design');
    S.lab = lab;
    S.labStep = 0;
    S.journal = [];
    if (lab.faults && !sol) {
      const done = randomFaults(lab.faults.count || 3, { kinds: lab.faults.kinds || null });
      log(`🚨 Centre de supervision : ${done.length} incident(s) en cours sur le réseau. À vous de les localiser et de les corriger.`, 'error');
    }
    closeModals();
    $('#lab-coach').hidden = false;
    $('#lab-coach').classList.remove('minimized');
    renderCoach();
    log(`▶ ${tuto ? 'Tutoriel ' : ''}${lab.num} démarré : ${lab.title}`, 'ok');
    if (sol) log(`🔑 Topologie de correction du ${lab.num} : ${lab.solutionNote || 'état attendu en fin de TP'}`, 'warn');
  }
  /** Charge un exemple de la bibliothèque (réseau prêt à explorer, sans consignes). */
  function startExample(id) {
    if (lockedMsg()) return;
    const ex = ((MBV.Labs && MBV.Labs.examples) || []).find((e) => e.id === id);
    if (!ex) return;
    if (S.topo.nodes.length && !confirm(`Charger l’exemple « ${ex.title} » ? La topologie actuelle sera remplacée (pensez à la sauvegarder).`)) return;
    pushHistory();
    closeLab();
    const topo = ex.build();
    topo.settings = Object.assign({ title: `Exemple — ${ex.title}` }, topo.settings || {}, { labId: null });
    loadTopology(topo);
    setMode(ex.mode || 'design');
    S.journal = [];
    closeModals();
    log(`📂 Exemple chargé : ${ex.title}.`, 'ok');
    stat('example_' + ex.id);
  }
  function closeLab() {
    S.lab = null;
    $('#lab-coach').hidden = true;
  }
  function renderCoach() {
    const lab = S.lab;
    if (!lab) return;
    const step = lab.steps[S.labStep];
    $('#coach-badge').textContent = lab.num;
    $('#coach-title').textContent = lab.title;
    $('#coach-progress').textContent = `Étape ${S.labStep + 1} / ${lab.steps.length}`;
    $('#coach-prev').disabled = S.labStep === 0;
    $('#coach-next').textContent = S.labStep === lab.steps.length - 1 ? 'Terminer ✔' : 'Étape suivante ▶';
    const h = [html`<h4>${step.title}</h4>${brut(step.html || '')}`];
    if (step.question) h.push(html`<div class="question">❓ ${brut(step.question)}</div>`);
    if (S.teacher && step.answer) h.push(html`<div class="answer"><div class="answer-title">✔ Corrigé (enseignant)</div>${brut(step.answer)}</div>`);
    if (S.examActive) {
      $('#coach-next').classList.remove('ready');
      h.push(html`<div class="check ko">Examen en cours : la vérification automatique est masquée. Vos résultats seront évalués à la remise de la copie.</div>`);
    } else if (typeof step.check === 'function') {
      let res;
      try {
        res = step.check(lireAPI());
      } catch (err) {
        res = { ok: false, msg: 'Vérification impossible : ' + err.message };
      }
      if (typeof res === 'boolean') res = { ok: res, msg: res ? 'Objectif atteint.' : 'Objectif non atteint pour le moment.' };
      h.push(html`<div class="check ${res.ok ? 'ok' : 'ko'}">${res.ok ? '✔' : '…'} ${res.msg || ''}</div>`);
      $('#coach-next').classList.toggle('ready', !!res.ok);
    } else $('#coach-next').classList.remove('ready');
    poser($('#coach-body'), h);
  }
  function evaluateLab() {
    // Examen : les étapes atteintes sont enregistrées en silence (acquises définitivement)
    if (S.examActive && S.lab && MBV.Exam && typeof MBV.Exam.onProgress === 'function') {
      const r = lireAPI().evaluateSteps(S.lab.id, { topology: false });
      if (r) MBV.Exam.onProgress(S.lab.id, r.steps);
    }
    if (S.lab && !$('#lab-coach').hidden) renderCoach();
  }
  function initCoach() {
    $('#coach-prev').addEventListener('click', () => {
      if (S.labStep > 0) S.labStep--;
      renderCoach();
    });
    $('#coach-next').addEventListener('click', () => {
      if (!S.lab) return;
      if (S.labStep < S.lab.steps.length - 1) {
        S.labStep++;
        const st = S.lab.steps[S.labStep];
        if (st.onEnter) {
          try {
            st.onEnter(lireAPI());
          } catch (err) {
            console.error(err);
          }
        }
        renderCoach();
      } else {
        if (isTutorial(S.lab)) {
          log(`✔ Tutoriel ${S.lab.num} terminé : ${S.lab.title}.`, 'ok');
          toast(`Tutoriel ${S.lab.num} terminé : bravo !`, 'ok');
        } else {
          log(`✔ ${S.lab.num} terminé. Pensez à sauvegarder votre topologie et à répondre aux questions dans votre compte rendu.`, 'ok');
          toast('TP terminé : bravo !', 'ok');
        }
        closeLab();
      }
    });
    $('#coach-close').addEventListener('click', closeLab);
    $('#coach-min').addEventListener('click', () => $('#lab-coach').classList.toggle('minimized'));
    // Déplacement du panneau
    const head = $('.coach-head');
    let d = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = $('#lab-coach').getBoundingClientRect();
      d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      head.setPointerCapture(e.pointerId);
      head.classList.add('dragging');
    });
    head.addEventListener('pointermove', (e) => {
      if (!d) return;
      const c = $('#lab-coach');
      c.style.left = U.clamp(e.clientX - d.dx, 0, window.innerWidth - 120) + 'px';
      c.style.top = U.clamp(e.clientY - d.dy, 0, window.innerHeight - 60) + 'px';
    });
    head.addEventListener('pointerup', () => {
      d = null;
      head.classList.remove('dragging');
    });
  }

  return { labsList, findActivity, isTutorial, openLabs, studentSheetHtml, printStudentSheets, hasAnswerKeys, startLab, startExample, closeLab, renderCoach, evaluateLab, initCoach, codeEnseignant };
  };
})(window);
