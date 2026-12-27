/* =====================================================================
 * ui/interactions.js — interactions du canevas
 * MicroWave, BLR & VSAT Lab
 *
 * Souris, clavier, glisser-déposer depuis la boîte à outils, outils (sélection, liaison, règle), poignées des
 * pylônes, obstacles et immeubles, zoom et déplacement de la vue.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.interactions = function (ctx) {
  const { tard, S, $, $$, fmt, applyView, carteUi, CATALOG, changer, changerFormatCoord, clampPos, closeModals, decideMedium, differer, ensureDefaults, FLOOR_PX, GROUND_MIN_Y, HORIZON_Y, isEndpoint, isSite, kmPerPx, linkById, linkName, lockedMsg, log, M, majCoords, MAST_PX_PER_M, MEDIUM_LABEL, MOUNTABLE, nextIp, nodeById, num, OBST_PX_PER_M, openFlowDialog, ORBIT_Y, pushHistory, redo, regleClic, render, renderRegle, runPing, saveFile, scheduleRender, siteHeightM, siteOf, sizeOf, stat, svg, TEACHER, toast, TOWER_MAX_M, TOWER_MIN_M, U, undo, wrap } = ctx;
  const renderInspector = (...a) => tard.renderInspector(...a); // liaison tardive : ui/inspecteur.js
  const setBuildingFloors = (...a) => tard.setBuildingFloors(...a); // liaison tardive : ui/inspecteur.js
  const setTowerHeight = (...a) => tard.setTowerHeight(...a); // liaison tardive : ui/inspecteur.js
  /* ------------------------------------------------------------------
   * 6. INTERACTIONS
   * ------------------------------------------------------------------ */
  function toWorld(evt) {
    const r = svg.getBoundingClientRect();
    return { x: (evt.clientX - r.left - S.view.x) / S.view.k, y: (evt.clientY - r.top - S.view.y) / S.view.k };
  }
  function findSiteAt(p, excludeId) {
    let best = null;
    let bd = 40;
    for (const n of S.topo.nodes) {
      if (n.type !== 'tower' && n.type !== 'building') continue;
      if (n.id === excludeId) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }
  function mountOn(n, site) {
    n.props.siteId = site.id;
    const kids = S.topo.nodes.filter((x) => x.props && x.props.siteId === site.id && x.id !== n.id).length;
    const ang = U.deg2rad(-50 + kids * 48);
    n.x = site.x + 78 * Math.cos(ang);
    n.y = site.y + 78 * Math.sin(ang);
    if (n.y < GROUND_MIN_Y) n.y = GROUND_MIN_Y;
    const hs = siteHeightM(site);
    if (n.props.heightM !== undefined || ['antenna', 'fullOutdoor', 'blrBts', 'blrCpe'].includes(n.type)) {
      n.props.heightM = site.type === 'tower' ? Math.max(5, hs - 2) : hs + 3;
    }
    toast(`« ${n.name} » fixé sur « ${site.name} » (hauteur ${fmt(n.props.heightM || hs, 0)} m).`, 'ok');
  }

  /** Variantes de la boîte à outils : « obstacle:forest » → obstacle de nature forêt. */
  const PALETTE_VARIANTS = {
    'obstacle:hill': { label: 'Relief / Colline', props: { kind: 'hill' } },
    'obstacle:forest': { label: 'Arbres / Forêt', props: { kind: 'forest', heightM: 18, widthKm: 1.5 } },
    'obstacle:building': { label: 'Bâtiment haut', props: { kind: 'building', heightM: 45, widthKm: 0.3 } },
  };
  const paletteLabel = (t) => (PALETTE_VARIANTS[t] ? PALETTE_VARIANTS[t].label : CATALOG[t] ? CATALOG[t].label : t);
  function addNode(paletteType, pos) {
    if (lockedMsg()) return;
    const variant = PALETTE_VARIANTS[paletteType];
    const type = String(paletteType).split(':')[0];
    if (!CATALOG[type]) return;
    pushHistory();
    const n = ensureDefaults({ id: U.uid('n'), type, name: '', x: pos.x, y: pos.y, props: variant ? Object.assign({}, variant.props) : {} });
    if (variant) {
      const base = variant.label.split(' / ').pop();
      let k = 1;
      while (S.topo.nodes.some((x) => x.name === `${base} ${k}`)) k++;
      n.name = `${base} ${k}`;
    }
    if (isEndpoint(n)) n.props.ip = nextIp();
    if (type === 'router' || type === 'mobileCore') n.props.loopback = '10.255.0.' + (S.topo.nodes.filter((x) => x.type === 'router').length + 1);
    clampPos(n);
    S.topo.nodes.push(n);
    if (MOUNTABLE.includes(type)) {
      const site = findSiteAt(pos);
      if (site) mountOn(n, site);
    }
    if (type === 'satellite' || type === 'd2dSat') {
      const r = wrap.getBoundingClientRect();
      if (S.view.y + ORBIT_Y.GEO * S.view.k < 0 || S.view.y + ORBIT_Y.GEO * S.view.k > r.height) toast('Satellite placé sur son orbite (bande spatiale en haut du canevas).', 'info');
    }
    select({ kind: 'node', id: n.id });
    changer('structure');
  }

  function createLink(na, nb) {
    if (lockedMsg()) return;
    if (na.id === nb.id) return;
    if (S.topo.links.some((l) => (l.a === na.id && l.b === nb.id) || (l.a === nb.id && l.b === na.id))) {
      toast('Ces deux équipements sont déjà reliés.', 'warn');
      return;
    }
    const d = decideMedium(na, nb);
    if (d.error) {
      toast(d.error, 'error');
      log('Raccordement refusé : ' + d.error, 'warn');
      return;
    }
    pushHistory();
    const l = { id: U.uid('l'), a: na.id, b: nb.id, medium: d.medium, props: {} };
    if (d.medium === 'fh') l.props.protection = '1+0';
    S.topo.links.push(l);
    log(`Nouveau lien : ${MEDIUM_LABEL[d.medium]} ${na.name} ↔ ${nb.name}.`, 'info');
    select({ kind: 'link', id: l.id });
    changer('structure');
  }

  function deleteNode(id) {
    if (lockedMsg()) return;
    pushHistory();
    S.topo.nodes = S.topo.nodes.filter((n) => n.id !== id);
    S.topo.links = S.topo.links.filter((l) => l.a !== id && l.b !== id);
    S.topo.flows = S.topo.flows.filter((f) => f.src !== id && f.dst !== id);
    for (const n of S.topo.nodes) if (n.props.siteId === id) delete n.props.siteId;
    if (S.selection && S.selection.id === id) S.selection = null;
    changer('structure');
  }
  function deleteLink(id) {
    if (lockedMsg()) return;
    pushHistory();
    S.topo.links = S.topo.links.filter((l) => l.id !== id);
    if (S.selection && S.selection.id === id) S.selection = null;
    changer('structure');
  }
  function deleteSelection() {
    if (!S.selection) return;
    if (S.selection.kind === 'node') deleteNode(S.selection.id);
    else deleteLink(S.selection.id);
  }

  function select(sel) {
    S.selection = sel;
    S.budgetDir = 'ab';
  }

  function setTool(tool) {
    if (S.locked && ['link', 'delete', 'cut', 'flow'].includes(tool)) {
      lockedMsg();
      tool = 'select';
    }
    S.tool = tool;
    S.pending = null;
    if (tool !== 'regle') carteUi.regle = null;
    renderRegle();
    $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    svg.setAttribute('class', 'tool-' + tool);
    const hints = {
      link: 'Outil Lier : cliquez sur un premier équipement puis sur le second.',
      flow: 'Outil Flux : cliquez sur le terminal source puis sur le terminal destination.',
      ping: 'Outil Ping : cliquez sur le terminal source puis sur la destination.',
      cut: 'Outil Panne : cliquez sur un lien pour le couper/rétablir, ou sur un équipement pour simuler une panne.',
      delete: 'Outil Supprimer : cliquez sur un élément pour le supprimer.',
      regle: 'Outil Règle : cliquez sur un premier point puis sur le second (un site cliqué est accroché) : distance, azimut et profil rapide. Échap pour quitter.',
    };
    if (hints[tool]) toast(hints[tool], 'info');
    render();
  }

  function setMode(mode) {
    S.mode = mode;
    document.body.dataset.mode = mode;
    $$('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
      b.setAttribute('aria-checked', b.dataset.mode === mode ? 'true' : 'false');
    });
    const labels = { design: 'Conception RF/IP', weather: 'Météo & Propagation', diag: TEACHER ? 'Diagnostic / Pannes' : 'Dépannage' };
    $('#st-mode').textContent = 'Mode : ' + labels[mode];
    stat('mode_' + mode);
    if (mode !== 'diag' && S.tool === 'cut') setTool('select');
    if (mode === 'diag') log(TEACHER ? 'Mode Diagnostic : outil « Panne » (C), pannes cachées (🎲 barre d’outils, ou encadré « Pannes » de l’inspecteur), voyants et interventions dans l’inspecteur.' : 'Mode Dépannage : sélectionnez un équipement ou un câble pour voir ses voyants et les interventions possibles ; outil « Panne » (C).', 'info');
    if (mode === 'weather') log('Mode Météo & Propagation : réglez la pluie (curseur) ou lancez « Simuler un orage ».', 'info');
    render();
    renderInspector();
  }

  function setRain(v, opts = {}) {
    v = Math.round(U.clamp(num(v), 0, 100));
    S.topo.settings.rainMmH = v;
    $('#rain-slider').value = v;
    $('#rain-value').textContent = v + ' mm/h';
    const d = $('#rain-desc');
    let txt = 'Ciel clair';
    if (v > 0) txt = 'Bruine';
    if (v >= 5) txt = 'Pluie faible';
    if (v >= 15) txt = 'Pluie modérée';
    if (v >= 30) txt = 'Forte pluie';
    if (v >= 60) txt = 'Orage tropical';
    d.textContent = txt;
    d.className = 'rain-desc' + (v >= 60 ? ' storm' : v >= 30 ? ' heavy' : '');
    if (!opts.silent) differer('pluie', { keepInspector: true });
  }

  function toggleStorm() {
    const btn = $('#btn-storm');
    if (S.stormTimer) {
      clearInterval(S.stormTimer);
      S.stormTimer = null;
      btn.classList.remove('running');
      log('Simulation d’orage interrompue.', 'info');
      return;
    }
    btn.classList.add('running');
    log('⛈ Passage d’un orage tropical : 0 → 100 → 0 mm/h en 20 s.', 'info');
    let t = 0;
    S.stormTimer = setInterval(() => {
      t += 0.2;
      const v = t <= 10 ? t * 10 : Math.max(0, 200 - t * 10);
      setRain(v);
      if (t >= 20) {
        clearInterval(S.stormTimer);
        S.stormTimer = null;
        btn.classList.remove('running');
        log('Fin de l’orage.', 'ok');
      }
    }, 200);
  }

  function zoomAt(factor, cx, cy) {
    const k = U.clamp(S.view.k * factor, 0.15, 3);
    const f = k / S.view.k;
    S.view.x = cx - (cx - S.view.x) * f;
    S.view.y = cy - (cy - S.view.y) * f;
    S.view.k = k;
    S.flowPolylines.clear();
    applyView();
    stat('zoom');
  }
  function fitView(fromUser) {
    if (fromUser === true) stat('fit');
    const r = wrap.getBoundingClientRect();
    if (!S.topo.nodes.length) {
      S.view = { x: 40, y: 10, k: 1 };
      return applyView();
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of S.topo.nodes) {
      const ext = n.type === 'obstacle' ? Math.max(30, num(n.props.widthKm, 2) / 2 / kmPerPx()) : 60;
      x0 = Math.min(x0, n.x - ext);
      x1 = Math.max(x1, n.x + ext);
      y0 = Math.min(y0, n.y - (n.type === 'tower' ? Math.max(ext, sizeOf(n) / 2 + 20 + num(n.props.heightM, 40) * MAST_PX_PER_M) : ext));
      y1 = Math.max(y1, n.y + ext);
    }
    y0 = Math.min(y0, S.topo.nodes.some((n) => n.type === 'satellite' || n.type === 'd2dSat') ? 20 : HORIZON_Y - 40);
    const k = U.clamp(Math.min(r.width / (x1 - x0), r.height / (y1 - y0)), 0.15, 1.6);
    S.view.k = k;
    S.view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k;
    S.view.y = (r.height - (y1 - y0) * k) / 2 - y0 * k;
    applyView();
  }

  function initCanvasEvents() {
    let drag = null;
    const stc = $('#st-coords');
    stc.addEventListener('click', changerFormatCoord);
    stc.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        changerFormatCoord();
      }
    });
    svg.addEventListener('pointerdown', (e) => {
      const target = e.target.closest('[data-node],[data-link]');
      const w = toWorld(e);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (err) {
        /* événement synthétique sans pointeur actif */
      }
      if (S.tool === 'regle' && e.button === 0 && !S.armedType) {
        regleClic(w, target);
        return;
      }
      // Poignée de hauteur d'un pylône (outil Sélection)
      const handle = e.target.closest('[data-handle]');
      if (handle && e.button === 0 && S.tool === 'select') {
        const n = nodeById(handle.dataset.handle);
        if (n && !S.locked) {
          pushHistory();
          const hk = handle.dataset.hkind || 'tower';
          const h0 = hk === 'floors' ? num(n.props.floors, 8) : hk === 'width' ? num(n.props.widthKm, 2) : num(n.props.heightM, hk === 'obst' ? 60 : 40);
          drag = { kind: 'height', hk, node: n, sy: e.clientY, wx0: w.x, h0, moved: false };
          select({ kind: 'node', id: n.id });
          svg.classList.add('resizing');
          renderInspector();
          render();
          return;
        }
      }
      if (e.button === 1 || e.button === 2 || (!target && !S.armedType)) {
        if (!target && S.pending && e.button === 0) {
          S.pending = null;
          render();
        }
        if (!target && S.tool === 'select' && e.button === 0) {
          S.selection = null;
          S.selectedFlow = null;
          renderInspector();
          render();
        }
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y };
        svg.classList.add('panning');
        return;
      }
      if (!target && S.armedType) {
        addNode(S.armedType, w);
        disarm();
        return;
      }
      if (target.dataset.node) {
        const n = nodeById(target.dataset.node);
        handleNodeClick(n, e, w, (d) => (drag = d));
      } else if (target.dataset.link) {
        handleLinkClick(linkById(target.dataset.link));
      }
    });
    svg.addEventListener('pointermove', (e) => {
      const w = toWorld(e);
      carteUi.w = w;
      majCoords();
      if (S.tool === 'regle' && carteUi.regle && !carteUi.regle.fixe) {
        carteUi.regle.b = { x: w.x, y: w.y, site: null };
        renderRegle();
      }
      if (S.pending) {
        S.pointer = w;
        scheduleRender();
      }
      if (!drag) return;
      if (drag.kind === 'pan') {
        S.view.x = drag.vx + (e.clientX - drag.sx);
        S.view.y = drag.vy + (e.clientY - drag.sy);
        applyView();
      } else if (drag.kind === 'height') {
        const n = drag.node;
        let changed = false;
        if (drag.hk === 'width') {
          // Déplacement relatif depuis le clic : le disque a un rayon minimal (18 px), une position
          // absolue ferait sauter la largeur d'un obstacle étroit dès le premier mouvement.
          const dr = Math.abs(w.x - n.x) - Math.abs(drag.wx0 - n.x);
          const v = U.clamp(Math.round((drag.h0 + 2 * dr * kmPerPx()) * 20) / 20, 0.05, 20);
          if (v !== num(n.props.widthKm)) {
            n.props.widthKm = v;
            changed = true;
          }
        } else if (drag.hk === 'obst') {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * OBST_PX_PER_M)), 5, 400);
          if (v !== num(n.props.heightM)) {
            n.props.heightM = v;
            changed = true;
          }
        } else if (drag.hk === 'floors') {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * FLOOR_PX)), 0, 60);
          if (v !== num(n.props.floors)) {
            setBuildingFloors(n, v);
            changed = true;
          }
        } else {
          const v = U.clamp(Math.round(drag.h0 + (drag.sy - e.clientY) / (S.view.k * MAST_PX_PER_M)), TOWER_MIN_M, TOWER_MAX_M);
          if (v !== num(n.props.heightM)) {
            setTowerHeight(n, v);
            changed = true;
          }
        }
        if (changed) {
          drag.moved = true;
          differer('position', { keepInspector: true });
        }
      } else if (drag.kind === 'node') {
        const n = drag.node;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
        if (!drag.moved) {
          pushHistory();
          drag.moved = true;
        }
        const nx = w.x - drag.ox;
        const ny = w.y - drag.oy;
        const dx = nx - n.x;
        const dy = ny - n.y;
        n.x = nx;
        n.y = ny;
        clampPos(n);
        if (M.enCoordonnees(n)) {
          // Site en coordonnées réelles : le déplacer change ses coordonnées
          const g = M.geoDuPlan(n.x, n.y);
          n.props.lat = Math.round(g.lat * 1e6) / 1e6;
          n.props.lon = Math.round(g.lon * 1e6) / 1e6;
        }
        if (isSite(n)) {
          for (const c of S.topo.nodes) {
            if (c.props.siteId === n.id) {
              c.x += n.x - (nx - dx);
              c.y += n.y - (ny - dy);
            }
          }
        }
        S.flowPolylines.clear();
        differer('position', { keepInspector: true });
      }
    });
    const end = (e) => {
      if (drag && drag.kind === 'height') {
        if (drag.moved) {
          const p = drag.node.props;
          const msg = { width: `largeur ${fmt(drag.h0, 2)} → ${fmt(num(p.widthKm), 2)} km`, obst: `hauteur ${fmt(drag.h0, 0)} → ${fmt(num(p.heightM), 0)} m`, floors: `R+${drag.h0} → R+${num(p.floors)}`, tower: `hauteur ${fmt(drag.h0, 0)} m → ${fmt(num(p.heightM), 0)} m` }[drag.hk || 'tower'];
          log(`${(CATALOG[drag.node.type] || {}).label || 'Élément'} « ${drag.node.name} » : ${msg}.`, 'info');
          changer('reglage');
        } else S.history.pop(); // simple clic sur la poignée : rien à annuler
      }
      if (drag && drag.kind === 'node' && drag.moved) {
        const n = drag.node;
        if (MOUNTABLE.includes(n.type)) {
          const site = findSiteAt(n, null);
          const cur = siteOf(n);
          if (site && (!cur || cur.id !== site.id)) mountOn(n, site);
          else if (cur && Math.hypot(n.x - cur.x, n.y - cur.y) > 130) {
            delete n.props.siteId;
            toast(`« ${n.name} » détaché de « ${cur.name} ».`, 'info');
          }
        }
        changer('position');
      }
      drag = null;
      svg.classList.remove('panning');
      svg.classList.remove('resizing');
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* déjà relâché */
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false }
    );
    // Glisser-déposer depuis la palette
    svg.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      svg.classList.add('drop-target');
    });
    svg.addEventListener('dragleave', () => svg.classList.remove('drop-target'));
    svg.addEventListener('drop', (e) => {
      e.preventDefault();
      svg.classList.remove('drop-target');
      const type = e.dataTransfer.getData('text/plain');
      if (CATALOG[String(type).split(':')[0]]) addNode(type, toWorld(e));
    });
    window.addEventListener('resize', () => applyView());
  }
  function anchorFromWorld(w) {
    return { x: w.x * kmPerPx(), y: (w.y - HORIZON_Y) * kmPerPx() };
  }

  function handleNodeClick(n, e, w, setDrag) {
    switch (S.tool) {
      case 'select':
        select({ kind: 'node', id: n.id });
        renderInspector();
        render();
        if (!S.locked) setDrag({ kind: 'node', node: n, ox: w.x - n.x, oy: w.y - n.y, sx: e.clientX, sy: e.clientY, moved: false });
        break;
      case 'link':
        if (!S.pending) {
          S.pending = n;
          render();
        } else {
          const a = S.pending;
          S.pending = null;
          createLink(a, n);
          render();
        }
        break;
      case 'flow':
      case 'ping':
        if (!isEndpoint(n)) {
          toast('Choisissez un terminal : BTS/gNodeB, site rural, agence, PC, serveur ou Internet.', 'warn');
          return;
        }
        if (!S.pending) {
          S.pending = n;
          render();
        } else {
          const a = S.pending;
          S.pending = null;
          if (a.id === n.id) return render();
          if (S.tool === 'flow') openFlowDialog(a, n);
          else runPing(a, n);
          render();
        }
        break;
      case 'cut':
        pushHistory();
        n.props.failed = !n.props.failed;
        log(n.props.failed ? `⚠ Panne simulée sur « ${n.name} ».` : `✔ « ${n.name} » réparé.`, n.props.failed ? 'warn' : 'ok');
        changer('pannes');
        break;
      case 'delete':
        deleteNode(n.id);
        break;
      default:
        break;
    }
  }
  function handleLinkClick(l) {
    if (!l) return;
    switch (S.tool) {
      case 'cut':
        pushHistory();
        l.props.cut = !l.props.cut;
        log(l.props.cut ? `✂ Lien « ${linkName(l)} » coupé.` : `✔ Lien « ${linkName(l)} » rétabli.`, l.props.cut ? 'warn' : 'ok');
        changer('pannes');
        break;
      case 'delete':
        deleteLink(l.id);
        break;
      default:
        select({ kind: 'link', id: l.id });
        renderInspector();
        render();
        break;
    }
  }

  function initPalette() {
    $$('.pal-item').forEach((it) => {
      it.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', it.dataset.type);
        e.dataTransfer.effectAllowed = 'copy';
      });
      it.addEventListener('click', () => {
        if (S.armedType === it.dataset.type) return disarm();
        disarm();
        S.armedType = it.dataset.type;
        it.classList.add('armed');
        toast(`Cliquez sur le canevas pour placer : ${paletteLabel(it.dataset.type)}.`, 'info');
      });
    });
    $('#palette-search').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$('.pal-item').forEach((it) => it.classList.toggle('hidden', q && !it.textContent.toLowerCase().includes(q)));
      $$('.pal-group').forEach((g) => {
        if (q) g.open = true;
      });
    });
  }
  function disarm() {
    S.armedType = null;
    $$('.pal-item.armed').forEach((x) => x.classList.remove('armed'));
  }

  function initKeyboard() {
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && S.examActive && MBV.Exam && MBV.Exam.active && MBV.Exam.active()) {
        e.preventDefault();
        MBV.Exam.submitAsk();
        return;
      }
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if ($$('.modal').some((m) => !m.hidden)) {
        if (e.key === 'Escape') closeModals();
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (ctrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return redo();
      }
      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        return saveFile();
      }
      if (ctrl) return;
      switch (e.key) {
        case 'v':
        case 'V':
          setTool('select');
          break;
        case 'l':
        case 'L':
          setTool('link');
          break;
        case 'f':
        case 'F':
          setTool('flow');
          break;
        case 'p':
        case 'P':
          setTool('ping');
          break;
        case 'r':
        case 'R':
          setTool('regle');
          break;
        case 'c':
        case 'C':
          if (S.mode === 'diag') setTool('cut');
          break;
        case 'Delete':
        case 'Backspace':
          deleteSelection();
          break;
        case 'Escape':
          S.pending = null;
          disarm();
          setTool('select');
          break;
        case '+':
        case '=':
          zoomCenter(1.2);
          break;
        case '-':
          zoomCenter(1 / 1.2);
          break;
        case '0':
          fitView(true);
          break;
        default:
          break;
      }
    });
  }
  function zoomCenter(f) {
    const r = wrap.getBoundingClientRect();
    zoomAt(f, r.width / 2, r.height / 2);
  }

  return { deleteNode, deleteLink, select, setTool, setMode, setRain, toggleStorm, fitView, initCanvasEvents, anchorFromWorld, initPalette, initKeyboard, zoomCenter };
  };
})(window);
