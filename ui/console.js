/* =====================================================================
 * ui/console.js — console, journal, flux et ping
 * MicroWave, BLR & VSAT Lab
 *
 * Journal des événements, messages, console de commandes, ping et traceroute sur le réseau simulé, onglets.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.console = function (ctx) {
  const { tard, S, $, $$, html, poser, esc, fmt, activateInspectorTab, changer, CLS_LABEL, computeAll, nodeById, nodeName, num, openDialog, pushHistory, RADIO_MEDIA, stat, TEACHER, U } = ctx;
  const appelerFaultBar = (...a) => tard.appelerFaultBar(...a); // liaison tardive : ui/depannage.js
  const evaluateLab = (...a) => tard.evaluateLab(...a); // liaison tardive : ui/activites.js
  const journalAdd = (...a) => tard.journalAdd(...a); // liaison tardive : ui/depannage.js
  const render = (...a) => tard.render(...a); // liaison tardive : ui/canevas.js
  const renderNetworkPane = (...a) => tard.renderNetworkPane(...a); // liaison tardive : ui/bilans.js
  /* ------------------------------------------------------------------
   * 8. CONSOLE, JOURNAL, FLUX, PING
   * ------------------------------------------------------------------ */
  function log(text, level = 'info') {
    const ul = $('#log-list');
    const li = document.createElement('li');
    const t = new Date();
    poser(li, html`<time>${t.toLocaleTimeString('fr-FR')}</time><span class="${level}">${(text)}</span>`);
    ul.appendChild(li);
    while (ul.children.length > 400) ul.removeChild(ul.firstChild);
    ul.parentElement.scrollTop = ul.parentElement.scrollHeight;
  }
  function toast(text, level = 'info') {
    const z = $('#toast-zone');
    const d = document.createElement('div');
    d.className = 'toast ' + level;
    d.textContent = text;
    z.appendChild(d);
    while (z.children.length > 4) z.removeChild(z.firstChild);
    setTimeout(() => d.classList.add('fade'), 3200);
    setTimeout(() => d.remove(), 3700);
  }
  function term(text, cls) {
    const pre = $('#terminal');
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.textContent = text + '\n';
    pre.appendChild(span);
    pre.parentElement.scrollTop = pre.parentElement.scrollHeight;
  }
  function showConsoleTab(name) {
    $$('.ctab').forEach((t) => t.classList.toggle('active', t.dataset.ctab === name));
    $$('.cpane').forEach((p) => p.classList.toggle('active', p.id === 'cpane-' + name));
    $('#console').classList.remove('collapsed');
  }
  function runPing(a, b) {
    // Calcul direct : premier calcul si le moteur n'existe pas encore (rien à redessiner)
    if (!S.engine) computeAll();
    showConsoleTab('term');
    const target = b.props.ip || b.name;
    term(`\nC:\\${a.name.replace(/\s+/g, '_')}> ping ${target}`, 't-cmd');
    const res = S.engine.ping(a.id, b.id, 4);
    res.lines.forEach((ln) => term(ln, !res.success && ln.startsWith('Diagnostic') ? 't-err' : ''));
    term(`\nC:\\${a.name.replace(/\s+/g, '_')}> tracert ${target}`, 't-cmd');
    const tr = S.engine.traceroute(a.id, b.id);
    tr.lines.forEach((ln) => term(ln));
    log(res.success ? `Ping ${a.name} → ${b.name} : succès (${fmt(res.rttMs, 0)} ms).` : `Ping ${a.name} → ${b.name} : échec — ${res.reason}`, res.success ? 'ok' : 'error');
    S.lastPing = { src: a.id, dst: b.id, success: res.success, rttMs: res.rttMs };
    journalAdd({ kind: 'ping', src: a.name, dst: b.name, success: res.success });
    evaluateLab();
  }

  function openFlowDialog(a, b, existing) {
    const f = existing || { name: `${a.name} → ${b.name}`, rateMbps: 10, cls: 'data' };
    openDialog(
      existing ? 'Modifier le flux' : 'Nouveau flux de trafic',
      `<div class="dialog-form">
        <p class="small-muted">De <b>${esc(a.name)}</b> (${esc(a.props.ip || '')}) vers <b>${esc(b.name)}</b> (${esc(b.props.ip || '')}).</p>
        <div class="field"><label>Nom</label><input type="text" id="fl-name" value="${esc(f.name)}"></div>
        <div class="field"><label>Débit demandé</label><div class="inline"><input type="number" id="fl-rate" min="0.01" max="100000" step="0.1" value="${f.rateMbps}"><span class="unit">Mbit/s</span></div></div>
        <div class="field"><label>Classe de service (QoS)</label><select id="fl-cls"><option value="voice">Voix (EF, priorité maximale)</option><option value="video">Vidéo (AF41)</option><option value="data">Données (Best Effort)</option></select></div>
      </div>`,
      [
        { label: 'Annuler', cls: 'btn-ghost' },
        {
          label: existing ? 'Enregistrer' : 'Créer le flux',
          cls: 'btn-accent',
          action: () => {
            pushHistory();
            const data = { name: $('#fl-name').value.trim() || f.name, rateMbps: Math.max(0.01, num($('#fl-rate').value, 10)), cls: $('#fl-cls').value };
            if (existing) Object.assign(existing, data);
            else S.topo.flows.push(Object.assign({ id: U.uid('f'), src: a.id, dst: b.id }, data));
            changer('structure');
            showConsoleTab('flows');
          },
        },
      ]
    );
    $('#fl-cls').value = f.cls;
  }

  function renderFlowsTable() {
    const host = $('#flows-table');
    const an = S.analysis;
    if (!S.topo.flows.length) {
      poser(host, html`<div class="flows-tbl-wrap small-muted">Aucun flux défini. Outil Flux (F) : cliquez un terminal source puis un terminal destination.</div>`);
      return;
    }
    const h = [html`<div class="flows-tbl-wrap"><table class="data-table"><thead><tr><th>Nom</th><th>Source → Destination</th><th>Classe</th><th>Demandé</th><th>Acheminé</th><th>RTT</th><th>État / cause</th><th></th></tr></thead><tbody>`];
    for (const f of S.topo.flows) {
      const r = an ? an.flows.find((x) => x.id === f.id) : null;
      h.push(html`<tr class="flow-row ${S.selectedFlow === f.id ? 'selected' : ''}" data-flow="${(f.id)}"><td>${(f.name)}</td><td>${(nodeName(f.src))} → ${(nodeName(f.dst))}</td><td>${CLS_LABEL[f.cls] || f.cls}</td><td class="num">${fmt(f.rateMbps, 1)}</td><td class="num">${r ? fmt(r.deliveredMbps, 1) : '—'}</td><td class="num">${r && r.path ? fmt(r.rttMs, 1) + ' ms' : '—'}</td><td>${r ? html`<span class="status-pill ${r.status}">${{ ok: 'OK', congested: 'Saturé', down: 'Échec', storm: 'Tempête' }[r.status]}</span> <span class="small-muted">${(r.reason || '')}</span>` : ''}</td><td style="white-space:nowrap"><button class="btn btn-xs" data-edit="${(f.id)}">Modifier</button> <button class="btn btn-xs btn-danger" data-del="${(f.id)}">✕</button></td></tr>`);
    }
    h.push(html`</tbody></table></div>`);
    poser(host, h);
    $$('[data-del]', host).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        pushHistory();
        S.topo.flows = S.topo.flows.filter((f) => f.id !== b.dataset.del);
        if (S.selectedFlow === b.dataset.del) S.selectedFlow = null;
        changer('structure');
      })
    );
    $$('[data-edit]', host).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const f = S.topo.flows.find((x) => x.id === b.dataset.edit);
        if (f) openFlowDialog(nodeById(f.src), nodeById(f.dst), f);
      })
    );
    $$('.flow-row', host).forEach((tr) =>
      tr.addEventListener('click', () => {
        S.selectedFlow = S.selectedFlow === tr.dataset.flow ? null : tr.dataset.flow;
        if (S.selectedFlow) stat('flowSelected');
        renderFlowsTable();
        renderNetworkPane();
        render();
        activateInspectorTab('network');
      })
    );
  }

  function updateStatusBar() {
    appelerFaultBar();
    const n = S.topo.nodes.length;
    const l = S.topo.links.length;
    $('#st-counts').textContent = `${n} équipement${n > 1 ? 's' : ''} · ${l} lien${l > 1 ? 's' : ''} · ${S.topo.flows.length} flux`;
    const radio = S.topo.links.filter((x) => RADIO_MEDIA.includes(x.medium));
    const idle = radio.filter((x) => x.state && x.state.standby).length;
    const down = radio.filter((x) => x.state && x.state.status === 'down' && !x.state.standby).length;
    const deg = radio.filter((x) => x.state && x.state.status === 'degraded').length;
    const fl = S.analysis ? S.analysis.flows : [];
    const flOk = fl.filter((f) => f.status === 'ok').length;
    const h = $('#st-health');
    h.textContent = radio.length || fl.length ? `Radio : ${radio.length - down - deg - idle} OK / ${deg} dégradé(s) / ${down} coupé(s)${idle ? ` / ${idle} en veille` : ''} · Flux : ${flOk}/${fl.length} OK` : '';
    h.className = down || (fl.length && flOk < fl.length) ? 'error' : deg ? 'warn' : 'ok';
    $('#st-file').textContent = S.topo.settings.title;
    document.title = S.topo.settings.title + ' — MicroWave, BLR & VSAT Lab' + (TEACHER ? ' (enseignant)' : ' (apprenant)');
  }

  return { log, toast, term, showConsoleTab, runPing, openFlowDialog, renderFlowsTable, updateStatusBar };
  };
})(window);
