/* =====================================================================
 * MicroWave, BLR & VSAT Lab — sw.js (site élève seulement)
 * Généré à partir de tools/pwa/sw.js : VERSION et FICHIERS sont remplis à la construction.
 *
 * - Chaque version du site est gardée entière dans son propre cache : jamais
 *   de mélange entre deux versions. Un fichier dont l'empreinte est fausse
 *   (publication en cours) fait échouer l'installation, reprise plus tard.
 * - La version servie est celle du « pointeur ». Elle ne change que sur demande
 *   de la page (pwa.js), jamais pendant un examen ou un TP.
 * - Seuls les fichiers listés sont servis : le dossier enseignant/ n'est ni
 *   intercepté ni mis en cache.
 * ===================================================================== */
'use strict';
const VERSION = 'a2606722b3e2';
const FICHIERS = {
 "app.js": "85800921043887932140935ee40e9d552f6c53397ba364c4958c00e57f7bb089",
 "carte.js": "0000698dc0fa94545f1e2c64a59a3082a64191a6035af86a35a068665b310b11",
 "cartes-uit.js": "3c36fbdb163818cf305e5bd0e684d33a83f5dcdb5089bf19022e4ff54af29839",
 "catalogue.js": "529f7531ccaa95bf1315b6386b075d5336d98ce02cd4a1d817057b45364552bc",
 "d2d_physics.js": "02d36df7d883fa35e7fec015e07442254ae763f32f324985c09ad7ef149bcc1a",
 "docs.js": "d0f2d2da4ca3bcfd897fad91486503039c9e065dd3e42c136ca9b35f93e057b5",
 "docs/captures/activites-tp.png": "88a0048853c0d73f75fab16df5474eeb57dfc581148db4a3606d7b4812629c91",
 "docs/captures/anneau-flux.png": "29f8581dc565daceb2d76a891a515235bc62dc28b6cc89158ac0df4610ea1612",
 "docs/captures/barre-superieure.png": "2b8b5e43fcd14bad8abea370dc40e837f6b2e9e2a3ce872dbfd9d1087752d4ef",
 "docs/captures/bilan-fh.png": "ef4c70154a379ee6a77e6c0ac699b99c95bc69f91cbb119df01afda01422c253",
 "docs/captures/blr-vlan.png": "cff0ddb6ed0f944ed2608a41bc54f34bf52db439cbcf2558e2bb566dce040eff",
 "docs/captures/boite-a-outils.png": "b4762c27e4aea9b5b3678ecd0038aa8af4fae2fdaa3d28eeb8ac3e91c21de25d",
 "docs/captures/depannage-interventions.png": "e19eb85daf3d6fab3aa6abfa13633c66a6877f654ba9f21db193101ea45ce22f",
 "docs/captures/documentation.png": "31cf28a36a20b29dfade324aaa14d991ec0ba05cfea8e950f719f95acc7f4bd5",
 "docs/captures/fiche-recette.png": "6cfbcfaf38d141af5414bd21d92ac4d2c12c40f73340eb97198444116f05e0cd",
 "docs/captures/inspecteur-parametres.png": "962dc2bdd4de234f02fb68d68e73ded4c0d901ff3b7db9b9b9d5d5c9d718b965",
 "docs/captures/interface.png": "a71bec0efb1c2711ec460ad2d9e214343c6cce4ad62cc65eb8bd7a8c7fa4c8bc",
 "docs/captures/leo-defilant.png": "f9abd3fe49348c8ed48d69f62dfa4692025335efc7094f6e499b79f3d751a98f",
 "docs/captures/pluie-acm.png": "72025dd63924e91e38d0266b8a61137e707ee706506b97a3f83c1fdc6d35f3f1",
 "docs/captures/profil-fresnel.png": "7c1dab982a105dfee18a686a8cf235535214baf63751d5115667401b7e0c31ed",
 "docs/captures/tp1-faisceau.png": "0135e8655a99764d0200e23ad81fa6bcbfa0f6f41b9aee98afe7fbc830b18fcd",
 "docs/captures/vsat-pointage.png": "229722655292be3024ae81f93077ff6f04eee391ad93ff82fa4577b83d77196d",
 "edition.js": "190058c40360d3f0cf4cab4571720ab0d61e5682489fccdaffec946cbb7af816",
 "etat.js": "96a072ddb913d50e5b326ba6b7d749d6141b1b5179e2a73daffb15b3a6776c75",
 "exam.js": "acc62a43d1c807d53595cdcc09b4184b6d896082c9afb9e1cb75fc97a84a7a67",
 "exercices-imprimables.html": "7a09730b2d2e00d8eb2498a5ec3e0f7b718cb30f905c9125251358f3206d1f5a",
 "exercises.js": "8ed5f698b07ee9ae5010a835135b9e087dc190823f84fa7f4b3f94032dc5dd9b",
 "html.js": "e66249226b1310e0e2c0368f63e9a4396939e05724e4bce1281ed3be83b91c67",
 "icone-192.png": "e41d1cb166afc7724410ae4405e0edc0e84aed53a3eb2c2e5025757296bbc62c",
 "icone-512.png": "68598855e5d1bdc64f32f0c3db02e4cce9e3eabaa10818166ae92060f363a492",
 "icone-apple-180.png": "c440fb582869b7076b286c01b419381365f9f43ad984160b39044055bb442817",
 "icone-masque-512.png": "f0f32c5de511d66e85914844e3a2c8819baa29fef4c60c0d2f0b955d173ed8a3",
 "index.html": "735b716e536a496f469df836419771235e184f6dac31e70c38e42098d8705006",
 "ip_network.js": "4e1bc9e253d11f46152fae9518d410727e9c7fbb20699d7237870c45fa88d668",
 "kml.js": "8788f98fba4ef25da7b8d2165a9844af9711a00b70a471e64a6f6ea0013ad7be",
 "labs.js": "6b95a2dd5888bc6f7c07cacd6e604effd6b0cf77cf2cc469bfb94450d942cc41",
 "manifest.webmanifest": "0161c5001c3577b18abfd245ba6ed9bc1ae40e04bfb4d99c1ddb0d618fd77bd6",
 "mesures.js": "514c69963140b9b4fede29c4edd3417b2d9392f7a1d04902f188c0f4b2266b14",
 "mimo.js": "228cb45f29460c9a7ef7d05bbe61988ca563f46dc964c680bc525c95db4ebcf1",
 "moteur.js": "222849f88908a35490971b5ee7c7fa8c8b3ef6712b776132c16a295b4caadc46",
 "pannes.js": "1e4b1d2e27df92a9ef028fe61fafb29eb31967abb0d40b08c5737c8f8c348a36",
 "projet.js": "a8d9c79a6e82850920f0c27d8046b4d64523e36b6de9d344eb152915091b7875",
 "pwa.js": "d3385b263b8d9dab45e5736232089e531454bb99d020daac64045f253f4138ef",
 "radio_physics.js": "95484a6cbe50b22b857583718be8ee49d02eb5ad30e80069d3b43cf2c96deb6f",
 "sat_physics.js": "e5bb6da1c77584d579bc43f7ce953520eb8ff176b9315a92a2798f984575ad6d",
 "style.css": "1bc3fe22bcea2563197b3deb0698bc23da97dabaeef27cdd74515746aeeb3ee1",
 "terrain.js": "56ef253f5904dd546e752da05389f9ecb5074389549ad0c437f3e144693a4833",
 "tp-complementaires-imprimables.html": "d1103ccfdb448c452b4fa7b1e5a5abb7d6cb7cb81f48f5abfd3a1f51213b28e3",
 "tutorials.js": "0f40b46298f8e8c2651d0b0d778cdcaf4322455f8405765368de189b41e29638",
 "tutoriels-imprimables.html": "d3a35e4af2bce2f964de22ea20a33f99b4843ec5b8bedd23906cde1f231fff89",
 "ui/activites.js": "5b8d627f8c966a29a3b55c37fc58f953a9d04d5630348f5ac974d46175c50011",
 "ui/altitudes.js": "f147e2d5bc3cda968617ce3d1dad1c6bdc05bd7e0895a5883bed78f748f0f839",
 "ui/bilans.js": "4448e3cdc92c8d12fa7b575b7ff71630466854d151e97636033265a59530c07f",
 "ui/canevas.js": "2b382611e39853ec3e57449944dc1344f7a8ab7fdb75656901606a5f6f5d24a6",
 "ui/carte.js": "c98b4497b86db4626ed059658a828a8b209dedd589033c604f12a6d0fb485536",
 "ui/cartes-uit.js": "043f13bbcf25f638b5ac0197c676ca5a8e318bcde81b919f4f75fa206e954dfd",
 "ui/catalogues.js": "9d62a3c23546811e5e521ef75af6bcd0d09bd7b88e7a68a9125e0429e3b07a65",
 "ui/champs.js": "ec03246a054323240096b0415e9eaaa7a641144685d1baf3634677e2318d82d5",
 "ui/console.js": "9cd365b08370c4e4bc06bad9750fb7541561b17e339f382bdf9cd2c847b8ffb9",
 "ui/depannage.js": "6f0480c499a131b70cdc11170238150643ff37979be528e0cb8a98950600f89e",
 "ui/documentation.js": "036472885fe4f8f24779f16f33e00eb160a8fca8c10f2d65cd1c26b35c9ebc9c",
 "ui/exports.js": "4322e88d6637686dd2a714dd30bdea8b2320eecc1166f1535f976c3971fc0199",
 "ui/fond.js": "8e729a8b9e66bf4e1ff9a080e47cdb312803ec5136f3bc2ffb0799c724ed5c8b",
 "ui/google-earth.js": "ed29e789d87f95bd86d9b3450c52e74121b4d8d054661bdcfa10603392ef598a",
 "ui/inspecteur.js": "438df9bdfd1fe53ce1ae7ad0a10b1ebab55d5dec88ae1c15873c3c94f2b52718",
 "ui/interactions.js": "9d1400bc40e84f213a4d40b3206e2d91871c6dd760f6de8041493abe075e1e3a",
 "ui/mesures.js": "6ba8ff18d304eec9114f75c9296094ed04a1c0fe8cac909a9914813cb6945cf8",
 "ui/mimo.js": "bda472eaf878be73ea7e12c0566e04b7d80a983adf24b4c2434b0e01fe187f7a",
 "ui/recette.js": "0308219cbdab22d3a7921607c1c70b1d074053a0d7c94ef72dbc9dcf45fef8b8",
 "ui/revisions.js": "0f1a729933e78176d5e28857a500e7ec19090788302c23a7ea74fc1aaa53978f",
 "ui/session.js": "5baa11eb90254e82a4ae1e28b4879715f175b70639ee5e7b398dd174594b59f6",
 "ui/sites.js": "885b2ae2d54c1bef8f9a655162dec0b0242f3c474bb31978a6913d00099287b3",
 "ui/verifier.js": "9ecc67adc3ab75d5517f35f913831e4f55d94a072b2153b21cf8e9ceb1f63153",
 "ui/vue3d.js": "ded860d13383bb73a13ae13b4176d342558be86dc93bfd8804a213791ec05fef",
 "vue3d.js": "2b4c5c47b315c589c04de2137a9ac5328dce202111b363e5f23f6493153ed9a4"
};
const PREFIXE = 'mbv-eleve-';
const CACHE = PREFIXE + VERSION;
const ETAT = PREFIXE + 'etat';
const BASE = new URL('./', self.location).href;
const CLE = BASE + '__pointeur';

async function lirePointeur() {
  const r = await (await caches.open(ETAT)).match(CLE);
  return r ? r.text() : null;
}
async function ecrirePointeur(v) {
  await (await caches.open(ETAT)).put(CLE, new Response(v));
}
async function empreinte(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function telecharger() {
  const cache = await caches.open(CACHE);
  try {
    for (const [f, sha] of Object.entries(FICHIERS)) {
      const r = await fetch(BASE + f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(f + ' : ' + r.status);
      const buf = await r.clone().arrayBuffer();
      if ((await empreinte(buf)) !== sha) throw new Error(f + ' : empreinte différente');
      await cache.put(BASE + f, new Response(buf, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } }));
    }
  } catch (err) {
    await caches.delete(CACHE);
    throw err;
  }
}
/** Le pointeur désigne-t-il un cache encore présent ? (le navigateur peut vider les caches) */
async function versionServie() {
  const v = await lirePointeur();
  return v && (await caches.has(PREFIXE + v)) ? v : null;
}
async function nettoyer() {
  const garder = [ETAT, CACHE, PREFIXE + (await lirePointeur())];
  for (const k of await caches.keys()) if (k.startsWith(PREFIXE) && !garder.includes(k)) await caches.delete(k);
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      if (!((await versionServie()) === VERSION)) await telecharger();
      if (!(await versionServie())) await ecrirePointeur(VERSION);
      await self.skipWaiting(); // le code du service change, pas la version servie
    })()
  );
});
self.addEventListener('activate', (e) => e.waitUntil(nettoyer()));

self.addEventListener('message', (e) => {
  const port = e.ports[0];
  const m = e.data && e.data.type;
  e.waitUntil(
    (async () => {
      if (m === 'adopter' && (await caches.has(CACHE))) {
        await ecrirePointeur(VERSION);
        await nettoyer();
      }
      if (port) port.postMessage({ servie: await versionServie(), prete: (await caches.has(CACHE)) ? VERSION : null });
    })()
  );
});

// Version attribuée à chaque page à son ouverture : ses fichiers viennent tous de la même
const versionDe = new Map();
async function servir(e, nom) {
  let v = e.clientId ? versionDe.get(e.clientId) : null;
  if (!v) v = await versionServie();
  if (e.request.mode === 'navigate' && e.resultingClientId && v) {
    versionDe.set(e.resultingClientId, v);
    if (versionDe.size > 50) versionDe.delete(versionDe.keys().next().value);
  }
  if (v) {
    // caches.match avec cacheName : n'ouvre pas (donc ne recrée pas) le cache d'une version effacée
    const r = await caches.match(BASE + nom, { cacheName: PREFIXE + v });
    if (r) return r;
  }
  return fetch(e.request);
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(BASE)) return;
  const u = new URL(e.request.url);
  const nom = (u.origin + u.pathname).slice(BASE.length) || 'index.html';
  if (!Object.prototype.hasOwnProperty.call(FICHIERS, nom)) return; // enseignant/, autres : réseau
  e.respondWith(servir(e, nom));
});
