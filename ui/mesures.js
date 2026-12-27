/* =====================================================================
 * ui/mesures.js — mesures de terrain (phase 5)
 * MicroWave, BLR & VSAT Lab
 *
 * Relevés RSL des bonds FH, mesures en roulant BLR / 4G (carte, nuage, histogramme), recalage du modèle,
 * journaux de supervision du NMS ; comparaisons au calcul (mesures.js, moteur.js). Aucun résultat de calcul changé.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.mesures = function (ctx) {
  const { S, $, $$, html, brut, joindre, poser, fmt, applyView, nomFichierProjet, telechargerTexte, changer, el, extDe, L, log, M, MOT, openDialog, pushHistory, renderBackground, stat, toast, U, visibleWorld, wrap, tard } = ctx;
  const renderInspector = (...a) => tard.renderInspector(...a); // liaison tardive : ui/inspecteur.js
  const MES = MBV.Mesures;
  const mesRsl = () => (S.topo.mesures && S.topo.mesures.rsl) || [];
  const ecartTxt = (v) => {
    if (v === null || v === undefined) return '—';
    const r = Math.round(v * 10) / 10; // pas de « −0,0 dB »
    return (r > 0 ? '+' : r < 0 ? '−' : '') + fmt(Math.abs(r), 1) + ' dB';
  };
  const verdictCls = (c) => ({ conforme: 'ok', ecart: 'err', disperse: 'warn' }[c] || '');
  const dateTxt = (d) => (d ? d.replace(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/, (m, a, mo, j, h) => `${j}/${mo}/${a}${h ? ' ' + h : ''}`) : '—');
  /** Résumé des relevés (réglages du projet). */
  function mesResume() {
    const box = $('#mes-resume');
    if (!box) return;
    const n = mesRsl().length;
    if (!n) return void (box.textContent = 'Aucun relevé de terrain dans le projet.');
    const { stats } = MOT.comparaisonMesures();
    const g = stats.global;
    const nb = new Set(stats.groupes.map((x) => x.lien)).size;
    box.textContent = `${n} relevé${n > 1 ? 's' : ''} RSL sur ${nb} bond${nb > 1 ? 's' : ''} FH${g.n ? ` · écart moyen mesure − calcul ${ecartTxt(g.moyenne)} : ${(g.verdict.code === 'conforme' ? 'calcul confirmé' : g.verdict.code === 'disperse' ? 'relevés dispersés' : 'écart à expliquer')}` : ''}.`;
  }
  /** Fichier de relevés (CSV, TXT, Excel .xlsx) → { releves, erreurs } lus (pas encore rattachés). */
  async function lireFichierMesures(file) {
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { releves: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MES.lireXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { releves: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MES.lireCsv(await file.text());
  }
  function importerMesures(file) {
    lireFichierMesures(file).then((lu) => {
      const r = MES.rattacher(lu.releves, MOT.bondsMesurables());
      const erreurs = lu.erreurs.concat(r.erreurs);
      for (const m of erreurs) log('Relevés RSL : ' + m, 'warn');
      const etat = $('#mes-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 12).map((x) => html`<li>${(x)}</li>`)}${t.length > 12 ? html`<li>… et ${t.length - 12} autre(s), voir le journal.</li>` : ''}</ul>`;
      if (!r.releves.length) {
        if (etat) poser(etat, [html`<span class="t-err">« ${file.name} » : aucun relevé rattaché à un bond FH du projet.</span>`, liste(erreurs)]);
        return;
      }
      pushHistory();
      const f = MES.fusionner(mesRsl(), r.releves);
      majMesures({ rsl: f.liste });
      stat('mesures_import');
      log(`Relevés RSL (${file.name}) : ${f.ajoutes} relevé(s) ajouté(s)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}${erreurs.length ? `, ${erreurs.length} ligne(s) signalée(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      mesListe();
      if (etat) poser(etat, [html`<span class="t-ok">${f.ajoutes} relevé(s) ajouté(s)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.</span>`, erreurs.length ? liste(erreurs) : '']);
      mesResume();
      renderInspector();
    });
  }
  /** Remplace des rubriques de S.topo.mesures (rsl, parcours, recalages) sans toucher aux autres ; liste vide = rubrique retirée. */
  function majMesures(parties) {
    const m = Object.assign({}, S.topo.mesures || {});
    for (const [k, v] of Object.entries(parties)) {
      if (v && v.length) m[k] = v;
      else delete m[k];
    }
    if (Object.keys(m).length) S.topo.mesures = m;
    else delete S.topo.mesures;
  }
  function openMesures(lien) {
    const bonds = MOT.bondsMesurables();
    const opts = bonds.map((b) => html`<option value="${(b.id)}:ab" ${b.id === lien ? 'selected' : ''}>${(b.a)} → ${(b.b)}</option><option value="${(b.id)}:ba">${(b.b)} → ${(b.a)}</option>`);
    openDialog(
      'Mesures de terrain : relevés RSL des bonds FH',
      html`<div class="mnt mesures">
      <p>Relevés du <b>niveau reçu (RSL)</b> faits sur le terrain (logiciel de gestion de l’IDU, recette, visite de maintenance), comparés au <b>RSL calculé en ciel clair</b> par le simulateur. Fichier CSV ou Excel (.xlsx) avec une ligne d’en-tête : <code>date ; site_emission ; site_reception ; rsl_dbm</code> et, facultatives, <code>ptx_dbm ; pluie_mm_h ; source ; remarque</code> (ou une colonne <code>liaison</code>). Les sites sont reconnus par leur <b>nom dans le projet</b>. Puissance d’émission relevée : le calcul est corrigé de l’écart à celle du projet. Relevé sous la pluie : affiché, mais exclu des moyennes. Les relevés sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="mes-import">Importer des relevés…</button><input type="file" id="mes-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="mes-modele" title="Fichier CSV à remplir dans un tableur">Modèle de fichier</button><button class="btn btn-xs" id="mes-export" title="Relevés avec le calcul et l’écart (CSV)">Exporter la comparaison</button></div>
      <div class="small-muted" id="mes-etat" style="margin-top:6px"></div>
      ${
        bonds.length
          ? html`<div class="mes-saisie inline" style="margin-top:8px;flex-wrap:wrap;gap:6px"><select id="mes-bond" aria-label="Bond et sens">${opts}</select><input type="text" id="mes-date" placeholder="AAAA-MM-JJ HH:MM" style="width:9.5em" aria-label="Date"><input type="text" id="mes-rsl" inputmode="decimal" placeholder="RSL dBm" style="width:6em" aria-label="RSL mesuré (dBm)"><input type="text" id="mes-ptx" inputmode="decimal" placeholder="Ptx dBm" style="width:5.5em" aria-label="Puissance d’émission relevée (dBm)"><input type="text" id="mes-pluie" inputmode="decimal" placeholder="pluie mm/h" style="width:7.5em" aria-label="Pluie (mm/h)"><button class="btn btn-xs" id="mes-ajout">Ajouter le relevé</button></div>`
          : html`<p class="small-muted">Le projet n’a aucun bond FH calculé : ajoutez un bond avant d’importer des relevés.</p>`
      }
      <div id="mes-liste" style="margin:10px 0"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: mesResume }]
    );
    $('#mes-import').addEventListener('click', () => $('#mes-file').click());
    $('#mes-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importerMesures(f);
    });
    $('#mes-modele').addEventListener('click', () => telechargerTexte('modele-releves-rsl.csv', MES.MODELE_CSV));
    $('#mes-export').addEventListener('click', () => {
      const { lignes } = MOT.comparaisonMesures();
      if (!lignes.length) return toast('Aucun relevé à exporter.', 'info');
      telechargerTexte(nomFichierProjet() + '-releves-rsl.csv', MES.ecrireCsv(lignes, MOT.bondsMesurables()));
      log('Relevés RSL exportés avec le calcul et l’écart.', 'ok');
    });
    if ($('#mes-ajout'))
      $('#mes-ajout').addEventListener('click', () => {
        const [id, sens] = $('#mes-bond').value.split(':');
        const nb = (s) => (String(s).trim() === '' ? null : Number(String(s).trim().replace(',', '.')));
        const date = MES.lireDate($('#mes-date').value);
        const rsl = nb($('#mes-rsl').value);
        const ptx = nb($('#mes-ptx').value);
        const pluie = nb($('#mes-pluie').value);
        const P = MES.PLAGES;
        const err = date === null ? 'date illisible (AAAA-MM-JJ HH:MM ou JJ/MM/AAAA HH:MM)' : !(rsl >= P.rslDbm[0] && rsl <= P.rslDbm[1]) ? `RSL entre ${P.rslDbm[0]} et ${P.rslDbm[1]} dBm` : ptx !== null && !(ptx >= P.ptxDbm[0] && ptx <= P.ptxDbm[1]) ? 'puissance d’émission illisible' : pluie !== null && !(pluie >= 0 && pluie <= P.pluieMmH[1]) ? 'pluie illisible' : '';
        if (err) return void poser($('#mes-etat'), html`<span class="t-err">Relevé refusé : ${(err)}.</span>`);
        const r = MES.releveDeFiche({ lien: id, sens, date, rslDbm: rsl, ptxDbm: ptx === null ? undefined : ptx, pluieMmH: pluie === null ? undefined : pluie, source: 'saisie' });
        pushHistory();
        const f = MES.fusionner(mesRsl(), [r]);
        majMesures({ rsl: f.liste });
        stat('mesures_saisie');
        poser($('#mes-etat'), f.ajoutes ? html`<span class="t-ok">Relevé ajouté.</span>` : 'Relevé déjà présent.');
        $('#mes-rsl').value = '';
        mesListe();
        renderInspector();
      });
    mesListe();
  }
  /** Tableaux de la fenêtre : conclusion par bond et par sens, puis relevés. */
  function mesListe() {
    const box = $('#mes-liste');
    if (!box) return;
    const { lignes, stats } = MOT.comparaisonMesures();
    if (!lignes.length) return void poser(box, html`<p class="small-muted">Aucun relevé dans le projet.</p>`);
    const g = stats.global;
    const tol = fmt(MES.TOLERANCE_DB, 0);
    const h = [html`<div class="verdict ${verdictCls(g.verdict.code)}">Ensemble du projet : ${g.n} relevé${g.n > 1 ? 's' : ''} exploitable${g.n > 1 ? 's' : ''}${g.exclus ? ` (${g.exclus} exclu${g.exclus > 1 ? 's' : ''})` : ''}${g.n ? ` · écart moyen ${ecartTxt(g.moyenne)}${g.ecartType !== null ? ` · écart-type ${fmt(g.ecartType, 1)} dB` : ''}` : ''} : ${(g.verdict.texte)}.</div>`];
    h.push(html`<div class="calc-group-title">Par bond et par sens (critère : écart moyen dans ± ${tol} dB)</div><table class="data-table mes-groupes"><thead><tr><th>Bond · réception</th><th>Calcul</th><th>n</th><th>Écart moyen</th><th>Écart-type</th><th>Conclusion</th></tr></thead><tbody>`);
    for (const x of stats.groupes) h.push(html`<tr><td>${(x.nom || '?')}<br><small>reçu à ${(x.recepteur || '?')}</small></td><td class="num">${x.calc === null ? '—' : fmt(x.calc, 1) + ' dBm'}</td><td class="num">${x.n}${x.exclus ? html`<br><small>+${x.exclus} exclu${x.exclus > 1 ? 's' : ''}</small>` : ''}</td><td class="num">${ecartTxt(x.moyenne)}</td><td class="num">${x.ecartType === null ? '—' : fmt(x.ecartType, 1) + ' dB'}</td><td class="st-${verdictCls(x.verdict.code)}"><small>${(x.verdict.texte)}</small></td></tr>`);
    h.push(html`</tbody></table><div class="calc-group-title">Relevés (${lignes.length})</div><table class="data-table mes-releves"><thead><tr><th>Date</th><th>Bond · réception</th><th>Mesure</th><th>Calcul</th><th>Écart</th><th></th></tr></thead><tbody>`);
    const tri = lignes.slice().sort((a, b) => (a.nom + a.sens + a.date).localeCompare(b.nom + b.sens + b.date));
    for (const l of tri.slice(0, 500)) {
      const ex = l.exclu === 'pluie' ? html`<br><small>pluie ${fmt(l.pluieMmH, 0)} mm/h : exclu</small>` : l.exclu ? html`<br><small>calcul indisponible</small>` : '';
      const corr = l.corrPtx ? html`<br><small>Ptx ${fmt(l.ptxMes, 1)} dBm : ${l.corrPtx > 0 ? '+' : '−'}${fmt(Math.abs(l.corrPtx), 1)} dB</small>` : '';
      h.push(html`<tr data-id="${(l.id)}"><td>${(dateTxt(l.date))}${l.source ? html`<br><small>${(l.source)}</small>` : ''}</td><td>${(l.nom || '?')}<br><small>reçu à ${(l.recepteur || '?')}</small></td><td class="num">${fmt(l.mesure, 1)} dBm</td><td class="num">${l.attendu === null ? '—' : fmt(l.attendu, 1) + ' dBm'}${corr}</td><td class="num ${l.exclu ? '' : Math.abs(l.ecart) <= MES.TOLERANCE_DB ? 'st-ok' : 'st-err'}">${ecartTxt(l.ecart)}${ex}</td><td><button class="btn btn-xs btn-ghost mes-suppr" title="Supprimer ce relevé" aria-label="Supprimer ce relevé">✕</button></td></tr>`);
    }
    h.push(html`</tbody></table>${lignes.length > 500 ? html`<p class="small-muted">500 premiers relevés affichés ; tous sont dans l’export.</p>` : ''}<div class="inline"><button class="btn btn-xs btn-ghost" id="mes-tout-suppr">Supprimer tous les relevés</button></div>`);
    poser(box, h);
    $$('.mes-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        pushHistory();
        majMesures({ rsl: mesRsl().filter((r) => r.id !== id) });
        mesListe();
        renderInspector();
      })
    );
    $('#mes-tout-suppr').addEventListener('click', () => {
      if (!confirm(`Supprimer les ${lignes.length} relevés RSL du projet ?`)) return;
      pushHistory();
      majMesures({ rsl: [] });
      log('Relevés RSL : tous supprimés du projet.', 'info');
      mesListe();
      renderInspector();
    });
  }
  /* --- Mesures en roulant (phase 5, étape 3) : parcours BLR / 4G, carte, nuage de points, histogramme --- */
  const mesParcours = () => (S.topo.mesures && S.topo.mesures.parcours) || [];
  /** Parcours affiché sur le plan (état de l'interface, jamais enregistré) : { id, mode: 'mesure' | 'ecart' }. */
  let dtVue = null;
  const DT_SEUILS = { rsrp: [-80, -90, -100, -110], rsl: [-60, -70, -80, -90] };
  const DT_ECARTS = [6, 3, -3, -6];
  /** Classe de couleur d'un point : 0 (meilleur) à 4 (plus faible) ; écart : 0 = mesure bien plus forte, 2 = ± 3 dB, 4 = bien plus faible. */
  function dtClasse(v, seuils) {
    let k = 0;
    while (k < seuils.length && v < seuils[k]) k++;
    return k;
  }
  function dtLegende(p, mode) {
    const box = $('#dt-legende');
    if (!box) return;
    if (!p) {
      box.hidden = true;
      return;
    }
    const g = MBV.Mesures.GRANDEURS[p.grandeur];
    const s = mode === 'ecart' ? DT_ECARTS : DT_SEUILS[p.grandeur];
    const lib =
      mode === 'ecart'
        ? ['mesure > calcul + 6 dB', '+3 à +6 dB', 'écart dans ± 3 dB', '−3 à −6 dB', 'mesure < calcul − 6 dB']
        : [`${g} ≥ ${fmt(s[0], 0)} dBm`, `${fmt(s[1], 0)} à ${fmt(s[0], 0)}`, `${fmt(s[2], 0)} à ${fmt(s[1], 0)}`, `${fmt(s[3], 0)} à ${fmt(s[2], 0)}`, `< ${fmt(s[3], 0)} dBm`];
    poser(box, html`<b>${p.nom}</b> · ${mode === 'ecart' ? 'écart mesure − calcul' : g + ' mesuré'}<br>${joindre(lib.map((t, k) => html`<span class="dt-cle dt-${mode === 'ecart' ? 'e' : 'c'}${k}"></span>${t}`), '<br>')}`);
    box.hidden = false;
  }
  /** Points du parcours affiché, dessinés sur le plan (appelé par renderBackground). */
  function dessinerParcours() {
    const p = dtVue && mesParcours().find((x) => x.id === dtVue.id);
    if (!p) {
      if (dtVue) dtVue = null;
      dtLegende(null);
      return;
    }
    const cmp = dtVue.mode === 'ecart' ? MOT.comparaisonParcours(p) : null;
    const g = el('g', { class: 'dt-points' }, L.grid);
    const r = 3.2 / S.view.k;
    const v = visibleWorld();
    const pas = Math.max(1, Math.ceil(p.points.length / 6000));
    for (let i = 0; i < p.points.length; i += pas) {
      const [, lat, lon, val] = p.points[i];
      const q = M.planDe(lat, lon);
      if (q.x < v.x0 - r || q.x > v.x1 + r || q.y < v.y0 - r || q.y > v.y1 + r) continue;
      let cls;
      if (cmp) {
        const l = cmp.lignes[i];
        cls = l.exclu ? 'dt-ex' : 'dt-e' + dtClasse(l.ecart, DT_ECARTS);
      } else cls = 'dt-c' + dtClasse(val, DT_SEUILS[p.grandeur]);
      el('circle', { class: cls, cx: q.x.toFixed(2), cy: q.y.toFixed(2), r: r.toFixed(3) }, g);
    }
    dtLegende(p, dtVue.mode);
  }
  /** Résumé des parcours (réglages du projet). */
  function dtResume() {
    const box = $('#dt-resume');
    if (!box) return;
    const ps = mesParcours();
    const rcs = (S.topo.mesures && S.topo.mesures.recalages) || [];
    box.textContent = (ps.length ? `${ps.length} parcours, ${ps.reduce((s, p) => s + p.points.length, 0).toLocaleString('fr-FR')} points.` : 'Aucune mesure en roulant dans le projet.') + (rcs.length ? ` ${rcs.length} modèle${rcs.length > 1 ? 's' : ''} recalé${rcs.length > 1 ? 's' : ''}${S.topo.settings.modeleRecale ? ', utilisé' + (rcs.length > 1 ? 's' : '') + ' dans les calculs' : ' (non utilisé' + (rcs.length > 1 ? 's' : '') + ')'}.` : '');
    const cb = $('#set-recale');
    if (cb) cb.checked = S.topo.settings.modeleRecale === true;
  }
  /** Active ou non le modèle recalé dans les calculs (réglage du projet settings.modeleRecale). */
  function activerRecalage(oui) {
    if (oui === (S.topo.settings.modeleRecale === true)) return;
    pushHistory();
    if (oui) S.topo.settings.modeleRecale = true;
    else delete S.topo.settings.modeleRecale;
    stat(oui ? 'recalage_actif' : 'recalage_inactif');
    log(oui ? 'Modèle recalé sur les mesures en roulant : utilisé dans les calculs des cellules 4G et des stations BLR recalées.' : 'Modèle recalé retiré des calculs : modèles de propagation sans recalage.', 'info');
    changer('mesures');
    dtResume();
  }
  /**
   * Recalage du modèle de l'émetteur d'un parcours : décalage seul, décalage et pente (validation croisée),
   * recalage retenu pour le projet, activation dans les calculs.
   */
  function dtRecalageHtml(em) {
    const MS = MBV.Mesures;
    const R = MOT.recalagesEmetteur(em.id);
    const retenu = ((S.topo.mesures && S.topo.mesures.recalages) || []).find((r) => r.emetteur === em.id);
    const h = [html`<div class="calc-group-title" style="margin-top:12px">Recalage du modèle : ${(em.nom)}</div><p class="small-muted">Correction C(d) de l’écart mesure − calcul, ajustée sur les ${R.pts.length.toLocaleString('fr-FR')} points comparés de ${R.parcours > 1 ? `ses ${R.parcours} parcours` : 'son parcours'}. <b>Erreur de contrôle</b> : chaque cinquième du trajet est prévu par le recalage des quatre autres (validation croisée en blocs contigus, plus sévère qu’un tirage au hasard : des points voisins se ressemblent).</p>`];
    h.push(html`<table class="data-table dt-recal"><thead><tr><th>Modèle</th><th>Correction</th><th>Erreur avant</th><th>Erreur après ajustement</th><th>Erreur de contrôle</th><th>Conclusion</th><th></th></tr></thead><tbody>`);
    for (const k of ['decalage', 'pente']) {
      const r = R[k];
      const cons = R.conseil === k;
      if (r.erreur) h.push(html`<tr><td>${(MS.MODELES_RECALAGE[k])}</td><td colspan="5" class="small-muted">impossible : ${(r.erreur)}</td><td></td></tr>`);
      else h.push(html`<tr data-modele="${k}" class="${cons ? 'active-row' : ''}"><td>${(MS.MODELES_RECALAGE[k])}${cons ? html`<br><small class="t-ok">conseillé</small>` : ''}</td><td><small>${(MS.texteRecalage(r))}</small></td><td class="num">${fmt(r.rmsAvant, 1)} dB</td><td class="num">${fmt(r.rmsApres, 1)} dB</td><td class="num">${fmt(r.rmsValidation, 1)} dB</td><td class="st-${r.utile ? 'ok' : 'warn'}"><small>${(r.texte)}</small></td><td><button class="btn btn-xs dt-retenir">Retenir</button></td></tr>`);
    }
    h.push(html`</tbody></table>`);
    if (retenu) h.push(html`<div class="verdict ok" style="margin-top:6px">Recalage retenu (${(MS.MODELES_RECALAGE[retenu.modele])}${retenu.date ? ', ' + retenu.date.replace('T', ' ') : ''}) : ${(MS.texteRecalage(retenu))} · ${retenu.n.toLocaleString('fr-FR')} points · erreur de contrôle ${fmt(retenu.rmsAvant, 1)} → ${fmt(retenu.rmsValidation, 1)} dB. <button class="btn btn-xs btn-ghost" id="dt-retirer">Retirer</button></div>`);
    h.push(html`<div style="margin-top:10px"><div class="inline" style="gap:8px;justify-content:flex-start"><input type="checkbox" id="dt-recale-actif" ${S.topo.settings.modeleRecale ? 'checked' : ''}><label for="dt-recale-actif"><b>Utiliser les modèles recalés dans les calculs du projet</b></label></div><p class="small-muted" style="margin-top:4px">Couverture des cellules 4G (RSRP) et bilans BLR (montant et descendant) des émetteurs recalés : la correction apparaît comme une étape du bilan. Elle est bornée à la plage de distances mesurée : au-delà, le recalage n’est pas extrapolé. Les comparaisons ci-dessus restent faites avec le modèle <b>sans</b> recalage.</p></div>`);
    return h;
  }
  function dtRecalageBrancher(em, p) {
    const MS = MBV.Mesures;
    $$('#dt-analyse .dt-retenir').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.closest('tr').dataset.modele;
        const r = MOT.recalagesEmetteur(em.id)[k];
        if (!r || r.erreur) return;
        pushHistory();
        const autres = ((S.topo.mesures && S.topo.mesures.recalages) || []).filter((x) => x.emetteur !== em.id);
        majMesures({ recalages: autres.concat([MS.recalageRetenu(em.id, r, new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))]) });
        stat('recalage_retenu');
        log(`Modèle de ${em.nom} recalé (${MS.MODELES_RECALAGE[k]}) : ${MS.texteRecalage(r)}${S.topo.settings.modeleRecale ? '.' : ' ; cochez « Utiliser les modèles recalés » pour l’appliquer aux calculs.'}`, 'ok');
        if (S.topo.settings.modeleRecale) changer('mesures');
        dtResume();
        dtAnalyse(p.id);
      })
    );
    const ret = $('#dt-retirer');
    if (ret)
      ret.addEventListener('click', () => {
        pushHistory();
        majMesures({ recalages: ((S.topo.mesures && S.topo.mesures.recalages) || []).filter((x) => x.emetteur !== em.id) });
        log(`Recalage du modèle de ${em.nom} retiré.`, 'info');
        if (S.topo.settings.modeleRecale) changer('mesures');
        dtResume();
        dtAnalyse(p.id);
      });
    $('#dt-recale-actif').addEventListener('change', (e) => activerRecalage(e.target.checked));
  }
  async function lireFichierParcours(file) {
    const MS = MBV.Mesures;
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { points: [], grandeur: 'rsl', erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MS.lireParcoursXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { points: [], grandeur: 'rsl', erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MS.lireParcoursCsv(await file.text());
  }
  function importerParcours(file) {
    const MS = MBV.Mesures;
    const nb = (id, def) => {
      const v = Number(String($(id).value).trim().replace(',', '.'));
      return String($(id).value).trim() === '' || !Number.isFinite(v) ? def : v;
    };
    const recepteur = { hauteurM: U.clamp(nb('#dt-hauteur', 1.5), 0.5, 50), gainDbi: U.clamp(nb('#dt-gain', 0), -10, 30), pertesDb: U.clamp(nb('#dt-pertes', 0), 0, 40) };
    const emetteur = $('#dt-emetteur').value;
    const nom = $('#dt-nom').value.trim() || file.name.replace(/\.[^.]+$/, '');
    lireFichierParcours(file).then((lu) => {
      const g = MS.grouperParcours(lu, MOT.emetteursMesurables(), { emetteur, nom, recepteur, source: file.name });
      const erreurs = lu.erreurs.concat(g.erreurs);
      for (const m of erreurs) log('Mesures en roulant : ' + m, 'warn');
      const etat = $('#dt-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 10).map((x) => html`<li>${(x)}</li>`)}${t.length > 10 ? html`<li>… et ${t.length - 10} autre(s), voir le journal.</li>` : ''}</ul>`;
      const total = mesParcours().reduce((s, p) => s + p.points.length, 0) + g.parcours.reduce((s, p) => s + p.points.length, 0);
      if (!g.parcours.length || total > MS.MAX_POINTS_PROJET) {
        if (etat) poser(etat, [html`<span class="t-err">« ${(file.name)} » : ${total > MS.MAX_POINTS_PROJET ? `le projet dépasserait ${MS.MAX_POINTS_PROJET.toLocaleString('fr-FR')} points (supprimez un parcours ou allégez le fichier)` : 'aucun point rattaché à un émetteur du projet'}.</span>`, liste(erreurs)]);
        return;
      }
      pushHistory();
      majMesures({ parcours: mesParcours().concat(g.parcours) });
      stat('parcours_import');
      const n = g.parcours.reduce((s, p) => s + p.points.length, 0);
      log(`Mesures en roulant (${file.name}) : ${g.parcours.length} parcours, ${n} points${erreurs.length ? ` ; ${erreurs.length} message(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      dtVue = { id: g.parcours[0].id, mode: 'mesure' };
      dtVoir(g.parcours[0].id);
      dtListe(g.parcours[0].id);
      if (etat) poser(etat, [html`<span class="t-ok">${g.parcours.length} parcours importé${g.parcours.length > 1 ? 's' : ''}, ${n.toLocaleString('fr-FR')} points.</span>`, erreurs.length ? liste(erreurs) : '']);
      renderBackground();
      dtResume();
    });
  }
  function openParcours() {
    const MS = MBV.Mesures;
    const ems = MOT.emetteursMesurables();
    openDialog(
      'Mesures en roulant : couverture BLR et 4G',
      html`<div class="mnt mesures">
      <p>Points relevés <b>en roulant</b> (drive test) avec un téléphone de mesure ou un scanner : position GPS et niveau reçu d’une <b>cellule 4G</b> (RSRP) ou d’une <b>station BLR</b> (RSL, RSSI). Chaque point est comparé au <b>niveau médian calculé</b> par le simulateur au même endroit (cellule 4G : Okumura-Hata / COST-231 sans marge d’ombrage ; BLR : espace libre, gaz, secteur et profil du terrain). Fichier CSV, TXT (tabulations) ou Excel (.xlsx) : <code>date ; latitude ; longitude ; rsrp</code> (ou <code>rssi</code>, <code>rsl</code>, <code>level</code>…) et, facultative, <code>cellule</code> (nom de l’émetteur dans le projet). Les points sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      ${
        ems.length
          ? html`<div class="mes-saisie inline" style="flex-wrap:wrap;gap:6px"><select id="dt-emetteur" aria-label="Émetteur"><option value="">Émetteur : d’après la colonne « cellule »</option>${ems.map((e) => html`<option value="${(e.id)}">${(e.nom)}</option>`)}</select><input type="text" id="dt-nom" placeholder="Nom du parcours" style="width:11em" aria-label="Nom du parcours"><label class="small-muted inline" style="gap:4px">antenne <input type="text" id="dt-hauteur" inputmode="decimal" value="1,5" style="width:3.5em" aria-label="Hauteur de l’antenne de mesure (m)"> m</label><label class="small-muted inline" style="gap:4px">gain <input type="text" id="dt-gain" inputmode="decimal" value="0" style="width:3em" aria-label="Gain de l’antenne de mesure (dBi)"> dBi</label><label class="small-muted inline" style="gap:4px">pertes <input type="text" id="dt-pertes" inputmode="decimal" value="0" style="width:3em" aria-label="Pertes du véhicule et du câble (dB)"> dB</label></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs btn-accent" id="dt-import">Importer un parcours…</button><input type="file" id="dt-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="dt-modele" title="Fichier CSV à remplir">Modèle de fichier</button></div>`
          : html`<p class="small-muted">Le projet n’a ni cellule 4G (BTS/gNodeB) ni station BLR : ajoutez l’émetteur mesuré avant d’importer un parcours.</p>`
      }
      <div class="small-muted" id="dt-etat" style="margin-top:6px"></div>
      <div id="dt-liste" style="margin:10px 0"></div>
      <div id="dt-analyse"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: dtResume }]
    );
    if ($('#dt-import')) {
      $('#dt-import').addEventListener('click', () => $('#dt-file').click());
      $('#dt-file').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) importerParcours(f);
      });
      $('#dt-modele').addEventListener('click', () => telechargerTexte('modele-mesures-en-roulant.csv', MS.MODELE_PARCOURS_CSV));
    }
    dtListe(dtVue ? dtVue.id : mesParcours().length ? mesParcours()[0].id : null);
  }
  /** Liste des parcours, puis analyse de celui choisi. */
  function dtListe(choisi) {
    const box = $('#dt-liste');
    if (!box) return;
    const ps = mesParcours();
    if (!ps.length) {
      poser(box, html`<p class="small-muted">Aucun parcours dans le projet.</p>`);
      poser($('#dt-analyse'), '');
      return;
    }
    const h = [html`<table class="data-table dt-table"><thead><tr><th>Parcours · émetteur</th><th>Points</th><th>Écart moyen</th><th>Écart-type</th><th>Conclusion</th><th></th></tr></thead><tbody>`];
    for (const p of ps) {
      const c = MOT.comparaisonParcours(p);
      const s = c ? c.stats : null;
      const vu = dtVue && dtVue.id === p.id;
      h.push(html`<tr data-id="${(p.id)}" class="${p.id === choisi ? 'active-row' : ''}"><td>${(p.nom)}<br><small>${(c && c.emetteur ? c.emetteur.nom : '?')} · ${(MBV.Mesures.GRANDEURS[p.grandeur])}</small></td><td class="num">${p.points.length.toLocaleString('fr-FR')}${s && s.exclus ? html`<br><small>${s.exclus} exclu${s.exclus > 1 ? 's' : ''}</small>` : ''}</td><td class="num">${s ? ecartTxt(s.moyenne) : '—'}</td><td class="num">${s && s.ecartType !== null ? fmt(s.ecartType, 1) + ' dB' : '—'}</td><td class="st-${s ? verdictCls(s.verdict.code) : ''}"><small>${s ? (s.verdict.texte) : ''}</small></td><td><button class="btn btn-xs dt-voir">Analyser</button> <button class="btn btn-xs dt-plan" title="Afficher les points sur le plan">${vu ? 'Masquer' : 'Sur le plan'}</button> <button class="btn btn-xs btn-ghost dt-suppr" title="Supprimer ce parcours" aria-label="Supprimer ce parcours">✕</button></td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    $$('.dt-voir', box).forEach((b) => b.addEventListener('click', () => dtListe(b.closest('tr').dataset.id)));
    $$('.dt-plan', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        dtVue = dtVue && dtVue.id === id ? null : { id, mode: 'mesure' };
        if (dtVue) dtVoir(id);
        renderBackground();
        dtListe(id);
      })
    );
    $$('.dt-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        const p = ps.find((x) => x.id === id);
        if (!confirm(`Supprimer le parcours « ${p.nom} » (${p.points.length} points) du projet ?`)) return;
        pushHistory();
        majMesures({ parcours: ps.filter((x) => x.id !== id) });
        if (dtVue && dtVue.id === id) dtVue = null;
        renderBackground();
        dtListe(null);
        dtResume();
      })
    );
    dtAnalyse(choisi && ps.some((p) => p.id === choisi) ? choisi : null);
  }
  /** Cadre la vue sur les points d'un parcours. */
  function dtVoir(id) {
    const p = mesParcours().find((x) => x.id === id);
    if (!p) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [, lat, lon] of p.points) {
      const q = M.planDe(lat, lon);
      (x0 = Math.min(x0, q.x)), (x1 = Math.max(x1, q.x)), (y0 = Math.min(y0, q.y)), (y1 = Math.max(y1, q.y));
    }
    const r = wrap.getBoundingClientRect();
    const k = U.clamp(Math.min((r.width * 0.8) / Math.max(x1 - x0, 20), (r.height * 0.8) / Math.max(y1 - y0, 20)), 0.05, 8);
    S.view.k = k;
    S.view.x = r.width / 2 - ((x0 + x1) / 2) * k;
    S.view.y = r.height / 2 - ((y0 + y1) / 2) * k;
    applyView();
  }
  /** Analyse d'un parcours : statistiques, nuage mesure / calcul, histogramme des écarts. */
  function dtAnalyse(id) {
    const box = $('#dt-analyse');
    if (!box) return;
    const p = id && mesParcours().find((x) => x.id === id);
    const c = p && MOT.comparaisonParcours(p);
    if (!c) return void poser(box, '');
    stat('dt_analyse');
    const MS = MBV.Mesures;
    const s = c.stats;
    const ok = c.lignes.filter((l) => !l.exclu);
    const g = MS.GRANDEURS[p.grandeur];
    const h = [html`<div class="calc-group-title">Analyse : ${p.nom}</div><div class="verdict ${verdictCls(s.verdict.code)}">${s.n.toLocaleString('fr-FR')} points comparés${s.exclus ? ` (${s.exclus} exclu${s.exclus > 1 ? 's' : ''} : à moins de ${fmt(MS.DISTANCE_MIN_KM * 1000, 0)} m de l’émetteur ou sans calcul)` : ''}${s.n ? ` de ${fmt(s.dMinKm, 2)} à ${fmt(s.dMaxKm, 2)} km · écart moyen ${ecartTxt(s.moyenne)} · écart-type ${s.ecartType === null ? '—' : fmt(s.ecartType, 1) + ' dB'} · erreur quadratique ${fmt(s.rms, 1)} dB${s.correlation !== null ? ` · corrélation ${fmt(s.correlation, 2)}` : ''}${s.penteDbDecade !== null ? ` · pente de l’écart ${fmt(s.penteDbDecade, 1)} dB par décade de distance` : ''}` : ''} : ${s.verdict.texte}.</div>`];
    if (ok.length) {
      // Nuage de points : calcul en abscisse, mesure en ordonnée, droite y = x et bande ± 6 dB
      const W = 300, H = 260, m = { g: 44, d: 10, h: 10, b: 34 };
      const vals = ok.map((l) => l.pred).concat(ok.map((l) => l.mesure));
      const lo = Math.floor(Math.min(...vals) / 10) * 10;
      const hi = Math.ceil(Math.max(...vals) / 10) * 10;
      const X = (v) => m.g + ((v - lo) / (hi - lo || 1)) * (W - m.g - m.d);
      const Y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.h - m.b);
      const pas = Math.max(1, Math.ceil(ok.length / 3000));
      let n1 = '';
      for (let i = 0; i < ok.length; i += pas) n1 += `<circle cx="${X(ok[i].pred).toFixed(1)}" cy="${Y(ok[i].mesure).toFixed(1)}" r="1.6"/>`;
      let ax = '';
      for (let v = lo; v <= hi; v += 10) ax += `<line x1="${X(v)}" y1="${H - m.b}" x2="${X(v)}" y2="${m.h}" class="dt-grille"/><text x="${X(v)}" y="${H - m.b + 13}" text-anchor="middle">${v}</text><line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
      const bande = `<polygon class="dt-bande" points="${X(lo)},${Y(lo + 6)} ${X(hi - 6)},${Y(hi)} ${X(hi)},${Y(hi)} ${X(hi)},${Y(hi - 6)} ${X(lo + 6)},${Y(lo)} ${X(lo)},${Y(lo)}"/>`;
      const nuage = `<svg class="dt-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Nuage de points mesure en fonction du calcul">${ax}${bande}<line x1="${X(lo)}" y1="${Y(lo)}" x2="${X(hi)}" y2="${Y(hi)}" class="dt-diag"/><g class="dt-nuage">${n1}</g><text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">${g} calculé (dBm)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">${g} mesuré (dBm)</text></svg>`;
      // Histogramme des écarts (classes de 2 dB)
      const hist = MS.histogramme(ok.map((l) => l.ecart), 2);
      const nmax = Math.max(...hist.map((b) => b.n));
      const e0 = hist[0].de;
      const e1 = hist[hist.length - 1].a;
      const HX = (v) => m.g + ((v - e0) / (e1 - e0)) * (W - m.g - m.d);
      const HY = (n) => H - m.b - (n / nmax) * (H - m.h - m.b);
      let barres = hist.map((b) => `<rect class="${Math.abs((b.de + b.a) / 2) <= MS.TOLERANCE_DB ? 'dt-barre ok' : 'dt-barre'}" x="${HX(b.de) + 0.5}" y="${HY(b.n)}" width="${Math.max(0.5, HX(b.a) - HX(b.de) - 1)}" height="${H - m.b - HY(b.n)}"><title>${fmt(b.de, 0)} à ${fmt(b.a, 0)} dB : ${b.n} point(s)</title></rect>`).join('');
      const pasE = e1 - e0 > 40 ? 10 : 4;
      for (let v = Math.ceil(e0 / pasE) * pasE; v <= e1; v += pasE) barres += `<text x="${HX(v)}" y="${H - m.b + 13}" text-anchor="middle">${v > 0 ? '+' : ''}${v}</text>`;
      barres += `<text x="${m.g - 4}" y="${HY(nmax) + 3}" text-anchor="end">${nmax}</text><text x="${m.g - 4}" y="${H - m.b}" text-anchor="end">0</text>`;
      const moy = s.moyenne;
      const histo = `<svg class="dt-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Histogramme des écarts">${barres}${0 >= e0 && 0 <= e1 ? `<line x1="${HX(0)}" y1="${m.h}" x2="${HX(0)}" y2="${H - m.b}" class="dt-diag"/>` : ''}<line x1="${HX(moy)}" y1="${m.h}" x2="${HX(moy)}" y2="${H - m.b}" class="dt-moy"/><text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">écart mesure − calcul (dB)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">points</text></svg>`;
      h.push(html`<div class="inline dt-graphes" style="gap:14px;flex-wrap:wrap;align-items:flex-start">${brut(nuage)}${brut(histo)}</div><p class="small-muted">À gauche : chaque point du parcours (calcul en abscisse, mesure en ordonnée) ; diagonale = accord parfait, bande grisée = ± 6 dB. À droite : répartition des écarts par classes de 2 dB (vert : dans ± ${fmt(MS.TOLERANCE_DB, 0)} dB) ; trait plein = écart moyen. Une mesure en roulant varie de plusieurs dB d’un point à l’autre (évanouissements, ombrage) : c’est l’écart moyen qui juge le modèle, l’écart-type mesure l’ombrage du lieu.</p>`);
    }
    const vu = dtVue && dtVue.id === p.id;
    const em = c.emetteur;
    h.push(html`<div class="btn-row"><button class="btn btn-xs" id="dt-carte-mesure">${vu && dtVue.mode === 'mesure' ? '✓ ' : ''}Plan : ${g} mesuré</button><button class="btn btn-xs" id="dt-carte-ecart">${vu && dtVue.mode === 'ecart' ? '✓ ' : ''}Plan : écart au calcul</button><button class="btn btn-xs" id="dt-export">Exporter la comparaison</button></div>`);
    if (em) h.push(dtRecalageHtml(em));
    poser(box, h);
    if (em) dtRecalageBrancher(em, p);
    const montrer = (mode) => {
      const nouveau = !dtVue || dtVue.id !== p.id;
      dtVue = { id: p.id, mode };
      if (nouveau) dtVoir(p.id);
      renderBackground();
      dtListe(p.id);
    };
    $('#dt-carte-mesure').addEventListener('click', () => montrer('mesure'));
    $('#dt-carte-ecart').addEventListener('click', () => montrer('ecart'));
    $('#dt-export').addEventListener('click', () => {
      telechargerTexte(nomFichierProjet() + '-' + p.nom.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.csv', MS.ecrireParcoursCsv(p, c.lignes, c.emetteur ? c.emetteur.noms[0] : ''));
      log(`Parcours « ${p.nom} » exporté avec le calcul et l’écart.`, 'ok');
    });
  }

  /** Section « Relevés de terrain » du bilan d'un bond FH (sens affiché). */
  function mesuresBilanHtml(l, dir) {
    if (!mesRsl().some((r) => r.lien === l.id)) return journauxBilanHtml(l, dir);
    const { lignes, stats } = MOT.comparaisonMesures();
    const g = stats.groupes.find((x) => x.lien === l.id && x.sens === dir);
    const autre = lignes.filter((x) => x.lien === l.id && x.sens !== dir).length;
    const h = [html`<div class="calc-group-title">Relevés de terrain (RSL mesuré − calculé en ciel clair)</div>`];
    if (!g) h.push(html`<p class="small-muted">Aucun relevé dans ce sens${autre ? ` (${autre} dans l’autre sens)` : ''}.</p>`);
    else h.push(html`<div class="verdict ${verdictCls(g.verdict.code)}">${g.n} relevé${g.n > 1 ? 's' : ''}${g.exclus ? ` (+${g.exclus} exclu${g.exclus > 1 ? 's' : ''})` : ''} reçu${g.n > 1 ? 's' : ''} à ${(g.recepteur)} · calcul ${g.calc === null ? '—' : fmt(g.calc, 1) + ' dBm'}${g.n ? ` · écart moyen ${ecartTxt(g.moyenne)}${g.ecartType !== null ? ` (écart-type ${fmt(g.ecartType, 1)} dB, de ${ecartTxt(g.min)} à ${ecartTxt(g.max)})` : ''}` : ''} : ${(g.verdict.texte)}.</div>`);
    return html`${h}${html`<div class="btn-row"><button class="btn btn-xs mes-ouvrir" data-lien="${(l.id)}">Relevés RSL…</button></div>`}${journauxBilanHtml(l, dir)}`;
  }

  /* --- Journaux de supervision des bonds FH (phase 5, étape 5) --- */
  const mesJournaux = () => (S.topo.mesures && S.topo.mesures.journaux) || [];
  const pctTxt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v === 0 ? '0' : v >= 0.1 ? fmt(v, v >= 10 ? 1 : 2) : v.toExponential(1).replace('.', ',').replace('e-', ' × 10⁻').replace(/⁻(\d+)/, (m, d) => '⁻' + [...d].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('')));
  const periodeTxt = (s) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);
  const jrnCls = (c) => ({ conforme: 'ok', compatible: 'ok', ecart: 'err', moins: 'warn', pessimiste: 'warn' }[c] || '');
  let jrnChoisi = null;
  /** Résumé des journaux (réglages du projet). */
  function jrnResume() {
    const box = $('#jrn-resume');
    if (!box) return;
    const js = mesJournaux();
    box.textContent = js.length ? `${js.length} journa${js.length > 1 ? 'ux' : 'l'} de supervision, ${js.reduce((s, j) => s + j.points.length, 0).toLocaleString('fr-FR')} lignes.` : 'Aucun journal de supervision dans le projet.';
  }
  async function lireFichierJournal(file) {
    const x = extDe(file.name);
    if (x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
      } catch (e) {
        return { genre: null, lignes: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      return MES.lireJournalXlsx(entrees);
    }
    if (x === 'xls' || x === 'ods') return { genre: null, lignes: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return MES.lireJournalCsv(await file.text());
  }
  function importerJournal(file) {
    lireFichierJournal(file).then((lu) => {
      const nom = ($('#jrn-nom') && $('#jrn-nom').value.trim()) || file.name.replace(/\.[^.]+$/, '');
      const source = $('#jrn-source') ? $('#jrn-source').value.trim() : '';
      const g = lu.lignes.length ? MES.grouperJournaux(lu, MOT.bondsMesurables(), { nom, source }) : { journaux: [], erreurs: [] };
      const erreurs = lu.erreurs.concat(g.erreurs);
      for (const m of erreurs) log('Journaux de supervision : ' + m, 'warn');
      const etat = $('#jrn-etat');
      const liste = (t) => html`<ul class="mes-erreurs">${t.slice(0, 12).map((x) => html`<li>${(x)}</li>`)}${t.length > 12 ? html`<li>… et ${t.length - 12} autre(s), voir le journal.</li>` : ''}</ul>`;
      if (!g.journaux.length) {
        if (etat) poser(etat, [html`<span class="t-err">« ${(file.name)} » : aucun journal rattaché à un bond FH du projet.</span>`, liste(erreurs)]);
        return;
      }
      const f = MES.fusionnerJournaux(mesJournaux(), g.journaux);
      if (f.tropGrand) erreurs.push(`${f.tropGrand} journal(aux) non ajouté(s) : le projet dépasserait ${MES.MAX_POINTS_JOURNAUX.toLocaleString('fr-FR')} lignes de journaux.`);
      if (f.ajoutes) {
        pushHistory();
        majMesures({ journaux: f.liste });
        stat('journaux_import');
        jrnChoisi = f.liste[f.liste.length - 1].id;
      }
      const n = g.journaux.filter((j) => f.liste.includes(j)).reduce((s, j) => s + j.points.length, 0);
      log(`Journaux de supervision (${file.name}) : ${f.ajoutes} journal(aux) ajouté(s), ${n.toLocaleString('fr-FR')} lignes${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.`, erreurs.length ? 'warn' : 'ok');
      if (etat) poser(etat, [html`<span class="${f.ajoutes ? 't-ok' : 't-warn'}">${f.ajoutes} journal(aux) ajouté(s) (${(MES.GENRES_JOURNAL[lu.genre])}, ${n.toLocaleString('fr-FR')} lignes)${f.doublons ? `, ${f.doublons} déjà présent(s)` : ''}.</span>`, erreurs.length ? liste(erreurs) : '']);
      jrnListe();
      jrnResume();
      renderInspector();
    });
  }
  function openJournaux(lien) {
    const bonds = MOT.bondsMesurables();
    if (lien) {
      const j = mesJournaux().find((x) => x.lien === lien && x.sens === (S.budgetDir === 'ba' ? 'ba' : 'ab')) || mesJournaux().find((x) => x.lien === lien);
      if (j) jrnChoisi = j.id;
    }
    openDialog(
      'Journaux de supervision des bonds FH',
      `<div class="mnt mesures">
      <p>Historique du <b>niveau reçu</b> exporté du système de supervision (NMS) ou d’un enregistreur, comparé à la <b>distribution des évanouissements</b> de la recommandation UIT-R P.530 (trajets multiples et pluie). Deux genres de fichiers (CSV, TXT ou Excel .xlsx, une ligne d’en-tête, bond reconnu par <code>site_emission ; site_reception</code> ou <code>liaison</code>) :</p>
      <ul class="small-muted"><li><b>Compteurs du NMS par intervalle</b> (15 min, 24 h) : <code>date ; rsl_min_dbm</code> et, facultatives, <code>rsl_max_dbm ; rsl_moy_dbm ; es ; ses ; uas ; duree_min</code>. Un évanouissement d’une seconde marque tout l’intervalle : la part des intervalles touchés n’est qu’un <b>majorant</b> du temps d’évanouissement (on peut seulement dire si le calcul est pessimiste) ; les secondes indisponibles (UAS) donnent l’indisponibilité mesurée.</li><li><b>Échantillons</b> du RSL relevés à pas fixe (1 s à 15 min) : <code>date ; rsl_dbm</code>. La part des échantillons sous un niveau estime la part du temps : comparaison dans les deux sens.</li></ul>
      <p class="small-muted">Profondeur d’évanouissement = niveau de référence (médiane des RSL moyens, des maximums ou des échantillons) − RSL. Mois le plus défavorable : pour chaque profondeur, le mois civil où elle est la plus souvent dépassée (mois couverts à moitié au moins). Les journaux sont enregistrés <b>dans le projet</b> ; rien n’est envoyé.</p>
      ${
        bonds.length
          ? `<div class="mes-saisie inline" style="flex-wrap:wrap;gap:6px"><input type="text" id="jrn-nom" placeholder="Nom du journal (sinon : nom du fichier)" style="width:16em" aria-label="Nom du journal"><input type="text" id="jrn-source" placeholder="Source (NMS, enregistreur…)" style="width:12em" aria-label="Source du journal"></div>
      <div class="inline" style="margin-top:6px"><button class="btn btn-xs btn-accent" id="jrn-import">Importer un journal…</button><input type="file" id="jrn-file" accept=".csv,.txt,.xlsx" hidden><button class="btn btn-xs" id="jrn-modele" title="Fichier CSV à remplir (compteurs de 15 min)">Modèle de fichier</button></div>`
          : '<p class="small-muted">Le projet n’a aucun bond FH calculé : ajoutez un bond avant d’importer un journal.</p>'
      }
      <div class="small-muted" id="jrn-etat" style="margin-top:6px"></div>
      <div id="jrn-liste" style="margin:10px 0"></div>
      <div id="jrn-analyse"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: jrnResume }]
    );
    if ($('#jrn-import')) {
      $('#jrn-import').addEventListener('click', () => $('#jrn-file').click());
      $('#jrn-file').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) importerJournal(f);
      });
      $('#jrn-modele').addEventListener('click', () => telechargerTexte('modele-journal-nms.csv', MES.MODELE_JOURNAL_CSV));
    }
    jrnListe();
  }
  /** Liste des journaux, puis analyse de celui choisi. */
  function jrnListe() {
    const box = $('#jrn-liste');
    if (!box) return;
    const js = mesJournaux();
    if (!js.length) {
      poser(box, html`<p class="small-muted">Aucun journal dans le projet.</p>`);
      poser($('#jrn-analyse'), '');
      return;
    }
    if (!js.some((j) => j.id === jrnChoisi)) jrnChoisi = js[0].id;
    const h = [html`<table class="data-table jrn-table"><thead><tr><th>Journal · bond</th><th>Période</th><th>Lignes</th><th>Référence − calcul</th><th>Conclusion</th><th></th></tr></thead><tbody>`];
    for (const j of js) {
      const a = MOT.comparaisonJournal(j);
      h.push(html`<tr data-id="${(j.id)}" class="${j.id === jrnChoisi ? 'active-row' : ''}"><td>${(j.nom)}<br><small>${a && a.nom ? (a.nom) + ' · reçu à ' + (a.recepteur) : '?'} · ${(MES.GENRES_JOURNAL[j.genre])}</small></td><td><small>${a ? html`${dateTxt(a.debut.slice(0, 16))} → ${dateTxt(a.fin.slice(0, 16))}<br>pas ${periodeTxt(j.periodeS)}` : ''}</small></td><td class="num">${j.points.length.toLocaleString('fr-FR')}</td><td class="num st-${a ? verdictCls(a.niveau.code) : ''}">${a ? ecartTxt(a.ecartRef) : '—'}</td><td class="st-${a ? jrnCls(a.comparaison.code) : ''}"><small>${a ? (a.comparaison.texte) : 'bond absent'}</small></td><td><button class="btn btn-xs jrn-voir">Analyser</button> <button class="btn btn-xs btn-ghost jrn-suppr" title="Supprimer ce journal" aria-label="Supprimer ce journal">✕</button></td></tr>`);
    }
    poser(box, [h, html`</tbody></table>`]);
    $$('.jrn-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        jrnChoisi = b.closest('tr').dataset.id;
        jrnListe();
      })
    );
    $$('.jrn-suppr', box).forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.closest('tr').dataset.id;
        const j = js.find((x) => x.id === id);
        if (!confirm(`Supprimer le journal « ${j.nom} » (${j.points.length.toLocaleString('fr-FR')} lignes) du projet ?`)) return;
        pushHistory();
        majMesures({ journaux: js.filter((x) => x.id !== id) });
        jrnListe();
        jrnResume();
        renderInspector();
      })
    );
    jrnAnalyse(jrnChoisi);
  }
  /** Graphe du RSL dans le temps : enveloppe min / max, niveau de référence, calcul, seuil de la liaison. */
  function jrnSerieSvg(j, a) {
    const W = 640, H = 210, m = { g: 44, d: 10, h: 10, b: 30 };
    const serie = MES.serieJournal(j, 600);
    const duree = j.points[j.points.length - 1][0] + j.periodeS;
    const lignes = [a.ref, a.calcDbm, a.seuilLienDbm].filter(Number.isFinite);
    const lo = Math.floor(Math.min(...serie.map((x) => x.min), ...lignes) / 10) * 10;
    const hi = Math.ceil((Math.max(...serie.map((x) => x.max), ...lignes) + 2) / 10) * 10;
    const X = (t) => m.g + (t / duree) * (W - m.g - m.d);
    const Y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.h - m.b);
    let ax = '';
    for (let v = lo; v <= hi; v += 10) ax += `<line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    const jours = duree / 86400;
    const pasJ = jours <= 2 ? 0.25 : jours <= 14 ? 1 : jours <= 62 ? 7 : 30;
    const t0 = MES.lireInstant(a.debut);
    for (let t = 0; t <= duree; t += pasJ * 86400) ax += `<line x1="${X(t)}" y1="${m.h}" x2="${X(t)}" y2="${H - m.b}" class="dt-grille"/><text x="${X(t)}" y="${H - m.b + 12}" text-anchor="middle">${dateTxt(MES.texteInstant(t0 + t).slice(0, pasJ < 1 ? 16 : 10)).replace(/\/\d{4}/, '')}</text>`;
    const larg = Math.max(0.6, (W - m.g - m.d) / Math.max(serie.length, 1));
    const env = serie.map((x) => `<rect x="${X(x.t).toFixed(1)}" y="${Y(x.max).toFixed(1)}" width="${larg.toFixed(2)}" height="${Math.max(0.6, Y(x.min) - Y(x.max)).toFixed(1)}"/>`).join('');
    // Étiquette du calcul à gauche, des autres à droite : lisibles même quand la référence mesurée et le calcul coïncident
    const ligne = (v, cls, txt, gauche) => (Number.isFinite(v) ? `<line x1="${m.g}" y1="${Y(v)}" x2="${W - m.d}" y2="${Y(v)}" class="${cls}"/><text x="${gauche ? m.g + 3 : W - m.d - 2}" y="${Y(v) - 3}" text-anchor="${gauche ? 'start' : 'end'}" class="${cls}-t">${txt}</text>` : '');
    return `<svg class="dt-graphe jrn-serie" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="RSL du journal dans le temps">${ax}<g class="jrn-env">${env}</g>${ligne(a.calcDbm, 'jrn-calc', 'calcul ciel clair', true)}${ligne(a.ref, 'jrn-ref', 'référence mesurée')}${ligne(a.seuilLienDbm, 'jrn-seuil', 'seuil de la liaison')}<text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">RSL (dBm)</text></svg>`;
  }
  /** Graphe des pourcentages de temps (ou d'intervalles) où la profondeur A est dépassée, mesure et P.530. */
  function jrnCourbesSvg(a) {
    const W = 380, H = 270, m = { g: 50, d: 10, h: 10, b: 32 };
    const L0 = -4, L1 = 2;
    const A1 = a.As[a.As.length - 1];
    const X = (A) => m.g + (A / A1) * (W - m.g - m.d);
    const Y = (p) => H - m.b - ((Math.max(L0, Math.min(L1, Math.log10(p))) - L0) / (L1 - L0)) * (H - m.h - m.b);
    let ax = '';
    for (let l = L0; l <= L1; l++) ax += `<line x1="${m.g}" y1="${Y(10 ** l)}" x2="${W - m.d}" y2="${Y(10 ** l)}" class="dt-grille"/><text x="${m.g - 4}" y="${Y(10 ** l) + 3}" text-anchor="end">${{ '-4': '0,0001', '-3': '0,001', '-2': '0,01', '-1': '0,1', 0: '1', 1: '10', 2: '100' }[l]}</text>`;
    const pasA = A1 > 40 ? 10 : 5;
    for (let A = 0; A <= A1; A += pasA) ax += `<line x1="${X(A)}" y1="${m.h}" x2="${X(A)}" y2="${H - m.b}" class="dt-grille"/><text x="${X(A)}" y="${H - m.b + 12}" text-anchor="middle">${A}</text>`;
    const trace = (vals, cls) => {
      let d = '';
      let lev = true;
      vals.forEach((p, i) => {
        if (!(p > 0)) return void (lev = true);
        d += `${lev ? 'M' : 'L'}${X(a.As[i]).toFixed(1)},${Y(p).toFixed(1)}`;
        lev = false;
      });
      return d ? `<path d="${d}" class="${cls}"/>` : '';
    };
    let h = ax;
    if (a.courbe) h += trace(a.courbe.map((x) => x.totalAn), 'jrn-p530-an') + trace(a.courbe.map((x) => x.totalMois), 'jrn-p530');
    h += trace(a.pPeriode, 'jrn-mes-periode') + trace(a.pMois, 'jrn-mes');
    h += a.pMois.map((p, i) => (p > 0 && a.As[i] >= MES.A_MIN_COMPARAISON ? `<circle cx="${X(a.As[i]).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="1.8" class="jrn-mes-pt"><title>${a.As[i]} dB : ${pctTxt(p)} % (${a.nMois[i]} ${a.genre === 'echantillons' ? 'échantillon(s)' : 'intervalle(s)'})</title></circle>` : '')).join('');
    if (Number.isFinite(a.margeLien) && a.margeLien > 0 && a.margeLien <= A1) h += `<line x1="${X(a.margeLien)}" y1="${m.h}" x2="${X(a.margeLien)}" y2="${H - m.b}" class="jrn-seuil"/><text x="${X(a.margeLien) - 3}" y="${m.h + 9}" text-anchor="end" class="jrn-seuil-t">marge</text>`;
    const y = a.genre === 'echantillons' ? '% du temps' : '% des intervalles (majorant)';
    return `<svg class="dt-graphe jrn-courbes" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Distribution des évanouissements">${h}<text x="${(m.g + W - m.d) / 2}" y="${H - 4}" text-anchor="middle">profondeur d’évanouissement A (dB)</text><text x="11" y="${(m.h + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 11 ${(m.h + H - m.b) / 2})">${y} où A est dépassée</text></svg>`;
  }
  /** Analyse d'un journal : niveau, distribution comparée à la P.530, compteurs G.826. */
  function jrnAnalyse(id) {
    const box = $('#jrn-analyse');
    if (!box) return;
    const j = id && mesJournaux().find((x) => x.id === id);
    const a = j && MOT.comparaisonJournal(j);
    if (!a) return void poser(box, '');
    stat(a.genre === 'echantillons' ? 'jrn_analyse_ech' : 'jrn_analyse');
    const ech = a.genre === 'echantillons';
    const unite = ech ? 'échantillons' : 'intervalles';
    const h = [html`<div class="calc-group-title">Analyse : ${(j.nom)}${a.nom ? ' · ' + (a.nom) + ', reçu à ' + (a.recepteur) : ''}</div>`];
    h.push(html`<p class="small-muted">${a.n.toLocaleString('fr-FR')} ${unite} au pas de ${periodeTxt(a.periodeS)}, du ${dateTxt(a.debut.slice(0, 16))} au ${dateTxt(a.fin.slice(0, 16))} (${fmt(a.dureeJours, a.dureeJours < 10 ? 1 : 0)} jours, couverture ${fmt(a.couverture * 100, 0)} %). Mois ${a.moisPartiels ? 'tous partiels (moins de la moitié couverte) : courbe du mois le plus défavorable indicative' : 'retenus : ' + a.mois.filter((x) => x.retenu).map((x) => x.mois.replace(/^(\d{4})-(\d{2})$/, '$2/$1')).join(', ')}.</p>`);
    if (a.calcDbm === null) h.push(html`<div class="verdict">Le bond n’a pas de bilan calculé : comparaison impossible.</div>`);
    else {
      h.push(html`<div class="verdict ${verdictCls(a.niveau.code)}">Niveau de référence ${fmt(a.ref, 1)} dBm (médiane des ${{ echantillons: 'échantillons', moyens: 'RSL moyens', maximums: 'RSL maximums', minimums: 'RSL minimums : sous-estimée' }[a.refSource]}) · calcul en ciel clair ${fmt(a.calcDbm, 1)} dBm · écart ${ecartTxt(a.ecartRef)} : ${(a.niveau.texte)}.</div>`);
      h.push(html`<div class="verdict ${jrnCls(a.comparaison.code)}">Évanouissement le plus profond ${fmt(a.Amax, 1)} dB (marge de la liaison ${fmt(a.margeLien, 1)} dB${a.sousSeuil ? ` ; ${a.sousSeuil.toLocaleString('fr-FR')} ${unite} sous le seuil` : ''}) · ${(a.methode)}, p0 = ${fmt(a.p0Calc, 3)} %${a.comparaison.deltaDb !== null && a.comparaison.deltaDb !== undefined ? ` · écart des courbes ${ecartTxt(a.comparaison.deltaDb)}, p0 équivalent ${fmt(a.comparaison.p0Eq, 3)} %` : ''} : ${(a.comparaison.texte)}.</div>`);
    }
    if (a.uas) h.push(html`<div class="verdict">Compteurs UIT-T G.826 sur ${a.uas.intervalles.toLocaleString('fr-FR')} intervalles : ${a.uas.uasS.toLocaleString('fr-FR')} s indisponibles (UAS), soit ${pctTxt(a.uas.indispoPct)} % du temps observé${a.calcDbm !== null ? ` ; calcul : ${pctTxt(a.indispoMoisCalcPct)} % au mois le plus défavorable, ${pctTxt(a.indispoCalcPct)} % sur l’année` : ''}${a.uas.esr !== null ? ` · ESR ${pctTxt(a.uas.esr * 100)} %` : ''}${a.uas.sesr !== null ? ` · SESR ${pctTxt(a.uas.sesr * 100)} %` : ''}.${a.dureeJours < 365 ? ' Moins d’un an observé : l’indisponibilité mesurée se compare au mois le plus défavorable plutôt qu’à l’année.' : ''}</div>`);
    if (a.diversite) h.push(html`<p class="small-muted">Bond protégé par diversité : la courbe calculée est celle d’un récepteur seul (le journal doit être celui du récepteur principal).</p>`);
    h.push(html`<div class="inline dt-graphes" style="gap:14px;flex-wrap:wrap;align-items:flex-start">${brut(jrnSerieSvg(j, a))}${brut(jrnCourbesSvg(a))}</div>`);
    h.push(html`<p class="small-muted">À gauche : ${ech ? 'RSL échantillonné' : 'enveloppe des RSL minimum et maximum de chaque intervalle'} dans le temps ; traits : calcul en ciel clair, niveau de référence mesuré, seuil de la modulation la plus robuste. À droite (échelle logarithmique) : part ${ech ? 'du temps' : 'des intervalles'} où la profondeur A est dépassée, sur toute la période (gris) et au <b>mois le plus défavorable</b> observé (bleu, points comparés au-delà de ${MES.A_MIN_COMPARAISON} dB) ; P.530 au mois le plus défavorable (orange, trajets multiples et pluie) et sur l’année (orange pointillé). La pente de 10 dB par décade des évanouissements profonds est celle des trajets multiples (loi de Rayleigh).${ech ? '' : ' Intervalles : la courbe mesurée est un majorant ; si la courbe orange passe nettement au-dessus, le calcul est pessimiste.'}</p>`);
    h.push(html`<div class="btn-row"><button class="btn btn-xs" id="jrn-export">Exporter les courbes</button></div>`);
    poser(box, h);
    $('#jrn-export').addEventListener('click', () => {
      telechargerTexte(nomFichierProjet() + '-' + j.nom.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '-courbes.csv', MES.ecrireJournalCsv(a));
      log(`Journal « ${j.nom} » : courbes mesurées et calculées exportées.`, 'ok');
    });
  }
  /** Section « Journaux de supervision » du bilan d'un bond FH (sens affiché). */
  function journauxBilanHtml(l, dir) {
    const js = mesJournaux().filter((j) => j.lien === l.id);
    if (!js.length) return '';
    const ici = js.filter((j) => j.sens === dir);
    const h = [html`<div class="calc-group-title">Journaux de supervision (distribution des évanouissements)</div>`];
    if (!ici.length) h.push(html`<p class="small-muted">Aucun journal dans ce sens (${js.length} dans l’autre sens).</p>`);
    for (const j of ici) {
      const a = MOT.comparaisonJournal(j);
      if (!a) continue;
      h.push(html`<div class="verdict ${jrnCls(a.comparaison.code)}">${(j.nom)} : ${a.n.toLocaleString('fr-FR')} ${a.genre === 'echantillons' ? 'échantillons' : 'intervalles'} sur ${fmt(a.dureeJours, a.dureeJours < 10 ? 1 : 0)} jours · référence ${ecartTxt(a.ecartRef)} du calcul · évanouissement max ${fmt(a.Amax, 1)} dB${a.uas ? ` · UAS ${pctTxt(a.uas.indispoPct)} %` : ''} : ${(a.comparaison.texte)}.</div>`);
    }
    return html`${h}${html`<div class="btn-row"><button class="btn btn-xs jrn-ouvrir" data-lien="${(l.id)}">Journaux de supervision…</button></div>`}`;
  }

  return { mesResume, openMesures, dessinerParcours, dtResume, activerRecalage, openParcours, mesuresBilanHtml, jrnResume, openJournaux };
  };
})(window);
