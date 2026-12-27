/* =====================================================================
 * ui/documentation.js — documentation et formation réservée
 * MicroWave, BLR & VSAT Lab
 *
 * Fenêtre de la documentation (docs.js, cours de labs.js) ; formation réservée : contenu chiffré (AES-GCM,
 * clé PBKDF2), déchiffré dans le navigateur.
 * Module de l’interface (refonte, étape 4) : app.js l’appelle et lui passe ce qu’il emploie (ctx) ;
 * contrôle : node tools/ui-dependances.js. Code déplacé de app.js sans réécriture (même indentation).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Ui = MBV.Ui || {};
  MBV.Ui.documentation = function (ctx) {
  const { $, $$, html, brut, poser, log, openModal, stat } = ctx;
  const docState = { chap: null, q: '' };
  function docChapters() {
    if (MBV.Docs && Array.isArray(MBV.Docs.chapters)) return MBV.Docs.chapters;
    return MBV.Course && Array.isArray(MBV.Course.chapters) ? MBV.Course.chapters : [];
  }
  const docText = (c) => [c.title, c.intro || ''].concat((c.sections || []).map((s) => s.title + ' ' + s.html)).join(' ').replace(/<[^>]+>/g, ' ');
  const docNorm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  /** Ouvre la documentation sur un chapitre (et éventuellement une section). */
  function openDocs(chapterId, sectionId) {
    const chapters = docChapters();
    const nav = $('#docs-toc');
    const content = $('#docs-content');
    if (!chapters.length) {
      poser(nav, '');
      poser(content, html`<p>La documentation n’est pas chargée (fichiers <code>labs.js</code> / <code>docs.js</code> absents).</p>`);
      openModal('modal-docs');
      return;
    }
    const cur = chapters.find((c) => c.id === chapterId) || chapters.find((c) => c.id === docState.chap) || chapters[0];
    docState.chap = cur.id;
    renderDocsNav();
    poser(content, html`<div class="small-muted doc-group">${cur.group || ''}</div><h2>${cur.title}</h2>${brut(cur.intro || '')}${(cur.sections || []).map((s) => html`<section id="doc-${s.id}"><h3>${s.title}</h3>${brut(s.html)}</section>`)}`);
    content.scrollTop = 0;
    $$('a[data-doc]', content).forEach((x) =>
      x.addEventListener('click', (e) => {
        e.preventDefault();
        openDocs(x.dataset.doc, x.dataset.sec);
      })
    );
    const unlock = $('form[data-formation-unlock]', content);
    if (unlock) bindFormationUnlock(unlock);
    openModal('modal-docs');
    if (sectionId) {
      const t = document.getElementById('doc-' + sectionId);
      if (t) t.scrollIntoView({ block: 'start' });
    }
    stat('doc_' + cur.id);
  }
  /* --- Formation réservée : contenu chiffré (AES-GCM, clé PBKDF2), déchiffré dans le navigateur --- */
  const FORM_STORE = 'mbv-formation-cle';
  const b64u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function formationOpen(key) {
    const enc = MBV.FormationEnc;
    const [iv, ct] = enc.blob.split('.');
    const src = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u8(iv) }, key, b64u8(ct)));
    new Function(src)(); // le module source définit MBV.Formation
    if (!MBV.Formation) throw new Error('formation illisible');
    MBV.Docs.rebuild();
  }
  async function formationKey(password) {
    const enc = MBV.FormationEnc;
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64u8(enc.salt), iterations: enc.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  function forgetFormationKey() {
    try {
      sessionStorage.setItem(FORM_STORE, '');
    } catch (x) {
      /* stockage indisponible */
    }
  }
  function bindFormationUnlock(form) {
    const err = form.querySelector('.f-unlock-err');
    const btn = form.querySelector('button');
    if (!window.crypto || !crypto.subtle) {
      err.textContent = 'Navigateur trop ancien : utilisez une version récente de Chrome, Edge ou Firefox.';
      btn.disabled = true;
      return;
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      form.pending = tryUnlock(); // promesse exposée (tests)
    });
    async function tryUnlock() {
      btn.disabled = true;
      err.textContent = '';
      try {
        const key = await formationKey(form.querySelector('input[type=password]').value);
        await formationOpen(key);
        const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
        try {
          sessionStorage.setItem(FORM_STORE, JSON.stringify({ salt: MBV.FormationEnc.salt, key: btoa(String.fromCharCode(...raw)) }));
        } catch (x) {
          /* stockage indisponible : le mot de passe sera redemandé */
        }
        log('🔓 Formation déverrouillée pour cette session.', 'ok');
        stat('formationUnlock');
        openDocs('formation-programme');
      } catch (x) {
        btn.disabled = false;
        err.textContent = 'Mot de passe incorrect.';
      }
    }
  }
  /** Au démarrage : formation déjà déverrouillée dans cette session du navigateur ? */
  async function formationResume() {
    if (!MBV.FormationEnc || MBV.Formation || !window.crypto || !crypto.subtle) return;
    let o = null;
    try {
      o = JSON.parse(sessionStorage.getItem(FORM_STORE) || 'null');
    } catch (x) {
      return;
    }
    if (!o || o.salt !== MBV.FormationEnc.salt) return;
    try {
      await formationOpen(await crypto.subtle.importKey('raw', b64u8(o.key), 'AES-GCM', false, ['decrypt']));
    } catch (x) {
      forgetFormationKey();
    }
  }
  /** Sommaire par rubriques ; filtré par la recherche. */
  function renderDocsNav() {
    const chapters = docChapters();
    const nav = $('#docs-toc');
    const q = docNorm(docState.q.trim());
    const list = q ? chapters.filter((c) => docNorm(docText(c)).includes(q)) : chapters;
    const groups = [];
    for (const c of list) {
      const g = c.group || 'Documentation';
      let e = groups.find((x) => x.g === g);
      if (!e) groups.push((e = { g, items: [] }));
      e.items.push(c);
    }
    poser(nav, groups.length
      ? groups
          .map(
            (e) =>
              html`<div class="nav-group">${e.g}</div>${e.items
                .map((c) => {
                  const active = c.id === docState.chap;
                  const secs = (c.sections || []).filter((s) => !q || docNorm(s.title + ' ' + s.html.replace(/<[^>]+>/g, ' ')).includes(q));
                  return html`<button class="nav-item ${active ? 'active' : ''}" data-chap="${(c.id)}">${(c.title)}</button>${active || q ? secs.map((s) => html`<button class="nav-item nav-sub" data-chap="${(c.id)}" data-sec="${(s.id)}">${(s.title)}</button>`) : ''}`;
                })}`
          )
          
      : html`<p class="small-muted">Aucun résultat.</p>`);
    $$('[data-chap]', nav).forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.sec && b.dataset.chap === docState.chap) {
          const t = document.getElementById('doc-' + b.dataset.sec);
          if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else openDocs(b.dataset.chap, b.dataset.sec);
      })
    );
  }

  return { docState, openDocs, formationResume, renderDocsNav };
  };
})(window);
