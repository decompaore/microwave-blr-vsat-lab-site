/* =====================================================================
 * MicroWave, BLR & VSAT Lab — edition.js
 * Version de l'application :
 *   'enseignant' : dépôt et paquet enseignant (complets : corrigés des TP,
 *                  création des sujets d'examen, correction des copies) ;
 *   'eleve'      : paquet élève, écrit par tools/paquets.js (le code
 *                  enseignant y est retiré, ainsi que les corrigés).
 * Chargé en premier par index.html.
 * ===================================================================== */
(function (root) {
  'use strict';
  const MBV = (root.MBV = root.MBV || {});
  MBV.Edition = { role: 'eleve' };
  /**
   * Porte d'entrée du code de l'enseignant (ui/enseignant/, absent des paquets élève et examen) :
   * MBV.Enseignant[nom](ctx) dans la version enseignant, null ailleurs. Seul nom de MBV.Enseignant
   * dans le code commun ; employée par app.js (enseignant) et exam.js (examinateur).
   */
  MBV.Edition.enseignant = (nom, ctx) => {
    const E = MBV.Edition.role === 'enseignant' ? MBV.Enseignant : null;
    return E && typeof E[nom] === 'function' ? E[nom](ctx) : null;
  };
})(typeof window !== 'undefined' ? window : globalThis);
