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
const VERSION = 'e5c2fe2a2e36';
const FICHIERS = {
 "app.js": "8c7fcc4e1fc8fab439106aa146624b2dd3771c38f04f5870c5bf5d711caec2c4",
 "carte.js": "0000698dc0fa94545f1e2c64a59a3082a64191a6035af86a35a068665b310b11",
 "cartes-uit.js": "3c36fbdb163818cf305e5bd0e684d33a83f5dcdb5089bf19022e4ff54af29839",
 "catalogue.js": "529f7531ccaa95bf1315b6386b075d5336d98ce02cd4a1d817057b45364552bc",
 "d2d_physics.js": "02d36df7d883fa35e7fec015e07442254ae763f32f324985c09ad7ef149bcc1a",
 "docs.js": "dd425448dd09e57a51db12312b0bc477fdd8007f1b7b4fc83a43f3e7f669fda4",
 "docs/captures/activites-tp.png": "376948e2098e8790ddf7945f034322dc249ff484b3a319572224500f36dbd50c",
 "docs/captures/anneau-flux.png": "6001340885786b520d48ba5c778c8bce6e1fb8e4b523c5390cdc4f73459b318a",
 "docs/captures/barre-superieure.png": "2b8b5e43fcd14bad8abea370dc40e837f6b2e9e2a3ce872dbfd9d1087752d4ef",
 "docs/captures/bilan-fh.png": "b0f9f0c4ca268252177d305889112b82d4e566fe3d16a9190137843e17a06fbb",
 "docs/captures/blr-vlan.png": "ca8762eac3bfd8d1d0dd693e7de0d178aa432738a498d22feb3fe5b36d812591",
 "docs/captures/boite-a-outils.png": "1e0218763c20a1a5dcf471978928e1e77304c4b3571e99ea94f80a1749bbdacc",
 "docs/captures/depannage-interventions.png": "864fc9f716eb52e1a9145e6a9e92e1734825ed585e4c85bdf106dc999410a070",
 "docs/captures/documentation.png": "db650c97576256c60e1e7ac8500db43e656f32ae3803ff0f588d7603b2b36455",
 "docs/captures/fiche-recette.png": "acda3bc9e8030d54726bae5153027f9a4043e2a6589933b6c63b4df375727da1",
 "docs/captures/inspecteur-parametres.png": "58bed134bb1fa7da565de7542c2b28128490ec97bd80094d2ef44f63faca8d5f",
 "docs/captures/interface.png": "e9e4bf96538b19003d078571f0eed8e458cdaab4f619cb6c493a878d81393f07",
 "docs/captures/leo-defilant.png": "cfdc2e63ab6dd7cb97aca9c6b74ba078b5df44f11fbdc88aeee8b9631b8ae86d",
 "docs/captures/pluie-acm.png": "516d31b79df102125fb20910df0c979b025c302d41ef7e05bdd3ab7cb4f4f278",
 "docs/captures/profil-fresnel.png": "7c1dab982a105dfee18a686a8cf235535214baf63751d5115667401b7e0c31ed",
 "docs/captures/tp1-faisceau.png": "ce71019b84b757cf1b5336ba9019254fe9c2eba65d67345d02d44740f89ddf47",
 "docs/captures/vsat-pointage.png": "229722655292be3024ae81f93077ff6f04eee391ad93ff82fa4577b83d77196d",
 "edition.js": "8b135e9186a3e650f0af4ac3feb3ce29106cc682ab642d65be16ddc98fba47cf",
 "etat.js": "96a072ddb913d50e5b326ba6b7d749d6141b1b5179e2a73daffb15b3a6776c75",
 "exam.js": "ef64dffbacd52b0f44880072597cea99da03c2bbf0a79111bb377c5044ff4883",
 "exercices-imprimables.html": "7a09730b2d2e00d8eb2498a5ec3e0f7b718cb30f905c9125251358f3206d1f5a",
 "exercises.js": "8ed5f698b07ee9ae5010a835135b9e087dc190823f84fa7f4b3f94032dc5dd9b",
 "html.js": "e66249226b1310e0e2c0368f63e9a4396939e05724e4bce1281ed3be83b91c67",
 "icone-192.png": "e41d1cb166afc7724410ae4405e0edc0e84aed53a3eb2c2e5025757296bbc62c",
 "icone-512.png": "68598855e5d1bdc64f32f0c3db02e4cce9e3eabaa10818166ae92060f363a492",
 "icone-apple-180.png": "c440fb582869b7076b286c01b419381365f9f43ad984160b39044055bb442817",
 "icone-masque-512.png": "f0f32c5de511d66e85914844e3a2c8819baa29fef4c60c0d2f0b955d173ed8a3",
 "index.html": "0f0e79c7f0ff60d8b393a5b43b012304fb66a3dff9be98314e01e7fee3696749",
 "ip_network.js": "4e1bc9e253d11f46152fae9518d410727e9c7fbb20699d7237870c45fa88d668",
 "kml.js": "8788f98fba4ef25da7b8d2165a9844af9711a00b70a471e64a6f6ea0013ad7be",
 "labs.js": "01d70b9b432263ed0fd56fbe69f98156c5807b222ca28fee0e0ca0671385ccaa",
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
 "tp-complementaires-imprimables.html": "08f1d071073ee8e615fc1b2a426c9792b5f278ad84e89ffa2da6dc4d03eeef20",
 "tutorials.js": "0f40b46298f8e8c2651d0b0d778cdcaf4322455f8405765368de189b41e29638",
 "tutoriels-imprimables.html": "511431bad7131a24111eae9eb431023b0c0fff2ad8d0bb39c621c0ef55a3d6be",
 "ui/activites.js": "95c0112beaf578617f0f9422bc88ce3bea7aa596010032814b3b11307b5174a3",
 "ui/altitudes.js": "f147e2d5bc3cda968617ce3d1dad1c6bdc05bd7e0895a5883bed78f748f0f839",
 "ui/bilans.js": "4448e3cdc92c8d12fa7b575b7ff71630466854d151e97636033265a59530c07f",
 "ui/canevas.js": "2b382611e39853ec3e57449944dc1344f7a8ab7fdb75656901606a5f6f5d24a6",
 "ui/carte.js": "c98b4497b86db4626ed059658a828a8b209dedd589033c604f12a6d0fb485536",
 "ui/cartes-uit.js": "043f13bbcf25f638b5ac0197c676ca5a8e318bcde81b919f4f75fa206e954dfd",
 "ui/catalogues.js": "9d62a3c23546811e5e521ef75af6bcd0d09bd7b88e7a68a9125e0429e3b07a65",
 "ui/champs.js": "ec03246a054323240096b0415e9eaaa7a641144685d1baf3634677e2318d82d5",
 "ui/console.js": "3fba68b1502645b43e7e35277d7c59f86ee5d9c6dd0e8cc880f5325f6719ee1b",
 "ui/depannage.js": "731381352c40168d530b98296378bffdd98315bd7d1ca51ee4be2131a040a3be",
 "ui/documentation.js": "036472885fe4f8f24779f16f33e00eb160a8fca8c10f2d65cd1c26b35c9ebc9c",
 "ui/exports.js": "4322e88d6637686dd2a714dd30bdea8b2320eecc1166f1535f976c3971fc0199",
 "ui/fond.js": "8e729a8b9e66bf4e1ff9a080e47cdb312803ec5136f3bc2ffb0799c724ed5c8b",
 "ui/google-earth.js": "bcab5e0c0aa3d15bcaaac3c446e40ba4f23bf9bcdcb5ea443f4e4a6e380c571e",
 "ui/inspecteur.js": "b39e98497c951390bdf2f870cdcad5d47a2f6bdca439dad45d4fa469eff65f57",
 "ui/interactions.js": "9d1400bc40e84f213a4d40b3206e2d91871c6dd760f6de8041493abe075e1e3a",
 "ui/mesures.js": "6ba8ff18d304eec9114f75c9296094ed04a1c0fe8cac909a9914813cb6945cf8",
 "ui/mimo.js": "bda472eaf878be73ea7e12c0566e04b7d80a983adf24b4c2434b0e01fe187f7a",
 "ui/recette.js": "89951d5811d2f671644bb31c119915f6a665bac1925da84adfea714e82701a4a",
 "ui/revisions.js": "7d9bf3f0f5cace6bd607cd552980b427bf40c7d6ede3d1b7f35a4864e284ed8c",
 "ui/session.js": "5baa11eb90254e82a4ae1e28b4879715f175b70639ee5e7b398dd174594b59f6",
 "ui/sites.js": "885b2ae2d54c1bef8f9a655162dec0b0242f3c474bb31978a6913d00099287b3",
 "ui/verifier.js": "b0f18311dc4f9e3871995993b90765c8603e4d8e56b79e868218601be71bce4d",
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
