/* =====================================================================
 * MicroWave, BLR & VSAT Lab — pwa.js (site élève seulement)
 * Installation, fonctionnement hors ligne et mises à jour.
 * Ajouté au site par tools/pwa.js ; absent des paquets et de la version enseignant.
 * Règle : aucune mise à jour pendant un examen ou un TP.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const app = () => MBV.App || null;
  const lire = (k) => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };
  /** Examen en cours (dans n'importe quel onglet) ou TP ouvert : « examen », « tp » ou ''. */
  function occupe() {
    if (lire('mbv-examen-en-cours-v1') || (app() && app().examActive())) return 'examen';
    if (document.getElementById('lab-coach') && !document.getElementById('lab-coach').hidden) return 'tp';
    try {
      const s = JSON.parse(lire('mbv-session-v1') || 'null');
      if (s && s.labId) return 'tp';
    } catch (e) {
      /* session illisible : pas de TP */
    }
    return '';
  }
  function demander(type) {
    return new Promise((resolve) => {
      const sw = navigator.serviceWorker.controller;
      if (!sw) return resolve(null);
      const c = new MessageChannel();
      const t = setTimeout(() => resolve(null), 3000);
      c.port1.onmessage = (e) => {
        clearTimeout(t);
        resolve(e.data);
      };
      sw.postMessage({ type }, [c.port2]);
    });
  }

  /* --- Barre d'état --- */
  const bouton = (id, texte, titre, action) => {
    let b = document.getElementById(id);
    if (!b) {
      b = document.createElement('a');
      b.id = id;
      b.href = '#';
      b.className = 'st-logout';
      b.addEventListener('click', (e) => {
        e.preventDefault();
        action();
      });
      const ref = document.getElementById('st-edition');
      ref.parentNode.insertBefore(b, ref.nextSibling);
    }
    b.textContent = texte;
    b.title = titre;
    b.hidden = false;
    return b;
  };
  const cacher = (id) => {
    const b = document.getElementById(id);
    if (b) b.hidden = true;
  };

  /* --- Mises à jour --- */
  async function etat() {
    const r = await demander('etat');
    return r && r.prete && r.servie && r.prete !== r.servie;
  }
  async function appliquer() {
    // Vérification au dernier moment : un examen a pu commencer dans un autre onglet
    if (occupe() === 'examen') return false;
    const r = await demander('adopter');
    if (!r || r.servie !== r.prete) return false;
    if (app() && app().saveSession) app().saveSession();
    location.reload();
    return true;
  }
  async function surClic() {
    const o = occupe();
    if (o === 'examen') return;
    if (o === 'tp') return app().toast('La mise à jour sera proposée à la fin du TP.', 'info');
    if (root.confirm('Installer la nouvelle version maintenant ? La page sera rechargée ; votre réseau est conservé.')) await appliquer();
  }
  async function annoncer() {
    if (!(await etat()) || occupe() === 'examen') return cacher('st-maj');
    bouton('st-maj', '⟳ Nouvelle version', 'Une nouvelle version est prête. Elle ne s’installe jamais pendant un TP ou un examen.', surClic);
  }
  /** À l'ouverture : la nouvelle version prend la place de l'ancienne si rien n'est en cours. */
  async function aOuverture() {
    if (!(await etat())) return;
    let deja = null;
    try {
      deja = sessionStorage.getItem('mbv-maj');
      sessionStorage.setItem('mbv-maj', '1');
    } catch (e) {
      deja = '1'; // sans stockage : pas de rechargement automatique
    }
    if (!deja && !occupe()) await appliquer();
  }

  /* --- Installation --- */
  let invite = null;
  root.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    invite = e;
    if (occupe() === 'examen') return;
    bouton('st-installer', '⬇ Installer', 'Installer l’application sur ce poste : icône, fenêtre propre, fonctionnement hors ligne', async () => {
      if (!invite || occupe() === 'examen') return;
      invite.prompt();
      await invite.userChoice;
      invite = null;
      cacher('st-installer');
    });
  });
  root.addEventListener('appinstalled', () => cacher('st-installer'));

  async function demarrer() {
    let reg = null;
    try {
      reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    } catch (e) {
      return; // navigation privée, stockage refusé : l'application fonctionne en ligne
    }
    await aOuverture();
    await annoncer();
    navigator.serviceWorker.addEventListener('controllerchange', annoncer);
    const verifier = () => reg.update().catch(() => {}); // hors ligne : silencieux
    root.addEventListener('online', verifier);
    setInterval(verifier, 3600000);
    setInterval(annoncer, 15000);
  }
  MBV.Pwa = { occupe, etat, appliquer, annoncer };
  if (document.readyState === 'complete') demarrer();
  else root.addEventListener('load', demarrer);
})(window);
