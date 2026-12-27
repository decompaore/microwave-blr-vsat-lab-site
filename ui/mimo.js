/* =====================================================================
 * ui/mimo.js — antennes actives Massive MIMO et périmètres de sécurité
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre des antennes actives (mimo.js : diagrammes, coupes, livre de codes, faisceaux SSB ; état mimoUi jamais
 * enregistré), fenêtre réglée sur un équipement, périmètre de sécurité ICNIRP (vue de dessus, exposition au sol).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.mimo = function (ctx) {
  const { $, html, brut, poser, esc, fmt, antenneCfg, kpi, levelSwitch, levelVisible, MIMO, MOT, openDialog, openDocs, radioLinksOf, stat, stepsHtml, U } = ctx;
  /** État de la fenêtre (interface seulement, jamais enregistré dans le projet). */
  const mimoUi = { id: '64T64R', perso: { mode: 'fixe', trxV: 2, trxH: 4, kV: 4, kH: 1, pol: 2, dH: 0.5, dV: 0.7, fGHz: 3.5 }, tiltE: null, tiltM: 0, puissanceW: null, pertesDb: null, pointe: true, az: 20, el: -8, ssb: true, codes: false, minuterie: null };
  /** Configuration de la fenêtre (valeurs par défaut de la configuration type, sauf réglage saisi). */
  function mimoConfig() {
    const base = mimoUi.id === 'personnalisee' ? Object.assign({ id: 'personnalisee', puissanceW: 100, pertesDb: 2, inclinaisonElecDeg: 6 }, mimoUi.perso) : MIMO.CONFIGS.find((c) => c.id === mimoUi.id);
    const o = Object.assign({}, base);
    if (Number.isFinite(mimoUi.tiltE)) o.inclinaisonElecDeg = mimoUi.tiltE;
    if (Number.isFinite(mimoUi.puissanceW)) o.puissanceW = mimoUi.puissanceW;
    if (Number.isFinite(mimoUi.pertesDb)) o.pertesDb = mimoUi.pertesDb;
    if (mimoUi.id === 'personnalisee') delete o.libelle;
    return MIMO.config(o);
  }
  function openMimo() {
    stat('mimo');
    const champ = (id, lib, val, attrs, unite) => `<div class="field"><label for="${id}">${lib}</label><div class="inline"><input type="number" id="${id}" value="${val}" ${attrs}>${unite ? `<span class="unit">${unite}</span>` : ''}</div></div>`;
    openDialog(
      'Antennes actives : Massive MIMO',
      `<div class="mnt mimo">
      <p>Une antenne <b>active</b> (AAU) réunit des dizaines d’<b>émetteurs-récepteurs</b> (TRX), chacun relié à un petit groupe d’éléments rayonnants. En réglant la <b>phase</b> de chaque voie, la station <b>forme un faisceau</b> étroit vers chaque terminal (formation de faisceau, « beamforming »). Élément rayonnant : 3GPP TR 38.901 (8 dBi, ouvertures de 65°). Cette fenêtre sert à <b>consulter</b> le diagramme : elle ne modifie pas le projet. <a href="#" id="mimo-aide">Comprendre les réglages</a></p>
      <div class="mimo-reglages">
        <div class="field"><label for="mimo-config">Panneau</label><select id="mimo-config">${MIMO.CONFIGS.map((c) => `<option value="${c.id}"${c.id === mimoUi.id ? ' selected' : ''}>${esc(c.libelle)}</option>`).join('')}<option value="personnalisee"${mimoUi.id === 'personnalisee' ? ' selected' : ''}>Personnalisé…</option></select></div>
        <div id="mimo-perso"></div>
        <div class="mimo-ligne">${champ('mimo-tilte', 'Inclinaison électrique', '', 'step="1" min="-15" max="30"', '°')}${champ('mimo-tiltm', 'Inclinaison mécanique', mimoUi.tiltM, 'step="1" min="-15" max="30"', '°')}${champ('mimo-pw', 'Puissance totale', '', 'step="any" min="0.01" max="1000"', 'W')}${champ('mimo-pertes', 'Pertes', '', 'step="0.5" min="0" max="10"', 'dB')}</div>
        <div class="mimo-ligne"><label class="inline"><input type="checkbox" id="mimo-pointe"${mimoUi.pointe ? ' checked' : ''}> Faisceau pointé vers</label>
          <label class="inline">azimut <input type="range" id="mimo-az" min="-60" max="60" step="1" value="${mimoUi.az}"> <b id="mimo-az-v"></b></label>
          <label class="inline">élévation <input type="range" id="mimo-el" min="-30" max="10" step="0.5" value="${mimoUi.el}"> <b id="mimo-el-v"></b></label></div>
        <div class="mimo-ligne"><label class="inline"><input type="checkbox" id="mimo-ssb"${mimoUi.ssb ? ' checked' : ''}> Faisceaux de balayage SSB (enveloppe)</label><label class="inline"><input type="checkbox" id="mimo-codes"${mimoUi.codes ? ' checked' : ''}> Livre de codes de type I (faisceau quantifié)</label></div>
      </div>
      <div id="mimo-niveau"></div>
      <div id="mimo-etat" class="small-muted"></div>
      <div class="inline mimo-graphes" id="mimo-graphes"></div>
      <div id="mimo-resultats"></div>
      <div id="mimo-etapes"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    $('#mimo-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('fiche-mimo', 'principe-mimo');
    });
    $('#mimo-niveau').appendChild(levelSwitch(() => mimoPlanifier(true)));
    const val = (id) => parseFloat(String($('#' + id).value).replace(',', '.'));
    const remplirDefauts = () => {
      let k = null;
      try {
        k = mimoConfig();
      } catch (e) {
        k = null;
      }
      if (!k) return;
      $('#mimo-tilte').value = k.inclinaisonElecDeg;
      $('#mimo-pw').value = k.puissanceW;
      $('#mimo-pertes').value = k.pertesDb;
    };
    const perso = () => {
      const box = $('#mimo-perso');
      if (mimoUi.id !== 'personnalisee') {
        poser(box, '');
        return;
      }
      const p = mimoUi.perso;
      // Champs numériques et listes écrits dans le code (valeurs : nombres saisis)
      poser(box, brut(`<div class="mimo-ligne">${champ('mimo-p-trxv', 'Rangées de ports', p.trxV, 'step="1" min="1" max="8"')}${champ('mimo-p-trxh', 'Colonnes de ports', p.trxH, 'step="1" min="1" max="16"')}${champ('mimo-p-kv', 'Éléments par port (vertical)', p.kV, 'step="1" min="1" max="16"')}${champ('mimo-p-kh', 'Éléments par port (horizontal)', p.kH, 'step="1" min="1" max="8"')}</div>
        <div class="mimo-ligne">${champ('mimo-p-dh', 'Pas horizontal dH', p.dH, 'step="0.05" min="0.3" max="1.5"', 'λ')}${champ('mimo-p-dv', 'Pas vertical dV', p.dV, 'step="0.05" min="0.3" max="1.5"', 'λ')}${champ('mimo-p-f', 'Fréquence', p.fGHz, 'step="0.1" min="0.4" max="100"', 'GHz')}
        <div class="field"><label for="mimo-p-mode">Formation de faisceau</label><select id="mimo-p-mode"><option value="fixe"${p.mode === 'fixe' ? ' selected' : ''}>numérique entre ports (sous-réseau fixe)</option><option value="hybride"${p.mode === 'hybride' ? ' selected' : ''}>hybride (déphaseur par élément)</option></select></div></div>`));
      for (const [id, k, ent] of [['mimo-p-trxv', 'trxV', 1], ['mimo-p-trxh', 'trxH', 1], ['mimo-p-kv', 'kV', 1], ['mimo-p-kh', 'kH', 1], ['mimo-p-dh', 'dH'], ['mimo-p-dv', 'dV'], ['mimo-p-f', 'fGHz']])
        $('#' + id).addEventListener('input', () => {
          const v = val(id);
          p[k] = ent ? Math.round(v) : v;
          mimoPlanifier();
        });
      $('#mimo-p-mode').addEventListener('change', (e) => {
        p.mode = e.target.value;
        mimoPlanifier();
      });
    };
    $('#mimo-config').addEventListener('change', (e) => {
      mimoUi.id = e.target.value;
      mimoUi.tiltE = mimoUi.puissanceW = mimoUi.pertesDb = null;
      perso();
      remplirDefauts();
      stat('mimo_config');
      mimoPlanifier(true);
    });
    for (const [id, k] of [['mimo-tilte', 'tiltE'], ['mimo-tiltm', 'tiltM'], ['mimo-pw', 'puissanceW'], ['mimo-pertes', 'pertesDb']])
      $('#' + id).addEventListener('input', () => {
        const v = val(id);
        mimoUi[k] = Number.isFinite(v) ? v : k === 'tiltM' ? 0 : null;
        mimoPlanifier();
      });
    for (const [id, k] of [['mimo-az', 'az'], ['mimo-el', 'el']])
      $('#' + id).addEventListener('input', () => {
        mimoUi[k] = val(id);
        if (!mimoUi.pointe) {
          mimoUi.pointe = true;
          $('#mimo-pointe').checked = true;
        }
        stat('mimo_pointage');
        mimoPlanifier();
      });
    for (const [id, k] of [['mimo-pointe', 'pointe'], ['mimo-ssb', 'ssb'], ['mimo-codes', 'codes']])
      $('#' + id).addEventListener('change', (e) => {
        mimoUi[k] = e.target.checked;
        mimoPlanifier(true);
      });
    perso();
    remplirDefauts();
    mimoPlanifier(true);
  }
  /** Recalcul regroupé (les curseurs envoient beaucoup d'événements). */
  function mimoPlanifier(tout) {
    clearTimeout(mimoUi.minuterie);
    mimoUi.minuterie = setTimeout(() => mimoAfficher(), tout ? 0 : 40);
  }
  /** Coupe cartésienne (gain en dBi selon l'angle), 40 dB de dynamique. */
  function mimoGraphe(titre, pts, { xMin, xMax, gTop, vise, maxi, ssb, code, axe }) {
    const W = 360;
    const H = 210;
    const g = { l: 36, r: 8, t: 18, b: 26 };
    const DYN = 40;
    const X = (a) => g.l + ((a - xMin) / (xMax - xMin)) * (W - g.l - g.r);
    const Y = (v) => g.t + ((gTop - Math.max(gTop - DYN, Math.min(gTop, v))) / DYN) * (H - g.t - g.b);
    const ligne = (p, cls) => `<polyline class="${cls}" fill="none" points="${p
      .filter((q) => q.angle >= xMin - 1e-9 && q.angle <= xMax + 1e-9)
      .map((q) => `${X(q.angle).toFixed(1)},${Y(q.gainDbi).toFixed(1)}`)
      .join(' ')}"/>`;
    let grille = '';
    for (let v = gTop; v >= gTop - DYN; v -= 10) grille += `<line class="dt-grille" x1="${g.l}" x2="${W - g.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${g.l - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    const pasX = xMax - xMin > 120 ? 30 : 15;
    for (let a = Math.ceil(xMin / pasX) * pasX; a <= xMax; a += pasX) grille += `<line class="dt-grille" y1="${g.t}" y2="${H - g.b}" x1="${X(a)}" x2="${X(a)}"/><text x="${X(a)}" y="${H - g.b + 12}" text-anchor="middle">${a}°</text>`;
    const marque = (a, cls) => (a >= xMin && a <= xMax ? `<line class="${cls}" y1="${g.t}" y2="${H - g.b}" x1="${X(a)}" x2="${X(a)}"/>` : '');
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="${g.l}" y="11" class="mimo-titre">${esc(titre)}</text>${grille}<text x="${W - g.r}" y="${H - 3}" text-anchor="end">${esc(axe)}</text>${marque(vise, 'mimo-vise')}${maxi !== null ? marque(maxi, 'mimo-maxi') : ''}${ssb ? ligne(ssb, 'mimo-ssb') : ''}${code ? ligne(code, 'mimo-code') : ''}${ligne(pts, 'mimo-diag')}</svg>`;
  }
  function mimoAfficher() {
    const box = $('#mimo-graphes');
    if (!box || $('#modal-dialog').hidden) return;
    $('#mimo-az-v').textContent = fmt(mimoUi.az, 0) + '°';
    $('#mimo-el-v').textContent = fmt(mimoUi.el, 1) + '°';
    const etat = $('#mimo-etat');
    let k;
    try {
      k = mimoConfig();
    } catch (e) {
      poser(etat, html`<span class="t-err">${e.message}.</span>`);
      for (const el of [box, $('#mimo-resultats'), $('#mimo-etapes')]) poser(el, '');
      return;
    }
    const reglage = { inclinaisonMecaDeg: mimoUi.tiltM, puissanceW: k.puissanceW };
    if (mimoUi.pointe) reglage.pointage = { azDeg: mimoUi.az, elDeg: mimoUi.el };
    const r = MIMO.caracteristiques(k, reglage);
    const vise = r.vise;
    // Enveloppe SSB et faisceau du livre de codes : coupes par la direction visée
    let ssbH = null;
    let ssbV = null;
    let codeH = null;
    let codeV = null;
    let mb = null;
    if (mimoUi.ssb) {
      const fs = MIMO.faisceauxSsb(k, reglage);
      const ws = fs.map((f) => MIMO.poids(k, Object.assign({}, reglage, { pointage: f })));
      const env = (dir) => MIMO.enveloppeSsb(k, dir, reglage, fs, ws).gainDbi;
      ssbH = [];
      for (let a = -90; a <= 90; a += 0.5) ssbH.push({ angle: a, gainDbi: env({ azDeg: a, elDeg: r.max.elDeg }) });
      ssbV = [];
      for (let e = -45; e <= 30; e += 0.5) ssbV.push({ angle: e, gainDbi: env({ azDeg: r.max.azDeg, elDeg: e }) });
    }
    if (mimoUi.codes && mimoUi.pointe) {
      mb = MIMO.meilleurFaisceau(k, vise, reglage);
      const rc = Object.assign({}, reglage, { numerique: { u: mb.u, v: mb.v } });
      if (k.mode === 'hybride') rc.analogique = { u: mb.u, v: mb.v };
      delete rc.pointage;
      const wc = MIMO.poids(k, rc);
      codeH = MIMO.coupe(k, rc, 'H', { elDeg: r.max.elDeg, pas: 0.5 }, wc).filter((p) => p.angle >= -90 && p.angle <= 90);
      codeV = MIMO.coupe(k, rc, 'V', { azDeg: r.max.azDeg, pas: 0.5 }, wc);
    }
    const gTop = Math.ceil((r.max.gainDbi + 1) / 5) * 5;
    poser(box, [
      brut(mimoGraphe(`Coupe horizontale (élévation ${fmt(r.max.elDeg, 1)}°)`, r.coupeH, { xMin: -90, xMax: 90, gTop, vise: vise.azDeg, maxi: r.faisceauForme ? null : r.max.azDeg, ssb: ssbH, code: codeH, axe: 'azimut' })),
      brut(mimoGraphe(`Coupe verticale (azimut ${fmt(r.max.azDeg, 1)}°)`, r.coupeV, { xMin: -45, xMax: 30, gTop, vise: vise.elDeg, maxi: r.faisceauForme ? null : r.max.elDeg, ssb: ssbV, code: codeV, axe: 'élévation' })),
      html`<div class="small-muted mimo-legende"><div><span class="mimo-l mimo-l-diag"></span> faisceau de trafic</div>${ssbH ? html`<div><span class="mimo-l mimo-l-ssb"></span> enveloppe des faisceaux SSB</div>` : ''}${codeH ? html`<div><span class="mimo-l mimo-l-code"></span> faisceau du livre de codes</div>` : ''}<div><span class="mimo-l mimo-l-vise"></span> direction visée</div>${r.faisceauForme ? '' : html`<div><span class="mimo-l mimo-l-maxi"></span> maximum du diagramme</div>`}</div>`,
    ]);
    const pDbm = 10 * Math.log10(k.puissanceW * 1000);
    const lobe = [r.lobeH, r.lobeV].filter(Boolean).sort((a, b) => b.relatifDb - a.relatifDb)[0];
    const verdict = !r.faisceauForme
      ? html`<span class="t-err">Faisceau non formé dans la direction visée : le maximum part à ${fmt(r.ecartDeg, 1)}° (lobe de réseau).</span>`
      : r.lobeReseau
        ? html`<span class="t-warn">Faisceau formé, mais un lobe de réseau à ${fmt(lobe.relatifDb, 1)} dB disperse la puissance.</span>`
        : html`<span class="t-ok">Faisceau formé dans la direction visée.</span>`;
    poser(etat, html`${k.nTrx + 'T' + k.nTrx + 'R'} · ${k.ne * k.pol} éléments (${k.lignes} × ${k.colonnes} × ${k.pol}) · ${fmt(k.fGHz, 1)} GHz · panneau de ${fmt(k.colonnes * k.dH * k.lambdaM * 100, 0)} × ${fmt(k.lignes * k.dV * k.lambdaM * 100, 0)} cm · ${verdict}`);
    const lignes = [
      ['Gain dans l’axe électrique', `${fmt(r.gainAxe, 1)} dBi`],
      ['Gain vers la direction visée', `${fmt(r.gainVise, 1)} dBi (perte de pointage ${fmt(r.pertePointageDb, 2)} dB)`],
      ['PIRE du faisceau', `${fmt(pDbm + r.gainVise, 1)} dBm (${fmt(k.puissanceW, k.puissanceW < 10 ? 2 : 0)} W + ${fmt(r.gainVise, 1)} dBi)`],
      ['Maximum du diagramme', `${fmt(r.max.gainDbi, 1)} dBi à ${fmt(r.max.azDeg, 1)}° / ${fmt(r.max.elDeg, 1)}°`],
      ['Ouvertures à 3 dB (H × V)', `${fmt(r.ouvertureH, 1)}° × ${fmt(r.ouvertureV, 1)}°`],
      ['Plus fort lobe secondaire', lobe ? `${fmt(lobe.relatifDb, 1)} dB` : '—'],
    ];
    if (mb) lignes.push(['Livre de codes de type I', `${mb.total} faisceaux (${mb.nombre} visibles) ; meilleur l = ${mb.l}, m = ${mb.m} : ${fmt(mb.gainDbi, 1)} dBi, perte de quantification ${fmt(mb.perteQuantifDb, 2)} dB`]);
    if (ssbH) lignes.push(['Faisceaux SSB', `${MIMO.faisceauxSsb(k, reglage).length} faisceaux de balayage ; gain vers la visée ${fmt(MIMO.enveloppeSsb(k, vise, reglage).gainDbi, 1)} dBi`]);
    poser($('#mimo-resultats'), html`<table class="data-table mimo-table"><tbody>${lignes.map(([a, b]) => html`<tr><td>${a}</td><td class="num">${b}</td></tr>`)}</tbody></table>`);
    poser($('#mimo-etapes'), stepsHtml(r.etapes.filter(levelVisible)));
  }
  /* Périmètre de sécurité des antennes actives (exposition aux champs électromagnétiques) */
  const emfUi = { fpr: null };
  /**
   * Fenêtre « Périmètre de sécurité » : ICNIRP 2020, IEC 62232 (méthode de l'enveloppe des faisceaux).
   * Calcul sur la station telle que conçue (MOT.expositionDe : jamais de panne). Consultation seulement.
   */
  function openEmf(n) {
    stat('emf');
    emfUi.fpr = null;
    const actif = !!antenneCfg(n);
    openDialog(
      `Périmètre de sécurité : ${n.name}`,
      `<div class="mnt mimo emf">
      <p>Autour d’une antenne d’émission, la <b>densité de puissance</b> S (W/m²) décroît comme 1/d². Le <b>périmètre de sécurité</b> est la zone où S dépasse le <b>niveau de référence</b> de l’ICNIRP 2020 : accès interdit au public (balisage), intervention des techniciens après coupure ou réduction de la puissance. ${actif ? 'Antenne active : la norme IEC 62232 prend l’<b>enveloppe</b> de tous les faisceaux que le panneau peut former, puis un <b>facteur de puissance réelle</b> (un faisceau ne reste pas sur le même point pendant les 6 à 30 minutes de la moyenne).' : 'Antenne passive : puissance maximale permanente.'} Cette fenêtre ne modifie pas le projet. <a href="#" id="emf-aide">Comprendre le calcul</a></p>
      ${actif ? `<div class="mimo-ligne"><label class="inline"><input type="radio" name="emf-fpr" value="defaut" checked> Puissance réelle (F_PR = ${fmt(MBV.Mimo.F_PR_DEFAUT, 2)}, IEC 62232)</label><label class="inline"><input type="radio" name="emf-fpr" value="1"> Puissance maximale théorique (F_PR = 1)</label></div>` : ''}
      <div id="emf-niveau"></div>
      <div id="emf-kpi"></div>
      <div class="inline mimo-graphes" id="emf-graphes"></div>
      <div id="emf-etapes"></div></div>`,
      [{ label: 'Fermer', cls: 'btn-accent' }]
    );
    $('#emf-aide').addEventListener('click', (e) => {
      e.preventDefault();
      $('#modal-dialog').hidden = true;
      openDocs('fiche-mimo', 'emf-mimo');
    });
    $('#emf-niveau').appendChild(levelSwitch(() => emfAfficher(n)));
    for (const r of document.querySelectorAll('input[name="emf-fpr"]'))
      r.addEventListener('change', () => {
        emfUi.fpr = r.value === '1' ? 1 : null;
        stat('emf_fpr');
        emfAfficher(n);
      });
    emfAfficher(n);
  }
  function emfAfficher(n) {
    const box = $('#emf-graphes');
    if (!box) return;
    const e = MOT.expositionDe(n, emfUi.fpr === null ? undefined : emfUi.fpr);
    if (!e) return;
    poser($('#emf-kpi'), html`<div class="kpi-grid">${kpi('Distance de conformité (public)', fmt(e.distances.public, 1), 'm')}${kpi('Distance (travailleurs)', fmt(e.distances.travailleurs, 1), 'm')}${kpi('PIRE maximale', fmt(10 * Math.log10(e.pireW * 1000), 1), 'dBm')}${kpi('Exposition max. au sol', fmt(e.solMaxPct, e.solMaxPct < 1 ? 2 : 1), '% de la limite', e.solMaxPct < 100 ? 'ok' : 'err')}</div>`);
    poser(box, brut(emfDessus(e) + emfSol(e)));
    poser($('#emf-etapes'), stepsHtml(e.etapes.filter(levelVisible)));
  }
  /** Vue de dessus des contours de conformité (public, travailleurs), panneau à gauche, axe vers la droite. */
  function emfDessus(e) {
    const W = 360;
    const H = 230;
    const pts = e.contours.dessus;
    const R = Math.max(1, ...pts.public.map((q) => q.r)) * 1.1;
    const ech = Math.min((W - 50) / R, (H - 40) / 2 / R);
    const ox = 30;
    const oy = H / 2 + 6;
    const poly = (L, cls) => `<polygon class="${cls}" points="${[{ angle: 0, r: 0 }, ...L].map((q) => `${(ox + q.r * Math.cos(q.angle * Math.PI / 180) * ech).toFixed(1)},${(oy + q.r * Math.sin(q.angle * Math.PI / 180) * ech).toFixed(1)}`).join(' ')}"/>`;
    // Graduation : 1, 2 ou 5 × 10^n mètres
    const pas = MBV.Carte && MBV.Carte.pasRond ? MBV.Carte.pasRond(R / 4) : Math.pow(10, Math.floor(Math.log10(R / 4)));
    let grille = '';
    for (let x = pas; x <= R; x += pas) grille += `<line class="dt-grille" x1="${(ox + x * ech).toFixed(1)}" x2="${(ox + x * ech).toFixed(1)}" y1="18" y2="${H - 14}"/><text x="${(ox + x * ech).toFixed(1)}" y="${H - 3}" text-anchor="middle">${fmt(x, x < 1 ? 1 : 0)} m</text>`;
    const b = e.boite.public;
    const boite = `<rect class="emf-boite" x="${ox}" y="${(oy - b.demiLargeur * ech).toFixed(1)}" width="${(b.profondeur * ech).toFixed(1)}" height="${(2 * b.demiLargeur * ech).toFixed(1)}"/>`;
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="8" y="11" class="mimo-titre">Vue de dessus (à la hauteur du maximum)</text>${grille}${poly(pts.public, 'emf-public')}${boite}${poly(pts.travailleurs, 'emf-trav')}<rect class="emf-panneau" x="${ox - 4}" y="${oy - 8}" width="4" height="16"/><text x="${W - 8}" y="30" text-anchor="end" class="emf-l-pub">public</text><text x="${W - 8}" y="42" text-anchor="end" class="emf-l-trav">travailleurs</text></svg>`;
  }
  /** Exposition au sol (1,5 m) le long de l'axe, en % du niveau de référence du public (échelle logarithmique). */
  function emfSol(e) {
    const W = 360;
    const H = 230;
    const g = { l: 40, r: 8, t: 18, b: 26 };
    const lx = (x) => g.l + ((Math.log10(x) - Math.log10(2)) / (Math.log10(2000) - Math.log10(2))) * (W - g.l - g.r);
    const top = Math.max(100, Math.pow(10, Math.ceil(Math.log10(Math.max(e.solMaxPct, 1e-3)))));
    const bas = top / 1e4;
    const ly = (v) => g.t + ((Math.log10(top) - Math.log10(Math.max(bas, Math.min(top, v)))) / 4) * (H - g.t - g.b);
    let grille = '';
    for (let v = top; v >= bas * 0.999; v /= 10) grille += `<line class="dt-grille" x1="${g.l}" x2="${W - g.r}" y1="${ly(v).toFixed(1)}" y2="${ly(v).toFixed(1)}"/><text x="${g.l - 4}" y="${(ly(v) + 3).toFixed(1)}" text-anchor="end">${v >= 1 ? fmt(v, 0) : String(+v.toPrecision(1)).replace('.', ',')} %</text>`;
    for (const x of [2, 10, 100, 1000]) grille += `<line class="dt-grille" y1="${g.t}" y2="${H - g.b}" x1="${lx(x).toFixed(1)}" x2="${lx(x).toFixed(1)}"/><text x="${lx(x).toFixed(1)}" y="${H - g.b + 12}" text-anchor="middle">${fmt(x, 0)} m</text>`;
    const ligne = `<polyline class="mimo-diag" fill="none" points="${e.sol.map((q) => `${lx(q.x).toFixed(1)},${ly(q.pct).toFixed(1)}`).join(' ')}"/>`;
    const limite = `<line class="mimo-maxi" x1="${g.l}" x2="${W - g.r}" y1="${ly(100).toFixed(1)}" y2="${ly(100).toFixed(1)}"/>`;
    return `<svg class="dt-graphe mimo-graphe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><text x="${g.l}" y="11" class="mimo-titre">Exposition au sol (public, antenne à ${fmt(e.hauteurM, 0)} m)</text>${grille}${limite}${ligne}<text x="${W - g.r}" y="${H - 3}" text-anchor="end">distance au pied du pylône</text></svg>`;
  }
  /** Fenêtre des antennes actives réglée comme le panneau de l'équipement, faisceau vers son premier terminal. */
  function openMimoPour(n) {
    const a = antenneCfg(n);
    if (!a) return;
    mimoUi.id = a.cfg.id;
    mimoUi.tiltE = a.cfg.inclinaisonElecDeg;
    mimoUi.tiltM = a.reglage.inclinaisonMecaDeg;
    mimoUi.puissanceW = a.puissanceW;
    mimoUi.pertesDb = null;
    const l = radioLinksOf(n).find((x) => x.state && x.state.up && ((x.state.mimo && x.state.mimo.direction) || (x.state.cell && x.state.cell.direction)));
    const dir = l ? (l.state.mimo ? l.state.mimo.direction : l.state.cell.direction) : null;
    mimoUi.pointe = !!dir;
    if (dir) {
      mimoUi.az = U.clamp(Math.round(dir.azDeg), -60, 60);
      mimoUi.el = U.clamp(Math.round(dir.elDeg * 2) / 2, -30, 10);
    }
    openMimo();
  }
  return { openMimo, openEmf, openMimoPour };
  };
})(window);
