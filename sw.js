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
const VERSION = 'fb502ffe0f7a';
const FICHIERS = {
 "app.js": "9f89fb97adfbb94c42469b901868dd00a7158fd27a7e1eb98e9a7273d62ec86a",
 "carte.js": "651ceb020d8e0043203669960e22f9e6a85027cc477dc904cd6b4c8541497d23",
 "cartes-uit.js": "3c36fbdb163818cf305e5bd0e684d33a83f5dcdb5089bf19022e4ff54af29839",
 "catalogue.js": "529f7531ccaa95bf1315b6386b075d5336d98ce02cd4a1d817057b45364552bc",
 "d2d_physics.js": "02d36df7d883fa35e7fec015e07442254ae763f32f324985c09ad7ef149bcc1a",
 "docs.js": "ee8bf95ca84eb12a25bca7ac77e285babb0c9cb6ace7d0324b6ae7b14f2a12a6",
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
 "exam.js": "778d80bdbde6721b0a4ecf09bdcc11b23b9d8ac836f92fd4e02f55f94ad088f9",
 "exercices-imprimables.html": "7b1ef565af8753ee9b74ea483342313db5c0be3784c93fb6fb9ae3536d0a6da0",
 "exercises.js": "d23b9a722018635fe40392cf824d30cb3ab8e27c7e69c24eac95e2962ebf9404",
 "icone-192.png": "e41d1cb166afc7724410ae4405e0edc0e84aed53a3eb2c2e5025757296bbc62c",
 "icone-512.png": "68598855e5d1bdc64f32f0c3db02e4cce9e3eabaa10818166ae92060f363a492",
 "icone-apple-180.png": "c440fb582869b7076b286c01b419381365f9f43ad984160b39044055bb442817",
 "icone-masque-512.png": "f0f32c5de511d66e85914844e3a2c8819baa29fef4c60c0d2f0b955d173ed8a3",
 "index.html": "b01540767c572d60dbe49b4f6c8298b84ff4716e783bbd2f9bee2457cb8ad060",
 "ip_network.js": "4e1bc9e253d11f46152fae9518d410727e9c7fbb20699d7237870c45fa88d668",
 "labs.js": "ae4f8cf3dc3679916b12480499ddd10665231c2665ce30653ee7a2feae57ca06",
 "manifest.webmanifest": "0161c5001c3577b18abfd245ba6ed9bc1ae40e04bfb4d99c1ddb0d618fd77bd6",
 "mesures.js": "514c69963140b9b4fede29c4edd3417b2d9392f7a1d04902f188c0f4b2266b14",
 "moteur.js": "2dea4ebe3ec18261cc79754fd38d6b565b7f54bccd3c5b1ebc425f77169fa874",
 "pannes.js": "4b08dec033f9a9972f40594d13876db760b1d91b2c9882b3de5a53fd8d7edb73",
 "projet.js": "8ca15652d3b81b5285e827c011927ebf1bdcc6f3b2947829a28547c58df4533c",
 "pwa.js": "d3385b263b8d9dab45e5736232089e531454bb99d020daac64045f253f4138ef",
 "radio_physics.js": "0dd794230907df6a705d6089a4c15abab0b3d78915d8837a6bb4919e29da53f3",
 "sat_physics.js": "e5bb6da1c77584d579bc43f7ce953520eb8ff176b9315a92a2798f984575ad6d",
 "style.css": "9249b2536a1bb06f79d7941085b23a76dd810ef2e6e7c934b3676ff84d974ee5",
 "terrain.js": "cda70a7108d1a002b9a8720823ea93eb2848a9d0cb86585784101e7642703fbd",
 "tp-complementaires-imprimables.html": "b7fa37317599501320abe06163588f60fddcd666f906ce8b1ef598a3160a9a02",
 "tutorials.js": "10d5e9e31995baff2eb1a38a212b21d6f860e182d1833279831e7fca37c73116",
 "tutoriels-imprimables.html": "caf64f593e1c845a5a1f7ed32556d583582e23418027d8c54cc3bfbc49bca544"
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
