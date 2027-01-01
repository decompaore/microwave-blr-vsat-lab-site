/* =====================================================================
 * ui/couverture.js — carte de couverture sur zone (couverture sur zone, étape 2)
 * MicroWave, BLR & VSAT Lab
 *
 * Panneau flottant du canevas (bouton de la barre du canevas) : technologie (cellules 4G / 5G ou stations BLR),
 * pas de la grille, calcul par tranches (la page reste utilisable, arrêt possible), calque sur le plan
 * (image posée sous le quadrillage, une couleur par maille), couleurs selon le niveau, le meilleur serveur, le C/I
 * ou le débit (étape 3), opacité, légende, statistiques.
 * Calcul : moteur.preparerCouverture sur le réseau affiché, sans pluie (le niveau prédit ne dépend que des
 * réglages : predirePoint, sans recette ni panne matérielle). La carte n'est jamais enregistrée dans le projet.
 * Réseau modifié après le calcul (signature des émetteurs, sites, obstacles et réglages, sans les marques de
 * panne : une panne cachée ne se trahit pas) : carte signalée à recalculer ; calcul en cours : arrêté.
 * Module de l’interface : app.js l’appelle et lui passe ce qu’il emploie (ctx) ; contrôle : node tools/ui-dependances.js.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.couverture = function (ctx) {
  const { S, $, html, poser, fmt, el, ETAT, HORIZON_Y, L, log, M, MOT, renderBackground, stat, suivreFenetre, terrainPreparer, toast } = ctx;
  const GENRES = { gnodeb: 'Cellules 4G / 5G', blrBts: 'Stations BLR' };
  const PAS = [0, 50, 100, 200, 500, 1000];
  const TRANCHE_MS = 35;
  const TRANCHE_POINTS = 600; // et au plus 600 points par tranche (poste lent, horloge figée du banc d'essai)
  const DESSIN_MS = 400;
  const couv = { ouvert: false, genre: '', pasM: 0, mode: 'niveau', opacite: 0.6, hors: true, visible: true, etat: 'vide', prep: null, res: null, img: null, sig: '', sale: false, perimee: false, message: '', debut: 0, duree: 0, dernierDessin: 0, minuteur: 0, points: [] };

  /** Réglages sans effet sur le niveau prédit (adressage, VLAN, modulation adaptative, MU-MIMO, NTN) et marque de panne. */
  const SANS_EFFET_PROPS = /^(fault|ip|prefix|mask|gateway|accessVlan|vlans?|acm|muMimo|ntn[A-Za-z]*|simNtn|ephemerisAgeS)$/;
  /** Signature de ce dont dépend la carte : émetteurs, sites, obstacles, réglages (sans pluie, fond, adressage ni marque de panne). */
  function signature() {
    const st = Object.assign({}, S.topo.settings);
    for (const k of ['rainMmH', 'fond', 'title', 'projet', 'labId', 'recette']) delete st[k];
    const types = ['gnodeb', 'blrBts', 'tower', 'building', 'obstacle'];
    const nodes = S.topo.nodes.filter((n) => types.includes(n.type)).map((n) => {
      const p = {};
      for (const k of Object.keys(n.props)) if (!SANS_EFFET_PROPS.test(k)) p[k] = n.props[k];
      return [n.id, n.type, n.x, n.y, p];
    });
    // Terminaux du projet (position, nom : emprise de la carte et tableau des terminaux)
    const ids = new Set(S.topo.nodes.filter((n) => GENRES[n.type]).map((n) => n.id));
    const term = new Set(S.topo.links.filter((l) => (l.medium === 'cell' || l.medium === 'blr') && (ids.has(l.a) || ids.has(l.b))).map((l) => (ids.has(l.a) ? l.b : l.a)));
    const terminaux = S.topo.nodes.filter((n) => n.type === 'blrCpe' || term.has(n.id)).map((n) => [n.id, n.name, n.x, n.y]);
    // Seuils (celui des cellules vient du cœur mobile)
    const seuils = S.topo.nodes.filter((n) => GENRES[n.type]).map((n) => MOT.seuilCouverture(n));
    const T = MBV.Terrain;
    // Modèle recalé (réglage du projet) : les recalages retenus changent la carte ; les mesures seules, non
    const recal = st.modeleRecale === true && S.topo.mesures ? S.topo.mesures.recalages || [] : [];
    return JSON.stringify([nodes, terminaux, recal, S.topo.links.filter((l) => l.medium === 'cell' || l.medium === 'blr').map((l) => [l.a, l.b]), seuils, st, st.relief === 'reel' && T ? T.magasin.version : 0]);
  }
  /** Après un changement annoncé : la signature n'est recalculée qu'au besoin (dessin, tranche suivante). */
  function aJour() {
    if (!couv.sale || !couv.sig) return !couv.perimee;
    couv.sale = false;
    couv.perimee = signature() !== couv.sig;
    return !couv.perimee;
  }
  const SANS_EFFET = ['fond', 'affichage', 'temps', 'pluie', 'altitudes'];
  ETAT.observer((motif, detail) => {
    const ms = Array.isArray(motif) ? motif : [motif];
    if (ms.includes('chargement') && detail && detail.nouveau) return effacer(true);
    if (ms.some((m) => !SANS_EFFET.includes(m))) couv.sale = true;
  });

  /** Technologies présentes dans le projet : [[genre, nombre]]. */
  function genresPresents() {
    return Object.keys(GENRES).map((g) => [g, S.topo.nodes.filter((n) => n.type === g).length]).filter(([, n]) => n);
  }
  /** Points de l'emprise (coins et grille de 0,25°) : tuiles d'altitudes à mettre en mémoire (terrainPreparer). */
  function pointsEmprise(E) {
    const pts = [];
    const n = Math.max(2, Math.ceil(Math.max(E.nord - E.sud, E.est - E.ouest) / 0.25) + 1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push({ lat: E.sud + ((E.nord - E.sud) * j) / (n - 1), lon: E.ouest + ((E.est - E.ouest) * i) / (n - 1) });
    return pts;
  }
  /** Points de la carte demandée, ajoutés à ceux des sites par terrainPreparer (les tuiles restent en mémoire). */
  function couvPoints() {
    return couv.points;
  }

  /** Lance le calcul de la carte (genre et pas du panneau). */
  async function calculer() {
    arreter(false);
    const genre = couv.genre || (genresPresents()[0] || [])[0];
    if (!genre) return toast('Aucune cellule 4G / 5G ni station BLR dans le projet.', 'warn');
    couv.genre = genre;
    const o = Object.assign({ genre }, couv.pasM ? { pasM: couv.pasM } : {});
    let prep = MOT.preparerCouverture(o);
    if (!prep) return toast('Aucun émetteur de cette technologie dans le projet.', 'warn');
    couv.etat = 'calcul';
    couv.message = '';
    couv.debut = performance.now();
    majPanneau();
    // Relief réel : tuiles de toute la zone en mémoire avant le calcul
    if (S.topo.settings.relief === 'reel' && MBV.Terrain && MBV.Terrain.Stock.disponible()) {
      couv.points = pointsEmprise(prep.grille.emprise);
      await terrainPreparer();
      if (couv.etat !== 'calcul') return;
      prep = MOT.preparerCouverture(o);
    }
    couv.prep = prep;
    couv.res = null;
    couv.img = null;
    couv.sig = signature();
    couv.sale = false;
    couv.perimee = false;
    couv.dernierDessin = 0;
    stat('couverture_calcul');
    stat('couverture_calcul_' + genre);
    couv.minuteur = setTimeout(tranche, 0);
  }
  /** Une tranche du calcul (≈ 35 ms, 600 points au plus), puis la suivante ; image redessinée toutes les 400 ms. */
  function tranche() {
    couv.minuteur = 0;
    if (couv.etat !== 'calcul' || !couv.prep) return;
    if (!aJour()) {
      couv.etat = 'interrompu';
      couv.message = 'Calcul arrêté : le réseau a changé pendant le calcul. Relancez-le.';
      couv.res = couv.prep.resultat();
      dessinerImage();
      return majPanneau();
    }
    const t0 = performance.now();
    const g = couv.prep.grille;
    let fini = false;
    let faits = 0;
    while (!fini && performance.now() - t0 < TRANCHE_MS && faits < TRANCHE_POINTS) {
      fini = couv.prep.avancer(1);
      faits += g.nx * g.emetteurs.length;
    }
    const t = performance.now();
    if (fini || t - couv.dernierDessin > DESSIN_MS) {
      couv.dernierDessin = t;
      couv.res = couv.prep.resultat();
      dessinerImage();
    }
    if (fini) {
      couv.etat = 'pret';
      couv.duree = (t - couv.debut) / 1000;
      const st = couv.res.stats;
      log(`Carte de couverture (${GENRES[couv.genre].toLowerCase()}) : ${fmt(st.partCouverte * 100, 1)} % de ${fmt(st.surfaceKm2, 0)} km² couverts, grille de ${couv.res.grille.nx} × ${couv.res.grille.ny} points au pas de ${couv.res.grille.pasM} m (${fmt(couv.duree, 1)} s).`, 'ok');
      for (const a of couv.res.avertissements) log('Carte de couverture : ' + a, 'warn');
    } else couv.minuteur = setTimeout(tranche, 0);
    majPanneau();
  }
  /** Arrête le calcul en cours (la partie calculée reste affichée). */
  function arreter(dire = true) {
    if (couv.minuteur) clearTimeout(couv.minuteur);
    couv.minuteur = 0;
    if (couv.etat !== 'calcul') return;
    couv.etat = couv.prep ? 'interrompu' : 'vide';
    if (couv.prep) {
      couv.res = couv.prep.resultat();
      dessinerImage();
    }
    if (dire) couv.message = 'Calcul arrêté : seule la partie nord de la zone est calculée.';
    majPanneau();
  }
  /** Retire la carte (nouveau projet ouvert, ou bouton Effacer). */
  function effacer(silencieux) {
    arreter(false);
    Object.assign(couv, { etat: 'vide', prep: null, res: null, img: null, sig: '', sale: false, perimee: false, message: '', points: [] });
    if (!silencieux) renderBackground();
    majPanneau();
  }

  /** Image du calque sur le plan (coins de la grille projetés ; partie au-dessus de l'horizon écartée). */
  function dessinerImage() {
    const r = couv.res;
    if (!r || typeof document === 'undefined') return;
    const E = r.grille.emprise;
    const no = M.planDe(E.nord, E.ouest);
    const so = M.planDe(E.sud, E.ouest);
    const ne = M.planDe(E.nord, E.est);
    const se = M.planDe(E.sud, E.est);
    const x0 = Math.min(no.x, so.x);
    const x1 = Math.max(ne.x, se.x);
    const y0 = Math.max(HORIZON_Y, no.y);
    const y1 = so.y;
    if (!(x1 > x0) || !(y1 > y0)) {
      couv.img = null;
      return renderBackground();
    }
    const W = Math.max(64, Math.min(1600, r.grille.nx * 2));
    const H = Math.max(16, Math.min(1600, Math.round((W * (y1 - y0)) / (x1 - x0))));
    const im = MBV.Carte.imageCouverture({ resultat: r, largeur: W, hauteur: H, mode: couv.mode, hors: couv.hors, geoDe: (i, j) => M.geoDuPlan(x0 + ((i + 0.5) * (x1 - x0)) / W, y0 + ((j + 0.5) * (y1 - y0)) / H) });
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    cv.getContext('2d').putImageData(new ImageData(im.pixels, W, H), 0, 0);
    couv.img = { href: cv.toDataURL('image/png'), x: x0, y: y0, w: x1 - x0, h: y1 - y0, peints: im.peints };
    renderBackground();
  }
  /** Calque posé sous le quadrillage (appelé par renderBackground). */
  function dessinerCouverture() {
    if (!couv.img || !couv.visible) return;
    aJour();
    const i = el('image', { id: 'couverture-carte', class: 'couverture-carte' + (couv.perimee ? ' perimee' : ''), href: couv.img.href, x: couv.img.x, y: couv.img.y, width: couv.img.w, height: couv.img.h, preserveAspectRatio: 'none', opacity: couv.opacite, style: 'pointer-events:none;image-rendering:pixelated' }, L.grid);
    L.grid.insertBefore(i, L.grid.firstChild);
  }

  /* --- Panneau --- */
  const couleurServeur = (k) => {
    const c = MBV.Carte.COULEURS_SERVEURS[k % MBV.Carte.COULEURS_SERVEURS.length];
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  };
  /** Terminaux du projet sur la carte (CPE, terminaux des cellules) : serveur, niveau, débit, hors couverture signalé. */
  function terminauxHtml(r) {
    const ts = r.terminaux || [];
    if (!ts.length) return '';
    const hors = ts.filter((t) => !t.couvert).length;
    const autres = ts.filter((t) => t.autreServeur).length;
    const u = r.grille.genre === 'blrBts' ? 'RSL' : 'RSRP';
    return html`<div class="couv-titre">Terminaux du projet : ${ts.length - hors} / ${ts.length} couverts${hors ? html` · <span class="couv-perimee">${hors} hors couverture</span>` : ''}${autres ? ` · ${autres} mieux servi(s) par une autre station` : ''}</div>
      <table class="data-table couv-terminaux"><thead><tr><th>Terminal</th><th>Meilleur serveur</th><th>${u}</th><th>Débit</th></tr></thead><tbody>${ts.slice(0, 40).map(
        (t) => html`<tr class="${t.couvert ? '' : 'couv-hors-ligne'}"><td>${t.nom}</td><td>${t.couvert ? t.serveur : 'hors couverture'}${t.autreServeur ? html` <span class="small-muted">(rattaché à ${t.rattachement})</span>` : ''}</td><td>${Number.isFinite(t.niveauDbm) ? fmt(t.niveauDbm, 1) + ' dBm' : '—'}</td><td>${Number.isFinite(t.debitMbps) ? fmt(t.debitMbps, 1) + ' Mbit/s' : '—'}</td></tr>`
      )}</tbody></table>${ts.length > 40 ? html`<p class="small-muted">… et ${ts.length - 40} autre(s) (tous dans le fichier de la ligne de commande).</p>` : ''}`;
  }
  /** Modèle de la carte (recalé ou brut) et mesures en roulant des émetteurs comparées à ce modèle. */
  function mesuresHtml(r) {
    const rec = r.grille.emetteurs.filter((e) => e.recalage);
    const ms = r.mesures || [];
    if (!rec.length && !ms.length) return '';
    const sg = (v) => (v > 0 ? '+' : '') + fmt(v, 1);
    const V = { conforme: 'conforme (± 2 dB)', pessimiste: 'modèle pessimiste', optimiste: 'modèle optimiste' };
    return html`<div class="couv-titre">Modèle ${rec.length ? 'recalé sur les mesures' : 'brut (non recalé)'}</div>
      ${rec.length ? html`<p class="small-muted couv-recale">${rec.map((e) => `${e.nom} : ${MBV.Mesures.texteRecalage ? MBV.Mesures.texteRecalage(e.recalage) : 'C = ' + fmt(e.recalage.a, 1) + ' dB'}`).join(' · ')}</p>` : ''}
      ${ms.length ? html`<table class="data-table couv-mesures"><thead><tr><th>Mesures en roulant</th><th>Points</th><th>Écart à la carte</th><th>Verdict</th></tr></thead><tbody>${ms.map((m) => html`<tr><td>${m.nom}</td><td>${m.n}</td><td>${sg(m.ecartMoyenDb)} dB (rms ${fmt(m.rmsDb, 1)})${m.recale ? html`<br><span class="small-muted">brut : ${sg(m.ecartBrutDb)} dB</span>` : ''}</td><td>${V[m.verdict]}</td></tr>`)}</tbody></table>
      <p class="small-muted">Écart = mesure − modèle de la carte, au récepteur du parcours.${rec.length ? '' : ' Recalez le modèle (Mesures en roulant → analyse) et activez « Modèle recalé » dans les réglages du projet : la carte suivra.'}</p>` : ''}`;
  }
  /** Points servis (au-dessus du seuil d'au moins un émetteur). */
  const st0 = (r) => r.stats.couverts;
  function panneauHtml() {
    const gs = genresPresents();
    if (!gs.length) return html`<div class="couv-tete"><b>Carte de couverture</b><button class="btn btn-xs" id="couv-fermer" title="Fermer le panneau">✕</button></div><p class="small-muted">Aucune cellule 4G / 5G ni station BLR dans le projet : posez une gNodeB ou une BTS BLR.</p>`;
    if (!couv.genre || !gs.some(([g]) => g === couv.genre)) couv.genre = gs[0][0];
    const r = couv.res;
    const calc = couv.etat === 'calcul';
    const lignes = r ? r.lignes : 0;
    const ny = couv.prep ? couv.prep.grille.ny : 0;
    const leg = r ? MBV.Carte.legendeCouverture(r.grille, couv.mode, r) : null;
    const multi = r && r.grille.emetteurs.length > 1;
    const servis = r ? st0(r) : 0;
    const st = r && r.stats;
    const em = r && r.grille.emetteurs[0];
    return html`<div class="couv-tete"><b>Carte de couverture</b><button class="btn btn-xs" id="couv-fermer" title="Fermer le panneau (la carte reste affichée)">✕</button></div>
      <div class="couv-ligne"><label for="couv-genre">Technologie</label><select id="couv-genre" ${calc ? 'disabled' : ''}>${gs.map(([g, n]) => html`<option value="${g}" ${g === couv.genre ? 'selected' : ''}>${GENRES[g]} (${n})</option>`)}</select></div>
      <div class="couv-ligne"><label for="couv-pas">Pas de la grille</label><select id="couv-pas" ${calc ? 'disabled' : ''}>${PAS.map((p) => html`<option value="${p}" ${p === couv.pasM ? 'selected' : ''}>${p ? p + ' m' : 'automatique (40 000 points au plus)'}</option>`)}</select></div>
      <div class="couv-ligne">${calc ? html`<button class="btn btn-xs" id="couv-arreter">Arrêter</button>` : html`<button class="btn btn-xs btn-accent" id="couv-calculer">${r ? 'Recalculer' : 'Calculer'}</button>`}${r && !calc ? html`<button class="btn btn-xs" id="couv-effacer">Effacer</button>` : ''}</div>
      ${calc ? html`<div class="couv-progres"><progress id="couv-progres" max="${ny || 1}" value="${lignes}"></progress><span class="small-muted">${ny ? `ligne ${lignes} / ${ny}` : 'préparation des altitudes…'}</span></div>` : ''}
      ${couv.perimee && !calc ? html`<p class="couv-perimee" id="couv-perimee">Réseau modifié depuis le calcul : carte à recalculer.</p>` : ''}
      ${couv.message ? html`<p class="small-muted" id="couv-message">${couv.message}</p>` : ''}
      ${r
        ? html`<div class="couv-ligne"><label for="couv-mode">Couleurs</label><select id="couv-mode">${Object.entries(MBV.Carte.MODES_COUVERTURE).map(([k, t]) => html`<option value="${k}" ${k === couv.mode ? 'selected' : ''}>${t}</option>`)}</select></div>
      <div class="couv-ligne"><label><input type="checkbox" id="couv-visible" ${couv.visible ? 'checked' : ''}> Afficher</label><label><input type="checkbox" id="couv-hors" ${couv.hors ? 'checked' : ''}> Hors couverture</label></div>
      <div class="couv-ligne"><label for="couv-opacite">Opacité</label><input type="range" id="couv-opacite" min="0.2" max="1" step="0.05" value="${couv.opacite}"></div>
      <div class="couv-legende" id="couv-legende"><div class="couv-titre">${leg.titre}</div>${leg.lignes.map((l) => html`<div><span class="couv-cle" style="background:${l.couleur}"></span>${l.texte}</div>`)}</div>
      <p class="small-muted couv-stats" id="couv-stats">${couv.etat === 'pret' ? '' : 'Partiel : '}zone ${fmt(st.surfaceKm2, 0)} km², couverte à <b>${fmt(st.partCouverte * 100, 1)} %</b>${multi ? `, recouvrement ${fmt((st.points ? st.recouvrement / st.points : 0) * 100, 1)} %` : ''} · ${r.grille.genre === 'blrBts' ? 'capacité' : 'débit'} moyen ${fmt(st.debitMoyenMbps, 1)} Mbit/s${multi && servis ? ` · C/I < 10 dB sur ${fmt((st.ciSous10 / servis) * 100, 1)} % de la zone servie` : ''}${st.servisSansDebit ? ` · ${st.servisSansDebit} point(s) servi(s) sans débit` : ''} · grille ${r.grille.nx} × ${r.grille.ny} au pas de ${r.grille.pasM} m${couv.etat === 'pret' ? ` · ${fmt(couv.duree, 1)} s` : ''}</p>
      ${multi ? html`<table class="data-table couv-emetteurs"><thead><tr><th></th><th>Émetteur</th><th>Surface servie</th></tr></thead><tbody>${st.emetteurs.map((e, k) => html`<tr><td><span class="couv-cle" style="background:${couleurServeur(k)}"></span></td><td>${e.nom}</td><td>${fmt(e.surfaceServieKm2, 1)} km²</td></tr>`)}</tbody></table>` : ''}
      ${terminauxHtml(r)}
      ${mesuresHtml(r)}
      ${r.avertissements.map((a) => html`<p class="small-muted couv-avert">${a}</p>`)}
      <p class="small-muted">Niveau prédit pour un ${em.recepteur.nom}, sans pluie ; une couleur par maille. C/I : les autres émetteurs du même canal brouillent à pleine charge${r.grille.genre === 'blrBts' ? ', reçus hors de l’axe du CPE pointé vers son serveur' : ''} ; débit : SINR du serveur${r.grille.genre === 'blrBts' ? ' (capacité de la modulation la plus élevée)' : ' (débit crête d’un utilisateur seul)'}. Seuil : ${fmt(em.seuilDbm, 1)} dBm${r.grille.genre === 'gnodeb' ? ' (cœur mobile)' : ' (modulation la plus robuste du canal)'}.</p>`
        : html`<p class="small-muted">Niveau reçu du meilleur serveur en chaque point de la zone (émetteurs élargis de 10 km), réseau affiché, sans pluie. Le calcul se fait par tranches : la page reste utilisable.</p>`}`;
  }
  function majPanneau() {
    const box = $('#couv-panneau');
    if (!box) return;
    box.hidden = !couv.ouvert;
    if (!couv.ouvert) return;
    aJour();
    poser(box, panneauHtml());
    const sur = (id, ev, fn) => {
      const e = $('#' + id);
      if (e) e.addEventListener(ev, fn);
    };
    sur('couv-fermer', 'click', () => basculer(false));
    sur('couv-genre', 'change', (e) => {
      couv.genre = e.target.value;
    });
    sur('couv-pas', 'change', (e) => {
      couv.pasM = Number(e.target.value) || 0;
    });
    sur('couv-calculer', 'click', calculer);
    sur('couv-arreter', 'click', () => arreter(true));
    sur('couv-effacer', 'click', () => effacer(false));
    sur('couv-mode', 'change', (e) => {
      couv.mode = e.target.value;
      stat('couverture_' + couv.mode);
      dessinerImage();
      majPanneau();
    });
    sur('couv-visible', 'change', (e) => {
      couv.visible = e.target.checked;
      renderBackground();
    });
    sur('couv-hors', 'change', (e) => {
      couv.hors = e.target.checked;
      dessinerImage();
    });
    sur('couv-opacite', 'input', (e) => {
      couv.opacite = Number(e.target.value);
      const i = $('#couverture-carte');
      if (i) i.setAttribute('opacity', couv.opacite);
    });
  }
  /** Bouton de la barre du canevas : ouvre ou ferme le panneau (la carte calculée reste affichée). */
  function basculer(ouvrir) {
    couv.ouvert = ouvrir === undefined ? !couv.ouvert : !!ouvrir;
    if (couv.ouvert) {
      stat('couverture');
      // Panneau ouvert : avis « à recalculer » ou liste des technologies à jour après chaque changement du réseau
      suivreFenetre('couverture', $('#couv-panneau'), (detail, motif) => {
        const ms = Array.isArray(motif) ? motif : [motif];
        if (couv.etat !== 'calcul' && ms.some((m) => !SANS_EFFET.includes(m))) majPanneau();
      });
    }
    majPanneau();
  }
  const bouton = $('#btn-couverture');
  if (bouton) bouton.addEventListener('click', () => basculer());
  /** État pour l'API (essais) : rien de modifiable. */
  function couvEtat() {
    aJour();
    const r = couv.etat === 'calcul' && couv.prep ? couv.prep.resultat() : couv.res;
    return { ouvert: couv.ouvert, genre: couv.genre, pasM: couv.pasM, mode: couv.mode, etat: couv.etat, perimee: couv.perimee, image: !!couv.img && !!$('#couverture-carte'), peints: couv.img ? couv.img.peints : 0, lignes: r ? r.lignes : 0, ny: r ? r.grille.ny : 0, nx: r ? r.grille.nx : 0, stats: r && JSON.parse(JSON.stringify(r.stats)), legende: r && MBV.Carte.legendeCouverture(r.grille, couv.mode, r), recales: r ? r.grille.emetteurs.filter((e) => e.recalage).map((e) => e.nom) : [], mesures: r && r.mesures ? r.mesures.map((m) => ({ nom: m.nom, n: m.n, ecartMoyenDb: m.ecartMoyenDb, ecartBrutDb: m.ecartBrutDb, recale: m.recale, verdict: m.verdict })) : [], terminaux: r && r.terminaux ? r.terminaux.map((t) => ({ nom: t.nom, serveur: t.serveur, couvert: t.couvert, autreServeur: t.autreServeur })) : [], avertissements: r ? r.avertissements.slice() : [] };
  }
  /** Carte affichée, calculée en entier (exports : image de la carte, Google Earth) ; null sinon. */
  function couvAffichee() {
    aJour();
    if (couv.etat !== 'pret' || !couv.res || !couv.visible || !couv.img) return null;
    return { resultat: couv.res, mode: couv.mode, hors: couv.hors, opacite: couv.opacite, perimee: couv.perimee, legende: MBV.Carte.legendeCouverture(couv.res.grille, couv.mode, couv.res) };
  }
  return { dessinerCouverture, couvPoints, couvEtat, couvAffichee };
  };
})(window);
