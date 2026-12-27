/* =====================================================================
 * ui/champs.js — champs de l'inspecteur (équipements, liaisons, antennes actives)
 * MicroWave, BLR & VSAT Lab
 *
 * Description des champs affichés par l'inspecteur : fieldsFor (équipements), linkFieldsFor (liaisons), options
 * des bandes, modulations, radios des constructeurs, plan de fréquences, réglages des antennes actives. Ces
 * listes servent aussi au rejeu des copies d'examen (seuls les champs de l'inspecteur sont rejoués).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.champs = function (ctx) {
  const { S, fmt, clockTxt, constellationOf, D2, d2dConstellation, fhTxInfo, geoOf, isEndpoint, linkName, M, MOT, neighborOfType, NET, num, PROJET, radioLinksOf, routeKmAt, RP, siteHeightM, SP, TOWER_MAX_M, TOWER_MIN_M, U, tard } = ctx;
  const mountHint = (...a) => tard.mountHint(...a); // liaison tardive : ui/inspecteur.js
  const mountMaxHeight = (...a) => tard.mountMaxHeight(...a); // liaison tardive : ui/inspecteur.js
  const openEmf = (...a) => tard.openEmf(...a); // liaison tardive : ui/mimo.js
  const openMimoPour = (...a) => tard.openMimoPour(...a); // liaison tardive : ui/mimo.js
  /* ------------------------------------------------------------------
   * 7. INSPECTEUR
   * ------------------------------------------------------------------ */

  const opt = (arr) => arr.map((v) => (Array.isArray(v) ? v : [v, String(v)]));
  const fhBandOpts = () => RP.FH_BANDS.map((b) => [b.id, b.label]);
  const blrBandOpts = () => RP.BLR_BANDS.map((b) => [b.id, b.label]);
  const fhModOpts = (radio) => {
    // Fiche radio du constructeur : modulations de la fiche au-delà de la table générique (2048QAM, 4096QAM…)
    const o = RP.FH_MODULATIONS.map((m) => [m.id, m.id]);
    const K = MBV.Catalogue;
    if (radio && K) for (const l of Object.values(radio.canaux)) for (const m of l) if (!o.some(([id]) => K.canonMod(id) === K.canonMod(m.id))) o.push([m.id, m.id + ' (fiche radio)']);
    return o;
  };
  /** Fiche radio de l'ODU d'une IDU, ou d'une Full-Outdoor (null si aucune). */
  const ficheRadioDe = (rf) => (rf && rf.props.radioId && MBV.Catalogue && MBV.Catalogue.trouverPour(S.topo, 'radio', rf.props.radioId)) || null;
  /** Champs « Fiche radio » d'une ODU ou d'une Full-Outdoor. */
  function radioFields(n, band) {
    const p = n.props;
    const K = MBV.Catalogue;
    const rs = K && K.magasin ? K.magasin.radios.filter((r) => r.couvre(band.f)).sort((x, y) => x.id.localeCompare(y.id)) : [];
    const r = ficheRadioDe(n);
    const o = [['', 'Générique (seuils et débits du simulateur)']].concat(rs.map((x) => [x.id, `${x.fabricant ? x.fabricant + ' ' : ''}${x.modele}`]));
    if (p.radioId && !rs.some((x) => x.id === p.radioId)) o.push([p.radioId, `${p.radioId} (${!r ? 'absente de ce poste' : !r.couvre(band.f) ? 'hors de la bande' : 'copie du projet'})`]);
    const mods = r ? r.canal(num(p.channelMHz, 28)) : null;
    return [
      { key: 'radioId', label: 'Fiche radio (catalogue constructeur)', kind: 'select', options: o, hint: rs.length || p.radioId ? 'Seuils de réception, puissance d’émission et débit de chaque modulation d’après la fiche du constructeur. La puissance réglée est celle de la modulation maximale.' : 'Aucune fiche radio de ce poste pour cette bande (réglages du projet → Gérer les catalogues…).' },
      ...(r ? [{ kind: 'info', label: 'Fiche radio', value: () => (mods ? `${mods.length} modulations (${mods[0].id} → ${mods[mods.length - 1].id}) · seuil ${mods[0].id} ${fmt(mods[0].seuilDbm, 1)} dBm${Number.isFinite(mods[0].ptxDbm) ? ' · puissance max ' + fmt(mods[0].ptxDbm, 1) + ' dBm' : ''}` : `canal de ${num(p.channelMHz, 28)} MHz absent de la fiche (canaux ${r.largeurs().join(', ')} MHz)`) }] : []),
    ];
  }
  const blrModOpts = () => RP.BLR_MODULATIONS.map((m) => [m.id, m.id]);
  const modcodOpts = () => SP.MODCODS.map((m) => [m.id, m.id]);
  const polOpts = [['V', 'Verticale (V)'], ['H', 'Horizontale (H)'], ['V+H', 'Double V+H (XPIC)']];

  /** Schéma des champs de l'inspecteur selon le type d'équipement. */
  function fieldsFor(n) {
    const F = [];
    const p = n.props;
    const ipFields = () => [
      { key: 'ip', label: 'Adresse IP', kind: 'text', placeholder: '10.0.0.10' },
      { key: 'prefix', label: 'Masque (préfixe /n)', kind: 'number', min: 8, max: 30, step: 1, hint: '/24 = 255.255.255.0' },
      { key: 'gateway', label: 'Passerelle', kind: 'text', placeholder: '10.0.0.1' },
      { key: 'vlan', label: 'VLAN (802.1Q)', kind: 'number', min: 0, max: 4094, step: 1, hint: '0 = non tagué (le VLAN d’accès du CPE / modem s’applique)' },
      { kind: 'info', label: 'VLAN effectif', value: () => (S.engine ? S.engine.endpointVlan(n.id) || 'non tagué' : '—') },
    ];
    switch (n.type) {
      case 'tower':
        F.push(
          { key: 'heightM', label: 'Hauteur du pylône', kind: 'range', min: TOWER_MIN_M, max: TOWER_MAX_M, step: 1, unit: 'm', hint: `Réglable de ${TOWER_MIN_M} à ${TOWER_MAX_M} m (poignée sur le canevas, curseur ou saisie). Les antennes fixées au sommet suivent.` },
          { key: 'coordMode', label: 'Position', kind: 'select', options: [['plan', 'Sur le plan (origine + échelle)'], ['manual', 'Coordonnées réelles (lat. / long.)']], hint: 'Coordonnées réelles : le site est placé sur le plan d’après sa latitude et sa longitude ; entre deux sites ainsi placés, distance et azimut sont géodésiques (WGS 84).' },
          { key: 'lat', label: 'Latitude', kind: 'text', placeholder: '12,3653 ou 12°21\'55" N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'text', placeholder: '−1,5124 ou 1°30\'45" W', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Coordonnées', value: () => geoTxtDms(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du sol', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Équipements fixés', value: () => S.topo.nodes.filter((x) => x.props.siteId === n.id).map((x) => x.name).join(', ') || 'aucun' }
        );
        break;
      case 'building':
        F.push(
          { key: 'floors', label: 'Étages (R+N)', kind: 'range', min: 0, max: 60, step: 1 },
          { key: 'coordMode', label: 'Position', kind: 'select', options: [['plan', 'Sur le plan (origine + échelle)'], ['manual', 'Coordonnées réelles (lat. / long.)']], hint: 'Coordonnées réelles : le site est placé sur le plan d’après sa latitude et sa longitude ; entre deux sites ainsi placés, distance et azimut sont géodésiques (WGS 84).' },
          { key: 'lat', label: 'Latitude', kind: 'text', placeholder: '12,3653 ou 12°21\'55" N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'text', placeholder: '−1,5124 ou 1°30\'45" W', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Coordonnées', value: () => geoTxtDms(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du sol', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Hauteur de l’immeuble', value: () => fmt(siteHeightM(n), 0) + ' m' }
        );
        break;
      case 'obstacle':
        F.push(
          { key: 'kind', label: 'Nature', kind: 'select', options: [['hill', 'Colline / relief'], ['building', 'Bâtiment haut'], ['forest', 'Forêt']] },
          { key: 'heightM', label: 'Hauteur au-dessus du sol', kind: 'range', min: 5, max: 400, step: 1, unit: 'm' },
          { key: 'widthKm', label: 'Largeur (emprise)', kind: 'number', min: 0.05, max: 20, step: 0.05, unit: 'km' }
        );
        break;
      case 'idu':
        F.push(
          { kind: 'info', label: 'Ports', value: () => '4 × GbE RJ45 + 2 × 10 GbE SFP+' },
          { key: 'acm', label: 'Modulation adaptative (ACM)', kind: 'check' },
          { key: 'maxMod', label: p.acm ? 'Modulation maximale' : 'Modulation fixe', kind: 'select', options: fhModOpts(ficheRadioDe(neighborOfType(n, 'odu', ['if']))) },
          { key: 'xpic', label: 'XPIC (annuleur de polarisation croisée)', kind: 'check', hint: 'Nécessaire si les antennes sont en double polarisation V+H.' },
          ...(S.topo.settings.modeles === 'uit' ? [{ key: 'signatureKn', label: 'Signature normalisée Kn (M + NM)', kind: 'number', min: 0, max: 10, step: 0.01, hint: 'Fiche du constructeur (UIT-R F.1093) : évanouissements sélectifs de la P.530-19 § 5.1. Vide ou 0 : non comptés.' }] : []),
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text', placeholder: 'all ou 100,200,300' }
        );
        break;
      case 'odu': {
        const band = RP.getFhBand(p.band);
        F.push(
          { key: 'band', label: 'Bande de fréquence', kind: 'select', options: fhBandOpts() },
          { key: 'txPowerDbm', label: 'Puissance d’émission Tx', kind: 'range', min: -10, max: band.txMax, step: 1, unit: 'dBm' },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          { key: 'lossDb', label: 'Pertes de branchement', kind: 'number', min: 0, max: 6, step: 0.1, unit: 'dB' },
          ...radioFields(n, band),
          ...freqPlanFields(n),
          { kind: 'info', label: 'Puissance max de la bande', value: () => band.txMax + ' dBm' },
          { kind: 'info', label: 'Portée typique', value: () => band.typicalHopKm }
        );
        break;
      }
      case 'fullOutdoor': {
        const band = RP.getFhBand(p.band);
        F.push(
          { key: 'band', label: 'Bande de fréquence', kind: 'select', options: fhBandOpts() },
          { key: 'txPowerDbm', label: 'Puissance d’émission Tx', kind: 'range', min: -10, max: band.txMax, step: 1, unit: 'dBm' },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          ...radioFields(n, band),
          ...freqPlanFields(n),
          { key: 'diameterM', label: 'Antenne intégrée', kind: 'select', options: opt([0.3, 0.6, 0.9]).map(([v]) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'polarization', label: 'Polarisation', kind: 'select', options: polOpts },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'acm', label: 'Modulation adaptative (ACM)', kind: 'check' },
          { key: 'maxMod', label: p.acm ? 'Modulation maximale' : 'Modulation fixe', kind: 'select', options: fhModOpts(ficheRadioDe(n)) },
          { key: 'xpic', label: 'XPIC', kind: 'check' },
          ...(S.topo.settings.modeles === 'uit' ? [{ key: 'signatureKn', label: 'Signature normalisée Kn (M + NM)', kind: 'number', min: 0, max: 10, step: 0.01, hint: 'Fiche du constructeur (UIT-R F.1093) : évanouissements sélectifs de la P.530-19 § 5.1. Vide ou 0 : non comptés.' }] : []),
          { key: 'uplink', label: 'Sortie réseau', kind: 'select', options: [['rj45', 'RJ45 PoE++ (2,5 GbE)'], ['fiber', 'Fibre SFP+ (10 GbE)']] },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' },
          { kind: 'info', label: 'Gain d’antenne', value: () => fmt(RP.dishGainDbi(num(p.diameterM, 0.6), band.f), 1) + ' dBi' },
          { key: 'azErrDeg', label: 'Dépointage azimut', kind: 'range', min: -5, max: 5, step: 0.1, unit: '°', diag: true }
        );
        break;
      }
      case 'antenna': {
        const odu = neighborOfType(n, 'odu', ['if']);
        const band = odu ? RP.getFhBand(odu.props.band) : null;
        // Catalogue constructeur : antennes du poste dont la bande couvre celle de l'ODU (± 10 %)
        const K = MBV.Catalogue;
        const dansBande = (a) => !band || (band.f * 1000 >= a.fMinMHz * 0.9 && band.f * 1000 <= a.fMaxMHz * 1.1);
        const cats = K && K.magasin ? K.magasin.antennes.filter(dansBande).sort((x, y) => x.id.localeCompare(y.id)) : [];
        // Copie du projet d'abord (format 5), puis catalogue du poste
        const cat = p.catalogueId && K && K.trouverPour ? K.trouverPour(S.topo, 'antenne', p.catalogueId) : null;
        const optsCat = [['', 'Générique (gain d’après le diamètre, UIT-R F.699)']].concat(cats.map((a) => [a.id, `${a.fabricant ? a.fabricant + ' ' : ''}${a.modele} — ${fmt(a.gainDbi, 1)} dBi`]));
        if (p.catalogueId && !cats.some((a) => a.id === p.catalogueId)) optsCat.push([p.catalogueId, `${p.catalogueId} (${!cat ? 'absente de ce poste' : !dansBande(cat) ? 'hors de la bande de l’ODU' : 'copie du projet'})`]);
        F.push(
          { key: 'catalogueId', label: 'Modèle (catalogue constructeur)', kind: 'select', options: optsCat, hint: cats.length || p.catalogueId ? 'Gain réel du fichier du constructeur, diagramme pour le dépointage, les interférences et la XPD.' : 'Aucune antenne du catalogue de ce poste pour cette bande (réglages du projet → Gérer les catalogues…).' },
          { key: 'diameterM', label: cat ? 'Diamètre (non utilisé : antenne du catalogue)' : 'Diamètre', kind: 'select', options: RP.FH_DISH_SIZES.map((v) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'polarization', label: 'Polarisation', kind: 'select', options: polOpts },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { kind: 'info', label: 'Gain', value: () => (band ? (cat ? fmt(cat.gainDbi + 20 * Math.log10((band.f * 1000) / cat.fMHz), 1) + ' dBi à ' + fmt(band.f, 1) + ' GHz (catalogue : ' + fmt(cat.gainDbi, 1) + ' dBi à ' + fmt(cat.fMHz / 1000, 3) + ' GHz)' : fmt(RP.dishGainDbi(num(p.diameterM, 0.6), band.f), 1) + ' dBi à ' + fmt(band.f, 1) + ' GHz') : 'raccordez une ODU') },
          { kind: 'info', label: 'Ouverture à −3 dB', value: () => (cat && Number.isFinite(cat.ouvertureH) ? fmt(cat.ouvertureH, 2) + '° (catalogue)' : band ? fmt(RP.dishBeamwidthDeg(num(p.diameterM, 0.6), band.f), 2) + '°' : '—') },
          { key: 'azErrDeg', label: 'Dépointage azimut', kind: 'range', min: -5, max: 5, step: 0.1, unit: '°', diag: true }
        );
        break;
      }
      case 'blrBts': {
        const band = RP.getBlrBand(p.band);
        F.push(
          { key: 'band', label: 'Bande', kind: 'select', options: blrBandOpts() },
          { key: 'channelMHz', label: 'Largeur de canal', kind: 'select', options: band.channels.map((c) => [String(c), c + ' MHz']) },
          { key: 'antenne', label: 'Antenne de la station', kind: 'select', defaut: 'passive', options: antenneOpts(band.f), hint: antenneOpts(band.f).length > 1 ? 'Passive : antenne de secteur. Active (Massive MIMO) : un faisceau formé vers chaque CPE.' : 'Pas d’antenne active dans cette bande (3,5 ou 26 GHz seulement).' },
          { key: 'txPowerDbm', label: 'Puissance Tx', kind: 'range', min: 0, max: band.txMax, step: 1, unit: 'dBm', when: () => !antenneCfg(n) },
          { key: 'sectorDeg', label: 'Ouverture du secteur', kind: 'select', options: [['60', '60°'], ['90', '90°'], ['120', '120°']], when: () => !antenneCfg(n) },
          { key: 'azimuthDeg', label: antenneCfg(n) ? 'Azimut du panneau' : 'Azimut du secteur', kind: 'range', min: 0, max: 359, step: 1, unit: '°' },
          ...antenneActiveFields(n, false),
          emfField(n),
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'acm', label: 'Modulation adaptative', kind: 'check' },
          { key: 'maxMod', label: 'MCS maximal', kind: 'select', options: blrModOpts() },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' },
          { kind: 'info', label: 'Gain du secteur', value: () => fmt(RP.sectorGainDbi(num(p.sectorDeg, 90)), 1) + ' dBi', when: () => !antenneCfg(n) },
          { kind: 'info', label: 'CPE raccordés', value: () => radioLinksOf(n).length }
        );
        break;
      }
      case 'blrCpe':
        F.push(
          { key: 'install', label: 'Installation', kind: 'select', options: [['outdoor', 'Outdoor (antenne directive en façade)'], ['indoor', 'Indoor (derrière une fenêtre / un mur)']] },
          { key: 'txPowerDbm', label: 'Puissance Tx', kind: 'range', min: 0, max: 27, step: 1, unit: 'dBm' },
          { key: 'heightM', label: 'Hauteur de fixation', kind: 'range', min: 2, max: mountMaxHeight(n), step: 1, unit: 'm', hint: mountHint(n) },
          { key: 'wallLossDb', label: 'Pertes de mur', kind: 'number', min: 0, max: 30, step: 1, unit: 'dB', when: () => p.install === 'indoor' },
          { key: 'accessVlan', label: 'VLAN d’accès (port client)', kind: 'number', min: 0, max: 4094, step: 1, hint: 'Le CPE tague le trafic de l’abonné avec ce VLAN (0 = aucun).' },
          { key: 'azErrDeg', label: 'Dépointage', kind: 'range', min: -30, max: 30, step: 1, unit: '°', diag: true }
        );
        break;
      case 'satellite': {
        const orbit = SP.getOrbit(p.orbit);
        const band = SP.getBand(p.band);
        F.push(
          { key: 'orbit', label: 'Orbite', kind: 'select', options: Object.values(SP.ORBITS).map((o) => [o.id, o.label]) },
          { key: 'band', label: 'Bande', kind: 'select', options: Object.values(SP.BANDS).map((b) => [b.id, b.label]) },
          { key: 'lonDeg', label: 'Position orbitale', kind: 'number', min: -180, max: 180, step: 0.5, unit: '° E', when: () => p.orbit === 'GEO', hint: 'Longitude du satellite géostationnaire (négatif = Ouest).' },
          { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Position figée (élévation fixe)'], ['moving', 'Défilement réel (horloge de simulation)']], when: () => p.orbit !== 'GEO', hint: 'En défilement, lancez l’horloge (▶) dans la barre d’outils du canevas.' },
          { key: 'elevationDeg', label: 'Élévation de passage', kind: 'range', min: 10, max: 90, step: 1, unit: '°', when: () => p.orbit !== 'GEO' && p.motion !== 'moving', hint: 'Élévation du satellite servant vue depuis les stations.' },
          { key: 'satsPerPlane', label: 'Satellites par plan orbital', kind: 'number', min: 1, max: 120, step: 1, when: () => p.orbit !== 'GEO' && p.motion === 'moving', hint: 'Trop peu de satellites → trous de couverture.' },
          { key: 'passMaxElevDeg', label: 'Élévation maximale des passages', kind: 'range', min: 30, max: 90, step: 1, unit: '°', when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { kind: 'info', label: 'Écart / visibilité d’un satellite', value: () => { const c = constellationOf(n, S.sim.t); return `un passage toutes les ${fmt(c.spacingMin, 1)} min · visible ${fmt(c.passDurationMin, 1)} min`; }, when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { kind: 'info', label: 'Satellite servant (T+' + clockTxt(S.sim.t) + ')', value: () => { const c = constellationOf(n, S.sim.t); return c.serving ? `n° ${c.serving.index} · El ${fmt(c.serving.el, 1)}° · ${fmt(c.serving.slantKm, 0)} km` : 'aucun : trou de couverture'; }, when: () => p.orbit !== 'GEO' && p.motion === 'moving' },
          { key: 'outputBackoffDb', label: 'Recul de sortie (OBO)', kind: 'number', min: 0, max: 6, step: 0.5, unit: 'dB' },
          { kind: 'info', label: 'Altitude', value: () => orbit.altitudeKm.toLocaleString('fr-FR') + ' km' },
          { kind: 'info', label: 'Période orbitale', value: () => periodTxt(SP.orbitalPeriodMin(orbit.altitudeKm)) },
          { kind: 'info', label: 'Vitesse', value: () => fmt(SP.orbitalSpeedKmS(orbit.altitudeKm), 2) + ' km/s' },
          { kind: 'info', label: 'Fréquences ↑ / ↓', value: () => fmt(band.upGHz, 2) + ' / ' + fmt(band.downGHz, 2) + ' GHz' },
          { kind: 'info', label: 'PIRE / G/T satellite', value: () => fmt(band.satEirpDbw + orbit.eirpOffset, 0) + ' dBW / ' + fmt(band.satGtDbK + orbit.gtOffset, 0) + ' dB/K' },
          { kind: 'info', label: 'Polarisation', value: () => band.polarization },
          { kind: 'info', label: 'Remarque', value: () => orbit.description }
        );
        break;
      }
      case 'hub':
        F.push(
          { key: 'dishM', label: 'Antenne du Hub', kind: 'select', options: SP.HUB_DISHES.map((v) => [String(v), fmt(v, 1) + ' m']) },
          { key: 'hpaW', label: 'Amplificateur HPA/SSPA', kind: 'select', options: SP.HPA_POWERS.map((v) => [String(v), v + ' W']) },
          { key: 'lnbNfDb', label: 'Facteur de bruit LNB', kind: 'number', min: 0.3, max: 3, step: 0.1, unit: 'dB' },
          { key: 'fwdSymbolRate', label: 'Débit symbole voie aller', kind: 'number', min: 1, max: 200, step: 1, unit: 'Msymb/s' },
          { key: 'fwdMaxModcod', label: 'MODCOD max voie aller', kind: 'select', options: modcodOpts() },
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Position', value: () => geoTxt(geoOf(n)) },
          { key: 'localRain', label: 'Subit la pluie locale', kind: 'check', hint: 'Par défaut le téléport est supposé hors de l’orage.' },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'vsatAntenna': {
        const lk = radioLinksOf(n)[0];
        const st = lk && lk.state;
        F.push(
          { key: 'dishM', label: 'Diamètre', kind: 'select', options: SP.VSAT_DISHES.map((v) => [String(v), fmt(v, 2) + ' m']) },
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Position', value: () => geoTxt(geoOf(n)) },
          { key: 'groundM', label: 'Altitude du site', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { kind: 'info', label: 'Pointage calculé (Az / El / Skew)', value: () => (st && st.ideal ? `${fmt(st.ideal.azimuth, 1)}° / ${fmt(st.ideal.elevation, 1)}° / ${fmt(st.ideal.skew, 1)}°` : st && st.sat ? 'satellite défilant : poursuite automatique' : 'reliez l’antenne à un satellite GEO') },
          { key: 'autoPoint', label: 'Pointage automatique (parfait)', kind: 'check', hint: 'Décochez pour saisir vous-même l’azimut, l’élévation et le skew calculés.' },
          { key: 'azimuthDeg', label: 'Azimut réglé', kind: 'number', min: 0, max: 359.9, step: 0.1, unit: '°', when: () => p.autoPoint === false },
          { key: 'elevationDeg', label: 'Élévation réglée', kind: 'number', min: 0, max: 90, step: 0.1, unit: '°', when: () => p.autoPoint === false },
          { key: 'skewDeg', label: 'Skew (polarisation) réglé', kind: 'number', min: -90, max: 90, step: 0.5, unit: '°', when: () => p.autoPoint === false }
        );
        break;
      }
      case 'buc':
        F.push(
          { key: 'powerW', label: 'Puissance du BUC', kind: 'select', options: SP.BUC_POWERS.map((v) => [String(v), v + ' W (' + fmt(U.wattToDbw(v), 1) + ' dBW)']) },
          { kind: 'info', label: 'Rôle', value: () => 'Convertit la FI (bande L) du modem en fréquence montante et l’amplifie.' }
        );
        break;
      case 'lnb':
        F.push(
          { key: 'nfDb', label: 'Facteur de bruit (NF)', kind: 'number', min: 0.3, max: 3, step: 0.1, unit: 'dB' },
          { kind: 'info', label: 'Température de bruit', value: () => fmt(SP.lnbNoiseTempK(num(p.nfDb, 0.8)), 0) + ' K' },
          { kind: 'info', label: 'Rôle', value: () => 'Amplifie le signal descendant très faible et le convertit en bande L vers le modem.' }
        );
        break;
      case 'vsatModem':
        F.push(
          { key: 'acm', label: 'ACM (DVB-S2X)', kind: 'check' },
          { key: 'retSymbolRate', label: 'Débit symbole voie retour', kind: 'number', min: 0.25, max: 30, step: 0.25, unit: 'Msymb/s' },
          { key: 'retMaxModcod', label: 'MODCOD max voie retour', kind: 'select', options: modcodOpts() },
          { key: 'accessVlan', label: 'VLAN d’accès (port LAN)', kind: 'number', min: 0, max: 4094, step: 1 },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'router':
        F.push(
          { key: 'loopback', label: 'Adresse loopback', kind: 'text' },
          { key: 'mpls', label: 'MPLS (LDP) activé', kind: 'check' },
          { key: 'frr', label: 'MPLS Fast Reroute', kind: 'check', when: () => p.mpls !== false },
          { key: 'interVlan', label: 'Routage inter-VLAN', kind: 'check', hint: 'Décocher pour isoler les VLAN (clients séparés).' },
          { key: 'vlans', label: 'VLAN (sous-interfaces)', kind: 'text', placeholder: 'all ou 100,200' }
        );
        break;
      case 'switch':
        F.push(
          { key: 'vlans', label: 'VLAN autorisés (trunk)', kind: 'text', placeholder: 'all ou 100,200,300' },
          { key: 'erps', label: 'ERPS G.8032 (anneau)', kind: 'check' },
          { key: 'rplOwner', label: 'Propriétaire du RPL', kind: 'check', when: () => !!p.erps },
          { key: 'l3', label: 'Fonctions L3 (routage)', kind: 'check' }
        );
        break;
      case 'd2dSat': {
        const pr = D2.getProfile(p.profile);
        const band = D2.getBand(p.band || pr.band);
        const leo = pr.orbit !== 'GEO';
        F.push(
          { key: 'profile', label: 'Système', kind: 'select', options: Object.values(D2.PROFILES).map((x) => [x.id, x.label]) },
          { kind: 'info', label: 'Principe', value: () => pr.description },
          { key: 'band', label: 'Bande de fréquences', kind: 'select', options: [['', 'Bande du système (' + D2.getBand(pr.band).label + ')']].concat(Object.values(D2.BANDS).map((b) => [b.id, b.label + (b.family === 'MNO' ? ' · opérateur' : ' · MSS')])), hint: 'Bande « opérateur » : spectre terrestre de l’opérateur mobile réutilisé depuis l’espace. Bande MSS : spectre réservé au satellite.' },
          { key: 'channelMHz', label: 'Largeur du canal', kind: 'select', options: [['0', 'Canal du système (' + fmt(pr.channelMHz, pr.channelMHz < 1 ? 1 : 0) + ' MHz)'], ['0.2', '200 kHz (NB-IoT)'], ['1.4', '1,4 MHz (LTE-M)'], ['3', '3 MHz'], ['5', '5 MHz'], ['10', '10 MHz'], ['20', '20 MHz']] },
          { key: 'beamPowerW', label: 'Puissance par faisceau', kind: 'number', min: 0, max: 200, step: 0.5, unit: 'W', hint: '0 = valeur du système (' + fmt(pr.beamPowerW, 1) + ' W).' },
          { key: 'reuse', label: 'Réutilisation de fréquence', kind: 'select', options: [['0', 'Celle du système (' + pr.reuse + ')'], ['1', '1 (toutes les fréquences dans chaque faisceau)'], ['3', '3 faisceaux'], ['4', '4 faisceaux'], ['7', '7 faisceaux']], hint: 'Plus la réutilisation est faible, plus la capacité est grande… et le brouillage entre faisceaux fort.' },
          { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Position figée (élévation fixe)'], ['moving', 'Défilement réel (horloge de simulation)']], when: () => leo, hint: 'En défilement, lancez l’horloge (▶) dans la barre d’outils du canevas.' },
          { key: 'elevationDeg', label: 'Élévation du satellite servant', kind: 'range', min: 5, max: 90, step: 1, unit: '°', when: () => leo && p.motion !== 'moving', hint: `Élévation minimale du système : ${pr.minElevationDeg}°.` },
          { key: 'satsPerPlane', label: 'Satellites par plan orbital', kind: 'number', min: 0, max: 120, step: 1, when: () => leo && p.motion === 'moving', hint: '0 = valeur par défaut du système. Trop peu de satellites → trous de couverture.' },
          { key: 'passMaxElevDeg', label: 'Élévation maximale des passages', kind: 'range', min: 30, max: 90, step: 1, unit: '°', when: () => leo && p.motion === 'moving' },
          { kind: 'info', label: 'Satellite servant (T+' + clockTxt(S.sim.t) + ')', value: () => { const c = d2dConstellation(n, S.sim.t); return c.serving ? `n° ${c.serving.index} · El ${fmt(c.serving.el, 1)}° · ${fmt(c.serving.slantKm, 0)} km` : 'aucun : trou de couverture'; }, when: () => leo && p.motion === 'moving' },
          { key: 'satsTotal', label: 'Satellites de la constellation', kind: 'number', min: 0, max: 20000, step: 1, when: () => leo, hint: `0 = ${pr.satsTotal} (valeur du système). Sert à la disponibilité et à la revisite.` },
          { key: 'backgroundUsers', label: 'Autres utilisateurs actifs dans le faisceau', kind: 'number', min: 0, max: 5000, step: 1, hint: 'Abonnés simulés qui partagent la capacité du faisceau avec les terminaux du canevas.' },
          { kind: 'info', label: 'Altitude · période', value: () => fmt(pr.altitudeKm, 0) + ' km · ' + periodTxt(SP.orbitalPeriodMin(pr.altitudeKm)) },
          { kind: 'info', label: 'Fréquences ↑ / ↓', value: () => fmt(band.ulMHz, 1) + ' / ' + fmt(band.dlMHz, 1) + ' MHz' },
          { kind: 'info', label: 'Antenne du satellite', value: () => `${pr.antenna === 'reseau' ? 'réseau actif' : 'réflecteur'} ${fmt(D2.apertureM2(pr), 1)} m² · ${fmt(D2.apertureGainDbi(D2.apertureM2(pr), band.dlMHz, pr.efficiency), 1)} dBi` },
          { kind: 'info', label: 'Charge utile', value: () => (pr.payload === 'regeneratif' ? 'régénérative (station de base à bord)' : 'transparente (« bent-pipe », station de base au sol)') },
          { kind: 'info', label: 'Terminaux compatibles', value: () => pr.ueCompat }
        );
        break;
      }
      case 'ntnGateway':
        F.push(
          { kind: 'info', label: 'Rôle', value: () => 'Station sol du système satellite : reçoit la liaison de connexion (feeder, bande Ka ou C) et la remet au cœur mobile de l’opérateur.' },
          { key: 'groundM', label: 'Altitude du site', kind: 'number', min: 0, max: 3000, step: 1, unit: 'm' },
          { key: 'localRain', label: 'Subit la pluie locale', kind: 'check', hint: 'Un orage sur la station sol coupe le feeder en bande Ka : avec une charge utile transparente, tous les terminaux perdent le service.' },
          { key: 'vlans', label: 'VLAN autorisés', kind: 'text' }
        );
        break;
      case 'mobileCore':
        F.push(
          { kind: 'info', label: 'Rôle', value: () => 'Cœur de réseau de l’opérateur mobile (EPC 4G / 5GC) : authentification des abonnés, mobilité, passerelle vers Internet.' },
          { key: 'ntnAgreement', label: 'Accord avec l’opérateur satellite', kind: 'check', hint: 'Sans accord (itinérance satellite), les abonnés sont refusés sur la cellule satellite : urgences seulement.' },
          { key: 'thresholdDbm', label: 'Seuil de bascule vers le satellite', kind: 'range', min: -130, max: -95, step: 1, unit: 'dBm', hint: 'En dessous de ce RSRP terrestre, le terminal cherche la cellule satellite. Le réseau terrestre reste prioritaire.' },
          { key: 'loopback', label: 'Adresse loopback', kind: 'text' },
          { key: 'interVlan', label: 'Routage inter-VLAN', kind: 'check' },
          { key: 'vlans', label: 'VLAN (sous-interfaces)', kind: 'text', placeholder: 'all ou 100,200' }
        );
        break;
      case 'ue':
      case 'iotDevice':
      case 'vehicle': {
        const envOpts = Object.values(D2.ENVIRONMENTS).map((e) => [e.id, e.label]);
        if (n.type === 'ue') F.push({ key: 'terminal', label: 'Terminal', kind: 'select', options: [['smartphone', D2.TERMINALS.smartphone.label], ['smartphoneHpue', D2.TERMINALS.smartphoneHpue.label]] }, { key: 'environment', label: 'Où se trouve le terminal', kind: 'select', options: envOpts });
        if (n.type === 'vehicle') F.push({ key: 'antenna', label: 'Antenne', kind: 'select', options: [['toit', 'Antenne de toit (module télématique)'], ['interieur', 'Smartphone dans l’habitacle']] });
        if (n.type === 'iotDevice') F.push({ key: 'environment', label: 'Emplacement du capteur', kind: 'select', options: envOpts });
        if (S.topo.settings.modeles === 'uit')
          F.push(
            { key: 'zone', label: 'Zone (3GPP TR 38.811)', kind: 'select', options: Object.entries(D2.ZONES).map(([k, v]) => [k, v]), hint: 'Probabilité de visibilité directe, ombrage et encombrement des tableaux 6.6.1 et 6.6.2 (bandes S et Ka).' },
            { key: 'batiment', label: 'Bâtiment (terminal à l’intérieur)', kind: 'select', options: [['traditionnel', 'Traditionnel'], ['thermique', 'Haute efficacité thermique (vitrage métallisé, isolation)']], hint: 'Pénétration dans le bâtiment UIT-R P.2109 (médiane), à la place de la valeur forfaitaire.' }
          );
        F.push(
          { key: 'ntnChip', label: 'Puce NTN 3GPP (Rel-17)', kind: 'check', hint: 'Indispensable pour les systèmes NB-NTN / NR-NTN (précompensation GNSS). Un smartphone 4G classique ne fonctionne qu’avec le Direct-to-Cell LTE.' },
          { key: 'simNtn', label: 'Abonnement autorisé sur le satellite', kind: 'check' },
          { key: 'los', label: 'Vue dégagée du ciel (visibilité directe)', kind: 'check', hint: 'Décoché : masquage par la végétation ou les bâtiments (perte d’encombrement TR 38.811).' },
          { key: 'beamPos', label: 'Position dans le faisceau', kind: 'range', min: 0, max: 1.5, step: 0.05, hint: '0 = centre du faisceau, 1 = bord à −3 dB, au-delà : hors faisceau.' }
        );
        if (n.type !== 'iotDevice') F.push({ key: 'ulRb', label: 'Blocs de ressources montants', kind: 'number', min: 0, max: 100, step: 1, hint: '0 = 1 bloc pour le bilan ; la capacité utilise l’allocation optimale calculée.' });
        if (n.type === 'iotDevice')
          F.push(
            { key: 'ulTonesKHz', label: 'Sous-porteuse montante NB-IoT', kind: 'select', options: [['3.75', '3,75 kHz (1 tonalité)'], ['15', '15 kHz (1 tonalité)']] },
            { key: 'reportsPerDay', label: 'Messages par jour', kind: 'number', min: 1, max: 1440, step: 1 },
            { key: 'payloadBytes', label: 'Taille d’un message', kind: 'number', min: 1, max: 1600, step: 1, unit: 'octets' },
            { key: 'capacityMAh', label: 'Capacité de la pile', kind: 'number', min: 100, max: 40000, step: 100, unit: 'mAh' },
            { key: 'gnssFixS', label: 'Durée du point GNSS avant émission', kind: 'number', min: 0, max: 60, step: 0.5, unit: 's' },
            { key: 'rai', label: 'Libération immédiate (RAI)', kind: 'check', hint: 'Release Assistance Indication : le module repasse en veille sans attendre la fin de la connexion.' },
            { key: 'ephemerisAgeS', label: 'Âge des éphémérides', kind: 'number', min: 0, max: 86400, step: 10, unit: 's', hint: 'Des éphémérides anciennes faussent la précompensation Doppler.' }
          );
        if (n.type !== 'iotDevice' || p.motion === 'route')
          F.push(
            { key: 'motion', label: 'Mouvement', kind: 'select', options: [['fixed', 'Immobile'], ['route', 'Sur un trajet (horloge de simulation)']], hint: 'Le terminal fait l’aller-retour sur le trajet ; lancez l’horloge (▶) dans la barre du canevas.' },
            { key: 'routeKm', label: 'Longueur du trajet', kind: 'number', min: 1, max: 2000, step: 1, unit: 'km', when: () => p.motion === 'route' },
            { key: 'routeHeadingDeg', label: 'Direction du trajet', kind: 'range', min: 0, max: 359, step: 1, unit: '°', when: () => p.motion === 'route', hint: '0° = Nord (haut du plan), 90° = Est.' },
            { key: 'speedKmh', label: 'Vitesse', kind: 'number', min: 1, max: 1000, step: 1, unit: 'km/h', when: () => p.motion === 'route' },
            { kind: 'info', label: 'Position sur le trajet (T+' + clockTxt(S.sim.t) + ')', value: () => { const r = routeKmAt(n); return `${fmt(r.s, 1)} km sur ${fmt(r.L, 0)} km (${r.back ? 'retour' : 'aller'})`; }, when: () => p.motion === 'route' }
          );
        F.push(
          { key: 'coordMode', label: 'Coordonnées', kind: 'select', options: [['plan', 'Depuis la position sur le plan'], ['manual', 'Saisie manuelle']] },
          { key: 'lat', label: 'Latitude', kind: 'number', min: -80, max: 80, step: 0.01, unit: '° N', when: () => p.coordMode === 'manual' },
          { key: 'lon', label: 'Longitude', kind: 'number', min: -180, max: 180, step: 0.01, unit: '° E', when: () => p.coordMode === 'manual' },
          { kind: 'info', label: 'Réseau utilisé', value: () => { const a = S.topo.links.filter((l) => (l.medium === 'd2d' || l.medium === 'cell') && (l.a === n.id || l.b === n.id)).find((l) => l.state && l.state.up); return a ? (a.medium === 'd2d' ? 'satellite (' + a.state.label + ')' : 'cellule terrestre (' + a.state.label + ')') : 'aucun'; } },
          ...ipFields()
        );
        break;
      }
      default:
        if (n.type === 'gnodeb') {
          const actif = () => !!antenneCfg(n);
          F.push(
            { key: 'antenne', label: 'Antenne de la cellule', kind: 'select', defaut: 'passive', options: antenneOpts(), hint: 'Passive : antenne de secteur, cellule 4G LTE. Active (Massive MIMO) : cellule 5G NR, un faisceau formé vers chaque terminal (3GPP TR 38.901).' },
            { key: 'cellBand', label: 'Bande de la cellule 4G', kind: 'select', options: Object.values(D2.BANDS).filter((b) => b.family === 'MNO').map((b) => [b.id, b.label]), hint: 'Utilisé quand des terminaux mobiles (smartphone, capteur, véhicule) sont reliés à cette station.', when: () => !actif() },
            { key: 'cellTxDbm', label: 'Puissance d’émission', kind: 'number', min: 20, max: 49, step: 1, unit: 'dBm', when: () => !actif() },
            { key: 'cellGainDbi', label: 'Gain de l’antenne sectorielle', kind: 'number', min: 0, max: 21, step: 0.5, unit: 'dBi', when: () => !actif() },
            { key: 'cellHeightM', label: 'Hauteur de l’antenne', kind: 'number', min: 10, max: 150, step: 1, unit: 'm' },
            { key: 'cellChannelMHz', label: 'Largeur du canal', kind: 'select', options: [['5', '5 MHz'], ['10', '10 MHz'], ['15', '15 MHz'], ['20', '20 MHz']], when: () => !actif() },
            ...antenneActiveFields(n, true),
            emfField(n),
            { key: 'terrain', label: 'Environnement', kind: 'select', options: [['rural', 'Rural dégagé'], ['suburbain', 'Suburbain'], ['urbain', 'Urbain']], hint: actif() ? 'Modèle de propagation du 3GPP TR 38.901 : urbain et suburbain → UMa, rural → RMa.' : undefined }
          );
        }
        if (isEndpoint(n)) F.push(...ipFields());
    }
    // Relief réel : l'altitude du sol vient des tuiles importées (la valeur saisie ne sert que hors tuiles)
    const ig = F.findIndex((x) => x.key === 'groundM');
    if (ig >= 0) {
      const mnt = () => (M.reliefReel() ? M.altitudeMnt(n) : null);
      const f0 = F[ig];
      F[ig] = Object.assign({}, f0, { when: () => mnt() === null && (!f0.when || f0.when()), hint: M.reliefReel() ? 'Aucune tuile d’altitudes à cet endroit : la valeur saisie est utilisée.' : f0.hint });
      F.splice(ig + 1, 0, { kind: 'info', label: f0.label + ' (relief réel)', value: () => fmt(mnt(), 0) + ' m, lue dans le MNT', when: () => mnt() !== null });
    }
    F.push({ key: 'failed', label: 'Simuler une panne', kind: 'check', diag: true });
    return F;
  }
  function periodTxt(min) {
    if (min > 120) {
      const h = Math.floor(min / 60);
      const m = Math.round(min - h * 60);
      return `${h} h ${String(m).padStart(2, '0')} min`;
    }
    return fmt(min, 1) + ' min';
  }
  function geoTxt(g) {
    return `${fmt(Math.abs(g.lat), 3)}° ${g.lat >= 0 ? 'N' : 'S'}, ${fmt(Math.abs(g.lon), 3)}° ${g.lon >= 0 ? 'E' : 'O'}`;
  }
  /** Coordonnées en degrés, minutes, secondes et en degrés décimaux. */
  function geoTxtDms(g) {
    return `${PROJET.angleDms(g.lat, 'lat')}, ${PROJET.angleDms(g.lon, 'lon')} (${fmt(g.lat, 5)} ; ${fmt(g.lon, 5)})`;
  }

  function freqPlanFields(n) {
    const chans = [];
    for (let c = 1; c <= Math.max(RP.fhChannelCount(n.props.band, num(n.props.channelMHz, 28)), Math.round(num(n.props.channelNo, 1))); c++) chans.push([String(c), 'Canal ' + c]);
    return [
      { key: 'channelNo', label: 'Canal (plan de fréquences)', kind: 'select', options: chans, hint: 'Les deux extrémités d’un bond utilisent le même numéro de canal.' },
      { key: 'txHalf', label: 'Demi-bande d’émission', kind: 'select', options: [['auto', 'Automatique (opposée à l’autre extrémité)'], ['low', 'Basse (émet en bas, reçoit en haut)'], ['high', 'Haute (émet en haut, reçoit en bas)']], hint: 'Règle du site : toutes les ODU d’un même pylône émettent dans la même demi-bande.' },
      { kind: 'info', label: 'Fréquences', value: () => fhTxInfo(n) },
    ];
  }

  function linkFieldsFor(l) {
    if ((l.medium === 'ethernet' || l.medium === 'fiber') && !l.props.capacityMbps) l.props.capacityMbps = NET.WIRED_CAPACITY[l.medium];
    if (l.medium === 'fh' && !l.props.protection) l.props.protection = '1+0';
    const F = [{ key: 'name', label: 'Nom du lien', kind: 'text', placeholder: linkName(l) }];
    if (l.medium === 'ethernet' || l.medium === 'fiber') {
      F.push({ key: 'capacityMbps', label: 'Débit du port', kind: 'select', options: l.medium === 'fiber' ? [['1000', '1 GbE'], ['10000', '10 GbE'], ['100000', '100 GbE']] : [['100', '100 Mbit/s'], ['1000', '1 GbE'], ['2500', '2,5 GbE'], ['10000', '10 GbE']] });
    }
    if (l.medium === 'fh') {
      if (l.props.sdSpacingM === undefined) l.props.sdSpacingM = 10;
      if (l.props.sdDiamM === undefined) l.props.sdDiamM = '0';
      const sd = () => l.props.protection === '1+1 SD';
      F.push(
        { key: 'protection', label: 'Configuration', kind: 'select', options: [['1+0', '1+0 (sans protection)'], ['1+1', '1+1 HSB (protection matérielle)'], ['1+1 SD', '1+1 HSB + diversité d’espace (SD)'], ['1+1 FD', '1+1 HSB + diversité de fréquence (FD)']] },
        { key: 'fdSpacingMHz', label: 'Écart entre les deux fréquences (Δf)', kind: 'range', min: 28, max: 1000, step: 1, unit: 'MHz', when: () => l.props.protection === '1+1 FD', hint: 'Seconde paire de canaux de la même bande. Amélioration calculée en modèles UIT-R complets (P.530-19 § 6.2.5.2 : au-delà de 500 MHz, plus de gain).' },
        { key: 'sdSpacingM', label: 'Écart vertical des antennes (S)', kind: 'range', min: 2, max: 30, step: 1, unit: 'm', when: sd, hint: 'À chaque extrémité, l’antenne de diversité est fixée S mètres sous l’antenne principale.' },
        { key: 'sdDiamM', label: 'Antenne de diversité', kind: 'select', options: [['0', 'Identique à l’antenne principale']].concat(RP.FH_DISH_SIZES.map((v) => [String(v), 'Ø ' + fmt(v, 1) + ' m'])), when: sd }
      );
    }
    if (!['if', 'coax'].includes(l.medium)) {
      F.push({ key: 'backup', label: 'Lien de secours (backup)', kind: 'check', hint: 'Utilisé uniquement si le chemin principal est coupé.' });
      F.push({ key: 'rpl', label: 'Lien RPL (anneau ERPS)', kind: 'check', hint: 'Lien bloqué en temps normal pour éviter la boucle.' });
    }
    F.push({ key: 'cut', label: 'Lien coupé', kind: 'check', diag: true });
    return F;
  }

  /* --- Antennes actives (Massive MIMO) dans l'inspecteur --- */
  /** Configuration de l'antenne active d'une gNodeB ou d'une BTS BLR (null : antenne passive ou bande incompatible). */
  function antenneCfg(n) {
    const band = n.type === 'blrBts' ? RP.getBlrBand(n.props.band).f : undefined;
    return MOT.antenneActive(n, band);
  }
  /** Choix d'antenne : passive, puis les panneaux de la bande (fGHz absente : tous, gNodeB). */
  function antenneOpts(fGHz) {
    const o = [['passive', fGHz === undefined ? 'Passive (antenne de secteur, 4G LTE)' : 'Passive (antenne de secteur)']];
    for (const c of MBV.Mimo.CONFIGS) if (fGHz === undefined || Math.abs(c.fGHz - fGHz) <= 1) o.push([c.id, `Active ${c.id === 'mmw-384' ? '384 éléments (26 GHz)' : c.id}${fGHz === undefined ? (c.fGHz > 7.125 ? ' — 5G NR n258, 26 GHz' : ' — 5G NR n78, 3,5 GHz') : ''}`]);
    return o;
  }
  /** Réglages d'une antenne active (affichés seulement si elle est choisie). */
  function antenneActiveFields(n, gnodeb) {
    const p = n.props;
    const aa = () => antenneCfg(n);
    const base = () => MBV.Mimo.CONFIGS.find((c) => c.id === p.antenne) || MBV.Mimo.CONFIGS[2];
    const F = [];
    if (gnodeb) F.push({ key: 'azimuthDeg', label: 'Azimut du premier panneau', kind: 'range', min: 0, max: 359, step: 1, unit: '°', defaut: 0, when: () => !!aa(), hint: 'Site à trois panneaux : azimut du premier (0° = Nord, haut du plan) ; les deux autres à + 120° et + 240°. Chaque terminal est servi par le panneau le plus proche (± 60°).' });
    F.push(
      { key: 'inclinaisonElecDeg', label: 'Inclinaison électrique', kind: 'number', min: -15, max: 30, step: 0.5, unit: '°', defaut: base().inclinaisonElecDeg, when: () => !!aa(), hint: 'Vers le bas. Fixe le pointage vertical des sous-réseaux et des faisceaux SSB.' },
      { key: 'inclinaisonMecaDeg', label: 'Inclinaison mécanique', kind: 'number', min: -15, max: 30, step: 0.5, unit: '°', defaut: 0, when: () => !!aa() },
      { key: 'puissanceW', label: 'Puissance totale des émetteurs', kind: 'number', min: 0.01, max: 1000, step: 1, unit: 'W', defaut: base().puissanceW, when: () => !!aa() }
    );
    if (gnodeb) {
      const B = () => MBV.Mimo.bandeNrDe(aa().cfg);
      F.push({ key: 'nrCanalMHz', label: 'Largeur du canal 5G', kind: 'select', defaut: () => String(B().defautMHz), options: [], when: () => !!aa() });
      const f = F[F.length - 1];
      Object.defineProperty(f, 'options', { get: () => (aa() ? Object.keys(B().nrb).map((m) => [m, `${m} MHz (${B().nrb[m]} blocs à ${B().scsKHz} kHz)`]) : []) });
      Object.defineProperty(f, 'defaut', { get: () => (aa() ? String(B().defautMHz) : '') });
      F.push({ kind: 'info', label: 'Bande 5G', value: () => B().label, when: () => !!aa() });
    }
    // MU-MIMO (étape 3) : précodage, couches simultanées ; contamination des pilotes (gNodeB, niveau master)
    const hyb = () => aa() && aa().cfg.mode === 'hybride';
    const nPorts = () => (aa() ? aa().cfg.trxV * aa().cfg.trxH : 1);
    F.push(
      { key: 'muMimo', label: 'Précodage MU-MIMO', kind: 'select', defaut: 'zf', options: Object.entries(MBV.Mimo.PRECODAGES).map(([v, t]) => [v, t]), when: () => !!aa() && !hyb(), hint: 'ZF : faisceaux qui s’annulent mutuellement (perte de gain si les terminaux sont proches en direction). MRT : faisceau maximal vers chacun, brouillage entre faisceaux. Aucun : un terminal à la fois.' },
      { key: 'couchesMax', label: 'Couches simultanées (max.)', kind: 'number', min: 1, max: 64, step: 1, defaut: () => String(aa() ? MBV.Mimo.couchesDefaut(aa().cfg) : ''), when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun', hint: 'Terminaux servis ensemble ; au-delà, des groupes se partagent le temps. Borné au nombre de ports par polarisation.' },
      { kind: 'info', label: 'MU-MIMO', value: () => 'Antenne hybride : un faisceau analogique à la fois (terminaux servis à tour de rôle).', when: () => !!hyb() }
    );
    Object.defineProperty(F[F.length - 2], 'max', { get: () => nPorts() });
    Object.defineProperty(F[F.length - 2], 'defaut', { get: () => (aa() ? String(MBV.Mimo.couchesDefaut(aa().cfg)) : '') });
    if (gnodeb)
      F.push(
        { key: 'pilotesCellules', label: 'Cellules voisines sur les mêmes pilotes', kind: 'number', min: 0, max: 6, step: 1, defaut: 0, when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun', hint: 'Master : réutilisation des séquences SRS dans les cellules voisines (contamination des pilotes). 0 : pilotes orthogonaux.' },
        { key: 'pilotesEcartDb', label: 'Écart des terminaux voisins', kind: 'number', min: 0, max: 40, step: 0.5, unit: 'dB', defaut: 10, when: () => !!aa() && !hyb() && n.props.muMimo !== 'aucun' && num(n.props.pilotesCellules, 0) > 0, hint: 'Les terminaux des cellules voisines qui ont la même séquence sont reçus Δ dB plus faibles que le terminal servi.' }
      );
    F.push(
      { kind: 'info', label: 'Gain du panneau (axe)', value: () => { const a = aa(); return `${fmt(MBV.Mimo.gainAxeDbi(a.cfg), 1)} dBi · ${a.cfg.nTrx}T${a.cfg.nTrx}R · ${a.cfg.ne * a.cfg.pol} éléments`; }, when: () => !!aa() },
      { kind: 'button', label: 'Diagramme du panneau', texte: 'Voir le diagramme et les faisceaux…', id: 'mimo-voir', action: () => openMimoPour(n), when: () => !!aa() }
    );
    return F;
  }
  /** Bouton de l'inspecteur : périmètre de sécurité (exposition aux champs électromagnétiques) de la station. */
  function emfField(n) {
    return { kind: 'button', label: 'Exposition (champs EM)', texte: 'Périmètre de sécurité…', id: 'emf-voir', action: () => openEmf(n) };
  }
  return { fieldsFor, periodTxt, geoTxt, linkFieldsFor, antenneCfg };
  };
})(window);
