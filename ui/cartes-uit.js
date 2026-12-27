/* =====================================================================
 * ui/cartes-uit.js — cartes numériques de l'UIT-R (phase 3)
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre « Gérer les cartes UIT… » : archives de l'UIT gardées sur le poste (cartes-uit.js), import, liste,
 * lecture des valeurs au centre du projet.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.cartesUit = function (ctx) {
  const { S, $, $$, html, poser, fmt, log, num, openDialog, openDocs, REF, stat, toast, uitChangees } = ctx;
  const CUIT = MBV.CartesUIT;
  const pasUit = (x) => String(+Math.abs(x).toFixed(4)).replace('.', ','); // pas de grille sans zéros inutiles : 0,125 ; 1,5
  async function uitResume() {
    const el = $('#uit-resume');
    if (!el) return;
    if (!CUIT || !CUIT.Stock.disponible()) {
      el.textContent = 'Ce navigateur ne permet pas de garder des cartes UIT sur le poste.';
      return;
    }
    try {
      const l = await CUIT.Stock.liste();
      el.textContent = l.length ? `${l.length} carte(s) UIT sur ce poste : ${l.slice(0, 6).map((f) => f.id).join(', ')}${l.length > 6 ? ' …' : ''}.` : 'Aucune carte UIT sur ce poste.';
    } catch (e) {
      el.textContent = 'Cartes UIT indisponibles : ' + e.message + '.';
    }
  }
  function openCartesUit() {
    const st = S.topo.settings;
    openDialog(
      'Cartes numériques de l’UIT-R',
      `<div class="mnt">
      <p>Les recommandations de propagation de l’UIT-R fournissent des <b>cartes mondiales</b> : intensité de pluie R0,01 (P.837), hauteur de pluie (P.839), réfractivité (P.453), facteurs des trajets multiples (P.530)… Importez l’<b>archive .zip</b> d’une recommandation telle que l’UIT la publie, ou ses fichiers texte (valeurs + <code>LAT</code> + <code>LON</code>, sélectionnés ensemble). Les cartes restent <b>sur ce poste</b>, sans aucun envoi, et servent hors connexion. <a href="#" id="uit-aide">Où trouver les cartes ?</a></p>
      <div class="inline"><button class="btn btn-xs btn-accent" id="uit-import">Importer des cartes…</button><input type="file" id="uit-file" multiple accept=".zip,.txt,.csv" hidden><span class="small-muted" id="uit-etat"></span></div>
      <div id="uit-liste" style="margin:10px 0"></div>
      <div class="section-title">Valeur en un point</div>
      <div class="inline"><label>Lat.</label><input type="number" id="uit-lat" step="0.0001" value="${num(st.refLat, REF.lat)}" style="width:110px"><span class="unit">° N</span><label>Long.</label><input type="number" id="uit-lon" step="0.0001" value="${num(st.refLon, REF.lon)}" style="width:110px"><span class="unit">° E</span><button class="btn btn-xs" id="uit-lire">Lire les valeurs</button></div>
      <div id="uit-res" class="small-muted" style="margin-top:6px"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent', action: uitResume }]
    );
    $('#uit-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('guide-fichiers', 'uit');
    });
    $('#uit-import').addEventListener('click', () => $('#uit-file').click());
    $('#uit-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      importerCartesUit(files);
    });
    $('#uit-lire').addEventListener('click', lireCartesUit);
    uitListe();
  }
  async function uitListe() {
    const box = $('#uit-liste');
    if (!box) return;
    if (!CUIT || !CUIT.Stock.disponible()) {
      poser(box, html`<p class="small-muted">Ce navigateur ne permet pas de garder des cartes sur le poste.</p>`);
      $('#uit-import').disabled = true;
      return;
    }
    let l;
    try {
      l = await CUIT.Stock.liste();
    } catch (e) {
      poser(box, html`<p class="small-muted">${(e.message)}</p>`);
      return;
    }
    if (!l.length) {
      poser(box, html`<p class="small-muted">Aucune carte sur ce poste.</p>`);
      return;
    }
    const mo = (o) => fmt(o / 1048576, 1) + ' Mo';
    poser(box, html`<table class="data-table mnt-table"><thead><tr><th>Carte</th><th>Contenu</th><th>Grille</th><th>Valeurs</th><th>Taille</th><th>Importée le</th><th></th></tr></thead><tbody>${l
      .map(
        (f) => html`<tr data-id="${(f.id)}"><td>${(f.id)}</td><td>${(f.libelle)}</td><td class="num">${pasUit(f.dlat)}° × ${pasUit(f.dlon)}°</td><td class="num">${fmt(f.min, 2)} à ${fmt(f.max, 2)}${f.unite ? ' ' + (f.unite) : ''}</td><td class="num">${mo(f.octets)}</td><td>${(f.importe ? new Date(f.importe).toLocaleDateString('fr-FR') : '')}</td><td><button class="btn btn-xs btn-ghost uit-suppr" title="Supprimer cette carte du poste">Supprimer</button></td></tr>`
      )
      }</tbody></table><div class="small-muted">Total : ${l.length} carte(s), ${mo(l.reduce((a, f) => a + f.octets, 0))}. Interpolation selon l’UIT-R P.1144. Si deux versions d’une recommandation sont présentes, la plus récente est lue.</div>`);
    $$('.uit-suppr', box).forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        if (!confirm(`Supprimer la carte « ${id} » de ce poste ?`)) return;
        try {
          await CUIT.Stock.supprimer(id);
          CUIT.magasin.retirer(id);
          log(`Cartes UIT : carte ${id} supprimée de ce poste.`, 'info');
          uitChangees();
        } catch (e) {
          toast('Suppression impossible : ' + e.message, 'error');
        }
        uitListe();
      })
    );
  }
  async function importerCartesUit(files) {
    const etat = $('#uit-etat');
    const dire = (t) => etat && (etat.textContent = t);
    // Chaque archive est lue à part ; les fichiers texte sélectionnés ensemble forment un groupe
    const groupes = files.filter((f) => /\.zip$/i.test(f.name)).map((f) => [f]);
    const textes = files.filter((f) => !/\.zip$/i.test(f.name));
    if (textes.length) groupes.push(textes);
    let n = 0;
    const erreurs = [];
    for (const g of groupes) {
      const noms = g.map((f) => f.name).join(', ');
      dire(`Lecture de ${noms}…`);
      try {
        const { cartes, ignores } = await CUIT.lire(await Promise.all(g.map(async (f) => ({ nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) }))));
        for (const c of cartes) {
          c.importe = new Date().toISOString();
          c.fichier = noms;
          await CUIT.Stock.enregistrer(c);
          CUIT.magasin.retirer(c.id); // relue depuis le poste à la prochaine utilisation
          log(`Cartes UIT : ${c.id} importée (${c.libelle}, grille ${pasUit(c.dlat)}°, ${fmt(c.min, 2)} à ${fmt(c.max, 2)}${c.unite ? ' ' + c.unite : ''}).`, 'ok');
          n++;
        }
        for (const x of ignores) log(`Cartes UIT : ${x}.`, 'info');
      } catch (e) {
        erreurs.push(e.message);
        log('Cartes UIT : ' + e.message + '.', 'error');
      }
    }
    dire((n ? `${n} carte(s) importée(s).` : '') + (erreurs.length ? ` Refusé : ${erreurs.join(' ; ')}.` : ''));
    if (erreurs.length) toast(`${erreurs.length} import(s) refusé(s) : voir le journal.`, 'error');
    else if (n) toast(`${n} carte(s) UIT importée(s).`, 'ok');
    if (n) uitChangees();
    uitListe();
  }
  async function lireCartesUit() {
    stat('uit_lire');
    const res = $('#uit-res');
    const lat = num($('#uit-lat').value, NaN);
    const lon = num($('#uit-lon').value, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      res.textContent = 'Saisissez une latitude (−90 à 90) et une longitude (−180 à 180) en degrés décimaux.';
      return;
    }
    try {
      await CUIT.preparer();
      const l = CUIT.magasin.cartes.slice().sort((a, b) => a.id.localeCompare(b.id));
      if (!l.length) {
        res.textContent = 'Aucune carte sur ce poste : importez-en d’abord.';
        return;
      }
      poser(res, html`<table class="data-table"><tbody>${l
        .map((c) => {
          const v = c.valeur(lat, lon);
          return html`<tr><td>${(c.id)}</td><td>${(c.libelle)}</td><td class="num"><b>${v === null ? 'hors de la carte' : fmt(v, 3) + (c.unite ? ' ' + (c.unite) : '')}</b></td><td class="small-muted">${(CUIT.INTERPOLATIONS[c.interp] || c.interp)}</td></tr>`;
        })
        }</tbody></table>`);
    } catch (e) {
      res.textContent = 'Lecture impossible : ' + e.message + '.';
    }
  }

  return { uitResume, openCartesUit };
  };
})(window);
