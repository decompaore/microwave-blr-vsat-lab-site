/* =====================================================================
 * ui/revisions.js — révisions du projet et signature des visas (phase 6)
 * MicroWave, BLR & VSAT Lab
 *
 * Indices figés (projet tel que conçu, résultats), visas et circuit de validation, empreintes, comparaison,
 * restauration, export ; vérification des signatures dans toutes les versions ; clé du poste et signature
 * des visas : version enseignant seulement (entre marqueurs).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.revisions = function (ctx) {
  const { S, $, $$, html, joindre, poser, fmt, changer, loadTopology, lockedMsg, log, nomFichierProjet, openDialog, openVerifier, PROJET, pushHistory, revDate, serialize, sigSubtle, stat, enseignant, telechargerTexte, toast } = ctx;
  const revisions = () => (Array.isArray(S.topo.revisions) ? S.topo.revisions : []);
  const lsTexte = (k) => {
    try {
      return localStorage.getItem(k) || '';
    } catch (e) {
      return '';
    }
  };
  const revStatutTxt = (r) => {
    const st = PROJET.statutRevision(r);
    return html`<span class="rev-statut rev-${st || 'aucun'}">${PROJET.STATUT_LIBELLE[st]}</span>`;
  };
  /* --- Signature électronique des visas (phase 6, étape 4) : vérification dans toutes les versions --- */
  const SIG_ETAT = new WeakMap(); // visa → 'valide' | 'invalide'
  /** Vérifie les signatures des visas du projet (mémorisées par visa) ; rend les visas dont la signature est invalide. */
  async function verifierSignatures() {
    const sub = sigSubtle();
    const invalides = [];
    if (!sub) return invalides;
    for (const r of revisions())
      for (let i = 0; i < (r.visas || []).length; i++) {
        const v = r.visas[i];
        if (!v.signature) continue;
        if (!SIG_ETAT.has(v)) SIG_ETAT.set(v, await PROJET.verifierVisa(r, i, sub));
        if (SIG_ETAT.get(v) === 'invalide') invalides.push({ r, v });
      }
    return invalides;
  }
  const cleTxt = (id) => PROJET.empreinteTxt(id, true);
  /** Signature d'un visa, lisible. */
  function sigTxt(v) {
    if (!v.signature) return html`<small class="small-muted">non signé</small>`;
    const e = SIG_ETAT.get(v);
    if (e === 'valide') return html`<span class="t-ok">✔ signé</span><br><small>clé ${(cleTxt(v.signature.id))}</small>`;
    if (e === 'invalide') return html`<span class="t-err">✗ signature invalide</span>`;
    return html`<small class="small-muted">vérification…</small>`;
  }
  /** Après vérification des signatures : liste et détail de la fenêtre des révisions redessinés. */
  function revRafraichirSignatures() {
    if (!revisions().some((r) => (r.visas || []).some((v) => v.signature && !SIG_ETAT.has(v)))) return Promise.resolve();
    return verifierSignatures().then(() => {
      if ($('#rev-liste')) revListe();
      const d = $('#rev-detail');
      const r = d && d.dataset.vue === 'resultats' && revisions().find((x) => x.indice === d.dataset.indice);
      if (r) revResultats(r);
    });
  }
  /** Projet chargé : signatures invalides signalées dans le journal. */
  function revSignaturesApresChargement() {
    if (!revisions().some((r) => (r.visas || []).some((v) => v.signature))) return;
    verifierSignatures().then((inv) => {
      for (const { r, v } of inv) log(`Révision ${r.indice} : la signature électronique du visa « ${PROJET.ROLE_LIBELLE[v.role].toLowerCase()} ${v.nom} » est invalide (visa, visas précédents ou contenu modifiés après la signature).`, 'warn');
    });
  }
  /** Version enseignant : clé de signature du poste (créer, signer) ; null ailleurs (ui/enseignant/signature.js). */
  const SIGN = enseignant('signature', { $, html, poser, cleTxt, log, lsTexte, PROJET, revDate, sigSubtle, stat, telechargerTexte, toast });
  /** Empreintes d'une révision (phase 6, étape 3) : contenu scellé (vérifié) et indice visé. */
  function revEmpreinteHtml(r) {
    const ok = PROJET.revisionIntacte(r);
    const etat = ok === true ? html`<span class="t-ok">contenu intact</span>` : ok === false ? html`<span class="t-err">contenu modifié en dehors de l’application : la révision ne fait plus foi</span>` : html`<span class="t-warn">révision sans empreinte</span>`;
    return html`<div class="rev-empreinte small-muted">Empreinte du contenu (SHA-256) : <code>${(PROJET.empreinteTxt(r.empreinte || PROJET.empreinteRevision(r)))}</code> · ${etat}<br>Empreinte de l’indice visé : <code>${(PROJET.empreinteTxt(PROJET.empreinteVisee(r)))}</code></div>`;
  }
  /** Visas d'une révision (circuit de validation, phase 6, étape 2). */
  function revVisasHtml(r) {
    const v = r.visas || [];
    if (!v.length) return html`<p class="small-muted">Aucun visa.</p>`;
    return html`<table class="data-table"><thead><tr><th>Visa</th><th>Nom · fonction</th><th>Date</th><th>Observation</th><th>Signature électronique</th></tr></thead><tbody>${v.map((x) => html`<tr><td>${(PROJET.ROLE_LIBELLE[x.role])}</td><td>${(x.nom)}${x.fonction ? html`<br><small>${(x.fonction)}</small>` : ''}</td><td><small>${(revDate(x.date))}</small></td><td><small>${(x.observation || '')}</small></td><td class="rev-sig">${sigTxt(x)}</td></tr>`)}</tbody></table>`;
  }
  /** Dernière révision et modifications faites depuis (réseau tel que conçu : pannes et coupures n'y figurent jamais). */
  function revEtat() {
    return MBV.Moteur.etatRevisions(serialize());
  }
  let revMinuterie = 0;
  /** Résumé des révisions recalculé après 300 ms sans modification (réglages du projet affichés). */
  function planifierRevResume() {
    clearTimeout(revMinuterie);
    revMinuterie = setTimeout(revResume, 300);
  }
  function revResume() {
    const box = $('#rev-resume');
    if (!box) return;
    const revs = revisions();
    if (!revs.length) return void (box.textContent = 'Aucune révision figée : le projet n’a pas encore d’indice.');
    const e = revEtat();
    const d = e.derniere;
    const n = e.differences.length;
    poser(box, html`Indice <b>${(d.indice)}</b> du ${(revDate(d.date))}${d.auteur ? ' (' + (d.auteur) + ')' : ''}, ${(PROJET.STATUT_LIBELLE[PROJET.statutRevision(d)])} · ${n ? html`<span class="t-warn">${n} modification${n > 1 ? 's' : ''} non figée${n > 1 ? 's' : ''}</span>` : html`<span class="t-ok">aucune modification depuis</span>`}.`);
  }
  /** Valeurs d'une liaison figée, lisibles (une ligne par sens). */
  function revValeursHtml(l) {
    const v = l.valeurs || {};
    const sens = { ab: 'A → B', ba: 'B → A', dl: 'descendant', ul: 'montant', aller: 'aller', retour: 'retour' };
    const lignes = [];
    for (const [k, t] of Object.entries(sens)) {
      const p = [];
      if (v['rsl_' + k] !== undefined) p.push(`RSL ${fmt(v['rsl_' + k], 1)} dBm`);
      if (v['esn0_' + k] !== undefined) p.push(`Es/N0 ${fmt(v['esn0_' + k], 1)} dB`);
      if (v['marge_' + k] !== undefined && v['marge_' + k] !== null) p.push(`marge ${fmt(v['marge_' + k], 1)} dB`);
      if (v['modulation_' + k]) p.push(v['modulation_' + k]);
      if (v['modcod_' + k]) p.push(v['modcod_' + k]);
      if (v['debit_' + k] !== undefined && v['debit_' + k] !== null) p.push(`${fmt(v['debit_' + k], 0)} Mbit/s`);
      if (v['dispo_' + k] !== undefined && v['dispo_' + k] !== null) p.push(`disponibilité ${fmt(v['dispo_' + k], 4)} %`);
      if (p.length) lignes.push(html`<small>${t} :</small> ${joindre(p, ' · ')}`);
    }
    if (v.rtt !== undefined && v.rtt !== null) lignes.push(html`<small>RTT</small> ${fmt(v.rtt, 0)} ms`);
    if (v.cn !== undefined && v.cn !== null) lignes.push(html`<small>C/N</small> ${fmt(v.cn, 1)} dB`);
    return lignes.length ? joindre(lignes, '<br>') : '—';
  }
  const REV_STATUT = { optimal: ['ok', 'optimale'], degraded: ['warn', 'dégradée'], down: ['err', 'coupée'], ok: ['ok', 'assuré'], partial: ['warn', 'partiel'] };
  const revStatut = (st) => {
    const x = REV_STATUT[st] || ['', st || '—'];
    return html`<span class="t-${x[0]}">${x[1]}</span>`;
  };
  function openRevisions() {
    if (S.examActive) return toast('Examen en cours : les révisions du projet ne sont pas disponibles.', 'warn');
    const revs = revisions();
    const e = revEtat();
    const indice = PROJET.indiceSuivant(revs);
    let auteur = (S.topo.settings.projet && S.topo.settings.projet.auteur) || '';
    try {
      auteur = auteur || localStorage.getItem('mbv-auteur') || '';
    } catch (err) {
      /* stockage indisponible */
    }
    const objet = revs.length ? PROJET.texteDifferences(e.differences).join('\n') : 'Première émission.';
    const fonction = lsTexte('mbv-fonction');
    const plein = revs.length >= PROJET.REVISIONS_MAX;
    openDialog(
      'Révisions du projet',
      html`<div class="mnt revisions">
      <p>Une <b>révision</b> fige l’état du projet sous un <b>indice</b> (A, B, C…) : le réseau <b>tel que conçu</b> (pannes simulées réparées, coupures retirées, ciel clair), ses <b>résultats principaux</b>, la version du moteur et les méthodes de calcul, avec la date, l’auteur et l’objet des modifications. Les révisions sont enregistrées <b>dans le fichier du projet</b> et ne changent plus ensuite : elles gardent la trace de ce qui a été remis.</p>
      <div class="calc-group-title">${revs.length ? 'Modifications depuis l’indice ' + e.derniere.indice : 'Nouvelle révision'}</div>
      ${revs.length ? (e.differences.length ? html`<ul class="rev-diff">${PROJET.texteDifferences(e.differences, 15).map((x) => html`<li>${(x)}</li>`)}</ul>` : html`<p class="small-muted">Aucune modification du réseau tel que conçu depuis cette révision.</p>`) : ''}
      ${
        plein
          ? html`<p class="t-warn">Nombre maximal de révisions atteint (${PROJET.REVISIONS_MAX}).</p>`
          : html`<div class="field"><label for="rev-auteur">Auteur</label><input type="text" id="rev-auteur" value="${(auteur)}" maxlength="120"></div>
      <div class="field"><label for="rev-fonction">Fonction</label><input type="text" id="rev-fonction" value="${(fonction)}" maxlength="120" placeholder="ex. ingénieur radio, bureau d’études"></div>
      <div class="field"><label for="rev-objet">Objet des modifications</label><textarea id="rev-objet" rows="4" maxlength="4000">${(objet)}</textarea></div>
      <div id="rev-signer-zone"></div>
      <div class="inline"><button class="btn btn-xs btn-accent" id="rev-figer">Figer l’indice ${(indice)}</button><span class="small-muted" id="rev-msg"></span></div>`
      }
      <div id="sig-cle" class="sig-cle" style="margin-top:10px"></div>
      <div class="calc-group-title" style="margin-top:12px">Révisions du projet (${revs.length})</div>
      <div class="inline" style="margin:4px 0"><button class="btn btn-xs" id="rev-verifier" title="Intégrité, signatures et recalcul de chaque indice de ce projet, ou d’un projet reçu">Vérifier…</button></div>
      <div id="rev-liste"></div>
      <div id="rev-detail" style="margin-top:10px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: revResume }]
    );
    $('#rev-verifier').addEventListener('click', () => openVerifier());
    if ($('#rev-figer')) $('#rev-figer').addEventListener('click', () => figerRevision($('#rev-objet').value, $('#rev-auteur').value, $('#rev-fonction').value));
    revListe();
    if (SIGN) SIGN.afficher();
    revRafraichirSignatures();
  }
  async function figerRevision(objet, auteur, fonction) {
    if (lockedMsg()) return;
    const ob = String(objet || '').trim();
    if (!ob) return void poser($('#rev-msg'), html`<span class="t-err">Indiquez l’objet des modifications.</span>`);
    const revs = revisions();
    if (revs.length && !revEtat().differences.length && !confirm('Aucune modification depuis la dernière révision. Figer quand même un nouvel indice ?')) return;
    const indice = PROJET.indiceSuivant(revs);
    const cle = SIGN && SIGN.coche('#rev-signer-zone') ? await SIGN.cle() : null;
    const rev = MBV.Moteur.figerRevision(serialize(), { indice, objet: ob, auteur: cle ? cle.nom : String(auteur || '').trim(), fonction: cle ? cle.fonction || '' : String(fonction || '').trim() });
    if (cle)
      try {
        await SIGN.signer(rev, cle);
      } catch (e) {
        return void poser($('#rev-msg'), html`<span class="t-err">Signature impossible : ${(e.message)}.</span>`);
      }
    pushHistory();
    S.topo.revisions = revs.concat(rev);
    try {
      if (rev.auteur) localStorage.setItem('mbv-auteur', rev.auteur);
      if (rev.visas[0] && rev.visas[0].fonction) localStorage.setItem('mbv-fonction', rev.visas[0].fonction);
    } catch (e) {
      /* stockage indisponible */
    }
    stat('rev_figer');
    if (cle) stat('rev_signer');
    log(`Révision ${indice} figée (${rev.resultats.liaisons.length} liaison(s) radio, ${rev.resultats.services.length} service(s))${cle ? ', visa « établi par » signé électroniquement' : ''}.`, 'ok');
    openRevisions();
    revResume();
  }
  function revListe() {
    const box = $('#rev-liste');
    if (!box) return;
    const revs = revisions();
    if (!revs.length) return void poser(box, html`<p class="small-muted">Aucune révision figée.</p>`);
    const h = [html`<table class="data-table rev-table"><thead><tr><th>Indice</th><th>Date · auteur</th><th>Statut</th><th>Objet</th><th>Liaisons</th><th></th></tr></thead><tbody>`];
    for (let i = revs.length - 1; i >= 0; i--) {
      const r = revs[i];
      const L = r.resultats.liaisons;
      const nb = (st) => L.filter((l) => l.statut === st).length;
      const etat = [nb('optimal') && `${nb('optimal')} optimale(s)`, nb('degraded') && html`<span class="t-warn">${nb('degraded')} dégradée(s)</span>`, nb('down') && html`<span class="t-err">${nb('down')} coupée(s)</span>`].filter(Boolean);
      const ob = r.objet.split('\n');
      const intacte = PROJET.revisionIntacte(r);
      h.push(html`<tr data-i="${i}"><td><b>${(r.indice)}</b><br><small class="rev-court${intacte === false ? ' t-err' : ''}" title="Empreinte du contenu (SHA-256)${intacte === false ? ' : contenu modifié en dehors de l’application' : ''}">${((r.empreinte || '').slice(0, 8) || '—')}${intacte === false ? ' ✗' : ''}</small></td><td><small>${(revDate(r.date))}${r.auteur ? html`<br>${r.auteur}` : ''}<br>moteur ${(r.moteur || '?')}</small></td><td>${revStatutTxt(r)}</td><td><small>${(ob.slice(0, 3).join(' · '))}${ob.length > 3 ? ` · … (${ob.length - 3} autre(s))` : ''}</small></td><td><small>${L.length}${etat.length ? html` : ${joindre(etat, ', ')}` : ''}</small></td><td class="rev-actions"><button class="btn btn-xs rev-voir">Résultats</button> <button class="btn btn-xs rev-comparer" title="Modifications entre cette révision et le projet actuel">Comparer</button> <button class="btn btn-xs rev-exporter" title="Enregistrer le projet de cette révision (.json)">Exporter</button> <button class="btn btn-xs rev-restaurer" title="Remplacer le projet actuel par celui de cette révision (les révisions sont gardées ; annulable)">Restaurer</button>${PROJET.roleSuivant(r) ? html` <button class="btn btn-xs rev-viser" title="Ajouter le visa suivant du circuit de validation">Viser…</button>` : ''}${i === revs.length - 1 && PROJET.statutRevision(r) !== 'approuve' ? html` <button class="btn btn-xs btn-ghost rev-suppr" title="Supprimer la dernière révision (annulable)" aria-label="Supprimer la dernière révision">✕</button>` : ''}</td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    const de = (b) => revs[Number(b.closest('tr').dataset.i)];
    $$('.rev-voir', box).forEach((b) => b.addEventListener('click', () => revResultats(de(b))));
    $$('.rev-comparer', box).forEach((b) => b.addEventListener('click', () => revComparer(de(b))));
    $$('.rev-exporter', box).forEach((b) => b.addEventListener('click', () => revExporter(de(b))));
    $$('.rev-restaurer', box).forEach((b) => b.addEventListener('click', () => revRestaurer(de(b))));
    $$('.rev-viser', box).forEach((b) => b.addEventListener('click', () => revViser(de(b))));
    $$('.rev-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        if (lockedMsg()) return;
        const r = de(b);
        if (!confirm(`Supprimer la révision ${r.indice} ? (Modifier › Annuler la rétablit.)`)) return;
        pushHistory();
        const reste = revisions().slice(0, -1);
        if (reste.length) S.topo.revisions = reste;
        else delete S.topo.revisions;
        log(`Révision ${r.indice} supprimée.`, 'warn');
        openRevisions();
        revResume();
      })
    );
  }
  function revResultats(r) {
    const box = $('#rev-detail');
    stat('rev_resultats');
    const h = [html`<div class="calc-group-title">Circuit de validation de l’indice ${(r.indice)} : ${revStatutTxt(r)}</div>${revVisasHtml(r)}${revEmpreinteHtml(r)}<div class="calc-group-title">Résultats figés de l’indice ${(r.indice)} (réseau tel que conçu, ciel clair)</div>`];
    h.push(r.resultats.liaisons.length ? html`<table class="data-table"><thead><tr><th>Liaison</th><th>État</th><th>Débit</th><th>Valeurs par sens</th></tr></thead><tbody>${r.resultats.liaisons.map((l) => html`<tr><td>${(l.nom)}${Number.isFinite(l.distanceKm) ? html`<br><small>${fmt(l.distanceKm, 2)} km</small>` : ''}</td><td>${revStatut(l.statut)}</td><td class="num">${l.debitMbps === null ? '—' : fmt(l.debitMbps, 0) + ' Mbit/s'}</td><td>${revValeursHtml(l)}</td></tr>`)}</tbody></table>` : html`<p class="small-muted">Aucune liaison radio.</p>`);
    if (r.resultats.services.length) h.push(html`<table class="data-table" style="margin-top:6px"><thead><tr><th>Service</th><th>État</th><th>Débit écoulé</th><th>RTT</th></tr></thead><tbody>${r.resultats.services.map((f) => html`<tr><td>${(f.nom)}</td><td>${revStatut(f.statut)}</td><td class="num">${f.debitMbps === null ? '—' : fmt(f.debitMbps, 1) + ' Mbit/s'}</td><td class="num">${f.rttMs === null ? '—' : fmt(f.rttMs, 1) + ' ms'}</td></tr>`)}</tbody></table>`);
    h.push(html`<p class="small-muted">Moteur ${(r.moteur || '?')} · ${(Object.entries(r.methodes || {}).slice(0, 4).map(([, v]) => v).join(' ; '))}…</p>`);
    poser(box, h);
    box.dataset.vue = 'resultats';
    box.dataset.indice = r.indice;
  }
  /** Formulaire du visa suivant (établi, vérifié, approuvé) ; une révision approuvée est verrouillée. */
  function revViser(r) {
    if (lockedMsg()) return;
    const role = PROJET.roleSuivant(r);
    if (!role) return;
    const etabli = (r.visas || [])[0];
    poser($('#rev-detail'), html`<div class="calc-group-title">Visa de l’indice ${(r.indice)} : ${(PROJET.ROLE_LIBELLE[role].toLowerCase())}</div>
      ${revVisasHtml(r)}
      <p class="small-muted">${role === 'approuve' ? 'Une fois approuvée, la révision ne peut plus être visée ni supprimée : elle fait foi.' : role === 'verifie' ? `Le vérificateur contrôle les hypothèses et les résultats ; il doit être une autre personne que celle qui a établi la révision${etabli ? ' (' + etabli.nom + ')' : ''}.` : 'Visa de la personne qui a établi la révision.'}</p>
      <div class="field"><label for="rev-v-nom">Nom</label><input type="text" id="rev-v-nom" maxlength="120"></div>
      <div class="field"><label for="rev-v-fonction">Fonction</label><input type="text" id="rev-v-fonction" maxlength="120"></div>
      <div class="field"><label for="rev-v-obs">Observation</label><textarea id="rev-v-obs" rows="2" maxlength="2000" placeholder="facultative : réserves, points à reprendre"></textarea></div>
      <div id="rev-v-signer-zone"></div>
      <div class="inline"><button class="btn btn-xs btn-accent" id="rev-v-ok">${(PROJET.ROLE_LIBELLE[role])} : viser l’indice ${(r.indice)}</button><span class="small-muted" id="rev-v-msg"></span></div>`);
    $('#rev-detail').dataset.vue = 'viser';
    if (SIGN) SIGN.cle().then((c) => SIGN.zone('#rev-v-signer-zone', '#rev-v-nom', '#rev-v-fonction', 'Signer ce visa avec ma clé', c)).catch(() => {});
    $('#rev-v-ok').addEventListener('click', async () => {
      const cle = SIGN && SIGN.coche('#rev-v-signer-zone') ? await SIGN.cle() : null;
      const v = { nom: cle ? cle.nom : $('#rev-v-nom').value, fonction: cle ? cle.fonction : $('#rev-v-fonction').value, observation: $('#rev-v-obs').value, idCle: cle ? cle.id : undefined };
      const essai = JSON.parse(JSON.stringify(r));
      const err = PROJET.viserRevision(essai, v);
      if (err) return void poser($('#rev-v-msg'), html`<span class="t-err">${(err)}</span>`);
      if (cle)
        try {
          await SIGN.signer(essai, cle);
          stat('rev_signer');
        } catch (e) {
          return void poser($('#rev-v-msg'), html`<span class="t-err">Signature impossible : ${(e.message)}.</span>`);
        }
      pushHistory();
      r.visas = essai.visas;
      stat('rev_viser');
      log(`Révision ${r.indice} : ${PROJET.ROLE_LIBELLE[role].toLowerCase()} ${essai.visas[essai.visas.length - 1].nom}${cle ? ', signé électroniquement' : ''}${role === 'approuve' ? ' (révision approuvée, verrouillée)' : ''}.`, 'ok');
      revResume();
      revListe();
      revResultats(r);
      revRafraichirSignatures();
    });
  }
  function revComparer(r) {
    stat('rev_comparer');
    $('#rev-detail').dataset.vue = 'comparer';
    const d = MBV.Projet.differences(MBV.Moteur.normaliser(r.projet), MBV.Moteur.normaliser(serialize()));
    poser($('#rev-detail'), html`<div class="calc-group-title">Modifications entre l’indice ${(r.indice)} et le projet actuel</div>${d.length ? html`<ul class="rev-diff">${PROJET.texteDifferences(d, 60).map((x) => html`<li>${(x)}</li>`)}</ul>` : html`<p class="small-muted">Aucune : le projet actuel est celui de cette révision.</p>`}`);
  }
  function revExporter(r) {
    telechargerTexte(`${nomFichierProjet()}-indice-${r.indice}.json`, JSON.stringify(r.projet, null, 2), 'application/json');
    log(`Projet de la révision ${r.indice} exporté.`, 'ok');
  }
  function revRestaurer(r) {
    if (lockedMsg()) return;
    if (!confirm(`Remplacer le projet actuel par celui de la révision ${r.indice} ? Les révisions sont gardées ; Modifier › Annuler revient en arrière.`)) return;
    pushHistory();
    const garde = revisions();
    let lu;
    try {
      lu = PROJET.lire(JSON.parse(JSON.stringify(r.projet)), { cable: $('#link-medium').value });
    } catch (e) {
      return toast('Révision illisible : ' + e.message, 'err');
    }
    lu.topo.revisions = garde;
    loadTopology(null, { lu, keepView: true, silent: true });
    stat('rev_restaurer');
    log(`Projet de la révision ${r.indice} restauré${lu.avertissements.length ? ` (${lu.avertissements.length} avertissement(s) : ${lu.avertissements.join(' ')})` : ''}.`, lu.avertissements.length ? 'warn' : 'ok');
    changer('projet');
    openRevisions();
  }

  return { revisions, SIG_ETAT, verifierSignatures, revSignaturesApresChargement, planifierRevResume, revResume, openRevisions };
  };
})(window);
