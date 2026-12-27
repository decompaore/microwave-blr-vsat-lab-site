/* =====================================================================
 * ui/sites.js — sites en coordonnées réelles : import et export
 * MicroWave, BLR & VSAT Lab
 *
 * Import des sites (CSV, KML, Excel : projet.js), origine du plan réalignée, export CSV.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.sites = function (ctx) {
  const { S, html, changer, ensureDefaults, extDe, fitView, geoTxt, GRID, GROUND_MIN_Y, HORIZON_Y, kmPerPx, lockedMsg, log, M, num, openDialog, PROJET, pushHistory, setTowerHeight, toast, TOWER_MAX_M, TOWER_MIN_M, U } = ctx;
  /** Origine du plan au nord-ouest des sites en coordonnées réelles, si l'un d'eux sortirait du plan (au nord) ou en serait très loin. */
  function realignerOrigine() {
    const sites = S.topo.nodes.filter((n) => M.enCoordonnees(n));
    if (!sites.length) return false;
    const pos = sites.map((n) => M.planDe(num(n.props.lat), num(n.props.lon)));
    if (pos.every((p) => p.y >= GROUND_MIN_Y + GRID && Math.abs(p.x) < 40000 && p.y < 40000)) return false;
    const st = S.topo.settings;
    const k = kmPerPx();
    const latMax = Math.max(...sites.map((n) => num(n.props.lat)));
    const lonMin = Math.min(...sites.map((n) => num(n.props.lon)));
    st.refLat = Math.round((latMax + ((GROUND_MIN_Y + 2 * GRID - HORIZON_Y) * k) / 111.32) * 1e4) / 1e4;
    st.refLon = Math.round((lonMin - (2 * GRID * k) / (111.32 * Math.cos(U.deg2rad(latMax)))) * 1e4) / 1e4;
    const surPlan = S.topo.nodes.filter((n) => (n.type === 'tower' || n.type === 'building') && !M.enCoordonnees(n)).length;
    log(`Origine du plan déplacée au nord-ouest des sites : ${geoTxt({ lat: st.refLat, lon: st.refLon })}.${surPlan ? ` ${surPlan} site(s) placé(s) sur le plan changent donc de coordonnées géographiques.` : ''}`, surPlan ? 'warn' : 'info');
    return true;
  }
  /** Sites d'un fichier CSV, Excel (.xlsx) ou Google Earth (.kml, .kmz) → { sites, erreurs }. */
  async function lireFichierSites(file) {
    const x = extDe(file.name);
    if (x === 'kml') return PROJET.lireSitesKml(await file.text());
    if (x === 'kmz' || x === 'xlsx') {
      let entrees;
      try {
        entrees = await MBV.Terrain.lireZip(file.name, await file.arrayBuffer(), (n) => (x === 'kmz' ? /\.kml$/i.test(n) : /^\/?xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(n)));
      } catch (e) {
        return { sites: [], erreurs: [`${file.name} : archive illisible (${e.message}).`] };
      }
      if (x === 'xlsx') return PROJET.lireSitesXlsx(entrees);
      const kml = entrees.find((z) => /(^|\/)doc\.kml$/i.test(z.nom)) || entrees[0];
      return kml ? PROJET.lireSitesKml(new TextDecoder().decode(kml.donnees)) : { sites: [], erreurs: [`${file.name} : aucun fichier .kml dans l’archive.`] };
    }
    if (x === 'xls' || x === 'ods') return { sites: [], erreurs: [`${file.name} : format non lu : enregistrez le classeur au format « Classeur Excel (.xlsx) » ou en CSV.`] };
    return PROJET.lireSitesCsv(await file.text());
  }
  function importerSites(file) {
    if (lockedMsg()) return;
    lireFichierSites(file).then((lu) => {
      const liste = (t) => html`<ul>${t.slice(0, 15).map((x) => html`<li>${(x)}</li>`)}${t.length > 15 ? html`<li>… et ${t.length - 15} autre(s), voir le journal.</li>` : ''}</ul>`;
      for (const m of lu.erreurs) log('Import de sites : ' + m, 'warn');
      if (!lu.sites.length) {
        openDialog('Import de sites refusé', html`<p>Aucun site n’a pu être lu dans « ${(file.name)} ». Attendu : CSV ou Excel avec une ligne d’en-tête (nom ; latitude ; longitude ; et, facultatifs, altitude ; hauteur ; type), puis un site par ligne ; ou fichier Google Earth (.kml, .kmz) avec des repères ponctuels.</p>${liste(lu.erreurs)}`, [{ label: 'Fermer', cls: 'btn-accent' }]);
        return;
      }
      pushHistory();
      let crees = 0;
      let places = 0;
      for (const x of lu.sites) {
        let n = S.topo.nodes.find((m) => (m.type === 'tower' || m.type === 'building') && m.name === x.nom);
        if (n) places++;
        else {
          n = ensureDefaults({ id: U.uid('n'), type: x.type, name: x.nom, x: 0, y: GROUND_MIN_Y, props: {} });
          S.topo.nodes.push(n);
          crees++;
        }
        n.props.coordMode = 'manual';
        n.props.lat = Math.round(x.lat * 1e7) / 1e7;
        n.props.lon = Math.round(x.lon * 1e7) / 1e7;
        if (x.groundM !== null) n.props.groundM = x.groundM;
        if (x.heightM !== null && n.type === 'tower') setTowerHeight(n, U.clamp(Math.round(x.heightM), TOWER_MIN_M, TOWER_MAX_M));
      }
      realignerOrigine();
      changer('structure');
      fitView(true);
      log(`Import de sites (${file.name}) : ${crees} site(s) créé(s), ${places} site(s) existant(s) placé(s) d’après leurs coordonnées.`, 'ok');
      toast(`${crees + places} site(s) importé(s)${lu.erreurs.length ? ` ; ${lu.erreurs.length} ligne(s) signalée(s)` : ''}.`, lu.erreurs.length ? 'info' : 'ok');
      if (lu.erreurs.length) openDialog('Sites importés avec réserves', html`<p>${crees + places} site(s) importé(s). Lignes signalées :</p>${liste(lu.erreurs)}`, [{ label: 'Fermer', cls: 'btn-accent' }]);
    });
  }
  function exporterSites() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([M.ecrireSitesCsv()], { type: 'text/csv' }));
    a.download = (S.topo.settings.title || 'topologie').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '-sites.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    log('Sites exportés : ' + a.download, 'ok');
  }

  return { importerSites, exporterSites };
  };
})(window);
