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
  const { S, $, enseignant, catTelecharger, computeAll, couvAffichee, log, MOT, openDialog, serialize, stat, toast } = ctx;
  /** Version enseignant : choix du réseau « tel que conçu » (ui/enseignant/google-earth.js) ; null ailleurs. */
  const geEnseignant = enseignant('googleEarth', {});
  const geUi = { conception: false, fresnel: true, etiquettes: true, format: 'kmz', couverture: true };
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
      ${couvAffichee() ? `<label class="ge-opt"><input type="checkbox" id="ge-couverture" ${geUi.couverture ? 'checked' : ''}> Carte de couverture affichée, posée sur le sol (${MBV.Kml.echapper(couvAffichee().legende.titre)} ; KMZ seulement)</label>` : ''}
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
            if ($('#ge-couverture')) geUi.couverture = $('#ge-couverture').checked;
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
    // Carte de couverture affichée (calculée en entier) : image jointe au KMZ, posée sur le sol (GroundOverlay)
    const ca = o.couverture !== false ? couvAffichee() : null;
    const kml = o.format === 'kml';
    try {
      // Réseau tel que conçu : carte recalculée sur ce réseau (même technologie, même pas, mêmes couleurs)
      const cc = ca && !kml ? { genres: [ca.resultat.grille.genre], pasM: ca.resultat.grille.pasM, mode: ca.mode, hors: ca.hors, opacite: ca.opacite } : null;
      if (o.conception && geEnseignant) r = MBV.Moteur.exporterKml(serialize(), { telQueConcu: true, t: S.sim.t, fresnel: o.fresnel !== false, etiquettes: o.etiquettes !== false, date, couverture: cc });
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
    const joints = r.fichiers ? r.fichiers.slice() : [];
    if (ca && !kml && !(o.conception && geEnseignant)) {
      const k = MBV.Moteur.couvertureVersKml(ca.resultat, { mode: ca.mode, hors: ca.hors, opacite: ca.opacite, indice: 1 });
      d.couvertures = [k.donnee];
      joints.push(k.fichier);
      r.texte = MBV.Kml.ecrire(d);
    } else if (ca && kml) d.avertissements.push('La carte de couverture n’est jointe qu’au format KMZ (le fichier KML ne contient pas d’image).');
    if (ca && ca.perimee && !(o.conception && geEnseignant)) d.avertissements.push('Carte de couverture calculée avant la dernière modification du réseau : recalculez-la.');
    const nom = 'google-earth-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + (kml ? '.kml' : '.kmz');
    if (o.telecharger !== false) {
      catTelecharger(nom, kml ? r.texte : MBV.Kml.kmz(r.texte, joints), kml ? 'application/vnd.google-earth.kml+xml' : 'application/vnd.google-earth.kmz');
      log(`Fichier Google Earth enregistré : ${nom} (${d.sites.length} site(s), ${d.liaisons.length} liaison(s) radio${d.fresnel && d.fresnel.length ? ', zones de Fresnel' : ''}${joints.length ? ', carte de couverture' : ''}${o.conception && geEnseignant ? ', réseau tel que conçu' : ''}).`, 'ok');
      for (const a of d.avertissements) log('Google Earth : ' + a, 'warn');
      stat('google_earth');
    }
    return { nom, donnees: d, texte: r.texte, fichiers: joints.map((f) => ({ nom: f.nom, octets: f.octets.length })) };
  }

  return { openGoogleEarth, exportGoogleEarth };
  };
})(window);
