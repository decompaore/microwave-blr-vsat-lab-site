/* =====================================================================
 * ui/google-earth.js — export vers Google Earth (KML / KMZ)
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre d'export (kml.js, moteur.donneesKml) : réseau tel qu'affiché, ou tel que conçu (version enseignant),
 * zones de Fresnel, noms, KMZ ou KML ; refusé pendant un examen. Aucune intégration de Google Earth.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.googleEarth = function (ctx) {
  const { S, $, enseignant, catTelecharger, computeAll, log, MOT, openDialog, serialize, stat, toast } = ctx;
  /** Version enseignant : choix du réseau « tel que conçu » (ui/enseignant/google-earth.js) ; null ailleurs. */
  const geEnseignant = enseignant('googleEarth', {});
  const geUi = { conception: false, fresnel: true, etiquettes: true, format: 'kmz' };
  /** Bouton « Google Earth » : options, puis fichier KMZ (ou KML) à ouvrir dans Google Earth. */
  function openGoogleEarth() {
    if (S.examActive) return toast('Examen en cours : l’export vers Google Earth n’est pas disponible.', 'warn');
    if (!MBV.Kml) return toast('Module d’export Google Earth absent.', 'error');
    let conception = '';
    if (geEnseignant) conception = geEnseignant.optionConception(geUi);
    const reseau = conception
      ? `<div class="field-col"><label class="ge-opt"><input type="radio" name="ge-reseau" value="affiche" ${geUi.conception ? '' : 'checked'}> Réseau <b>tel qu’affiché</b> : état actuel, pluie et pannes comprises (couleurs du canevas)</label>${conception}</div>`
      : '<p class="small-muted">Réseau tel qu’affiché : état actuel, pluie comprise (couleurs du canevas).</p>';
    openDialog(
      'Exporter pour Google Earth',
      `<div class="google-earth">
      <p>Le fichier s’ouvre dans <b>Google Earth</b> (web : Projets → Ouvrir → Importer un fichier KML ; ou Google Earth Pro). Il montre les sites, les pylônes et les bonds en 3D au-dessus du vrai relief, avec leurs résultats.</p>
      ${reseau}
      <label class="ge-opt"><input type="checkbox" id="ge-fresnel" ${geUi.fresnel ? 'checked' : ''}> Zones de Fresnel, limite des 60 %, point critique, secteurs BLR et pointage VSAT</label>
      <label class="ge-opt"><input type="checkbox" id="ge-etiquettes" ${geUi.etiquettes ? 'checked' : ''}> Noms des sites sur la carte</label>
      <label class="ge-opt">Format <select id="ge-format"><option value="kmz" ${geUi.format === 'kmz' ? 'selected' : ''}>KMZ (compressé, recommandé)</option><option value="kml" ${geUi.format === 'kml' ? 'selected' : ''}>KML (texte)</option></select></label>
      <p class="small-muted">Rien n’est envoyé : le fichier est enregistré sur ce poste. Pour que les sites tombent au bon endroit, placez-les en coordonnées réelles ou réglez l’origine du plan ; pour que les pylônes reposent sur le sol de Google Earth, utilisez le relief réel.</p></div>`,
      [
        { label: 'Annuler' },
        {
          label: 'Exporter',
          cls: 'btn-accent',
          action: () => {
            const r = document.querySelector('input[name="ge-reseau"]:checked');
            geUi.conception = !!r && r.value === 'conception';
            geUi.fresnel = $('#ge-fresnel').checked;
            geUi.etiquettes = $('#ge-etiquettes').checked;
            geUi.format = $('#ge-format').value;
            exportGoogleEarth(geUi);
          },
        },
      ]
    );
  }
  /** Fichier Google Earth du réseau ; rend { nom, donnees, texte } (sans téléchargement si o.telecharger === false). */
  function exportGoogleEarth(o = {}) {
    if (S.examActive) return null;
    const date = new Date().toLocaleDateString('fr-FR');
    let r;
    try {
      if (o.conception && geEnseignant) r = MBV.Moteur.exporterKml(serialize(), { telQueConcu: true, t: S.sim.t, fresnel: o.fresnel !== false, etiquettes: o.etiquettes !== false, date });
      else {
        // Calcul direct : lecture d'un résultat à jour pour l'export (rien ne change à l'écran)
        computeAll();
        const donnees = Object.assign(MOT.donneesKml({ fresnel: o.fresnel !== false }), { etiquettes: o.etiquettes !== false, date });
        r = { donnees, texte: MBV.Kml.ecrire(donnees) };
      }
    } catch (e) {
      toast('Export Google Earth impossible : ' + e.message, 'error');
      return null;
    }
    const d = r.donnees;
    if (!d.sites.length) {
      toast('Aucun site à exporter : posez des pylônes, des immeubles ou des liaisons radio.', 'warn');
      return null;
    }
    const kml = o.format === 'kml';
    const nom = 'google-earth-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + (kml ? '.kml' : '.kmz');
    if (o.telecharger !== false) {
      catTelecharger(nom, kml ? r.texte : MBV.Kml.kmz(r.texte), kml ? 'application/vnd.google-earth.kml+xml' : 'application/vnd.google-earth.kmz');
      log(`Fichier Google Earth enregistré : ${nom} (${d.sites.length} site(s), ${d.liaisons.length} liaison(s) radio${d.fresnel && d.fresnel.length ? ', zones de Fresnel' : ''}${o.conception && geEnseignant ? ', réseau tel que conçu' : ''}).`, 'ok');
      for (const a of d.avertissements) log('Google Earth : ' + a, 'warn');
      stat('google_earth');
    }
    return { nom, donnees: d, texte: r.texte };
  }

  return { openGoogleEarth, exportGoogleEarth };
  };
})(window);
