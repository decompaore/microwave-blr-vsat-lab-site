/* =====================================================================
 * ui/exports.js — exports du canevas : SVG et image de la carte
 * MicroWave, BLR & VSAT Lab
 *
 * Schéma SVG, image PNG de la carte (segment terrestre, fond, quadrillage, échelle, cartouche : titre, système
 * de coordonnées, légende des altitudes, sources), pour l'export et le dossier.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.exports = function (ctx) {
  const { S, fmt, angleCourt, applyTheme, applyView, carteUi, currentTheme, fitView, fond, fondActif, HORIZON_Y, kmPerPx, log, MAST_PX_PER_M, num, renderBackground, rendreFond, stat, svg, SVGNS, toast, U, wrap } = ctx;
  function svgString() {
    const clone = svg.cloneNode(true);
    const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'color', 'paint-order', 'stroke-linecap', 'letter-spacing', 'dominant-baseline'];
    const src = svg.querySelectorAll('*');
    const dst = clone.querySelectorAll('*');
    src.forEach((e, i) => {
      const cs = getComputedStyle(e);
      const st = props.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';');
      dst[i].setAttribute('style', st);
      dst[i].removeAttribute('class');
    });
    const used = new Set();
    clone.querySelectorAll('use').forEach((u) => used.add((u.getAttribute('href') || '').slice(1)));
    const defs = clone.querySelector('defs');
    used.forEach((id) => {
      const sym = document.getElementById(id);
      if (sym) defs.appendChild(sym.cloneNode(true));
    });
    const r = wrap.getBoundingClientRect();
    clone.setAttribute('width', r.width);
    clone.setAttribute('height', r.height);
    clone.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    clone.setAttribute('xmlns', SVGNS);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  }
  function exportSvg() {
    const data = svgString();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml' }));
    a.download = (S.topo.settings.title || 'schema').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.svg';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    log('Schéma exporté en image SVG : ' + a.download, 'ok');
    stat('exportSvg');
  }

  /* ------------------------------------------------------------------
   * Carte façon Pathloss (étape 5) : image PNG de la carte (segment terrestre,
   * fond, quadrillage, échelle, nord) avec un cartouche (titre, système de
   * coordonnées, légende des altitudes, sources), pour l'export et le dossier.
   * ------------------------------------------------------------------ */
  /** Sources à citer sous la carte : paquet OSM, fond en ligne, tuiles d'altitudes utilisées. */
  /** Libellé de la source d'une tuile d'altitudes (cartouches de la carte et de la vue 3D). */
  const libelleSourceMnt = (t) =>
    t.source === 'Exercice'
      ? 'terrain d’exercice fictif (île fabriquée par le simulateur)'
      : t.source === 'Copernicus'
        ? 'Copernicus DEM © DLR e.V., Airbus Defence and Space GmbH, ESA'
        : t.origine && /téléchargée/.test(t.origine)
          ? 'Terrain Tiles (Mapzen / AWS), d’après SRTM, NASA'
          : 'SRTM, NASA / USGS';
  function sourcesCarte() {
    const f = S.topo.settings.fond || {};
    const l = [];
    const p = f.vecteurs && fond.img && fondActif() ? fond.paquets.get(f.vecteurs) : null;
    if (p) l.push(`Carte « ${p.nom} » : ${p.attribution}${p.dateDonnees ? ', données du ' + p.dateDonnees.slice(0, 10).split('-').reverse().join('/') : ''}`);
    if (fondActif() && (f.relief || f.courbes) && fond.img && MBV.Terrain) {
      const cases = new Set(fond.points.map((g) => MBV.Terrain.nomCase(g.lat, g.lon)));
      const srcs = new Set(MBV.Terrain.magasin.tuiles.filter((t) => (t.cases || []).some((c) => cases.has(c))).map(libelleSourceMnt));
      if (srcs.size) l.push('Altitudes : ' + [...srcs].join(' ; '));
    }
    if (f.carte && fond.img && fondActif()) l.push('Carte importée sur le poste (droits d’usage à vérifier)');
    return l;
  }
  /** Système de coordonnées du quadrillage affiché. */
  function systemeCarte() {
    const q = S.quadrillage;
    if (!q) return 'WGS 84';
    return q.genre === 'utm' ? `WGS 84 · quadrillage UTM zone ${q.zone}, pas de ${q.pas >= 1000 ? fmt(q.pas / 1000, 0) + ' km' : fmt(q.pas, 0) + ' m'}` : `WGS 84 · quadrillage latitude / longitude, pas de ${angleCourt(q.pas, 'lat', q.pas).replace(/[NS]$/, '')}`;
  }
  /** Charge une image (Promise). */
  const chargerImage = (src) =>
    new Promise((ok, ko) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => ko(new Error('image de la carte illisible'));
      im.src = src;
    });
  /**
   * Image PNG de la carte. o : { ajuster (vue recadrée sur les sites au sol), echelle (pixels par pixel d'écran, 2 par défaut), titre }.
   * Thème clair le temps du rendu, quadrillage latitude / longitude si aucun n'est choisi ; vue et thème rétablis.
   * @returns {{ png, largeur, hauteur, systeme, sources, legende, echelleKm }} ou null (pas de segment terrestre visible)
   */
  async function imageCarte(o = {}) {
    const theme = currentTheme();
    const vue = Object.assign({}, S.view);
    const ech = o.echelle || 2;
    carteUi.quadForce = 'geo';
    carteUi.enImage = true;
    try {
      applyTheme('light', { temporary: true });
      if (o.ajuster) ajusterSol();
      else applyView();
      clearTimeout(fond.minuteur);
      if (fondActif()) {
        fond.cle = '';
        await rendreFond();
      }
      renderBackground();
      const r = wrap.getBoundingClientRect();
      const haut = Math.max(0, Math.min(r.height - 40, S.view.y + HORIZON_Y * S.view.k));
      const H0 = Math.round(r.height - haut);
      if (H0 < 40) return null;
      const svgTxt = svgString();
      const url = URL.createObjectURL(new Blob([svgTxt], { type: 'image/svg+xml' }));
      let im;
      try {
        im = await chargerImage(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      const W = Math.round(r.width);
      const BANDE = 78;
      const cv = document.createElement('canvas');
      cv.width = W * ech;
      cv.height = (H0 + BANDE) * ech;
      const cx = cv.getContext('2d');
      cx.scale(ech, ech);
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, W, H0 + BANDE);
      cx.drawImage(im, 0, haut, W, H0, 0, 0, W, H0);
      cx.strokeStyle = '#1f2937';
      cx.lineWidth = 1;
      cx.strokeRect(0.5, 0.5, W - 1, H0 + BANDE - 1);
      cx.beginPath();
      cx.moveTo(0, H0 + 0.5);
      cx.lineTo(W, H0 + 0.5);
      cx.stroke();
      // Cartouche : titre et système à gauche, légende des altitudes au centre, sources à droite
      const y = H0;
      const police = (t, g) => `${g ? '600 ' : ''}${t}px Inter, "Segoe UI", system-ui, sans-serif`;
      cx.fillStyle = '#111827';
      cx.textBaseline = 'top';
      cx.textAlign = 'left';
      cx.font = police(14, true);
      const titre = o.titre || (S.topo.settings.projet && S.topo.settings.projet.nom) || S.topo.settings.title || 'Carte du réseau';
      cx.fillText(titre.length > 70 ? titre.slice(0, 69) + '…' : titre, 10, y + 10);
      cx.font = police(11);
      cx.fillStyle = '#374151';
      const systeme = systemeCarte();
      cx.fillText(systeme, 10, y + 31);
      cx.fillText(`Carte du réseau · établie le ${new Date().toLocaleDateString('fr-FR')} · MicroWave, BLR & VSAT Lab · nord en haut`, 10, y + 49);
      const lg = fondActif() && fond.img ? fond.legende : null;
      const xl = Math.round(W * 0.48);
      if (lg && W > 760) {
        const bw = Math.min(200, W * 0.2);
        cx.font = police(10, true);
        cx.fillStyle = '#111827';
        cx.fillText('Altitudes (m)', xl, y + 10);
        const gr = cx.createLinearGradient(xl, 0, xl + bw, 0);
        for (const a of lg.arrets) gr.addColorStop(a.t, a.couleur);
        cx.fillStyle = gr;
        cx.fillRect(xl, y + 26, bw, 11);
        cx.strokeStyle = '#6b7280';
        cx.strokeRect(xl + 0.5, y + 26.5, bw - 1, 10);
        cx.font = police(9.5);
        cx.fillStyle = '#374151';
        cx.textAlign = 'center';
        for (const g of lg.graduations) {
          const gx = xl + g.t * bw;
          cx.beginPath();
          cx.moveTo(gx, y + 37);
          cx.lineTo(gx, y + 41);
          cx.stroke();
          cx.fillText(fmt(g.z, 0), gx, y + 43);
        }
        cx.textAlign = 'left';
      }
      const sources = sourcesCarte();
      cx.font = police(9.5);
      cx.fillStyle = '#4b5563';
      cx.textAlign = 'right';
      const xs = W - 10;
      const largeurMax = lg && W > 760 ? W - xl - Math.min(200, W * 0.2) - 30 : W * 0.45;
      const lignes = [];
      for (const t of sources.length ? sources : ['Fond : plan du simulateur (aucune donnée cartographique importée)']) {
        let cur = '';
        for (const m of t.split(' ')) {
          const essai = cur ? cur + ' ' + m : m;
          if (cx.measureText(essai).width > largeurMax && cur) {
            lignes.push(cur);
            cur = m;
          } else cur = essai;
        }
        if (cur) lignes.push(cur);
      }
      lignes.slice(0, 5).forEach((t, i) => cx.fillText(t, xs, y + 10 + i * 12.5));
      cx.textAlign = 'left';
      return { png: cv.toDataURL('image/png'), largeur: cv.width, hauteur: cv.height, systeme, sources, legende: lg ? { zMin: lg.zMin, zMax: lg.zMax } : null, echelleKm: S.echelleKm };
    } finally {
      carteUi.quadForce = null;
      carteUi.enImage = false;
      S.view = vue;
      applyTheme(theme, { temporary: true });
      fond.cle = '';
      applyView();
    }
  }
  /** Vue recadrée sur les sites au sol (le segment spatial n'est pas sur la carte). */
  function ajusterSol() {
    const sol = S.topo.nodes.filter((n) => n.y >= HORIZON_Y && n.type !== 'satellite' && n.type !== 'd2dSat');
    if (!sol.length) return fitView(false);
    const r = wrap.getBoundingClientRect();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of sol) {
      const ext = n.type === 'obstacle' ? Math.max(30, num(n.props.widthKm, 2) / 2 / kmPerPx()) : 70;
      x0 = Math.min(x0, n.x - ext);
      x1 = Math.max(x1, n.x + ext);
      y0 = Math.min(y0, n.y - ext - (n.type === 'tower' ? num(n.props.heightM, 40) * MAST_PX_PER_M : 0));
      y1 = Math.max(y1, n.y + ext);
    }
    y0 = Math.max(HORIZON_Y, y0 - 30);
    const k = U.clamp(Math.min(r.width / (x1 - x0), (r.height - 30) / (y1 - y0)), 0.15, 1.6);
    S.view.k = k;
    S.view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k;
    S.view.y = 30 + (r.height - 30 - (y1 - y0) * k) / 2 - y0 * k;
    applyView();
  }
  /** Bouton « Exporter la carte (PNG) » : vue affichée, cartouche compris. */
  async function exportCartePng() {
    if (S.carteTemporaire) return;
    let r;
    try {
      r = await imageCarte({ ajuster: false });
    } catch (e) {
      return toast('Export de la carte impossible : ' + e.message, 'error');
    }
    if (!r) return toast('Aucun segment terrestre dans la vue : déplacez la vue sur les sites.', 'warn');
    const a = document.createElement('a');
    a.href = r.png;
    a.download = 'carte-' + (S.topo.settings.title || 'reseau').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) + '.png';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
    log(`Carte exportée en image PNG (${r.largeur} × ${r.hauteur} px) : ${a.download}`, 'ok');
    stat('carte_png');
  }

  return { svgString, exportSvg, libelleSourceMnt, imageCarte, exportCartePng };
  };
})(window);
