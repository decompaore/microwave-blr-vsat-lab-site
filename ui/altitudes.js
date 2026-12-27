/* =====================================================================
 * ui/altitudes.js — altitudes du terrain (MNT)
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre « Gérer les altitudes… » : tuiles SRTM / Copernicus gardées sur le poste (terrain.js), import,
 * lecture d'une altitude, téléchargement facultatif des cases manquantes (réglage du poste, jamais pendant un examen).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.altitudes = function (ctx) {
  const { S, $, $$, html, poser, esc, fmt, changer, fond, geoOf, HORIZON_Y, isSite, log, lsGetE, lsSetE, M, num, openDialog, openDocs, REF, stat, terrainEtat, toast, visibleWorld } = ctx;
  const TERRAIN = MBV.Terrain;
  const casesTexte = (l) => {
    const c = [...new Set(l.flatMap((f) => f.cases))].sort();
    return c.slice(0, 8).join(', ') + (c.length > 8 ? ` … (${c.length} cases)` : '');
  };
  async function terrainResume() {
    const el = $('#mnt-resume');
    if (!el) return;
    if (!TERRAIN || !TERRAIN.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder des altitudes sur le poste.';
      return;
    }
    try {
      const l = await TERRAIN.Stock.liste();
      el.textContent = l.length ? `${l.length} tuile(s) d’altitudes sur ce poste : ${casesTexte(l)}.` : 'Aucune tuile d’altitudes sur ce poste. Importez des tuiles SRTM ou Copernicus : elles restent sur ce poste et servent hors connexion.';
    } catch (e) {
      el.textContent = 'Altitudes indisponibles : ' + e.message + '.';
    }
  }
  function openTerrain() {
    const st = S.topo.settings;
    openDialog(
      'Altitudes du terrain (MNT)',
      `<div class="mnt">
      <p>Importez des <b>tuiles d’altitudes</b> de 1° × 1° : <b>SRTM</b> (<code>.hgt</code>, <code>.hgt.gz</code>, <code>.zip</code>) ou <b>Copernicus GLO-30</b> (GeoTIFF <code>.tif</code>). Elles restent <b>sur ce poste</b>, dans le navigateur, sans aucun envoi, et servent hors connexion. <a href="#" id="mnt-aide">Où trouver les tuiles ?</a></p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="mnt-import">Importer des tuiles…</button><input type="file" id="mnt-file" multiple accept=".hgt,.gz,.zip,.tif,.tiff" hidden><span class="small-muted" id="mnt-etat"></span></div>
      <div id="mnt-liste" style="margin:10px 0"></div>
      ${mntEnLigneHtml()}
      <div class="section-title">Altitude d’un point</div>
      <div class="inline"><label>Lat.</label><input type="number" id="mnt-lat" step="0.0001" value="${num(st.refLat, REF.lat)}" style="width:110px"><span class="unit">° N</span><label>Long.</label><input type="number" id="mnt-lon" step="0.0001" value="${num(st.refLon, REF.lon)}" style="width:110px"><span class="unit">° E</span><button class="btn btn-xs" id="mnt-lire">Lire l’altitude</button></div>
      <div id="mnt-res" class="small-muted" style="margin-top:6px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: terrainResume }]
    );
    $('#mnt-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'mnt');
    });
    $('#mnt-import').addEventListener('click', () => $('#mnt-file').click());
    $('#mnt-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerTuiles(files);
    });
    $('#mnt-lire').addEventListener('click', lireAltitude);
    brancherMntEnLigne();
    terrainListe();
  }
  /* --- Téléchargement facultatif des tuiles d'altitudes (carte façon Pathloss, étape 4) ---
   * Réglage du poste (jamais dans le projet), désactivé par défaut, absent pendant un examen ;
   * seulement sur demande (bouton), cases des sites du projet et de la zone visible. */
  const MNT_CLE = 'mbv-mnt-en-ligne';
  const MNT_URL_CLE = 'mbv-mnt-url';
  const mntEnLigneActif = () => !!TERRAIN && lsGetE(MNT_CLE) === '1' && !S.examActive;
  function mntUrl() {
    try {
      return TERRAIN.controlerUrlMnt(lsGetE(MNT_URL_CLE) || TERRAIN.URL_MNT_EN_LIGNE);
    } catch (e) {
      return TERRAIN.URL_MNT_EN_LIGNE;
    }
  }
  function mntEnLigneHtml() {
    if (!TERRAIN || !TERRAIN.Stock.disponible()) return '';
    if (S.examActive) return `<div class="section-title">Téléchargement en ligne</div><p class="small-muted">Indisponible pendant un examen.</p>`;
    const on = lsGetE(MNT_CLE) === '1';
    return `<div class="section-title">Téléchargement en ligne (ce poste)</div>
      <div class="inline"><input type="checkbox" id="mnt-enligne" ${on ? 'checked' : ''}><label for="mnt-enligne">Autoriser le téléchargement des tuiles manquantes</label></div>
      <p class="hint small-muted"><b>Envoi réseau :</b> chaque case manquante est demandée à un serveur externe (qui voit votre adresse IP et la case demandée), seulement quand vous cliquez sur le bouton ; de 2 à 10 Mo par case. Désactivé par défaut, gardé sur ce poste seulement (jamais dans le projet), absent pendant un examen. Source par défaut : <i>Terrain Tiles</i> (AWS Open Data, d’après SRTM, NASA), 30 m.</p>
      <div class="field"><label>Adresse des tuiles</label><input type="text" id="mnt-url" value="${esc(lsGetE(MNT_URL_CLE) || TERRAIN.URL_MNT_EN_LIGNE)}" spellcheck="false" ${on ? '' : 'disabled'}></div>
      <div class="inline"><button class="btn btn-xs" id="mnt-telecharger" ${on ? '' : 'disabled'} title="Télécharger les cases de 1° des sites du projet et de la zone visible qui n’ont pas de tuile sur ce poste (${TERRAIN.MAX_CASES_EN_LIGNE} au plus)">Télécharger les cases manquantes</button><span class="small-muted" id="mnt-cases"></span></div>`;
  }
  /** Cases de 1° utiles et absentes du poste : sites du projet, puis zone visible (au plus 9 cases de vue). */
  async function casesManquantes() {
    const pts = [];
    for (const n of S.topo.nodes) if (isSite(n)) pts.push(geoOf(n));
    const v = visibleWorld();
    const y0 = Math.max(v.y0, HORIZON_Y);
    if (v.y1 > y0) {
      const cs = [];
      for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) cs.push(M.geoDuPlan(v.x0 + ((v.x1 - v.x0) * i) / 4, y0 + ((v.y1 - y0) * j) / 4));
      if (new Set(cs.map((g) => TERRAIN.nomCase(g.lat, g.lon))).size <= 9) pts.push(...cs);
    }
    const fiches = await TERRAIN.Stock.liste();
    const presentes = new Set(fiches.flatMap((f) => f.cases));
    return [...new Set(pts.filter((g) => Number.isFinite(g.lat) && Math.abs(g.lat) < 60).map((g) => TERRAIN.nomCase(g.lat, g.lon)))].filter((c) => !presentes.has(c) && c !== TERRAIN.EXERCICE.case);
  }
  function brancherMntEnLigne() {
    const cb = $('#mnt-enligne');
    if (!cb) return;
    const majCases = async () => {
      const el = $('#mnt-cases');
      if (!el || !mntEnLigneActif()) return el && (el.textContent = '');
      try {
        const c = await casesManquantes();
        el.textContent = c.length ? `${c.length} case(s) manquante(s) : ${c.slice(0, 12).join(', ')}${c.length > 12 ? '…' : ''}` : 'Aucune case manquante pour les sites et la zone visible.';
        $('#mnt-telecharger').disabled = !c.length;
      } catch (e) {
        el.textContent = e.message;
      }
    };
    cb.addEventListener('change', () => {
      lsSetE(MNT_CLE, cb.checked ? '1' : '');
      $('#mnt-url').disabled = !cb.checked;
      $('#mnt-telecharger').disabled = !cb.checked;
      majCases();
    });
    $('#mnt-url').addEventListener('change', (e) => {
      const v = e.target.value.trim();
      try {
        if (v && v !== TERRAIN.URL_MNT_EN_LIGNE) TERRAIN.controlerUrlMnt(v);
        lsSetE(MNT_URL_CLE, v && v !== TERRAIN.URL_MNT_EN_LIGNE ? v : '');
        $('#mnt-etat').textContent = '';
      } catch (err) {
        $('#mnt-etat').textContent = err.message.replace(/^./, (c) => c.toUpperCase()) + '.';
        e.target.value = mntUrl();
      }
    });
    $('#mnt-telecharger').addEventListener('click', telechargerCases);
    majCases();
  }
  async function telechargerCases() {
    if (!mntEnLigneActif()) return;
    const etat = $('#mnt-etat');
    const dire = (t) => etat && (etat.textContent = t);
    const bouton = $('#mnt-telecharger');
    const c = (await casesManquantes()).slice(0, TERRAIN.MAX_CASES_EN_LIGNE);
    if (!c.length) return dire('Aucune case manquante.');
    stat('mnt_telecharger');
    if (bouton) bouton.disabled = true;
    let n = 0;
    const erreurs = [];
    for (const nom of c) {
      if (!mntEnLigneActif()) break; // examen commencé ou option retirée
      dire(`Téléchargement de ${nom} (${n + erreurs.length + 1}/${c.length})…`);
      try {
        const tuiles = await TERRAIN.telecharger(nom, { url: mntUrl() });
        for (const t of tuiles) {
          t.importe = new Date().toISOString();
          await TERRAIN.Stock.enregistrer(t);
          TERRAIN.magasin.retirer(t.id);
          log(`Altitudes : tuile ${t.id} ${t.origine} (${fmt(t.min, 0)} à ${fmt(t.max, 0)} m).`, 'ok');
        }
        n++;
      } catch (e) {
        erreurs.push(e.message);
        log('Altitudes : ' + e.message + '.', 'warn');
      }
    }
    dire((n ? `${n} case(s) téléchargée(s).` : '') + (erreurs.length ? ` Non téléchargé : ${erreurs.join(' ; ')}.` : ''));
    if (n) toast(`${n} case(s) d’altitudes téléchargée(s).`, 'ok');
    terrainListe();
    brancherCasesApres();
    if (n) {
      terrainEtat.cle = '';
      fond.cle = '';
      changer('terrain', { keepInspector: true });
    }
  }
  function brancherCasesApres() {
    const b = $('#mnt-telecharger');
    if (b) b.disabled = false;
    const cb = $('#mnt-enligne');
    if (cb) cb.dispatchEvent(new Event('change'));
  }
  async function terrainListe() {
    const box = $('#mnt-liste');
    if (!box) return;
    if (!TERRAIN || !TERRAIN.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des altitudes sur le poste.</p>`);
      $('#mnt-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await TERRAIN.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune tuile sur ce poste.</p>`);
      return;
    }
    const mo = (o) => fmt(o / 1048576, 1) + ' Mo';
    poser(box, html`<table class="data-table mnt-table"><thead><tr><th>Case</th><th>Source</th><th>Résolution</th><th>Altitudes</th><th>Taille</th><th>Importée le</th><th></th></tr></thead><tbody>${l
      .map(
        (f) => html`<tr data-id="${(f.id)}"><td>${(f.nom)}</td><td>${(f.source)}${f.origine ? html`<div class="small-muted">${(f.origine)}</div>` : ''}</td><td class="num">${f.resolutionM} m</td><td class="num">${fmt(f.min, 0)} à ${fmt(f.max, 0)} m${f.vides ? html` <span title="points sans donnée">(${f.vides} vides)</span>` : ''}</td><td class="num">${mo(f.octets)}</td><td>${(f.importe ? new Date(f.importe).toLocaleDateString('fr-FR') : '')}</td><td><button class="btn btn-xs btn-ghost mnt-suppr" title="Supprimer cette tuile du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} tuile(s), ${mo(l.reduce((a, f) => a + f.octets, 0))}. Si plusieurs tuiles couvrent un point, la plus fine est lue, puis Copernicus avant SRTM.</div>`);
    $$('.mnt-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la tuile « ${id} » de ce poste ?`)) return;
        try {
          await TERRAIN.Stock.supprimer(id);
          TERRAIN.magasin.retirer(id);
          log(`Altitudes : tuile ${id} supprimée de ce poste.`, 'info');
          terrainEtat.cle = '';
          changer('terrain', { keepInspector: true });
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        terrainListe();
      })
    );
  }
  async function importerTuiles(files) {
    const etat = $('#mnt-etat');
    const dire = (t) => etat && (etat.textContent = t);
    let n = 0;
    const erreurs = [];
    for (const f of files) {
      dire(`Lecture de ${f.name}…`);
      try {
        const tuiles = await TERRAIN.lire(f.name, await f.arrayBuffer());
        for (const t of tuiles) {
          t.importe = new Date().toISOString();
          t.fichier = f.name;
          await TERRAIN.Stock.enregistrer(t);
          TERRAIN.magasin.retirer(t.id); // relue depuis le poste à la prochaine utilisation
          log(`Altitudes : tuile ${t.id} importée (${f.name}, ${fmt(t.min, 0)} à ${fmt(t.max, 0)} m${t.vides ? `, ${t.vides} point(s) sans donnée` : ''}).`, 'ok');
          n++;
        }
      } catch (e) {
        erreurs.push(e.message);
        log('Altitudes : ' + e.message + '.', 'error');
      }
    }
    dire((n ? `${n} tuile(s) importée(s).` : '') + (erreurs.length ? ` Refusé : ${erreurs.join(' ; ')}.` : ''));
    if (erreurs.length) toast(`${erreurs.length} fichier(s) refusé(s) : voir le journal.`, 'error');
    else if (n) toast(`${n} tuile(s) d’altitudes importée(s).`, 'ok');
    terrainListe();
    if (n) {
      terrainEtat.cle = '';
      changer('terrain', { keepInspector: true });
    }
  }
  async function lireAltitude() {
    const res = $('#mnt-res');
    const lat = num($('#mnt-lat').value, NaN);
    const lon = num($('#mnt-lon').value, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      res.textContent = 'Saisissez une latitude (−90 à 90) et une longitude (−180 à 180) en degrés décimaux.';
      return;
    }
    try {
      const p = await TERRAIN.preparer([{ lat, lon }]);
      const r = TERRAIN.interroger(lat, lon);
      if (r) poser(res, html`Altitude : <b>${fmt(r.altitudeM, 1)} m</b> <span class="small-muted">(${(r.tuile)})</span>`);
      else if (p.manquantes.length) res.textContent = `Aucune tuile pour la case ${p.manquantes.join(', ')} : importez-la.`;
      else res.textContent = 'Pas d’altitude en ce point : maille sans donnée dans les tuiles importées.';
    } catch (e) {
      res.textContent = 'Lecture impossible : ' + e.message + '.';
    }
  }

  return { terrainResume, openTerrain };
  };
})(window);
