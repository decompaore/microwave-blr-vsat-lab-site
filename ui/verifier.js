/* =====================================================================
 * ui/verifier.js — fenêtre « Vérifier un projet reçu » (phase 6, étape 5)
 * MicroWave, BLR & VSAT Lab
 *
 * Toutes versions, sans charger le projet : intégrité, signatures des visas, recalcul de chaque indice
 * (MBV.Moteur.verifierProjet), clés publiques connues du poste, recherche d’une empreinte imprimée.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.verifier = function (ctx) {
  const { S, $, html, joindre, poser, PROJET, log, toast, stat, openDialog, serialize, revDate, sigSubtle } = ctx;
  const CLES_CONNUES = 'mbv-cles-connues';
  /** Clés publiques connues de ce poste (nom, fonction, identifiant), importées depuis les fichiers exportés par l'application. */
  function clesConnues() {
    try {
      const l = JSON.parse(localStorage.getItem(CLES_CONNUES) || '[]');
      return Array.isArray(l) ? l.filter((k) => k && /^[0-9a-f]{32}$/.test(k.id) && typeof k.nom === 'string') : [];
    } catch (e) {
      return [];
    }
  }
  function enregistrerCles(l) {
    try {
      localStorage.setItem(CLES_CONNUES, JSON.stringify(l));
    } catch (e) {
      toast('Stockage du navigateur indisponible : clés gardées le temps de la session.', 'warn');
    }
  }
  const VERIF_VERDICT = { conforme: ['t-ok', '✔ conforme'], 'a-examiner': ['t-warn', '! à examiner'], 'non-conforme': ['t-err', '✗ non conforme'], illisible: ['t-err', '✗ fichier illisible'] };
  const VERIF_SIGNE = { valide: html`<span class="t-ok">✔ signature valide</span>`, invalide: html`<span class="t-err">✗ signature invalide</span>`, 'non vérifiée': html`<span class="t-warn">signature non vérifiée</span>` };
  const verifVal = (v) => (v === null || v === undefined ? '—' : typeof v === 'number' ? String(v).replace('.', ',') : String(v));
  /** Un indice du rapport de vérification (fragment sûr : tout texte du fichier est échappé). */
  function verifIndiceHtml(x, r) {
    const [c2, t2] = VERIF_VERDICT[x.verdict];
    const contenu = x.empreinte ? html`<code>${PROJET.empreinteTxt(x.empreinte)}</code> · ${x.intacte ? html`<span class="t-ok">intact</span>` : html`<span class="t-err">modifié</span>`}` : html`<span class="t-warn">sans empreinte</span>`;
    const parties = [html`<b>Indice ${x.indice}</b> · ${PROJET.STATUT_LIBELLE[x.statut]} · ${revDate(x.date)} : <span class="${c2}">${t2}</span>
        <div class="rev-empreinte"><small>Indice visé : <code>${PROJET.empreinteTxt(x.empreinteVisee)}</code><br>Contenu figé : ${contenu}</small></div>`];
    const signature = (v) => (v.signature ? html`${VERIF_SIGNE[v.signature]}<br><small>clé ${PROJET.empreinteTxt(v.cle, true)}${v.reconnue ? html` · <span class="${v.nomConcorde ? 't-ok' : 't-err'}">clé de ${v.reconnue}</span>` : ' · clé inconnue de ce poste'}</small>` : html`<small class="small-muted">non signé</small>`);
    if (x.visas.length) parties.push(html`<table class="data-table"><thead><tr><th>Visa</th><th>Nom</th><th>Date</th><th>Signature électronique</th></tr></thead><tbody>${x.visas.map((v) => html`<tr><td>${PROJET.ROLE_LIBELLE[v.role]}</td><td>${v.nom}${v.fonction ? html`<br><small>${v.fonction}</small>` : ''}</td><td><small>${revDate(v.date)}</small></td><td>${signature(v)}</td></tr>`)}</tbody></table>`);
    else parties.push(html`<p class="small-muted">Aucun visa.</p>`);
    const au = x.authenticite;
    if (au) {
      const integrite = x.intacte ? html`<span class="t-ok">contenu intact</span>` : x.intacte === false ? html`<span class="t-err">contenu modifié</span>` : html`<span class="t-warn">non vérifiable</span>`;
      parties.push(html`<p><b>Intégrité</b> : ${integrite} · <b>Authenticité</b> : ${au.etablie ? html`<span class="t-ok">établie</span>` : html`<span class="t-warn">non établie</span>`} <small>(${au.reconnus} visa(s) sur ${au.visas} signé(s) par une clé reconnue)</small>${au.etablie ? '' : html`<br><small class="small-muted">L’empreinte prouve que le contenu n’a pas changé depuis qu’il a été scellé, pas qui l’a scellé : seule la signature d’une clé connue de ce poste établit l’identité d’un signataire.</small>`}</p>`);
      parties.push(au.notes.map((t) => html`<p class="small-muted"><small>· ${t}</small></p>`));
    }
    if (x.recalcul) {
      const rc = x.recalcul;
      const nb = rc.ecarts.length ? html`<span class="${x.problemes.some((p) => /écart/.test(p)) ? 't-err' : 't-warn'}">${rc.ecarts.length} écart(s)</span>` : html`<span class="t-ok">résultats identiques aux valeurs figées</span>`;
      parties.push(html`<p><b>Recalcul</b> : ${nb}${rc.memeMoteur ? '' : ` · moteur ${x.moteur} → ${r.moteur}`}${rc.methodesChangees.length ? ` · méthodes changées : ${rc.methodesChangees.join(', ')}` : ''}</p>`);
      if (rc.ecarts.length) parties.push(html`<table class="data-table"><thead><tr><th>Élément</th><th>Valeur</th><th>Figée</th><th>Recalculée</th></tr></thead><tbody>${rc.ecarts.slice(0, 30).map((e) => html`<tr><td>${e.quoi + ' ' + e.nom}</td><td>${e.cle || '—'}</td><td>${verifVal(e.fige)}</td><td>${verifVal(e.calcule)}</td></tr>`)}</tbody></table>${rc.ecarts.length > 30 ? html`<p class="small-muted">… et ${rc.ecarts.length - 30} autre(s).</p>` : ''}`);
      parties.push(rc.avertissements.map((a) => html`<p class="t-warn"><small>! ${a}</small></p>`));
    }
    parties.push(x.problemes.map((p) => html`<p class="t-err">✗ ${p}</p>`));
    parties.push(x.remarques.map((p) => html`<p class="t-warn">! ${p}</p>`));
    return html`<div class="verif-indice">${parties}</div>`;
  }
  /** Rapport de vérification (MBV.Moteur.verifierProjet) : fragment sûr. */
  function verifHtml(r, nom) {
    const [cls, txt] = VERIF_VERDICT[r.verdict];
    const titre = html`<div class="calc-group-title">${nom} : <span class="${cls}">${txt}</span></div>`;
    if (r.verdict === 'illisible') return html`${titre}<p class="t-err">${r.erreur}</p>`;
    const app = r.fichier.application;
    const parties = [titre, html`<p class="small-muted">« ${r.fichier.titre} » · format ${String(r.fichier.version)}${app && app.moteur ? ` · enregistré par le moteur ${app.moteur}` : ''} · vérifié par le moteur ${r.moteur} de ce poste.</p>`];
    parties.push(r.avertissements.map((a) => html`<p class="t-warn">! ${a}</p>`));
    if (r.ecartees) parties.push(html`<p class="t-err">✗ ${r.ecartees} révision(s) écartée(s) à la lecture (illisibles ou hors d’ordre).</p>`);
    if (!r.revisions.length) parties.push(html`<p class="small-muted">Aucune révision : rien n’est figé ni visé dans ce projet.</p>`);
    parties.push(r.revisions.slice().reverse().map((x) => verifIndiceHtml(x, r)));
    if (r.projet) parties.push(html`<p><b>Projet</b> : ${r.projet.derniere ? (r.projet.modifications ? `${r.projet.modifications} modification(s) depuis l’indice ${r.projet.derniere}` : `identique à l’indice ${r.projet.derniere}`) : 'aucun indice'}<br><small>Empreinte du projet tel que conçu : <code>${PROJET.empreinteTxt(r.projet.empreinte)}</code></small></p>`);
    if (r.projet && r.projet.modifications) parties.push(html`<ul class="rev-diff">${r.projet.texte.slice(0, 15).map((t) => html`<li>${t}</li>`)}</ul>`);
    return joindre(parties);
  }
  let VERIF = null; // dernier rapport : { nom, rapport }
  function verifClesHtml() {
    const l = clesConnues();
    return l.length ? html`<table class="data-table"><tbody>${l.map((k, i) => html`<tr><td>${k.nom}${k.fonction ? html` <small>(${k.fonction})</small>` : ''}</td><td><code>${PROJET.empreinteTxt(k.id, true)}</code></td><td><button class="btn btn-xs btn-ghost verif-cle-suppr" data-i="${i}" title="Oublier cette clé">✕</button></td></tr>`)}</tbody></table>` : html`<p class="small-muted">Aucune clé connue : les signatures se vérifient quand même, mais sans le nom de la personne à qui appartient la clé.</p>`;
  }
  function verifCherche() {
    const box = $('#verif-emp-res');
    const t = $('#verif-emp').value;
    if (!box) return;
    if (!t.trim()) return void poser(box, '');
    if (!PROJET.lireEmpreinteSaisie(t)) return void poser(box, html`<span class="t-err">Empreinte illisible : 8 à 64 caractères hexadécimaux (0-9, a-f).</span>`);
    if (!VERIF) return void poser(box, html`<span class="small-muted">Vérifiez d’abord un projet.</span>`);
    const res = MBV.Moteur.chercherEmpreinte(VERIF.rapport, t);
    if (res.length) stat('verif_empreinte');
    poser(box, res.length ? html`<span class="t-ok">✔ Correspond à : ${res.map((x) => `${x.genre === 'projet (dossier de travail)' ? 'projet tel que conçu (document de travail)' : x.genre}${x.indice ? ` de l’indice ${x.indice} (${PROJET.STATUT_LIBELLE[x.statut]})` : ''}`).join(' ; ')}</span>` : html`<span class="t-err">✗ Aucune empreinte de « ${VERIF.nom} » ne commence ainsi : le dossier imprimé ne correspond à aucun indice de ce projet.</span>`);
  }
  async function verifLancer(json, nom) {
    const box = $('#verif-rapport');
    poser(box, html`<p class="small-muted">Vérification en cours (signatures, recalcul de chaque indice)…</p>`);
    await new Promise((ok) => setTimeout(ok, 20));
    let r;
    try {
      r = await MBV.Moteur.verifierProjet(json, { subtle: sigSubtle(), cles: clesConnues() });
    } catch (e) {
      r = { verdict: 'illisible', erreur: e.message, revisions: [], avertissements: [] };
    }
    VERIF = { nom, rapport: r, json };
    stat('verifier');
    if (!$('#verif-rapport')) return;
    poser(box, verifHtml(r, nom));
    log(`Vérification de « ${nom} » : ${VERIF_VERDICT[r.verdict][1].replace(/^\S+ /, '')}${r.revisions.length ? ` (${r.revisions.length} indice(s))` : ''}.`, r.verdict === 'conforme' ? 'ok' : 'warn');
    verifCherche();
  }
  /** Fenêtre « Vérifier un projet reçu » : ne charge ni ne modifie aucun projet. */
  function openVerifier() {
    if (S.examActive) return toast('Examen en cours : la vérification de projets n’est pas disponible.', 'warn');
    VERIF = null;
    openDialog(
      'Vérifier un projet reçu',
      `<div class="mnt revisions">
      <p>Contrôle un projet <b>sans l’ouvrir sur le canevas</b> ni le modifier. Pour chaque indice : <b>intégrité</b> du contenu figé (empreinte SHA-256), <b>signatures électroniques</b> des visas (et nom de la personne si sa clé est connue de ce poste), <b>recalcul</b> des résultats figés par le moteur de ce poste. Utile pour un dossier reçu d’un bureau d’études, d’un sous-traitant ou d’un apprenant.</p>
      <div class="inline" style="flex-wrap:wrap;gap:6px"><button class="btn btn-xs btn-accent" id="verif-fichier">Choisir un projet (.json)…</button><input type="file" id="verif-file" accept=".json" hidden><button class="btn btn-xs" id="verif-ouvert">Vérifier le projet ouvert</button></div>
      <div class="field" style="margin-top:8px"><label for="verif-emp">Empreinte d’un dossier imprimé</label><input type="text" id="verif-emp" maxlength="100" placeholder="ex. 2d71 1642 b726 b044 (8 caractères au moins)"></div>
      <div id="verif-emp-res" class="small"></div>
      <div id="verif-rapport" style="margin-top:10px"></div>
      <div class="calc-group-title" style="margin-top:12px">Clés publiques connues de ce poste</div>
      <div id="verif-cles"></div>
      <div class="inline"><button class="btn btn-xs" id="verif-cle-import" title="Fichiers .json exportés par « Exporter ma clé publique »">Importer des clés publiques…</button><input type="file" id="verif-cle-file" accept=".json" multiple hidden><span class="small-muted" id="verif-cle-msg"></span></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    const majCles = () => {
      poser($('#verif-cles'), verifClesHtml());
      document.querySelectorAll('.verif-cle-suppr').forEach((b) =>
        b.addEventListener('click', () => {
          const l = clesConnues();
          l.splice(+b.dataset.i, 1);
          enregistrerCles(l);
          majCles();
        })
      );
    };
    majCles();
    $('#verif-fichier').addEventListener('click', () => $('#verif-file').click());
    $('#verif-file').addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      let json = null;
      try {
        json = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
      } catch (e) {
        return void poser($('#verif-rapport'), verifHtml({ verdict: 'illisible', erreur: 'Fichier JSON illisible : ' + e.message }, f.name));
      }
      verifLancer(json, f.name);
    });
    $('#verif-ouvert').addEventListener('click', () => verifLancer(serialize(), S.topo.settings.title || 'projet ouvert'));
    $('#verif-emp').addEventListener('input', verifCherche);
    $('#verif-cle-import').addEventListener('click', () => $('#verif-cle-file').click());
    $('#verif-cle-file').addEventListener('change', async (ev) => {
      const l = clesConnues();
      let n = 0;
      const refus = [];
      for (const f of ev.target.files) {
        let k = null;
        try {
          k = PROJET.lireClePublique(JSON.parse((await f.text()).replace(/^\uFEFF/, '')));
        } catch (e) {
          k = null;
        }
        if (!k) refus.push(f.name);
        else if (!l.some((x) => x.id === k.id)) (l.push(k), n++);
      }
      ev.target.value = '';
      enregistrerCles(l);
      poser($('#verif-cle-msg'), html`${n} clé(s) ajoutée(s)${refus.length ? html` · <span class="t-err">non reconnue(s) : ${refus.join(', ')}</span>` : ''}`);
      majCles();
      if (VERIF && n) verifLancer(VERIF.json || serialize(), VERIF.nom);
    });
  }
  /** Dernier rapport de vérification ({ nom, rapport, json }) ou null (API des essais). */
  const verifDernier = () => VERIF;
  return { openVerifier, verifLancer, verifDernier };
  };
})(window);
