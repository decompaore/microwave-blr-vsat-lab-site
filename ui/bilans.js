/* =====================================================================
 * ui/bilans.js — bilans de liaison, profil de terrain et volet Réseau de l'inspecteur
 * MicroWave, BLR & VSAT Lab
 *
 * Onglet Bilan : FH (sens, modulations, disponibilité, plan de fréquences), BLR, VSAT, cellules 4G / 5G NR,
 * Direct-to-Device (étapes par niveau, services, analyseurs), fiche de recette sans sélection ; onglet Profil :
 * coupe du terrain, zone de Fresnel, hauteurs, pointage VSAT ; volet Réseau : services et flux. Bilans et profil
 * s'appellent l'un l'autre : un seul module. Les étapes affichées sont celles du moteur, jamais recalculées.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.bilans = function (ctx) {
  const { S, $, $$, html, brut, joindre, poser, esc, fmt, bindRecetteFiche, C_KM_MS, changer, climate, clockTxt, computeAll, constellationOf, coreThreshold, D2, d2dMoving, d2dProfileOf, d2dTermParams, distKm, HALF_TXT, ipaneBudget, ipaneNetwork, ipaneProfile, isEndpoint, LEVEL_LABEL, levelSwitch, levelVisible, linkById, linkName, M, mesuresBilanHtml, MOT, nodeName, num, openJournaux, openMesures, polar, pushHistory, RADIO_MEDIA, radioLinksOf, rateTxt, recetteFicheHtml, render, RP, siteOf, stat, SVGNS, TOWER_MAX_M, TOWER_MIN_M, U, updateStatusBar, vlanColor, tard } = ctx;
  const geoTxt = (...a) => tard.geoTxt(...a); // liaison tardive : ui/champs.js
  const issuesBlock = (...a) => tard.issuesBlock(...a); // liaison tardive : ui/inspecteur.js
  const mountMaxHeight = (...a) => tard.mountMaxHeight(...a); // liaison tardive : ui/inspecteur.js
  const periodTxt = (...a) => tard.periodTxt(...a); // liaison tardive : ui/champs.js
  const setTowerHeight = (...a) => tard.setTowerHeight(...a); // liaison tardive : ui/inspecteur.js
  function fmtVal(v, unit) {
    let d = 2;
    if (unit === 'Mbit/s' || unit === 'K' || unit === 'm' || unit === '%') d = 1;
    if (unit === 'bit/symbole') d = 2;
    if (unit === 'points' || unit === 'éléments') d = 0;
    return html`${fmt(v, d)} <small>${unit || ''}</small>`;
  }
  function stepsHtml(steps) {
    return html`<div class="calc-steps">${steps.map(
      (s) =>
        html`<div class="calc-step${s.niveau ? ' lvl-' + s.niveau : ''}"><div class="cs-head"><span class="cs-label">${s.niveau && s.niveau !== 'bac' ? html`<span class="lvl-tag">${LEVEL_LABEL[s.niveau]}</span>` : ''}${s.label}</span><span class="cs-value">${fmtVal(s.value, s.unit)}</span></div>${s.formula ? html`<div class="cs-formula">${s.formula}</div>` : ''}${s.substituted ? html`<div class="cs-subst">${s.substituted}</div>` : ''}${s.note ? html`<div class="cs-note">${s.note}</div>` : ''}</div>`
    )}</div>`;
  }

  function kpi(label, value, unit, cls = '', wide = false) {
    return html`<div class="kpi ${cls} ${wide ? 'wide' : ''}"><div class="k-label">${label}</div><div class="k-value">${value}${unit ? html` <small>${unit}</small>` : ''}</div></div>`;
  }
  const marginCls = (m) => (m >= 25 ? 'ok' : m >= 10 ? 'warn' : 'err');

  function renderBudget(l, selNode) {
    if (!l || !l.state) {
      const radio = S.topo.links.some((x) => RADIO_MEDIA.includes(x.medium));
      poser(ipaneBudget, [
      html`<div class="empty-state"><p>Sélectionnez une liaison radio (FH, BLR, VSAT ou Direct-to-Device), ou un équipement qui en fait partie, pour afficher son bilan détaillé pas à pas.</p></div>`,
      radio ? brut(recetteFicheHtml()) : '',
    ]);
      if (radio) bindRecetteFiche(ipaneBudget);
      return;
    }
    const st = l.state;
    if (st.kind === 'fh' && st.budgets) return renderFhBudget(l, st);
    if (st.kind === 'blr' && st.budgets) return renderBlrBudget(l, st);
    if (st.kind === 'vsat' && st.role === 'remote' && st.result) return renderVsatBudget(l, st);
    if (st.kind === 'vsat' && st.role === 'hub') return renderHubBudget(l, st);
    if (st.kind === 'd2d' && st.result) return renderD2dBudget(l, st);
    if (st.kind === 'cell') return renderCellBudget(l, st);
    if (st.kind === 'feeder') return renderFeederBudget(l, st);
    poser(ipaneBudget, html`<p><span class="status-pill down">Coupure</span></p>`);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  function dirSwitch(options, current, onPick) {
    const d = document.createElement('div');
    d.className = 'dir-switch';
    for (const [v, t] of options) {
      const b = document.createElement('button');
      b.textContent = t;
      b.className = v === current ? 'active' : '';
      b.onclick = () => onPick(v);
      d.appendChild(b);
    }
    return d;
  }

  function renderFhBudget(l, st) {
    const A = st.ends.A.node;
    const B = st.ends.B.node;
    const nA = siteOf(A) ? siteOf(A).name : A.name;
    const nB = siteOf(B) ? siteOf(B).name : B.name;
    const bud = S.budgetDir === 'ba' ? st.budgets.ba : st.budgets.ab;
    const av = st.availability ? st.availability[S.budgetDir === 'ba' ? 'ba' : 'ab'] : null;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['ab', `${nA} → ${nB}`],
          ['ba', `${nB} → ${nA}`],
        ],
        S.budgetDir,
        (v) => {
          S.budgetDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    const act = bud.activeModulation;
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(st.band.label)} · canal ${st.channelMHz} MHz${st.dualPol ? ' · V+H' : ''}</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('Distance', fmt(st.distanceKm, 2), 'km'),
      kpi('Fréquence', fmt(st.fGHz, 1), 'GHz'),
      kpi('RSL', fmt(bud.rsl, 1), 'dBm', bud.status === 'down' ? 'err' : ''),
      kpi('Marge au fading', fmt(bud.fadeMarginRef, 1), 'dB', marginCls(bud.fadeMarginRef)),
      kpi('Modulation active', act ? act.id : 'COUPÉ', '', bud.status === 'optimal' ? 'ok' : bud.status === 'degraded' ? 'warn' : 'err'),
      kpi('Capacité', fmt(bud.capacityMbps, 0), 'Mbit/s'),
      kpi('Atténuation pluie', fmt(bud.rain, 1), 'dB', bud.rain > 10 ? 'warn' : ''),
      kpi('Marge avant coupure', fmt(bud.marginToCut, 1), 'dB', marginCls(bud.marginToCut + 15)),
      av ? [kpi('Disponibilité ' + av.nominal.id, fmt(av.nominal.availPct, 4), '%', av.meets ? 'ok' : 'err'), kpi('Coupure du débit nominal', RP.downtimeText(av.nominal.downtimeS), 'par an', av.meets ? 'ok' : 'err')] : '',
      bud.ciExtDb !== null && bud.ciExtDb !== undefined ? kpi('C/I (brouillage)', fmt(bud.ciExtDb, 1), 'dB', bud.ciExtDb >= 30 ? 'ok' : bud.ciExtDb >= 15 ? 'warn' : 'err') : '',
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Calcul pas à pas</div>${stepsHtml([RP.dishGainStep(st.ends.A.ant.diameterM, st.fGHz)].concat(bud.steps))}<div class="calc-group-title">Seuils de réception & ACM (canal ${st.channelMHz} MHz)</div>${modTable(bud)}`);
    ipaneBudget.appendChild(g);
    if (av) {
      const h = document.createElement('div');
      poser(h, availabilityHtml(st, av, S.budgetDir === 'ba' ? 'ba' : 'ab', nA, nB));
      ipaneBudget.appendChild(h);
    }
    if (st.freq) {
      const h = document.createElement('div');
      poser(h, freqPlanHtml(st, S.budgetDir === 'ba' ? 'ba' : 'ab', nA, nB, bud));
      ipaneBudget.appendChild(h);
    }
    const mh = mesuresBilanHtml(l, S.budgetDir === 'ba' ? 'ba' : 'ab');
    if (String(mh)) {
      const h = document.createElement('div');
      h.className = 'mes-bilan';
      poser(h, mh);
      ipaneBudget.appendChild(h);
      if ($('.mes-ouvrir', h)) $('.mes-ouvrir', h).addEventListener('click', () => openMesures(l.id));
      if ($('.jrn-ouvrir', h)) $('.jrn-ouvrir', h).addEventListener('click', () => openJournaux(l.id));
    }
  }
  /** Disponibilité annuelle par modulation (UIT-R P.530). */
  function availabilityHtml(st, av, dir, nA, nB) {
    const cl = climate();
    const dv = st.diversity ? st.diversity[dir] : null;
    const pct = (v) => (v >= 99.99 ? '100' : v < 1e-5 ? '< 0,00001' : v < 0.001 ? v.toExponential(1).replace('.', ',') : fmt(v, 4));
    const rows = av.rows
      .slice()
      .reverse()
      .map((r) => html`<tr class="${r === av.nominal ? 'active-row' : ''} ${r.availPct < av.objective ? 'ko' : ''}"><td>${r.id}</td><td class="num">${fmt(r.margin, 1)}</td><td class="num">${r.margin <= 0 ? '—' : pct(r.multipathPct)}</td><td class="num">${r.margin <= 0 ? '—' : pct(r.rainPct)}</td><td class="num">${fmt(r.availPct, 4)}</td><td class="num">${r.margin <= 0 ? 'jamais disponible' : RP.downtimeText(r.downtimeS)}</td></tr>`)
      ;
    return html`<div class="calc-group-title">Disponibilité annuelle (UIT-R P.530)</div>
      <p class="small-muted">Climat : ${(cl.label)} · dN1 = ${cl.dN1} N/km · R0,01 = ${cl.r001} mm/h · objectif ${fmt(cl.objective, 3)} %${dv ? html` · <b>diversité d’espace</b> S = ${fmt(st.diversity.sM, 0)} m (antenne basse à ${fmt(dv.h2, 0)} m, I = ${fmt(av.nominal.div ? av.nominal.div.I : 1, 1)})` : ''}.</p>
      <div class="verdict ${av.meets ? 'ok' : 'err'}">${(dir === 'ba' ? nB + ' → ' + nA : nA + ' → ' + nB)} : débit nominal (${av.nominal.id}) disponible ${fmt(av.nominal.availPct, 4)} % du temps, soit ${RP.downtimeText(av.nominal.downtimeS)} de dégradation par an. ${av.meets ? 'Objectif atteint.' : 'Objectif non atteint.'}${av.link !== av.nominal ? ` Coupure totale (sous le seuil ${av.link.id}) : ${RP.downtimeText(av.link.downtimeS)} par an.` : ''}</div>
      <table class="data-table"><thead><tr><th>Modulation</th><th>Marge (dB)</th><th>Trajets multiples (%)</th><th>Pluie (%)</th><th>Disponibilité (%)</th><th>Coupure / an</th></tr></thead><tbody>${rows}</tbody></table>
      ${stepsHtml(av.steps)}`;
  }
  /** Plan de fréquences du bond et brouilleurs reçus. */
  function freqPlanHtml(st, dir, nA, nB, bud) {
    const fq = st.freq;
    const h = [html`<div class="calc-group-title">Plan de fréquences</div><table class="data-table"><thead><tr><th>Extrémité</th><th>Demi-bande</th><th>Canal</th><th>Émission</th><th>Réception</th></tr></thead><tbody>
      <tr><td>${(nA)}</td><td>${HALF_TXT[fq.A.half]}</td><td class="num">${fq.A.ch}</td><td class="num">${fmt(fq.A.txGHz * 1000, 0)} MHz</td><td class="num">${fmt(fq.B.txGHz * 1000, 0)} MHz</td></tr>
      <tr><td>${(nB)}</td><td>${HALF_TXT[fq.B.half]}</td><td class="num">${fq.B.ch}</td><td class="num">${fmt(fq.B.txGHz * 1000, 0)} MHz</td><td class="num">${fmt(fq.A.txGHz * 1000, 0)} MHz</td></tr></tbody></table>`];
    if (!st.interference) return joindre([h, html`<p class="small-muted">Calcul des interférences désactivé (réglages du projet : cliquez sur le fond du canevas).</p>`]);
    const at = dir === 'ba' ? st.interference.atA : st.interference.atB;
    const rx = dir === 'ba' ? nA : nB;
    if (!at.list.length) return joindre([h, html`<div class="verdict ok">Aucun émetteur sur la fréquence reçue par ${(rx)} ni sur les canaux adjacents : pas de brouillage.</div>`]);
    h.push(html`<div class="calc-group-title">Brouilleurs reçus par ${(rx)}</div><table class="data-table"><thead><tr><th>Émetteur</th><th>Géométrie</th><th>Discrimination</th><th>C/I</th></tr></thead><tbody>`);
    for (const x of at.list.slice(0, 6)) {
      const ci = bud.rsl - x.iDbm;
      h.push(html`<tr class="${ci < 30 ? 'ko' : ''}"><td>${(x.from)} → ${(x.to)}<br><small>${HALF_TXT[x.half]}, canal ${x.ch}</small></td><td>${x.coloc ? 'même pylône' : fmt(x.dKm, 1) + ' km'}<br><small>Tx ${fmt(x.offTx, 0)}° · Rx ${fmt(x.offRx, 0)}° hors axe</small></td><td>${(x.nfd)}${x.nfdDb ? ' −' + x.nfdDb + ' dB' : ''}${x.xpdDb ? html`<br><small>polar. croisée −${x.xpdDb} dB</small>` : ''}</td><td class="num">${fmt(ci, 1)} dB<br><small>I ${fmt(x.iDbm, 1)} dBm</small></td></tr>`);
    }
    h.push(html`</tbody></table><div class="verdict ${bud.ciExtDb >= 30 ? 'ok' : bud.ciExtDb >= 15 ? 'warn' : 'err'}">Brouillage total I = ${fmt(at.iDbm, 1)} dBm · C/I = ${fmt(bud.ciExtDb, 1)} dB ${bud.ciExtDb >= 30 ? '(suffisant)' : '(trop faible : changez de canal, de polarisation, ou respectez la règle haut / bas)'}.</div>
      <p class="small-muted">I = Ptx − pertes + G_Tx(angle) − FSL − pluie + G_Rx(angle) − discrimination de filtrage − découplage de polarisation. Diagramme d’antenne de référence UIT-R F.699 ; antennes d’un même pylône : couplage latéral (90°) à 10 m.</p>`);
    return joindre(h);
  }
  function modTable(bud) {
    const act = bud.activeModulation;
    const maxIdx = bud.thresholds.findIndex((t) => t.id === bud.maxModulation.id);
    // Fiche radio du constructeur : écart de puissance d'émission de chaque modulation (par rapport à la modulation maximale)
    const ptx = bud.thresholds.some((t) => t.deltaTxDb);
    const fiche = bud.thresholds.some((t) => t.fiche);
    const ko = (t) => (t.deltaTxDb ? RP.combineSnrDb(bud.snr + t.deltaTxDb, bud.ciXpolDb, bud.ciExtDb === null ? null : bud.ciExtDb + t.deltaTxDb) : bud.sinr) < t.snr;
    return joindre([
      html`<table class="data-table"><thead><tr><th>Modulation</th><th>C/N requis</th><th>Seuil${fiche ? ' (fiche)' : ''}</th>${ptx ? html`<th>Ptx</th>` : ''}<th>Débit</th></tr></thead><tbody>`,
      bud.thresholds
        .map((t, i) => {
          const cls = act && t.id === act.id ? 'active-row' : i > maxIdx || ko(t) ? 'ko' : '';
          return html`<tr class="${cls}"><td>${(t.id)}</td><td class="num">${fmt(t.snr, 1)} dB</td><td class="num">${fmt(t.thresholdDbm, 1)} dBm</td>${ptx ? html`<td class="num">${t.deltaTxDb ? (t.deltaTxDb > 0 ? '+' : '−') + fmt(Math.abs(t.deltaTxDb), 1) + ' dB' : '—'}</td>` : ''}<td class="num">${fmt(t.capacityMbps * (bud.capacityMbps && act ? bud.capacityMbps / act.capacityMbps : 1), 0)}</td></tr>`;
        }),
      html`</tbody></table>`,
      (fiche || ptx ? html`<p class="small-muted">Seuils, débits et puissances de la fiche radio du constructeur ; Ptx : écart de puissance d’émission de la modulation par rapport à la modulation maximale.</p>` : '')
    ]);
  }

  function renderBlrBudget(l, st) {
    const bud = S.budgetDir === 'ba' ? st.budgets.ul : st.budgets.dl;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['ab', `Descendant (BTS → ${st.cpe.name})`],
          ['ba', 'Montant (CPE → BTS)'],
        ],
        S.budgetDir,
        (v) => {
          S.budgetDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    const act = bud.activeModulation;
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(st.band.label)} · ${st.channelMHz} MHz · TDD 70/30 · ${st.nCpe} CPE sur la BTS</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('Distance', fmt(st.distanceKm, 2), 'km'),
      kpi('Écart au secteur', fmt(st.offAxisDeg, 0), '°', Math.abs(st.offAxisDeg) > num(st.bts.props.sectorDeg) / 2 ? 'warn' : ''),
      kpi('RSL', fmt(bud.rsl, 1), 'dBm'),
      kpi('Marge (MCS réf.)', fmt(bud.fadeMarginRef, 1), 'dB', marginCls(bud.fadeMarginRef + 10)),
      kpi('MCS actif', act ? act.id : 'COUPÉ', '', bud.status === 'optimal' ? 'ok' : bud.status === 'degraded' ? 'warn' : 'err'),
      kpi('Débit par abonné', fmt(S.budgetDir === 'ba' ? st.ulCap : st.dlCap, 1), 'Mbit/s'),
      kpi('Gain BTS / CPE', fmt(st.gains.gBts, 1) + ' / ' + fmt(st.gains.gCpe, 0), 'dBi', '', true),
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Calcul pas à pas</div>${stepsHtml(bud.steps)}<div class="calc-group-title">Partage de la cellule</div>${stepsHtml([
      U.step('Débit radio du MCS actif', 'D = débit symbole OFDM × bits utiles', '', bud.capacityMbps, 'Mbit/s'),
      U.step(
        'Débit par abonné (' + (S.budgetDir === 'ba' ? 'montant' : 'descendant') + ')',
        'D_abonné = D × part TDD / nombre de CPE',
        `D = ${fmt(bud.capacityMbps, 1)} × ${S.budgetDir === 'ba' ? '0,3' : '0,7'} / ${st.nCpe}`,
        S.budgetDir === 'ba' ? st.ulCap : st.dlCap,
        'Mbit/s',
        'La BLR est point-à-multipoint : la capacité du secteur est partagée entre les abonnés.'
      ),
    ])}<div class="calc-group-title">Seuils & MCS</div>${modTable(bud)}`);
    ipaneBudget.appendChild(g);
  }

  function renderVsatBudget(l, st) {
    const r = st.result;
    const dir = S.satDir === 'ret' ? r.ret : r.forward;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(
      dirSwitch(
        [
          ['fwd', 'Aller : Hub → VSAT'],
          ['ret', 'Retour : VSAT → Hub'],
        ],
        S.satDir,
        (v) => {
          S.satDir = v;
          renderBudget(l);
        }
      )
    );
    const box = document.createElement('div');
    poser(box, [
      html`<p><span class="status-pill ${st.status}">${(RP.statusLabel(st.status))}</span> <span class="small-muted">${(r.band.label)} · ${(r.orbit.label)}</span></p>`,
      html`<div class="kpi-grid">`,
      kpi('PIRE VSAT', fmt(r.remoteRf.eirp, 1), 'dBW'),
      kpi('G/T VSAT', fmt(r.remoteGt.gt, 1), 'dB/K'),
      kpi('Eb/N0 aller', r.forward.ebn0 !== null ? fmt(r.forward.ebn0, 1) : '—', 'dB', r.forward.status === 'down' ? 'err' : r.forward.status === 'degraded' ? 'warn' : 'ok'),
      kpi('Eb/N0 retour', r.ret.ebn0 !== null ? fmt(r.ret.ebn0, 1) : '—', 'dB', r.ret.status === 'down' ? 'err' : r.ret.status === 'degraded' ? 'warn' : 'ok'),
      kpi('MODCOD aller', r.forward.modcod ? r.forward.modcod.id : 'COUPÉ', ''),
      kpi('MODCOD retour', r.ret.modcod ? r.ret.modcod.id : 'COUPÉ', ''),
      kpi('Débit ↓ / ↑', fmt(st.fwdCap, 1) + ' / ' + fmt(st.retCap, 1), 'Mbit/s'),
      kpi('Latence RTT', fmt(r.latency.rttMs, 0), 'ms', r.latency.rttMs > 400 ? 'warn' : 'ok'),
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    const hh = [];
    if (!r.remoteGeometry.tracking) hh.push(html`<div class="calc-group-title">Pointage de l’antenne VSAT</div>${stepsHtml(r.remoteGeometry.steps.concat(r.pointing.steps))}`);
    else hh.push(html`<div class="calc-group-title">Géométrie (satellite défilant)</div>${stepsHtml(r.remoteGeometry.steps)}`);
    hh.push(html`<div class="calc-group-title">Bilan ${S.satDir === 'ret' ? 'retour (VSAT → satellite → Hub)' : 'aller (Hub → satellite → VSAT)'}</div>${stepsHtml(dir.steps)}`);
    hh.push(html`<div class="calc-group-title">Latence</div>${stepsHtml(r.latency.steps)}`);
    poser(g, hh);
    ipaneBudget.appendChild(g);
  }
  function renderHubBudget(l, st) {
    poser(ipaneBudget, [html`<p><span class="status-pill ${st.status}">${RP.statusLabel(st.status)}</span> <span class="small-muted">Liaison Hub ↔ satellite</span></p>`,
      st.remotes.length
        ? html`<table class="data-table"><thead><tr><th>Station</th><th>Aller</th><th>Retour</th><th>RTT</th></tr></thead><tbody>${st.remotes
            .map(
              (r) =>
                html`<tr><td>${(r.chain.ant.name)}</td><td>${r.result.forward.modcod ? r.result.forward.modcod.id : 'COUPÉ'}</td><td>${r.result.ret.modcod ? r.result.ret.modcod.id : 'COUPÉ'}</td><td class="num">${fmt(r.result.latency.rttMs, 0)} ms</td></tr>`
            )}</tbody></table><p class="small-muted">Sélectionnez la liaison d’une station distante pour son bilan détaillé.</p>`
        : html`<p class="small-muted">Aucune station VSAT distante n’est reliée à ce satellite.</p>`]);
    if (st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  /* --- Direct-to-Device : niveau des calculs, bilans et analyseurs --- */
  /** Étapes regroupées par rubrique (moteur D2D), filtrées selon le niveau choisi. */
  function groupedStepsHtml(steps) {
    const groups = [];
    for (const s of steps.filter(levelVisible)) {
      let g = groups.find((x) => x.name === (s.group || 'Calculs'));
      if (!g) groups.push((g = { name: s.group || 'Calculs', steps: [] }));
      g.steps.push(s);
    }
    return joindre(groups.map((g) => html`<div class="calc-group-title">${g.name}</div>${stepsHtml(g.steps)}`));
  }
  const SERVICE_STATE = { ok: ['ok', 'disponible'], differe: ['warn', 'différé'], ko: ['err', 'indisponible'] };
  function servicesTableHtml(services) {
    return joindre([
      html`<table class="data-table services-table"><thead><tr><th>Phase</th><th>Service</th><th>État</th></tr></thead><tbody>`,
      services
        .map((sv) => {
          const [cls, txt] = SERVICE_STATE[sv.state];
          return html`<tr><td class="num">${sv.phase}</td><td>${(sv.label)}${sv.reasons.length ? html`<div class="small-muted">${(sv.reasons.join(' ; '))}</div>` : ''}</td><td><span class="status-pill ${cls}">${txt}</span></td></tr>`;
        }),
      html`</tbody></table>`
    ]);
  }
  function accessVerdictHtml(acc) {
    if (!acc) return '';
    const cls = acc.access === 'terrestre' ? 'ok' : acc.access === 'satellite' ? 'warn' : 'err';
    const head = acc.access === 'terrestre' ? '📶 Réseau terrestre' : acc.access === 'satellite' ? '📡 Cellule satellite' : '⛔ Aucun réseau';
    return html`<div class="verdict ${cls}"><b>${head}</b> — ${(acc.reason)}</div>`;
  }
  const d2dStatusLabel = (st) => (st.status === 'optimal' ? 'Voix et données' : st.status === 'degraded' ? 'Service réduit (messages, faible débit)' : 'Pas de service');
  function renderD2dBudget(l, st) {
    const r = st.result;
    poser(ipaneBudget, '');
    ipaneBudget.appendChild(levelSwitch(() => renderBudget(l)));
    const box = document.createElement('div');
    const perUserDl = r.dl.rate.kbps / Math.max(1, st.users);
    const dz = r.design || null; // bilan calculé (sans pertes cachées) : la mesure s'en écarte
    const dopTxt = r.doppler.method === 'aucune' ? '≈ 0' : `±${fmt(r.doppler.maxKHz, 1)} kHz`;
    poser(box, [
      html`<p><span class="status-pill ${st.standby ? 'warn' : st.status}">${st.standby ? 'En veille' : d2dStatusLabel(st)}</span> <span class="small-muted">${(r.profile.label)} · ${(r.band.label)} · ${(r.tech.label)}</span></p>`,
      accessVerdictHtml(st.access),
      html`<div class="kpi-grid">`,
      kpi('Élévation', fmt(r.geometry.elevation, 1), '°', r.geometry.visible ? 'ok' : 'err'),
      kpi('Distance', fmt(r.geometry.slantKm, 0), 'km'),
      r.dl.rsrpDbm !== null ? kpi(dz ? 'RSRP calculé / mesuré' : 'RSRP', dz ? fmt(dz.dl.rsrpDbm, 1) + ' / ' + fmt(r.dl.rsrpDbm, 1) : fmt(r.dl.rsrpDbm, 1), 'dBm', r.dl.rsrpDbm >= -120 ? 'ok' : r.dl.rsrpDbm >= -128 ? 'warn' : 'err', !!dz) : kpi(dz ? 'Puissance reçue calculée / mesurée' : 'Puissance reçue', dz ? fmt(dz.dl.cDbm, 1) + ' / ' + fmt(r.dl.cDbm, 1) : fmt(r.dl.cDbm, 1), 'dBm', '', !!dz),
      kpi('SINR descendant', fmt(r.dl.sinrDb, 1), 'dB', r.dl.sinrDb >= 0 ? 'ok' : r.dl.rate.kbps > 0 ? 'warn' : 'err'),
      kpi('Débit du faisceau ↓', rateTxt(r.dl.rate.kbps), '', r.dl.rate.kbps > 0 ? 'ok' : 'err'),
      kpi('Par utilisateur ↓ (' + st.users + ' actifs)', rateTxt(perUserDl), ''),
      kpi('Montant optimal ↑', rateTxt(r.ul.best.kbps), '', r.ul.best.kbps > 0 && r.ulOk ? 'ok' : 'err'),
      kpi('Doppler', dopTxt, '', r.doppler.ulOk ? 'ok' : 'err'),
      kpi('RTT application', fmt(r.timing.rttAppMs, 0), 'ms', r.timing.rttAppMs > 400 ? 'warn' : 'ok'),
      Number.isFinite(r.instDopplerKHz) ? kpi('Doppler instantané', fmt(r.instDopplerKHz, 1), 'kHz') : '',
      html`</div>`,
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, [
      html`<div class="calc-group-title">Services progressifs</div>${servicesTableHtml(st.services)}<p class="small-muted">Phase 1 : SMS et alertes · 2 : messagerie et IoT · 3 : voix et données · 4 : haut débit. « Différé » : service possible seulement pendant le passage d’un satellite (couverture intermittente).</p>`,
      dz ? html`<p class="small-muted">Le calcul ci-dessous est le bilan théorique ; le terminal mesure un niveau différent : cherchez l’origine de l’écart.</p>` : '',
      groupedStepsHtml((dz || r).steps),
    ]);
    ipaneBudget.appendChild(g);
  }
  function renderCellBudget(l, st) {
    const c = st.cell;
    poser(ipaneBudget, '');
    if (!c) {
      poser(ipaneBudget, html`<p><span class="status-pill down">Hors service</span></p>`);
      if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
      return;
    }
    ipaneBudget.appendChild(levelSwitch(() => renderBudget(l)));
    const thr = coreThreshold();
    const box = document.createElement('div');
    poser(box, [
      html`<p><span class="status-pill ${st.up ? st.status : st.standby ? 'warn' : 'down'}">${st.up ? (st.status === 'optimal' ? 'Bonne couverture' : 'Couverture faible') : st.standby ? 'En veille' : 'Pas de service'}</span> <span class="small-muted">${c.nr ? 'Cellule 5G NR à antenne active' : 'Cellule 4G'} ${(c.band.label)} · ${(st.bts.name)}</span></p>`,
      accessVerdictHtml(st.access),
      html`<div class="kpi-grid">`,
      kpi('Distance à la BTS', fmt(distKm(st.term, st.bts), 1), 'km'),
      c.design ? kpi(`${c.nr ? 'SS-RSRP' : 'RSRP terrestre'} calculé / mesuré`, fmt(c.design.rsrp, 1) + ' / ' + fmt(c.rsrp, 1), 'dBm', c.rsrp >= -100 ? 'ok' : c.rsrp >= thr ? 'warn' : 'err', true) : kpi(c.nr ? 'SS-RSRP' : 'RSRP terrestre', fmt(c.rsrp, 1), 'dBm', c.rsrp >= -100 ? 'ok' : c.rsrp >= thr ? 'warn' : 'err'),
      kpi('Seuil de bascule', fmt(thr, 0), 'dBm'),
      kpi('Rayon de couverture', fmt(c.radiusKm, 1), 'km'),
      kpi('SNR', fmt(c.snr, 1), 'dB'),
      kpi('Débit de la cellule ↓', rateTxt(c.rate.kbps), ''),
      c.nr ? [kpi('Gain du faisceau de trafic / SSB', fmt(c.gains.traficDbi, 1) + ' / ' + fmt(c.gains.ssbDbi, 1), 'dBi'), kpi('Couches', c.rate.couches, '')] : '',
      c.mu ? [kpi('Précodage', c.mu.mode === 'aucun' ? 'sans MU-MIMO' : c.mu.mode.toUpperCase(), ''), kpi('Terminaux du panneau / servis ensemble', `${c.mu.K} / ${c.mu.mode === 'aucun' ? 1 : c.mu.kg}`, ''), c.mu.mode === 'aucun' ? '' : kpi('SINR (MU-MIMO)', fmt(c.mu.sinrDb, 1), 'dB', c.mu.sinrDb >= 20 ? 'ok' : c.mu.sinrDb >= 5 ? 'warn' : 'err'), kpi('Débit seul / partagé', rateTxt(c.rateSeul.kbps) + ' / ' + rateTxt(c.rate.kbps), '', '', true)] : '',
      html`</div>`,
      c.mu && c.mu.autres.length ? html`<p class="small-muted">Servi en même temps que : ${joindre(c.mu.autres, ', ')}.</p>` : '',
    ]);
    ipaneBudget.appendChild(box);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
    const g = document.createElement('div');
    poser(g, html`<div class="calc-group-title">Cellule terrestre</div>${stepsHtml((c.design || c).steps.filter(levelVisible))}`);
    ipaneBudget.appendChild(g);
  }
  function renderFeederBudget(l, st) {
    const prof = st.sat ? d2dProfileOf(st.sat) : null;
    poser(ipaneBudget, [html`<p><span class="status-pill ${st.status}">${st.status === 'optimal' ? 'En service' : st.status === 'degraded' ? 'Dégradée (pluie)' : 'Coupée'}</span> <span class="small-muted">Liaison de connexion${st.band ? ' · bande ' + st.band.id : ''}</span></p>`,
      html`<div class="kpi-grid">${brut(kpi('C/N feeder', Number.isFinite(st.cnDb) ? fmt(st.cnDb, 1) : '—', 'dB', st.cnDb >= 10 ? 'ok' : st.cnDb >= 3 ? 'warn' : 'err') +
      kpi('Atténuation pluie', Number.isFinite(st.rainDb) ? fmt(st.rainDb, 1) : '—', 'dB') +
      kpi('Charge utile', prof ? (prof.payload === 'transparent' ? 'transparente' : 'régénérative') : '—', ''))}</div>`,
      html`<p class="small-muted">${prof && prof.payload === 'transparent' ? 'Charge utile transparente : le bruit et la pluie du feeder s’ajoutent au bilan de chaque terminal.' : 'Charge utile régénérative : la station de base est à bord ; le feeder ne transporte que le trafic vers le cœur.'} Cochez « Subit la pluie locale » sur la station sol pour étudier un orage.</p>`]);
    if (st.issues && st.issues.length) ipaneBudget.appendChild(issuesBlock(st.issues));
  }

  /** Courbe d'un passage : Doppler (kHz) et élévation (°) en fonction du temps. */
  function passChartSvg(pt) {
    const W = 360;
    const H = 200;
    const m = { l: 36, r: 34, t: 12, b: 26 };
    if (!pt.points.length) return '';
    const T = pt.durationS || 1;
    const dmax = Math.max(5, Math.ceil(Math.max(...pt.points.map((p) => Math.abs(p.dopplerKHz))) / 10) * 10);
    const X = (t) => m.l + (t / T) * (W - m.l - m.r);
    const Yd = (v) => m.t + ((dmax - v) / (2 * dmax)) * (H - m.t - m.b);
    const Ye = (e) => H - m.b - (e / 90) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Doppler et élévation pendant un passage">`;
    for (const v of [-dmax, -dmax / 2, 0, dmax / 2, dmax]) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Yd(v)}" y2="${Yd(v)}"/><text x="${m.l - 4}" y="${Yd(v) + 3}" text-anchor="end" style="fill:#a3e635;font-size:9px">${fmt(v, 0)}</text>`;
    for (const e of [0, 30, 60, 90]) s += `<text x="${W - m.r + 4}" y="${Ye(e) + 3}" style="fill:#22d3ee;font-size:9px">${e}°</text>`;
    const path = (fn) => pt.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${fn(p).toFixed(1)}`).join(' ');
    s += `<path d="${path((p) => Ye(p.el))}" fill="none" stroke="#22d3ee" stroke-width="1.6"/>`;
    s += `<path d="${path((p) => Yd(p.dopplerKHz))}" fill="none" stroke="#a3e635" stroke-width="2"/>`;
    const tick = niceStep(T / 60 / 5);
    for (let mn = 0; mn * 60 <= T + 1e-6; mn += tick) s += `<text x="${X(mn * 60)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(mn, mn % 1 ? 1 : 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">temps depuis le lever (min)</text></svg>`;
    return s;
  }
  /** RSRP terrestre et satellite en fonction de la distance à la BTS : où le terminal bascule. */
  function cellChartSvg(term, bts, satRsrp, thr) {
    const W = 360;
    const H = 200;
    const m = { l: 40, r: 12, t: 12, b: 26 };
    const bp = bts.props;
    const tp = d2dTermParams(term, { tech: 'LTE' });
    const dNow = distKm(term, bts);
    const actif = !!MOT.antenneActive(bts);
    const dMaxKm = actif ? Math.max(2, Math.ceil(dNow * 2)) : Math.max(10, Math.ceil(Math.max(dNow * 1.4, 30) / 10) * 10);
    const pts = [];
    const nPts = actif ? 40 : 80;
    for (let i = 1; i <= nPts; i++) {
      const d = (dMaxKm * i) / nPts;
      pts.push({ d, r: actif ? MOT.celluleDe(bts, term, { dKm: d, sansRayon: true }).rsrp : D2.terrestrialCell({ band: bp.cellBand, txDbm: num(bp.cellTxDbm, 46), gainDbi: num(bp.cellGainDbi, 17), hbM: num(bp.cellHeightM, 30), channelMHz: num(bp.cellChannelMHz, 10), terrain: bp.terrain, dKm: d, terminal: tp.terminal, environment: tp.environment }).rsrp });
    }
    const yMax = -60;
    const yMin = -140;
    const X = (d) => m.l + (d / dMaxKm) * (W - m.l - m.r);
    const Y = (v) => m.t + ((yMax - U.clamp(v, yMin, yMax)) / (yMax - yMin)) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="RSRP terrestre et satellite selon la distance">`;
    for (let v = yMin; v <= yMax; v += 20) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 4}" y="${Y(v) + 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">${v}</text>`;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(thr)}" y2="${Y(thr)}" stroke="#ef4444" stroke-dasharray="4 3"/><text x="${W - m.r}" y="${Y(thr) - 3}" text-anchor="end" style="fill:#ef4444;font-size:9px">seuil de bascule ${thr} dBm</text>`;
    if (Number.isFinite(satRsrp)) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(satRsrp)}" y2="${Y(satRsrp)}" stroke="#a3e635" stroke-width="1.6"/><text x="${m.l + 4}" y="${Y(satRsrp) - 3}" style="fill:#a3e635;font-size:9px">satellite ${fmt(satRsrp, 0)} dBm</text>`;
    s += `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.d).toFixed(1)} ${Y(p.r).toFixed(1)}`).join(' ')}" fill="none" stroke="#22d3ee" stroke-width="2"/>`;
    s += `<line x1="${X(dNow)}" x2="${X(dNow)}" y1="${m.t}" y2="${H - m.b}" stroke="#e2e8f0" stroke-dasharray="2 3"/><text x="${X(dNow)}" y="${m.t + 8}" text-anchor="middle" style="fill:#e2e8f0;font-size:9px">${esc(term.name)}</text>`;
    for (let k = 0; k <= 5; k++) s += `<text x="${X((dMaxKm * k) / 5)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt((dMaxKm * k) / 5, 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">distance à la BTS (km)</text></svg>`;
    return s;
  }
  function renderD2dAnalyzers(l, st) {
    const host = ipaneProfile;
    poser(host, '');
    host.appendChild(levelSwitch(() => renderProfile(l)));
    const div = document.createElement('div');
    const hh = [];
    if (l.medium === 'cell') {
      const satL = radioLinksOf(st.term).find((x) => x.medium === 'd2d' && x.state && x.state.result);
      const satRsrp = satL ? satL.state.result.dl.rsrpDbm : null;
      hh.push(html`<div class="calc-group-title">Couverture terrestre et bascule vers le satellite</div><div class="chart-box">${brut(cellChartSvg(st.term, st.bts, satRsrp, coreThreshold()))}</div>`);
      hh.push(html`<div class="chart-legend"><span><i style="background:#22d3ee"></i>RSRP de la cellule terrestre</span><span><i style="background:#a3e635"></i>RSRP de la cellule satellite</span><span><i style="border-top:2px dashed #ef4444;height:0"></i>Seuil de bascule</span></div>`);
      hh.push(html`<p class="small-muted">Le terminal reste sur la cellule terrestre tant que son RSRP dépasse le seuil ; au-delà du rayon de couverture (${fmt(st.cell.rsrp >= -999 ? st.cell.radiusKm : 0, 1)} km), il bascule sur le satellite.</p>`);
      poser(div, hh);
      host.appendChild(div);
      return;
    }
    const r = st.result;
    const prof = r.profile;
    if (prof.orbit !== 'GEO') {
      const pt = D2.passTimeline(prof.id, { band: r.band.id, maxElevationDeg: d2dMoving(st.sat) ? num(st.sat.props.passMaxElevDeg, 80) : Math.max(r.geometry.elevation, prof.minElevationDeg + 1), stepS: 5 });
      hh.push(html`<div class="calc-group-title">Passage d’un satellite : Doppler et élévation</div><div class="chart-box">${brut(passChartSvg(pt))}</div>`);
      hh.push(html`<div class="chart-legend"><span><i style="background:#a3e635"></i>Doppler montant (kHz)</span><span><i style="background:#22d3ee"></i>Élévation (°)</span></div>`);
      hh.push(html`<p class="small-muted">Passage de ${fmt(pt.durationS / 60, 1)} min au-dessus de ${pt.minEl}° : le Doppler passe de +${fmt(Math.abs(pt.points[0].dopplerKHz), 1)} à −${fmt(Math.abs(pt.points[pt.points.length - 1].dopplerKHz), 1)} kHz (courbe en S), le plus vite au point culminant.</p>`);
    } else hh.push(html`<div class="verdict ok">Satellite géostationnaire : élévation ${fmt(r.geometry.elevation, 1)}°, Doppler négligeable, mais ${fmt(r.timing.rttAppMs, 0)} ms d’aller-retour.</div>`);
    const cov = st.coverage;
    hh.push(html`<div class="calc-group-title">Couverture et constellation</div><div class="kpi-grid">${kpi('Rayon couvert par un satellite', fmt(cov.radiusKm, 0), 'km')}${kpi('Satellites pour un service continu', cov.nContinuous, '')}${kpi('Disponibilité', fmt(cov.availability * 100, 0), '%', cov.availability >= 1 ? 'ok' : 'warn')}${cov.availability < 1 ? kpi('Attente moyenne', fmt(cov.meanGapMin, 0), 'min', 'warn') : ''}</div>${stepsHtml(cov.steps.filter(levelVisible))}`);
    const load = D2.beamLoad({ beamDiameterKm: Math.min(prof.beamDiameterKm, r.sat.footprintKm), densityPerKm2: 50, penetrationPct: 2, activityPct: 5, capacityKbps: r.dl.rate.kbps });
    hh.push(html`<div class="calc-group-title">Partage du faisceau (zone rurale, 50 hab./km², 2 % d’abonnés satellite, 5 % actifs)</div>${stepsHtml(load.steps.filter(levelVisible))}`);
    if (st.term.type === 'iotDevice') {
      const tp = st.term.props;
      const bat = D2.iotBattery({ capacityMAh: num(tp.capacityMAh, 5000), reportsPerDay: num(tp.reportsPerDay, 24), payloadBytes: num(tp.payloadBytes, 50), ulKbps: Math.max(0.01, r.ul.rate.kbps || r.ul.best.kbps || 0.01), repetitions: r.ul.rate.reps || 1, gnssFixS: num(tp.gnssFixS, 5), rai: tp.rai !== false });
      hh.push(html`<div class="calc-group-title">Autonomie du capteur IoT</div><div class="kpi-grid">${kpi('Autonomie', fmt(bat.years, 1), 'ans', bat.years >= 10 ? 'ok' : bat.years >= 3 ? 'warn' : 'err')}${kpi('Courant moyen', fmt(bat.iAvgUa, 0), 'µA')}${kpi('Émission d’un message', fmt(bat.txS, 2), 's')}</div>${stepsHtml(bat.steps.filter(levelVisible))}`);
      if (prof.storeForward && cov.availability < 1) hh.push(html`<div class="verdict warn">Stockage et retransmission : un message attend en moyenne ${fmt(cov.storeForwardMin, 0)} min avant d’arriver au serveur.</div>`);
    }
    poser(div, hh);
    host.appendChild(div);
  }

  /* --- Profil de terrain & Fresnel / pointage VSAT --- */
  /** Verdict du dégagement de Fresnel d'un profil (RP.buildProfile) : [classe, texte]. */
  function profilVerdict(pr) {
    const verdicts = {
      clear100: ['ok', `1ère zone de Fresnel dégagée à 100 % (minimum ${fmt(pr.minRatio * 100, 0)} %). Visibilité directe parfaite.`],
      clear60: ['ok', `Dégagement minimum ${fmt(pr.minRatio * 100, 0)} % de F1 : critère des 60 % respecté. Pour 100 % : surélever les deux antennes de ${fmt(pr.requiredRaise100M, 1)} m.`],
      partial: ['warn', `Dégagement minimum ${fmt(pr.minRatio * 100, 0)} % de F1 (< 60 %) : perte de diffraction ${fmt(pr.diffractionLossDb, 1)} dB. Surélever les antennes de ${fmt(pr.requiredRaise60M, 1)} m (60 %) ou ${fmt(pr.requiredRaise100M, 1)} m (100 %).`],
      blocked: ['err', `Visibilité directe OBSTRUÉE${pr.worst && pr.worst.obstacleName ? ' par « ' + pr.worst.obstacleName + ' »' : ''} : perte de diffraction ${fmt(pr.diffractionLossDb, 1)} dB. Surélever les antennes de ${fmt(pr.requiredRaise60M, 1)} m (60 %) ou ${fmt(pr.requiredRaise100M, 1)} m (100 %).`],
    };
    return verdicts[pr.verdict];
  }
  function renderProfile(l) {
    if (!l || !l.state) {
      poser(ipaneProfile, html`<div class="empty-state"><p>Sélectionnez une liaison FH ou BLR pour afficher le profil de terrain et la 1ère zone de Fresnel, ou une liaison VSAT pour l’aide au pointage.</p></div>`);
      return;
    }
    const st = l.state;
    if ((st.kind === 'd2d' && st.result) || (st.kind === 'cell' && st.cell)) return renderD2dAnalyzers(l, st);
    if ((st.kind === 'fh' || st.kind === 'blr') && st.profile) {
      const pr = st.profile;
      const a = st.kind === 'fh' ? st.ends.A.node : st.bts;
      const b = st.kind === 'fh' ? st.ends.B.node : st.cpe;
      const nA = siteOf(a) ? siteOf(a).name : a.name;
      const nB = siteOf(b) ? siteOf(b).name : b.name;
      const v = profilVerdict(pr);
      const relief = pr.relief
        ? html`<div class="small-muted" id="profil-relief">Relief réel : ${pr.relief.points} points (${(pr.relief.source)}) · diffraction UIT-R P.526, méthode delta-Bullington sur tout le profil.</div>`
        : M.reliefReel()
          ? html`<div class="small-muted" id="profil-relief">Relief réel demandé, mais des altitudes manquent sur ce bond : relief dessiné utilisé (voir le bilan).</div>`
          : '';
      const geo = M.geodesiqueEntre(a, b);
      const geodTxt = geo ? html`<div class="small-muted" id="profil-geodesique">Distance géodésique (WGS 84) : ${fmt(geo.km, 3)} km · azimut ${(nA)} → ${(nB)} : ${fmt(geo.azimutDeg, 2)}° ; ${(nB)} → ${(nA)} : ${fmt(geo.azimutRetourDeg, 2)}°</div>` : '';
      const topHtml = [
        geodTxt,
        relief,
        html`<div class="chart-box">${brut(profileChartSvg(pr, nA, nB))}</div>`,
        html`<div class="chart-legend"><span><i style="background:rgba(146,113,62,.7)"></i>Sol + courbure (k = 4/3)</span><span><svg width="16" height="10" style="vertical-align:middle;margin-right:4px"><use href="#art-relief" width="16" height="10"/></svg>Obstacle (relief, immeuble, forêt)</span><span><svg width="8" height="12" style="vertical-align:middle;margin-right:4px;color:#fbbf24"><use href="#art-pylone" width="8" height="12"/></svg>Pylône et antenne</span><span><i style="background:rgba(34,211,238,.25);border:1px solid #22d3ee"></i>1ère zone de Fresnel</span><span><i style="border-top:2px dashed #e2e8f0;height:0"></i>Ligne de visée</span></div>`,
      ];
      const bottomHtml = [
        html`<div class="verdict ${v[0]}">${(v[1])}</div>`,
        html`<div class="kpi-grid">`,
        kpi('Hauteur antenne A', fmt(pr.hA - pr.points[0].ground, 0), 'm'),
        kpi('Hauteur antenne B', fmt(pr.hB - pr.points[pr.points.length - 1].ground, 0), 'm'),
        kpi('Rayon F1 (milieu)', fmt(RP.fresnelRadiusM(pr.distanceKm / 2, pr.distanceKm / 2, pr.fGHz), 1), 'm'),
        kpi('Renflement (milieu)', fmt(RP.earthBulgeM(pr.distanceKm / 2, pr.distanceKm / 2), 1), 'm'),
        html`</div>`,
        html`<div class="calc-group-title">${pr.relief ? 'Calcul sur le relief réel' : 'Calcul au point critique'}</div>${stepsHtml(pr.steps)}`,
      ];
      mountProfilePane(l, [a, b], topHtml, bottomHtml);
      return;
    }
    if (st.kind === 'vsat' && st.role === 'remote' && st.result) {
      const r = st.result;
      if (r.remoteGeometry.tracking && st.constellation) {
        poser(ipaneProfile, brut(constellationPaneHtml(st.sat, r)));
        return;
      }
      if (r.remoteGeometry.tracking) {
        poser(ipaneProfile, html`<div class="verdict ok">Satellite ${(r.orbit.id)} défilant : l’antenne (motorisée ou plate à balayage électronique) poursuit automatiquement le satellite. Élévation de passage : ${fmt(r.remoteGeometry.elevation, 0)}°, distance ${fmt(r.remoteGeometry.slantRangeKm, 0)} km, période orbitale ${periodTxt(r.periodMin)}.</div>${stepsHtml(r.remoteGeometry.steps)}`);
        return;
      }
      const ideal = st.ideal;
      const ant = st.chain.ant;
      const set = ant.props.autoPoint === false ? { az: num(ant.props.azimuthDeg), el: num(ant.props.elevationDeg), skew: num(ant.props.skewDeg) } : { az: ideal.azimuth, el: ideal.elevation, skew: ideal.skew };
      poser(ipaneProfile, [
      html`<div class="pointing-box">${brut(compassSvg(ideal.azimuth, set.az))}${brut(elevationSvg(ideal.elevation, set.el))}</div>`,
      html`<div class="chart-legend"><span><i style="background:#22c55e"></i>Direction calculée</span><span><i style="background:#f59e0b"></i>Direction réglée</span></div>`,
      html`<table class="data-table"><thead><tr><th></th><th>Calculé</th><th>Réglé</th><th>Écart</th></tr></thead><tbody>`,
      html`<tr><td>Azimut</td><td class="num">${fmt(ideal.azimuth, 1)}°</td><td class="num">${fmt(set.az, 1)}°</td><td class="num">${fmt(st.errors.azErr, 1)}°</td></tr>`,
      html`<tr><td>Élévation</td><td class="num">${fmt(ideal.elevation, 1)}°</td><td class="num">${fmt(set.el, 1)}°</td><td class="num">${fmt(st.errors.elErr, 1)}°</td></tr>`,
      html`<tr><td>Skew</td><td class="num">${fmt(ideal.skew, 1)}°</td><td class="num">${fmt(set.skew, 1)}°</td><td class="num">${fmt(st.errors.skewErr, 1)}°</td></tr>`,
      html`</tbody></table>`,
      html`<p class="small-muted">Station : ${(geoTxt(st.geo))} · Satellite : ${fmt(num(st.sat.props.lonDeg), 1)}° E. Pertes de pointage : ${fmt(r.pointing.lossUpDb, 1)} dB (montant), ${fmt(r.pointing.lossDownDb, 1)} dB (descendant), ${fmt(r.pointing.skewLossDb, 1)} dB (skew).</p>`,
      html`<div class="calc-group-title">Calcul du pointage</div>${stepsHtml(ideal.steps)}`,
    ]);
      return;
    }
    poser(ipaneProfile, html`<div class="empty-state"><p>Pas de profil disponible pour cette liaison.</p></div>`);
  }

  /** Monte l'onglet Profil : graphique, réglage direct des hauteurs, verdict et calculs. */
  function mountProfilePane(l, ends, topHtml, bottomHtml) {
    let top = $('#profile-top', ipaneProfile);
    if (ipaneProfile.dataset.link !== l.id || !top) {
      ipaneProfile.dataset.link = l.id;
      poser(ipaneProfile, html`<div id="profile-top"></div><div class="section height-ctrls"><div class="section-title">Ajuster les hauteurs</div><div id="profile-ctrls"></div></div><div id="profile-bottom"></div>`);
      top = $('#profile-top', ipaneProfile);
    }
    poser(top, topHtml);
    poser($('#profile-bottom', ipaneProfile), bottomHtml);
    if (!S.heightDrag) buildHeightControls($('#profile-ctrls', ipaneProfile), l, ends);
  }

  /** Curseurs de hauteur (pylône, mât ou antenne) pour chaque extrémité du bond. */
  function buildHeightControls(host, l, ends) {
    poser(host, '');
    const seen = new Set();
    for (const n of ends) {
      const site = siteOf(n);
      const tower = !!site && site.type === 'tower';
      const target = tower ? site : n;
      if (seen.has(target.id)) continue;
      seen.add(target.id);
      const min = tower ? TOWER_MIN_M : 1;
      const max = tower ? TOWER_MAX_M : mountMaxHeight(n);
      const cur = tower ? num(site.props.heightM, 40) : Math.min(num(n.props.heightM, 10), max);
      const label = tower ? `Pylône « ${site.name} »` : site ? `Mât de « ${n.name} » (toit de ${site.name})` : `Hauteur de « ${n.name} »`;
      const row = document.createElement('div');
      row.className = 'field';
      poser(row, html`<label>${(label)}</label><div class="inline"><input type="range" min="${min}" max="${max}" step="1" value="${cur}"><input type="number" class="range-num" min="${min}" max="${max}" step="1" value="${cur}"><span class="unit">m</span></div>`);
      const [r, nb] = row.querySelectorAll('input');
      const apply = (val, commit) => {
        const v = U.clamp(Math.round(num(val, cur)), min, max);
        if (!S.heightDrag) pushHistory();
        S.heightDrag = !commit;
        if (tower) setTowerHeight(site, v);
        else n.props.heightM = v;
        r.value = v;
        nb.value = v;
        if (commit) changer('reglage', { keepInspector: true });
        else {
          // Calcul direct : aperçu pendant le geste (profil et bilan seuls) ; le relâchement annonce « reglage »
          computeAll();
          render();
          renderProfile(l);
          renderBudget(l);
          updateStatusBar();
        }
      };
      r.addEventListener('input', () => apply(r.value, false));
      r.addEventListener('change', () => apply(r.value, true));
      nb.addEventListener('change', () => apply(nb.value, true));
      host.appendChild(row);
    }
    const tip = document.createElement('div');
    tip.className = 'small-muted';
    tip.textContent = 'Faites glisser un curseur ou saisissez une valeur : le profil, le dégagement de Fresnel et le bilan se mettent à jour en direct. Les antennes fixées au sommet d’un pylône suivent sa hauteur.';
    host.appendChild(tip);
  }

  /** Volet « Profil » d'une liaison LEO/MEO défilante : graphique élévation / RTT dans le temps. */
  function constellationPaneHtml(sat, r) {
    const orbit = r.orbit;
    const c0 = constellationOf(sat, S.sim.t);
    const win = Math.min(Math.max(3.2 * c0.spacingMin * 60, 900), 4 * 3600);
    const t0 = S.sim.t - win * 0.2;
    const n = 260;
    const W = 360;
    const H = 210;
    const m = { l: 34, r: 36, t: 14, b: 26 };
    const samples = [];
    let rttMax = 0;
    for (let i = 0; i <= n; i++) {
      const t = t0 + (win * i) / n;
      const c = constellationOf(sat, t);
      const rtt = c.serving ? (4 * c.serving.slantKm) / C_KM_MS + orbit.processingMs : null;
      if (rtt) rttMax = Math.max(rttMax, rtt);
      samples.push({ t, el: c.serving ? c.serving.el : null, idx: c.serving ? c.serving.index : 0, rtt });
    }
    rttMax = Math.ceil((rttMax * 1.15) / 10) * 10 || 50;
    const X = (t) => m.l + ((t - t0) / win) * (W - m.l - m.r);
    const Yel = (e) => H - m.b - (e / 90) * (H - m.t - m.b);
    const Yr = (v) => H - m.b - (v / rttMax) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Élévation et latence dans le temps">`;
    for (let e = 0; e <= 90; e += 30) s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Yel(e)}" y2="${Yel(e)}"/><text x="${m.l - 4}" y="${Yel(e) + 3}" text-anchor="end" style="fill:#22d3ee;font-size:9px">${e}°</text>`;
    for (let k = 0; k <= 4; k++) {
      const v = (rttMax * k) / 4;
      s += `<text x="${W - m.r + 4}" y="${Yr(v) + 3}" style="fill:#f59e0b;font-size:9px">${Math.round(v)}</text>`;
    }
    // Trous de couverture et handovers
    let gapStart = null;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      if (!p.idx && gapStart === null) gapStart = p.t;
      if ((p.idx || i === samples.length - 1) && gapStart !== null) {
        s += `<rect x="${X(gapStart)}" y="${m.t}" width="${Math.max(1, X(p.t) - X(gapStart))}" height="${H - m.t - m.b}" fill="rgba(239,68,68,.22)"/>`;
        gapStart = null;
      }
      if (i && p.idx && samples[i - 1].idx && p.idx !== samples[i - 1].idx) s += `<line x1="${X(p.t)}" x2="${X(p.t)}" y1="${m.t}" y2="${H - m.b}" stroke="#a78bfa" stroke-dasharray="3 3"/>`;
    }
    const path = (key, Y) => {
      let d = '';
      let pen = false;
      for (const p of samples) {
        if (p[key] === null) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p[key]).toFixed(1)} `;
        pen = true;
      }
      return d;
    };
    s += `<path d="${path('el', Yel)}" fill="none" stroke="#22d3ee" stroke-width="1.8"/><path d="${path('rtt', Yr)}" fill="none" stroke="#f59e0b" stroke-width="1.4"/>`;
    s += `<line x1="${X(S.sim.t)}" x2="${X(S.sim.t)}" y1="${m.t - 4}" y2="${H - m.b}" stroke="#e2e8f0" stroke-width="1.2"/><text x="${X(S.sim.t)}" y="${m.t - 5}" text-anchor="middle" style="fill:#e2e8f0;font-size:9px">maintenant</text>`;
    const tick = niceStep(win / 60 / 5);
    for (let mn = Math.ceil(t0 / 60 / tick) * tick; mn * 60 <= t0 + win; mn += tick) s += `<text x="${X(mn * 60)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(mn, 0)}</text>`;
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">temps de simulation (min)</text></svg>`;
    // Prochain handover
    let next = null;
    const stepT = Math.max(1, c0.spacingMin * 60 / 400);
    for (let t = S.sim.t + stepT; t < S.sim.t + c0.spacingMin * 60 * 2; t += stepT) {
      const c = constellationOf(sat, t);
      const idx = c.serving ? c.serving.index : 0;
      if (idx !== (c0.serving ? c0.serving.index : 0)) {
        next = { t, idx };
        break;
      }
    }
    const h = S.suivi.hist[sat.id];
    return `<div class="chart-box">${s}</div>
      <div class="chart-legend"><span><i style="background:#22d3ee"></i>Élévation du satellite servant</span><span><i style="background:#f59e0b"></i>RTT (ms)</span><span><i style="border-top:2px dashed #a78bfa;height:0"></i>Handover</span><span><i style="background:rgba(239,68,68,.35)"></i>Trou de couverture</span></div>
      <div class="verdict ${c0.serving ? 'ok' : 'err'}">${
        c0.serving
          ? `T+${clockTxt(S.sim.t)} : satellite n° ${c0.serving.index} sur ${c0.satsPerPlane}, élévation ${fmt(c0.serving.el, 1)}°, distance ${fmt(c0.serving.slantKm, 0)} km, RTT ${fmt(r.latency.rttMs, 1)} ms.`
          : `T+${clockTxt(S.sim.t)} : aucun satellite visible, trou de couverture.`
      } ${next ? (next.idx ? `Prochain handover (satellite n° ${next.idx}) dans ${fmt((next.t - S.sim.t) / 60, 1)} min.` : `Trou de couverture dans ${fmt((next.t - S.sim.t) / 60, 1)} min.`) : ''}</div>
      <div class="kpi-grid">
        ${kpi('Période orbitale', fmt(c0.periodMin, 1), 'min')}
        ${kpi('Écart entre satellites', fmt(c0.spacingMin, 1), 'min')}
        ${kpi('Durée de visibilité', fmt(c0.passDurationMin, 1), 'min', c0.passDurationMin < c0.spacingMin ? 'err' : 'ok')}
        ${kpi('Vitesse orbitale', fmt(c0.speedKmS, 2), 'km/s')}
        ${kpi('Handovers / trous', (h ? h.handovers : 0) + ' / ' + (h ? h.gaps : 0), '')}
        ${kpi('RTT min → max', h && Number.isFinite(h.rttMin) ? fmt(h.rttMin, 1) + ' → ' + fmt(h.rttMax, 1) : '—', 'ms')}
      </div>
      <p class="small-muted">Lancez l’horloge (▶ dans la barre d’outils du canevas) pour faire défiler les satellites. Couverture continue si la durée de visibilité (${fmt(c0.passDurationMin, 1)} min) dépasse l’écart entre deux satellites (${fmt(c0.spacingMin, 1)} min).</p>
      <div class="calc-group-title">Géométrie et Doppler</div>${stepsHtml(r.remoteGeometry.steps)}`;
  }

  function profileChartSvg(pr, nameA, nameB) {
    const W = 360;
    const H = 220;
    const m = { l: 40, r: 10, t: 14, b: 28 };
    const pts = pr.points;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (const p of pts) {
      ymin = Math.min(ymin, p.baseGround);
      ymax = Math.max(ymax, p.los + p.r1, p.terrain);
    }
    ymin = Math.floor((ymin - 10) / 10) * 10;
    ymax = Math.ceil((ymax + 10) / 10) * 10;
    const X = (x) => m.l + (x / pr.distanceKm) * (W - m.l - m.r);
    const Y = (y) => H - m.b - ((y - ymin) / (ymax - ymin)) * (H - m.t - m.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="${SVGNS}" role="img" aria-label="Profil de terrain et zone de Fresnel">`;
    // Graduations
    const ystep = niceStep((ymax - ymin) / 5);
    for (let y = Math.ceil(ymin / ystep) * ystep; y <= ymax; y += ystep) {
      s += `<line class="chart-gridline" x1="${m.l}" x2="${W - m.r}" y1="${Y(y)}" y2="${Y(y)}"/><text class="chart-axis" x="${m.l - 4}" y="${Y(y) + 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">${Math.round(y)}</text>`;
    }
    const xstep = niceStep(pr.distanceKm / 5);
    for (let x = 0; x <= pr.distanceKm + 1e-9; x += xstep) {
      s += `<line class="chart-gridline" x1="${X(x)}" x2="${X(x)}" y1="${m.t}" y2="${H - m.b}"/><text x="${X(x)}" y="${H - m.b + 12}" text-anchor="middle" style="fill:#7587a8;font-size:9px">${fmt(x, xstep < 1 ? 1 : 0)}</text>`;
    }
    s += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end" style="fill:#7587a8;font-size:9px">distance (km)</text><text x="4" y="${m.t - 3}" style="fill:#7587a8;font-size:9px">altitude (m)</text>`;
    // Fresnel
    const up = pts.map((p) => `${X(p.x)},${Y(p.los + p.r1)}`);
    const lo = pts.map((p) => `${X(p.x)},${Y(p.los - p.r1)}`).reverse();
    const blockedCls = pr.verdict === 'blocked' || pr.verdict === 'partial' ? ' blocked' : '';
    s += `<polygon class="chart-fresnel${blockedCls}" points="${up.concat(lo).join(' ')}"/>`;
    s += `<polyline class="chart-fresnel60" points="${pts.map((p) => `${X(p.x)},${Y(p.los - 0.6 * p.r1)}`).join(' ')}"/>`;
    // Terrain (sol + renflement)
    const terr = pts.map((p) => `${X(p.x)},${Y(p.terrain)}`);
    s += `<polygon class="chart-terrain" points="${X(0)},${Y(ymin)} ${terr.join(' ')} ${X(pr.distanceKm)},${Y(ymin)}"/>`;
    // Obstacles dessinés à l'échelle selon leur nature (relief, immeuble, forêt)
    const segs = [];
    let curSeg = null;
    for (const p of pts) {
      if (p.obstacle > 0.5) {
        if (!curSeg || curSeg.name !== p.obstacleName) {
          curSeg = { name: p.obstacleName, type: p.obstacleType, x0: p.x, x1: p.x, top: p.terrain, base: p.terrain - p.obstacle };
          segs.push(curSeg);
        }
        curSeg.x1 = p.x;
        curSeg.top = Math.max(curSeg.top, p.terrain);
        curSeg.base = Math.min(curSeg.base, p.terrain - p.obstacle);
      } else curSeg = null;
    }
    const artOf = { hill: 'art-relief', building: 'art-immeuble', forest: 'art-arbre' };
    for (const g of segs) {
      const x0 = X(g.x0);
      const w = Math.max(6, X(g.x1) - x0);
      const yTop = Y(g.top);
      const hgt = Math.max(4, Y(g.base) - yTop);
      s += `<use href="#${artOf[g.type] || 'art-relief'}" x="${x0}" y="${yTop}" width="${w}" height="${hgt}" opacity="0.95"><title>${esc(g.name || 'Obstacle')}</title></use>`;
    }
    s += `<polyline class="chart-bulge" points="${pts.map((p) => `${X(p.x)},${Y(p.baseGround + p.bulge)}`).join(' ')}"/>`;
    // Pylônes & visée
    const g0 = pts[0].ground;
    const g1 = pts[pts.length - 1].ground;
    const tower = (xk, g, h, mirror) => {
      const xc = X(xk);
      const top = Y(h) - 4;
      const bot = Y(g);
      const ant = `<use href="#art-antenne" x="${mirror ? -(xc + 1) : xc - 1}" y="${Y(h) - 7}" width="16" height="14" ${mirror ? 'transform="scale(-1,1)"' : ''} style="color:#22d3ee"/>`;
      return `<use href="#art-pylone" x="${xc - 6}" y="${top}" width="12" height="${Math.max(6, bot - top)}" style="color:#fbbf24"/>${ant}`;
    };
    s += tower(0, g0, pr.hA, false) + tower(pr.distanceKm, g1, pr.hB, true);
    s += `<line class="chart-los" x1="${X(0)}" y1="${Y(pr.hA)}" x2="${X(pr.distanceKm)}" y2="${Y(pr.hB)}"/>`;

    if (pr.worst) s += `<circle class="chart-worst" cx="${X(pr.worst.x)}" cy="${Y(pr.worst.terrain)}" r="3.5"/><text x="${X(pr.worst.x)}" y="${Y(pr.worst.terrain) - 7}" text-anchor="middle" style="fill:#fca5a5;font-size:9px;font-weight:700">${fmt(pr.worst.ratio * 100, 0)} % F1</text>`;
    s += `<text x="${X(0) + 4}" y="${m.t + 9}" style="fill:#a9b8d3;font-size:10px">${esc(nameA)}</text><text x="${X(pr.distanceKm) - 4}" y="${m.t + 9}" text-anchor="end" style="fill:#a9b8d3;font-size:10px">${esc(nameB)}</text>`;
    s += '</svg>';
    return s;
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
    const n = raw / p;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
  }
  function compassSvg(target, actual) {
    const c = 80;
    const r = 62;
    let s = `<svg viewBox="0 0 160 170" xmlns="${SVGNS}"><text x="80" y="164" text-anchor="middle" style="fill:#a9b8d3;font-size:10px">Azimut</text><circle class="compass-ring" cx="${c}" cy="${c}" r="${r}"/>`;
    for (let a = 0; a < 360; a += 15) {
      const p1 = polar(r, a);
      const p2 = polar(a % 90 === 0 ? r - 9 : r - 4, a);
      s += `<line class="compass-tick" x1="${c + p1.x}" y1="${c + p1.y}" x2="${c + p2.x}" y2="${c + p2.y}"/>`;
    }
    for (const [t, a] of [
      ['N', 0],
      ['E', 90],
      ['S', 180],
      ['O', 270],
    ]) {
      const p = polar(r - 18, a);
      s += `<text class="compass-text" x="${c + p.x}" y="${c + p.y}">${t}</text>`;
    }
    const pt = polar(r - 4, target);
    const pa = polar(r - 12, actual);
    s += `<line class="compass-target" x1="${c}" y1="${c}" x2="${c + pt.x}" y2="${c + pt.y}"/><line class="compass-actual" x1="${c}" y1="${c}" x2="${c + pa.x}" y2="${c + pa.y}"/><circle cx="${c}" cy="${c}" r="3" fill="#a9b8d3"/></svg>`;
    return s;
  }
  function elevationSvg(target, actual) {
    const ox = 20;
    const oy = 140;
    const r = 118;
    let s = `<svg viewBox="0 0 160 170" xmlns="${SVGNS}"><text x="80" y="164" text-anchor="middle" style="fill:#a9b8d3;font-size:10px">Élévation</text><path class="compass-ring" d="M${ox + r} ${oy} A${r} ${r} 0 0 0 ${ox} ${oy - r}"/><line class="compass-tick" x1="${ox}" y1="${oy}" x2="${ox + r}" y2="${oy}"/><line class="compass-tick" x1="${ox}" y1="${oy}" x2="${ox}" y2="${oy - r}"/>`;
    for (let a = 0; a <= 90; a += 15) {
      const x1 = ox + r * Math.cos(U.deg2rad(a));
      const y1 = oy - r * Math.sin(U.deg2rad(a));
      const x2 = ox + (r - 7) * Math.cos(U.deg2rad(a));
      const y2 = oy - (r - 7) * Math.sin(U.deg2rad(a));
      s += `<line class="compass-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      if (a % 30 === 0) s += `<text class="compass-text" x="${ox + (r + 9) * Math.cos(U.deg2rad(a))}" y="${oy - (r + 9) * Math.sin(U.deg2rad(a))}">${a}°</text>`;
    }
    const line = (a, len, cls) => `<line class="${cls}" x1="${ox}" y1="${oy}" x2="${ox + len * Math.cos(U.deg2rad(a))}" y2="${oy - len * Math.sin(U.deg2rad(a))}"/>`;
    s += line(U.clamp(target, 0, 90), r - 4, 'compass-target') + line(U.clamp(actual, 0, 90), r - 14, 'compass-actual') + '</svg>';
    return s;
  }

  /* --- Vue réseau --- */
  function renderNetworkPane() {
    const an = S.analysis;
    if (!an) {
      poser(ipaneNetwork, '');
      return;
    }
    const h = [];
    if (an.warnings.length) {
      h.push(html`<ul class="issue-list">${an.warnings.map((w) => html`<li class="${w.level}">${w.text}</li>`)}</ul>`);
    }
    h.push(html`<div class="section-title">Flux de trafic</div>`);
    if (!an.flows.length) h.push(html`<p class="small-muted">Aucun flux. Utilisez l’outil Flux (F) : cliquez une source puis une destination.</p>`);
    else {
      h.push(html`<table class="data-table"><thead><tr><th>Flux</th><th>État</th><th>RTT</th><th>Débit</th></tr></thead><tbody>`);
      for (const f of an.flows) {
        h.push(html`<tr class="flow-row ${S.selectedFlow === f.id ? 'selected' : ''}" data-flow="${(f.id)}"><td>${(f.name)}</td><td><span class="status-pill ${f.status}">${{ ok: 'OK', congested: 'Saturé', down: 'Échec', storm: 'Tempête' }[f.status] || f.status}</span></td><td class="num">${f.path ? fmt(f.rttMs, f.rttMs < 10 ? 1 : 0) + ' ms' : '—'}</td><td class="num">${fmt(f.deliveredMbps, 1)}/${fmt(f.rateMbps, 1)}</td></tr>`);
      }
      h.push(html`</tbody></table>`);
    }
    if (S.selectedFlow) {
      const f = an.flows.find((x) => x.id === S.selectedFlow);
      if (f) h.push(flowDetailHtml(f));
    }
    h.push(html`<div class="section-title" style="margin-top:14px">Anneaux (ERPS G.8032)</div>`);
    if (!an.rings.length) h.push(html`<p class="small-muted">Aucun anneau Ethernet détecté (les anneaux de routeurs IP/MPLS sont protégés par le routage).</p>`);
    for (const r of an.rings) {
      const cls = r.state === 'idle' ? 'ok' : r.state === 'protection' ? 'warn' : r.state === 'loop' ? 'err' : '';
      h.push(html`<div class="ring-card"><div class="rc-title"><span>Anneau ${r.index}${r.rplAuto ? ' (RPL choisi automatiquement)' : ''}</span><span class="status-pill ${cls}">${{ idle: 'IDLE', protection: 'PROTECTION', loop: 'BOUCLE', open: 'OUVERT' }[r.state]}</span></div><div>${(r.stateLabel)}</div><div class="rc-path">${r.nodes.map((id) => (nodeName(id))).join(' → ')}</div></div>`);
    }
    // VLAN
    const vl = new Map();
    for (const n of S.topo.nodes) {
      if (!isEndpoint(n) || !S.engine) continue;
      const v = S.engine.endpointVlan(n.id);
      if (!vl.has(v)) vl.set(v, []);
      vl.get(v).push(n.name);
    }
    if (vl.size) {
      h.push(html`<div class="section-title" style="margin-top:14px">VLAN des terminaux</div>`);
      for (const [v, names] of [...vl.entries()].sort((a, b) => a[0] - b[0])) {
        h.push(html`<div style="margin-bottom:5px"><span class="vlan-chip" style="background:${vlanColor(v)}">${v ? 'VLAN ' + v : 'non tagué'}</span> <span class="small-muted">${joindre(names, ', ')}</span></div>`);
      }
    }
    // Charges
    const loads = Object.entries(an.linkLoads)
      .map(([id, ld]) => ({ l: linkById(id), ld }))
      .filter((x) => x.l)
      .sort((a, b) => b.ld.utilisation - a.ld.utilisation)
      .slice(0, 8);
    if (loads.length) {
      h.push(html`<div class="section-title" style="margin-top:14px">Liens les plus chargés</div>`);
      for (const { l, ld } of loads) {
        const pct = Math.min(100, ld.utilisation * 100);
        h.push(html`<div style="margin-bottom:6px"><div class="small-muted">${(linkName(l))} — ${fmt(ld.utilisation * 100, 0)} %</div><div class="gauge ${pct > 95 ? 'err' : pct > 75 ? 'warn' : ''}"><span style="width:${pct}%"></span></div></div>`);
      }
    }
    poser(ipaneNetwork, h);
    $$('.flow-row', ipaneNetwork).forEach((tr) =>
      tr.addEventListener('click', () => {
        S.selectedFlow = S.selectedFlow === tr.dataset.flow ? null : tr.dataset.flow;
        if (S.selectedFlow) stat('flowSelected');
        renderNetworkPane();
        render();
      })
    );
  }
  function flowDetailHtml(f) {
    const h = [html`<div class="flow-card"><b>${f.name}</b> · ${f.clsLabel} · ${fmt(f.rateMbps, 1)} Mbit/s`];
    if (!f.path) return joindre([h, html`<div class="verdict err" style="margin:6px 0 0">${f.reason}</div></div>`]);
    h.push(html`<div class="fc-path" style="margin:4px 0">${f.path.nodes.map((id) => nodeName(id)).join(' → ')}</div>`);
    if (f.reason) h.push(html`<div class="small-muted">${f.reason}</div>`);
    if (f.lsps.length) {
      h.push(html`<div class="calc-group-title">LSP MPLS</div><ul style="margin:0;padding-left:18px">`);
      for (const lsp of f.lsps) for (const o of lsp.ops) h.push(html`<li style="font-size:11.5px">${o.text}</li>`);
      h.push(html`</ul>`);
    }
    if (f.path.routedAt.length) {
      h.push(html`<div class="small-muted" style="margin-top:4px">Routage IP sur : ${f.path.routedAt.map((r) => nodeName(r.node) + (r.fromVlan !== r.toVlan ? ` (VLAN ${r.fromVlan || '—'} → ${r.toVlan || '—'})` : '')).join(', ')}</div>`);
    }
    h.push(html`<div class="calc-group-title">En-têtes sur chaque tronçon</div>`);
    for (const hd of f.headers) {
      h.push(html`<div class="hdr-seg">${nodeName(hd.from)} → ${nodeName(hd.to)}</div><div class="hdr-stack">${hd.stack.map((x) => html`<span class="${x.startsWith('802.1Q') ? 'h-vlan' : x.startsWith('MPLS') ? 'h-mpls' : x.startsWith('IP') ? 'h-ip' : ''}">${x}</span>`)}</div>`);
    }
    h.push(html`</div>`);
    return joindre(h);
  }


  return { stepsHtml, kpi, renderBudget, profilVerdict, renderProfile, profileChartSvg, renderNetworkPane };
  };
})(window);
