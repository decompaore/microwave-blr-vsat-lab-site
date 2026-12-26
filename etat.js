/* =====================================================================
 * etat.js — MBV.Etat : changements d'état et abonnements de l'interface
 * MicroWave, BLR & VSAT Lab
 *
 * Refonte, étape 3. Une modification de l'état de l'interface ne déclenche
 * plus directement une suite d'appels (préparer, calculer, dessiner…) : elle
 * est annoncée par un MOTIF (`changer(motif, detail)`). Chaque motif dit
 * quelles ÉTAPES de mise à jour il exige ; les vues s'abonnent à une étape
 * (`abonner(etape, nom, fn)`) et sont appelées dans l'ordre des étapes.
 *
 * Sans page ni réseau (fonctionne sous Node) : le calendrier du différé
 * (requestAnimationFrame dans le navigateur) est fourni par `creer`.
 *
 * Règles :
 *   - appels synchrones et imbriqués comme l'ancien update() : un changement
 *     annoncé pendant une mise à jour s'exécute aussitôt, en entier ;
 *   - `differer` regroupe les changements jusqu'à l'image suivante : motifs
 *     réunis (étapes de chacun), premier détail gardé (comme l'ancien
 *     scheduleUpdate) ;
 *   - un motif inconnu est une erreur de programmation (exception).
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});

  /** Étapes d'une mise à jour, dans l'ordre d'exécution. */
  const ETAPES = Object.freeze([
    'preparer', // données à mettre en mémoire (sites projetés, catalogues, tuiles, cartes, fond)
    'calculer', // moteur : liaisons, réseau, pannes, recette
    'canevas', // dessin du réseau
    'inspecteur', // panneau de droite
    'flux', // tableau des flux
    'barre', // barre d'état
    'activite', // étapes du TP ou du tutoriel en cours
    'session', // enregistrement de la session du poste
    'fenetres', // fenêtres ouvertes qui suivent le projet (révisions…)
  ]);
  const TOUTES = ETAPES;

  /**
   * Motifs connus → étapes exigées. Chaque appel annonce ce qui a changé. Recalcul ciblé (étape 3, 3e partie),
   * validé motif par motif : un motif qui ne touche à aucun résultat saute le calcul du moteur ; les autres
   * gardent la mise à jour complète.
   */
  const sauf = (...exclues) => Object.freeze(ETAPES.filter((e) => !exclues.includes(e)));
  const MOTIFS = Object.freeze({
    reseau: TOUTES, // sans précision (API des TP, appels anciens)
    projet: TOUTES, // projet ouvert, session restaurée, révision restaurée, réseau tel que conçu quitté
    structure: TOUTES, // équipement, liaison ou flux ajouté ou supprimé, sites importés
    position: TOUTES, // équipement déplacé, fixé à un site ou détaché
    reglage: TOUTES, // champ de l'inspecteur, réglage du projet, recette, hauteurs du profil
    pannes: TOUTES, // panne injectée, réparée, intervention, coupure ou panne simulée
    pluie: TOUTES, // intensité de pluie
    temps: TOUTES, // horloge de simulation, satellites défilants
    catalogue: TOUTES, // antennes et fiches radio du poste ou du projet
    cartes: TOUTES, // cartes numériques de l'UIT-R
    terrain: TOUTES, // tuiles d'altitude
    fond: sauf('calculer', 'flux'), // fond de carte : affichage seul, aucun effet sur les calculs (CLAUDE.md, phase 2, étape 4)
    mesures: TOUTES, // recalage du modèle sur les mesures
    affichage: Object.freeze(['canevas']), // thème ou vue changés le temps d'une image (schéma du dossier) : dessin seul
    // Sans préparation (5e partie) : tous les résultats sont recalculés, mais rien n'est remis en mémoire
    chargement: sauf('preparer', 'session', 'fenetres'), // topologie chargée (loadTopology) : préparation, session et fenêtres laissées à l'appelant (le rejeu et les preuves d'examen chargent un réseau temporaire)
    altitudes: sauf('preparer'), // tuiles arrivées pour le fond de carte en relief réel : profils recalculés sans relancer la préparation (le fond est en cours de rendu)
  });
  /** Étapes exigées par un ou plusieurs motifs, dans l'ordre des étapes. */
  function etapesDes(motifs) {
    const voulues = new Set();
    for (const m of motifs) {
      const e = MOTIFS[m];
      if (!e) throw new Error(`MBV.Etat : motif inconnu « ${m} »`);
      for (const x of e) voulues.add(x);
    }
    return ETAPES.filter((x) => voulues.has(x));
  }

  /**
   * Crée un état : { abonner, changer, differer, observer, motifs, etapes, journal }.
   * @param {object} [o] { planifier: fn(cb) (différé, ex. requestAnimationFrame), journalMax }
   */
  function creer(o = {}) {
    const planifier = o.planifier || ((cb) => setTimeout(cb, 0));
    const journalMax = o.journalMax || 50;
    const abonnes = new Map(ETAPES.map((e) => [e, []]));
    const observateurs = [];
    const journal = [];
    let attente = null; // changement différé : { motifs, detail }
    let profondeur = 0;

    const liste = (motif) => (Array.isArray(motif) ? motif : [motif]);
    /** Abonne `fn(detail, motif)` à une étape ; rend la fonction de désabonnement. `nom` : unique par étape. */
    function abonner(etape, nom, fn) {
      const liste = abonnes.get(etape);
      if (!liste) throw new Error(`MBV.Etat : étape inconnue « ${etape} »`);
      if (typeof fn !== 'function') throw new Error('MBV.Etat : abonné sans fonction');
      if (liste.some((a) => a.nom === nom)) throw new Error(`MBV.Etat : « ${nom} » déjà abonné à « ${etape} »`);
      const a = { nom, fn };
      liste.push(a);
      return () => {
        const i = liste.indexOf(a);
        if (i >= 0) liste.splice(i, 1);
      };
    }
    /** Observe tous les changements (`fn(motif, detail)`, avant les étapes) ; rend le désabonnement. */
    function observer(fn) {
      observateurs.push(fn);
      return () => {
        const i = observateurs.indexOf(fn);
        if (i >= 0) observateurs.splice(i, 1);
      };
    }
    /** Annonce un changement (un motif ou une liste) et exécute aussitôt les étapes exigées. */
    function changer(motif, detail = {}) {
      const etapes = etapesDes(liste(motif));
      journal.push({ motif: liste(motif).join('+'), profondeur });
      if (journal.length > journalMax) journal.shift();
      for (const f of observateurs.slice()) f(motif, detail);
      profondeur++;
      try {
        for (const e of etapes) for (const a of abonnes.get(e).slice()) a.fn(detail, motif);
      } finally {
        profondeur--;
      }
    }
    /** Annonce un changement pour l'image suivante ; les annonces suivantes sont regroupées (motifs réunis, premier détail gardé). */
    function differer(motif, detail = {}) {
      etapesDes(liste(motif));
      if (attente) {
        for (const m of liste(motif)) if (!attente.motifs.includes(m)) attente.motifs.push(m);
        return;
      }
      attente = { motifs: liste(motif).slice(), detail };
      planifier(() => {
        const a = attente;
        attente = null;
        if (a) changer(a.motifs.length === 1 ? a.motifs[0] : a.motifs, a.detail);
      });
    }
    return {
      abonner,
      observer,
      changer,
      differer,
      /** true si un changement différé attend l'image suivante. */
      enAttente: () => !!attente,
      /** Derniers motifs annoncés (essais, diagnostic) : [{ motif, profondeur }]. */
      journal: () => journal.slice(),
      /** Abonnés par étape (noms), dans l'ordre d'appel. */
      abonnes: () => Object.fromEntries(ETAPES.map((e) => [e, abonnes.get(e).map((a) => a.nom)])),
    };
  }

  MBV.Etat = { ETAPES, MOTIFS, etapesDes, creer };
})(typeof window !== 'undefined' ? window : globalThis);
