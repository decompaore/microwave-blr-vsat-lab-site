/* =====================================================================
 * ui/catalogues.js — catalogues constructeurs (phase 4)
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre « antennes et radios » : antennes et fiches radio du poste (catalogue.js), équipements du projet,
 * modification, duplication, exports, catalogue de démonstration, contrôle ± 0,5 dB des fiches.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.catalogues = function (ctx) {
  const { S, $, $$, html, joindre, poser, fmt, catChangees, changer, log, openDialog, openDocs, pushHistory, stat, toast } = ctx;
  /* ------------------------------------------------------------------
   * Catalogues constructeurs (catalogue.js) : antennes importées sur le poste
   * ------------------------------------------------------------------ */
  const CAT = MBV.Catalogue;
  async function catResume() {
    const el = $('#cat-resume');
    if (!el) return;
    if (!CAT || !CAT.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder un catalogue sur le poste.';
      return;
    }
    try {
      const l = await CAT.Stock.liste();
      const r = await CAT.Stock.radios.liste();
      const fab = [...new Set(l.concat(r).map((a) => a.fabricant || '?'))].slice(0, 4).join(', ');
      el.textContent = l.length || r.length ? `Catalogue du poste : ${l.length} antenne(s)${r.length ? ` et ${r.length} fiche(s) radio` : ''} (${fab}).` : 'Aucune antenne de constructeur sur ce poste.';
    } catch (e) {
      el.textContent = 'Catalogue indisponible : ' + e.message + '.';
    }
  }
  function openCatalogues() {
    openDialog(
      'Catalogues constructeurs : antennes et radios',
      `<div class="mnt">
      <p>Importez les <b>fichiers d’antennes</b> fournis par les constructeurs : format Planet <code>.msi</code> (ou <code>.pln</code>), format NSMA <code>.ant</code> / <code>.nsm</code>, ou une <b>archive .zip</b> qui en contient plusieurs. Le simulateur lit le gain, la fréquence, les ouvertures et les <b>diagrammes de rayonnement</b> (copolarisation et polarisation croisée). <a href="#" id="cat-aide">Où trouver ces fichiers ?</a></p>
      <p>Les <b>fiches radio</b> (seuil de réception à TEB 10⁻⁶, puissance d’émission et débit pour chaque largeur de canal et chaque modulation ; Kn et XPIF) s’importent en <code>.csv</code> ou <code>.json</code> : remplissez le <a href="#" id="cat-modele">modèle de fiche (CSV)</a> avec la documentation du constructeur. Tous ces fichiers restent <b>sur ce poste</b>, sans aucun envoi.</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="cat-import">Importer des antennes ou des fiches radio…</button><button class="btn btn-xs btn-ghost" id="cat-demo" title="Trois antennes et deux fiches radio fabriquées par le simulateur (valeurs typiques, pas celles d’un constructeur), pour s’exercer">Ajouter le catalogue de démonstration</button><input type="file" id="cat-file" multiple accept=".msi,.pln,.ant,.nsm,.adf,.txt,.zip,.csv,.json" hidden><span class="small-muted" id="cat-etat"></span></div>
      <div class="section-title" style="margin-top:10px">Équipements du projet</div>
      <div id="eq-projet" style="margin:6px 0 10px"></div>
      <div class="section-title" style="margin-top:10px">Antennes</div>
      <div id="cat-liste" style="margin:6px 0 10px"></div>
      <div id="cat-diag"></div>
      <div class="section-title" style="margin-top:10px">Fiches radio</div>
      <div id="rad-liste" style="margin:6px 0 10px"></div>
      <div id="rad-detail"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: catResume }]
    );
    $('#cat-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'catalogue');
    });
    $('#cat-modele').addEventListener('click', (e) => {
      e.preventDefault();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + CAT.MODELE_CSV], { type: 'text/csv' }));
      a.download = 'modele-fiche-radio.csv';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 500);
      log('Catalogue : modèle de fiche radio enregistré (modele-fiche-radio.csv).', 'info');
    });
    $('#cat-import').addEventListener('click', () => $('#cat-file').click());
    $('#cat-demo').addEventListener('click', () => ajouterDemo());
    $('#cat-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCatalogue(files);
    });
    catRafraichir();
  }
  /**
   * Catalogue de démonstration (phase 4, étape 6) : antennes et fiches radio fabriquées par le simulateur,
   * enregistrées sur le poste (une version déjà présente et modifiée n'est pas écrasée).
   */
  async function ajouterDemo() {
    const etat = $('#cat-etat');
    if (!CAT || !CAT.Stock.disponible()) return toast('Ce navigateur ne permet pas de garder un catalogue sur le poste.', 'warn');
    try {
      const D = CAT.demonstration();
      const dejaA = await CAT.Stock.liste();
      const dejaR = await CAT.Stock.radios.liste();
      let n = 0;
      for (const a of D.antennes)
        if (!dejaA.some((x) => x.id === a.id)) {
          await CAT.Stock.enregistrer(a);
          CAT.magasin.ajouter(a);
          n++;
        }
      for (const r of D.radios)
        if (!dejaR.some((x) => x.id === r.id)) {
          await CAT.Stock.radios.enregistrer(r);
          CAT.magasin.ajouterRadio(r);
          n++;
        }
      stat('cat_demo');
      const txt = n ? `Catalogue de démonstration : ${n} équipement(s) ajouté(s) sur ce poste (valeurs typiques, pas celles d’un constructeur).` : 'Catalogue de démonstration déjà présent sur ce poste.';
      if (etat) etat.textContent = txt;
      log(txt, 'ok');
      catChangees();
      catRafraichir();
    } catch (e) {
      if (etat) etat.textContent = e.message;
    }
  }
  /** Relit les trois listes de la fenêtre des catalogues. */
  function catRafraichir() {
    catListe();
    radListe();
    eqProjet();
  }
  /** Enregistre un texte dans un fichier téléchargé. */
  function catTelecharger(nom, texte, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texte], { type }));
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }
  const genreTxt = (g) => (g === 'antenne' ? 'antenne' : 'fiche radio');
  /**
   * Après la modification d'un équipement du poste : si le projet en garde une copie différente,
   * proposer de la remplacer (sinon le calcul garde la copie du projet).
   */
  function proposerMajProjet(genre, x) {
    const p = CAT.duProjet(S.topo, genre, x.id);
    if (!p || CAT.empreinte(p) === CAT.empreinte(x)) return;
    if (!confirm(`Le projet en cours garde sa propre copie de cette ${genreTxt(genre)} (« ${x.id} »). Remplacer aussi la copie du projet par la version modifiée ?\n\nSinon, le calcul du projet continue d’utiliser sa copie.`)) return;
    pushHistory();
    CAT.garderDansProjet(S.topo, genre, x);
    log(`Projet : copie de la ${genreTxt(genre)} « ${x.id} » mise à jour depuis le catalogue du poste.`, 'ok');
  }
  /** Enregistre sur le poste un équipement modifié ou dupliqué, puis recalcule. */
  async function catGarder(genre, x, quoi) {
    if (genre === 'antenne') {
      await CAT.Stock.enregistrer(x);
      CAT.magasin.ajouter(x);
    } else {
      await CAT.Stock.radios.enregistrer(x);
      CAT.magasin.ajouterRadio(x);
    }
    log(`Catalogue : ${genreTxt(genre)} « ${x.id} » ${quoi}.`, 'ok');
    proposerMajProjet(genre, x);
    catChangees();
    catRafraichir();
  }
  /** Duplique un équipement du poste sous un autre nom de modèle. */
  async function catDupliquer(genre, x) {
    const nom = prompt(`Nom du nouveau modèle (copie de « ${x.modele} ») :`, x.modele + ' (copie)');
    if (nom === null) return;
    try {
      const c = CAT.dupliquer(x, nom);
      const deja = genre === 'antenne' ? await CAT.Stock.liste() : await CAT.Stock.radios.liste();
      if (deja.some((y) => y.id === c.id)) throw new Error(`« ${c.id} » existe déjà sur ce poste`);
      await catGarder(genre, c, `créée (copie de « ${x.id} »)`);
    } catch (e) {
      toast('Duplication impossible : ' + e.message, 'error');
    }
  }
  /**
   * Équipements utilisés par le projet en cours, comparés au catalogue du poste : copie identique,
   * différente (le calcul utilise celle du projet), ou absente du poste (projet reçu d'un autre poste).
   */
  function eqProjet() {
    const box = $('#eq-projet');
    if (!box || !CAT) return;
    CAT.completer(S.topo);
    const l = CAT.etatEquipements(S.topo);
    const sans = S.topo.settings.sansEquipements ? html` <b>Réglage du projet : fichier enregistré sans ces équipements.</b>` : '';
    if (!l.length) {
      poser(box, html`<p class="small-muted">Le projet n’utilise aucune antenne ni fiche radio de constructeur.${sans}</p>`);
      return;
    }
    const ETAT = {
      identique: 'identique à celle du poste',
      differente: html`<span class="t-warn">différente de celle du poste</span> (le calcul utilise celle du projet)`,
      'absente-poste': html`<span class="t-warn">absente de ce poste</span> (copie du projet utilisée)`,
      'poste-seul': 'sur le poste, copiée à l’enregistrement',
      manquante: html`<span class="t-err">absente du projet et du poste</span> : modèle générique`,
    };
    poser(box, html`<table class="data-table mnt-table eq-table"><thead><tr><th>Type</th><th>Équipement</th><th>Copie du projet</th><th></th></tr></thead><tbody>${l
      .map((e) => {
        const b = [];
        if (e.etat === 'differente') b.push(html`<button class="btn btn-xs eq-reprendre" title="Remplacer la copie du projet par la version du poste (les résultats peuvent changer)">Reprendre celle du poste</button>`, html`<button class="btn btn-xs btn-ghost eq-poste" title="Remplacer la version du poste par la copie du projet">Copier sur le poste</button>`);
        if (e.etat === 'absente-poste') b.push(html`<button class="btn btn-xs eq-poste" title="Ajouter cet équipement au catalogue de ce poste, pour d’autres projets">Ajouter au poste</button>`);
        return html`<tr data-id="${(e.id)}" data-genre="${e.genre}" class="eq-ligne"><td>${e.genre === 'antenne' ? 'Antenne' : 'Fiche radio'}</td><td>${(e.id)}</td><td>${ETAT[e.etat]}</td><td>${joindre(b, ' ')}</td></tr>`;
      })
      }</tbody></table><div class="small-muted">Le fichier du projet garde une copie de ces équipements : il donne les mêmes résultats sur tous les postes, sans import.${sans}</div>`);
    const de = (b) => {
      const tr = b.closest('tr');
      return l.find((x) => x.id === tr.dataset.id && x.genre === tr.dataset.genre);
    };
    $$('.eq-reprendre', box).forEach((b) =>
      b.addEventListener('click', () => {
        const e = de(b);
        pushHistory();
        CAT.garderDansProjet(S.topo, e.genre, e.poste);
        log(`Projet : copie de la ${genreTxt(e.genre)} « ${e.id} » remplacée par celle du poste.`, 'ok');
        changer('catalogue', { keepInspector: true });
        eqProjet();
      })
    );
    $$('.eq-poste', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const e = de(b);
        if (e.poste && !confirm(`Remplacer la ${genreTxt(e.genre)} « ${e.id} » du poste par la copie du projet ?`)) return;
        try {
          await catGarder(e.genre, e.projet, e.poste ? 'remplacée sur le poste par la copie du projet' : 'ajoutée au poste depuis le projet');
        } catch (err) {
          toast('Enregistrement impossible : ' + err.message, 'error');
        }
      })
    );
  }
  /** Liste des fiches radio du poste ; clic : tableau des modulations. */
  async function radListe() {
    const box = $('#rad-liste');
    if (!box || !CAT || !CAT.Stock.disponible()) return;
    let l;
    try {
      l = await CAT.Stock.radios.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune fiche radio sur ce poste.</p>`);
      poser($('#rad-detail'), '');
      return;
    }
    const rs = l.map((f) => {
      try {
        return CAT.radioDeFiche(f);
      } catch (e) {
        return new CAT.Radio(f);
      }
    });
    const bandes = (r) => (r.bandes.length ? r.bandes.map((b) => `${fmt(b.minGHz, 3)} – ${fmt(b.maxGHz, 3)}`).join(', ') : 'toutes');
    poser(box, html`<table class="data-table mnt-table rad-table"><thead><tr><th>Fabricant</th><th>Modèle</th><th>Bandes (GHz)</th><th>Canaux (MHz)</th><th>Modulations</th><th>XPIF</th><th></th></tr></thead><tbody>${rs
      .map((r) => {
        const ms = [...new Set(Object.values(r.canaux).flat().map((m) => m.id))];
        return html`<tr data-id="${(r.id)}" class="rad-ligne" title="Afficher les seuils"><td>${(r.fabricant || '—')}</td><td>${(r.modele)}</td><td class="num">${bandes(r)}</td><td class="num">${r.largeurs().join(', ')}</td><td>${(ms[0])} → ${(ms[ms.length - 1])} (${ms.length})</td><td class="num">${Number.isFinite(r.xpifDb) ? fmt(r.xpifDb, 0) + ' dB' : '—'}</td><td class="cat-actions"><button class="btn btn-xs btn-ghost rad-modif" title="Modifier les seuils, puissances, débits, Kn, bandes et XPIF">Modifier</button><button class="btn btn-xs btn-ghost rad-dupl" title="Créer une copie sous un autre nom de modèle">Dupliquer</button><button class="btn btn-xs btn-ghost rad-export" title="Enregistrer cette fiche en CSV (format du modèle)">Exporter</button><button class="btn btn-xs btn-ghost rad-suppr" title="Supprimer cette fiche du poste">Supprimer</button></td></tr>`;
      })
      }</tbody></table><div class="small-muted">Total : ${rs.length} fiche(s). Cliquez sur une ligne pour voir ses seuils. Pour l’utiliser dans un bond, choisissez-la dans les paramètres de l’ODU ou de la Full-Outdoor (« Fiche radio »).</div>`);
    $$('.rad-ligne', box).forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.cat-actions')) return;
        const r = rs.find((x) => x.id === tr.dataset.id);
        if (r) radDetail(r);
      })
    );
    const radDe = (b) => rs.find((x) => x.id === b.closest('tr').dataset.id);
    $$('.rad-modif', box).forEach((b) => b.addEventListener('click', () => radModifier(radDe(b))));
    $$('.rad-dupl', box).forEach((b) => b.addEventListener('click', () => catDupliquer('radio', radDe(b))));
    $$('.rad-export', box).forEach((b) =>
      b.addEventListener('click', () => {
        const r = radDe(b);
        const nom = `${r.fabricant ? r.fabricant + '-' : ''}${r.modele}`.replace(/[^\p{L}\p{N}_.-]+/gu, '_') + '.csv';
        catTelecharger(nom, '\uFEFF' + CAT.ecrireRadiosCsv([r]), 'text/csv');
        log(`Catalogue : fiche radio « ${r.id} » exportée (${nom}).`, 'info');
      })
    );
    $$('.rad-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la fiche radio « ${id} » de ce poste ?`)) return;
        try {
          await CAT.Stock.radios.supprimer(id);
          CAT.magasin.retirerRadio(id);
          log(`Catalogue : fiche radio ${id} supprimée de ce poste.`, 'info');
          catChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        radListe();
        eqProjet();
      })
    );
  }
  /** Lecture d'un nombre saisi (virgule admise) ; vide → undefined. */
  const nbSaisi = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim();
    return t === '' ? undefined : Number(t.replace(/\s/g, '').replace(',', '.'));
  };
  const nbAff = (x) => (Number.isFinite(x) ? String(x).replace('.', ',') : '');
  /** Formulaire de modification d'une fiche radio du poste (mêmes contrôles qu'à l'import). */
  function radModifier(r) {
    const box = $('#rad-detail');
    if (!box || !r) return;
    const bandesTxt = r.bandes.map((b) => `${nbAff(b.minGHz)} – ${nbAff(b.maxGHz)}`).join(' ; ');
    poser(box, [html`<div class="section-title">Modifier la fiche radio : ${(r.id)}</div>
      <div class="rad-form">
      <div class="field"><label>Fabricant</label><input type="text" class="rad-f-fab" value="${(r.fabricant || '')}"></div>
      <div class="field"><label>Modèle</label><input type="text" class="rad-f-mod" value="${(r.modele)}"></div>
      <div class="field"><label>Bandes (GHz)</label><input type="text" class="rad-f-bandes" value="${(bandesTxt)}" placeholder="7,125 – 8,5 ; 10,7 – 11,7 (vide : toutes)"></div>
      <div class="field"><label>XPIF</label><div class="inline"><input type="text" class="rad-f-xpif" value="${nbAff(r.xpifDb)}" placeholder="vide : valeur du simulateur"><span class="unit">dB</span></div></div>`,
      r
        .largeurs()
        .map(
          (c) => html`<div class="calc-group-title">Canal de ${c} MHz</div><table class="data-table rad-seuils rad-edit" data-canal="${c}"><thead><tr><th>Modulation</th><th>Seuil (dBm)</th><th>Puissance max (dBm)</th><th>Débit (Mbit/s)</th><th>Kn</th><th title="Gain système publié (puissance − seuil) : contrôle à ± 0,5 dB">Gain système (dB)</th></tr></thead><tbody>${r
            .canal(c)
            .map((m) => html`<tr data-mod="${(m.id)}" data-bits="${m.bits}"><td>${(m.id)}</td>${['seuilDbm', 'ptxDbm', 'debitMbps', 'kn', 'gainSysDb'].map((k) => html`<td><input type="text" class="rad-v" data-k="${k}" value="${nbAff(m[k])}" size="7"></td>`)}</tr>`)
            }</tbody></table>`
        ),
      html`<div class="inline" style="margin-top:8px"><button class="btn btn-xs btn-accent rad-f-ok">Enregistrer</button><button class="btn btn-xs btn-ghost rad-f-annuler">Annuler</button><span class="small-muted rad-f-etat"></span></div>
      <p class="small-muted">L’identifiant « ${(r.id)} » est conservé (les projets qui utilisent cette fiche la retrouvent). Pour ajouter ou retirer une modulation ou un canal : exportez la fiche en CSV, modifiez-la dans un tableur, puis importez-la de nouveau.</p></div>`]);
    $('.rad-f-annuler', box).addEventListener('click', () => radDetail(r));
    $('.rad-f-ok', box).addEventListener('click', async () => {
      const etat = $('.rad-f-etat', box);
      try {
        const bandes = [];
        for (const t of $('.rad-f-bandes', box).value.split(/[;\n]/).map((x) => x.trim()).filter(Boolean)) {
          const m = /^([\d.,]+)\s*[-–—à]\s*([\d.,]+)$/.exec(t);
          if (!m) throw new Error(`bande « ${t} » illisible (attendu : 7,125 – 8,5)`);
          bandes.push({ minGHz: nbSaisi(m[1]), maxGHz: nbSaisi(m[2]) });
        }
        const canaux = {};
        $$('.rad-edit', box).forEach((tb) => {
          canaux[tb.dataset.canal] = $$('tr[data-mod]', tb).map((tr) => {
            const m = { id: tr.dataset.mod, bits: Number(tr.dataset.bits) };
            $$('.rad-v', tr).forEach((i) => {
              const v = nbSaisi(i.value);
              if (v !== undefined) m[i.dataset.k] = v;
            });
            return m;
          });
        });
        const x = nbSaisi($('.rad-f-xpif', box).value);
        const n = CAT.modifierRadio(r, { fabricant: $('.rad-f-fab', box).value.trim() || undefined, modele: $('.rad-f-mod', box).value.trim(), bandes, xpifDb: x, canaux });
        await catGarder('radio', n, 'modifiée');
        radDetail(n);
      } catch (e) {
        etat.textContent = 'Refusé : ' + e.message.replace(/^fiche « [^»]*» : /, '') + '.';
      }
    });
  }
  /** Seuils, puissances et débits d'une fiche radio, par largeur de canal. */
  function radDetail(r) {
    const box = $('#rad-detail');
    if (!box) return;
    const v = (x, d, u) => (Number.isFinite(x) ? fmt(x, d) + u : '—');
    const sg = (x) => (Number.isFinite(x) ? (x > 0 ? '+' : '') + fmt(x, 1) + ' dB' : '—');
    // Contrôle ± 0,5 dB du gain système publié (phase 4, étape 5) et comparaison indicative au modèle générique
    stat('rad_detail');
    const ctl = CAT.controleGainSysteme(r);
    const tol = fmt(CAT.TOLERANCE_DB, 1);
    const avecGs = ctl.n > 0;
    poser(box, [html`<div class="section-title">Fiche radio : ${r.fabricant || ''} ${r.modele}</div>`,
      html`<p class="small-muted rad-controle">${avecGs ? (ctl.ko ? html`<span class="t-warn">Gain système de la documentation : ${ctl.ko} écart(s) de plus de ${tol} dB avec puissance − seuil sur ${ctl.n}</span> (écart max ${fmt(ctl.ecartMax, 2)} dB) : vérifiez la saisie.` : html`<span class="t-ok">Gain système de la documentation conforme à ± ${tol} dB</span> (${ctl.n} modulations, écart max ${fmt(ctl.ecartMax, 2)} dB).`) : `Gain système non fourni : ajoutez la colonne gain_systeme_db pour contrôler la saisie à ± ${tol} dB.`}</p>`,
      r
        .largeurs()
        .map((c) => {
          const g = CAT.comparerGenerique(r, c);
          const gl = (m) => (g ? g.lignes.find((x) => x.id === m.id) : null) || {};
          return html`<div class="calc-group-title">Canal de ${c} MHz</div><table class="data-table rad-seuils" data-canal="${c}"><thead><tr><th>Modulation</th><th>Seuil (TEB ${(String(r.ber || '1e-6').replace('1e-', '10⁻'))})</th><th>Puissance max</th><th>Débit</th><th>Kn</th>${avecGs ? html`<th title="Gain système publié (puissance − seuil)">Gain système</th><th title="Puissance − seuil − gain système publié">Contrôle</th>` : ''}<th title="Seuil générique du simulateur, même canal">Seuil générique</th><th title="Seuil de la fiche − seuil générique (à titre indicatif)">Fiche − générique</th></tr></thead><tbody>${r
            .canal(c)
            .map((m) => {
              const e = Number.isFinite(m.gainSysDb) && Number.isFinite(m.ptxDbm) ? m.ptxDbm - m.seuilDbm - m.gainSysDb : null;
              const x = gl(m);
              return html`<tr data-mod="${(m.id)}"><td>${(m.id)}</td><td class="num">${v(m.seuilDbm, 1, ' dBm')}</td><td class="num">${v(m.ptxDbm, 1, ' dBm')}</td><td class="num">${v(m.debitMbps, 0, ' Mbit/s')}</td><td class="num">${v(m.kn, 3, '')}</td>${avecGs ? html`<td class="num">${v(m.gainSysDb, 1, ' dB')}</td><td class="num rad-ctl ${e === null ? '' : Math.abs(e) <= CAT.TOLERANCE_DB + 1e-9 ? 't-ok' : 't-warn'}">${e === null ? '—' : sg(e)}</td>` : ''}<td class="num">${v(x.seuilGenerique, 1, ' dBm')}</td><td class="num">${sg(x.ecart)}</td></tr>`;
            })
            }</tbody></table>${g ? html`<div class="small-muted">Seuils génériques : bruit du ${(g.bande || 'récepteur')} (NF ${fmt(g.nfDb, 1)} dB) + C/N requis du simulateur. Écart à titre indicatif : le calcul utilise toujours la fiche.</div>` : ''}`;
        }),
      html`<p class="small-muted">Fichier : ${(r.fichier || '—')} (${(r.format === 'json' ? 'JSON' : 'CSV')})${Number.isFinite(r.xpifDb) ? ` · XPIF ${fmt(r.xpifDb, 1)} dB` : ''}${r.origine ? ' · ' + (r.origine) : ''}${r.modifie ? ' · modifiée le ' + (new Date(r.modifie).toLocaleDateString('fr-FR')) : ''}${(r.notes || []).length ? html`<br>Remarques : ${joindre(r.notes, ' ; ')}` : ''}</p>`]);
  }
  async function catListe() {
    const box = $('#cat-liste');
    if (!box) return;
    if (!CAT || !CAT.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder un catalogue sur le poste.</p>`);
      $('#cat-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await CAT.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune antenne sur ce poste.</p>`);
      poser($('#cat-diag'), '');
      return;
    }
    const ghz = (a) => (a.fMinMHz && a.fMaxMHz && a.fMaxMHz > a.fMinMHz ? `${fmt(a.fMinMHz / 1000, 2)} – ${fmt(a.fMaxMHz / 1000, 2)}` : fmt(a.fMHz / 1000, 3));
    poser(box, html`<table class="data-table mnt-table cat-table"><thead><tr><th>Fabricant</th><th>Modèle</th><th>Fréquence (GHz)</th><th>Gain</th><th>Ouverture H / V</th><th>Avant / arrière</th><th>Pol.</th><th>Diagrammes</th><th></th></tr></thead><tbody>${l
      .map(
        (a) =>
          html`<tr data-id="${(a.id)}" class="cat-ligne" title="Afficher le diagramme"><td>${(a.fabricant || '—')}</td><td>${(a.modele)}</td><td class="num">${ghz(a)}</td><td class="num">${fmt(a.gainDbi, 1)} dBi</td><td class="num">${Number.isFinite(a.ouvertureH) ? fmt(a.ouvertureH, 1) : '—'} / ${Number.isFinite(a.ouvertureV) ? fmt(a.ouvertureV, 1) : '—'} °</td><td class="num">${Number.isFinite(a.avantArriere) ? fmt(a.avantArriere, 0) + ' dB' : '—'}</td><td>${(a.polarisation || '—')}</td><td>${(Object.keys(a.diagrammes || {}).join(', '))}</td><td class="cat-actions"><button class="btn btn-xs btn-ghost cat-modif" title="Modifier le fabricant, le modèle, le gain, les fréquences, la polarisation">Modifier</button><button class="btn btn-xs btn-ghost cat-dupl" title="Créer une copie sous un autre nom de modèle">Dupliquer</button><button class="btn btn-xs btn-ghost cat-export" title="Enregistrer le fichier de l’antenne (.msi, ou NSMA .ant si elle a des coupes de polarisation croisée)">Exporter</button><button class="btn btn-xs btn-ghost cat-suppr" title="Supprimer cette antenne du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} antenne(s). Cliquez sur une ligne pour voir son diagramme. Pour l’utiliser dans un bond, choisissez-la dans les paramètres de l’antenne (« Modèle »).</div>`);
    $$('.cat-ligne', box).forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.cat-actions')) return;
        const f = l.find((x) => x.id === tr.dataset.id);
        if (f) catDiagramme(new CAT.Antenne(f));
      })
    );
    const antDe = (b) => new CAT.Antenne(l.find((x) => x.id === b.closest('tr').dataset.id));
    $$('.cat-modif', box).forEach((b) => b.addEventListener('click', () => catModifier(antDe(b))));
    $$('.cat-dupl', box).forEach((b) => b.addEventListener('click', () => catDupliquer('antenne', antDe(b))));
    $$('.cat-export', box).forEach((b) =>
      b.addEventListener('click', () => {
        const x = CAT.exporterAntenne(antDe(b));
        catTelecharger(x.nom, x.texte, 'text/plain');
        log(`Catalogue : antenne exportée (${x.nom}, format ${x.format === 'msi' ? 'Planet .msi' : 'NSMA'}).`, 'info');
      })
    );
    $$('.cat-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer l’antenne « ${id} » de ce poste ?`)) return;
        try {
          await CAT.Stock.supprimer(id);
          CAT.magasin.retirer(id);
          log(`Catalogue : antenne ${id} supprimée de ce poste.`, 'info');
          catChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        catListe();
        eqProjet();
      })
    );
  }
  /** Formulaire de modification d'une antenne du poste (les diagrammes ne changent pas). */
  function catModifier(a) {
    const box = $('#cat-diag');
    if (!box || !a) return;
    const ch = (cls, lab, v, unit, ph) => html`<div class="field"><label>${lab}</label><div class="inline"><input type="text" class="${cls}" value="${(v)}"${ph ? html` placeholder="${ph}"` : ''}>${unit ? html`<span class="unit">${unit}</span>` : ''}</div></div>`;
    poser(box, html`<div class="section-title">Modifier l’antenne : ${(a.id)}</div><div class="cat-form">
      ${ch('cat-f-fab', 'Fabricant', a.fabricant || '')}${ch('cat-f-mod', 'Modèle', a.modele)}${ch('cat-f-gain', 'Gain maximal', nbAff(a.gainDbi), 'dBi')}
      ${ch('cat-f-f', 'Fréquence du diagramme', nbAff(a.fMHz), 'MHz')}${ch('cat-f-fmin', 'Fréquence basse', nbAff(a.fMinMHz), 'MHz')}${ch('cat-f-fmax', 'Fréquence haute', nbAff(a.fMaxMHz), 'MHz')}
      ${ch('cat-f-pol', 'Polarisation', a.polarisation || '', '', 'V, H, double…')}${ch('cat-f-com', 'Commentaire', a.commentaire || '')}
      <div class="inline" style="margin-top:8px"><button class="btn btn-xs btn-accent cat-f-ok">Enregistrer</button><button class="btn btn-xs btn-ghost cat-f-annuler">Annuler</button><span class="small-muted cat-f-etat"></span></div>
      <p class="small-muted">L’identifiant « ${(a.id)} » est conservé. Les diagrammes de rayonnement ne se modifient pas ici : importez de nouveau le fichier du constructeur.</p></div>`);
    $('.cat-f-annuler', box).addEventListener('click', () => catDiagramme(a));
    $('.cat-f-ok', box).addEventListener('click', async () => {
      try {
        const v = (c) => $('.' + c, box).value;
        const n = CAT.modifierAntenne(a, { fabricant: v('cat-f-fab').trim(), modele: v('cat-f-mod').trim(), gainDbi: nbSaisi(v('cat-f-gain')), fMHz: nbSaisi(v('cat-f-f')), fMinMHz: nbSaisi(v('cat-f-fmin')), fMaxMHz: nbSaisi(v('cat-f-fmax')), polarisation: v('cat-f-pol').trim(), commentaire: v('cat-f-com').trim() });
        await catGarder('antenne', n, 'modifiée');
        catDiagramme(n);
      } catch (e) {
        $('.cat-f-etat', box).textContent = 'Refusé : ' + e.message.replace(/^antenne « [^»]*» : /, '') + '.';
      }
    });
  }
  /** Diagramme polaire (0 à −40 dB) de la coupe horizontale : copolarisation, et polarisation croisée si le fichier la donne. */
  function catDiagramme(a) {
    const box = $('#cat-diag');
    if (!box) return;
    const R = 120;
    const cx = 140;
    const cy = 140;
    const DYN = 40;
    const coupes = [
      [a.diagrammes.H ? 'H' : a.diagrammes.HH ? 'HH' : a.diagrammes.VV ? 'VV' : null, 'copolarisation', '#0e7490', ''],
      [a.diagrammes.HV ? 'HV' : a.diagrammes.VH ? 'VH' : null, 'polarisation croisée', '#d97706', '4 3'],
    ].filter((c) => c[0]);
    const trace = ([c, , coul, tir]) => {
      const pts = [];
      for (let ang = 0; ang <= 360; ang += 0.5) {
        const at = Math.min(DYN, a.attenuation(c, ang));
        const r = R * (1 - at / DYN);
        const th = ((ang - 90) * Math.PI) / 180;
        pts.push(`${(cx + r * Math.cos(th)).toFixed(1)},${(cy + r * Math.sin(th)).toFixed(1)}`);
      }
      return html`<polyline points="${pts.join(' ')}" fill="none" stroke="${coul}" stroke-width="1.6"${tir ? ` stroke-dasharray="${tir}"` : ''}/>`;
    };
    const cercles = [0, 10, 20, 30].map((d) => html`<circle cx="${cx}" cy="${cy}" r="${(R * (1 - d / DYN)).toFixed(1)}" fill="none" stroke="#94a3b8" stroke-width="0.6"/><text x="${cx + 3}" y="${(cy - R * (1 - d / DYN) + 10).toFixed(1)}" font-size="9" fill="#64748b">−${d} dB</text>`);
    const rayons = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((g) => {
      const th = ((g - 90) * Math.PI) / 180;
      return html`<line x1="${cx}" y1="${cy}" x2="${(cx + R * Math.cos(th)).toFixed(1)}" y2="${(cy + R * Math.sin(th)).toFixed(1)}" stroke="#cbd5e1" stroke-width="0.5"/><text x="${(cx + (R + 11) * Math.cos(th) - 8).toFixed(1)}" y="${(cy + (R + 11) * Math.sin(th) + 3).toFixed(1)}" font-size="9" fill="#64748b">${g}°</text>`;
    });
    const at = (ang) => a.attenuation(coupes[0][0], ang);
    poser(box, html`<div class="section-title">Diagramme horizontal : ${(a.fabricant || '')} ${(a.modele)}</div>
      <div class="inline" style="align-items:flex-start;gap:16px"><svg class="cat-polaire" viewBox="0 0 280 280" width="280" height="280" style="background:#fff;border-radius:6px">${cercles}${rayons}${coupes.map(trace)}</svg>
      <div class="small-muted">${coupes.map(([c, l, coul, tir]) => html`<div><span style="display:inline-block;width:22px;border-top:2px ${tir ? 'dashed' : 'solid'} ${coul};vertical-align:middle"></span> ${(l)} (coupe ${(c)})</div>`)}
      <p>Gain maximal : <b>${fmt(a.gainDbi, 1)} dBi</b> à ${fmt(a.fMHz / 1000, 3)} GHz (parabole équivalente : Ø ≈ ${fmt(a.diametreEquivalentM(), 2)} m).<br>Affaiblissement à 5° : ${fmt(at(5), 1)} dB ; à 30° : ${fmt(at(30), 1)} dB ; à 180° : ${fmt(at(180), 1)} dB.${a.diagrammes.HV || a.diagrammes.VH ? html`<br>Polarisation croisée dans l’axe : ${fmt(a.attenuation(a.diagrammes.HV ? 'HV' : 'VH', 0), 1)} dB (XPD de l’antenne).` : ''}</p>
      <p>Fichier : ${(a.fichier || '—')} (${(a.format === 'nsma' ? 'NSMA' : 'Planet .msi')})${a.commentaire ? ' — ' + (a.commentaire) : ''}${a.origine ? ' · ' + (a.origine) : ''}${a.modifie ? ' · modifiée le ' + (new Date(a.modifie).toLocaleDateString('fr-FR')) : ''}</p></div></div>`);
  }
  async function importerCatalogue(files) {
    const etat = $('#cat-etat');
    const dire = (t) => etat && (etat.textContent = t);
    dire('Lecture…');
    let n = 0;
    try {
      const { antennes, radios, ignores } = await CAT.lire(await Promise.all(files.map(async (f) => ({ nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) }))));
      for (const a of antennes) {
        a.importe = new Date().toISOString();
        await CAT.Stock.enregistrer(a);
        CAT.magasin.retirer(a.id);
        log(`Catalogue : antenne ${a.fabricant || ''} ${a.modele} importée (${fmt(a.gainDbi, 1)} dBi à ${fmt(a.fMHz / 1000, 3)} GHz, diagrammes ${Object.keys(a.diagrammes).join(', ')}).`, 'ok');
        n++;
      }
      let nr = 0;
      for (const r of radios) {
        r.importe = new Date().toISOString();
        await CAT.Stock.radios.enregistrer(r);
        CAT.magasin.retirerRadio(r.id);
        log(`Catalogue : fiche radio ${r.fabricant || ''} ${r.modele} importée (canaux ${r.largeurs().join(', ')} MHz${(r.notes || []).length ? ' ; ' + r.notes.join(' ; ') : ''}).`, 'ok');
        nr++;
      }
      for (const x of ignores) log(`Catalogue : ${x}.`, 'info');
      const quoi = nr ? `${n} antenne(s) et ${nr} fiche(s) radio importée(s)` : `${n} antenne(s) importée(s)`;
      dire(`${quoi}.${ignores.length ? ` ${ignores.length} fichier(s) non lu(s) : voir le journal.` : ''}`);
      toast(`${quoi}.`, 'ok');
      if (n || nr) catChangees();
    } catch (e) {
      dire('Refusé : ' + e.message + '.');
      log('Catalogue : ' + e.message + '.', 'error');
      toast('Import refusé : voir le journal.', 'error');
    }
    catRafraichir();
  }
  return { catResume, openCatalogues, catTelecharger };
  };
})(window);
