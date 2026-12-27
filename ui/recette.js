/* =====================================================================
 * ui/recette.js — recette réaliste
 * MicroWave, BLR & VSAT Lab
 *
 * Écarts de terrain reproductibles (graine), fiche de recette de l'onglet Bilan, saisie des mesures, rapport
 * imprimable ; colonne « Réel » et réglages : enseignant seulement (entre marqueurs).
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.recette = function (ctx) {
  const { tard, enseignant, S, $, $$, esc, fmt, changer, journalAdd, log, num, pushHistory, RECETTE_TOL, recetteCfg, recetteOn, recetteRows, recetteTol, recetteVerdict, stat, toast } = ctx;
  const renderBudget = (...a) => tard.renderBudget(...a); // liaison tardive : ui/bilans.js
  function ensureRecette() {
    if (!S.topo.settings.recette) S.topo.settings.recette = { actif: false, seed: Math.floor(Math.random() * 1e9), tol: RECETTE_TOL, mesures: {} };
    const rc = S.topo.settings.recette;
    rc.mesures = rc.mesures || {};
    return rc;
  }
  const parseDb = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim().replace(/\s/g, '').replace(',', '.').replace('−', '-');
    return t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : NaN;
  };
  /** Colonne « Réel », réglages et tirages de la recette (enseignant) : ui/enseignant/recette.js ; null dans les paquets élève et examen. */
  const recetteEns = enseignant('recette', { $, fmt, changer, ensureRecette, log, num, pushHistory, RECETTE_TOL, recetteCfg, recetteRows, renderBudget });
  /** Fiche de recette (onglet Bilan de liaison, sans sélection). */
  function recetteFicheHtml() {
    const rows = recetteRows();
    const tol = recetteTol();
    let h = `<div class="section recette"><div class="section-title">Fiche de recette</div>`;
    if (!rows.length) return h + '<p class="small-muted">Aucune liaison radio à réceptionner.</p></div>';
    h += recetteOn()
      ? `<p class="small-muted">Mode <b>recette réaliste</b> : comme sur le terrain, chaque liaison réelle s’écarte un peu du calcul (tolérances des émetteurs, gains réels des antennes, connecteurs, propagation). Sélectionnez chaque liaison, relevez la valeur <b>mesurée</b> sur l’équipement de réception (onglet Bilan de liaison), saisissez-la ci-dessous puis concluez. Écart toléré : ± ${fmt(tol, 1)} dB.</p>`
      : `<p class="small-muted">Saisissez la valeur relevée sur l’équipement de réception (onglet Bilan de liaison de chaque liaison) : l’écart avec le calcul et la conclusion s’affichent. Écart toléré : ± ${fmt(tol, 1)} dB.</p>`;
    let teacherCol = '';
    if (recetteEns) teacherCol = recetteEns.colonneTitre;
    h += `<table class="data-table recette-table"><thead><tr><th>Liaison · grandeur</th><th>Calcul</th><th>Mesure</th><th>Écart</th>${teacherCol}</tr></thead><tbody>`;
    rows.forEach((r) => {
      const v = recetteVerdict(r, tol);
      let realTd = '';
      if (recetteEns) realTd = recetteEns.cellule(r);
      h += `<tr><td>${esc(r.link)}<br><small>${esc(r.what)}</small></td><td class="num">${r.calc === null ? '—' : fmt(r.calc, 1) + ' ' + r.unit}</td><td><input type="text" inputmode="decimal" class="rec-in" data-recette="${esc(r.key)}" value="${r.mesure === null ? '' : fmt(r.mesure, 1)}" placeholder="—" aria-label="Mesure ${esc(r.what)}"></td><td class="num st-${v.code}">${v.ecart === null ? '' : (v.ecart > 0 ? '+' : '') + fmt(v.ecart, 1) + ' dB'}<br><small>${esc(v.txt)}</small></td>${realTd}</tr>`;
    });
    h += '</tbody></table>';
    if (recetteEns) h += recetteEns.reglagesHtml(tol);
    h += `<div class="btn-row"><button class="btn btn-xs" id="rec-rapport" title="Rapport de recette imprimable">🖨 Rapport de recette</button></div></div>`;
    return h;
  }
  function bindRecetteFiche(host) {
    $$('[data-recette]', host).forEach((inp) =>
      inp.addEventListener('change', () => {
        const v = parseDb(inp.value);
        if (Number.isNaN(v)) {
          toast('Valeur non reconnue : saisissez un nombre (ex. −42,5).', 'warn');
          return;
        }
        const rc = ensureRecette();
        if (v === null) delete rc.mesures[inp.dataset.recette];
        else rc.mesures[inp.dataset.recette] = Math.round(v * 10) / 10;
        if (S.locked || S.mode === 'diag') journalAdd({ kind: 'recette', target: inp.dataset.recette, value: v });
        stat('recetteSaisie');
        renderBudget(null);
      })
    );
    const b = (id, fn) => {
      const el = $(id, host);
      if (el) el.addEventListener('click', fn);
    };
    b('#rec-rapport', openRecetteRapport);
    if (recetteEns) recetteEns.brancher(host, b);
  }
  /** Rapport de recette : document HTML imprimable (nouvelle fenêtre). */
  function recetteRapportHtml(technicien) {
    const rows = recetteRows();
    const tol = recetteTol();
    const vs = rows.map((r) => recetteVerdict(r, tol));
    const done = vs.filter((v) => v.code !== 'nc').length;
    const ko = vs.filter((v) => v.code === 'los' || v.code === 'weak').length;
    const concl = !rows.length ? 'Aucune liaison radio.' : done < rows.length ? `Recette incomplète : ${rows.length - done} mesure(s) manquante(s).` : ko ? `Recette NON CONFORME : ${ko} écart(s) hors tolérance à traiter avant la réception des travaux.` : 'Recette CONFORME : toutes les mesures sont dans la tolérance.';
    const title = S.topo.settings.title || 'Réseau';
    const body = `<h1>Rapport de recette radio</h1>
      <p class="small">Réseau : <b>${esc(title)}</b> · ${esc(new Date().toLocaleString('fr-FR'))} · Technicien : ${technicien ? esc(technicien) : '..............................'}${recetteOn() ? ' · mesures sur le réseau réel (recette réaliste)' : ''}</p>
      <p class="small">Méthode : chaque valeur mesurée sur l’équipement de réception (RSL lu sur l’IDU / l’AGC de l’ODU, Es/N0 lu sur le modem satellite), par ciel clair, est comparée au calcul du bilan de liaison. Écart toléré : ± ${fmt(tol, 1)} dB.</p>
      <table><tr><th>Liaison</th><th>Grandeur</th><th class="num">Calcul</th><th class="num">Mesure</th><th class="num">Écart</th><th>Conclusion</th></tr>
      ${rows.map((r, i) => `<tr><td>${esc(r.link)}</td><td>${esc(r.what)}</td><td class="num">${r.calc === null ? '—' : fmt(r.calc, 1) + ' ' + r.unit}</td><td class="num">${r.mesure === null ? '' : fmt(r.mesure, 1) + ' ' + r.unit}</td><td class="num">${vs[i].ecart === null ? '' : (vs[i].ecart > 0 ? '+' : '') + fmt(vs[i].ecart, 1) + ' dB'}</td><td class="st-${vs[i].code}">${esc(vs[i].code === 'nc' ? '' : vs[i].txt)}</td></tr>`).join('')}</table>
      <p class="concl"><b>${esc(concl)}</b></p>
      <p class="visas">Visa du technicien : ........................ Visa du responsable de la recette : ........................ Date : ............</p>`;
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport de recette — ${esc(title)}</title><style>
      @page { size: A4; margin: 14mm 12mm; } body { font: 12px/1.45 system-ui, "Segoe UI", sans-serif; color: #111; max-width: 190mm; margin: 0 auto; padding: 10mm 0; background: #fff; }
      h1 { font-size: 20px; color: #0e7490; border-bottom: 2px solid #0e7490; padding-bottom: 4px; } table { border-collapse: collapse; width: 100%; margin: 8px 0; }
      td, th { border: 1px solid #c4ccd6; padding: 4px 6px; text-align: left; vertical-align: top; } th { background: #eef4f8; } .num { text-align: right; white-space: nowrap; }
      .small { font-size: 11px; color: #374151; } .st-ok { color: #15803d; } .st-weak { color: #b45309; } .st-los { color: #b91c1c; } .concl { font-size: 13px; margin-top: 10px; } .visas { margin-top: 12mm; }
      </style></head><body>${body}<p class="small">MicroWave, BLR &amp; VSAT Lab</p></body></html>`;
  }
  function openRecetteRapport() {
    let who = '';
    try {
      who = localStorage.getItem('mbv-auteur') || '';
    } catch (e) {
      /* stockage indisponible */
    }
    const html = recetteRapportHtml(S.examActive ? '' : who);
    const w = window.open('', '_blank');
    if (!w) return toast('Fenêtre bloquée par le navigateur : autorisez les fenêtres surgissantes.', 'error');
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
    if (S.locked || S.mode === 'diag') journalAdd({ kind: 'recette', target: 'rapport' });
    stat('recetteRapport');
  }

  return { ensureRecette, recetteFicheHtml, bindRecetteFiche, recetteRapportHtml };
  };
})(window);
