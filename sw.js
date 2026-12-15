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
const VERSION = 'f878a510efc1';
const FICHIERS = {
 "app.js": "38df5ecb685466a56a3e4dfaa022d70d302a85154687bab8eca9099c8e57f920",
 "carte.js": "0000698dc0fa94545f1e2c64a59a3082a64191a6035af86a35a068665b310b11",
 "cartes-uit.js": "3c36fbdb163818cf305e5bd0e684d33a83f5dcdb5089bf19022e4ff54af29839",
 "catalogue.js": "529f7531ccaa95bf1315b6386b075d5336d98ce02cd4a1d817057b45364552bc",
 "d2d_physics.js": "02d36df7d883fa35e7fec015e07442254ae763f32f324985c09ad7ef149bcc1a",
 "docs.js": "ef20aec01936331adacfa6c657716022aefc0a07d5de1f2f3897dfd5cfb9db39",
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
 "exercices-imprimables.html": "b7b5c74271ad95ca161b02032037a6f67eb9a8d8e0ae85290d409f59bc0dba76",
 "exercises.js": "d23b9a722018635fe40392cf824d30cb3ab8e27c7e69c24eac95e2962ebf9404",
 "icone-192.png": "e41d1cb166afc7724410ae4405e0edc0e84aed53a3eb2c2e5025757296bbc62c",
 "icone-512.png": "68598855e5d1bdc64f32f0c3db02e4cce9e3eabaa10818166ae92060f363a492",
 "icone-apple-180.png": "c440fb582869b7076b286c01b419381365f9f43ad984160b39044055bb442817",
 "icone-masque-512.png": "f0f32c5de511d66e85914844e3a2c8819baa29fef4c60c0d2f0b955d173ed8a3",
 "index.html": "04fa32a0e27f6fc39010645a9d4ccd5f1130496e379bb29a0b9fff4b0cbd314e",
 "ip_network.js": "4e1bc9e253d11f46152fae9518d410727e9c7fbb20699d7237870c45fa88d668",
 "kml.js": "3f5649aa8a3fd75663d5ed766f886506097c85c51d572bc77ab21f376e9ab24c",
 "labs.js": "2d59607d9f6dfba11dc20c353af71aba24b2f04b62565d09b869edbf3dbb754a",
 "manifest.webmanifest": "0161c5001c3577b18abfd245ba6ed9bc1ae40e04bfb4d99c1ddb0d618fd77bd6",
 "mesures.js": "514c69963140b9b4fede29c4edd3417b2d9392f7a1d04902f188c0f4b2266b14",
 "moteur.js": "4d236174702e438c108985f5c2cb55e20604be53e3b070f0f667ab4997885287",
 "pannes.js": "4b08dec033f9a9972f40594d13876db760b1d91b2c9882b3de5a53fd8d7edb73",
 "projet.js": "f243d0066290dc4775dc6d0bc9d9ffd6e3fdb0ca51fc4eae14ef2424e45156da",
 "pwa.js": "d3385b263b8d9dab45e5736232089e531454bb99d020daac64045f253f4138ef",
 "radio_physics.js": "0dd794230907df6a705d6089a4c15abab0b3d78915d8837a6bb4919e29da53f3",
 "sat_physics.js": "e5bb6da1c77584d579bc43f7ce953520eb8ff176b9315a92a2798f984575ad6d",
 "style.css": "b16d259744f34e9ed63fd99fdb9ce813a71153c057a9c7274a098390ec66ee17",
 "terrain.js": "56ef253f5904dd546e752da05389f9ecb5074389549ad0c437f3e144693a4833",
 "tp-complementaires-imprimables.html": "08f1d071073ee8e615fc1b2a426c9792b5f278ad84e89ffa2da6dc4d03eeef20",
 "tutorials.js": "42a36a5353a4c41cb1ecd827f8f8546c196d87747b87bbe520428b5ba257d32c",
 "tutoriels-imprimables.html": "511431bad7131a24111eae9eb431023b0c0fff2ad8d0bb39c621c0ef55a3d6be",
 "vue3d.js": "5861f60b2e33c2817f9482d92a3c64c10f0461c57311acf6b8830ac614d93ce5"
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
