/* =====================================================================
 * radio_physics.js — Moteur de calcul hyperfréquences terrestre
 * MicroWave, BLR & VSAT Lab
 *
 * Contenu :
 *   - MBV.Util          : utilitaires partagés (format FR, dB, géométrie)
 *   - MBV.RadioPhysics  : catalogues FH/BLR, gain d'antenne, FSL, gaz,
 *                         pluie (UIT-R P.838-3 / P.530), XPD/XPIC,
 *                         profil de terrain, zone de Fresnel, diffraction,
 *                         bilan de liaison complet avec ACM.
 *
 * Script classique (pas de module ES) : fonctionne en double-clic
 * (file://) et aussi sous Node.js pour les tests.
 * ===================================================================== */
(function (root) {
  'use strict';

  const MBV = (root.MBV = root.MBV || {});

  /* ------------------------------------------------------------------
   * 1. UTILITAIRES PARTAGÉS
   * ------------------------------------------------------------------ */
  const Util = {
    /** Formate un nombre à la française : virgule décimale, signe moins typographique. */
    fmt(value, decimals = 2) {
      if (value === null || value === undefined || Number.isNaN(value)) return '—';
      if (!Number.isFinite(value)) return value > 0 ? '+∞' : '−∞';
      const s = Number(value).toFixed(decimals).replace('.', ',');
      return s.startsWith('-') ? '−' + s.slice(1) : s;
    },
    /** Formate avec signe explicite (+ / −). */
    fmtSigned(value, decimals = 2) {
      const s = Util.fmt(value, decimals);
      return value > 0 ? '+' + s : s;
    },
    log10(x) {
      return Math.log10(x);
    },
    dbToLin(db) {
      return Math.pow(10, db / 10);
    },
    linToDb(x) {
      return 10 * Math.log10(x);
    },
    wattToDbm(w) {
      return 10 * Math.log10(w * 1000);
    },
    wattToDbw(w) {
      return 10 * Math.log10(w);
    },
    dbmToWatt(dbm) {
      return Math.pow(10, dbm / 10) / 1000;
    },
    clamp(v, min, max) {
      return Math.min(max, Math.max(min, v));
    },
    deg2rad(d) {
      return (d * Math.PI) / 180;
    },
    rad2deg(r) {
      return (r * 180) / Math.PI;
    },
    /** Normalise un angle en degrés dans [0, 360[. */
    normDeg(a) {
      return ((a % 360) + 360) % 360;
    },
    /** Écart angulaire signé minimal entre deux azimuts, dans ]-180, 180]. */
    angleDiff(a, b) {
      let d = Util.normDeg(a - b);
      if (d > 180) d -= 360;
      return d;
    },
    /** Interpolation linéaire dans un tableau trié [{x, y}]. */
    interp(table, x, xKey = 'x', yKey = 'y') {
      if (x <= table[0][xKey]) return table[0][yKey];
      const last = table[table.length - 1];
      if (x >= last[xKey]) return last[yKey];
      for (let i = 0; i < table.length - 1; i++) {
        const a = table[i];
        const b = table[i + 1];
        if (x >= a[xKey] && x <= b[xKey]) {
          const t = (x - a[xKey]) / (b[xKey] - a[xKey]);
          return a[yKey] + t * (b[yKey] - a[yKey]);
        }
      }
      return last[yKey];
    },
    /** Distance euclidienne (km) entre deux points du plan exprimés en km. */
    distanceKm(a, b) {
      return Math.hypot(b.x - a.x, b.y - a.y);
    },
    /**
     * Azimut (°) de A vers B sur le plan : 0° = Nord (haut de l'écran),
     * 90° = Est (droite). L'axe y de l'écran pointe vers le bas (Sud).
     */
    bearingDeg(a, b) {
      return Util.normDeg(Util.rad2deg(Math.atan2(b.x - a.x, -(b.y - a.y))));
    },
    /**
     * Crée une étape de calcul affichable pas à pas.
     * @param {string} label       Nom de la grandeur (ex. "Affaiblissement en espace libre")
     * @param {string} formula     Formule littérale
     * @param {string} substituted Formule avec valeurs numériques
     * @param {number} value       Résultat
     * @param {string} unit        Unité
     * @param {string} [note]      Commentaire pédagogique
     */
    step(label, formula, substituted, value, unit, note) {
      return { label, formula, substituted, value, unit, note: note || '' };
    },
    uid(prefix = 'id') {
      return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
    },
  };
  MBV.Util = Util;
  const f2 = (v) => Util.fmt(v, 2);
  const f1 = (v) => Util.fmt(v, 1);

  /* ------------------------------------------------------------------
   * 2. CONSTANTES PHYSIQUES
   * ------------------------------------------------------------------ */
  const C = 299792458; // vitesse de la lumière (m/s)
  const BOLTZMANN_DBW = -228.6; // 10·log(k) en dBW/K/Hz
  const NOISE_DENSITY_DBM_HZ = -174; // kT0 à 290 K en dBm/Hz
  const EARTH_RADIUS_KM = 6371;
  const K_FACTOR_DEFAULT = 4 / 3; // atmosphère standard

  /* ------------------------------------------------------------------
   * 3. CATALOGUES D'ÉQUIPEMENTS RADIO
   * ------------------------------------------------------------------ */

  /** Bandes Faisceaux Hertziens (ODU). txMax en dBm, nf = facteur de bruit récepteur (dB). */
  const FH_BANDS = [
    { id: '6', label: '6 GHz (L6/U6)', f: 6.2, txMax: 30, nf: 4.5, channels: [7, 14, 28, 56], typicalHopKm: '30 – 60 km' },
    { id: '7', label: '7 GHz', f: 7.2, txMax: 30, nf: 4.5, channels: [7, 14, 28, 56], typicalHopKm: '25 – 50 km' },
    { id: '8', label: '8 GHz', f: 8.0, txMax: 29, nf: 4.5, channels: [7, 14, 28, 56], typicalHopKm: '20 – 45 km' },
    { id: '11', label: '11 GHz', f: 11.0, txMax: 27, nf: 5, channels: [7, 14, 28, 56, 112], typicalHopKm: '15 – 30 km' },
    { id: '13', label: '13 GHz', f: 13.0, txMax: 26, nf: 5, channels: [7, 14, 28, 56, 112], typicalHopKm: '10 – 25 km' },
    { id: '15', label: '15 GHz', f: 15.0, txMax: 26, nf: 5, channels: [7, 14, 28, 56, 112], typicalHopKm: '8 – 20 km' },
    { id: '18', label: '18 GHz', f: 18.0, txMax: 24, nf: 5.5, channels: [7, 14, 28, 56, 112], typicalHopKm: '5 – 15 km' },
    { id: '23', label: '23 GHz', f: 23.0, txMax: 23, nf: 5.5, channels: [7, 14, 28, 56, 112], typicalHopKm: '3 – 10 km' },
    { id: '70', label: 'E-Band 70 GHz', f: 73.5, txMax: 15, nf: 8, channels: [112, 250, 500, 1000, 2000], typicalHopKm: '0,5 – 3 km' },
    { id: '80', label: 'E-Band 80 GHz', f: 83.5, txMax: 15, nf: 8, channels: [112, 250, 500, 1000, 2000], typicalHopKm: '0,5 – 3 km' },
  ];

  /** Bandes Boucle Locale Radio (point-à-multipoint). */
  const BLR_BANDS = [
    { id: '3.5', label: '3,5 GHz (WiMAX / LTE-TDD / 5G NR n78)', f: 3.5, txMax: 40, nf: 6, channels: [10, 20, 40, 100], cpeGainOutdoor: 18, typicalCellKm: '2 – 15 km' },
    { id: '5.8', label: '5,8 GHz (bande libre WISP)', f: 5.8, txMax: 27, nf: 6, channels: [20, 40, 80], cpeGainOutdoor: 23, typicalCellKm: '1 – 10 km' },
    { id: '26', label: '26 GHz (5G mmWave FWA / LMDS)', f: 26.0, txMax: 24, nf: 8, channels: [100, 200, 400], cpeGainOutdoor: 28, typicalCellKm: '0,3 – 2 km' },
  ];

  /** Diamètres normalisés d'antennes paraboliques FH (m). */
  const FH_DISH_SIZES = [0.3, 0.6, 0.9, 1.2, 1.8, 2.4];

  /**
   * Modulations FH (ACM, QPSK → 1024QAM).
   * snr = rapport signal/bruit requis (dB) pour BER 10⁻⁶ avec codage (valeurs typiques constructeurs).
   */
  const FH_MODULATIONS = [
    { id: 'QPSK', bits: 2, snr: 10.0 },
    { id: '16QAM', bits: 4, snr: 16.5 },
    { id: '32QAM', bits: 5, snr: 19.5 },
    { id: '64QAM', bits: 6, snr: 22.5 },
    { id: '128QAM', bits: 7, snr: 25.5 },
    { id: '256QAM', bits: 8, snr: 28.5 },
    { id: '512QAM', bits: 9, snr: 31.5 },
    { id: '1024QAM', bits: 10, snr: 34.5 },
  ];

  /** Modulations BLR (OFDM, MCS avec taux de codage). bits = bits utiles/symbole après codage. */
  const BLR_MODULATIONS = [
    { id: 'QPSK 1/2', bits: 1.0, snr: 5.0 },
    { id: 'QPSK 3/4', bits: 1.5, snr: 8.0 },
    { id: '16QAM 1/2', bits: 2.0, snr: 11.0 },
    { id: '16QAM 3/4', bits: 3.0, snr: 14.5 },
    { id: '64QAM 2/3', bits: 4.0, snr: 19.0 },
    { id: '64QAM 3/4', bits: 4.5, snr: 21.0 },
    { id: '256QAM 3/4', bits: 6.0, snr: 26.5 },
    { id: '256QAM 5/6', bits: 6.67, snr: 29.0 },
  ];

  const FH_ROLLOFF = 0.25; // facteur de retombée (roll-off) du filtre
  const FH_CODE_EFFICIENCY = 0.92; // rendement FEC + en-têtes radio
  const BLR_OFDM_EFFICIENCY = 0.75; // sous-porteuses utiles, préfixe cyclique, TDD
  const ANTENNA_XPD_DB = 30; // découplage de polarisation croisée des antennes (ciel clair)
  const XPIC_IMPROVEMENT_DB = 20; // gain d'annulation du XPIC (XPIF)

  /* ------------------------------------------------------------------
   * 4. COEFFICIENTS DE PLUIE — UIT-R P.838-3 (éq. 2 et 3, tables 1 à 4)
   *    log10 kH, log10 kV, αH, αV = Σ a·exp(−((log10 f − b)/c)²) + m·log10 f + c0
   * ------------------------------------------------------------------ */
  const P838 = {
    kH: { g: [[-5.3398, -0.10008, 1.13098], [-0.35351, 1.2697, 0.454], [-0.23789, 0.86036, 0.15354], [-0.94158, 0.64552, 0.16817]], m: -0.18961, c: 0.71147 },
    kV: { g: [[-3.80595, 0.56934, 0.81061], [-3.44965, -0.22911, 0.51059], [-0.39902, 0.73042, 0.11899], [0.50167, 1.07319, 0.27195]], m: -0.16398, c: 0.63297 },
    aH: { g: [[-0.14318, 1.82442, -0.55187], [0.29591, 0.77564, 0.19822], [0.32177, 0.63773, 0.13164], [-5.3761, -0.9623, 1.47828], [16.1721, -3.2998, 3.4399]], m: 0.67849, c: -1.95537 },
    aV: { g: [[-0.07771, 2.3384, -0.76284], [0.56727, 0.95545, 0.54039], [-0.20238, 1.1452, 0.26809], [-48.2991, 0.791669, 0.116226], [48.5833, 0.791459, 0.116479]], m: -0.053739, c: 0.83433 },
  };
  function p838(id, fGHz) {
    const x = Math.log10(fGHz);
    const t = P838[id];
    return t.g.reduce((v, [a, b, c]) => v + a * Math.exp(-Math.pow((x - b) / c, 2)), 0) + t.m * x + t.c;
  }

  /**
   * Atténuation spécifique des gaz atmosphériques (O₂ + vapeur d'eau),
   * climat tropical humide (ρ ≈ 15 g/m³), niveau du sol. f (GHz) → dB/km.
   * Pic d'absorption de la vapeur d'eau à 22,2 GHz, de l'oxygène vers 60 GHz.
   */
  const GAS_TABLE = [
    { x: 1, y: 0.006 },
    { x: 5, y: 0.009 },
    { x: 7, y: 0.011 },
    { x: 10, y: 0.018 },
    { x: 13, y: 0.03 },
    { x: 15, y: 0.045 },
    { x: 18, y: 0.1 },
    { x: 20, y: 0.2 },
    { x: 22.2, y: 0.36 },
    { x: 25, y: 0.25 },
    { x: 30, y: 0.17 },
    { x: 40, y: 0.2 },
    { x: 50, y: 0.55 },
    { x: 55, y: 6.0 },
    { x: 60, y: 15.0 },
    { x: 65, y: 2.5 },
    { x: 70, y: 0.6 },
    { x: 80, y: 0.45 },
    { x: 90, y: 0.5 },
    { x: 100, y: 0.55 },
  ];

  /*
   * Modèles UIT complets (réglage du projet « modèles UIT-R ») : absorption
   * par les gaz raie par raie (UIT-R P.676-13, annexe 1), atmosphère de
   * référence (UIT-R P.835), trajets multiples UIT-R P.530-19 (cartes log K
   * et dN75), passage mois le plus défavorable → année (UIT-R P.841).
   */
  // UIT-R P.676-13, annexe 1, tableau 1 (oxygène, 44 raies) : f0 (GHz), a1 … a6
  const P676_O2 = [
    [50.474214, 0.975, 9.651, 6.69, 0, 2.566, 6.85],
    [50.987745, 2.529, 8.653, 7.17, 0, 2.246, 6.8],
    [51.50336, 6.193, 7.709, 7.64, 0, 1.947, 6.729],
    [52.021429, 14.32, 6.819, 8.11, 0, 1.667, 6.64],
    [52.542418, 31.24, 5.983, 8.58, 0, 1.388, 6.526],
    [53.066934, 64.29, 5.201, 9.06, 0, 1.349, 6.206],
    [53.595775, 124.6, 4.474, 9.55, 0, 2.227, 5.085],
    [54.130025, 227.3, 3.8, 9.96, 0, 3.17, 3.75],
    [54.67118, 389.7, 3.182, 10.37, 0, 3.558, 2.654],
    [55.221384, 627.1, 2.618, 10.89, 0, 2.56, 2.952],
    [55.783815, 945.3, 2.109, 11.34, 0, -1.172, 6.135],
    [56.264774, 543.4, 0.014, 17.03, 0, 3.525, -0.978],
    [56.363399, 1331.8, 1.654, 11.89, 0, -2.378, 6.547],
    [56.968211, 1746.6, 1.255, 12.23, 0, -3.545, 6.451],
    [57.612486, 2120.1, 0.91, 12.62, 0, -5.416, 6.056],
    [58.323877, 2363.7, 0.621, 12.95, 0, -1.932, 0.436],
    [58.446588, 1442.1, 0.083, 14.91, 0, 6.768, -1.273],
    [59.164204, 2379.9, 0.387, 13.53, 0, -6.561, 2.309],
    [59.590983, 2090.7, 0.207, 14.08, 0, 6.957, -0.776],
    [60.306056, 2103.4, 0.207, 14.15, 0, -6.395, 0.699],
    [60.434778, 2438, 0.386, 13.39, 0, 6.342, -2.825],
    [61.150562, 2479.5, 0.621, 12.92, 0, 1.014, -0.584],
    [61.800158, 2275.9, 0.91, 12.63, 0, 5.014, -6.619],
    [62.41122, 1915.4, 1.255, 12.17, 0, 3.029, -6.759],
    [62.486253, 1503, 0.083, 15.13, 0, -4.499, 0.844],
    [62.997984, 1490.2, 1.654, 11.74, 0, 1.856, -6.675],
    [63.568526, 1078, 2.108, 11.34, 0, 0.658, -6.139],
    [64.127775, 728.7, 2.617, 10.88, 0, -3.036, -2.895],
    [64.67891, 461.3, 3.181, 10.38, 0, -3.968, -2.59],
    [65.224078, 274, 3.8, 9.96, 0, -3.528, -3.68],
    [65.764779, 153, 4.473, 9.55, 0, -2.548, -5.002],
    [66.302096, 80.4, 5.2, 9.06, 0, -1.66, -6.091],
    [66.836834, 39.8, 5.982, 8.58, 0, -1.68, -6.393],
    [67.369601, 18.56, 6.818, 8.11, 0, -1.956, -6.475],
    [67.900868, 8.172, 7.708, 7.64, 0, -2.216, -6.545],
    [68.431006, 3.397, 8.652, 7.17, 0, -2.492, -6.6],
    [68.960312, 1.334, 9.65, 6.69, 0, -2.773, -6.65],
    [118.750334, 940.3, 0.01, 16.64, 0, -0.439, 0.079],
    [368.498246, 67.4, 0.048, 16.4, 0, 0, 0],
    [424.76302, 637.7, 0.044, 16.4, 0, 0, 0],
    [487.249273, 237.4, 0.049, 16, 0, 0, 0],
    [715.392902, 98.1, 0.145, 16, 0, 0, 0],
    [773.83949, 572.3, 0.141, 16.2, 0, 0, 0],
    [834.145546, 183.1, 0.145, 14.7, 0, 0, 0],
  ];
  // UIT-R P.676-13, annexe 1, tableau 2 (vapeur d'eau, 35 raies) : f0 (GHz), b1 … b6
  const P676_H2O = [
    [22.23508, 0.1079, 2.144, 26.38, 0.76, 5.087, 1],
    [67.80396, 0.0011, 8.732, 28.58, 0.69, 4.93, 0.82],
    [119.99594, 0.0007, 8.353, 29.48, 0.7, 4.78, 0.79],
    [183.310087, 2.273, 0.668, 29.06, 0.77, 5.022, 0.85],
    [321.22563, 0.047, 6.179, 24.04, 0.67, 4.398, 0.54],
    [325.152888, 1.514, 1.541, 28.23, 0.64, 4.893, 0.74],
    [336.227764, 0.001, 9.825, 26.93, 0.69, 4.74, 0.61],
    [380.197353, 11.67, 1.048, 28.11, 0.54, 5.063, 0.89],
    [390.134508, 0.0045, 7.347, 21.52, 0.63, 4.81, 0.55],
    [437.346667, 0.0632, 5.048, 18.45, 0.6, 4.23, 0.48],
    [439.150807, 0.9098, 3.595, 20.07, 0.63, 4.483, 0.52],
    [443.018343, 0.192, 5.048, 15.55, 0.6, 5.083, 0.5],
    [448.001085, 10.41, 1.405, 25.64, 0.66, 5.028, 0.67],
    [470.888999, 0.3254, 3.597, 21.34, 0.66, 4.506, 0.65],
    [474.689092, 1.26, 2.379, 23.2, 0.65, 4.804, 0.64],
    [488.490108, 0.2529, 2.852, 25.86, 0.69, 5.201, 0.72],
    [503.568532, 0.0372, 6.731, 16.12, 0.61, 3.98, 0.43],
    [504.482692, 0.0124, 6.731, 16.12, 0.61, 4.01, 0.45],
    [547.67644, 0.9785, 0.158, 26, 0.7, 4.5, 1],
    [552.02096, 0.184, 0.158, 26, 0.7, 4.5, 1],
    [556.935985, 497, 0.159, 30.86, 0.69, 4.552, 1],
    [620.700807, 5.015, 2.391, 24.38, 0.71, 4.856, 0.68],
    [645.766085, 0.0067, 8.633, 18, 0.6, 4, 0.5],
    [658.00528, 0.2732, 7.816, 32.1, 0.69, 4.14, 1],
    [752.033113, 243.4, 0.396, 30.86, 0.68, 4.352, 0.84],
    [841.051732, 0.0134, 8.177, 15.9, 0.33, 5.76, 0.45],
    [859.965698, 0.1325, 8.055, 30.6, 0.68, 4.09, 0.84],
    [899.303175, 0.0547, 7.914, 29.85, 0.68, 4.53, 0.9],
    [902.611085, 0.0386, 8.429, 28.65, 0.7, 5.1, 0.95],
    [906.205957, 0.1836, 5.11, 24.08, 0.7, 4.7, 0.53],
    [916.171582, 8.4, 1.441, 26.73, 0.7, 5.15, 0.78],
    [923.112692, 0.0079, 10.293, 29, 0.7, 5, 0.8],
    [970.315022, 9.009, 1.919, 25.5, 0.64, 4.94, 0.67],
    [987.926764, 134.6, 0.257, 29.85, 0.68, 4.55, 0.9],
    [1780, 17506, 0.952, 196.3, 2, 24.15, 5],
  ];
  const P841_TRAJETS_MULTIPLES = { Q1: 2.85, beta: 0.13 }; // UIT-R P.530-19 § 2.3.4

  /* ------------------------------------------------------------------
   * 5. MOTEUR DE CALCUL
   * ------------------------------------------------------------------ */
  /**
   * Climats d'Afrique de l'Ouest : valeurs indicatives (ordre de grandeur) du gradient
   * de réfractivité dN1 (UIT-R P.453, dépassé 1 % du temps) et de l'intensité de pluie
   * R0,01 (UIT-R P.837). Pour une étude réelle, lire les cartes UIT-R.
   */
  const CLIMATES = [
    { id: 'sahel', label: 'Sahélien sec (nord du Burkina Faso, Niger, nord du Mali)', dN1: -200, r001: 60 },
    { id: 'soudanien', label: 'Soudano-sahélien (Ouagadougou, Bamako, Niamey)', dN1: -300, r001: 90 },
    { id: 'guineen', label: 'Soudano-guinéen (Bobo-Dioulasso, Korhogo, Parakou)', dN1: -380, r001: 100 },
    { id: 'cotier', label: 'Côtier humide (Abidjan, Lomé, Cotonou, Lagos)', dN1: -500, r001: 120 },
    { id: 'custom', label: 'Personnalisé (dN1 et R0,01 saisis)', dN1: null, r001: null },
  ];
  /** Écart duplex (GHz) entre demi-bande basse et demi-bande haute, par bande FH. */
  const FH_DUPLEX_GHZ = { 6: 0.252, 7: 0.161, 8: 0.311, 11: 0.49, 13: 0.266, 15: 0.42, 18: 1.01, 23: 1.232, 70: 10, 80: 10 };
  /** Bande E : une seule paire 71–76 / 81–86 GHz (duplex 10 GHz), pour les deux libellés du catalogue. */
  const EBAND_CENTER_GHZ = 78.5;
  const EBAND_USABLE_MHZ = 4750;
  const FH_CHANNELS_PER_HALF = 8;
  const SECONDS_PER_YEAR = 365.25 * 86400;
  /** Discrimination de polarisation hors axe (antennes V et H en visée oblique). */
  const OFFAXIS_XPD_DB = 25;
  /** Discrimination de filtrage (NFD) selon l'écart de fréquence rapporté à la largeur de canal. */
  const NFD_TABLE = [
    { maxRatio: 0.5, db: 0, label: 'co-canal' },
    { maxRatio: 1.5, db: 30, label: '1er canal adjacent' },
    { maxRatio: 2.5, db: 50, label: '2e canal adjacent' },
  ];

  const RadioPhysics = {
    C,
    BOLTZMANN_DBW,
    NOISE_DENSITY_DBM_HZ,
    EARTH_RADIUS_KM,
    K_FACTOR_DEFAULT,
    FH_BANDS,
    BLR_BANDS,
    FH_DISH_SIZES,
    FH_MODULATIONS,
    BLR_MODULATIONS,
    ANTENNA_XPD_DB,
    XPIC_IMPROVEMENT_DB,
    FH_ROLLOFF,

    getFhBand(id) {
      return FH_BANDS.find((b) => b.id === String(id)) || FH_BANDS[1];
    },
    getBlrBand(id) {
      return BLR_BANDS.find((b) => b.id === String(id)) || BLR_BANDS[0];
    },
    getModTable(kind) {
      return kind === 'BLR' ? BLR_MODULATIONS : FH_MODULATIONS;
    },

    /** Longueur d'onde (m) pour une fréquence en GHz. */
    wavelengthM(fGHz) {
      return C / (fGHz * 1e9);
    },

    /* ---------------- Antennes ---------------- */

    /** Gain d'une parabole (dBi) : G = 10·log(η·(π·D/λ)²). */
    dishGainDbi(diameterM, fGHz, efficiency = 0.55) {
      const lambda = RadioPhysics.wavelengthM(fGHz);
      return 10 * Math.log10(efficiency * Math.pow((Math.PI * diameterM) / lambda, 2));
    },
    dishGainStep(diameterM, fGHz, efficiency = 0.55) {
      const lambda = RadioPhysics.wavelengthM(fGHz);
      const g = RadioPhysics.dishGainDbi(diameterM, fGHz, efficiency);
      return Util.step(
        "Gain de l'antenne",
        'G = 10·log(η·(π·D/λ)²)   avec λ = c/f',
        `G = 10·log(${f2(efficiency)} × (π × ${f2(diameterM)} / ${Util.fmt(lambda * 1000, 2)}·10⁻³)²)`,
        g,
        'dBi',
        `λ = ${Util.fmt(lambda * 100, 2)} cm à ${f1(fGHz)} GHz ; η = rendement d'ouverture.`
      );
    },
    /** Ouverture à −3 dB d'une parabole (°) : θ ≈ 70·λ/D. */
    dishBeamwidthDeg(diameterM, fGHz) {
      return (70 * RadioPhysics.wavelengthM(fGHz)) / diameterM;
    },
    /** Gain d'une antenne sectorielle (dBi) à partir des ouvertures H et V. */
    sectorGainDbi(hBeamDeg, vBeamDeg = 5, efficiency = 0.6) {
      return 10 * Math.log10((efficiency * 41253) / (hBeamDeg * vBeamDeg));
    },
    /**
     * Perte de dépointage (dB) — diagramme parabolique simplifié (UIT/3GPP) :
     * L = min(12·(Δθ/θ3dB)², Lmax).
     */
    pointingLossDb(errorDeg, beamwidthDeg, maxLossDb = 40) {
      if (!beamwidthDeg) return 0;
      return Math.min(12 * Math.pow(Math.abs(errorDeg) / beamwidthDeg, 2), maxLossDb);
    },
    /** Perte hors-secteur d'une antenne sectorielle BLR (rapport avant/arrière ≈ 25 dB). */
    sectorPatternLossDb(offAxisDeg, sectorWidthDeg) {
      return Math.min(12 * Math.pow(Math.abs(offAxisDeg) / sectorWidthDeg, 2), 25);
    },

    /* ---------------- Propagation ---------------- */

    /** Affaiblissement en espace libre (dB) : FSL = 92,45 + 20·log(d km) + 20·log(f GHz). */
    fslDb(dKm, fGHz) {
      return 92.45 + 20 * Math.log10(Math.max(dKm, 1e-4)) + 20 * Math.log10(fGHz);
    },
    fslStep(dKm, fGHz) {
      const v = RadioPhysics.fslDb(dKm, fGHz);
      return Util.step(
        'Affaiblissement en espace libre (FSL)',
        'FSL = 92,45 + 20·log(d) + 20·log(f)   [d en km, f en GHz]',
        `FSL = 92,45 + 20·log(${Util.fmt(dKm, 2)}) + 20·log(${f2(fGHz)}) = 92,45 + ${f2(20 * Math.log10(Math.max(dKm, 1e-4)))} + ${f2(20 * Math.log10(fGHz))}`,
        v,
        'dB'
      );
    },
    /** Atténuation spécifique des gaz (dB/km). */
    gasSpecificDbPerKm(fGHz) {
      return Util.interp(GAS_TABLE, fGHz);
    },

    /** Coefficients k et α de pluie (UIT-R P.838-3, éq. 2 et 3), de 1 à 1 000 GHz. */
    rainCoefficients(fGHz, polarization = 'V') {
      const f = Util.clamp(fGHz, 1, 1000);
      const kH = Math.pow(10, p838('kH', f));
      const kV = Math.pow(10, p838('kV', f));
      const aH = p838('aH', f);
      const aV = p838('aV', f);
      if (polarization === 'H') return { k: kH, alpha: aH };
      if (polarization === 'V') return { k: kV, alpha: aV };
      // Polarisation circulaire (satellite) : moyenne UIT-R P.838 (τ = 45°)
      const k = (kH + kV) / 2;
      const alpha = (kH * aH + kV * aV) / (2 * k);
      return { k, alpha };
    },
    /** Atténuation spécifique due à la pluie γR = k·R^α (dB/km). */
    rainSpecificDbPerKm(fGHz, rainMmH, polarization = 'V') {
      if (rainMmH <= 0) return 0;
      const { k, alpha } = RadioPhysics.rainCoefficients(fGHz, polarization);
      return k * Math.pow(rainMmH, alpha);
    },
    /**
     * Facteur de distance r sous la pluie (UIT-R P.530-19, éq. 32) :
     * r = 1 / (0,477·d^0,633·R^(0,073·α)·f^0,123 − 10,579·(1 − e^(−0,024·d))),
     * avec, dans cette équation seulement, f ≥ 6 GHz, d ≤ 30 km et R ≥ 3 mm/h.
     * L'équation est établie pour R0,01 ; le simulateur l'applique aussi à la pluie du curseur
     * (convention pédagogique). r > 1 sur les bonds courts : c'est un facteur statistique.
     */
    rainDistanceFactor(dKm, fGHz, rainMmH, alpha) {
      const d = Math.min(Math.max(dKm, 1e-3), 30);
      const f = Math.max(fGHz, 6);
      const R = Math.max(rainMmH, 3);
      return 1 / (0.477 * Math.pow(d, 0.633) * Math.pow(R, 0.073 * alpha) * Math.pow(f, 0.123) - 10.579 * (1 - Math.exp(-0.024 * d)));
    },
    /** Atténuation totale due à la pluie sur un bond terrestre, avec étapes. */
    rainAttenuation(dKm, fGHz, rainMmH, polarization = 'V') {
      const pol = polarization === 'H' ? 'H' : 'V';
      const { k, alpha } = RadioPhysics.rainCoefficients(fGHz, pol);
      const gamma = RadioPhysics.rainSpecificDbPerKm(fGHz, rainMmH, pol);
      const r = RadioPhysics.rainDistanceFactor(dKm, fGHz, rainMmH, alpha);
      const deff = rainMmH > 0 ? dKm * r : 0;
      const total = gamma * deff;
      const steps = [];
      if (rainMmH > 0) {
        steps.push(
          Util.step(
            'Atténuation spécifique de la pluie',
            'γR = k·R^α   (UIT-R P.838)',
            `γR = ${Util.fmt(k, 5)} × ${f1(rainMmH)}^${Util.fmt(alpha, 4)}   (polar. ${pol})`,
            gamma,
            'dB/km'
          ),
          Util.step(
            'Longueur effective sous la pluie',
            'd_eff = d × r   avec r = 1 / (0,477·d^0,633·R^(0,073·α)·f^0,123 − 10,579·(1 − e^(−0,024·d)))   (UIT-R P.530-19, éq. 32)',
            `r = ${Util.fmt(r, 3)} ; d_eff = ${f2(dKm)} × ${Util.fmt(r, 3)}`,
            deff,
            'km',
            r > 1 ? 'r > 1 sur un bond court : facteur statistique, et non une longueur réelle.' : ''
          ),
          Util.step('Atténuation due à la pluie', 'A_pluie = γR × d_eff', `A_pluie = ${f2(gamma)} × ${f2(deff)}`, total, 'dB')
        );
      }
      return { gamma, r, deff, total, k, alpha, steps };
    },

    /**
     * XPD (découplage de polarisation) dégradé par la pluie — UIT-R P.530 :
     * XPD = U − V·log(A), U = 15 + 30·log(f), V = 12,8·f^0,19 (8 ≤ f ≤ 20 GHz) ou 22,6 (20 < f ≤ 35 GHz).
     */
    xpdUnderRainDb(fGHz, rainAttDb, xpdAntenneDb = ANTENNA_XPD_DB) {
      if (rainAttDb <= 1) return xpdAntenneDb;
      const f = Util.clamp(fGHz, 8, 35);
      const U = 15 + 30 * Math.log10(f);
      const V = f <= 20 ? 12.8 * Math.pow(f, 0.19) : 22.6;
      return Math.min(xpdAntenneDb, U - V * Math.log10(rainAttDb));
    },

    /* ---------------- Fresnel & profil de terrain ---------------- */

    /** Rayon de la 1ère zone de Fresnel (m) : r1 = 17,32·√(d1·d2 / (f·d)). */
    fresnelRadiusM(d1Km, d2Km, fGHz) {
      const d = d1Km + d2Km;
      if (d <= 0 || d1Km <= 0 || d2Km <= 0) return 0;
      return 17.32 * Math.sqrt((d1Km * d2Km) / (fGHz * d));
    },
    /** Renflement terrestre (m) : h = d1·d2 / (12,74·k). */
    earthBulgeM(d1Km, d2Km, k = K_FACTOR_DEFAULT) {
      return (d1Km * d2Km) / (12.74 * k);
    },
    /** Perte de diffraction en arête unique (UIT-R P.526) en fonction du paramètre ν. */
    knifeEdgeLossDb(nu) {
      if (nu <= -0.78) return 0;
      return 6.9 + 20 * Math.log10(Math.sqrt(Math.pow(nu - 0.1, 2) + 1) + nu - 0.1);
    },

    /**
     * Hauteur d'un obstacle (m) à la distance x (km) depuis A.
     * Types : 'hill' (colline, profil en cosinus), 'building' (bâtiment, bloc plat),
     *         'forest' (forêt, bloc plat).
     */
    obstacleHeightAt(obstacle, xKm) {
      const half = Math.max(obstacle.widthKm || 0.5, 0.01) / 2;
      const dx = Math.abs(xKm - obstacle.dKm);
      if (dx > half) return 0;
      if (obstacle.type === 'hill') {
        return obstacle.heightM * 0.5 * (1 + Math.cos((Math.PI * dx) / half));
      }
      return obstacle.heightM;
    },

    /**
     * Construit le profil de terrain d'un bond et analyse le dégagement de Fresnel.
     * @param {object} p
     *   distanceKm, fGHz, k (facteur k),
     *   siteA {groundM, antennaM}, siteB {groundM, antennaM},
     *   obstacles [{dKm, heightM, widthKm, type, name}], samples
     * @returns {object} points[], minRatio, worst, diffractionLossDb, verdict,
     *                   requiredRaise60M, requiredRaise100M, steps[]
     */
    buildProfile(p) {
      const d = Math.max(p.distanceKm, 0.01);
      const f = p.fGHz;
      const k = p.k || K_FACTOR_DEFAULT;
      const n = p.samples || 200;
      const gA = p.siteA.groundM || 0;
      const gB = p.siteB.groundM || 0;
      const hA = gA + p.siteA.antennaM;
      const hB = gB + p.siteB.antennaM;
      const obstacles = p.obstacles || [];
      // Relief réel (MNT) : altitudes lues le long du trajet ; sinon sol linéaire entre les deux sites
      const R = p.relief && p.relief.d && p.relief.d.length > 2 ? p.relief : null;
      const N = R ? R.d.length - 1 : n;
      const points = [];
      let minRatio = Infinity;
      let worst = null;
      let raise60 = 0;
      let raise100 = 0;

      for (let i = 0; i <= N; i++) {
        const x = R ? R.d[i] : (d * i) / n;
        const d1 = x;
        const d2 = d - x;
        const baseGround = R ? R.h[i] : gA + ((gB - gA) * x) / d;
        let obst = 0;
        let obstName = '';
        let obstType = '';
        for (const o of obstacles) {
          const h = RadioPhysics.obstacleHeightAt(o, x);
          if (h > obst) {
            obst = h;
            obstName = o.name || '';
            obstType = o.type || 'hill';
          }
        }
        const ground = baseGround + obst;
        const bulge = RadioPhysics.earthBulgeM(d1, d2, k);
        const terrain = ground + bulge; // terrain "vu" par l'onde (avec courbure k)
        const los = hA + ((hB - hA) * x) / d;
        const r1 = RadioPhysics.fresnelRadiusM(d1, d2, f);
        const clearance = los - terrain;
        const ratio = r1 > 0 ? clearance / r1 : Infinity;
        const pt = { x, ground, baseGround, obstacle: obst, obstacleName: obstName, obstacleType: obstType, bulge, terrain, los, r1, clearance, ratio };
        points.push(pt);
        if (i > 0 && i < N) {
          if (ratio < minRatio) {
            minRatio = ratio;
            worst = pt;
          }
          // Surélévation uniforme des deux antennes nécessaire pour atteindre 60 % / 100 %
          raise60 = Math.max(raise60, 0.6 * r1 - clearance);
          raise100 = Math.max(raise100, 1.0 * r1 - clearance);
        }
      }

      // Diffraction : relief réel → delta-Bullington sur tout le profil ;
      // relief dessiné → arête unique au point le plus critique : ν = −√2 · (dégagement / r1)
      let nu = worst ? -Math.SQRT2 * worst.ratio : -10;
      let diffractionLossDb = RadioPhysics.knifeEdgeLossDb(nu);
      let db = null;
      if (R) {
        db = RadioPhysics.deltaBullington(
          points.map((q) => q.x),
          points.map((q) => q.ground),
          hA,
          hB,
          EARTH_RADIUS_KM * k,
          f,
          p.pol === 'H' ? 'H' : 'V'
        );
        nu = db.reel.nu;
        diffractionLossDb = db.Ld;
      }

      let verdict;
      if (minRatio >= 1) verdict = 'clear100';
      else if (minRatio >= 0.6) verdict = 'clear60';
      else if (minRatio >= 0) verdict = 'partial';
      else verdict = 'blocked';

      const steps = [];
      if (worst) {
        steps.push(
          Util.step(
            'Rayon de la 1ère zone de Fresnel (point critique)',
            'r1 = 17,32·√(d1·d2 / (f·d))   [m, km, GHz]',
            `r1 = 17,32·√(${f2(worst.x)} × ${f2(d - worst.x)} / (${f2(f)} × ${f2(d)}))`,
            worst.r1,
            'm'
          ),
          Util.step(
            'Renflement terrestre (courbure, k = ' + Util.fmt(k, 2) + ')',
            'h = d1·d2 / (12,74·k)',
            `h = ${f2(worst.x)} × ${f2(d - worst.x)} / (12,74 × ${Util.fmt(k, 2)})`,
            worst.bulge,
            'm'
          ),
          Util.step(
            'Dégagement au point critique',
            'dégagement = h_LOS − (sol + obstacle + renflement)',
            `dégagement = ${f1(worst.los)} − (${f1(worst.ground)} + ${f1(worst.bulge)})`,
            worst.clearance,
            'm'
          ),
          Util.step(
            'Taux de dégagement de la 1ère zone de Fresnel',
            'taux = dégagement / r1   (objectif ≥ 60 %, idéal 100 %)',
            `taux = ${f1(worst.clearance)} / ${f1(worst.r1)}`,
            worst.ratio * 100,
            '%'
          ),
          ...(db
            ? []
            : [
                Util.step(
                  'Perte de diffraction (arête unique, UIT-R P.526)',
                  'ν = −√2·taux ; J(ν) = 6,9 + 20·log(√((ν−0,1)²+1) + ν − 0,1) si ν > −0,78',
                  `ν = ${f2(nu)}`,
                  diffractionLossDb,
                  'dB'
                ),
              ])
        );
      }
      if (db) {
        const niv = (st, nv) => Object.assign(st, { niveau: nv });
        const lieu = db.reel.dbp === null ? '' : ` à ${f2(db.reel.dbp)} km de A`;
        steps.unshift(
          Util.step('Profil du terrain réel', 'altitudes lues dans le modèle numérique de terrain (MNT) le long du trajet', `${N + 1} points tous les ${Util.fmt((d * 1000) / N, 0)} m${R.source ? ' — ' + R.source : ''}`, N + 1, 'points')
        );
        steps.push(
          niv(
            Util.step(
              db.reel.horizon ? 'Arête équivalente de Bullington (trajet transhorizon)' : 'Arête la plus gênante (trajet en visibilité)',
              db.reel.horizon ? 'point d’intersection des deux droites rasant le relief ; ν_b au point de Bullington' : 'ν_max = max des ν de chaque point du profil (courbure k comprise)',
              `ν = ${f2(db.reel.nu)}${lieu}`,
              db.reel.nu,
              ''
            ),
            'licence'
          ),
          niv(Util.step('Perte de Bullington sur le relief réel', 'Lbull = J(ν) + (1 − e^(−J/6))·(10 + 0,02·d)', `J(ν) = ${f2(db.reel.Luc)} dB ; d = ${f2(d)} km`, db.reel.L, 'dB'), 'licence'),
          niv(Util.step('Diffraction sur Terre sphérique lisse', 'Ldsph (premier terme, sol εr = 22, σ = 0,003 S/m) ; hauteurs effectives au-dessus de la surface lisse', `hte = ${f1(db.hte)} m ; hre = ${f1(db.hre)} m ; Lbull(lisse) = ${f2(db.lisse.L)} dB`, db.sph, 'dB'), 'master'),
          Util.step(
            'Perte de diffraction sur le relief (UIT-R P.526, delta-Bullington)',
            'Ld = Lbull(relief) + max(Ldsph − Lbull(lisse), 0)',
            `Ld = ${f2(db.reel.L)} + max(${f2(db.sph)} − ${f2(db.lisse.L)} ; 0)`,
            db.Ld,
            'dB'
          )
        );
      }

      return {
        points,
        distanceKm: d,
        fGHz: f,
        k,
        hA,
        hB,
        minRatio,
        worst,
        nu,
        diffractionLossDb,
        verdict,
        requiredRaise60M: Math.max(0, raise60),
        requiredRaise100M: Math.max(0, raise100),
        ...(R ? { relief: { source: R.source || '', points: N + 1, methode: 'delta-Bullington', bullington: db.reel, sph: db.sph, lisse: db.lisse.L } } : {}),
        steps,
      };
    },

    /* ------------------------------------------------------------------
     * Relief réel : diffraction « delta-Bullington » (UIT-R P.526, méthode
     * pour un trajet quelconque, identique à P.452-17 § 4.2 et P.1812).
     * Profil : d[] (km, d[0] = 0), h[] (m au-dessus de la mer), hts / hrs :
     * altitudes des antennes (m), ae : rayon terrestre équivalent (km), f (GHz).
     * ------------------------------------------------------------------ */

    /** Partie Bullington (éq. 13 à 22) : arête équivalente unique. */
    bullington(d, h, hts, hrs, ae, f) {
      const n = d.length - 1;
      const D = d[n] - d[0];
      const Ce = 1 / ae;
      const lam = 0.2998 / f;
      const H = (i) => h[i] + 500 * Ce * d[i] * (D - d[i]);
      let Stim = -Infinity;
      for (let i = 1; i < n; i++) Stim = Math.max(Stim, (H(i) - hts) / d[i]);
      const Str = (hrs - hts) / D;
      let nu = -Infinity;
      let dbp = null;
      let horizon = false;
      if (Stim < Str) {
        // Trajet en visibilité : point de plus grand ν
        for (let i = 1; i < n; i++) {
          const v = (H(i) - (hts * (D - d[i]) + hrs * d[i]) / D) * Math.sqrt((0.002 * D) / (lam * d[i] * (D - d[i])));
          if (v > nu) {
            nu = v;
            dbp = d[i];
          }
        }
      } else {
        // Trajet transhorizon : point de Bullington (intersection des deux pentes)
        horizon = true;
        let Srim = -Infinity;
        for (let i = 1; i < n; i++) Srim = Math.max(Srim, (H(i) - hrs) / (D - d[i]));
        dbp = (hrs - hts + Srim * D) / (Stim + Srim);
        nu = (hts + Stim * dbp - (hts * (D - dbp) + hrs * dbp) / D) * Math.sqrt((0.002 * D) / (lam * dbp * (D - dbp)));
      }
      const Luc = RadioPhysics.knifeEdgeLossDb(nu);
      return { L: Luc + (1 - Math.exp(-Luc / 6)) * (10 + 0.02 * D), Luc, nu, dbp, horizon, Stim, Str };
    },

    /** Premier terme de la diffraction sur Terre sphérique (éq. 29 à 37), sol terrestre (εr = 22, σ = 0,003 S/m). */
    sphericalFirstTermDb(d, hte, hre, adft, f, pol = 'V') {
      const epsr = 22;
      const sigma = 0.003;
      let K = 0.036 * Math.pow(adft * f, -1 / 3) * Math.pow((epsr - 1) ** 2 + ((18 * sigma) / f) ** 2, -1 / 4);
      if (pol === 'V') K *= Math.sqrt(epsr ** 2 + ((18 * sigma) / f) ** 2);
      const beta = (1 + 1.6 * K ** 2 + 0.67 * K ** 4) / (1 + 4.5 * K ** 2 + 1.53 * K ** 4);
      const X = 21.88 * beta * Math.pow(f / adft ** 2, 1 / 3) * d;
      const Fx = X >= 1.6 ? 11 + 10 * Math.log10(X) - 17.6 * X : -20 * Math.log10(X) - 5.6488 * Math.pow(X, 1.425);
      const G = (hh) => {
        const B = beta * 0.9575 * beta * Math.pow(f ** 2 / adft, 1 / 3) * hh;
        const g = B > 2 ? 17.6 * Math.sqrt(B - 1.1) - 5 * Math.log10(B - 1.1) - 8 : 20 * Math.log10(B + 0.1 * B ** 3);
        return Math.max(g, 2 + 20 * Math.log10(K));
      };
      return -Fx - G(hte) - G(hre);
    },

    /** Diffraction sur Terre sphérique (éq. 23 à 28) pour des hauteurs effectives hte, hre (m). */
    sphericalEarthDb(d, hte, hre, ae, f, pol = 'V') {
      const lam = 0.2998 / f;
      const dlos = Math.sqrt(2 * ae) * (Math.sqrt(0.001 * hte) + Math.sqrt(0.001 * hre));
      if (d >= dlos) return RadioPhysics.sphericalFirstTermDb(d, hte, hre, ae, f, pol);
      const c = (hte - hre) / (hte + hre);
      const m = (250 * d * d) / (ae * (hte + hre));
      const b = 2 * Math.sqrt((m + 1) / (3 * m)) * Math.cos(Math.PI / 3 + (1 / 3) * Math.acos(((3 * c) / 2) * Math.sqrt((3 * m) / (m + 1) ** 3)));
      const dse1 = (d / 2) * (1 + b);
      const dse2 = d - dse1;
      const hse = ((hte - (500 * dse1 * dse1) / ae) * dse2 + (hre - (500 * dse2 * dse2) / ae) * dse1) / d;
      const hreq = 17.456 * Math.sqrt((dse1 * dse2 * lam) / d);
      if (hse > hreq) return 0;
      const aem = 500 * (d / (Math.sqrt(hte) + Math.sqrt(hre))) ** 2;
      return (1 - hse / hreq) * Math.max(0, RadioPhysics.sphericalFirstTermDb(d, hte, hre, aem, f, pol));
    },

    /** Surface de Terre lisse pour la diffraction (P.452 § 5.1.6.3) : altitudes hstd, hsrd (m) aux deux extrémités. */
    smoothEarthDiffHeights(d, h, hts, hrs) {
      const n = d.length - 1;
      const D = d[n];
      let v1 = 0;
      let v2 = 0;
      for (let i = 1; i <= n; i++) {
        const dd = d[i] - d[i - 1];
        v1 += dd * (h[i] + h[i - 1]);
        v2 += dd * (h[i] * (2 * d[i] + d[i - 1]) + h[i - 1] * (d[i] + 2 * d[i - 1]));
      }
      const hst = (2 * v1 * D - v2) / (D * D);
      const hsr = (v2 - v1 * D) / (D * D);
      let hobs = -Infinity;
      let aT = -Infinity;
      let aR = -Infinity;
      for (let i = 1; i < n; i++) {
        const Hi = h[i] - (hts * (D - d[i]) + hrs * d[i]) / D;
        hobs = Math.max(hobs, Hi);
        aT = Math.max(aT, Hi / d[i]);
        aR = Math.max(aR, Hi / (D - d[i]));
      }
      let hstp = hst;
      let hsrp = hsr;
      if (hobs > 0) {
        hstp = hst - (hobs * aT) / (aT + aR);
        hsrp = hsr - (hobs * aR) / (aT + aR);
      }
      return { hstd: Math.min(hstp, h[0]), hsrd: Math.min(hsrp, h[n]) };
    },

    /**
     * Perte de diffraction sur un relief quelconque (delta-Bullington, éq. 38 à 40) :
     * Ld = Lbull(profil réel) + max(Ldsph − Lbull(profil lisse), 0).
     */
    deltaBullington(d, h, hts, hrs, ae, f, pol = 'V') {
      const n = d.length - 1;
      const reel = RadioPhysics.bullington(d, h, hts, hrs, ae, f);
      const { hstd, hsrd } = RadioPhysics.smoothEarthDiffHeights(d, h, hts, hrs);
      const hte = hts - hstd;
      const hre = hrs - hsrd;
      const lisse = RadioPhysics.bullington(d, new Array(n + 1).fill(0), hte, hre, ae, f);
      const sph = RadioPhysics.sphericalEarthDb(d[n] - d[0], hte, hre, ae, f, pol);
      return { Ld: reel.L + Math.max(sph - lisse.L, 0), reel, lisse, sph, hte, hre, hstd, hsrd };
    },

    /* ---------------- Bruit, seuils, capacité ---------------- */

    /** Débit symbole (Msymb/s) pour une largeur de canal (MHz). */
    symbolRateMsps(channelMHz, kind = 'FH') {
      return kind === 'BLR' ? channelMHz * BLR_OFDM_EFFICIENCY : channelMHz / (1 + FH_ROLLOFF);
    },
    /** Puissance de bruit thermique du récepteur (dBm) : N = −174 + 10·log(B) + NF. */
    noiseFloorDbm(channelMHz, nfDb, kind = 'FH') {
      const b = RadioPhysics.symbolRateMsps(channelMHz, kind) * 1e6;
      return NOISE_DENSITY_DBM_HZ + 10 * Math.log10(b) + nfDb;
    },
    /** Capacité radio (Mbit/s) d'une modulation sur un canal. */
    capacityMbps(mod, channelMHz, kind = 'FH') {
      const rs = RadioPhysics.symbolRateMsps(channelMHz, kind);
      return kind === 'BLR' ? rs * mod.bits : rs * mod.bits * FH_CODE_EFFICIENCY;
    },
    /** Tableau des seuils de réception par modulation. */
    thresholdTable(channelMHz, nfDb, kind = 'FH') {
      const noise = RadioPhysics.noiseFloorDbm(channelMHz, nfDb, kind);
      return RadioPhysics.getModTable(kind).map((m) => ({
        id: m.id,
        bits: m.bits,
        snr: m.snr,
        thresholdDbm: noise + m.snr,
        capacityMbps: RadioPhysics.capacityMbps(m, channelMHz, kind),
      }));
    },
    /**
     * Seuils d'une fiche radio du constructeur (phase 4, étape 3) : seuil à TEB 10⁻⁶ et débit de la
     * fiche ; C/N requis équivalent = seuil − N. deltaTxDb (facultatif) : { id : écart de puissance
     * d'émission de la modulation par rapport à la modulation de référence (dB) }.
     */
    thresholdTableFiche(mods, channelMHz, noiseDbm, deltaTxDb) {
      return mods.map((m) => {
        const t = { id: m.id, bits: m.bits, snr: m.seuilDbm - noiseDbm, thresholdDbm: m.seuilDbm, capacityMbps: Number.isFinite(m.debitMbps) ? m.debitMbps : RadioPhysics.capacityMbps(m, channelMHz, 'FH'), fiche: true };
        if (deltaTxDb && Number.isFinite(deltaTxDb[m.id]) && deltaTxDb[m.id] !== 0) t.deltaTxDb = deltaTxDb[m.id];
        if (Number.isFinite(m.kn)) t.kn = m.kn;
        if (Number.isFinite(m.ptxDbm)) t.ptxDbm = m.ptxDbm;
        return t;
      });
    },
    /** Combinaison de rapports signal/bruit et signal/interférence (dB). */
    combineSnrDb(...ratiosDb) {
      const inv = ratiosDb.filter((r) => Number.isFinite(r)).reduce((s, r) => s + Math.pow(10, -r / 10), 0);
      return inv > 0 ? -10 * Math.log10(inv) : Infinity;
    },

    /* ---------------- Disponibilité (UIT-R P.530) ---------------- */

    CLIMATES,
    getClimate(id) {
      return CLIMATES.find((c) => c.id === id) || CLIMATES[1];
    },

    /**
     * Pourcentage du mois le plus défavorable où la profondeur d'évanouissement A est dépassée
     * (UIT-R P.530 § 2.3.2, toutes profondeurs : éq. 12 à 18).
     */
    multipathWorstMonthPct(p0, A) {
      const At = 25 + 1.2 * Math.log10(p0);
      if (A >= At) return p0 * Math.pow(10, -A / 10);
      const pt = p0 * Math.pow(10, -At / 10);
      const qaP = (-20 * Math.log10(-Math.log((100 - Math.min(pt, 99.999)) / 100))) / At;
      const qt = (qaP - 2) / ((1 + 0.3 * Math.pow(10, -At / 20)) * Math.pow(10, -0.016 * At)) - 4.3 * (Math.pow(10, -At / 20) + At / 800);
      const a = Math.max(A, 0);
      const qa = 2 + (1 + 0.3 * Math.pow(10, -a / 20)) * Math.pow(10, -0.016 * a) * (qt + 4.3 * (Math.pow(10, -a / 20) + a / 800));
      return 100 * (1 - Math.exp(-Math.pow(10, (-qa * a) / 20)));
    },

    /**
     * Évanouissements par trajets multiples (UIT-R P.530-17, méthode de planification rapide : la P.530-18/19 la remplace par un modèle à cartes mondiales LogK et dN75, non embarquées).
     * @param {object} p dKm, fGHz, heA, heB (altitudes des antennes, m), dN1, latDeg, marginDb
     */
    multipathFading(p) {
      const d = Math.max(p.dKm, 0.5);
      const f = p.fGHz;
      const K = Math.pow(10, -4.6 - 0.0027 * p.dN1);
      const eps = Math.abs(p.heB - p.heA) / d;
      const hL = Math.min(p.heA, p.heB);
      const p0 = K * Math.pow(d, 3.1) * Math.pow(1 + eps, -1.29) * Math.pow(f, 0.8) * Math.pow(10, -0.00089 * hL);
      const A = p.marginDb;
      const At = 25 + 1.2 * Math.log10(p0);
      const pw = RadioPhysics.multipathWorstMonthPct(p0, A);
      const lat = Math.abs(p.latDeg || 12);
      const c2 = Math.pow(Math.abs(Math.cos((2 * lat * Math.PI) / 180)), 0.7);
      const dG = Math.min(10.8, 10.5 - 5.6 * Math.log10(1.1 + (lat <= 45 ? c2 : -c2)) - 2.7 * Math.log10(d) + 1.7 * Math.log10(1 + eps));
      const toYear = Math.pow(10, -dG / 10);
      const steps = [
        Util.step('Facteur géoclimatique K', 'K = 10^(−4,6 − 0,0027·dN1)   (UIT-R P.530-17, planification rapide)', `dN1 = ${f1(p.dN1)} N/km`, K * 1e4, '×10⁻⁴'),
        Util.step('Inclinaison du trajet |εp|', '|εp| = |hr − he| / d   (altitudes des antennes)', `|εp| = |${f1(p.heB)} − ${f1(p.heA)}| / ${f2(d)}`, eps, 'mrad'),
        Util.step(
          'Facteur d’occurrence des trajets multiples p0',
          'p0 = K · d^3,1 · (1 + |εp|)^−1,29 · f^0,8 · 10^(−0,00089·hL)   (éq. 11)',
          `d = ${f2(d)} km · f = ${f2(f)} GHz · hL = ${f1(hL)} m`,
          p0,
          '%',
          p0 > 10 ? 'Valeur élevée : bond long et bas, climat chaud et humide → évanouissements fréquents.' : ''
        ),
        Util.step(
          'Évanouissement dépassé pendant le mois le plus défavorable',
          A >= At ? 'pw = p0 · 10^(−A/10)   (A ≥ At = 25 + 1,2·log p0)' : 'A < At : méthode d’interpolation pour faibles profondeurs (éq. 14 à 18)',
          `A = marge = ${f1(A)} dB · At = ${f1(At)} dB`,
          pw,
          '%'
        ),
        Util.step(
          'Conversion mois défavorable → année moyenne',
          'ΔG = 10,5 − 5,6·log(1,1 ± |cos 2ξ|^0,7) − 2,7·log d + 1,7·log(1 + |εp|) ; p = pw · 10^(−ΔG/10)',
          `ξ = ${f1(lat)}° · ΔG = ${f2(dG)} dB`,
          pw * toYear,
          '%'
        ),
      ];
      return { K, eps, hL, p0, At, pwPct: pw, deltaG: dG, toYear, pYearPct: pw * toYear, steps };
    },

    /**
     * Atténuation linéique des gaz, raie par raie (UIT-R P.676-13, annexe 1, éq. 1 à 9).
     * fGHz ; pHpa : pression de l'air sec (hPa) ; TK : température (K) ; rho : densité de vapeur d'eau (g/m³).
     * Rend { gamma0, gammaw, gamma } en dB/km.
     */
    gazP676(fGHz, pHpa, TK, rho) {
      const f = fGHz;
      const p = pHpa;
      const th = 300 / TK;
      const e = (rho * TK) / 216.7; // pression partielle de vapeur d'eau (hPa), éq. 4
      let no = 0;
      for (const [f0, a1, a2, a3, a4, a5, a6] of P676_O2) {
        const S = a1 * 1e-7 * p * th * th * th * Math.exp(a2 * (1 - th));
        let df = a3 * 1e-4 * (p * Math.pow(th, 0.8 - a4) + 1.1 * e * th);
        df = Math.sqrt(df * df + 2.25e-6);
        const dl = (a5 + a6 * th) * 1e-4 * (p + e) * Math.pow(th, 0.8);
        no += S * (f / f0) * ((df - dl * (f0 - f)) / ((f0 - f) * (f0 - f) + df * df) + (df - dl * (f0 + f)) / ((f0 + f) * (f0 + f) + df * df));
      }
      const dd = 5.6e-4 * (p + e) * Math.pow(th, 0.8);
      const nd = f * p * th * th * (6.14e-5 / (dd * (1 + (f / dd) * (f / dd))) + (1.4e-12 * p * Math.pow(th, 1.5)) / (1 + 1.9e-5 * Math.pow(f, 1.5)));
      let nw = 0;
      for (const [f0, b1, b2, b3, b4, b5, b6] of P676_H2O) {
        const S = b1 * 1e-1 * e * Math.pow(th, 3.5) * Math.exp(b2 * (1 - th));
        let df = b3 * 1e-4 * (p * Math.pow(th, b4) + b5 * e * Math.pow(th, b6));
        df = 0.535 * df + Math.sqrt(0.217 * df * df + (2.1316e-12 * f0 * f0) / th);
        nw += S * (f / f0) * (df / ((f0 - f) * (f0 - f) + df * df) + df / ((f0 + f) * (f0 + f) + df * df));
      }
      const gamma0 = 0.182 * f * (no + nd);
      const gammaw = 0.182 * f * nw;
      return { gamma0, gammaw, gamma: gamma0 + gammaw };
    },

    /** Atmosphère de référence moyenne annuelle (UIT-R P.835, § 1.1) à l'altitude hM : { pHpa (pression totale), TK }. */
    atmosphereP835(hM) {
      const h = (6356.766 * (hM / 1000)) / (6356.766 + hM / 1000); // altitude géopotentielle (km)
      const T = 288.15 - 6.5 * h;
      return { TK: T, pHpa: 1013.25 * Math.pow(288.15 / T, -34.1632 / 6.5) };
    },

    /** Atmosphère de référence moyenne annuelle complète (UIT-R P.835-6 § 1.1), h en km : { TK, pHpa }. */
    atmosphereP835Km(h) {
      const hp = (6356.766 * h) / (6356.766 + h);
      let T;
      let P;
      if (hp <= 11) {
        T = 288.15 - 6.5 * hp;
        P = 1013.25 * Math.pow(288.15 / T, -34.1632 / 6.5);
      } else if (hp <= 20) {
        T = 216.65;
        P = 226.3226 * Math.exp((-34.1632 * (hp - 11)) / 216.65);
      } else if (hp <= 32) {
        T = 216.65 + (hp - 20);
        P = 54.7498 * Math.pow(216.65 / T, 34.1632);
      } else if (hp <= 47) {
        T = 228.65 + 2.8 * (hp - 32);
        P = 8.680422 * Math.pow(228.65 / T, 34.1632 / 2.8);
      } else if (hp <= 51) {
        T = 270.65;
        P = 1.109106 * Math.exp((-34.1632 * (hp - 47)) / 270.65);
      } else if (hp <= 71) {
        T = 270.65 - 2.8 * (hp - 51);
        P = 0.6694167 * Math.pow(270.65 / T, -34.1632 / 2.8);
      } else if (hp <= 84.852) {
        T = 214.65 - 2.0 * (hp - 71);
        P = 0.03956649 * Math.pow(214.65 / T, -34.1632 / 2.0);
      } else {
        T = h <= 91 ? 186.8673 : h <= 100 ? 263.1905 - 76.3232 * Math.sqrt(1 - Math.pow((h - 91) / 19.9429, 2)) : 195.08134;
        P = h <= 100 ? Math.exp(95.571899 - 4.011801 * h + 6.424731e-2 * h * h - 4.78966e-4 * h * h * h + 1.340543e-6 * h * h * h * h) : 1e-62;
      }
      return { TK: T, pHpa: P };
    },

    /**
     * Affaiblissement par les gaz sur un trajet oblique, UIT-R P.676-13 annexe 1 (éq. 13 à 19) :
     * 922 couches exponentielles de 0 à 100 km au-dessus de la station (altitude hsKm), atmosphère
     * de référence P.835 (température et pression), vapeur d'eau ρ0·exp(−h/2) (ρ0 au sol, g/m³),
     * réfraction (indice de la P.453). elDeg : élévation (°). sol : { TK, pHpa } facultatif, température
     * et pression totale au sol : les 11 premiers km suivent alors le gradient de −6,5 K/km de la P.835
     * à partir de ces valeurs. Rend { A (dB), couches }.
     */
    gazObliqueP676(fGHz, elDeg, rho0, hsKm = 0, sol = null) {
      let b = Math.PI / 2 - (elDeg * Math.PI) / 180;
      let A = 0;
      const N = 922;
      const couche = (i) => {
        const delta = 0.0001 * Math.exp(i / 100);
        const h = (0.0001 * (Math.exp(i / 100) - 1)) / (Math.exp(1 / 100) - 1);
        const hm = h + delta / 2;
        let atm = RadioPhysics.atmosphereP835Km(hs + hm);
        if (sol && hm <= 11) {
          const TK = sol.TK - 6.5 * hm;
          atm = { TK, pHpa: sol.pHpa * Math.pow(sol.TK / TK, -34.1632 / 6.5) };
        }
        const rho = rho0 * Math.exp(-hm / 2);
        const e = (rho * atm.TK) / 216.7;
        const n = 1 + (77.6 / atm.TK) * (atm.pHpa + (4810 * e) / atm.TK) * 1e-6;
        return { delta, h, rho, atm, e, n };
      };
      const hs = hsKm;
      let c = couche(0);
      for (let i = 0; i < N; i++) {
        const s = couche(i + 1);
        const r = 6371 + hs + c.h;
        const a = -r * Math.cos(b) + 0.5 * Math.sqrt(4 * r * r * Math.cos(b) * Math.cos(b) + 8 * r * c.delta + 4 * c.delta * c.delta); // éq. 17
        const alpha = Math.asin(Util.clamp((r / (r + c.delta)) * Math.sin(b), -1, 1)); // éq. 18b
        A += a * RadioPhysics.gazP676(fGHz, Math.max(c.atm.pHpa - c.e, 0), c.atm.TK, c.rho).gamma; // éq. 13 (air sec ≥ 0 au sommet de l'atmosphère)
        b = Math.asin(Util.clamp(Math.sin(alpha) * (c.n / s.n), -1, 1)); // éq. 19a
        c = s;
      }
      return { A, couches: N };
    },

    /**
     * Passage du mois le plus défavorable à l'année moyenne (UIT-R P.841) : p tel que pw = Q(p)·p,
     * Q(p) = 12 ; Q1·p^−β ; Q1·3^−β ; Q1·3^−β·(p/30)^(log(Q1·3^−β)/log 0,3) selon p.
     */
    p841Annuel(pw, Q1 = P841_TRAJETS_MULTIPLES.Q1, beta = P841_TRAJETS_MULTIPLES.beta) {
      if (!(pw > 0)) return 0;
      const Q = (p) => {
        if (p < Math.pow(Q1 / 12, 1 / beta)) return 12;
        if (p < 3) return Q1 * Math.pow(p, -beta);
        const q3 = Q1 * Math.pow(3, -beta);
        if (p < 30) return q3;
        return q3 * Math.pow(p / 30, Math.log10(q3) / Math.log10(0.3));
      };
      let lo = -14;
      let hi = Math.log10(Math.min(pw, 100));
      for (let i = 0; i < 80; i++) {
        const m = (lo + hi) / 2;
        const p = Math.pow(10, m);
        if (Math.max(Q(p), 1) * p > pw) hi = m;
        else lo = m;
      }
      return Math.pow(10, (lo + hi) / 2);
    },

    /** Pourcentage du mois le plus défavorable correspondant au pourcentage annuel p (UIT-R P.841-7, éq. 1 et 4) : pw = Q(p)·p. */
    p841Mois(p, Q1 = P841_TRAJETS_MULTIPLES.Q1, beta = P841_TRAJETS_MULTIPLES.beta) {
      if (!(p > 0)) return 0;
      let Q;
      if (p < Math.pow(Q1 / 12, 1 / beta)) Q = 12;
      else if (p < 3) Q = Q1 * Math.pow(p, -beta);
      else {
        const q3 = Q1 * Math.pow(3, -beta);
        Q = p < 30 ? q3 : q3 * Math.pow(p / 30, Math.log10(q3) / Math.log10(0.3));
      }
      return Math.min(100, Math.max(Q, 1) * p);
    },

    /**
     * Probabilités d'interruption d'un bond numérique, UIT-R P.530-19 § 7 (éq. 177) :
     * temps clair (mois le plus défavorable) = évanouissements non sélectifs Pns (§ 2.3.6, éq. 28)
     * + sélectifs Ps (§ 5.1, éq. 116 à 118, si la signature de l'équipement est connue)
     * + XPD par temps clair PXP (§ 4.1, éq. 101 à 107, double polarisation co-canal),
     * ou, avec diversité d'espace, Pd (§ 6.2.5.1, éq. 155 à 162) + PXP ;
     * précipitations (année moyenne) = max(Ppluie (§ 2.4.7, éq. 100), PXPR (§ 4.2.2, éq. 108 à 115)).
     * Passage mois ↔ année : UIT-R P.841-7 (Q1 = 2,85, β = 0,13, tableau 1 : valeurs mondiales).
     * @param {object} o p0 (%), pwPct (% du mois défavorable où la marge est dépassée), dKm, fGHz,
     *   marginDb, symbolRateMBd, kn (Kn,M + Kn,NM, signature normalisée ; null si inconnue),
     *   dualPol, xpic, xpdgDb (XPD garantie des antennes), c0iDb (C0/I pour le TEB de référence),
     *   xpifDb, div ({ I } : amélioration de la diversité d'espace, éq. 156) ou null,
     *   rainPct (% annuel où la pluie dépasse la marge), a001 (dB)
     */
    interruptionsP530(o) {
      const P0 = o.p0 / 100;
      const eta = 1 - Math.exp(-0.2 * Math.pow(P0, 0.75)); // éq. 102
      const Pns = o.pwPct / 100; // éq. 28
      const tauM = 0.7 * Math.pow(o.dKm / 50, 1.3); // éq. 116 (ns)
      const T = 1000 / o.symbolRateMBd; // période symbole (ns)
      const Ps = Number.isFinite(o.kn) && o.kn > 0 ? 2.15 * eta * o.kn * (tauM * tauM) / (T * T) : null; // éq. 118
      const steps = [];
      steps.push(Util.step('Activité des trajets multiples η', 'η = 1 − exp(−0,2 · P0^0,75)   avec P0 = p0 / 100   (UIT-R P.530-19, éq. 102)', `p0 = ${Util.fmt(o.p0, 4)} %`, eta, ''));
      steps.push(Util.step('Interruption due aux évanouissements non sélectifs Pns', 'Pns = pw / 100   (éq. 28, mois le plus défavorable)', `pw = ${Util.fmt(o.pwPct, 5)} %`, Pns * 100, '%'));
      if (Ps !== null)
        steps.push(
          Util.step(
            'Interruption due aux évanouissements sélectifs Ps',
            'Ps = 2,15 · η · (Kn,M + Kn,NM) · τm² / T²   avec τm = 0,7·(d/50)^1,3 ns   (éq. 116 et 118)',
            `Kn = ${Util.fmt(o.kn, 3)} · τm = ${Util.fmt(tauM, 3)} ns · T = ${Util.fmt(T, 3)} ns`,
            Ps * 100,
            '%'
          )
        );
      else steps.push(Util.step('Interruption due aux évanouissements sélectifs Ps', 'Ps = 2,15 · η · (Kn,M + Kn,NM) · τm² / T²   (éq. 118)', 'signature de l’équipement (Kn) non renseignée sur l’IDU', 0, '%', 'Non comptée : saisissez la signature normalisée Kn de la fiche du constructeur (UIT-R F.1093) dans les paramètres de l’IDU.'));
      // XPD par temps clair (double polarisation co-canal)
      let PXP = 0;
      let xp = null;
      if (o.dualPol) {
        const XPD0 = o.xpdgDb <= 35 ? o.xpdgDb + 5 : 40; // éq. 101
        const kXP = 0.7; // éq. 104 : une antenne d'émission pour les deux polarisations
        const Q = -10 * Math.log10((kXP * eta) / P0); // éq. 103
        const C = XPD0 + Q; // éq. 105
        const M = C - o.c0iDb + (o.xpic ? o.xpifDb : 0); // éq. 107
        PXP = P0 * Math.pow(10, -M / 10); // éq. 106
        xp = { XPD0, kXP, Q, C, M };
        steps.push(
          Util.step(
            'Interruption due à la XPD par temps clair PXP',
            'XPD0 = XPDg + 5 (XPDg ≤ 35 dB) ; Q = −10·log(kXP·η/P0) ; C = XPD0 + Q ; M_XPD = C − C0/I' + (o.xpic ? ' + XPIF' : '') + ' ; PXP = P0·10^(−M_XPD/10)   (éq. 101 à 107)',
            `XPDg = ${f1(o.xpdgDb)} dB · kXP = 0,7 · C0/I = ${f1(o.c0iDb)} dB${o.xpic ? ` · XPIF = ${f1(o.xpifDb)} dB` : ''} · M_XPD = ${f1(M)} dB`,
            PXP * 100,
            '%'
          )
        );
      }
      // Diversité d'espace (systèmes numériques)
      let clair;
      let dv = null;
      if (o.div) {
        const kns2 = o.div.k2;
        const rw = kns2 <= 0.26 ? 1 - 0.9746 * Math.pow(1 - kns2, 2.17) : 1 - 0.6921 * Math.pow(1 - kns2, 1.034); // éq. 159
        const ks2 = rw <= 0.5 ? 0.8238 : rw <= 0.9628 ? 1 - 0.195 * Math.pow(1 - rw, 0.109 - 0.13 * Math.log10(1 - rw)) : 1 - 0.3957 * Math.pow(1 - rw, 0.5136); // éq. 158
        const Pdns = Pns / o.div.I; // éq. 160
        const Pds = Ps !== null ? (Ps * Ps) / (eta * (1 - ks2)) : 0; // éq. 161
        const Pd = Math.pow(Math.pow(Pds, 0.75) + Math.pow(Pdns, 0.75), 4 / 3); // éq. 162
        dv = { kns2, rw, ks2, Pdns, Pds, Pd };
        clair = Pd + PXP;
        steps.push(
          Util.step(
            o.div.fd ? 'Interruption avec diversité de fréquence Pd' : 'Interruption avec diversité d’espace Pd',
            'Pdns = Pns / I ; Pds = Ps² / (η·(1 − ks²)) ; Pd = (Pds^0,75 + Pdns^0,75)^(4/3)   (éq. 158 à 162' + (o.div.fd ? ', § 6.2.5.2)' : ')'),
            `I = ${f1(o.div.I)} · rw = ${Util.fmt(rw, 4)} · ks² = ${Util.fmt(ks2, 4)}`,
            Pd * 100,
            '%'
          )
        );
      } else clair = Pns + (Ps || 0) + PXP;
      const clairMois = Math.min(100, clair * 100);
      const clairAn = RadioPhysics.p841Annuel(clairMois);
      steps.push(Util.step('Interruption totale par temps clair (mois le plus défavorable)', o.div ? 'Pt = Pd + PXP   (éq. 177)' : 'Pt = Pns + Ps + PXP   (éq. 177)', '', clairMois, '%', 'Liée surtout à la qualité (secondes gravement erronées) ; ramenée à l’année moyenne par la P.841 pour la disponibilité annuelle.'));
      steps.push(Util.step('Temps clair ramené à l’année moyenne', 'p = pw / Q   (UIT-R P.841-7, Q1 = 2,85, β = 0,13)', `pw = ${Util.fmt(clairMois, 5)} %`, clairAn, '%'));
      // Précipitations (année moyenne)
      const nClair = steps.length;
      const Ppluie = o.rainPct / 100; // éq. 100
      let PXPR = 0;
      let xr = null;
      if (o.dualPol && o.a001 > 0) {
        const U = 15 + 30 * Math.log10(o.fGHz); // éq. 109, U0 = 15 dB
        const fv = Util.clamp(o.fGHz, 8, 35);
        const V = fv <= 20 ? 12.8 * Math.pow(fv, 0.19) : 22.6; // éq. 110 (8 à 35 GHz)
        const Ap = Math.pow(10, (U - o.c0iDb + (o.xpic ? o.xpifDb : 0)) / V); // éq. 112
        const m = Math.min(40, 23.26 * Math.log10(Ap / (0.12 * o.a001))); // éq. 113
        const n = (-12.7 + Math.sqrt(Math.max(0, 161.23 - 4 * m))) / 2; // éq. 114
        PXPR = Math.pow(10, n - 2); // éq. 115
        xr = { U, V, Ap, m, n };
        steps.push(
          Util.step(
            'Interruption due à la XPD pendant la pluie PXPR',
            'U = 15 + 30·log f ; V(f) ; Ap = 10^((U − C0/I + XPIF)/V) ; m = 23,26·log(Ap / (0,12·A0,01)) ; n = (−12,7 + √(161,23 − 4m)) / 2 ; PXPR = 10^(n − 2)   (éq. 109 à 115)',
            `U = ${f1(U)} dB · V = ${f2(V)}${fv !== o.fGHz ? ' (f hors de 8 à 35 GHz : V à la borne)' : ''} · Ap = ${f1(Ap)} dB · A0,01 = ${f1(o.a001)} dB · n = ${f2(n)}`,
            PXPR * 100,
            '%'
          )
        );
      }
      const pluie = Math.max(Ppluie, PXPR);
      const pluieAn = Math.min(100, pluie * 100);
      const pluieMois = RadioPhysics.p841Mois(pluieAn);
      if (o.dualPol) steps.push(Util.step('Interruption due aux précipitations', 'P = max(Ppluie, PXPR)   (§ 7)', `Ppluie = ${Util.fmt(Ppluie * 100, 5)} % · PXPR = ${Util.fmt(PXPR * 100, 5)} %`, pluieAn, '%'));
      return { eta, Pns, Ps, tauM, T, PXP, xp, dv, Ppluie, PXPR, xr, clairMoisPct: clairMois, clairAnPct: clairAn, pluieAnPct: pluieAn, pluieMoisPct: pluieMois, totalAnPct: Math.min(100, clairAn + pluieAn), totalMoisPct: Math.min(100, clairMois + pluieMois), steps, stepsClair: steps.slice(0, nClair), stepsPluie: steps.slice(nClair) };
    },

    /**
     * Évanouissements par trajets multiples, méthode de l'UIT-R P.530-19 (§ 2.3.1, 2.3.2 et 2.3.4).
     * @param {object} p dKm, fGHz, heA, heB (altitudes des antennes au-dessus de la mer, m),
     *   ht (altitude moyenne du terrain le long du trajet, m), logK, dN75 (cartes, centre du trajet),
     *   marginDb, sources (texte facultatif : origine de log K et dN75)
     */
    multipathP53019(p) {
      const d = p.dKm;
      const f = p.fGHz;
      const K = Math.pow(10, p.logK);
      const src = p.sources ? ` (${p.sources})` : '';
      if (d < 5) {
        return {
          K,
          p0: 0,
          At: null,
          pwPct: 0,
          pYearPct: 0,
          toYear: 0,
          steps: [Util.step('Trajets multiples', 'Trajet de moins de 5 km : évanouissements par trajets multiples négligés   (UIT-R P.530-19 § 2.3.1)', `d = ${f2(d)} km`, 0, '%')],
        };
      }
      const eps = Math.abs(p.heB - p.heA) / d;
      const hL = Math.min(p.heA, p.heB);
      const hc = (p.heA + p.heB) / 2 - (d * d) / 102 - p.ht;
      const vsrLimit = (p.dN75 * Math.pow(d, 1.5) * Math.pow(f, 0.5)) / 24730;
      const vsr = Math.min(Math.pow(p.dN75 / 50, 1.8) * Math.exp(-hc / (2.5 * Math.sqrt(d))), vsrLimit);
      const p0 = K * Math.pow(d, 3.51) * Math.pow(f * f + 13, 0.447) * Math.pow(10, -0.376 * Math.tanh((hc - 147) / 125) - 0.334 * Math.pow(eps, 0.39) - 0.00027 * hL + 17.85 * vsr);
      const A = p.marginDb;
      const At = 25 + 1.2 * Math.log10(p0);
      const pw = RadioPhysics.multipathWorstMonthPct(p0, A);
      const pYear = RadioPhysics.p841Annuel(pw);
      const steps = [
        Util.step('Facteur géoclimatique K', 'K = 10^(log K)   (carte LogK, UIT-R P.530-19 § 2.3.1, interpolation bilinéaire au centre du trajet)', `log K = ${Util.fmt(p.logK, 3)}${src}`, K * 1e4, '×10⁻⁴'),
        Util.step('Inclinaison du trajet |εp|', '|εp| = |hr − he| / d   (éq. 5)', `|εp| = |${f1(p.heB)} − ${f1(p.heA)}| / ${f2(d)}`, eps, 'mrad'),
        Util.step('Dégagement moyen du terrain hc', 'hc = (hr + he) / 2 − d² / 102 − ht   (éq. 6, ht : altitude moyenne du terrain)', `hc = (${f1(p.heB)} + ${f1(p.heA)}) / 2 − ${f2(d)}² / 102 − ${f1(p.ht)}`, hc, 'm'),
        Util.step(
          'Paramètre d’infraréfraction vsr',
          'vsr = min[(dN75/50)^1,8 · exp(−hc / (2,5·√d)), vsr,limite]   avec vsr,limite = dN75 · d^1,5 · f^0,5 / 24 730   (éq. 8 et 9)',
          `dN75 = ${f1(p.dN75)} N/km · vsr,limite = ${Util.fmt(vsrLimit, 4)}`,
          vsr,
          ''
        ),
        Util.step(
          'Facteur d’occurrence des trajets multiples p0',
          'p0 = K · d^3,51 · (f² + 13)^0,447 · 10^(−0,376·tanh((hc − 147)/125) − 0,334·|εp|^0,39 − 0,00027·hL + 17,85·vsr)   (éq. 11)',
          `d = ${f2(d)} km · f = ${f2(f)} GHz · hL = ${f1(hL)} m`,
          p0,
          '%',
          p0 > 2000 ? 'Hors du domaine de la méthode (p0 ≤ 2 000, § 2.3.2) : résultat indicatif. Dégagement moyen hc faible et dN75 élevé : augmentez la hauteur des antennes.' : p0 > 10 ? 'Valeur élevée : bond long et bas, climat chaud et humide → évanouissements fréquents.' : ''
        ),
        Util.step(
          'Évanouissement dépassé pendant le mois le plus défavorable',
          A >= At ? 'pw = p0 · 10^(−A/10)   (A ≥ At = 25 + 1,2·log p0, éq. 13)' : 'A < At : méthode d’interpolation pour faibles profondeurs (éq. 14 à 18)',
          `A = marge = ${f1(A)} dB · At = ${f1(At)} dB`,
          pw,
          '%'
        ),
        Util.step('Conversion mois défavorable → année moyenne', 'p = pw / Q   (UIT-R P.841, Q1 = 2,85, β = 0,13 : P.530-19 § 2.3.4)', `pw = ${Util.fmt(pw, 5)} %`, pYear, '%'),
      ];
      return { K, eps, hL, hc, vsr, vsrLimit, p0, At, pwPct: pw, toYear: pw > 0 ? pYear / pw : 0, pYearPct: pYear, steps };
    },

    /**
     * Amélioration par diversité d'espace (UIT-R P.530 § 6.2.4, éq. 155 à 157).
     * @param {object} p p0 (%), dKm, fGHz, sM (écart vertical), marginDb, vDb (écart de gains)
     */
    spaceDiversity(p) {
      const P0 = p.p0 / 100;
      const eta = 1 - Math.exp(-0.2 * Math.pow(P0, 0.75));
      const k2 = Math.exp((-0.0004 * Math.pow(p.sM, 0.87) * Math.pow(p.fGHz, -0.12) * Math.pow(p.dKm, 0.48) * Math.pow(p.p0, -0.04)) / eta);
      const A = p.marginDb;
      const raw = ((100 * eta) / p.p0) * (1 - k2 * (1 - (p.p0 / (100 * eta)) * Math.pow(10, -A / 10))) * Math.pow(10, (A - p.vDb) / 10);
      const I = Util.clamp(raw, 1, 200);
      const steps = [
        Util.step('Activité des trajets multiples η', 'η = 1 − exp(−0,2 · P0^0,75)   avec P0 = p0 / 100', `P0 = ${Util.fmt(P0, 3)}`, eta, ''),
        Util.step(
          'Corrélation entre les deux antennes k²',
          'k² = exp(−0,0004 · S^0,87 · f^−0,12 · d^0,48 · p0^−0,04 / η)   (éq. 155)',
          `S = ${f1(p.sM)} m · f = ${f2(p.fGHz)} GHz · d = ${f2(p.dKm)} km`,
          k2,
          '',
          'Plus les antennes sont écartées, plus k² est faible : leurs évanouissements deviennent indépendants.'
        ),
        Util.step(
          'Facteur d’amélioration I',
          'I = (100η/p0)·[1 − k²·(1 − p0/(100η)·10^(−A/10))]·10^((A − V)/10)   (éq. 156)',
          `A = ${f1(A)} dB · V = |G1 − G2| = ${f1(p.vDb)} dB`,
          I,
          '',
          raw > 200 ? 'Plafonné à 200 (limite pratique).' : 'Le temps de coupure par trajets multiples est divisé par I.'
        ),
      ];
      return { P0, eta, k2, I, steps };
    },

    /**
     * Amélioration par diversité de fréquence 1 + 1 (UIT-R P.530-19 § 6.2.5.2, éq. 163, puis éq. 156 avec V = 0 :
     * mêmes antennes). Δf plafonné à 0,5 GHz ; domaine de validité 2 à 11 GHz et 30 à 70 km.
     * @param {object} p p0 (%), dKm, fGHz, dfGHz (écart de fréquences), marginDb
     */
    frequencyDiversity(p) {
      const P0 = p.p0 / 100;
      const eta = 1 - Math.exp(-0.2 * Math.pow(P0, 0.75));
      const df = Math.min(p.dfGHz, 0.5);
      const k2 = Math.exp((-0.07 / eta) * (df / p.fGHz)); // éq. 163
      const A = p.marginDb;
      const raw = ((100 * eta) / p.p0) * (1 - k2 * (1 - (p.p0 / (100 * eta)) * Math.pow(10, -A / 10))) * Math.pow(10, A / 10);
      const I = Util.clamp(raw, 1, 200);
      const hors = p.fGHz < 2 || p.fGHz > 11 || p.dKm < 30 || p.dKm > 70;
      const steps = [
        Util.step(
          'Corrélation des évanouissements entre les deux fréquences k²',
          'k²ns,f = exp(−(0,07/η)·(Δf/f)), Δf plafonné à 0,5 GHz   (UIT-R P.530-19, éq. 163)',
          `Δf = ${Util.fmt(p.dfGHz * 1000, 0)} MHz${p.dfGHz > 0.5 ? ' (0,5 GHz retenu)' : ''} · f = ${f2(p.fGHz)} GHz · η = ${Util.fmt(eta, 4)}`,
          k2,
          '',
          hors ? 'Hors du domaine de validité de l’éq. 163 (2 à 11 GHz, 30 à 70 km) : résultat indicatif.' : ''
        ),
        Util.step('Facteur d’amélioration I (diversité de fréquence)', 'I = (100η/p0)·[1 − k²·(1 − p0/(100η)·10^(−A/10))]·10^(A/10)   (éq. 156, V = 0)', `A = ${f1(A)} dB`, I, '', raw > 200 ? 'Plafonné à 200 (limite pratique).' : ''),
      ];
      return { P0, eta, k2, I, hors, fd: true, steps };
    },

    /**
     * Pourcentage annuel du temps où la pluie dépasse la marge (UIT-R P.530-19 § 2.4.1, éq. 32 à 36).
     */
    rainOutage(p) {
      const a001 = RadioPhysics.rainAttenuation(p.dKm, p.fGHz, p.r001, p.polarization).total;
      const C0 = p.fGHz >= 10 ? 0.12 + 0.4 * Math.pow(Math.log10(p.fGHz / 10), 0.8) : 0.12;
      const C1 = Math.pow(0.07, C0) * Math.pow(0.12, 1 - C0);
      const C2 = 0.855 * C0 + 0.546 * (1 - C0);
      const C3 = 0.139 * C0 + 0.043 * (1 - C0);
      const ap = (pp) => a001 * C1 * Math.pow(pp, -(C2 + C3 * Math.log10(pp)));
      let pct;
      if (a001 <= 0) pct = 0;
      else if (p.marginDb >= ap(0.001)) pct = 0.001 * Math.pow(10, -(p.marginDb - ap(0.001)) / 10);
      else if (p.marginDb <= ap(1)) pct = 1;
      else {
        let lo = Math.log10(0.001);
        let hi = 0;
        for (let i = 0; i < 50; i++) {
          const mid = (lo + hi) / 2;
          if (ap(Math.pow(10, mid)) > p.marginDb) lo = mid;
          else hi = mid;
        }
        pct = Math.pow(10, (lo + hi) / 2);
      }
      return {
        a001,
        pct,
        steps: [
          Util.step('Atténuation dépassée 0,01 % du temps', 'A0,01 = γ(R0,01) · d · r   (UIT-R P.530-19, éq. 33)', `R0,01 = ${f1(p.r001)} mm/h${p.r001Source ? ' (' + p.r001Source + ')' : ''}`, a001, 'dB'),
          Util.step(
            'Pourcentage annuel où la pluie dépasse la marge',
            'A_p / A0,01 = C1 · p^−(C2 + C3·log p)   (éq. 34), résolu pour A_p = marge',
            `marge = ${f1(p.marginDb)} dB · C1 = ${f2(C1)} · C2 = ${Util.fmt(C2, 3)} · C3 = ${Util.fmt(C3, 3)}`,
            pct,
            '%'
          ),
        ],
      };
    },

    /**
     * Disponibilité annuelle par modulation (trajets multiples + pluie, diversité d'espace éventuelle).
     * @param {object} p dKm, fGHz, polarization, heA, heB, dN1, r001, latDeg, rslClearDbm, noiseDbm,
     *   interferenceDbm (ou null), thresholds (table des seuils), maxModulation (id), acm,
     *   diversity { sM, vDb } ou null, objectivePct
     */
    computeAvailability(p) {
      const floor = Number.isFinite(p.interferenceDbm) ? 10 * Math.log10(Math.pow(10, p.noiseDbm / 10) + Math.pow(10, p.interferenceDbm / 10)) : p.noiseDbm;
      const maxIdx = Math.max(0, p.thresholds.findIndex((t) => t.id === p.maxModulation));
      const rows = p.thresholds.slice(0, maxIdx + 1).map((t) => {
        const margin = p.rslClearDbm + (t.deltaTxDb || 0) - (t.snr + floor); // fiche radio : puissance d'émission propre à la modulation
        const mp = p.p53019 ? RadioPhysics.multipathP53019(Object.assign({}, p.p53019, { dKm: p.dKm, fGHz: p.fGHz, heA: p.heA, heB: p.heB, marginDb: margin })) : RadioPhysics.multipathFading(Object.assign({}, p, { marginDb: margin }));
        const div = !p.diversity ? null : p.diversity.fdGHz ? RadioPhysics.frequencyDiversity({ p0: mp.p0, dKm: p.dKm, fGHz: p.fGHz, dfGHz: p.diversity.fdGHz, marginDb: margin }) : RadioPhysics.spaceDiversity({ p0: mp.p0, dKm: p.dKm, fGHz: p.fGHz, sM: p.diversity.sM, marginDb: margin, vDb: p.diversity.vDb });
        const multipathPct = mp.pYearPct / (div ? div.I : 1);
        const rn = RadioPhysics.rainOutage({ dKm: p.dKm, fGHz: p.fGHz, r001: p.r001, polarization: p.polarization, marginDb: margin, r001Source: p.r001Source });
        if (p.p53019 || p.modelesUit) {
          // Modèles UIT : probabilités d'interruption de la P.530-19 § 7 (trajets multiples P.530-17 si les cartes log K / dN75 manquent) (temps clair au mois le plus défavorable, pluie à l'année)
          const it = RadioPhysics.interruptionsP530({
            p0: mp.p0,
            pwPct: mp.pwPct,
            dKm: p.dKm,
            fGHz: p.fGHz,
            marginDb: margin,
            symbolRateMBd: p.symbolRateMBd,
            kn: Number.isFinite(t.kn) ? t.kn : p.kn,
            dualPol: !!p.dualPol,
            xpic: !!p.xpic,
            xpdgDb: p.xpdgDb,
            c0iDb: t.snr,
            xpifDb: p.xpifDb,
            div,
            rainPct: rn.pct,
            a001: rn.a001,
          });
          const totalU = margin <= 0 ? 100 : it.totalAnPct;
          return { id: t.id, capacityMbps: t.capacityMbps, thresholdDbm: t.snr + floor, margin, mp, div, it, multipathPct: it.clairAnPct, rainPct: it.pluieAnPct, rain: rn, totalPct: totalU, availPct: 100 - totalU, worstMonthPct: margin <= 0 ? 100 : it.totalMoisPct, downtimeS: (totalU / 100) * SECONDS_PER_YEAR };
        }
        // Marge négative : la modulation n'est jamais disponible, même par ciel clair
        const total = margin <= 0 ? 100 : Math.min(100, multipathPct + rn.pct);
        return { id: t.id, capacityMbps: t.capacityMbps, thresholdDbm: t.snr + floor, margin, mp, div, multipathPct, rainPct: rn.pct, rain: rn, totalPct: total, availPct: 100 - total, downtimeS: (total / 100) * SECONDS_PER_YEAR };
      });
      const nominal = rows[rows.length - 1];
      const link = p.acm !== false ? rows[0] : nominal;
      const objective = p.objectivePct || 99.99;
      const steps = [
        Util.step(
          `Marge pour la modulation de référence ${nominal.id}`,
          Number.isFinite(p.interferenceDbm) ? 'M = RSL ciel clair − (C/N requis + N ⊕ I)   (seuil dégradé par l’interférence)' : 'M = RSL ciel clair − seuil',
          `M = ${f2(p.rslClearDbm)} − (${f2(nominal.thresholdDbm)})`,
          nominal.margin,
          'dB'
        ),
      ]
        .concat(nominal.it ? nominal.mp.steps.filter((x) => !/^Conversion mois/.test(x.label)) : nominal.mp.steps)
        .concat(nominal.it ? (nominal.div ? nominal.div.steps : []).concat(nominal.it.stepsClair) : [])
        .concat(!nominal.it && nominal.div ? nominal.div.steps.concat([Util.step('Trajets multiples avec diversité', 'p_SD = p / I', `${Util.fmt(nominal.mp.pYearPct, 5)} / ${f1(nominal.div.I)}`, nominal.multipathPct, '%')]) : [])
        .concat(nominal.rain.steps)
        .concat(nominal.it ? nominal.it.stepsPluie : [])
        .concat(nominal.it ? [Util.step('Indisponibilité annuelle totale', 'p_total = p_temps clair (année, P.841) + p_précipitations   (UIT-R P.530-19 § 7)', `${Util.fmt(nominal.multipathPct, 5)} + ${Util.fmt(nominal.rainPct, 5)}`, nominal.totalPct, '%', `Soit ${RadioPhysics.downtimeText(nominal.downtimeS)} par an. Disponibilité = ${Util.fmt(nominal.availPct, 4)} % (objectif ${Util.fmt(objective, 3)} %). Mois le plus défavorable : ${Util.fmt(nominal.worstMonthPct, 4)} % d’interruption (pluie ramenée au mois par la P.841).`)] : [])
        .concat(nominal.it ? [] : [
          Util.step(
            'Indisponibilité annuelle totale',
            'p_total = p_trajets multiples + p_pluie',
            `${Util.fmt(nominal.multipathPct, 5)} + ${Util.fmt(nominal.rainPct, 5)}`,
            nominal.totalPct,
            '%',
            `Soit ${RadioPhysics.downtimeText(nominal.downtimeS)} par an. Disponibilité = ${Util.fmt(nominal.availPct, 4)} % (objectif ${Util.fmt(objective, 3)} %).`
          ),
        ]);
      return { rows, nominal, link, objective, meets: nominal.availPct >= objective, steps };
    },
    /** Durée lisible (s → « 12 min 30 s », « 3 h 05 min »). */
    downtimeText(sec) {
      const s = Math.round(sec);
      if (s < 60) return s + ' s';
      if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
      const m = Math.round(s / 60);
      return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
    },

    /* ---------------- Plan de fréquences et interférences ---------------- */

    FH_CHANNELS_PER_HALF,
    OFFAXIS_XPD_DB,
    /** Fréquence d'émission (GHz) d'un canal : demi-bande basse ou haute, canal n (1 à fhChannelCount). */
    fhChannelGHz(bandId, half, channelNo, channelMHz) {
      const band = RadioPhysics.getFhBand(bandId);
      const duplex = FH_DUPLEX_GHZ[band.id] || 0.3;
      const center = RadioPhysics.isEBand(band.id) ? EBAND_CENTER_GHZ : band.f;
      const count = RadioPhysics.fhChannelCount(band.id, channelMHz);
      const n = Util.clamp(Math.round(channelNo) || 1, 1, count);
      return center + (half === 'high' ? duplex / 2 : -duplex / 2) + ((n - (count + 1) / 2) * channelMHz) / 1000;
    },
    isEBand(bandId) {
      return bandId === '70' || bandId === '80';
    },
    /** Nombre de canaux par demi-bande : 8 au plus, sans chevauchement des deux demi-bandes. */
    fhChannelCount(bandId, channelMHz) {
      const id = RadioPhysics.getFhBand(bandId).id;
      const span = RadioPhysics.isEBand(id) ? EBAND_USABLE_MHZ : (FH_DUPLEX_GHZ[id] || 0.3) * 1000;
      return Util.clamp(Math.floor(span / channelMHz), 1, FH_CHANNELS_PER_HALF);
    },
    /**
     * Diagramme de rayonnement de référence d'une parabole (UIT-R F.699), gain hors axe en dBi.
     */
    dishOffAxisGainDbi(diameterM, fGHz, offDeg) {
      const lambda = RadioPhysics.wavelengthM(fGHz);
      const dl = diameterM / lambda;
      const gmax = RadioPhysics.dishGainDbi(diameterM, fGHz);
      const phi = Math.min(180, Math.abs(offDeg));
      const g1 = 2 + 15 * Math.log10(dl);
      const phiM = (20 / dl) * Math.sqrt(Math.max(gmax - g1, 0));
      if (phi < phiM) return gmax - 2.5e-3 * Math.pow(dl * phi, 2);
      if (dl > 100) {
        const phiR = 15.85 * Math.pow(dl, -0.6);
        if (phi < phiR) return g1;
        if (phi < 48) return 32 - 25 * Math.log10(phi);
        return -10;
      }
      const phiR = 100 / dl;
      if (phi < phiR) return g1;
      if (phi < 48) return 52 - 10 * Math.log10(dl) - 25 * Math.log10(phi);
      return 10 - 10 * Math.log10(dl);
    },
    /** Discrimination de filtrage selon l'écart de fréquence (MHz) et la largeur de canal (MHz). */
    nfd(deltaMHz, channelMHz) {
      const r = Math.abs(deltaMHz) / Math.max(channelMHz, 1);
      return NFD_TABLE.find((x) => r < x.maxRatio) || null;
    },
    /**
     * Niveau d'un brouilleur au récepteur (dBm).
     * @param {object} p txDbm, lossTxDb, diamTxM, offTxDeg, dKm, fGHz, diamRxM, offRxDeg, lossRxDb,
     *   nfdDb, xpdDb, rainDb
     */
    interferenceLevelDbm(p) {
      // gTxDbi / gRxDbi : gains hors axe déjà calculés (diagrammes du catalogue), sinon enveloppe UIT-R F.699
      const gTx = Number.isFinite(p.gTxDbi) ? p.gTxDbi : RadioPhysics.dishOffAxisGainDbi(p.diamTxM, p.fGHz, p.offTxDeg);
      const gRx = Number.isFinite(p.gRxDbi) ? p.gRxDbi : RadioPhysics.dishOffAxisGainDbi(p.diamRxM, p.fGHz, p.offRxDeg);
      const fsl = RadioPhysics.fslDb(p.dKm, p.fGHz);
      const gas = RadioPhysics.gasSpecificDbPerKm(p.fGHz) * p.dKm;
      const i = p.txDbm - p.lossTxDb + gTx - fsl - gas - (p.rainDb || 0) + gRx - p.lossRxDb - p.nfdDb - p.xpdDb;
      return { iDbm: i, gTx, gRx, fsl };
    },
    /** Somme de puissances (dBm). */
    sumDbm(list) {
      const s = list.reduce((a, v) => a + Math.pow(10, v / 10), 0);
      return s > 0 ? 10 * Math.log10(s) : -Infinity;
    },

    /* ---------------- Bilan de liaison complet ---------------- */

    /**
     * Bilan de liaison FH ou BLR avec pluie, gaz, diffraction, dépointage, ACM et XPIC.
     * @param {object} p
     *   kind 'FH' | 'BLR', fGHz, distanceKm, txPowerDbm,
     *   gTxDbi, gRxDbi, lossTxDb, lossRxDb (guides d'onde / branchement),
     *   rainMmH, polarization 'V' | 'H',
     *   channelMHz, nfDb, maxModulation (id), acm (bool),
     *   dualPol (bool, transmission V+H co-canal), xpic (bool),
     *   diffractionLossDb, pointingLossDb, extraLossDb, extraLossLabel ;
     *   recalageDb (facultatif : correction mesure − calcul du modèle recalé sur des mesures de terrain, ajoutée au RSL) ;
     *   fiche radio du constructeur (FH) : radioRx (modulations du récepteur : id, bits, seuilDbm,
     *   debitMbps, kn), deltaTxDb ({ id : écart de puissance d'émission / modulation de référence }),
     *   xpifDb (XPIF de la fiche)
     */
    computeLinkBudget(p) {
      const kind = p.kind === 'BLR' ? 'BLR' : 'FH';
      const steps = [];
      const lossTx = p.lossTxDb || 0;
      const lossRx = p.lossRxDb || 0;
      const diff = p.diffractionLossDb || 0;
      const pointing = p.pointingLossDb || 0;
      const extra = p.extraLossDb || 0;
      const rainRate = p.rainMmH || 0;
      const pol = p.polarization === 'H' ? 'H' : 'V';

      // 1. PIRE
      const eirp = p.txPowerDbm - lossTx + p.gTxDbi;
      steps.push(
        Util.step(
          "PIRE (Puissance Isotrope Rayonnée Équivalente)",
          'PIRE = Ptx − Lbranch,tx + Gtx',
          `PIRE = ${f1(p.txPowerDbm)} − ${f1(lossTx)} + ${f2(p.gTxDbi)}`,
          eirp,
          'dBm'
        )
      );

      // 2. FSL
      const fsl = RadioPhysics.fslDb(p.distanceKm, p.fGHz);
      steps.push(RadioPhysics.fslStep(p.distanceKm, p.fGHz));

      // 3. Gaz
      // p.atmosphere (modèles UIT) : { pHpa (air sec), TK, rho, sources } au centre du trajet → UIT-R P.676-13 raie par raie
      const gz = p.atmosphere ? Object.assign(RadioPhysics.gazP676(p.fGHz, p.atmosphere.pHpa, p.atmosphere.TK, p.atmosphere.rho), p.atmosphere) : null;
      const gasSpec = gz ? gz.gamma : RadioPhysics.gasSpecificDbPerKm(p.fGHz);
      const gas = gasSpec * p.distanceKm;
      if (gz)
        steps.push(
          Util.step(
            'Absorption atmosphérique (O₂ + vapeur d’eau)',
            'A_gaz = (γo + γw) × d   (UIT-R P.676-13, annexe 1, raie par raie)',
            `γo = ${Util.fmt(gz.gamma0, 4)} · γw = ${Util.fmt(gz.gammaw, 4)} dB/km (p = ${f1(gz.pHpa)} hPa, T = ${f1(gz.TK)} K, ρ = ${f1(gz.rho)} g/m³${gz.sources ? ' : ' + gz.sources : ''}) · d = ${f2(p.distanceKm)} km`,
            gas,
            'dB'
          )
        );
      else
        steps.push(
          Util.step(
            'Absorption atmosphérique (O₂ + vapeur d’eau)',
            'A_gaz = γ_gaz × d',
            `A_gaz = ${Util.fmt(gasSpec, 3)} × ${f2(p.distanceKm)}`,
            gas,
            'dB'
          )
        );

      // 4. Pluie
      const rain = RadioPhysics.rainAttenuation(p.distanceKm, p.fGHz, rainRate, pol);
      steps.push(...rain.steps);

      // 5. Pertes additionnelles
      if (diff > 0.01) {
        steps.push(Util.step('Perte de diffraction (obstacle dans Fresnel)', 'A_diff (voir profil)', '', diff, 'dB'));
      }
      if (pointing > 0.01) {
        steps.push(Util.step("Perte de dépointage d'antenne", 'L = 12·(Δθ/θ3dB)²', '', pointing, 'dB'));
      }
      if (extra > 0.01) {
        steps.push(Util.step(p.extraLossLabel || 'Pertes additionnelles', '', '', extra, 'dB'));
      }
      // Modèle recalé sur des mesures de terrain : C = a + b·log(d) (écart mesure − calcul), ajoutée au niveau reçu
      const recal = p.recalage && Number.isFinite(p.recalage.correctionDb) ? p.recalage.correctionDb : 0;
      if (p.recalage) steps.push(Util.step('Correction du modèle recalé sur les mesures', p.recalage.formule, p.recalage.substitution, recal, 'dB', p.recalage.note || ''));

      // 6. RSL (une panne cachée ajoute une perte non affichée : seul l'écart mesure / calcul est visible)
      // hidden > 0 : perte d'une panne cachée ; < 0 possible en recette réaliste (réseau réel meilleur que le calcul)
      const hidden = Number.isFinite(p.hiddenLossDb) ? p.hiddenLossDb : 0;
      const pathLossClear = fsl + gas + diff + pointing + extra - recal;
      const rslCalcClear = eirp - pathLossClear + p.gRxDbi - lossRx;
      const rslClear = rslCalcClear - hidden;
      const rsl = rslClear - rain.total;
      steps.push(
        Util.step(
          Math.abs(hidden) > 0.3 ? 'Niveau de réception RSL calculé' : 'Niveau de réception RSL',
          'RSL = PIRE − FSL − A_gaz − A_pluie − A_autres + Grx − Lbranch,rx',
          `RSL = ${f2(eirp)} − ${f2(fsl)} − ${f2(gas)} − ${f2(rain.total)} − ${f2(diff + pointing + extra)} + ${f2(p.gRxDbi)} − ${f1(lossRx)}`,
          rsl + hidden,
          'dBm'
        )
      );
      if (Math.abs(hidden) > 0.3) {
        steps.push(
          Util.step(
            'RSL mesuré sur l’équipement de réception',
            'lecture de l’AGC / de l’interface de supervision',
            `écart avec le calcul : ${hidden > 0 ? '−' : '+'}${f1(Math.abs(hidden))} dB`,
            rsl,
            'dBm',
            hidden > 3
              ? 'Le niveau mesuré est inférieur au calcul : une anomalie est à localiser (équipement, branchement, câblage, pointage…).'
              : 'Valeur réelle lue sur l’équipement : à comparer au calcul dans la fiche de recette.'
          )
        );
      }

      // 7. Bruit et SNR
      const rs = RadioPhysics.symbolRateMsps(p.channelMHz, kind);
      const noise = RadioPhysics.noiseFloorDbm(p.channelMHz, p.nfDb, kind);
      steps.push(
        Util.step(
          'Bruit thermique du récepteur',
          'N = −174 + 10·log(B) + NF   (B = débit symbole en Hz)',
          `N = −174 + 10·log(${f2(rs)}·10⁶) + ${f1(p.nfDb)}`,
          noise,
          'dBm'
        )
      );
      const snr = rsl - noise;
      steps.push(Util.step('Rapport signal/bruit', 'C/N = RSL − N', `C/N = ${f2(rsl)} − (${f2(noise)})`, snr, 'dB'));

      // 8. Interférence de polarisation croisée (double polarisation co-canal)
      let sinr = snr;
      let xpdDb = null;
      let ciXpolDb = null;
      const xpif = Number.isFinite(p.xpifDb) ? p.xpifDb : XPIC_IMPROVEMENT_DB;
      if (p.dualPol) {
        const xpdAnt = Number.isFinite(p.xpdAntenneDb) ? p.xpdAntenneDb : ANTENNA_XPD_DB;
        xpdDb = RadioPhysics.xpdUnderRainDb(p.fGHz, rain.total, xpdAnt);
        ciXpolDb = xpdDb + (p.xpic ? xpif : 0);
        steps.push(
          Util.step(
            'Découplage de polarisation (XPD) sous la pluie',
            'XPD = U − V·log(A_pluie)   (UIT-R P.530), plafonné à XPD antenne',
            (rain.total > 1 ? `A_pluie = ${f2(rain.total)} dB` : 'Ciel clair : XPD = XPD de l’antenne') + (Number.isFinite(p.xpdAntenneDb) ? ` · XPD antenne = ${f1(p.xpdAntenneDb)} dB (diagramme du constructeur)` : ''),
            xpdDb,
            'dB'
          ),
          Util.step(
            p.xpic ? 'C/I polarisation croisée après XPIC' : 'C/I polarisation croisée (XPIC désactivé !)',
            p.xpic ? 'C/I = XPD + XPIF (gain XPIC)' : 'C/I = XPD',
            p.xpic ? `C/I = ${f2(xpdDb)} + ${f1(xpif)}${Number.isFinite(p.xpifDb) ? ' (XPIF de la fiche radio)' : ''}` : `C/I = ${f2(xpdDb)}`,
            ciXpolDb,
            'dB'
          )
        );
        sinr = RadioPhysics.combineSnrDb(snr, ciXpolDb);
        steps.push(
          Util.step('Rapport signal/(bruit + interférence)', 'C/(N+I) = −10·log(10^(−C/N/10) + 10^(−C/I/10))', '', sinr, 'dB')
        );
      }

      // 8b. Interférence externe (plan de fréquences)
      let ciExtDb = null;
      if (Number.isFinite(p.interferenceDbm)) {
        ciExtDb = rsl - p.interferenceDbm;
        steps.push(
          Util.step(
            p.brouillage ? p.brouillage.libelle : 'Brouillage par d’autres liaisons (plan de fréquences)',
            p.brouillage ? p.brouillage.formule : 'I = Σ des brouilleurs (voir tableau des interférences) ; C/I = RSL − I',
            `C/I = ${f2(rsl)} − (${f2(p.interferenceDbm)})`,
            ciExtDb,
            'dB',
            ciExtDb < 30 ? 'C/I inférieur à 30 dB : les modulations élevées sont dégradées.' : 'C/I suffisant (≥ 30 dB).'
          )
        );
        sinr = RadioPhysics.combineSnrDb(sinr, ciExtDb);
        steps.push(Util.step('Rapport signal/(bruit + interférences)', 'C/(N+I) = −10·log(10^(−C/N/10) + 10^(−C/I/10))', '', sinr, 'dB'));
      }
      // 8c. Brouillage d'une panne cachée (panneau actif décalibré : zéros du précodage déplacés) : jamais affiché,
      // seuls ses symptômes (modulation, débit) sont visibles
      const ciCacheDb = Number.isFinite(p.hiddenCiDb) ? p.hiddenCiDb : null;
      if (ciCacheDb !== null) sinr = RadioPhysics.combineSnrDb(sinr, ciCacheDb);

      // 9. Choix de la modulation (ACM)
      // Fiche radio du constructeur (p.radioRx) : seuils, débits et puissance d'émission par modulation
      const thresholds = p.radioRx
        ? RadioPhysics.thresholdTableFiche(p.radioRx, p.channelMHz, noise, p.deltaTxDb)
        : p.deltaTxDb // récepteur générique, émetteur décrit par une fiche : seulement l'écart de puissance par modulation
        ? RadioPhysics.thresholdTable(p.channelMHz, p.nfDb, kind).map((t) => (Number.isFinite(p.deltaTxDb[t.id]) && p.deltaTxDb[t.id] !== 0 ? Object.assign(t, { deltaTxDb: p.deltaTxDb[t.id] }) : t))
        : RadioPhysics.thresholdTable(p.channelMHz, p.nfDb, kind);
      const maxIdx = Math.max(
        0,
        thresholds.findIndex((m) => m.id === p.maxModulation)
      );
      const maxMod = thresholds[maxIdx];
      // C/(N+I) d'une modulation émise plus fort (ou moins fort) que la modulation de référence
      const sinrDe = (t) => (t.deltaTxDb ? RadioPhysics.combineSnrDb(snr + t.deltaTxDb, ciXpolDb, ciExtDb === null ? null : ciExtDb + t.deltaTxDb, ciCacheDb === null ? null : ciCacheDb + t.deltaTxDb) : sinr);
      if (p.radioRx)
        steps.push(
          Util.step(
            'Seuils de réception de la fiche du constructeur',
            'C/N requis = Seuil (TEB 10⁻⁶, fiche) − N',
            `${maxMod.id} : C/N = ${f1(maxMod.thresholdDbm)} − (${f2(noise)})${thresholds.some((t) => t.deltaTxDb) ? ' · puissance d’émission propre à chaque modulation (fiche) : ' + thresholds.filter((t) => t.deltaTxDb).map((t) => `${t.id} ${t.deltaTxDb > 0 ? '+' : '−'}${f1(Math.abs(t.deltaTxDb))} dB`).join(', ') : ''}`,
            maxMod.snr,
            'dB'
          )
        );
      let activeIdx = -1;
      if (p.acm !== false) {
        for (let i = maxIdx; i >= 0; i--) {
          if (sinrDe(thresholds[i]) >= thresholds[i].snr) {
            activeIdx = i;
            break;
          }
        }
      } else if (sinrDe(maxMod) >= maxMod.snr) {
        activeIdx = maxIdx;
      }
      const active = activeIdx >= 0 ? thresholds[activeIdx] : null;
      const polFactor = p.dualPol ? 2 : 1;
      const capacity = active ? active.capacityMbps * polFactor : 0;
      const maxCapacity = maxMod.capacityMbps * polFactor;

      // Marges
      const dTx = (t) => t.deltaTxDb || 0;
      const fadeMarginRef = rslClear + dTx(maxMod) - maxMod.thresholdDbm; // marge au fading ciel clair (modulation de référence)
      const marginActive = active ? rsl + dTx(active) - active.thresholdDbm : rsl + dTx(thresholds[0]) - thresholds[0].thresholdDbm;
      const marginToCut = rsl + dTx(thresholds[0]) - thresholds[0].thresholdDbm; // marge restante avant coupure (QPSK)
      steps.push(
        Util.step(
          'Marge au fading (ciel clair, modulation de référence ' + maxMod.id + ')',
          'M = RSL_ciel clair − Seuil_réf',
          `M = ${f2(rslClear)} − (${f2(maxMod.thresholdDbm)})`,
          fadeMarginRef,
          'dB',
          fadeMarginRef >= 25 ? 'Objectif typique ≥ 25 dB atteint.' : 'Marge inférieure à l’objectif typique de 25 dB.'
        )
      );

      let status;
      if (!active) status = 'down';
      else if (activeIdx < maxIdx) status = 'degraded';
      else status = 'optimal';

      if (active) {
        steps.push(
          Util.step(
            'Modulation active ' + (p.acm !== false ? '(ACM)' : '(fixe)'),
            'plus haute modulation telle que C/(N+I) ≥ C/N requis',
            `${f2(sinrDe(active))} dB ≥ ${f1(active.snr)} dB requis pour ${active.id}${active.deltaTxDb ? ` (émission ${active.deltaTxDb > 0 ? '+' : '−'}${f1(Math.abs(active.deltaTxDb))} dB dans cette modulation)` : ''}`,
            capacity,
            'Mbit/s',
            [p.dualPol ? 'Capacité doublée : deux polarisations (V+H) sur le même canal.' : '', p.radioRx ? 'Débit de la fiche du constructeur.' : ''].filter(Boolean).join(' ')
          )
        );
      } else {
        steps.push(
          Util.step(
            'Liaison coupée',
            'C/(N+I) < C/N requis ' + (p.acm !== false ? 'en QPSK' : 'pour la modulation fixe'),
            `${f2(p.acm !== false ? sinrDe(thresholds[0]) : sinrDe(maxMod))} dB < ${f1(p.acm !== false ? thresholds[0].snr : maxMod.snr)} dB`,
            0,
            'Mbit/s'
          )
        );
      }

      return {
        kind,
        eirp,
        fsl,
        gas,
        ...(gz ? { gaz: gz } : {}), // modèles UIT : détail P.676 (γo, γw, p, T, ρ, sources)
        rain: rain.total,
        rainGamma: rain.gamma,
        rainDeff: rain.deff,
        diffraction: diff,
        pointing,
        extra,
        rslClear,
        rsl,
        rslCalc: rsl + hidden,
        hiddenLossDb: hidden,
        noise,
        snr,
        xpdDb,
        ciXpolDb,
        ciExtDb,
        interferenceDbm: Number.isFinite(p.interferenceDbm) ? p.interferenceDbm : null,
        sinr,
        thresholds,
        maxModulation: maxMod,
        activeModulation: active,
        capacityMbps: capacity,
        maxCapacityMbps: maxCapacity,
        fadeMarginRef,
        marginActive,
        marginToCut,
        status,
        steps,
      };
    },

    /**
     * Analyse complète d'un bond FH : profil + Fresnel + bilan.
     * @param {object} p  Paramètres de computeLinkBudget + siteA, siteB, obstacles, k.
     */
    analyzeHop(p) {
      const profile = RadioPhysics.buildProfile({
        distanceKm: p.distanceKm,
        fGHz: p.fGHz,
        k: p.k,
        siteA: p.siteA,
        siteB: p.siteB,
        obstacles: p.obstacles,
        samples: p.samples,
      });
      const budget = RadioPhysics.computeLinkBudget(Object.assign({}, p, { diffractionLossDb: profile.diffractionLossDb }));
      return { profile, budget };
    },

    /** Couleur d'état d'un faisceau (vert / orange / rouge). */
    statusColor(status) {
      return { optimal: '#22c55e', degraded: '#f59e0b', down: '#ef4444' }[status] || '#94a3b8';
    },
    statusLabel(status) {
      return { optimal: 'ACM optimal', degraded: 'Repli de modulation', down: 'Coupure' }[status] || 'Inconnu';
    },
  };

  MBV.RadioPhysics = RadioPhysics;
})(typeof window !== 'undefined' ? window : globalThis);
