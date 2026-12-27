/* =====================================================================
 * ui/fond.js — fond de carte (phase 2, étape 4 ; phase 5, étape 1)
 * MicroWave, BLR & VSAT Lab
 *
 * Réglages du fond (affichage seul), cartes importées (PNG / JPG + world file, KML, KMZ) et paquets
 * OpenStreetMap gardés sur le poste (terrain.js, IndexedDB), emprise, aperçu.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.fond = function (ctx) {
  const { S, $, $$, html, poser, fmt, applyView, changer, extDe, fond, HORIZON_Y, log, M, openDialog, PROJET, pushHistory, renderBackground, stat, U, visibleWorld, wrap } = ctx;
  function reglerFond(k, v) {
    pushHistory();
    const f = Object.assign({}, S.topo.settings.fond || {});
    if (v === undefined) delete f[k];
    else f[k] = v;
    // Opacité seule : sans objet ; palette et ombrage gardés (choisis avant de cocher le relief)
    if (!Object.keys(f).some((c) => c !== 'opacite')) delete S.topo.settings.fond;
    else S.topo.settings.fond = f;
    fond.cle = '';
    changer('fond', { keepInspector: true });
    renderBackground();
  }
  async function remplirChoixCartes() {
    if (!$('#set-fond-carte') || !MBV.Terrain || !MBV.Terrain.Stock.disponible()) return;
    const remplir = (sel, l, cur) => {
      if (sel) poser(sel, [html`<option value="">Aucune</option>`, l.map((c) => html`<option value="${(c.id)}" ${c.id === cur ? 'selected' : ''}>${(c.nom)}</option>`), cur && !l.some((c) => c.id === cur) ? html`<option value="${(cur)}" selected>(absente de ce poste)</option>` : '']);
    };
    try {
      const f = S.topo.settings.fond || {};
      remplir($('#set-fond-carte'), await MBV.Terrain.Stock.listeCartes(), f.carte || '');
      remplir($('#set-fond-vecteurs'), await MBV.Terrain.Stock.listeVecteurs(), f.vecteurs || '');
    } catch (e) {
      /* stockage indisponible : choix « Aucune » seulement */
    }
  }
  const empriseTxt = (e) => `${fmt(e.nord, 4)}° N → ${fmt(e.sud, 4)}° · ${fmt(e.ouest, 4)}° → ${fmt(e.est, 4)}° E`;
  function openCartes() {
    openDialog(
      'Cartes de fond (hors ligne)',
      `<div class="mnt">
      <p><b>Paquet de carte OpenStreetMap</b> (<code>.mbvcarte</code>) : routes, pistes, cours d’eau, zones bâties, forêts, limites et localités d’une région, préparé une fois par l’enseignant avec <code>node tools/carte-region.js</code> (voir le guide) et copié sur les postes. Dessiné sous le réseau, hors connexion, avec la mention « © les contributeurs d’OpenStreetMap ».</p>
      <p>Ou une <b>carte géoréférencée</b> en degrés (WGS 84) : image <code>.png</code> ou <code>.jpg</code> avec son fichier de géoréférencement (<code>.pgw</code>, <code>.jgw</code>, <code>.wld</code> : sélectionnez les deux fichiers ensemble, export QGIS « Enregistrer comme image »), superposition Google Earth <code>.kmz</code> (ou <code>.kml</code> + image), ou image seule (emprise à saisir). La carte reste <b>sur ce poste</b> et s’affiche sous le réseau, hors connexion. Vérifiez que vous avez le droit d’utiliser la carte (licence, mention de la source).</p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="cartes-import">Importer une carte…</button><input type="file" id="cartes-file" multiple accept=".mbvcarte,.png,.jpg,.jpeg,.pgw,.jgw,.pngw,.jpgw,.wld,.kml,.kmz" hidden><span class="small-muted" id="cartes-etat"></span></div>
      <div id="cartes-emprise"></div>
      <div id="paquets-liste" style="margin:10px 0"></div>
      <div id="cartes-liste" style="margin:10px 0"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: remplirChoixCartes }]
    );
    $('#cartes-import').addEventListener('click', () => $('#cartes-file').click());
    $('#cartes-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCartes(files);
    });
    cartesListe();
  }
  async function cartesListe() {
    const box = $('#cartes-liste');
    if (!box) return;
    if (!MBV.Terrain || !MBV.Terrain.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des cartes sur le poste.</p>`);
      $('#cartes-import').disabled = true;
      return;
    }
    paquetsListe();
    const l = await MBV.Terrain.Stock.listeCartes();
    const cur = (S.topo.settings.fond || {}).carte;
    poser(box, l.length
      ? html`<table class="data-table cartes-table"><thead><tr><th>Carte</th><th>Emprise</th><th>Pixels</th><th>Taille</th><th></th></tr></thead><tbody>${l
          .map((c) => html`<tr data-id="${(c.id)}"><td>${(c.nom)}${c.id === cur ? html` <b>(affichée)</b>` : ''}</td><td class="small-muted">${(empriseTxt(c.emprise))}</td><td class="num">${c.largeur} × ${c.hauteur}</td><td class="num">${fmt(c.taille / 1048576, 1)} Mo</td><td><button class="btn btn-xs carte-voir">Afficher</button> <button class="btn btn-xs btn-ghost carte-suppr">Supprimer</button></td></tr>`)
          }</tbody></table>`
      : html`<p class="small-muted">Aucune carte sur ce poste.</p>`);
    $$('.carte-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        reglerFond('carte', b.closest('tr').dataset.id);
        cartesListe();
      })
    );
    $$('.carte-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        const nom = b.closest('tr').cells[0].textContent;
        if (!confirm(`Supprimer la carte « ${nom} » de ce poste ?`)) return;
        await MBV.Terrain.Stock.supprimerCarte(id);
        fond.cartes.delete(id);
        if ((S.topo.settings.fond || {}).carte === id) reglerFond('carte', undefined);
        log(`Fond de carte : « ${nom} » supprimée de ce poste.`, 'info');
        cartesListe();
      })
    );
  }
  /** Paquets de carte OpenStreetMap gardés sur ce poste. */
  async function paquetsListe() {
    const box = $('#paquets-liste');
    if (!box) return;
    const l = await MBV.Terrain.Stock.listeVecteurs();
    const cur = (S.topo.settings.fond || {}).vecteurs;
    const date = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
    poser(box, l.length
      ? html`<table class="data-table cartes-table"><thead><tr><th>Paquet de carte (OpenStreetMap)</th><th>Emprise</th><th>Données du</th><th>Taille</th><th></th></tr></thead><tbody>${l
          .map((c) => html`<tr data-id="${(c.id)}"><td>${(c.nom)}${c.id === cur ? html` <b>(affiché)</b>` : ''}</td><td class="small-muted">${(empriseTxt(c.emprise))}</td><td class="num">${date(c.dateDonnees)}</td><td class="num">${fmt(c.taille / 1048576, 1)} Mo</td><td><button class="btn btn-xs paquet-voir">Afficher</button> <button class="btn btn-xs btn-ghost paquet-suppr">Supprimer</button></td></tr>`)
          }</tbody></table>`
      : html`<p class="small-muted">Aucun paquet de carte OpenStreetMap sur ce poste.</p>`);
    $$('.paquet-voir', box).forEach((b) =>
      b.addEventListener('click', () => {
        reglerFond('vecteurs', b.closest('tr').dataset.id);
        voirEmprise(l.find((c) => c.id === b.closest('tr').dataset.id));
        paquetsListe();
      })
    );
    $$('.paquet-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        const nom = b.closest('tr').cells[0].textContent;
        if (!confirm(`Supprimer le paquet de carte « ${nom} » de ce poste ?`)) return;
        await MBV.Terrain.Stock.supprimerVecteurs(id);
        fond.paquets.delete(id);
        if ((S.topo.settings.fond || {}).vecteurs === id) reglerFond('vecteurs', undefined);
        log(`Fond de carte : paquet « ${nom} » supprimé de ce poste.`, 'info');
        paquetsListe();
      })
    );
  }
  /** Garde un paquet de carte (.mbvcarte) sur le poste après l'avoir relu entièrement. */
  async function importerPaquet(f) {
    const octets = new Uint8Array(await f.arrayBuffer());
    const p = await MBV.Carte.ouvrirPaquet(octets, f.name);
    const deja = (await MBV.Terrain.Stock.listeVecteurs()).find((c) => c.nom === p.nom && c.dateDonnees === p.dateDonnees && c.taille === octets.byteLength);
    const id = deja ? deja.id : 'paquet-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await MBV.Terrain.Stock.enregistrerVecteurs({ id, nom: p.nom, emprise: p.emprise, attribution: p.attribution, dateDonnees: p.dateDonnees, extrait: p.extrait, octets: octets.buffer, importe: new Date().toISOString() });
    fond.paquets.delete(id);
    stat('carte_paquet');
    log(`Fond de carte : paquet « ${p.nom} » importé (${p.lignes.length.toLocaleString('fr-FR')} lignes, ${p.surfaces.length.toLocaleString('fr-FR')} surfaces, ${p.lieux.length.toLocaleString('fr-FR')} localités ; ${empriseTxt(p.emprise)}).`, 'ok');
    return { id, emprise: p.emprise };
  }
  /** Montre une emprise si elle est loin de la vue : origine du plan déplacée seulement si le projet n'a aucun site en coordonnées réelles. */
  function voirEmprise(e) {
    if (!e) return;
    const v = visibleWorld();
    const c = M.planDe((e.nord + e.sud) / 2, (e.est + e.ouest) / 2);
    if (c.x > v.x0 && c.x < v.x1 && c.y > v.y0 && c.y < v.y1) return;
    const a = M.planDe(e.nord, e.ouest);
    const b = M.planDe(e.sud, e.est);
    if (a.y < HORIZON_Y - 1 && !S.topo.nodes.some((n) => M.enCoordonnees(n))) {
      log('La carte est au nord de l’origine du plan : déplacez l’origine du plan (réglages du projet) ou importez des sites en coordonnées réelles pour la voir.', 'warn');
      return;
    }
    const r = wrap.getBoundingClientRect();
    const k = U.clamp(Math.min(r.width / Math.max(1, b.x - a.x), r.height / Math.max(1, b.y - a.y)) * 0.9, 0.05, 4);
    S.view.k = k;
    S.view.x = r.width / 2 - k * c.x;
    S.view.y = r.height / 2 - k * c.y;
    applyView();
  }
  const TYPES_IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
  /** Garde une carte (image + emprise) sur le poste et l'affiche. */
  async function enregistrerCarte(nom, octets, type, emprise, wf) {
    const bmp = await createImageBitmap(new Blob([octets], { type }));
    if (bmp.width * bmp.height > MBV.Carte.MAX_PIXELS_CARTE) throw new Error(`${nom} : image trop grande (${Math.round((bmp.width * bmp.height) / 1e6)} millions de pixels, 50 au plus)`);
    const e = wf ? MBV.Carte.lireWorldFile(wf, bmp.width, bmp.height, nom) : MBV.Carte.controlerEmprise(emprise, nom);
    const id = 'carte-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await MBV.Terrain.Stock.enregistrerCarte({ id, nom, emprise: e, largeur: bmp.width, hauteur: bmp.height, type, octets, importe: new Date().toISOString() });
    log(`Fond de carte : « ${nom} » importée (${bmp.width} × ${bmp.height} pixels, ${empriseTxt(e)}).`, 'ok');
    return id;
  }
  async function importerCartes(files) {
    const etat = $('#cartes-etat');
    const dire = (t) => etat && (etat.textContent = t);
    const erreurs = [];
    let derniere = null;
    let paquetOk = false;
    const images = files.filter((f) => TYPES_IMAGE[extDe(f.name)]);
    const base = (n) => n.replace(/\.[^.]+$/, '').toLowerCase();
    const utilisees = new Set();
    for (const f of files) {
      const x = extDe(f.name);
      try {
        if (x === 'mbvcarte') {
          dire(`Lecture de ${f.name}…`);
          const r = await importerPaquet(f);
          reglerFond('vecteurs', r.id);
          voirEmprise(r.emprise);
          paquetOk = true;
          continue;
        }
        if (x === 'kmz') {
          dire(`Lecture de ${f.name}…`);
          const zip = await MBV.Terrain.lireZip(f.name, await f.arrayBuffer());
          const kml = zip.find((z) => /\.kml$/i.test(z.nom));
          if (!kml) throw new Error(`${f.name} : aucun fichier .kml dans l’archive`);
          const k = MBV.Carte.lireKml(new TextDecoder().decode(kml.donnees), f.name);
          const img = zip.find((z) => k.image && z.nom.replace(/^\.\//, '') === k.image.replace(/^\.\//, ''));
          if (!img || !TYPES_IMAGE[extDe(img.nom)]) throw new Error(`${f.name} : image de la superposition absente ou d’un format non lu (.png / .jpg)`);
          derniere = await enregistrerCarte(k.nom || f.name.replace(/\.kmz$/i, ''), img.donnees.slice().buffer, TYPES_IMAGE[extDe(img.nom)], k.emprise);
        } else if (x === 'kml') {
          const k = MBV.Carte.lireKml(await f.text(), f.name);
          const nomImg = (k.image || '').split('/').pop().toLowerCase();
          const img = images.find((i) => i.name.toLowerCase() === nomImg);
          if (!img) throw new Error(`${f.name} : sélectionnez aussi l’image « ${k.image || '?'} » avec le fichier .kml`);
          utilisees.add(img);
          derniere = await enregistrerCarte(k.nom || base(img.name), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], k.emprise);
        } else if (!TYPES_IMAGE[x] && !['pgw', 'jgw', 'pngw', 'jpgw', 'wld', 'tfw'].includes(x)) throw new Error(`${f.name} : format non reconnu (paquet .mbvcarte, image .png / .jpg avec .pgw / .jgw / .wld, .kml ou .kmz)`);
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    // Images avec leur fichier de géoréférencement (même nom), ou seules : emprise à saisir
    const seules = [];
    for (const img of images) {
      if (utilisees.has(img)) continue;
      const wf = files.find((f) => ['pgw', 'jgw', 'pngw', 'jpgw', 'wld', 'tfw'].includes(extDe(f.name)) && base(f.name) === base(img.name));
      try {
        if (wf) derniere = await enregistrerCarte(base(img.name), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], null, await wf.text());
        else seules.push(img);
      } catch (e) {
        erreurs.push(e.message);
      }
    }
    for (const m of erreurs) log('Fond de carte : ' + m + '.', 'error');
    dire(erreurs.length ? 'Refusé : ' + erreurs.join(' ; ') + '.' : derniere ? 'Carte importée et affichée.' : paquetOk ? 'Paquet de carte importé et affiché.' : '');
    if (derniere) reglerFond('carte', derniere);
    if (seules.length) demanderEmprise(seules[0]);
    cartesListe();
  }
  /** Image sans géoréférencement : emprise saisie (degrés décimaux ou DMS). */
  function demanderEmprise(img) {
    const box = $('#cartes-emprise');
    if (!box) return;
    poser(box, html`<div class="section"><div class="section-title">Emprise de « ${(img.name)} »</div><p class="small-muted">Pas de fichier de géoréférencement : saisissez les bords de l’image (degrés décimaux, ouest et sud en négatif, ou DMS).</p>
      <div class="inline"><label>Nord</label><input type="text" id="emp-n" style="width:110px"><label>Sud</label><input type="text" id="emp-s" style="width:110px"></div>
      <div class="inline" style="margin-top:4px"><label>Ouest</label><input type="text" id="emp-o" style="width:110px"><label>Est</label><input type="text" id="emp-e" style="width:110px"><button class="btn btn-xs btn-accent" id="emp-ok">Enregistrer la carte</button></div></div>`);
    $('#emp-ok').addEventListener('click', async () => {
      const L = (id, a) => PROJET.lireAngle($('#' + id).value, a);
      try {
        const id = await enregistrerCarte(img.name.replace(/\.[^.]+$/, ''), await img.arrayBuffer(), TYPES_IMAGE[extDe(img.name)], { nord: L('emp-n', 'lat'), sud: L('emp-s', 'lat'), ouest: L('emp-o', 'lon'), est: L('emp-e', 'lon') });
        poser(box, '');
        reglerFond('carte', id);
        $('#cartes-etat').textContent = 'Carte importée et affichée.';
        cartesListe();
      } catch (e) {
        $('#cartes-etat').textContent = 'Refusé : ' + e.message + '.';
      }
    });
  }

  return { reglerFond, remplirChoixCartes, openCartes };
  };
})(window);
