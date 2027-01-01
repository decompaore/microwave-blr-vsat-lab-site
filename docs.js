/* =====================================================================
 * MicroWave, BLR & VSAT Lab — docs.js
 *
 * Documentation embarquée, organisée par rubriques (modèle OptiSim FTTx Lab) :
 *   1. Guide de l'utilisateur        (comment se servir du simulateur)
 *   2. Instruments et mesures        (bilan, profil, pointage, ping, voyants)
 *   3. Fiches d'ingénierie           (méthodes FH, BLR, VSAT, IP, pannes)
 *   4. Cours FH, BLR, VSAT & IP      (chapitres de MBV.Course, labs.js)
 *   5. Aide-mémoire                  (formules, glossaire)
 *
 * Interface : MBV.Docs = { groups, chapters, find(id) }.
 * Chaque chapitre : { id, group, title, intro?, sections: [{ id, title, html }] }.
 * Liens internes dans le HTML : <a href="#" data-doc="chapitre" data-sec="section">.
 *
 * Passages réservés à l'enseignant : docs-enseignant.js (version enseignant seulement), repérés
 * dans les gabarits par <!--ens:nom--> ; sections et chapitres de l'enseignant ajoutés par build().
 * ===================================================================== */
(function (global) {
  'use strict';
  const MBV = (global.MBV = global.MBV || {});

  const G_GUIDE = 'Guide de l’utilisateur';
  const G_MESURES = 'Instruments et mesures';
  const G_FICHES = 'Fiches d’ingénierie FH, BLR, VSAT';
  const G_COURS = 'Cours FH, BLR, VSAT & Microwave IP';
  const G_MEMO = 'Aide-mémoire';
  const G_PRINT = 'Supports imprimables';
  const GROUPS = [G_GUIDE, G_MESURES, G_FICHES, G_COURS, G_MEMO, G_PRINT];

  const kbd = (k) => `<kbd>${k}</kbd>`;
  const link = (chap, sec, txt) => `<a href="#" data-doc="${chap}"${sec ? ` data-sec="${sec}"` : ''}>${txt}</a>`;

  /* --- Figure : les zones de l'écran --- */
  const FIG_ECRAN = `<figure><svg viewBox="0 0 640 330" width="640" font-family="Segoe UI, sans-serif" font-size="12">
    <rect x="10" y="10" width="620" height="40" rx="6" fill="#16213a" stroke="#22d3ee"/>
    <text x="22" y="35" fill="#e2e8f0" font-weight="bold">① Barre supérieure</text>
    <text x="170" y="35" fill="#a9b8d3">Nouveau · Ouvrir · Sauvegarder · Modes · Pluie · TP · Examen · Documentation</text>
    <rect x="10" y="58" width="130" height="230" rx="6" fill="#111a2e" stroke="#a78bfa"/>
    <text x="75" y="80" fill="#e2e8f0" font-weight="bold" text-anchor="middle">② Boîte à outils</text>
    <text x="75" y="102" fill="#a9b8d3" text-anchor="middle">Sites &amp; obstacles</text>
    <text x="75" y="120" fill="#a9b8d3" text-anchor="middle">FH · BLR · VSAT · D2D</text>
    <text x="75" y="138" fill="#a9b8d3" text-anchor="middle">Réseau IP / MPLS</text>
    <rect x="148" y="58" width="322" height="26" rx="4" fill="#16213a" stroke="#334155"/>
    <text x="158" y="76" fill="#a9b8d3">Outils : V · L · F · P · C · Suppr · orage · zoom</text>
    <rect x="148" y="90" width="322" height="140" rx="6" fill="#070c17" stroke="#22c55e"/>
    <text x="309" y="150" fill="#e2e8f0" font-weight="bold" text-anchor="middle">③ Canevas</text>
    <text x="309" y="170" fill="#a9b8d3" text-anchor="middle">segment spatial en haut, terrestre en bas</text>
    <line x1="190" y1="205" x2="300" y2="205" stroke="#22c55e" stroke-width="3"/><line x1="300" y1="205" x2="420" y2="205" stroke="#f59e0b" stroke-width="3"/>
    <rect x="148" y="236" width="322" height="52" rx="6" fill="#111a2e" stroke="#334155"/>
    <text x="309" y="258" fill="#e2e8f0" text-anchor="middle">Journal · Console ping · Flux</text>
    <rect x="478" y="58" width="152" height="230" rx="6" fill="#111a2e" stroke="#f472b6"/>
    <text x="554" y="80" fill="#e2e8f0" font-weight="bold" text-anchor="middle">④ Inspecteur</text>
    <text x="554" y="102" fill="#a9b8d3" text-anchor="middle">Paramètres</text>
    <text x="554" y="120" fill="#a9b8d3" text-anchor="middle">Bilan de liaison</text>
    <text x="554" y="138" fill="#a9b8d3" text-anchor="middle">Profil &amp; Fresnel</text>
    <text x="554" y="156" fill="#a9b8d3" text-anchor="middle">Réseau</text>
    <rect x="10" y="296" width="620" height="24" rx="4" fill="#16213a" stroke="#334155"/>
    <text x="22" y="312" fill="#a9b8d3">Barre d’état : mode · équipements et liens · santé du réseau · coordonnées · fichier · version</text>
  </svg><figcaption>Les quatre zones de l’écran et la barre d’état.</figcaption></figure>`;

  /* =================================================================
   * 1. GUIDE DE L'UTILISATEUR
   * ================================================================= */
  const GUIDE = [
    {
      id: 'guide',
      group: G_GUIDE,
      title: 'Prise en main de l’interface',
      intro: `<p><b>MicroWave, BLR &amp; VSAT Lab</b> est un laboratoire virtuel de transmissions hertziennes : faisceaux hertziens (FH), boucle locale radio (BLR) et liaisons satellitaires (VSAT), avec le réseau IP/MPLS qu’elles transportent. Il fonctionne dans le navigateur, sans installation ni connexion Internet.</p>`,
      sections: [
        {
          id: 'ecran',
          title: 'Les quatre zones de l’écran',
          html: `${FIG_ECRAN}
            <ol><li><b>Barre supérieure</b> : fichiers (Nouveau, Ouvrir, Sauvegarder, export image), thème clair / sombre (◐), choix du <b>mode de travail</b>, curseur de <b>pluie</b> (0 à 100 mm/h), fenêtres <b>Travaux Pratiques (TP)</b>, <b>Examen</b> et <b>Documentation</b> (à droite ; « Doc » sur un écran étroit ou avec un zoom du navigateur, la barre passant au besoin sur deux lignes). Pendant une épreuve, la barre affiche aussi l’apprenant, le temps restant, <b>Consignes</b>, <b>Ma copie</b> et <b>Rendre ma copie</b>.</li>
            <li><b>Boîte à outils</b> (à gauche) : les équipements, classés par famille. Le champ « Rechercher… » filtre la liste.</li>
            <li><b>Canevas</b> (au centre) : le plan du réseau. La barre d’outils du canevas donne les outils (sélection, liaison, flux, ping, panne, suppression), l’échelle du plan et le zoom. En dessous : le <b>journal d’événements</b>, la <b>console</b> (ping / traceroute) et le tableau des <b>flux de trafic</b>.</li>
            <li><b>Inspecteur</b> (à droite) : les réglages de l’élément sélectionné et ses analyses, en quatre onglets : <b>Paramètres</b>, <b>Bilan de liaison</b>, <b>Profil &amp; Fresnel</b>, <b>Réseau</b>.</li></ol>
            <p>Sans sélection, l’onglet Paramètres affiche les <b>réglages du projet</b> : titre, origine géographique du plan, climat et objectif de disponibilité, interférences entre bonds, altitudes du terrain.</p>`,
        },
        {
          id: 'modes',
          title: 'Les modes de travail',
          html: `<table><tr><th>Mode</th><th>Usage</th></tr>
            <tr><td><b>Conception RF/IP</b></td><td>Poser, relier, déplacer et paramétrer les équipements ; lire les bilans et le profil.</td></tr>
            <tr><td><b>Météo &amp; Propagation</b></td><td>La pluie est dessinée sur le plan et les atténuations sont affichées. Bouton <b>« Simuler un orage »</b> : la pluie monte de 0 à 100 mm/h puis redescend, et l’on voit la modulation adaptative (ACM) se replier puis remonter.</td></tr>
            <tr><td><b>Dépannage</b> <small>(version apprenant)</small></td><td>Voyants des équipements, <b>interventions</b> sur site (remplacer, repointer, refaire un branchement, reprendre un câble) et outil « Panne » (${kbd('C')}) pour couper un lien ou arrêter un équipement (test de résilience). Voir ${link('guide-depannage', '', 'Le mode Dépannage')}.</td></tr>
            <!--ens:modes--></table>
            <p>Couleurs des liaisons radio : <span style="color:#22c55e">vert</span> = modulation maximale (ACM optimal), <span style="color:#f59e0b">orange</span> = repli de modulation (pluie, dépointage, obstacle…), <span style="color:#ef4444">rouge</span> = coupure. Les câbles Ethernet et fibre sont gris ; un lien RPL bloqué par l’anneau ERPS est en pointillés.</p>`,
        },
        {
          id: 'canevas',
          title: 'Se déplacer sur le plan',
          html: `<ul><li><b>Molette</b> : zoom autour du pointeur ; boutons ＋ / − ou touches ${kbd('+')} ${kbd('−')} ; ${kbd('0')} = tout afficher.</li>
            <li><b>Glisser le fond</b> du canevas : déplacer la vue.</li>
            <li><b>Échelle</b> (barre du canevas) : distance représentée par un carreau de la grille, de 0,25 à 10 km. Les distances des liaisons sont mesurées sur le plan : changer l’échelle change les longueurs de tous les bonds.</li>
            <li><b>Échelle graphique et nord</b> (en bas à droite du plan) : barre de longueur ronde (1, 2 ou 5 × 10ⁿ m ou km) adaptée au zoom, en quatre segments alternés comme sur une carte, et flèche du nord (le plan est toujours orienté au nord géographique).</li>
            <li>La barre d’état affiche les <b>coordonnées géographiques</b> du pointeur (le plan est placé sur la Terre par son origine et son échelle, ou par les sites en coordonnées réelles) : <b>cliquez dessus</b> pour passer des degrés, minutes, secondes (12°21'54,3" N · 1°31'12,0" W, par défaut) aux degrés décimaux, à l’<b>UTM</b> (zone, bande, est et nord en mètres, WGS 84) et aux coordonnées du plan en km ; le choix est mémorisé sur le poste. S’y ajoutent l’<b>altitude du terrain</b> sous le pointeur, lue dans les tuiles d’altitudes du poste (${link('guide-fichiers', 'mnt', 'Altitudes du terrain')}), et, si un site est sélectionné, la <b>distance et l’azimut</b> depuis ce site (géodésiques, WGS 84). Le haut du canevas représente le <b>segment spatial</b> (satellites), le bas le <b>segment terrestre</b>.</li>
            <li><b>Règle</b> (bouton de la barre du canevas, touche ${kbd('R')}) : cliquez un premier point puis un second, sur le fond ou sur un site (qui est alors accroché : position, altitude du sol, hauteur du pylône). La ligne affiche la distance et les azimuts aller et retour, et la fenêtre <b>Profil rapide</b> trace le profil entre les deux points avant même de poser des pylônes : relief réel lu dans les tuiles d’altitudes (sinon sol plat et obstacles dessinés ; avec les tuiles, les collines dessinées sont écartées, immeubles et forêts gardés), courbure de la Terre, ligne de visée, 1<sup>re</sup> zone de Fresnel et 60 % de son rayon, dégagement minimal et perte de diffraction. Hauteurs des deux extrémités, fréquence et facteur k (4/3, 1, 2/3, 0,5) sont modifiables. C’est un calcul indicatif : rien n’est créé ni modifié dans le projet. ${kbd('Échap')} quitte la règle.</li>
            <li><b>Apprendre à lire la carte</b> : tutoriel <b>T6 « Lire la carte »</b> (15 min : relief, courbes, coordonnées UTM, quadrillage, règle, export) puis <b>TP 26</b> (choisir l’emplacement d’un relais sur l’île d’exercice).</li>
            <li><b>Voir le réseau en 3D</b> : tutoriel <b>T7 « Le réseau en 3D »</b> (15 min : vue 3D, exagération, bulle d’un bond, zone de Fresnel et point critique, survol, image).</li>
            <li><b>Antennes actives</b> : tutoriel <b>T8 « Une antenne active Massive MIMO »</b> (15 min) puis <b>TP 27</b>.</li>
            <li><b>Carte de couverture</b> : tutoriel <b>T9 « La carte de couverture »</b> (15 min) puis <b>TP 28</b>.</li></ul>`,
        },
        {
          id: 'adapter',
          title: 'Adapter l’écran et retrouver son travail',
          html: `<ul><li><b>Thème clair / sombre</b> : bouton <b>◐</b> de la barre supérieure. Le choix est mémorisé sur le poste. Le thème clair convient aux salles lumineuses, aux vidéoprojecteurs et aux captures pour un compte rendu ; le schéma du dossier technique est toujours dessiné en clair.</li>
            <li><b>Panneaux redimensionnables</b> : tirez le <b>bord intérieur</b> de la boîte à outils ou de l’inspecteur pour les élargir, et le <b>bord supérieur</b> de la console pour l’agrandir. Double-clic sur le bord : taille par défaut. Les tailles sont mémorisées sur le poste.</li>
            <li><b>Session restaurée</b> : le réseau du canevas, la vue, le mode et le TP en cours (avec son étape) sont enregistrés automatiquement sur le poste. À la réouverture, le travail reprend là où il s’était arrêté (message « Session restaurée » dans le journal). <b>Nouveau</b> repart d’une page blanche.</li></ul>
            <div class="warning">La session restaurée dépend du navigateur et du compte : elle ne remplace pas la <b>sauvegarde</b> (${kbd('Ctrl')} + ${kbd('S')}), seule à pouvoir être rouverte sur un autre poste ou rendue au professeur. Pendant un examen, la session n’est pas enregistrée : l’examen a sa propre reprise.</div>`,
        },
        {
          id: 'raccourcis',
          title: 'Raccourcis clavier',
          html: `<table><tr><th>Touche</th><th>Action</th></tr>
            <tr><td>${kbd('V')}</td><td>Sélection / déplacement</td></tr>
            <tr><td>${kbd('L')}</td><td>Relier deux équipements</td></tr>
            <tr><td>${kbd('F')}</td><td>Créer un flux de trafic entre deux terminaux</td></tr>
            <tr><td>${kbd('P')}</td><td>Ping / traceroute entre deux terminaux</td></tr>
            <tr><td>${kbd('R')}</td><td>Règle : distance, azimut et profil rapide entre deux points de la carte</td></tr>
            <tr><td>${kbd('C')}</td><td>Couper / rétablir un lien, ou mettre un équipement en panne / le remettre en service (mode Dépannage ou Diagnostic)</td></tr>
            <tr><td>${kbd('Suppr')}</td><td>Supprimer la sélection</td></tr>
            <tr><td>${kbd('Échap')}</td><td>Abandonner l’outil en cours, fermer une fenêtre</td></tr>
            <tr><td>${kbd('Ctrl')} + ${kbd('Z')} / ${kbd('Ctrl')} + ${kbd('Y')}</td><td>Annuler / rétablir</td></tr>
            <tr><td>${kbd('Ctrl')} + ${kbd('S')}</td><td>Sauvegarder la topologie (JSON) ; pendant un examen : <b>Rendre ma copie</b></td></tr>
            <tr><td>${kbd('+')} ${kbd('−')} ${kbd('0')}</td><td>Zoom avant, arrière, tout afficher</td></tr></table>`,
        },
        {
          id: 'etat',
          title: 'Barre d’état, journal et console',
          html: `<ul><li><b>Barre d’état</b> (en bas) : mode courant, nombre d’équipements et de liens, <b>santé du réseau</b> (liaisons en service, dégradées, coupées), coordonnées du pointeur (cliquez pour changer de format : degrés-minutes-secondes, décimal, UTM, plan), altitude du terrain, distance depuis le site sélectionné, nom du fichier et <b>version</b> utilisée (apprenant ou enseignant).</li>
            <li><b>Journal d’événements</b> : chaque action et chaque changement d’état (coupure, repli de modulation, basculement d’anneau…) y est horodaté.</li>
            <li><b>Console</b> : résultat des ping et traceroute.</li>
            <li><b>Flux de trafic</b> : chaque flux créé, son chemin, son débit et son état.</li>
            <li>Le bouton ▾ réduit ou agrandit la zone ; « Effacer » vide l’onglet affiché.</li></ul>`,
        },
        {
          id: 'auteur',
          title: 'Auteur et contact',
          html: `<p>MicroWave, BLR &amp; VSAT Lab est développé par <b>Hassami COMPAORE</b> — <a href="mailto:decompaore@gmail.com">decompaore@gmail.com</a> — Tél. / WhatsApp : <b>+226 79 00 03 04</b>. Questions, remarques et propositions de TP sont les bienvenues.</p>`,
        },
      ],
    },
    {
      id: 'guide-construire',
      group: G_GUIDE,
      title: 'Construire un réseau',
      sections: [
        {
          id: 'poser',
          title: 'Poser les sites et les équipements',
          html: `<ul><li><b>Glissez</b> un élément de la boîte à outils sur le canevas (ou cliquez-le, puis cliquez sur le canevas).</li>
            <li><b>Sites</b> : un <b>pylône</b> (15 à 150 m) ou un <b>toit-terrasse</b> (immeuble R+N) porte les antennes. Déposée sur un pylône ou un immeuble, une antenne, une ODU ou une radio Full-Outdoor s’y <b>fixe</b> : elle prend la hauteur et l’altitude du site et se déplace avec lui.</li>
            <li><b>Hauteur d’un pylône</b> : tirez la <b>poignée</b> à son sommet sur le canevas, ou réglez-la dans ses Paramètres, ou sous le profil de Fresnel (« Ajuster les hauteurs »). Les antennes fixées au sommet suivent.</li>
            <li><b>Obstacles</b> (relief / colline, arbres / forêt, bâtiment haut) : posés entre deux sites, ils apparaissent sur le profil des bonds qu’ils traversent. Réglez-les <b>à la souris</b> : la poignée du haut règle la <b>hauteur</b> (5 à 400 m), la poignée ◀ ▶ à droite du disque règle la <b>largeur</b> (emprise) ; ou dans l’inspecteur.</li>
            <li><b>Immeuble (toit-terrasse)</b> : la poignée « R+N » au-dessus de l’immeuble règle le <b>nombre d’étages</b> à la souris ; les équipements posés sur le toit suivent.</li>
            <li><b>Orientation</b> : une fois le faisceau créé, chaque antenne FH (ou radio Full-Outdoor) se tourne vers l’antenne d’en face, et chaque CPE vers sa station de base : les deux antennes d’un bond se font face, en visibilité directe.</li>
            <li><b>Altitude du sol</b> : réglable pour chaque site ; le profil en tient compte.</li></ul>`,
        },
        {
          id: 'coordonnees',
          title: 'Placer les sites par leurs coordonnées (latitude, longitude)',
          html: `<p>Par défaut, un site est placé <b>sur le plan</b> : ses coordonnées géographiques se déduisent de l’<b>origine du plan</b> et de l’<b>échelle</b> (réglages du projet), et la distance d’un bond se mesure sur le plan.</p>
            <ul><li><b>Coordonnées réelles</b> : dans les Paramètres d’un pylône ou d’un immeuble, choisissez « Position : Coordonnées réelles » et saisissez la <b>latitude</b> et la <b>longitude</b>, en degrés décimaux (<code>12,3653</code> ; ouest et sud en négatif) ou en degrés, minutes, secondes (<code>12°21'55" N</code>, <code>1°30'45" W</code>). Le site se place sur le plan d’après ses coordonnées ; le déplacer à la souris change ses coordonnées.</li>
            <li>Entre deux sites en coordonnées réelles, la <b>distance</b> et l’<b>azimut</b> sont <b>géodésiques</b> : calculés sur l’ellipsoïde <b>WGS 84</b> (formules de Vincenty), comme dans les logiciels d’ingénierie. L’onglet Profil &amp; Fresnel affiche la distance et les azimuts dans les deux sens.</li>
            <li><b>Importer des sites…</b> (réglages du projet) : un fichier tableur avec une ligne d’en-tête, puis un site par ligne : <code>nom ; latitude ; longitude</code> et, facultatifs, <code>altitude</code> (sol, m), <code>hauteur</code> (pylône, m), <code>type</code> (pylône ou immeuble). Formats lus :
              <ul><li><b>CSV</b> : séparateur point-virgule, virgule ou tabulation ; virgule décimale acceptée avec le point-virgule ;</li>
              <li><b>Excel</b> (<code>.xlsx</code>) : première feuille du classeur, mêmes colonnes ; les numéros de ligne des messages sont ceux d’Excel. Un ancien classeur <code>.xls</code> ou un fichier LibreOffice <code>.ods</code> est à enregistrer d’abord en <code>.xlsx</code> ou en CSV ;</li>
              <li><b>Google Earth</b> (<code>.kml</code>, <code>.kmz</code>) : chaque <b>repère ponctuel</b> devient un site (son nom, sa latitude, sa longitude). L’altitude du point est prise comme altitude du sol si le repère est en altitude absolue ; les données étendues du repère (<code>altitude</code>, <code>hauteur</code>, <code>type</code>) sont lues comme les colonnes du tableur. Les lignes et polygones sont ignorés (signalés).</li></ul>
              Un site qui porte déjà ce nom est déplacé à ses coordonnées ; sinon il est créé. Les lignes illisibles sont signalées, les autres importées.</li>
            <li>Si un site importé sortirait du plan (trop au nord de l’origine, ou très loin), l’<b>origine du plan</b> est déplacée au nord-ouest des sites, avec un message dans le journal.</li>
            <li><b>Exporter les sites</b> enregistre les pylônes et immeubles avec leurs coordonnées, leur altitude et leur hauteur, dans le même format (tableur, Google Earth via un convertisseur, autre logiciel de planification).</li></ul>
            <p>Avec le <b>relief réel</b> (${link('guide-propagation', 'relief', 'Relief dessiné ou relief réel')}), les altitudes sont lues le long du trajet entre ces coordonnées.</p>`,
        },
        {
          id: 'relier',
          title: 'Relier les équipements',
          html: `<p>Outil <b>Lier</b> (${kbd('L')}) : cliquez sur le premier équipement, puis sur le second. Le type de lien est <b>déduit</b> des équipements :</p>
            <table><tr><th>Entre</th><th>Lien créé</th></tr>
            <tr><td>Antenne FH ↔ antenne FH, Full-Outdoor ↔ Full-Outdoor</td><td><b>Bond FH</b> (faisceau)</td></tr>
            <tr><td>Station de base BLR ↔ CPE</td><td><b>Liaison BLR</b> point-à-multipoint</td></tr>
            <tr><td>Antenne VSAT ou Hub ↔ satellite</td><td><b>Liaison satellite</b> (montante et descendante)</td></tr>
            <tr><td>ODU ↔ antenne</td><td>Branchement (guide d’onde / connecteur)</td></tr>
            <tr><td>IDU ↔ ODU</td><td>Câble <b>IF</b> (coaxial, alimente l’ODU)</td></tr>
            <tr><td>Modem ↔ BUC / LNB</td><td>Câble <b>coaxial</b> (bande L)</td></tr>
            <tr><td>Autres équipements</td><td>Câble <b>Ethernet</b> RJ45 (ou fibre, au choix dans le menu « Lien : auto »)</td></tr></table>
            <p>Un lien impossible (deux CPE entre eux, par exemple) est refusé avec un message expliquant pourquoi.</p>`,
        },
        {
          id: 'chaines',
          title: 'Les chaînes d’équipements à respecter',
          html: `<table><tr><th>Système</th><th>Chaîne complète</th></tr>
            <tr><td>FH <i>split-mount</i></td><td>Routeur / switch — <b>IDU</b> — câble IF — <b>ODU</b> — <b>antenne</b> ~~~ antenne — ODU — IDU — routeur / switch</td></tr>
            <tr><td>FH tout-extérieur</td><td>Switch — <b>Full-Outdoor</b> ~~~ Full-Outdoor — switch</td></tr>
            <tr><td>BLR</td><td>Routeur — <b>station de base</b> ~~~ <b>CPE</b> — PC / agence</td></tr>
            <tr><td>VSAT</td><td>Terminal — <b>modem</b> — <b>BUC</b> + <b>LNB</b> — <b>antenne VSAT</b> ~~~ <b>satellite</b> ~~~ <b>Hub</b> — routeur — Internet</td></tr></table>
            <p>Un maillon manquant est signalé dans l’inspecteur (« ODU non alimentée », « pas de LNB »…) et la liaison reste coupée.</p>`,
        },
        {
          id: 'parametres',
          title: 'Régler un équipement ou un lien',
          html: `<p>Sélectionnez-le (outil ${kbd('V')}) : l’onglet <b>Paramètres</b> de l’inspecteur affiche :</p>
            <ul><li><b>Identification</b> : nom, type, site de fixation ;</li>
            <li><b>Paramètres</b> : bande, canal, largeur de canal, puissance d’émission, diamètre d’antenne, polarisation, XPIC, ACM, protection 1+1, azimut / élévation, VLAN, adresse IP… selon l’équipement ;</li>
            <li><b>Voyants</b> et messages d’alerte ;</li>
            <li>pour un lien : distance, bande, état, <b>charge</b> (trafic transporté).</li></ul>
            <p>Chaque réglage est recalculé immédiatement : bilan, couleur du faisceau, flux.</p>`,
        },
        {
          id: 'modifier',
          title: 'Déplacer, supprimer, annuler',
          html: `<ul><li>Déplacez un équipement en le faisant glisser ; les longueurs de bonds sont recalculées.</li>
            <li>${kbd('Suppr')} ou l’outil Supprimer retire l’élément et ses liens.</li>
            <li>${kbd('Ctrl')} + ${kbd('Z')} annule, ${kbd('Ctrl')} + ${kbd('Y')} rétablit (plusieurs niveaux).</li>
            <li><b>Nouveau</b> efface le canevas (une confirmation est demandée).</li></ul>`,
        },
      ],
    },
    {
      id: 'guide-propagation',
      group: G_GUIDE,
      title: 'Pluie, climat, disponibilité et fréquences',
      sections: [
        {
          id: 'pluie',
          title: 'Faire pleuvoir',
          html: `<p>Le curseur <b>Pluie</b> de la barre supérieure applique une intensité de 0 à 100 mm/h à toutes les liaisons (le libellé indique « Ciel clair », « Pluie modérée », « Orage tropical »…). En mode <b>Météo &amp; Propagation</b>, le bouton « Simuler un orage » fait passer un orage complet.</p>
            <p>Observez dans le bilan : l’<b>atténuation due à la pluie</b> augmente avec la fréquence et la longueur du bond ; la modulation se replie (ACM) ; au-delà de la marge, la liaison coupe. Un satellite peut ne pas subir la pluie locale (réglage « Subit la pluie locale » de la station).</p>`,
        },
        {
          id: 'climat',
          title: 'Climat et objectif de disponibilité',
          html: `<p>Dans les <b>réglages du projet</b> (cliquez sur le fond du canevas : l’inspecteur n’a plus de sélection) : choisissez le <b>climat</b> (sahélien sec, soudano-sahélien, soudano-guinéen, côtier humide, ou personnalisé), qui fixe le gradient de réfractivité dN1 et l’intensité de pluie R0,01, puis l’<b>objectif de disponibilité</b> (99,9 % à 99,999 %). Les valeurs exactes d’un lieu se lisent dans les ${link('guide-fichiers', 'uit', 'cartes numériques de l’UIT-R')} importées sur le poste (<b>Gérer les cartes UIT…</b>).</p>
            <p>Le bilan d’un bond FH affiche alors la <b>disponibilité</b> calculée selon UIT-R P.530 : coupures dues aux <b>trajets multiples</b> (évanouissements) et à la <b>pluie</b>, en secondes ou minutes par an, comparées à l’objectif. Voir le cours ${link('fh', 'dispo', 'Disponibilité d’un bond')}.</p>
            <p><b>Modèles de propagation</b> (réglages du projet, au-dessus du climat) :</p>
            <ul><li><b>Pédagogiques</b> (par défaut, tous les TP) : valeurs indicatives du climat choisi ; trajets multiples par la méthode de planification rapide de la P.530-17 (facteur K tiré de dN1) ; absorption des gaz par une table approchée (climat tropical humide).</li>
            <li><b>UIT-R complets (cartes numériques importées)</b> : pour chaque bond FH, les paramètres sont lus dans les ${link('guide-fichiers', 'uit', 'cartes de l’UIT-R')} au <b>centre du trajet</b> (coordonnées réelles des sites, ou origine du plan et échelle) : intensité de pluie R0,01 (P.837) ; trajets multiples selon la <b>P.530-19</b> (facteur géoclimatique log K et paramètre d’infraréfraction dN75 de ses cartes, dégagement moyen du terrain hc calculé sur le profil, passage du mois le plus défavorable à l’année par la P.841) ; absorption des gaz <b>raie par raie</b> (P.676-13, annexe 1 : 44 raies de l’oxygène, 35 de la vapeur d’eau) avec la densité de vapeur d’eau de la P.836, ramenée à l’altitude des antennes, et la température moyenne de la P.1510. Chaque étape du bilan indique la carte utilisée.</li>
            <li><b>Disponibilité en modèles UIT</b> : probabilités d’interruption de la P.530-19 (§ 7). Par temps clair, au <b>mois le plus défavorable</b> : évanouissements non sélectifs, évanouissements <b>sélectifs</b> (si la signature normalisée Kn de l’équipement est saisie dans les paramètres de l’IDU, fiche du constructeur) et dégradation de la <b>XPD</b> en double polarisation (avec le gain du XPIC) ; avec la diversité d’espace ou la <b>diversité de fréquence</b> (configuration « 1+1 HSB + diversité de fréquence (FD) » et écart Δf entre les deux fréquences), la méthode des systèmes numériques (§ 6.2.5.1 et 6.2.5.2). Pendant les précipitations, à l’<b>année moyenne</b> : la plus grande des interruptions dues à l’affaiblissement et à la XPD. Le passage entre mois le plus défavorable et année suit la <b>P.841-7</b> (Q1 = 2,85, β = 0,13). Le bilan donne l’indisponibilité annuelle (comparée à l’objectif) et celle du mois le plus défavorable.</li>
            <li><b>Pour s’exercer</b> : le <b>TP 22</b> compare, sur un bond FH de 34 km à 8 GHz et une liaison VSAT, l’avant-projet en modèles pédagogiques et le calcul avec les cartes de l’UIT (P.530-19, P.841, P.618-14).</li>
            <li>Si une carte manque, le bilan le signale et utilise la pluie du climat choisi, la méthode P.530-17 ou l’atmosphère de référence (P.835 : 15 °C au niveau de la mer, 7,5 g/m³). Les bonds BLR gardent pour l’instant leurs modèles.</li>
            <li><b>Liaisons VSAT en modèles UIT</b> : au point de chaque station (Hub et VSAT), l’affaiblissement dépassé p % de l’année suit la <b>P.618-14</b> : pluie (R0,01 de la P.837, hauteur de pluie de la P.839), nuages (P.840-9, approximation log-normale : partie 14 des données de la recommandation), scintillation (Nwet de la P.453, diamètre de l’antenne) et gaz (P.676-13 annexe 1, couche par couche au-dessus de la station), combinés en affaiblissement total. Le bilan donne, pour l’aller et le retour, les marges montante et descendante (bruit de ciel compris) et la <b>disponibilité annuelle</b>, comparée à l’objectif du projet. La pluie du curseur se calcule avec la hauteur de pluie de la P.839. Sans carte de nuages ou de Nwet, ces termes ne sont pas comptés (avertissement).</li>
            <li><b>Direct-to-Device en modèles UIT</b> : les paramètres du terminal proposent la <b>zone</b> (urbain dense, urbain, suburbain ou rural) et le <b>type de bâtiment</b>. La propagation suit le <b>3GPP TR 38.811</b> (§ 6.6) : probabilité de visibilité directe, ombrage et encombrement du scénario et de la bande (S ou Ka) à l’angle de référence le plus proche, scintillation ionosphérique du modèle « Gigahertz » (2,2 dB à 2 GHz à moins de 20° de latitude, nulle au-delà) ; pénétration dans les bâtiments selon l’UIT-R <b>P.2109-2</b> (médiane, bâtiment traditionnel ou à haute efficacité thermique) ; gaz P.676-13 au-dessus du terminal ; retard ionosphérique et rotation de Faraday selon la <b>P.531-16</b> (contenu électronique supposé de 50 TECU, de jour en zone équatoriale), donnés à titre d’information : la rotation de Faraday ne change pas une onde en polarisation circulaire.</li></ul>
            <p><b>Diversité d’espace</b> : dans les paramètres d’un bond FH, la configuration « 1+1 HSB + diversité d’espace (SD) » ajoute une seconde antenne, plus bas sur le pylône (écart vertical S réglable) ; le bilan affiche le facteur d’amélioration et la nouvelle disponibilité.</p>`,
        },
        {
          id: 'relief',
          title: 'Relief dessiné ou relief réel',
          html: `<p>Dans les réglages du projet, <b>Relief du terrain</b> choisit d’où viennent les altitudes des profils FH et BLR :</p>
            <ul><li><b>Dessiné sur le plan</b> (par défaut, tous les TP) : sol plat entre les altitudes saisies des deux sites, plus les obstacles posés sur le plan (collines, immeubles, forêts). La diffraction est celle d’une <b>arête unique</b> au point le plus critique.</li>
            <li><b>Réel (altitudes importées, MNT)</b> : le profil suit les altitudes des tuiles SRTM ou Copernicus importées (${link('guide-fichiers', 'mnt', 'Altitudes du terrain')}), un point tous les 30 m environ, sur le trajet réel. L’altitude du sol de chaque site est lue dans le MNT (affichée dans l’inspecteur). Les <b>collines dessinées sont ignorées</b> (le relief réel les remplace) ; les immeubles et forêts dessinés s’ajoutent au relief.</li></ul>
            <p>Les sites sont placés à partir de l’<b>origine du plan</b> (réglages du projet) et de l’échelle, ou par leurs <b>coordonnées réelles</b> (${link('guide-construire', 'coordonnees', 'Placer les sites par leurs coordonnées')}). Les tuiles utiles sont lues sur le poste automatiquement. S’il en manque une, le bilan le signale et le relief dessiné est utilisé pour ce bond.</p>
            <p>En relief réel, la perte de diffraction suit la méthode <b>delta-Bullington</b> de l’UIT-R P.526 (la même que P.452 et P.1812) : arête équivalente de Bullington sur le relief réel, corrigée par la diffraction sur une Terre sphérique lisse. Le bilan détaille le calcul par niveau (Licence : Bullington ; Master : Terre sphérique).</p>`,
        },
        {
          id: 'relief-cellules',
          title: 'Relief des cellules 4G / 5G',
          html: `<p>Les cellules 4G (Okumura-Hata, COST-231) et 5G NR (3GPP TR 38.901) sont calculées par des <b>modèles statistiques</b> : ils ont été établis sur un terrain à peu près plat et comprennent déjà, en moyenne, les immeubles et la végétation de la zone (rurale, suburbaine, urbaine). Par défaut, une colline entre la station et le terminal ne change donc rien.</p>
            <p>Cochez <b>« Relief des cellules 4G / 5G »</b> dans les réglages du projet (rubrique « Propagation et plan de fréquences ») pour ajouter la <b>diffraction due au relief</b> :</p>
            <ul><li><b>Relief dessiné</b> : collines posées sur le plan (arête unique au point critique, UIT-R P.526). Les immeubles et forêts dessinés ne sont pas comptés : le modèle statistique les comprend déjà.</li>
            <li><b>Relief réel</b> : altitudes du MNT le long du trajet, méthode de Bullington de l’UIT-R P.452-17 (§ 4.2), la même que pour les bonds FH.</li></ul>
            <p>Seul l’<b>excès</b> dû au relief est ajouté : affaiblissement de diffraction sur le relief, moins celui d’une Terre lisse entre les mêmes antennes (le dégagement d’un terminal à 1,5 m au-dessus d’un sol plat est déjà dans le modèle). Sur un terrain plat, l’excès est nul et les résultats ne changent pas. Le bilan de la cellule affiche l’étape <b>« Diffraction due au relief »</b> ; le RSRP, le SNR et le débit en tiennent compte, ainsi que les mesures en roulant. Le <b>rayon de couverture</b> affiché reste celui d’un terrain plat : la ${link('guide-propagation', 'couverture-zone', 'carte de couverture')} montre la forme réelle de la zone servie.</p>
            <p>Le réglage est enregistré dans le projet (format de fichier 10) et la méthode figure dans le dossier technique.</p>`,
        },
        {
          id: 'couverture-zone',
          title: 'Carte de couverture sur zone',
          html: `<p>Le bouton <b>Carte de couverture</b> de la barre du canevas (antenne qui rayonne) ouvre un panneau en haut à gauche du plan. Il calcule le <b>niveau reçu en chaque point</b> d’une zone : la boîte des émetteurs, élargie de 10 km de chaque côté.</p>
            <ul><li><b>Technologie</b> : <b>cellules 4G / 5G</b> (RSRP reçu par un smartphone à 1,5 m) ou <b>stations BLR</b> (RSL reçu par un CPE extérieur à 6 m, pointé vers la station, au gain de la bande). Une carte ne mélange pas les deux : un smartphone et un CPE ne se comparent pas.</li>
            <li><b>Pas de la grille</b> : automatique (40 000 points au plus), ou 50 m à 1 km. Un pas fin donne une carte plus précise, mais plus longue à calculer.</li>
            <li><b>Calculer</b> : le calcul se fait <b>par tranches</b>, du nord vers le sud ; la page reste utilisable et la carte se dessine au fur et à mesure. <b>Arrêter</b> garde la partie déjà calculée.</li></ul>
            <p>Chaque maille de la grille prend la couleur de la <b>marge</b> du meilleur serveur au-dessus de son seuil (seuil du cœur mobile pour le RSRP ; seuil de la modulation BLR la plus robuste du canal) : vert foncé au-delà de 30 dB, vert clair de 20 à 30 dB, jaune de 10 à 20 dB, orange de 0 à 10 dB, gris sous le seuil (hors couverture ; case <b>Hors couverture</b> pour le masquer). La légende donne les niveaux en dBm quand tous les émetteurs ont le même seuil. Le panneau indique la surface de la zone, la <b>part couverte</b>, le recouvrement entre émetteurs, la surface servie par chacun et le débit moyen ; réglez l’<b>opacité</b> pour voir le fond de carte ou le relief dessous.</p>
            <p>Le menu <b>Couleurs</b> change l’affichage sans recalculer :</p>
            <ul><li><b>Niveau reçu</b> : marge du meilleur serveur au-dessus de son seuil (ci-dessus).</li>
            <li><b>Meilleur serveur</b> : une couleur par émetteur, celui qui offre la plus grande marge ; on voit la frontière entre les zones servies.</li>
            <li><b>C/I</b> : rapport entre le signal du serveur et la somme des autres émetteurs <b>du même canal</b> (même technologie, même bande, même largeur de canal), supposés à <b>pleine charge</b> : réutilisation 1, l’hypothèse la plus pessimiste, sans plan de fréquences entre stations. Un smartphone reçoit toutes les cellules avec le même gain ; un CPE BLR est pointé vers son serveur et reçoit les autres stations hors de l’axe de son antenne (diagramme UIT-R F.699 de la parabole équivalente), ce qui protège beaucoup mieux. En rouge : brouilleur plus fort que le serveur.</li>
            <li><b>Débit</b> : le SINR combine le rapport signal sur bruit et le C/I (1/SINR = 1/SNR + 1/CIR) ; il donne le débit crête d’un utilisateur seul dans la cellule (4G : efficacité spectrale du CQI ; 5G NR : couches et faisceau de trafic de l’antenne active) ou la capacité radio de la modulation BLR la plus élevée que le SINR permet. En rouge : point au-dessus du seuil mais sans débit, à cause du brouillage.</li></ul>
            <p>Mettez deux stations sur des canaux différents : le brouillage entre elles disparaît de la carte. Une carte avec des antennes actives est plus longue à calculer (recherche du meilleur faisceau en chaque point) : prenez un pas plus grand.</p>
            <p><b>Modèle recalé et mesures</b> : si le projet utilise les ${link('guide-fichiers', 'recalage-modele', 'modèles recalés')} (réglages du projet, rubrique Mesures de terrain), la carte applique la correction C(d) de chaque émetteur recalé, bornée à la plage de distances mesurée ; le panneau l’indique (« Modèle recalé sur les mesures ») et la carte est à recalculer quand le réglage ou un recalage change. Les ${link('guide-fichiers', 'mesures-roulant', 'mesures en roulant')} des émetteurs de la carte sont comparées au <b>modèle de la carte</b> (écart moyen, erreur quadratique, verdict à ± 2 dB) : avec un modèle brut optimiste, la carte promet trop ; recalée, l’écart moyen tombe à zéro et la carte montre la couverture que les mesures confirment.</p>
            <p><b>Terminaux du projet</b> : sous les statistiques, le panneau liste les CPE BLR et les terminaux reliés à une cellule, évalués à leur position exacte avec le récepteur de la carte : meilleur serveur, niveau, débit. Un terminal <b>hors couverture</b> est en rouge ; un terminal mieux servi par une autre station que la sienne est signalé. La zone calculée s’étend jusqu’aux terminaux du projet.</p>
            <p><b>Exports</b> : une carte affichée et calculée en entier est reprise dans l’<b>image PNG de la carte</b> (légende de la couverture dans le cartouche) et, en KMZ, dans l’export <b>${link('guide-fichiers', 'google-earth', 'Google Earth')}</b>, posée sur le sol. Le <b>dossier technique</b> (version enseignant) a une section « Cartes de couverture radio » : cartes recalculées sur le réseau tel que conçu, niveau et débit (et meilleur serveur s’il y a plusieurs émetteurs), indicateurs et tableau des terminaux.</p>
            <p>Le niveau prédit est celui de la prédiction des ${link('guide-fichiers', 'mesures-roulant', 'mesures en roulant')} : réglages des stations (puissance, antenne, hauteur, azimut, antenne active), modèle de propagation, ${link('guide-propagation', 'relief-cellules', 'relief des cellules')} s’il est coché et relief réel s’il est choisi (les altitudes de toute la zone sont mises en mémoire avant le calcul). Ni la pluie ni l’état des équipements n’y entrent. Si un réglage dont la carte dépend change après le calcul (station déplacée, puissance, hauteur, colline…), le panneau l’indique : <b>« carte à recalculer »</b>. La carte n’est pas enregistrée dans le projet : recalculez-la après l’ouverture.</p>
            <p>Calcul sans interface : <code>node tools/calculer.js projet.json --couverture [--pas 200]</code> (fichiers CSV de la grille, synthèse et terminaux ; avec <code>--kml</code>, cartes posées sur le sol dans le fichier KMZ).</p>
            <p><b>Pour apprendre.</b> Tutoriel <b>T9 « La carte de couverture »</b> (15 min : calculer la carte de deux cellules, meilleur serveur, C/I, relief, export), puis <b>TP 28</b> (bourg rural : village masqué par une colline, second site, fréquences séparées, abonné BLR derrière le secteur) et série d’exercices <b>S9</b> (surface couverte, diffraction par une colline, brouillage, SINR, diagramme de secteur).</p>`,
        },
        {
          id: 'massive-mimo',
          title: 'Antennes actives (Massive MIMO)',
          html: `<p>Dans les <b>réglages du projet</b>, le bouton <b>Antennes actives (Massive MIMO)…</b> ouvre une fenêtre de consultation du <b>diagramme d’une antenne active</b> de station de base 5G (gNodeB) ou BLR / FWA. Elle ne modifie pas le projet ; ses réglages ne sont pas enregistrés.</p>
            <ul><li><b>Panneau</b> : 8T8R, 32T32R, 64T64R (3,5 GHz, 192 éléments pour les deux derniers), 26 GHz hybride (384 éléments, 4 émetteurs-récepteurs), ou <b>personnalisé</b> (rangées et colonnes de ports, éléments par port, pas dH et dV en longueurs d’onde, fréquence, formation numérique ou hybride). Une valeur hors bornes est refusée avec un message.</li>
            <li><b>Inclinaisons</b> électrique et mécanique (positives vers le bas), <b>puissance totale</b> des émetteurs (W) et <b>pertes</b> (alimentation, couplage).</li>
            <li><b>Faisceau pointé vers</b> : curseurs d’azimut (−60° à 60° autour de l’axe du panneau) et d’élévation (un terminal au sol est vu sous une élévation négative). Décoché : faisceau large dans l’axe incliné.</li>
            <li><b>Faisceaux de balayage SSB</b> : enveloppe des 8 faisceaux (3,5 GHz) ou 64 faisceaux (26 GHz) qui couvrent le secteur pour l’accès initial ; <b>livre de codes de type I</b> : meilleur faisceau quantifié vers la direction visée et perte de quantification.</li></ul>
            <p>Les deux graphes donnent les <b>coupes horizontale et verticale</b> passant par le maximum du diagramme (gain en dBi, 40 dB de dynamique), avec la direction visée en vert. Le tableau donne le gain dans l’axe, le gain vers la visée, la <b>PIRE</b>, les ouvertures à 3 dB, le plus fort lobe secondaire ; la ligne d’état dit si le faisceau est <b>formé</b>, gêné par un <b>lobe de réseau</b> ou <b>non formé</b> (maximum ailleurs, tracé en rouge). Le calcul pas à pas suit le <b>niveau</b> choisi (Bac Pro, Licence, Master / ingénieur). Méthode et limites : ${link('fiche-mimo', 'principe-mimo', 'Antennes actives Massive MIMO')}.</p>
            <p><b>Équiper une station.</b> Dans l’inspecteur d’une <b>gNodeB</b> ou d’une <b>BTS BLR</b> (bandes 3,5 et 26 GHz), le champ <b>Antenne</b> propose l’antenne <b>passive</b> (antenne de secteur, calcul habituel) ou un panneau <b>actif</b>. On règle alors l’inclinaison électrique et mécanique, la puissance totale des émetteurs et, pour la gNodeB, l’azimut du premier panneau et la largeur du canal 5G. Le bouton <b>Voir le diagramme et les faisceaux…</b> ouvre la fenêtre ci-dessus réglée comme le panneau, pointée vers le premier terminal servi. Revenir à l’antenne passive retire tous ces réglages : le projet redevient celui d’avant.</p>
            <ul><li><b>gNodeB active</b> : la cellule devient une cellule <b>5G NR</b> (bande n78 à 3,5 GHz ou n258 à 26 GHz). Le site a <b>trois panneaux</b> (azimut, + 120°, + 240°) ; chaque terminal est servi par le plus proche. Le bilan de la liaison donne le <b>SS-RSRP</b> (faisceau de balayage SSB), le <b>SNR</b> sur le faisceau de trafic, le débit (1 ou 2 couches) et le rayon de couverture, avec l’affaiblissement du 3GPP TR 38.901 (UMa en ville, RMa en zone rurale). Un message signale un terminal hors du lobe vertical des faisceaux SSB : revoir l’inclinaison électrique.</li>
            <li><b>BTS BLR active</b> : un faisceau est formé vers chaque CPE (meilleur faisceau du livre de codes), à la place du secteur ; la même antenne sert en réception (TDD). La puissance garde la densité spectrale du panneau (200 W pour 100 MHz : 40 W dans un canal de 20 MHz). Le bilan commence par les étapes de l’antenne active. Un CPE à plus de 60° de l’axe du panneau est signalé. À 5,8 GHz, aucune antenne active n’est proposée.</li>
            <li><b>MU-MIMO</b> : les terminaux d’un même panneau (CPE d’une BTS BLR, terminaux d’un panneau de gNodeB) sont servis <b>en même temps</b>, chacun par son faisceau. Champ <b>Précodage</b> : <b>ZF</b> (par défaut : faisceaux qui s’annulent mutuellement), <b>MRT</b> (faisceau maximal vers chacun, brouillage entre faisceaux) ou <b>Aucun</b> (un terminal à la fois). Champ <b>Couches simultanées</b> : au-delà, les terminaux sont répartis en groupes qui se partagent le temps. Le bilan montre le groupe, le gain du faisceau formé, le rapport signal sur brouillage (SIR), le SINR et le débit « seul / partagé » ; un message signale un SIR sous 6 dB. Pour la gNodeB (niveau Master), <b>Cellules voisines sur les mêmes pilotes</b> et leur <b>écart</b> en dB simulent la <b>contamination des pilotes</b>. L’antenne hybride à 26 GHz sert ses terminaux à tour de rôle.</li></ul>
            <p><b>Périmètre de sécurité.</b> Le bouton <b>Périmètre de sécurité…</b> de l’inspecteur d’une gNodeB ou d’une BTS BLR (active ou passive) ouvre la fenêtre d’<b>exposition aux champs électromagnétiques</b> : niveaux de référence de l’ICNIRP 2020 (public et travailleurs), distances de conformité devant le panneau, vue de dessus des deux zones, boîte du périmètre public et courbe de l’exposition au sol (en % de la limite du public, échelles logarithmiques). Pour une antenne active, un choix compare la <b>puissance réelle</b> (facteur F_PR de l’IEC 62232) et la <b>puissance maximale théorique</b>. Le calcul porte sur la station telle que conçue ; la fenêtre ne modifie pas le projet. Méthode : ${link('fiche-mimo', 'emf-mimo', 'Exposition et périmètre de sécurité')}.</p>
            <p><b>Voir les faisceaux.</b> Sur le canevas, chaque terminal servi par une antenne active reçoit un <b>pétale</b> de l’ouverture à 3 dB, plus étroit dans l’axe du panneau, plus large sur les bords (1 / cos de l’écart). La couleur donne le <b>groupe MU-MIMO</b> (bleu, orange, violet, vert : servis en même temps dans un même groupe ; gris : un terminal à la fois). Le secteur d’une BTS BLR active devient la zone balayée par le panneau (± 60°, en pointillés). Les mêmes faisceaux sont dans l’export <b>Google Earth</b> (dossier « Faisceaux des antennes actives ») et dans la <b>vue 3D</b> (avec la case Fresnel, secteurs, pointage ; un clic ouvre la bulle de la liaison). Le <b>dossier technique</b> a une section <b>Périmètres de sécurité et antennes actives</b> : réglages de chaque panneau, faisceaux vers les terminaux, distances de conformité de toutes les gNodeB et BTS BLR (un projet dont les sections du dossier ont été enregistrées avant cette version n’a pas cette section cochée). Gains et groupes affichés sont ceux du projet tel que conçu.</p>
            <p><b>Dépannage.</b> Une station à antenne active a un voyant <b>Voies radio (AAU)</b> et deux interventions de plus : <b>Repointer</b> et <b>Recalibrer le panneau actif</b>. Voir ${link('fiche-mimo', 'pannes-mimo', 'Dépanner une antenne active')}.</p>
            <p><b>Pour apprendre.</b> Tutoriel <b>T8 « Une antenne active Massive MIMO »</b> (15 min : équiper une BTS BLR, diagramme, faisceaux, précodage, périmètre de sécurité), puis <b>TP 27</b> (quartier d’affaires : BTS BLR en 64T64R, MRT ou ZF, cellule 5G de la gare, contamination des pilotes, périmètre à baliser) et la série d’exercices <b>S8</b> (gain d’un panneau, ouverture d’un faisceau, voies éteintes, pilotes, distance de conformité).</p>`,
        },
        {
          id: 'plan-freq',
          title: 'Plan de fréquences et interférences',
          html: `<p>Chaque ODU a une <b>demi-bande</b> d’émission (basse / haute) et un <b>numéro de canal</b>. Les deux extrémités d’un bond doivent utiliser le même canal, des demi-bandes opposées, la même largeur et la même polarisation.</p>
            <p>Cochez <b>« Interférences entre bonds FH »</b> dans les réglages du projet : le simulateur calcule le brouillage reçu de chaque autre émetteur (diagramme d’antenne UIT-R F.699, découplage de polarisation, filtrage du canal adjacent NFD) et affiche le rapport <b>C/I</b> dans le bilan. Un C/I insuffisant dégrade la modulation : changez de canal, de polarisation ou d’azimut. Voir ${link('fh', 'plan-freq', 'Plan de fréquences')}.</p>`,
        },
      ],
    },
    {
      id: 'guide-satellites',
      group: G_GUIDE,
      title: 'Satellites GEO, MEO et LEO',
      sections: [
        {
          id: 'placer-sat',
          title: 'Poser un satellite',
          html: `<p>Glissez un <b>Satellite relais</b> en haut du canevas (segment spatial). Dans ses paramètres : <b>orbite</b> (GEO 35 786 km, MEO 8 000 km, LEO 550 km), <b>bande</b> (C, Ku, Ka) et, pour un GEO, sa <b>position orbitale</b> (longitude, ex. 7° E).</p>
            <p>Les stations (Hub, antennes VSAT) sont reliées au satellite avec l’outil Lier. Leurs coordonnées géographiques sont déduites de l’<b>origine du plan</b> (réglages du projet, Ouagadougou par défaut) ou saisies directement (« Coordonnées : Saisie manuelle »).</p>`,
        },
        {
          id: 'defilants',
          title: 'Satellites défilants (LEO, MEO) et horloge',
          html: `<p>Un satellite LEO ou MEO n’est pas fixe dans le ciel. Réglez son <b>mouvement</b> sur « Défilement réel (horloge de simulation) » : une <b>constellation</b> est modélisée (satellites par plan orbital, élévation maximale des passages). L’<b>horloge de simulation</b> apparaît alors dans la barre du canevas : ▶ lance le temps (×1 à ×300).</p>
            <p>Observez : l’élévation et la distance changent, donc le bilan, la latence et le <b>décalage Doppler</b> ; au coucher d’un satellite, le terminal <b>bascule</b> sur le suivant (handover) ; trop peu de satellites par plan laisse des <b>trous de couverture</b>. L’onglet Profil de la liaison trace l’élévation et le RTT au cours du temps. Voir le cours ${link('vsat', 'orbites', 'Orbites GEO, MEO, LEO')}.</p>`,
        },
      ],
    },
    {
      id: 'guide-d2d',
      group: G_GUIDE,
      title: 'Direct-to-Device : satellite vers mobile et IoT',
      sections: [
        {
          id: 'd2d-poser',
          title: 'Construire un réseau Direct-to-Device',
          html: `<p>La famille <b>Direct-to-Device (D2D / NTN)</b> de la boîte à outils relie un satellite directement à un <b>smartphone</b>, un <b>capteur IoT</b> ou un <b>véhicule</b>, sans parabole. Chaîne à respecter :</p>
            <ul><li><b>Terminal</b> (smartphone, capteur IoT, véhicule) — lien <i>direct</i> — <b>Satellite D2D</b> — <i>liaison de connexion (feeder)</i> — <b>Station sol NTN</b> — fibre — <b>Cœur mobile</b> (EPC / 5GC) — réseau IP, serveurs, Internet.</li>
            <li>Pour comparer avec le réseau terrestre, reliez aussi le terminal à une <b>BTS / gNodeB</b> (lien <i>accès radio terrestre 4G</i>) : la BTS doit elle-même être raccordée au cœur (fibre, FH, VSAT…), sinon sa cellule est hors antenne.</li></ul>
            <p>Paramètres du <b>Satellite D2D</b> : le <b>système</b> (Direct-to-Cell LTE, haut débit à grandes antennes, IoT GEO bande L, IoT LEO à stockage et retransmission), la bande (spectre de l’opérateur ou bande MSS), le canal, la puissance par faisceau, la réutilisation de fréquence, l’élévation ou le défilement réel (horloge, voir ${link('guide-satellites', 'defilants', 'Satellites défilants')}), le nombre de satellites et les autres utilisateurs du faisceau. Un satellite GEO se place seul sur l’orbite géostationnaire.</p>
            <p>Paramètres du <b>terminal</b> : type (smartphone classe 3 ou 2), emplacement (extérieur, véhicule, intérieur), <b>puce NTN 3GPP Rel-17</b>, abonnement autorisé sur le satellite, vue dégagée du ciel, position dans le faisceau ; pour un capteur IoT : messages par jour, taille, pile, durée du point GNSS, RAI, âge des éphémérides. Le <b>Cœur mobile</b> porte l’accord avec l’opérateur satellite et le seuil de bascule ; la <b>Station sol NTN</b> peut subir la pluie locale.</p>`,
        },
        {
          id: 'd2d-acces',
          title: 'Réseau terrestre prioritaire et bascule vers le satellite',
          html: `<p>Chaque terminal choisit lui-même son réseau, comme un vrai mobile : la <b>cellule terrestre reste prioritaire</b> tant que son RSRP dépasse le seuil du cœur mobile (−115 dBm par défaut). En dessous — zone blanche, BTS détruite, BTS privée de transmission — il se rattache à la <b>cellule satellite</b>, si le satellite est visible, si le terminal est compatible et si l’abonnement est accepté.</p>
            <ul><li>Sur le canevas, le lien actif est coloré (vert : voix et données, orange : service réduit), le lien de secours est gris pointillé « <b>veille</b> », un lien sans service est rouge. L’étiquette du terminal indique 📶 4G terrestre ou 📡 satellite.</li>
            <li>Le journal note chaque bascule ; les flux IP suivent le réseau choisi.</li>
            <li>Le cône vert sous le satellite représente l’<b>empreinte du faisceau</b> : plusieurs dizaines de kilomètres pour un seul faisceau.</li>
            <li><b>Terminal en mouvement</b> : réglez le « Mouvement » d’un smartphone ou d’un véhicule sur « Sur un trajet » (longueur, direction, vitesse). Le trajet est tracé en pointillés ; lancez l’horloge (▶) : le terminal fait l’aller-retour et bascule entre cellules terrestres et satellite au fil de la route.</li></ul>
            <p><b>Dépannage</b> (mode Diagnostic → Dépannage) : les terminaux affichent le réseau utilisé (voyant « Réseau 4G », « Réseau SAT » ou « Aucun réseau »), la BTS le voyant « Émission cellule », la station sol le voyant « Poursuite satellite ». Le bilan compare le RSRP <b>calculé</b> et <b>mesuré</b>. Interventions possibles : remplacer la BTS, le terminal ou la station sol, refaire le branchement d’antenne (BTS, véhicule), repointer la station sol. Méthode : ${link('fiche-pannes', 'tableau-pannes', 'Du symptôme à la cause')}.</p>
            <p>Notions de cours : ${link('d2d', 'd2d-pourquoi', 'Direct-to-Device : satellite vers mobile et IoT')}. Cinq réseaux prêts à explorer illustrent les usages (fenêtre Travaux Pratiques → onglet <b>Exemples</b>, Ex 6 à 10) : zone blanche rurale, catastrophe naturelle, déplacement hors couverture, IoT au Sahel, véhicules connectés.</p>`,
        },
        {
          id: 'd2d-bilan',
          title: 'Bilan, niveau des calculs, services et analyseurs',
          html: `<p>Sélectionnez le lien direct d’un terminal. L’onglet <b>Bilan de liaison</b> donne l’élévation, le RSRP, le SINR, le débit du faisceau et par utilisateur, le débit montant optimal, le Doppler et la latence, puis le tableau des <b>services progressifs</b> (alerte, SMS, IoT, messagerie, voix, données, vidéo) avec la raison de chaque refus, et enfin tous les calculs pas à pas par rubrique.</p>
            <p>Le sélecteur <b>Niveau des calculs</b> adapte le détail : <b>Bac Pro</b> (bilan essentiel : distance, FSL, puissance reçue, SNR, latence), <b>Licence</b> (G/T, RSRP, empreinte, scintillation, Doppler, couverture) ou <b>Master / ingénieur</b> (perte de balayage, ombrage 3GPP TR 38.811, SINR, plafond de Shannon, allocation montante, HARQ, K_offset). Le choix est mémorisé sur le poste ; chaque calcul avancé porte une étiquette de niveau.</p>
            <p>L’onglet <b>Profil &amp; Fresnel</b> devient pour ce lien un ensemble d’<b>analyseurs</b> : courbe en S du Doppler et de l’élévation pendant un passage, couverture et taille de constellation, partage du faisceau et, pour un capteur IoT, l’<b>autonomie de la pile</b> et le délai de stockage et retransmission. Pour un lien terrestre, il trace le RSRP selon la distance à la BTS avec le seuil de bascule et le niveau du satellite.</p>`,
        },
      ],
    },
    {
      id: 'guide-reseau',
      group: G_GUIDE,
      title: 'Réseau IP : adresses, VLAN, flux et ping',
      sections: [
        {
          id: 'adresses',
          title: 'Adresses IP et VLAN',
          html: `<ul><li>Chaque terminal, routeur et switch a une <b>adresse IP</b> et un <b>masque</b> (préfixe /n), et une <b>passerelle</b> pour les terminaux.</li>
            <li>Switch : <b>VLAN autorisés</b> (trunk) et VLAN d’accès ; CPE BLR : <b>VLAN d’accès</b> du port client ; IDU : <b>VLAN</b> transportés par le bond.</li>
            <li>Routeur : routage inter-VLAN, <b>MPLS</b> (LDP) et <b>Fast Reroute</b>.</li></ul>
            <p>Un VLAN absent d’un équipement du chemin bloque le service : c’est l’isolement voulu entre clients (TP 4), ou une erreur de configuration à corriger.</p>`,
        },
        {
          id: 'flux',
          title: 'Créer un flux de trafic',
          html: `<p>Outil <b>Flux</b> (${kbd('F')}) : cliquez sur la source puis sur la destination. Indiquez son nom, le débit demandé et la classe de service (voix, vidéo, données). Le flux est animé sur le plan (bouton ⏸ / ▶ de la barre du canevas) et listé dans l’onglet <b>Flux de trafic</b> : chemin emprunté, débit acheminé, état (acheminé, congestionné quand la capacité radio est dépassée, coupé).</p>
            <p>Quand un bond coupe (pluie, panne, outil ${kbd('C')}), le flux est <b>re-routé</b> par l’autre côté de l’anneau ou par le lien de secours, s’il en existe un.</p>`,
        },
        {
          id: 'ping',
          title: 'Ping et traceroute',
          html: `<p>Outil <b>Ping</b> (${kbd('P')}) : cliquez sur deux terminaux. La console affiche le ping (temps aller-retour <b>RTT</b>, qui inclut la latence satellite) et le <b>traceroute</b> : la liste des équipements traversés. En cas d’échec, le dernier équipement joignable indique où chercher la coupure.</p>`,
        },
        {
          id: 'anneau',
          title: 'Anneau ERPS et lien de secours',
          html: `<p>Sur un anneau de switches, activez <b>ERPS G.8032</b> sur les liens de l’anneau et désignez un lien <b>RPL</b> (bloqué en temps normal) et son propriétaire. L’onglet <b>Réseau</b> de l’inspecteur montre l’état de l’anneau. Coupez un bond : le RPL se débloque et le trafic repasse par l’autre côté.</p>
            <p>Une liaison peut être marquée <b>« Lien de secours (backup) »</b> (ex. VSAT) : elle n’est utilisée que si le chemin principal est coupé.</p>`,
        },
      ],
    },
    {
      id: 'guide-depannage',
      group: G_GUIDE,
      title: 'Le mode Dépannage',
      sections: [
        {
          id: 'principe',
          title: 'Principe',
          html: `<p>Un réseau peut contenir des <b>pannes cachées</b> : matérielles (équipement hors service, antenne dépointée, câble coupé, branchement humide…) ou de configuration (canal, polarisation, VLAN, adresse IP…). Le simulateur ne les nomme <b>jamais</b> : seuls leurs <b>symptômes</b> sont visibles. À vous de les localiser par la mesure, puis d’intervenir.</p>
            <ol><li><b>Constater</b> : quels services ne passent plus ? (flux, ping)</li>
            <li><b>Localiser</b> : traceroute, voyants, bilan de liaison (RSL calculé / RSL mesuré).</li>
            <li><b>Intervenir</b> sur l’élément suspect, ou corriger le réglage erroné.</li>
            <li><b>Vérifier</b> par une nouvelle mesure, puis noter l’intervention.</li></ol>
            <p>Méthode détaillée : cours ${link('depannage', 'demarche', 'Maintenance et dépannage')}.</p>`,
        },
        {
          id: 'interventions',
          title: 'Les interventions sur site',
          html: `<p>En mode <b>Dépannage</b>, sélectionnez un équipement ou un câble : l’encadré <b>« Intervention sur site »</b> de l’inspecteur propose les actions possibles.</p>
            <table><tr><th>Intervention</th><th>Équipements concernés</th></tr>
            <tr><td>Remplacer l’équipement</td><td>ODU, IDU, Full-Outdoor, BUC, LNB, modem, CPE, station de base…</td></tr>
            <tr><td>Repointer l’antenne</td><td>Antenne FH, Full-Outdoor, antenne VSAT, CPE</td></tr>
            <tr><td>Refaire le branchement</td><td>ODU ↔ antenne (connecteurs, guide d’onde)</td></tr>
            <tr><td>Reprendre le câble</td><td>Câble IF, coaxial, Ethernet, fibre</td></tr></table>
            <p>Le simulateur ne dit pas si l’élément était défectueux : <b>mesurez de nouveau</b>. Une intervention sur un élément sain est inutile (et pénalisée en examen). Une erreur de configuration se corrige dans les <b>Paramètres</b>.</p>`,
        },
        {
          id: 'journal',
          title: 'Le journal de dépannage',
          html: `<p>Vos mesures (bilan consulté, ping), réglages modifiés et interventions sont enregistrés dans un journal horodaté. Pendant un examen pratique, il est joint à la copie : l’examinateur voit si chaque correction a été précédée d’une mesure.</p>
            <p>Entraînement : <b>TP 12</b> (pannes fixes, corrigé détaillé) et <b>TP 16</b> (pannes tirées au hasard à chaque chargement).</p>
            <!--ens:journal-->`,
        },
      ],
    },
    {
      id: 'guide-activites',
      group: G_GUIDE,
      title: 'Tutoriels, TP, exercices et fiches',
      sections: [
        {
          id: 'fenetre',
          title: 'La fenêtre Activités',
          html: `<p>Bouton <b>Travaux Pratiques (TP)</b> : la fenêtre a plusieurs onglets.</p>
            <table><tr><th>Onglet</th><th>Contenu</th></tr>
            <tr><td>Tutoriels</td><td>Prises en main guidées, pas à pas, pour découvrir une fonction du simulateur.</td></tr>
            <tr><td>Travaux pratiques</td><td>28 TP de 1 à 4 h : contexte, objectifs, étapes vérifiées automatiquement, questions et synthèse.</td></tr>
            <tr><td>Exercices corrigés</td><td>Calculs de bilan, Fresnel, pluie, satellite… avec correction et explication pas à pas.</td></tr>
            <tr><td>Exemples</td><td>Réseaux prêts à explorer, sans consignes : backhaul FH d’un site 4G, recette du backhaul (une liaison non conforme à trouver), réseau VSAT en étoile, BLR 5,8 GHz à trois secteurs, constellation LEO.</td></tr></table>
            <p>Les épreuves se passent dans la fenêtre <b>Examen</b> (bouton de la barre supérieure) : voir ${link('guide-examen', 'passer', 'Passer un examen')}.</p>`,
        },
        {
          id: 'tp',
          title: 'Réaliser un TP',
          html: `<ol><li>Choisissez le TP et cliquez sur <b>« Charger la topologie du TP »</b> : le réseau de départ s’affiche (la topologie courante est remplacée).</li>
            <li>Le panneau flottant des <b>consignes</b> guide étape par étape. Il se déplace par son titre et se réduit (▾).</li>
            <li>Chaque étape est <b>vérifiée automatiquement</b> : elle passe au vert quand l’objectif est atteint (ex. « marge au fading &gt; 25 dB »).</li>
            <li>Répondez aux questions sur votre compte rendu, ou sur la <b>fiche apprenant</b> imprimée.</li></ol>
            <p>Bouton <b>📄 Fiche apprenant</b> : fiche à imprimer (en-tête nominatif, tableaux de relevés, questions avec lignes de réponse). « Imprimer toutes les fiches apprenants » en bas de la liste les regroupe.</p>
            <!--ens:tp-->`,
        },
      ],
    },
    {
      id: 'guide-examen',
      group: G_GUIDE,
      title: 'Versions apprenant / enseignant et examens',
      sections: [
        {
          id: 'versions',
          title: 'Les deux versions',
          html: `<table><tr><th>Version</th><th>Contenu</th></tr>
            <tr><td><b>Apprenant</b></td><td>Tutoriels, TP, exercices corrigés, documentation, fiches apprenants, mode Dépannage. Pas de corrigé des TP, pas d’injection ni de révélation des pannes, pas d’outil de création de sujets.</td></tr>
            <tr><td><b>Enseignant</b></td><td>Tout le contenu, les corrigés des TP, les pannes cachées (mode Diagnostic) et l’espace examinateur : création des sujets et correction des copies.</td></tr></table>
            <p>La version utilisée est indiquée dans la barre d’état, en bas à droite.</p>`,
        },
        {
          id: 'passer',
          title: 'Passer un examen (apprenant)',
          html: `<ol><li>Cliquez sur <b>Ouvrir</b> (barre supérieure) et choisissez le fichier <code>sujet-….json</code> donné par l’enseignant — ou bouton <b>🎓 Examen</b>, puis « Fichier sujet ».</li>
            <li>Un <b>sujet nominatif</b> affiche « Sujet nominatif : NOM Prénom » et remplit votre identité : vérifiez qu’il s’agit bien de vous. Sinon, saisissez nom, prénom et classe. Lisez les <b>consignes</b>, puis <b>Commencer l’examen</b>.</li>
            <li>La barre supérieure affiche votre nom, le <b>temps restant</b> (en rouge les 5 dernières minutes), <b>📋 Consignes</b> (à relire à tout moment), <b>Ma copie</b> (exercices, TP et dépannage de l’épreuve) et <b>📤 Rendre ma copie</b>.</li>
            <li>Répondez aux <b>exercices</b>, réalisez les <b>TP</b> demandés dans le simulateur et, si le sujet en contient, le <b>dépannage pratique</b> : le réseau est alors <b>verrouillé</b> (impossible d’ajouter, supprimer ou déplacer un élément) ; seuls les réglages, les mesures et les interventions sont permis.</li>
            <li>À la fin, <b>📤 Rendre ma copie</b> (ou ${kbd('Ctrl')} + ${kbd('S')}) : le fichier <code>copie-NOM-PRENOM.json</code> est enregistré dans Téléchargements ; déposez-le dans le dossier indiqué par l’enseignant (dossier Copies du partage de la classe, clé USB…). À la fin du temps, la copie est rendue automatiquement.</li></ol>
            <div class="tip">Pendant le dépannage pratique, vos mesures, réglages et interventions sont enregistrés dans un <b>journal</b> joint à la copie.</div>
            <div class="tip">Si le navigateur est fermé par erreur, l’examen reprend à la réouverture, sur le même poste.</div>`,
        },
      ],
    },
    {
      id: 'guide-fichiers',
      group: G_GUIDE,
      title: 'Fichiers, sauvegarde et compte rendu',
      sections: [
        {
          id: 'json',
          title: 'Sauvegarder et rouvrir',
          html: `<ul><li><b>Sauvegarder</b> (${kbd('Ctrl')} + ${kbd('S')}) enregistre la topologie complète au format <b>JSON</b> : équipements, liens, réglages, flux, pluie et réglages du projet. Le titre du projet donne le nom du fichier.</li>
            <li><b>Ouvrir</b> recharge un fichier JSON, sur n’importe quel poste. Les fichiers des versions précédentes sont convertis automatiquement.</li>
            <li>Un fichier <b>abîmé</b> est refusé avec un message, et le projet en cours n’est pas touché. Un fichier d’une <b>version plus récente</b>, ou dont des éléments ont été écartés, est signalé à l’ouverture : ne l’enregistrez pas par-dessus l’original.</li>
            <li>Le fichier note la version du <b>moteur</b> et les <b>méthodes UIT-R</b> utilisées. À l’ouverture, tout est recalculé : le journal indique si le moteur a changé.</li>
            <li>Rangez vos fichiers dans votre dossier personnel ou sur le partage de la classe, avec un nom explicite (<code>TP3-NOM-Prenom.json</code>).</li></ul>`,
        },
        {
          id: 'installer',
          title: 'Installer l’application depuis le site',
          html: `<ul><li>Depuis le <b>site</b> de l’application (adresse en <code>https</code>), Chrome et Edge proposent <b>⬇ Installer</b> dans la barre d’état : icône sur le poste et fenêtre propre. Sur un appareil Apple : menu de partage, « Sur l’écran d’accueil ».</li>
            <li>Après une première visite complète, l’application fonctionne <b>hors ligne</b>, livrets compris.</li>
            <li>Une nouvelle version est annoncée par <b>⟳ Nouvelle version</b>. Elle s’installe à votre demande, ou à l’ouverture si rien n’est en cours : <b>jamais pendant un TP ou un examen</b>.</li>
            <li>Vos réseaux restent sur le poste : <b>sauvegardez-les</b> (${kbd('Ctrl')} + ${kbd('S')}), car vider les données du navigateur les efface.</li>
            <li>Sans installation, le dossier de l’application s’ouvre toujours par double-clic sur <code>index.html</code>.</li></ul>`,
        },
        {
          id: 'mnt',
          title: 'Altitudes du terrain (tuiles SRTM et Copernicus)',
          html: `<p>Un <b>modèle numérique de terrain</b> (MNT) donne l’altitude du sol en tout point, sur une grille régulière. Il se découpe en <b>tuiles</b> de 1° × 1° (environ 110 km × 110 km), nommées par leur coin sud-ouest : <code>N12W002</code> couvre de 12° à 13° N et de 2° à 1° W (Ouagadougou).</p>
            <ul><li><b>Importer</b> : réglages du projet (cliquez sur le fond du canevas), <b>Altitudes du terrain → Gérer les altitudes…</b>, puis <b>Importer des tuiles…</b> (plusieurs fichiers à la fois).</li>
            <li><b>Formats lus</b> : SRTM <code>.hgt</code> (1″ ≈ 30 m ou 3″ ≈ 90 m), compressé <code>.hgt.gz</code> ou en archive <code>.zip</code> ; GeoTIFF <code>.tif</code> en WGS 84 géographique, dont <b>Copernicus GLO-30</b> (30 m) et GLO-90. Un fichier en projection (UTM…) ou abîmé est refusé avec un message.</li>
            <li><b>Où les trouver</b> (une connexion est nécessaire une seule fois, sur n’importe quel poste) : Copernicus GLO-30 sur le registre de données ouvertes d’AWS (<code>copernicus-dem-30m</code>) ou sur OpenTopography ; SRTM 1″ sur USGS EarthExplorer (compte gratuit) ; tuiles SRTM <code>.hgt.gz</code> du jeu « Terrain Tiles » (<code>elevation-tiles-prod/skadi</code>). Les fichiers ainsi obtenus se copient ensuite sur clé USB ou sur le partage de la classe.</li>
            <li><b>Sur le poste</b> : les tuiles sont gardées dans le navigateur, <b>sans aucun envoi</b>, et servent hors connexion. Elles sont propres à chaque poste et à chaque navigateur : à importer sur chaque poste. Vider les données du navigateur les efface (les fichiers d’origine restent utilisables).</li>
            <li><b>Altitude d’un point</b> : saisissez une latitude et une longitude en degrés décimaux (sud et ouest négatifs), puis <b>Lire l’altitude</b>. La valeur est interpolée entre les quatre points de grille voisins (interpolation bilinéaire).</li>
            <li><b>Utilisation</b> : choisissez « Relief du terrain : Réel » dans les réglages du projet ; les profils FH et BLR suivent alors ces altitudes (${link('guide-propagation', 'relief', 'Relief dessiné ou relief réel')}).</li>
            <li><b>Plusieurs tuiles</b> sur le même point : la plus fine est lue, puis Copernicus avant SRTM. Un point « sans donnée » (vide de la mesure SRTM) n’est jamais pris pour une altitude : la tuile suivante est lue.</li>
            <li><b>Télécharger les cases manquantes</b> (facultatif, connexion nécessaire) : dans la même fenêtre, cochez <b>Autoriser le téléchargement des tuiles manquantes</b>, puis cliquez sur <b>Télécharger les cases manquantes</b>. Les cases de 1° des sites du projet et de la zone visible qui n’ont pas de tuile sur le poste sont demandées une à une (9 au plus par clic, de 2 à 10 Mo chacune), lues comme un import et gardées sur le poste (colonne Source : « téléchargée »). Source par défaut : <i>Terrain Tiles</i> du registre de données ouvertes d’AWS (format SRTM 1″, 30 m) ; l’adresse peut être changée (<code>https://…</code> avec <code>{case}</code> = N12W002 et <code>{lat}</code> = N12). <b>Envoi réseau</b> : le serveur voit l’adresse IP du poste et les cases demandées, et rien d’autre (aucun nom, aucun projet). L’option est désactivée par défaut, gardée sur le poste (jamais dans le projet), <b>absente pendant un examen</b> ; les cases en mer ou hors de la couverture sont signalées « absentes du serveur ».</li></ul>
            <li><b>Terrain d’exercice</b> (sans tuile) : une <b>île fictive</b> d’environ 50 km × 30 km, placée en plein océan Atlantique (case <code>N05W025</code>, vers 5,5° N et 24,5° W, où il n’y a aucune terre), est fabriquée par le simulateur. Elle est toujours disponible, hors ligne et identique sur tous les postes. Elle comprend une chaîne centrale nord-sud (Pic central, 641 m) et deux collines. Le tutoriel <b>T6</b> et le <b>TP 26</b> s’y déroulent : un projet dont l’origine ou les sites sont placés sur l’île a son relief sans rien importer. Les sources de la carte exportée l’indiquent (« terrain d’exercice fictif »).</li>
            <div class="note">SRTM et Copernicus sont des modèles de <b>surface</b> : l’altitude comprend en partie la végétation et les bâtiments, ce qui convient au dégagement d’un faisceau. Précision verticale : quelques mètres. Copernicus DEM © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni dans le cadre du programme COPERNICUS par l’Union européenne et l’Agence spatiale européenne. SRTM : NASA / USGS, domaine public. Terrain Tiles : données de Mapzen et Amazon Web Services (registre de données ouvertes d’AWS), d’après SRTM (NASA) et d’autres sources publiques, à citer dans un document publié (« Terrain Tiles, Mapzen / AWS, d’après SRTM, NASA »).</div>`,
        },
        {
          id: 'paquet-carte',
          title: 'Préparer un paquet de carte OpenStreetMap (enseignant)',
          html: `<p>Le paquet de carte se prépare <b>une fois</b> pour la région étudiée, sur un poste qui a <b>Node.js 18</b> ou plus récent, avec l’outil <code>carte-region.js</code> (fourni avec la version enseignant ; <code>tools/carte-region.js</code> dans les sources).</p>
            <ol><li>Téléchargez l’extrait OpenStreetMap du pays chez <b>Geofabrik</b> (<code>download.geofabrik.de</code>, par exemple Afrique → Burkina Faso : <code>burkina-faso-latest.osm.pbf</code>, environ 85 Mo). Un export <code>.osm</code> de JOSM ou d’Overpass convient aussi pour une petite zone.</li>
            <li>Dans un terminal : <code>node carte-region.js burkina-faso-latest.osm.pbf --zone 11.9 -2.0 12.8 -1.1 --nom "Ouagadougou et environs"</code>. La zone se donne par deux coins (latitude, longitude, en degrés décimaux, ouest et sud en négatif), 5° de côté au plus. Option <code>--sortie fichier.mbvcarte</code>.</li>
            <li>L’outil garde les routes et pistes, voies ferrées, cours d’eau, plans d’eau, forêts, zones bâties, limites et localités ; il simplifie les tracés (4 m) et compresse le tout. Exemple : 1° × 1° autour de Ouagadougou → 3,5 Mo, environ 20 s.</li>
            <li>Copiez le fichier <code>.mbvcarte</code> sur clé USB ou sur le partage de la classe ; chaque poste l’importe avec <b>Gérer les cartes…</b> (il reste sur le poste, comme les tuiles d’altitudes).</li></ol>
            <div class="note">Données © les contributeurs d’OpenStreetMap, sous licence ODbL 1.0 (<code>openstreetmap.org/copyright</code>) : la mention est écrite dans le paquet et affichée sous la carte. Le téléchargement depuis Geofabrik est autorisé ; ne téléchargez jamais en masse les tuiles du serveur d’OpenStreetMap.</div>`,
        },
        {
          id: 'uit',
          title: 'Cartes numériques de l’UIT-R',
          html: `<p>Les recommandations de propagation de l’<b>UIT-R</b> donnent leurs paramètres climatiques sous forme de <b>cartes mondiales</b> : une grille régulière de valeurs (par exemple tous les 0,125° pour la pluie), accompagnée de deux grilles qui donnent la latitude et la longitude de chaque point. Entre les points, la valeur est <b>interpolée</b> selon la recommandation UIT-R P.1144 (bilinéaire le plus souvent, bicubique ou plus proche voisin selon la carte).</p>
            <ul><li><b>Importer</b> : réglages du projet (cliquez sur le fond du canevas), rubrique <b>Propagation et plan de fréquences → Gérer les cartes UIT…</b>, puis <b>Importer des cartes…</b>. Choisissez l’<b>archive .zip</b> de la recommandation telle que l’UIT la publie (plusieurs archives à la fois si besoin), ou ses fichiers texte sélectionnés ensemble : le fichier de valeurs et ses fichiers <code>LAT</code> et <code>LON</code>.</li>
            <li><b>Cartes reconnues</b> : intensité de pluie R0,01 (P.837), hauteur de l’isotherme 0 °C h0 (P.839), gradient de réfractivité dN1 et terme humide médian Nwet (P.453), facteurs des trajets multiples dN75 et log K (P.530), densité de vapeur d’eau au sol, hauteur d’échelle et altitude de référence (P.836), température moyenne annuelle (P.1510). Dans une archive de l’UIT, seules ces cartes sont lues : les archives contiennent aussi des centaines de cartes mensuelles, des notices et des logiciels, qui sont laissés de côté (leur nombre est indiqué). Une autre carte, donnée en fichiers texte, est gardée sous son nom. Le sens des latitudes et la convention des longitudes (−180 à 180 ou 0 à 360) sont lus dans les fichiers <code>LAT</code> et <code>LON</code> du même dossier que la carte.</li>
            <li><b>Où les trouver</b> (une connexion est nécessaire une seule fois) : site de l’UIT, rubrique <i>Recommandations UIT-R</i>, série <i>P</i>, page de chaque recommandation : fichier .zip des données qui accompagne le texte (P.837-8, P.839-4, P.453-14, P.530-19, P.836-6, P.1510-1 ; celui de la P.453 pèse environ 250 Mo). Ces fichiers se copient ensuite sur clé USB ou sur le partage de la classe.</li>
            <li><b>Sur le poste</b> : comme les altitudes, les cartes sont gardées dans le navigateur, <b>sans aucun envoi</b>, et servent hors connexion. Elles ne sont pas fournies avec l’application (la reproduction des données de l’UIT est soumise à son accord) : importez-les sur chaque poste.</li>
            <li><b>Valeur en un point</b> : saisissez une latitude et une longitude en degrés décimaux (sud et ouest négatifs), puis <b>Lire les valeurs</b> : chaque carte importée donne sa valeur, par exemple R0,01 au site d’un bond.</li>
            <li><b>Deux versions</b> d’une même recommandation : la plus récente est lue.</li></ul>
            <div class="note">Les calculs utilisent ces cartes quand le projet est réglé sur les <b>modèles UIT-R complets</b> (${link('guide-propagation', 'climat', 'Climat et disponibilité')}) ; en modèles pédagogiques, elles se consultent seulement. Données : © UIT, recommandations UIT-R de la série P.</div>`,
        },
        {
          id: 'catalogue',
          title: 'Catalogues constructeurs : antennes et radios',
          html: `<p>Les constructeurs d’antennes publient, pour chaque modèle, un <b>fichier de diagramme</b> : gain, fréquence, ouvertures à −3 dB, rapport avant / arrière et diagrammes de rayonnement mesurés, en copolarisation et souvent en polarisation croisée. Ce sont ces fichiers qu’utilisent les logiciels de planification professionnels.</p>
            <ul><li><b>Importer</b> : réglages du projet (cliquez sur le fond du canevas), rubrique <b>Propagation et plan de fréquences → Gérer les catalogues…</b>, puis <b>Importer des antennes…</b>. Formats lus : Planet <code>.msi</code> (aussi <code>.pln</code>), NSMA <code>.ant</code> / <code>.nsm</code> (TIA/EIA-804), et les <b>archives .zip</b> qui en regroupent plusieurs. Le format est reconnu au contenu du fichier ; un fichier abîmé est signalé sans empêcher la lecture des autres.</li>
            <li><b>Où les trouver</b> : sur le site de chaque fabricant d’antennes (fiches produit, rubrique de téléchargement des diagrammes « .msi » ou « NSMA »), ou fournis avec les logiciels de planification. Ils se copient ensuite sur clé USB ou sur le partage de la classe.</li>
            <li><b>Consulter</b> : la liste donne le fabricant, le modèle, la plage de fréquences, le gain, les ouvertures, le rapport avant / arrière, la polarisation et les coupes disponibles (H, V, HH, HV, VV, VH). Un clic sur une ligne dessine le <b>diagramme polaire</b> horizontal (copolarisation en trait plein, polarisation croisée en pointillés, sur 40 dB) et donne l’affaiblissement à 5°, 30° et 180°, la XPD dans l’axe et le diamètre de la parabole de même gain.</li>
            <li><b>Sur le poste</b> : comme les altitudes et les cartes de l’UIT, les antennes sont gardées dans le navigateur, <b>sans aucun envoi</b>. Elles ne sont pas fournies avec l’application : importez-les sur chaque poste.</li>
            <li><b>Utiliser une antenne dans un bond</b> : sélectionnez l’antenne FH, paramètre <b>Modèle (catalogue constructeur)</b> : la liste propose les antennes du poste dont la bande couvre celle de l’ODU. Le bilan prend alors le <b>gain du fichier</b> (ramené à la fréquence du bond : + 20·log(f / f0)), le <b>diagramme</b> pour la perte de dépointage, les gains hors axe des brouilleurs (interférences, C/I) et, en double polarisation, la <b>XPD</b> de l’antenne (coupe de polarisation croisée dans l’axe). Un message du bilan rappelle l’antenne utilisée et signale une antenne hors de sa bande.</li>
            <li><b>Projet ouvert sur un autre poste</b> : le fichier du projet garde une copie de l’antenne (voir <b>Équipements du projet</b> ci-dessous) ; il donne donc les mêmes résultats sans import. Seul un ancien fichier, ou un fichier enregistré sans les équipements, a besoin de l’antenne du poste : sinon, le bilan le signale et revient au modèle générique (diamètre, enveloppe UIT-R F.699).</li></ul>
            <div class="note">Sans modèle choisi, rien ne change : gain tiré du diamètre et enveloppe de diagramme de l’UIT-R F.699. Comparez les deux : écart de gain, lobes secondaires, polarisation croisée.</div>
            <p><b>Fiches radio.</b> La fiche technique d’un équipement radio donne, pour chaque <b>largeur de canal</b> et chaque <b>modulation</b>, le seuil de réception à TEB 10⁻⁶, la puissance d’émission maximale et le débit ; souvent aussi la signature (Kn) et le gain du XPIC (XPIF). Ces valeurs remplacent les valeurs types du simulateur.</p>
            <ul><li><b>Préparer la fiche</b> : dans <b>Gérer les catalogues…</b>, enregistrez le <b>modèle de fiche (CSV)</b> et remplissez-le dans un tableur avec la documentation du constructeur : une ligne par canal et par modulation (colonnes <code>fabricant</code>, <code>modele</code>, <code>bande_min_ghz</code>, <code>bande_max_ghz</code>, <code>canal_mhz</code>, <code>modulation</code>, <code>seuil_dbm</code>, <code>puissance_dbm</code>, <code>debit_mbps</code>, <code>kn</code>, <code>xpif_db</code> ; les quatre dernières sont facultatives). Séparateur « ; » avec virgule décimale (tableur en français) ou « , » avec point ; un fichier peut décrire plusieurs radios. Le format <code>.json</code> est aussi lu (champs <code>fabricant</code>, <code>modele</code>, <code>bandesGHz</code>, <code>xpifDb</code>, <code>canaux</code> : <code>largeurMHz</code> et <code>modulations</code>).</li>
            <li><b>Contrôles à l’import</b> : les modulations sont rangées par nombre de bits par symbole (QPSK = 4QAM, 16QAM… 4096QAM) ; une fiche est refusée, avec le numéro de ligne, si un seuil ne monte pas avec la modulation, si le débit baisse, si une modulation est en double ou inconnue, ou si une valeur est invraisemblable (seuil hors de −130 à −10 dBm : unité oubliée ?). Une valeur absente (puissance, débit, bandes) est signalée dans les remarques de la fiche. La liste <b>Fiches radio</b> donne bandes, canaux, modulations et XPIF ; un clic affiche les seuils de chaque canal.</li>
            <li><b>Utiliser une fiche dans un bond</b> : sélectionnez l’ODU (ou la Full-Outdoor), paramètre <b>Fiche radio (catalogue constructeur)</b>, à choisir aux deux extrémités. Le bilan prend les <b>seuils</b> et les <b>débits</b> de la fiche pour la largeur de canal choisie (C/N requis = seuil − bruit), le <b>XPIF</b> en double polarisation et, en modèles UIT complets, le <b>Kn</b> de chaque modulation (P.530-19 § 7). Les modulations propres à la fiche (2048QAM, 4096QAM…) apparaissent dans le choix de la modulation maximale de l’IDU.</li>
            <li><b>Puissance par modulation</b> : la puissance réglée sur l’ODU est celle de la <b>modulation maximale</b>, plafonnée par la fiche (un message le signale). Les modulations plus basses sont émises plus fort, de l’écart donné par la fiche (colonne <b>Ptx</b> du tableau des modulations) : la marge avant coupure en QPSK et la disponibilité en tiennent compte.</li>
            <li><b>Fiche absente</b> (ni dans le projet ni sur le poste), canal absent de la fiche, fréquence hors de ses bandes : le bilan le signale ; dans les deux premiers cas, il revient aux seuils et débits génériques.</li></ul>
            <div class="note">Une fiche remplie avec les valeurs génériques du simulateur donne exactement les mêmes résultats que sans fiche : c’est un bon moyen de vérifier une fiche saisie à la main. Sous Node : <code>node tools/radio.js fiches/</code> contrôle les fiches, <code>node tools/calculer.js projet.json --catalogue fiches/</code> calcule avec elles.</div>
            <p><b>Équipements du projet.</b> Comme dans les logiciels de planification professionnels, le <b>fichier du projet garde une copie</b> des antennes et des fiches radio qu’il utilise (et d’elles seules) : copiées dès qu’on les choisit dans l’inspecteur, enregistrées avec le projet, elles <b>font foi</b>. Le calcul cherche d’abord la copie du projet, puis le catalogue du poste, puis prend le modèle générique. Le même projet donne ainsi les <b>mêmes résultats sur tous les postes</b>, sans import.</p>
            <ul><li><b>Tableau « Équipements du projet »</b> (dans <b>Gérer les catalogues…</b>) : pour chaque équipement utilisé, copie <b>identique</b> à celle du poste, <b>différente</b> (le bilan le rappelle ; le calcul garde la copie du projet), ou <b>absente de ce poste</b> (projet reçu d’un autre poste). Boutons : <b>Reprendre celle du poste</b> (les résultats peuvent changer ; annulable), <b>Copier sur le poste</b> ou <b>Ajouter au poste</b> (pour s’en servir dans d’autres projets).</li>
            <li><b>Modifier</b> une fiche radio du poste : seuils, puissances, débits et Kn de chaque modulation, bandes, XPIF ; une antenne : fabricant, modèle, gain, fréquences, polarisation, commentaire (les diagrammes ne se modifient pas : réimportez le fichier). Les mêmes contrôles qu’à l’import s’appliquent : une valeur incohérente est refusée avec son motif. L’identifiant ne change pas ; si le projet ouvert en garde une copie, l’application propose de la remplacer.</li>
            <li><b>Dupliquer</b> : copie sous un autre nom de modèle (par exemple « mesurée sur site »), pour garder la fiche d’origine. <b>Exporter</b> : fiche radio en CSV (format du modèle), antenne en <code>.msi</code> (ou en NSMA si elle a des coupes de polarisation croisée ou une plage de fréquences) ; le fichier exporté se relit à l’identique.</li>
            <li><b>Partager un projet sans les données des constructeurs</b> : réglages du projet, case <b>Équipements dans le fichier</b>. Le fichier est alors enregistré sans les copies (l’historique d’annulation les garde) ; le poste qui l’ouvre doit avoir les mêmes antennes et fiches.</li></ul>
            <div class="note">Un fichier enregistré par une version précédente (format 4 ou moins) n’a pas de copie : il utilise le catalogue du poste, comme avant, et la copie est faite à la première modification. Sous Node, <code>node tools/calculer.js projet.json</code> calcule un projet avec ses copies, sans <code>--catalogue</code>.</div>
            <p><b>Catalogue de démonstration.</b> Pour s’exercer sans fichier de constructeur, le bouton <b>Ajouter le catalogue de démonstration</b> (dans <b>Gérer les catalogues…</b>) enregistre sur le poste trois antennes paraboliques (0,6 et 1,2 m à 18 GHz, 1,2 m à 8 GHz : diagrammes d’après l’enveloppe UIT-R F.699, polarisation croisée) et deux fiches radio (RADIO-8 et RADIO-18 : canaux de 28 et 56 MHz, QPSK à 1024QAM, gain système). Fabricant « DÉMONSTRATION » : <b>valeurs typiques, pas celles d’un constructeur</b>. Le TP 23 s’en sert.</p>
            <p><b>Contrôle à ± 0,5 dB contre la documentation du constructeur.</b> Une fiche saisie à la main peut contenir une faute de frappe ou une colonne décalée. Le critère retenu est celui des logiciels de planification : <b>± 0,5 dB</b>.</p>
            <ul><li><b>Gain système</b> : si la documentation donne le gain système (puissance − seuil) de chaque modulation, recopiez-le dans la colonne facultative <code>gain_systeme_db</code> (JSON : <code>gainSystemeDb</code>). À l’import, un écart de plus de 0,5 dB avec puissance − seuil est signalé dans les remarques de la fiche (la fiche est gardée) ; si la puissance manque, elle est déduite du gain système. Le détail de la fiche (<b>Gérer les catalogues…</b>, clic sur la ligne) affiche le contrôle modulation par modulation, et <b>Modifier</b> permet de corriger la saisie.</li>
            <li><b>Comparaison au modèle générique</b> (à titre indicatif) : le même tableau donne le seuil générique du simulateur pour le même canal (bruit du récepteur de la bande + C/N requis) et l’écart avec la fiche. Le calcul utilise toujours la fiche ; cet écart montre ce que les valeurs pédagogiques ont de réaliste.</li>
            <li><b>Banc de validation</b> (enseignant, sous Node) : <code>node tools/validation.js --fiches DOSSIER</code> lit les fiches du dossier et des <b>cas de bilan publiés</b> (exemple de bilan du constructeur, rapport d’un logiciel de planification : distance, fréquence, gains, pertes, puissance, RSL et marge attendus ; modèle : <code>node tools/radio.js --modele-cas</code>). Il contrôle les gains système, vérifie que le bilan du simulateur reprend exactement les seuils et débits de la fiche (marges recalculées indépendamment), et reproduit chaque cas à ± 0,5 dB (absorption des gaz du cas si elle est donnée). Avec <code>--csv rapport.csv</code>, le détail des cas est écrit dans <code>rapport-fiches.csv</code>. Code de sortie 0 si tout est conforme, 1 sinon. Les fichiers des constructeurs restent sur le poste : jamais dans le dépôt ni dans les paquets.</li>
            <li><b>Dossier technique</b> : la section <b>Équipements des constructeurs</b> liste les antennes et fiches radio utilisées, où elles le sont (équipement, canal), leur source (copie du projet, poste), leur empreinte et le résultat du contrôle ± 0,5 dB. Un projet dont les sections du dossier ont été enregistrées avant cette version n’a pas cette section cochée.</li></ul>`,
        },
        {
          id: 'fond',
          title: 'Fond de carte (hors ligne ou OpenStreetMap en ligne)',
          html: `<p>Sous le réseau, le plan peut afficher un <b>fond de carte</b>, sans connexion Internet (réglages du projet, rubrique <b>Fond de carte</b>). Il ne change aucun calcul.</p>
            <ul><li><b>Carte routière (paquet OSM)</b> : routes (autoroutes, nationales, régionales, départementales, voies locales), pistes, voies ferrées, fleuves et rivières, lacs et retenues, forêts, zones bâties, limites du pays et des régions, noms des localités, d’après <b>OpenStreetMap</b>. Le paquet (<code>.mbvcarte</code>) est préparé une fois par l’enseignant (${link('guide-fichiers', 'paquet-carte', 'Préparer un paquet de carte')}), puis importé sur chaque poste avec <b>Gérer les cartes…</b> : la vue se place sur la carte. Les détails apparaissent en zoomant (voies locales et hameaux à grande échelle seulement). La mention « © les contributeurs d’OpenStreetMap (ODbL 1.0) » et la date des données s’affichent en haut à droite du plan : reprenez-la sur vos documents.</li>
            <li><b>Relief ombré</b> : teintes selon l’altitude (vert des plaines au brun des reliefs) et ombrage des pentes (soleil au nord-ouest, relief exagéré 3 fois pour les régions plates), calculés avec les tuiles d’altitudes importées (${link('guide-fichiers', 'mnt', 'Altitudes du terrain')}). Les zones sans tuile restent transparentes. Au-delà de 9 cases de 1° visibles, zoomez.</li>
            <li><b>Courbes de niveau</b> (rubrique Fond de carte, liste <b>Courbes de niveau</b>) : lignes d’égale altitude tracées d’après les tuiles d’altitudes, seules ou sur le relief ombré, comme sur une carte topographique. <b>Automatiques</b> : l’équidistance (écart d’altitude entre deux courbes) est choisie selon le dénivelé de la zone visible, 15 courbes au plus et 5 m au moins (précision des MNT) ; ou fixée de 5 à 500 m. Une courbe sur cinq, la <b>courbe maîtresse</b>, est plus épaisse et porte son altitude en mètres. L’équidistance retenue et les altitudes extrêmes de la zone s’affichent sous le réglage. Courbes serrées = pente forte ; courbes fermées concentriques = colline (ou cuvette) : c’est là qu’un bond risque d’être masqué. Aucun effet sur les calculs.</li>
            <li><b>Palette du relief</b> et <b>ombrage</b> (rubrique Fond de carte) : <b>Hypsométrique (teintes fixes)</b> : vert des plaines, ocre et brun des reliefs, blanc des sommets, la même couleur pour la même altitude partout (comparaison entre régions) ; <b>Hypsométrique étirée sur la vue</b> : toute la gamme de couleurs entre l’altitude la plus basse et la plus haute de la zone affichée, pour voir de faibles dénivelés (plaine du Sahel) ; <b>Niveaux de gris</b> : du gris foncé (bas) au blanc (haut), étirés sur la vue, comme les cartes d’altitude de Pathloss. <b>Ombrage</b> : exagération verticale de l’éclairage rasant (soleil au nord-ouest), de 0 (teintes seules, sans ombre) à 10 ; 3 par défaut. Une <b>légende des altitudes</b> s’affiche en bas à gauche du plan : barre de couleurs de la palette, graduations rondes et altitudes extrêmes de la zone affichée (elles changent quand on se déplace : la palette étirée aussi).</li>
            <li><b>Quadrillage</b> (rubrique Fond de carte) : lignes de coordonnées graduées sur le plan, comme sur une carte topographique. <b>Latitude / longitude</b> : parallèles et méridiens tous les 10° à 1″, cotés en degrés et minutes (12°16′N, 1°24′W) ; <b>UTM (km)</b> : lignes de même abscisse (E) et de même ordonnée (N) en tirets, de 100 m à 100 km, cotées en mètres, avec la zone, la bande et le pas en haut à gauche (« UTM 30P · WGS 84 · 5 km »). Le pas s’adapte au zoom (90 px au moins entre deux lignes). Les lignes UTM sont légèrement inclinées par rapport au plan : c’est la <b>convergence des méridiens</b> (écart entre le nord du quadrillage et le nord géographique). Sur une vue à cheval sur deux zones, le quadrillage est tracé dans la zone du centre de la vue. Aucun effet sur les calculs ; fonctionne sans tuile ni carte importée.</li>
            <li><b>Carte importée</b> (<b>Gérer les cartes…</b>) : une image <code>.png</code> ou <code>.jpg</code> en degrés WGS 84, avec son fichier de géoréférencement (<code>.pgw</code>, <code>.jgw</code>, <code>.wld</code>, à sélectionner avec l’image ; export « Enregistrer comme image » de QGIS), une superposition Google Earth <code>.kmz</code> (ou <code>.kml</code> avec son image), ou une image seule dont on saisit les bords (nord, sud, ouest, est). Une carte tournée ou en projection (UTM) est refusée : exportez-la en WGS 84 (EPSG:4326).</li>
            <li>La carte est gardée <b>sur ce poste</b> (comme les tuiles) ; le projet ne retient que son choix. Sur un autre poste, importez-y la même carte.</li>
            <li><b>Opacité du fond</b> : à baisser pour mieux lire le réseau.</li>
            <li>Le fond est placé d’après l’origine du plan et l’échelle (ou les coordonnées réelles des sites) : réglez l’origine sur la région étudiée. Vérifiez que vous avez le droit d’utiliser une carte importée (licence, mention de la source sur vos documents).</li>
            <li>Relief ombré, carte importée et paquet OSM se superposent : le paquet est dessiné au-dessus (sur un fond clair s’il est seul).</li></ul>
            <p><b>Fond OpenStreetMap en ligne</b> (rubrique du même nom, <b>désactivé par défaut</b>) : affiche les tuiles d’un serveur de cartes pour la zone visible. C’est un <b>envoi réseau</b> : le serveur reçoit l’adresse IP du poste et la zone consultée.</p>
            <ul><li>Le réglage est gardé <b>sur ce poste</b> seulement, jamais dans le projet : ouvrir un projet ne déclenche aucune connexion. Il est absent et arrêté <b>pendant un examen</b>.</li>
            <li>Adresse des tuiles : <code>https://tile.openstreetmap.org/{z}/{x}/{y}.png</code> par défaut, modifiable (serveur de l’établissement, fournisseur avec clé) ; <code>https://</code> obligatoire, avec <code>{z}</code>, <code>{x}</code> et <code>{y}</code>.</li>
            <li>Les tuiles sont demandées <b>2 à la fois</b> au plus, seulement pour la zone affichée (48 tuiles au plus : sinon zoomez), sans téléchargement préalable, conformément à la politique d’usage des tuiles d’OpenStreetMap ; la mention de la source s’affiche. Pour travailler hors connexion, utilisez un paquet de carte.</li>
            <li>Ouverte depuis un fichier du poste (sans serveur web), la page peut voir certaines tuiles refusées par le serveur de cartes ; le site de l’application n’a pas ce problème.</li></ul>
            <p><b>Lire la carte</b> : coordonnées (degrés-minutes-secondes, décimal ou UTM) et altitude sous le pointeur dans la barre d’état, distance depuis le site sélectionné, et <b>règle</b> (${kbd('R')}) avec profil rapide entre deux points : voir ${link('guide', 'canevas', 'Se déplacer sur le plan')}.</p>`,
        },
        {
          id: 'revisions',
          title: 'Révisions du projet (indices A, B, C…)',
          html: `<p>Une <b>révision</b> fige l’état d’un projet remis (étude, appel d’offres, dossier d’exécution) sous un <b>indice</b> : A pour la première émission, puis B, C… à chaque modification diffusée. Réglages du projet (clic sur le fond du canevas), rubrique <b>Révisions du projet</b>, bouton <b>Révisions…</b>. Le résumé de la rubrique donne le dernier indice et le nombre de <b>modifications non figées</b> depuis.</p>
            <ul><li><b>Figer l’indice…</b> : indiquez l’auteur et l’<b>objet des modifications</b> (proposé automatiquement : équipements, liens, flux et réglages ajoutés, retirés ou modifiés depuis l’indice précédent, avec les valeurs avant → après). La révision garde le projet <b>tel que conçu</b> (pannes simulées réparées, coupures et dépointages retirés, ciel clair), ses <b>résultats principaux</b> (par liaison radio : état, débit, RSL ou Es/N0, marge, modulation, disponibilité ; par service : état, débit, RTT), la <b>version du moteur</b> et les <b>méthodes de calcul</b>, la date et l’auteur.</li>
            <li><b>Viser…</b> : <b>circuit de validation</b> de l’indice, dans cet ordre : <b>établi par</b> (l’auteur, visé en figeant l’indice s’il est nommé, avec sa fonction), <b>vérifié par</b> (une autre personne, qui contrôle hypothèses et résultats ; observation facultative), puis <b>approuvé par</b>. Une révision <b>approuvée</b> est verrouillée : elle ne peut plus être visée ni supprimée. Le statut (non visée, établie, vérifiée, approuvée) s’affiche dans la liste et dans le résumé.</li>
            <li><b>Empreinte d’intégrité</b> : en figeant l’indice, son contenu (projet, résultats, méthodes, version du moteur, indice, date, auteur, objet) est <b>scellé</b> par une empreinte <b>SHA-256</b> (64 caractères hexadécimaux, les 8 premiers sous l’indice dans la liste). La moindre modification de ce contenu donne une autre empreinte : un fichier retouché en dehors de l’application est signalé à l’ouverture (« contenu modifié en dehors de l’application ») et la révision, gardée, ne fait plus foi (✗ dans la liste). L’<b>empreinte de l’indice visé</b> ajoute les visas : elle change à chaque visa. Les deux sont affichées avec les résultats.</li>
            <li><b>Signature électronique</b> : un visa peut être <b>signé électroniquement</b> (ECDSA P-256, cryptographie standard du navigateur). La colonne « Signature électronique » des résultats indique pour chaque visa : <b>✔ signé</b> avec l’identifiant de la clé (16 premiers caractères), <b>✗ signature invalide</b>, ou « non signé » (visa manuscrit). La signature porte sur le contenu scellé de l’indice, les visas précédents et le visa lui-même : toute retouche après la signature la rend invalide, ce qui est signalé dans le journal à l’ouverture du projet. Les signatures se vérifient dans toutes les versions, sans la clé de la personne qui a signé : la clé publique accompagne chaque visa signé. Elles prouvent qu’un visa vient de la clé d’un poste donné, non l’identité juridique de la personne (qui demanderait un certificat délivré par une autorité de certification) : comparez l’identifiant de la clé à celui que la personne vous a communiqué.</li>
            <li><b>Vérifier un projet reçu…</b> (réglages du projet, ou bouton <b>Vérifier…</b> de la fenêtre Révisions) : contrôle un fichier de projet <b>sans l’ouvrir</b> sur le canevas ni le modifier, ou le projet ouvert. Pour chaque indice : <b>intégrité</b> du contenu figé (empreinte), <b>signatures</b> des visas, <b>recalcul</b> des résultats figés par le moteur de ce poste (tableau des écarts : valeur figée, valeur recalculée). Verdict : <b>✔ conforme</b> ; <b>! à examiner</b> (aucun indice, écarts expliqués par une autre version du moteur, des méthodes ou des données absentes de ce poste — tuiles d’altitudes, cartes UIT —, signature d’une clé inconnue, <b>approbation</b> sans signature électronique d’une clé reconnue) ; <b>✗ non conforme</b> (contenu modifié, signature invalide, écart avec le même moteur, visa signé par la clé d’une autre personne, révision écartée). Chaque indice affiche deux lignes distinctes : <b>Intégrité</b> (le contenu n’a pas changé depuis qu’il a été scellé) et <b>Authenticité</b> (nombre de visas signés par une clé reconnue). L’empreinte ne dit pas <b>qui</b> a scellé : n’importe qui peut recalculer celle d’un fichier retouché. Un visa non signé, ou signé par une clé que le poste ne connaît pas, laisse l’authenticité <b>non établie</b> ; seule l’approbation, qui fait foi, rend alors le verdict « à examiner ». Le champ <b>Empreinte d’un dossier imprimé</b> (8 caractères au moins, espaces admis) indique à quel indice correspond un dossier papier, ou s’il ne correspond à aucun. <b>Clés publiques connues</b> : importez les fichiers .json « clé publique » de vos interlocuteurs ; les visas signés par ces clés sont alors attribués à leur nom, et un visa portant un autre nom que celui de sa clé est signalé.</li>
            <li><b>Résultats</b> : visas, empreintes et valeurs figées de l’indice, telles qu’elles ont été calculées à l’époque (elles ne sont jamais recalculées).</li>
            <li><b>Comparer</b> : modifications entre l’indice et le projet actuel.</li>
            <li><b>Exporter</b> : enregistre le projet de l’indice dans un fichier <code>.json</code> séparé, qui s’ouvre comme un autre projet.</li>
            <li><b>Restaurer</b> : remplace le projet actuel par celui de l’indice (les révisions sont gardées). <b>Supprimer</b> (✕) retire la dernière révision. Ces deux actions s’annulent (Modifier › Annuler).</li></ul>
            <p>Les révisions sont enregistrées <b>dans le fichier du projet</b> (format 8) ; un fichier d’une version précédente s’ouvre sans révision. Les pannes simulées, coupures, dépointages et la pluie du moment n’apparaissent jamais dans une révision ni dans ses modifications. Pendant un examen, les révisions ne sont pas disponibles.</p>
            <p>Exercice complet : <b>TP 25</b> (circuit de validation d’un dossier remis par un sous-traitant : indice retouché, vérification, empreinte d’un dossier papier, nouvel indice vérifié).</p>
            <!--ens:revisions-->`,
        },
        {
          id: 'mesures-rsl',
          title: 'Relevés RSL de terrain (mesure contre calcul)',
          html: `<p>Les <b>niveaux reçus (RSL) relevés sur un réseau réel</b> (logiciel de gestion de l’IDU, recette, visite de maintenance) se comparent au calcul du simulateur : réglages du projet (clic sur le fond du canevas), rubrique <b>Mesures de terrain</b>, bouton <b>Relevés RSL…</b>. Les relevés sont enregistrés <b>dans le projet</b> ; ils ne changent aucun calcul et rien n’est envoyé.</p>
            <ul><li><b>Importer des relevés…</b> : fichier CSV (séparateur <code>;</code> avec virgule décimale, ou <code>,</code> avec point) ou classeur Excel <code>.xlsx</code> (première feuille), une ligne d’en-tête puis un relevé par ligne. Colonnes : <code>date</code>, <code>site_emission</code>, <code>site_reception</code>, <code>rsl_dbm</code> ; facultatives : <code>ptx_dbm</code> (puissance d’émission relevée), <code>pluie_mm_h</code>, <code>source</code>, <code>remarque</code>. Les en-têtes sont reconnus sans accents ni unités (« RSL (dBm) », « Site réception »…). Le bouton <b>Modèle de fichier</b> donne un exemple à remplir.</li>
            <li>Les sites sont reconnus par leur <b>nom dans le projet</b> (sans tenir compte des majuscules). Le site de réception seul suffit si un seul bond FH y arrive ; sinon, ajoutez le site d’émission ou une colonne <code>liaison</code> (nom du bond, par exemple « FH Site A ↔ Site B », ou « Site A / Site B » avec le site de réception).</li>
            <li>Dates : <code>2026-12-10 14:30</code>, <code>10/12/2026 14h30</code> ou date d’Excel. Un fichier importé deux fois n’ajoute pas de doublon ; chaque ligne refusée est signalée (site inconnu, RSL hors de −120 à 0 dBm, date impossible…).</li>
            <li>Saisie à la main : choisissez le bond et le sens, la date et le RSL, puis <b>Ajouter le relevé</b>.</li></ul>
            <p><b>Comparaison.</b> Chaque relevé est comparé au <b>RSL calculé en ciel clair</b> pour le même sens : sans pluie, sans écart de recette ni panne simulés. Si la puissance d’émission relevée diffère de celle du projet, le calcul est corrigé de cet écart. Un relevé <b>sous la pluie</b> est affiché mais exclu des moyennes. Pour chaque bond et chaque sens : nombre de relevés, <b>écart moyen</b> mesure − calcul, écart-type et conclusion :</p>
            <ul><li><b>écart moyen dans ± 2 dB</b> : le calcul est confirmé par la mesure ;</li>
            <li><b>mesure plus faible</b> que le calcul : pertes non prévues à rechercher (connecteurs, câble ou guide d’onde, pointage, obstacle sur le trajet, puissance réglée) ;</li>
            <li><b>mesure plus forte</b> : pertes comptées en trop dans le projet, ou relevé à contrôler ;</li>
            <li><b>relevés dispersés</b> (écart-type de plus de 3 dB) : évanouissements pendant les relevés, ou relevés à reprendre.</li></ul>
            <p>Le bilan d’un bond FH (onglet Bilan de liaison) rappelle ses relevés dans le sens affiché (et ses ${link('guide-fichiers', 'journaux-supervision', 'journaux de supervision')}). <b>Exporter la comparaison</b> donne un CSV avec le calcul, la correction de puissance et l’écart de chaque relevé (relu par l’import). Sous Node, <code>node tools/calculer.js projet.json</code> écrit aussi <code>mesures.csv</code>.</p>
            <div class="note">À ne pas confondre avec la <b>fiche de recette</b> (bilan sans sélection) : celle-ci compare le calcul à la valeur <b>simulée</b> affichée par l’équipement ; les relevés RSL viennent d’un <b>vrai</b> réseau.</div>`,
        },
        {
          id: 'mesures-roulant',
          title: 'Mesures en roulant (couverture BLR et 4G)',
          html: `<p>Une <b>mesure en roulant</b> (drive test) relève, le long d’un trajet, la position GPS et le niveau reçu d’un émetteur : <b>RSRP</b> d’une cellule 4G (BTS/gNodeB du projet) ou <b>RSL / RSSI</b> d’une station BLR. Réglages du projet, rubrique <b>Mesures de terrain</b>, bouton <b>Mesures en roulant…</b>. Les points sont enregistrés <b>dans le projet</b> ; ils ne changent aucun calcul et rien n’est envoyé.</p>
            <ul><li><b>Importer un parcours…</b> : fichier CSV, TXT à tabulations (export d’une application de mesure) ou Excel <code>.xlsx</code>, une ligne d’en-tête puis un point par ligne : <code>date</code>, <code>latitude</code>, <code>longitude</code> (degrés décimaux ou DMS) et le niveau en dBm : <code>rsrp</code> (cellule 4G) ou <code>rssi</code>, <code>rsl</code>, <code>level</code>, <code>rxlev</code> (station BLR). Colonne facultative <code>cellule</code> : nom de l’émetteur ou de son site dans le projet ; sinon, choisissez l’émetteur avant l’import. Un fichier qui mesure plusieurs émetteurs donne un parcours par émetteur. <b>Modèle de fichier</b> : exemple à remplir.</li>
            <li>Points refusés et signalés : position absente (0 ; 0 = pas de GPS), niveau vide ou hors de −150 à 0 dBm. 50 000 points au plus par parcours, 200 000 par projet.</li>
            <li><b>Antenne de mesure</b> : hauteur (1,5 m par défaut : téléphone dans la main ou sur le tableau de bord), gain et pertes (véhicule, câble) ; elles entrent dans le calcul.</li></ul>
            <p><b>Calcul en chaque point</b> : niveau <b>médian</b> prévu par le simulateur, avec les réglages de l’émetteur (sans écart de recette ni panne matérielle simulés) :</p>
            <ul><li>cellule 4G : RSRP d’<b>Okumura-Hata</b> (COST-231 Hata au-delà de 1 500 MHz) selon l’environnement de la cellule, <b>sans marge d’ombrage</b> (valeur atteinte en 50 % des emplacements) ;</li>
            <li>station BLR : puissance, gain du secteur, perte hors secteur (azimut), espace libre, gaz et diffraction sur le profil (relief réel si le projet l’utilise).</li></ul>
            <p><b>Analyse</b> : écart moyen mesure − calcul, écart-type, erreur quadratique, corrélation, distance des points et <b>pente de l’écart</b> (dB par décade de distance). Les points à moins de 50 m de l’émetteur sont exclus. Un <b>nuage de points</b> (mesure en fonction du calcul, diagonale et bande de ± 6 dB) et un <b>histogramme</b> des écarts (classes de 2 dB) aident à juger le modèle :</p>
            <ul><li>écart moyen dans ± 2 dB : modèle confirmé en moyenne ; l’écart-type (souvent 6 à 10 dB en roulant) mesure l’<b>ombrage</b> du lieu ;</li>
            <li>mesure plus faible : modèle optimiste (encombrement, végétation, bâti non comptés) ; plus forte : modèle pessimiste ;</li>
            <li>écart qui varie de plus de 10 dB par décade de distance : la <b>pente</b> du modèle est à revoir.</li></ul>
            <p><b>Sur le plan</b> : les points du parcours choisi, colorés selon le niveau mesuré ou selon l’écart au calcul, avec leur légende (en haut à droite). <b>Exporter la comparaison</b> : CSV avec distance, calcul et écart de chaque point (relu par l’import). Sous Node, <code>node tools/calculer.js</code> écrit aussi <code>parcours.csv</code> (statistiques de chaque parcours).</p>`,
        },
        {
          id: 'recalage-modele',
          title: 'Recalage du modèle sur les mesures',
          html: `<p>Sous l’analyse d’un parcours (fenêtre <b>Mesures en roulant…</b>), la rubrique <b>Recalage du modèle</b> ajuste une correction C(d) de l’écart mesure − calcul sur <b>tous</b> les parcours du même émetteur (points exclus mis à part) :</p>
            <ul><li><b>décalage seul</b> : C = a (moyenne des écarts) ; corrige un encombrement, une perte de câble ou un gain mal connus ;</li>
            <li><b>décalage et pente</b> : C = a + b·log(d) (droite des moindres carrés) ; corrige aussi la pente du modèle (Okumura-Hata, espace libre de la BLR). Il faut des distances d’au moins 1 à 2.</li></ul>
            <p>Le simulateur affiche l’erreur quadratique <b>avant</b> recalage, <b>après ajustement</b> (sur les points qui ont servi : toujours flatteuse) et l’<b>erreur de contrôle</b> : le trajet est coupé en 5 tronçons consécutifs, chacun est prévu par le recalage des 4 autres (<b>validation croisée</b>). Des tronçons plutôt qu’un tirage au hasard : deux points voisins subissent le même ombrage, et un point de contrôle trop proche d’un point d’ajustement rendrait le contrôle trop optimiste. Un recalage est <b>utile</b> s’il réduit l’erreur de contrôle d’au moins 0,3 dB ; la pente n’est conseillée que si elle fait encore 0,3 dB mieux que le décalage seul (un modèle plus simple se généralise mieux). 20 points au moins.</p>
            <p><b>Retenir</b> enregistre le recalage dans le projet (un par émetteur, avec ses coefficients, sa plage de distances et ses erreurs). La case <b>Utiliser les modèles recalés dans les calculs</b> (aussi dans les réglages du projet, rubrique <b>Mesures de terrain</b>) l’applique : RSRP des cellules 4G (couverture et rayon) et RSL montant et descendant des stations BLR recalées, avec une étape « Correction du modèle recalé » dans le bilan. La distance est <b>bornée à la plage mesurée</b> : au-delà, la pente n’est pas extrapolée. La ${link('guide-propagation', 'couverture-zone', 'carte de couverture')} suit aussi le modèle recalé. Décochée, les calculs sont ceux du modèle sans recalage ; les comparaisons des mesures se font toujours au modèle sans recalage. Le fichier du projet indique la méthode dans ses informations d’application.</p>`,
        },
        {
          id: 'journaux-supervision',
          title: 'Journaux de supervision (évanouissements contre P.530)',
          html: `<p>L’<b>historique du niveau reçu</b> d’un bond FH, exporté du système de supervision (NMS) ou d’un enregistreur, permet de vérifier la <b>distribution des évanouissements</b> prévue par la recommandation UIT-R P.530 (trajets multiples et pluie), et pas seulement le niveau moyen. Réglages du projet, rubrique <b>Mesures de terrain</b>, bouton <b>Journaux de supervision…</b> (aussi depuis le bilan du bond). Les journaux sont enregistrés <b>dans le projet</b> ; ils ne changent aucun calcul et rien n’est envoyé.</p>
            <ul><li><b>Compteurs du NMS par intervalle</b> (15 min ou 24 h) : colonnes <code>date</code> (début de l’intervalle), <code>site_emission</code>, <code>site_reception</code> (ou <code>liaison</code>), <code>rsl_min_dbm</code> ; facultatives : <code>rsl_max_dbm</code>, <code>rsl_moy_dbm</code>, <code>es</code>, <code>ses</code>, <code>uas</code> (secondes erronées, gravement erronées et indisponibles, UIT-T G.826), <code>duree_min</code>. Le <b>Modèle de fichier</b> donne un exemple.</li>
            <li><b>Échantillons</b> du RSL relevés à pas fixe (1 s à 15 min) : colonnes <code>date</code> (avec les secondes si besoin), sites ou bond, <code>rsl_dbm</code>.</li>
            <li>Fichier CSV, TXT ou Excel <code>.xlsx</code> ; en-têtes reconnus sans accents ni unités ; un fichier qui contient les deux sens ou plusieurs bonds donne un journal par bond et par sens. Période : durée des intervalles si elle est donnée, sinon pas le plus fréquent entre deux lignes. 100 000 lignes par journal, 300 000 par projet : exportez un pas plus long si besoin. Chaque ligne refusée est signalée (date, RSL hors de −120 à 0 dBm, minimum supérieur au maximum, compteur plus long que l’intervalle…).</li></ul>
            <p><b>Profondeur d’évanouissement</b> A = niveau de référence − RSL. Le niveau de référence est la <b>médiane</b> des RSL moyens (à défaut des maximums, ou des échantillons) ; il est comparé au <b>RSL calculé en ciel clair</b> (± 2 dB, comme les relevés RSL). Pour chaque profondeur, le simulateur compte la part du journal où elle est dépassée, sur toute la période et au <b>mois le plus défavorable</b> : pour chaque profondeur, le mois civil où elle est la plus souvent dépassée (définition de l’UIT-R P.581), parmi les mois couverts à moitié au moins. Cette courbe se compare à celle de la P.530 au mois le plus défavorable (trajets multiples de la méthode du projet et pluie ramenée au mois par la P.841), pour le récepteur principal (sans diversité).</p>
            <ul><li><b>Échantillons</b> : la part des échantillons estime la part du <b>temps</b>. Au-delà de 10 dB (5 échantillons au moins dans le mois), le simulateur mesure l’<b>écart des courbes</b> : de combien de dB la courbe mesurée est décalée de celle de la P.530. Écart dans ± 5,7 dB (dispersion de la méthode, variabilité d’une année à l’autre comprise, UIT-R P.530-17 § 2.3.1) : distribution conforme ; écart positif : évanouissements plus fréquents que prévu (climat plus sévère que les cartes, dégagement insuffisant, réflexion sur le sol ou l’eau) ; négatif : moins fréquents (mois observés peu défavorables, ou calcul pessimiste). Le <b>p0 équivalent</b> est le facteur d’occurrence des trajets multiples qui donnerait la courbe mesurée.</li>
            <li><b>Intervalles</b> : un évanouissement d’une seconde marque tout l’intervalle de 15 min ; la part des intervalles touchés n’est qu’un <b>majorant</b> de la part du temps. On peut seulement dire si le calcul est <b>pessimiste</b> : la P.530 prévoit nettement plus (au-delà de la dispersion de la méthode) de temps d’évanouissement que les intervalles n’en contiennent, en comptant au moins un intervalle. Les <b>UAS</b> donnent l’indisponibilité mesurée, à comparer à l’indisponibilité calculée au mois le plus défavorable (moins d’un an observé) ou sur l’année.</li></ul>
            <p>Deux graphes : le RSL dans le temps (enveloppe des minimums et maximums, niveau de référence, calcul en ciel clair, seuil de la modulation la plus robuste) et les courbes de dépassement (échelle logarithmique, marge de la liaison). La pente de 10 dB par décade des évanouissements profonds est la signature des trajets multiples (loi de Rayleigh). <b>Exporter les courbes</b> : CSV des pourcentages mesurés et calculés par dB. Sous Node, <code>node tools/calculer.js</code> écrit aussi <code>journaux.csv</code>.</p>
            <div class="note">Un mois observé n’est pas forcément le plus défavorable de l’année : observez de préférence la saison chaude et humide (fin de saison sèche et saison des pluies en Afrique de l’Ouest), et concluez prudemment sur moins d’un mois.</div><!--ens:journaux-supervision-->`,
        },
        {
          id: 'google-earth',
          title: 'Voir le réseau dans Google Earth',
          html: `<p>Le bouton <b>Google Earth</b> (globe, barre du canevas, à droite du bouton carte) enregistre le réseau dans un fichier <b>KMZ</b> (ou KML) que l’on ouvre dans <b>Google Earth</b> : sur le web (earth.google.com → <b>Projets</b> → <b>Ouvrir</b> → <b>Importer un fichier KML depuis l’ordinateur</b>), dans Google Earth Pro ou sur un téléphone. On y voit le réseau en 3D au-dessus du vrai relief et des images satellite, comme avec l’export de Pathloss ou de Radio Mobile. Le simulateur n’affiche pas Google Earth lui-même : rien n’est envoyé, le fichier reste sur le poste.</p>
            <ul><li><b>Sites</b> : un repère au sol, à l’altitude du terrain, et le pylône ou l’immeuble dessiné jusqu’à son sommet. Un clic donne les coordonnées, l’altitude et la hauteur.</li>
            <li><b>Faisceaux hertziens et BLR</b> : le <b>rayon radio</b> d’une antenne à l’autre, courbé selon le coefficient k comme dans l’onglet Profil &amp; Fresnel, coloré comme sur le canevas (vert, orange, rouge). Un clic donne la distance, la fréquence, le dégagement, le RSL, la modulation et le débit de chaque sens, la marge et la disponibilité.</li>
            <li><b>Zones de Fresnel</b> (dossier à cocher dans Google Earth) : la <b>1ère zone de Fresnel</b> autour du rayon, la <b>limite des 60 %</b> (en violet) et le <b>point critique</b> (trait rouge du sol au rayon). Si le relief de Google Earth traverse la limite des 60 %, le dégagement est insuffisant.</li>
            <li><b>Secteurs BLR</b> : l’éventail de chaque station de base (azimut, ouverture), jusqu’au terminal le plus lointain ; pour une antenne active, la zone balayée par le panneau (± 60°). <b>Faisceaux des antennes actives</b> : un éventail de l’ouverture à 3 dB vers chaque terminal servi (gain, écart à l’axe, groupe MU-MIMO dans la bulle). <b>Pointage VSAT</b> : la direction réglée de chaque parabole vers le satellite géostationnaire et, si elle s’en écarte, la direction exacte du satellite (en blanc).</li>
            <li><b>Carte de couverture</b> : si une carte de couverture est affichée sur le canevas, une case la joint au fichier KMZ : elle est posée sur le sol de Google Earth avec sa légende (dossier « Cartes de couverture »).</li>
            <li><b>Options</b> : éléments 3D (Fresnel, secteurs, pointage) ou rayons seuls, noms des sites sur la carte ou non, format KMZ (compressé) ou KML (texte).<!--ens:google-earth--></li>
            <li><b>Au bon endroit</b> : les sites placés sur le plan sont situés par l’<b>origine du plan</b> (réglages du projet ; Ouagadougou par défaut). Pour un vrai réseau, saisissez les coordonnées des sites ou importez-les (CSV, Excel, KML). En relief dessiné, l’altitude du sol est celle saisie : les pylônes peuvent sembler flotter ou s’enfoncer dans le relief de Google Earth ; en <b>relief réel</b> (tuiles importées), ils reposent sur le sol. Ces cas sont signalés dans le journal et dans la description du fichier.</li>
            <li><b>Retour</b> : un fichier KML de Google Earth (repères placés à la main, ou ce fichier lui-même) s’importe comme liste de sites (réglages du projet → <b>Importer des sites…</b>) ; seuls les sites sont repris.</li></ul>
            <div class="note">L’export est indisponible pendant un examen. Une panne cachée n’apparaît que par ses symptômes (couleur du bond, RSL reçu) : elle n’est jamais nommée dans le fichier.<!--ens:google-earth-2--></div>`,
        },
        {
          id: 'vue-3d',
          title: 'Vue 3D du relief et du réseau',
          html: `<p>Le bouton <b>Vue 3D</b> (montagne, barre du canevas, à droite du globe Google Earth) montre le <b>relief et le réseau en trois dimensions</b> autour des sites, dans le simulateur, sans Internet. La zone est un carré centré sur les sites (25 % de marge, 3 km au moins, 200 km au plus) ; sans site, c’est la zone visible du plan.</p>
            <ul><li><b>Altitudes</b> : celles des tuiles importées sur le poste (réglages du projet → Gérer les altitudes…) ou du <b>terrain d’exercice</b> (île fictive du TP 26), avec la palette et l’ombrage choisis pour le fond de carte. La mer (0 m dans les tuiles) est en bleu. Sans tuile, le sol est plat à l’altitude des sites et un message le signale ; une zone en partie couverte est complétée à 0 m (pourcentage indiqué).</li>
            <li><b>Se déplacer</b> : glisser pour tourner autour du point visé, <b>Maj + glisser</b> ou clic droit pour se déplacer, molette pour zoomer ; au clavier (cliquer d’abord sur la vue) : flèches pour tourner, Maj + flèches pour se déplacer, <b>+</b> et <b>−</b> pour zoomer. La rose indique le nord. <b>Vue d’ensemble</b> revient au point de départ, <b>Vue de dessus</b> regarde à la verticale, nord en haut.</li>
            <li><b>Exagération</b> verticale (× 1 à × 10) : × 1 montre le relief vrai, souvent peu marqué sur des dizaines de kilomètres ; × 2 ou × 3 aide à lire les crêtes et les vallées. <b>Courbure de la Terre</b> : les points éloignés du centre descendent de d² / 2R (7,8 m à 10 km, 196 m à 50 km), comme la Terre réelle.</li>
            <li>La maille (distance entre deux points de la grille) est indiquée : environ un 240ᵉ du côté de la zone.</li>
            <li><b>Réseau</b> (case à cocher) : les mêmes éléments que le fichier Google Earth. Pylônes et immeubles à leur hauteur avec leur nom (case <b>Noms</b>), rayons des bonds FH et BLR courbés selon k et colorés comme sur le canevas (vert, orange, rouge). Avec <b>Fresnel, secteurs, pointage</b> : 1ère zone de Fresnel en voile bleu clair, limite des 60 % en violet, point critique en rouge, secteurs des stations BLR, direction de pointage des paraboles VSAT (et celle du satellite en blanc en cas d’écart). L’exagération s’applique aussi au réseau : les dégagements restent à l’échelle du relief.</li>
            <li><b>Cliquer</b> sur un site, un bond, un point critique ou le sommet d’un secteur affiche ses résultats (état, distance, RSL, modulation, marge, disponibilité…). <b>Centrer ici</b> rapproche la vue de l’élément ; <b>Voir dans l’inspecteur</b> (ou <b>Voir le profil</b> pour un point critique) ferme la vue 3D et sélectionne l’élément sur le canevas.</li>
            <li>De loin, les rayons et les mâts sont épaissis pour rester visibles ; de près, ils retrouvent une épaisseur réaliste. La caméra reste toujours au-dessus du relief.</li>
            <li><b>Survoler le bond</b> (bulle d’un bond) : la caméra suit le faisceau de l’extrémité A vers l’extrémité B, en regardant dans le sens du trajet (8 s plus 0,3 s par kilomètre). Un clic, la molette ou une touche arrête le survol.</li>
            <li><b>Image PNG</b> : enregistre la vue affichée avec les noms des sites et un cartouche (titre, taille de la zone, exagération, Terre courbe ou plate, date, sources des altitudes).<!--ens:vue-3d--></li>
            <li>Tutoriel <b>T7 « Le réseau en 3D »</b> pour une première prise en main.</li></ul>
            <div class="note">Affichage seul : aucun calcul n’en dépend. La vue demande <b>WebGL</b> (Chrome, Edge ou Firefox à jour, accélération matérielle activée) ; sinon, un message l’indique. Une panne cachée n’y est jamais nommée : seuls ses symptômes (couleur du bond, RSL) sont visibles. En relief dessiné, le pied des pylônes est à l’altitude saisie pour le site.</div>`,
        },
        {
          id: 'image',
          title: 'Illustrer un compte rendu',
          html: `<ul><li>Le bouton <b>image</b> (à droite de Sauvegarder) exporte le schéma du réseau en <b>SVG</b> : il s’insère dans un traitement de texte et reste net à l’impression.</li>
            <li>Le bouton <b>carte</b> (barre du canevas, à droite de « Tout afficher ») exporte la <b>carte du réseau</b> en image <b>PNG</b>, comme l’impression d’une carte dans Pathloss : la vue affichée du segment terrestre (sans le segment spatial), avec son fond (relief, courbes de niveau, paquet de carte, carte importée), un <b>quadrillage</b> (latitude / longitude si aucun n’est choisi), l’échelle graphique, le nord, et un <b>cartouche</b> en bas : nom du projet, système de coordonnées, date, légende des altitudes et <b>sources des données</b> à citer. L’image est faite en thème clair, en double résolution ; la vue et le thème sont rétablis aussitôt. Le fond OpenStreetMap en ligne n’y figure pas (tuiles d’un autre site, non reproductibles).</li>
            <!--ens:image-->
            <li>Le bilan pas à pas, le profil de Fresnel et l’aide au pointage peuvent être recopiés ou capturés (outil Capture d’écran de Windows : ${kbd('Win')} + ${kbd('Maj')} + ${kbd('S')}).</li></ul>`,
        },
      ],
    },
  ];

  /* =================================================================
   * 2. INSTRUMENTS ET MESURES
   * ================================================================= */
  const MESURES = [
    {
      id: 'mes-bilan',
      group: G_MESURES,
      title: 'Bilan de liaison pas à pas',
      sections: [
        {
          id: 'lire',
          title: 'Lire le bilan',
          html: `<p>Sélectionnez un bond FH, une liaison BLR ou une liaison satellite (ou l’un de ses équipements), puis l’onglet <b>Bilan de liaison</b>. Chaque ligne donne la <b>formule</b>, l’<b>application numérique</b> et le <b>résultat</b> : vous pouvez refaire le calcul à la main.</p>
            <table><tr><th>Liaison</th><th>Grandeurs affichées</th></tr>
            <tr><td>FH / BLR</td><td>Fréquence, distance, gains d’antenne, <b>PIRE</b>, affaiblissement en espace libre <b>FSL</b>, gaz, pluie, obstacle (diffraction), dépointage, <b>RSL</b>, bruit, seuils de chaque modulation, <b>marge au fading</b>, modulation et débit retenus (ACM), XPIC, C/I, disponibilité.</td></tr>
            <tr><td>VSAT</td><td>Voie <b>montante</b> et <b>descendante</b> : PIRE de la station, FSL (~196 à 213 dB), G/T, <b>C/N0</b>, <b>C/N</b>, <b>Eb/N0</b>, MODCOD DVB-S2X retenu, débit, <b>latence</b> RTT.</td></tr></table>`,
        },
        {
          id: 'rsl',
          title: 'RSL calculé et RSL mesuré',
          html: `<p>Le <b>RSL calculé</b> est la valeur attendue d’après les réglages. Le <b>RSL mesuré</b> est ce que lit réellement l’IDU (ou le voltmètre AGC de l’ODU). Normalement, ils sont égaux à ±1 dB près.</p>
            <div class="warning">Un écart de plus de <b>3 dB</b> entre calcul et mesure signale une perte anormale : branchement humide, antenne dépointée, câble endommagé… C’est le premier indice du dépannage d’un bond.</div>
            <p>Le statut est résumé par la couleur : vert (marge confortable), orange (repli de modulation), rouge (sous le seuil QPSK : coupure).</p>
            <p>Comparer calcul et mesure de toutes les liaisons, conclure et produire le rapport : ${link('fiche-recette', 'simulateur-recette', 'fiche de recette')}.</p>`,
        },
      ],
    },
    {
      id: 'mes-profil',
      group: G_MESURES,
      title: 'Profil de terrain et zone de Fresnel',
      sections: [
        {
          id: 'lire-profil',
          title: 'Lire le profil',
          html: `<p>Onglet <b>Profil &amp; Fresnel</b> d’un bond FH ou BLR : coupe du terrain entre les deux sites, avec la <b>courbure terrestre</b> (renflement, coefficient k = 4/3), les pylônes, les obstacles, la ligne de visée et l’ellipse de la <b>1re zone de Fresnel</b>.</p>
            <ul><li>Le <b>dégagement</b> est donné en % du rayon de Fresnel au point le plus critique : il faut au moins <b>60 %</b> (100 % recommandé).</li>
            <li>Un obstacle dans la zone ajoute une perte de <b>diffraction</b> (lame de couteau) au bilan.</li>
            <li>En <b>relief réel</b> (${link('guide-propagation', 'relief', 'Relief dessiné ou relief réel')}), la coupe suit les altitudes du MNT ; la ligne au-dessus du graphique indique le nombre de points et la source, et la diffraction est calculée sur tout le profil (delta-Bullington).</li></ul>`,
        },
        {
          id: 'hauteurs',
          title: 'Ajuster les hauteurs',
          html: `<p>Sous le profil, la rubrique <b>« Ajuster les hauteurs »</b> règle directement la hauteur des pylônes (ou des mâts) des deux extrémités. Quand le dégagement est insuffisant, le message sous le profil indique de combien <b>surélever</b> les antennes pour atteindre 60 % ou 100 %. Le profil et le bilan sont recalculés en direct (TP 2).</p>`,
        },
      ],
    },
    {
      id: 'mes-pointage',
      group: G_MESURES,
      title: 'Aide au pointage VSAT',
      sections: [
        {
          id: 'pointer',
          title: 'Pointer une parabole',
          html: `<p>Pour une liaison VSAT, l’onglet <b>Profil &amp; Fresnel</b> devient l’<b>aide au pointage</b> : <b>azimut</b>, <b>élévation</b> et <b>skew</b> (rotation de la polarisation) à régler, calculés depuis les coordonnées de la station et la position du satellite.</p>
            <ul><li>Saisissez l’azimut et l’élévation <b>réglés</b> dans les paramètres de l’antenne VSAT (ou cochez « Pointage automatique ») : l’<b>erreur de pointage</b> et la perte qu’elle cause sont affichées.</li>
            <li>Une erreur de quelques dixièmes de degré suffit à perdre plusieurs dB sur une parabole de 1,8 m en bande Ka : le faisceau est très étroit.</li></ul>
            <p>Méthode d’installation : ${link('fiche-vsat', '', 'Installer et pointer une station VSAT')}.</p>`,
        },
      ],
    },
    {
      id: 'mes-reseau',
      group: G_MESURES,
      title: 'Ping, traceroute, flux et vue réseau',
      sections: [
        {
          id: 'outils-ip',
          title: 'Les outils du réseau IP',
          html: `<table><tr><th>Outil</th><th>Ce qu’il mesure</th><th>Où lire</th></tr>
            <tr><td>Ping (${kbd('P')})</td><td>Le service passe-t-il ? Temps aller-retour (RTT)</td><td>Console</td></tr>
            <tr><td>Traceroute</td><td>Équipements traversés ; dernier équipement joignable</td><td>Console</td></tr>
            <tr><td>Flux (${kbd('F')})</td><td>Chemin, débit acheminé, re-routage</td><td>Onglet Flux de trafic</td></tr>
            <tr><td>Onglet Réseau</td><td>Anneaux ERPS, LSP MPLS, VLAN, charge des liens</td><td>Inspecteur</td></tr></table>
            <p>Ordres de grandeur du RTT : FH ou BLR seuls &lt; 10 ms ; satellite LEO 25 à 45 ms ; MEO 130 à 150 ms ; GEO 520 à 600 ms.</p>`,
        },
      ],
    },
    {
      id: 'mes-voyants',
      group: G_MESURES,
      title: 'Voyants des équipements',
      sections: [
        {
          id: 'voyants',
          title: 'Lire les voyants',
          html: `<p>Les voyants sont affichés dans l’inspecteur de l’équipement (rubrique <b>Voyants</b>).</p>
            <table><tr><th>Voyant</th><th>Allumé (vert)</th><th>Éteint / rouge : piste</th></tr>
            <tr><td>Alim.</td><td>Équipement alimenté</td><td>Équipement hors service, câble IF coupé (ODU non alimentée)</td></tr>
            <tr><td>Signal reçu</td><td>Porteuse de l’extrémité distante reçue</td><td>Émetteur distant, antenne dépointée, obstacle, canal / polarisation différents</td></tr>
            <tr><td>Alarme</td><td>(éteint = normal)</td><td>Allumée : niveau reçu insuffisant, défaut matériel</td></tr>
            <tr><td>Rx (verrouillage)</td><td>Modem satellite verrouillé sur la porteuse</td><td>LNB, câble coaxial, pointage, satellite</td></tr>
            <tr><td>Tx</td><td>Modem autorisé à émettre</td><td>BUC, câble coaxial, pas de verrouillage Rx</td></tr>
            <tr><td>Ports Ethernet</td><td>Lien établi</td><td>Câble réseau coupé ou équipement voisin éteint</td></tr></table>`,
        },
      ],
    },
  ];

  /* =================================================================
   * 3. FICHES D'INGÉNIERIE
   * ================================================================= */
  const FICHES = [
    {
      id: 'fiche-bond',
      group: G_FICHES,
      title: 'Dimensionner un bond FH',
      sections: [
        {
          id: 'methode',
          title: 'Méthode en 6 étapes',
          html: `<ol><li><b>Distance</b> et visibilité : relevez la distance entre les sites ; vérifiez le profil (obstacles, courbure).</li>
            <li><b>Bande</b> : choisie selon la distance (tableau ci-dessous) et la disponibilité des canaux.</li>
            <li><b>Hauteurs</b> : 60 % de la 1re zone de Fresnel dégagés au point critique.</li>
            <li><b>Antennes</b> : diamètre suffisant pour la marge, sans dépasser la charge au vent du pylône.</li>
            <li><b>Bilan</b> : RSL, marge au fading (souvent visée &gt; 25 à 35 dB), modulation et débit.</li>
            <li><b>Disponibilité</b> : vérifier l’objectif (ex. 99,995 %) ; sinon, plus grande antenne, bande plus basse, diversité d’espace ou bond plus court.</li></ol>`,
        },
        {
          id: 'bandes',
          title: 'Choisir la bande',
          html: `<table><tr><th>Bande</th><th>Portée typique</th><th>Puissance Tx max</th><th>Remarque</th></tr>
            <tr><td>6 GHz</td><td>30 – 60 km</td><td>30 dBm</td><td>Longs bonds, peu sensible à la pluie, grandes antennes</td></tr>
            <tr><td>7 / 8 GHz</td><td>20 – 50 km</td><td>29 – 30 dBm</td><td>Bonds régionaux</td></tr>
            <tr><td>11 / 13 GHz</td><td>10 – 30 km</td><td>26 – 27 dBm</td><td>Compromis</td></tr>
            <tr><td>15 / 18 GHz</td><td>5 – 20 km</td><td>24 – 26 dBm</td><td>Sensible aux orages tropicaux</td></tr>
            <tr><td>23 GHz</td><td>3 – 10 km</td><td>23 dBm</td><td>Courts bonds urbains</td></tr>
            <tr><td>E-Band 70 / 80 GHz</td><td>0,5 – 3 km</td><td>15 dBm</td><td>Très haut débit (jusqu’à 10 Gbit/s), très sensible à la pluie</td></tr></table>`,
        },
        {
          id: 'exemple',
          title: 'Exemple chiffré (25 km, 7 GHz, canal 28 MHz)',
          html: `<table><tr><th>Terme</th><th>Valeur</th></tr>
            <tr><td>FSL = 92,45 + 20·log(25) + 20·log(7,2)</td><td>137,6 dB</td></tr>
            <tr><td>Gain d’une parabole 1,2 m à 7,2 GHz (η = 0,55)</td><td>36,5 dBi (0,6 m : 30,5 dBi)</td></tr>
            <tr><td>RSL avec Tx 30 dBm, 2 × 1,2 m, pertes 1 dB</td><td>30 + 36,5 + 36,5 − 137,6 − 1 ≈ <b>−35,6 dBm</b></td></tr>
            <tr><td>Seuil QPSK / 256QAM (28 MHz, NF 4,5 dB)</td><td>−86 dBm / −67,5 dBm</td></tr>
            <tr><td>Marge au fading (seuil QPSK)</td><td>≈ <b>50 dB</b> ; en 256QAM ≈ 32 dB</td></tr>
            <tr><td>Rayon de Fresnel à mi-bond / renflement (k = 4/3)</td><td>16,1 m / 9,2 m</td></tr>
            <tr><td>Pluie 80 mm/h sur 25 km à 7,2 GHz</td><td>≈ 9,6 dB (à 18 GHz : bien davantage)</td></tr></table>
            <p>À vérifier dans le simulateur : TP 1 (choix 7 GHz / 18 GHz, diamètre d’antenne).</p>`,
        },
      ],
    },
    {
      id: 'fiche-blr',
      group: G_FICHES,
      title: 'Déployer une boucle locale radio',
      sections: [
        {
          id: 'etapes-blr',
          title: 'Étapes',
          html: `<ol><li><b>Bande</b> : 3,5 GHz (licence, 2 à 15 km), 5,8 GHz (bande libre, 1 à 10 km), 26 GHz (mmWave, 0,3 à 2 km).</li>
            <li><b>Station de base</b> : hauteur sur pylône, <b>azimut du secteur</b> et <b>ouverture</b> (90° ou 120°) pour couvrir les abonnés ; 3 ou 4 secteurs pour 360°.</li>
            <li><b>CPE</b> : antenne directive pointée vers la station ; un abonné hors du secteur subit une perte de diagramme. Vérifier RSL et MCS dans le bilan.</li>
            <li><b>Pertes de mur</b> pour un CPE intérieur (réglage « Installation »).</li>
            <li><b>VLAN</b> : un VLAN par client (accès sur le port du CPE, trunk vers le cœur), pour isoler les trafics (TP 4).</li>
            <li><b>Capacité</b> : le débit du secteur est partagé entre ses abonnés : vérifier la charge dans l’onglet Flux.</li></ol>`,
        },
      ],
    },
    {
      id: 'fiche-mimo',
      group: G_FICHES,
      title: 'Antennes actives Massive MIMO',
      sections: [
        {
          id: 'principe-mimo',
          title: 'Principe : former un faisceau',
          html: `<p>Une antenne <b>passive</b> de secteur rayonne la même chose dans tout son secteur (65° à 90° d’ouverture, 15 à 18 dBi). Une antenne <b>active</b> (AAU, « Active Antenna Unit ») réunit <b>N émetteurs-récepteurs</b> (TRX) dans le panneau : 8T8R, 32T32R, 64T64R… Chaque TRX alimente un petit groupe d’<b>éléments rayonnants</b>. En donnant à chaque voie la bonne <b>phase</b>, les ondes s’additionnent dans une direction choisie : c’est la <b>formation de faisceau</b> (beamforming). Le faisceau suit chaque terminal ; avec le MU-MIMO, plusieurs faisceaux servent plusieurs terminaux en même temps sur les mêmes fréquences.</p>
            <p><b>Gain d’un réseau</b> : G = G<sub>E,max</sub> + A″(θ, φ) + 10·log<sub>10</sub>|AF|² − pertes, où l’élément (3GPP TR 38.901, tableau 7.3-1) a G<sub>E,max</sub> = 8 dBi et des ouvertures de 65° (A″ ≤ 0, plafonné à 30 dB), et AF est le <b>facteur de réseau</b> (somme des contributions des éléments, poids de norme 1). Dans l’axe, |AF|² = N<sub>e</sub> (éléments par polarisation) : <b>G = 8 + 10·log N<sub>e</sub> − pertes</b>. Exemple : 64T64R, 96 éléments par polarisation, 2 dB de pertes → 25,8 dBi.</p>
            <p><b>PIRE du faisceau</b> = puissance totale des émetteurs + gain : 200 W (53 dBm) + 25,8 dBi ≈ <b>79 dBm</b>. C’est la grandeur des fiches des constructeurs et celle qui fixe le <b>périmètre de sécurité</b> (exposition aux ondes).</p>`,
        },
        {
          id: 'dimensionner-mimo',
          title: 'Panneaux types et ouvertures',
          html: `<table><tr><th>Panneau</th><th>Éléments</th><th>TRX</th><th>Gain (axe)</th><th>Ouvertures H × V</th><th>Pointage vertical</th></tr>
            <tr><td>8T8R (3,5 GHz)</td><td>8 × 4 × 2 = 64</td><td>8</td><td>≈ 21 dBi</td><td>≈ 25° × 9°</td><td>aucun (sous-réseau de 8)</td></tr>
            <tr><td>32T32R (3,5 GHz)</td><td>12 × 8 × 2 = 192</td><td>32</td><td>≈ 25,8 dBi</td><td>≈ 12,6° × 6°</td><td>quelques degrés (sous-réseau de 6)</td></tr>
            <tr><td>64T64R (3,5 GHz)</td><td>12 × 8 × 2 = 192</td><td>64</td><td>≈ 25,8 dBi</td><td>≈ 12,6° × 6°</td><td>± 6° environ (sous-réseau de 3)</td></tr>
            <tr><td>26 GHz hybride</td><td>16 × 12 × 2 = 384</td><td>4</td><td>≈ 27,8 dBi</td><td>≈ 8,4° × 6,3°</td><td>large (déphaseur par élément)</td></tr></table>
            <p><b>Ouverture à 3 dB</b> d’un réseau uniforme de N éléments au pas d (en λ), dans l’axe : θ<sub>3dB</sub> ≈ 0,886 / (N·d) radian, soit ≈ 101,5° / N pour d = λ/2. Pointé à θ<sub>s</sub> de l’axe, le faisceau s’élargit (÷ cos θ<sub>s</sub>) et le gain baisse avec le diagramme de l’élément.</p>
            <p>Le 32T32R et le 64T64R ont la <b>même ouverture</b> (même nombre d’éléments) donc le <b>même gain</b> : la différence est le nombre de voies pilotables, donc la liberté de <b>pointer verticalement</b> (immeubles, terminaux proches) et le nombre de terminaux servis en même temps.</p>`,
        },
        {
          id: 'lobes-reseau',
          title: 'Sous-réseaux et lobes de réseau',
          html: `<p>Un TRX par élément coûterait trop cher : en FR1, chaque TRX alimente une <b>colonne de kV éléments</b> avec un déphasage <b>fixe</b> (inclinaison électrique). La formation de faisceau <b>numérique</b> n’agit qu’entre les voies, espacées de kV × dV (2,1 λ pour le 64T64R, 4,2 λ pour le 32T32R).</p>
            <ul><li><b>Lobes de réseau</b> (« grating lobes ») : un réseau dont le pas d dépasse λ/(1 + sin θ<sub>s</sub>) reproduit son faisceau dans d’autres directions. Pas de lobe de réseau pour tout pointage si d ≤ λ/2.</li>
            <li><b>Perte du sous-réseau</b> : F<sub>sr</sub> = [sin(π·kV·dV·Δv) / (kV·sin(π·dV·Δv))]², Δv = écart des sinus entre la visée et l’inclinaison fixe. Plus le faisceau s’écarte verticalement de l’inclinaison, plus il perd de gain et plus le lobe de réseau grandit. Au-delà, le faisceau n’est <b>plus formé</b> : la puissance part dans le lobe de réseau.</li>
            <li>En <b>26 GHz hybride</b>, chaque élément a son <b>déphaseur analogique</b> : le sous-réseau suit le faisceau, sans lobe de réseau (d = λ/2), mais un TRX ne forme qu’un faisceau à la fois (balayage dans le temps).</li></ul>`,
        },
        {
          id: 'ssb-codes',
          title: 'Faisceaux SSB et livre de codes',
          html: `<p><b>Accès initial</b> : la station balaie son secteur avec des faisceaux de synchronisation (blocs SSB, 3GPP TS 38.213 § 4.1) : 8 au plus en dessous de 6 GHz, 64 en ondes millimétriques. Le terminal mesure le meilleur (SS-RSRP) : la <b>couverture</b> d’une cellule Massive MIMO se calcule avec l’enveloppe des faisceaux SSB, plus large et moins forte que le faisceau de trafic.</p>
            <p><b>Faisceau de trafic</b> : le terminal choisit un faisceau dans un <b>livre de codes</b> (type I, TS 38.214 § 5.2.2.2.1) : faisceaux DFT suréchantillonnés, N1·O1 × N2·O2 (64T64R : 8 × 4 ports, O1 = O2 = 4 → 512 faisceaux). L’écart au faisceau idéal est la <b>perte de quantification</b> (quelques dixièmes de dB). Le terminal remonte le numéro (PMI) et le rang (RI) dans son rapport CSI.</p>`,
        },
        {
          id: 'mu-mimo',
          title: 'MU-MIMO : MRT, ZF et contamination des pilotes',
          html: `<p><b>Canal vu du panneau.</b> Pour un terminal dans la direction (θ, φ), le panneau a une réponse <b>h</b> (un nombre complexe par port) : gain de l’élément, facteur de sous-réseau et déphasage de chaque port. Des poids <b>w</b> de norme 1 donnent le gain |hᵀw|² ; le maximum |h|² est atteint pour w = h* / |h|, c’est le faisceau pointé exactement vers le terminal. En TDD, la station mesure h sur les pilotes montants (<b>SRS</b>) et l’utilise en descendant (<b>réciprocité</b>) : pas de livre de codes, pas de perte de quantification.</p>
            <p><b>Plusieurs terminaux à la fois.</b> Avec K terminaux sur les mêmes ressources, la puissance est partagée (P/K chacun) et chaque terminal reçoit aussi les faisceaux des autres :</p>
            <p class="formula">SINR_u = (P/K)·β_u·|h_uᵀw_u|² / [ Σ_(j≠u) (P/K)·β_u·|h_uᵀw_j|² + N ]</p>
            <ul><li><b>MRT</b> (Maximum Ratio Transmission, ou formation conjuguée) : w_u = h_u* / |h_u|. Gain maximal, mais le brouillage dépend de la <b>corrélation</b> |h_uᴴh_j| / (|h_u|·|h_j|) : deux terminaux proches en direction se brouillent fortement.</li>
            <li><b>ZF</b> (Zero Forcing, forçage à zéro) : W = Hᴴ(HHᴴ)⁻¹, colonnes normalisées. Chaque faisceau a un zéro dans la direction des autres : plus de brouillage, mais le gain baisse d’autant plus que les terminaux sont corrélés (plus de 10 dB pour deux terminaux à 2° d’écart sur un 64T64R, moins de 0,5 dB à 60°).</li>
            <li><b>Groupes</b> : le nombre de couches simultanées est borné (16 pour un 64T64R, 8 pour un 32T32R, 4 pour un 8T8R par défaut) ; au-delà, les terminaux sont répartis en ⌈K / couches⌉ groupes entrelacés en azimut, qui se partagent le temps.</li></ul>
            <p><b>Contamination des pilotes</b> (Marzetta, 2010). Les séquences SRS sont en nombre limité et réutilisées dans les cellules voisines. La station ne peut pas distinguer son terminal d’un terminal voisin qui a la même séquence : son estimation est la somme des deux canaux, et son faisceau vise aussi le voisin. Ce brouillage est <b>cohérent</b> : il croît avec le nombre d’antennes comme le signal. Avec L cellules voisines dont le terminal est reçu Δ dB plus faible :</p>
            <p class="formula">c = L · 10^(−2Δ/10) ;  1/SINR = 1/SNR + 1/SIR + c ;  SINR ≤ 1/c</p>
            <p>Exemple : L = 3, Δ = 6 dB → c = 3 × 10^(−1,2) → SINR plafonné à 7,2 dB, quelle que soit la taille du réseau d’antennes. Remèdes : plan de réutilisation des pilotes, séquences plus longues, coordination entre cellules.</p>
            <!--ens:mu-mimo-->`,
        },
        {
          id: 'pannes-mimo',
          title: 'Dépanner une antenne active',
          html: `<p>Une antenne active est un <b>équipement radio</b> complet (amplificateurs, convertisseurs, calibration) monté en haut du pylône. Ses défauts ne coupent pas forcément la cellule : ils la <b>dégradent</b>, et c’est l’écart entre le <b>calculé</b> et le <b>mesuré</b> (SS-RSRP, niveau reçu, débit des terminaux) qui met sur la piste.</p>
            <ul><li><b>Voies éteintes</b> : si une carte radio s’arrête, ses émetteurs-récepteurs ne rayonnent plus. Avec N′ voies actives sur N, le gain du faisceau baisse de 20·log(N / N′) (puissance et gain d’antenne perdus ensemble) et les faisceaux s’élargissent. L’AAU remonte une <b>alarme matérielle</b> (voyant « Voies radio »). Remède : remplacer l’équipement.</li>
            <li><b>Calibration</b> : en TDD, la station mesure le canal en réception et l’utilise en émission (réciprocité). Cela suppose que les chaînes d’émission et de réception de chaque voie ont la même phase : c’est la <b>calibration</b>, refaite en permanence par une boucle interne. Si elle dérive, le faisceau descendant ne vise plus exactement le terminal, et surtout les <b>zéros du ZF</b> ne tombent plus sur les autres terminaux : un brouillage entre faisceaux apparaît en descendant, la voie montante restant correcte. Aucune alarme : seul le débit descendant baisse, plus fort quand plusieurs terminaux sont servis ensemble. Remède : recalibrer le panneau.</li>
            <li><b>Inclinaison</b> : un support desserré change l’inclinaison mécanique ; les faisceaux passent au-dessus ou en dessous des terminaux. Tous les terminaux du panneau perdent du niveau, les plus proches ou les plus lointains selon le sens. Remède : repointer.</li>
            <li><b>Configuration</b> : MU-MIMO désactivé dans la station (un terminal à la fois) : les niveaux sont bons, mais chaque terminal n’a plus qu’une part du temps. Se voit dans l’inspecteur.</li></ul>
            <p><b>Méthode</b> : comparer le calculé et le mesuré de chaque terminal du panneau ; une baisse sur tous les terminaux du même panneau désigne l’antenne, pas un terminal ; descendant seul touché → calibration ; montant et descendant touchés → voies ou inclinaison (voyant).</p>
            <!--ens:pannes-mimo-->`,
        },
        {
          id: 'emf-mimo',
          title: 'Exposition et périmètre de sécurité',
          html: `<p><b>Niveaux de référence.</b> L’ICNIRP (2020, tableau 5) fixe la densité de puissance incidente moyenne sur 30 minutes à ne pas dépasser : pour le <b>public</b>, f(MHz) / 200 W/m² de 400 MHz à 2 GHz (4 W/m² à 800 MHz), puis <b>10 W/m²</b> de 2 à 300 GHz ; pour les <b>travailleurs</b>, cinq fois plus (f / 40, puis 50 W/m²). Ces valeurs sont reprises par la recommandation européenne 1999/519/CE et la plupart des réglementations nationales.</p>
            <p><b>Champ lointain.</b> À la distance r dans la direction (θ, φ) :</p>
            <p class="formula">S = P · F · G(θ, φ) / (4π r²)  ;  distance de conformité D = √(P · F · G / (4π S_lim))</p>
            <p>P est la puissance totale des émetteurs, G le gain de l’antenne (dBi converti en rapport). Pour une antenne passive, on prend la puissance maximale permanente (F = 1).</p>
            <p><b>Antenne active (IEC 62232:2022).</b> Le faisceau change de direction à chaque créneau : la norme prend l’<b>enveloppe</b> de tous les faisceaux que le panneau peut former (en chaque direction, le gain du faisceau pointé vers elle), puis un <b>facteur de puissance réelle</b> F = F_TDD × F_PR : F_TDD = 0,7 (part du temps en émission) et F_PR, part de la puissance maximale réellement envoyée dans une même direction pendant la durée de moyenne. Les mesures publiées donnent F_PR de 0,1 à 0,3 ; le simulateur prend 0,25 par défaut. Ce facteur doit être garanti par un <b>contrôle de puissance</b> dans la station ; la fenêtre permet de comparer avec la puissance maximale théorique (F_PR = 1 : distance multipliée par 2).</p>
            <p><b>Forme du périmètre.</b> Devant le panneau, le contour r(θ, φ) suit l’enveloppe : large (± 60°) et peu épais. On balise une <b>boîte</b> : profondeur D, largeur, hauteur au-dessus et en dessous du panneau. Exemple : un 64T64R de 200 W à 3,5 GHz (enveloppe 25,7 dBi) donne D ≈ 10 m pour le public et 4,6 m pour les travailleurs, soit 20 m en puissance maximale théorique.</p>
            <p><b>Au sol</b>, l’antenne étant en hauteur, le public est loin du lobe principal : l’exposition est en général inférieure à 1 % de la limite. Elle est maximale à quelques dizaines ou centaines de mètres, là où le lobe incliné atteint le sol. Le risque concerne surtout les <b>toits-terrasses</b> et les <b>immeubles voisins</b> à hauteur d’antenne.</p>
            <p><b>Limites</b> : champ lointain seulement (à moins de quelques diamètres du panneau, la formule surestime) ; pas de réflexion sur le sol ni de cumul de plusieurs stations (un site partagé additionne les rapports S / S_lim de chaque émetteur) ; antenne passive : diagramme du 3GPP (ouvertures de 65° et 7 à 10°).</p>
            <!--ens:emf-mimo-->`,
        },
        {
          id: 'limites-mimo',
          title: 'Hypothèses et limites',
          html: `<ul><li>Élément du 3GPP TR 38.901 (gain de 8 dBi, ouvertures de 65°) ; pas de couplage mutuel calculé : les <b>pertes</b> réglables (2 dB à 3,5 GHz, 3 dB à 26 GHz par défaut) en tiennent lieu. Les gains se comparent aux fiches des constructeurs (24 à 25,5 dBi pour un 64T64R).</li>
            <li>Poids de formation de faisceau sans pondération d’amplitude (premier lobe secondaire vers −13 dB) ; les constructeurs l’abaissent par une pondération (au prix d’un faisceau plus large).</li>
            <li>Deux polarisations croisées ±45° : chacune forme le même faisceau avec ses N<sub>e</sub> éléments ; la puissance des deux polarisations s’ajoute dans la PIRE.</li>
            <li><b>Cellule 5G NR</b> : affaiblissement moyen du TR 38.901 (tableau 7.4.1-1) pondéré par la probabilité de visibilité directe (tableau 7.4.2-1), marge d’ombrage de 1,28 σ (90 % des emplacements) ; puissance répartie sur 12·N<sub>RB</sub> sous-porteuses ; seuils de SNR des CQI (TS 38.214 tableau 2) repris de la 4G jusqu’au 64QAM, extrapolés pour le 256QAM ; surdébit de 14 % (FR1) ou 18 % (FR2) et 70 % du temps en descendant (TDD). Terminal à 26 GHz : antenne de 8 dBi et facteur de bruit augmenté de 3 dB. </li>
            <li><b>MU-MIMO</b> : canal géométrique en visibilité de la station (une direction par terminal, sans trajets multiples ni dispersion angulaire) : en réalité, les canaux sont moins corrélés en milieu urbain dense et le ZF y perd moins. Estimation du canal parfaite (hors contamination). Montant : puissances des terminaux réglées pour arriver au même niveau. La contamination ne s’applique qu’au MU-MIMO (pilotes SRS) ; le mode « Aucun » utilise le livre de codes (CSI-RS).</li>
            <li>Le TR 38.901 est plus pessimiste que le modèle d’Okumura-Hata en terrain dégagé : à 8 km d’un mât de 30 m, une gNodeB n78 en zone rurale (RMa, sans visibilité directe) ne couvre pas un terminal que la cellule 4G à 800 MHz couvre. C’est l’ordre de grandeur constaté sur le terrain (rayon de 3 à 5 km à 3,5 GHz en zone rurale).</li></ul>
            <!--ens:limites-mimo-->`,
        },
      ],
    },
    {
      id: 'fiche-vsat',
      group: G_FICHES,
      title: 'Installer et pointer une station VSAT',
      sections: [
        {
          id: 'choix-vsat',
          title: 'Choisir la station',
          html: `<table><tr><th>Bande</th><th>Montant / descendant</th><th>Pluie</th><th>Usage</th></tr>
            <tr><td>C</td><td>6 / 4 GHz</td><td>Quasi insensible</td><td>Zones tropicales, liaisons critiques, grandes antennes (1,8 à 2,4 m)</td></tr>
            <tr><td>Ku</td><td>14 / 12 GHz</td><td>Sensible</td><td>Le plus courant (0,75 à 1,8 m)</td></tr>
            <tr><td>Ka</td><td>30 / 20 GHz</td><td>Très sensible (orages)</td><td>Très haut débit, faisceaux étroits</td></tr></table>
            <p>Puissance du <b>BUC</b> (2 à 16 W) et diamètre d’antenne règlent la <b>PIRE</b> montante ; le <b>LNB</b> (facteur de bruit) et l’antenne règlent le <b>G/T</b> en réception.</p>`,
        },
        {
          id: 'installation-vsat',
          title: 'Installation et pointage',
          html: `<ol><li>Fixer le pied ou le mât <b>d’aplomb</b> (niveau à bulle), sur un support rigide, dégagé vers le sud (Afrique de l’Ouest, satellite GEO).</li>
            <li>Calculer <b>azimut</b>, <b>élévation</b> et <b>skew</b> (aide au pointage du simulateur, ou du modem).</li>
            <li>Régler l’élévation sur le rapporteur, l’azimut à la boussole (corriger la déclinaison magnétique), le skew en tournant le LNB / BUC.</li>
            <li>Affiner par <b>balayage</b> lent en azimut puis en élévation, en cherchant le maximum du niveau reçu (indicateur du modem, voyant Rx lock).</li>
            <li>Serrer les fixations, étancher les connecteurs F (ruban vulcanisant), mettre à la terre.</li>
            <li>Faire le test de <b>polarisation croisée</b> avec le centre de contrôle du satellite, puis l’activation du service.</li></ol>`,
        },
      ],
    },
    {
      id: 'fiche-d2d',
      group: G_FICHES,
      title: 'Dimensionner une liaison Direct-to-Device',
      sections: [
        {
          id: 'methode-d2d',
          title: 'Méthode en huit étapes',
          html: `<ol><li><b>Besoin</b> : quels services (SMS, IoT, voix, données), combien d’abonnés actifs par faisceau, quelle latence acceptable, couverture continue ou différée ?</li>
            <li><b>Système et bande</b> : Direct-to-Cell dans le spectre de l’opérateur (smartphones du commerce) ou NTN en bande L/S (terminaux Rel-17) ; LEO (faible latence, beaucoup de satellites) ou GEO (toujours visible, ≈ 550 ms).</li>
            <li><b>Géométrie</b> : élévation minimale, distance d = √((R+h)² − (R·cos E)²) − R·sin E, angle de visée et perte de balayage.</li>
            <li><b>Bilan descendant</b> : PIRE du faisceau − FSL − pertes (position dans le faisceau, scintillation, ombrage, polarisation 3 dB, corps 3 dB, véhicule 8 dB, bâtiment ≈ 18 dB) + G du terminal → C, RSRP, SNR.</li>
            <li><b>Bilan montant</b> : 23 dBm − pertes + G/T du satellite → C/N0 ; choisir le nombre de blocs (ou une tonalité NB-IoT) qui maximise le débit.</li>
            <li><b>Débit et services</b> : CQI (ou répétitions), débit du faisceau, débit par utilisateur actif, tableau des services progressifs.</li>
            <li><b>Contraintes LEO</b> : Doppler et précompensation, avance temporelle, K_offset, HARQ, taille de constellation, revisite.</li>
            <li><b>Réseau</b> : feeder et station sol (pluie en bande Ka), cœur mobile, accord avec l’opérateur satellite, seuil de bascule, coexistence (densité de flux hors zone).</li></ol>
            <p>Le simulateur affiche chaque étape pas à pas (onglet Bilan de liaison, niveau des calculs au choix). Cours : ${link('d2d', 'd2d-bilan', 'Le bilan de liaison d’un smartphone')}.</p>`,
        },
        {
          id: 'reperes-d2d',
          title: 'Repères chiffrés',
          html: `<table><tr><th>Grandeur</th><th>Ordre de grandeur</th></tr>
            <tr><td>Puissance d’un smartphone / gain d’antenne</td><td>23 dBm (classe 3), 26 dBm (classe 2) / ≈ 0 dBi</td></tr>
            <tr><td>G/T d’un smartphone</td><td>≈ −31,6 dB/K</td></tr>
            <tr><td>FSL à 2 GHz : LEO 550 km au zénith / à 25° / GEO</td><td>≈ 153 dB / ≈ 159 dB / ≈ 190 dB</td></tr>
            <tr><td>RSRP de service satellite</td><td>−110 à −125 dBm</td></tr>
            <tr><td>Doppler LEO à 2 GHz / dérive</td><td>±45 kHz / ≈ 600 Hz/s</td></tr>
            <tr><td>Empreinte d’un faisceau LEO</td><td>30 à 60 km (D2C), centaines de km (IoT)</td></tr>
            <tr><td>Débit d’un faisceau D2C de 5 MHz</td><td>quelques Mbit/s partagés</td></tr>
            <tr><td>Satellites pour une couverture continue (525 km, 25°)</td><td>≥ 241 (bien plus pour la capacité)</td></tr>
            <tr><td>Autonomie IoT visée</td><td>10 ans sur une pile de quelques Ah</td></tr></table>`,
        },
      ],
    },
    {
      id: 'fiche-ip',
      group: G_FICHES,
      title: 'Plan d’adressage IP et VLAN',
      sections: [
        {
          id: 'plan-ip',
          title: 'Construire le plan',
          html: `<ul><li>Un <b>VLAN par service ou par client</b> (ex. 100 gestion, 200 données, 300 voix ; ou un VLAN par entreprise).</li>
            <li>Un <b>sous-réseau IP par VLAN</b> : ex. VLAN 200 → 10.20.0.0/24, passerelle 10.20.0.1 sur le routeur.</li>
            <li>Une adresse de <b>gestion</b> (loopback ou VLAN de gestion) pour chaque IDU, switch et routeur.</li>
            <li>Sur chaque équipement du chemin : le VLAN doit être <b>autorisé</b> (trunk) ; en bout de chaîne, port en <b>accès</b> sur le bon VLAN.</li></ul>
            <table><tr><th>VLAN</th><th>Usage</th><th>Réseau</th><th>Passerelle</th></tr>
            <tr><td>100</td><td>Gestion des équipements radio</td><td>10.10.0.0/24</td><td>10.10.0.1</td></tr>
            <tr><td>200</td><td>Client A</td><td>10.20.0.0/24</td><td>10.20.0.1</td></tr>
            <tr><td>300</td><td>Client B</td><td>10.30.0.0/24</td><td>10.30.0.1</td></tr></table>`,
        },
      ],
    },
    {
      id: 'fiche-recette',
      group: G_FICHES,
      title: 'Recette d’une liaison radio : calcul, mesure, conformité',
      sections: [
        {
          id: 'calcul-terrain',
          title: 'Calcul et terrain',
          html: `<p>Le bilan de liaison donne une valeur <b>de référence</b>, calculée avec les caractéristiques nominales des fiches techniques. Il sert à <b>dimensionner</b> la liaison, pas à la déclarer conforme : sur le terrain, chaque équipement a ses propres tolérances.</p>
            <table><tr><th>Élément</th><th>Calcul</th><th>Sur le terrain</th></tr>
            <tr><td>Puissance d’émission de l’ODU</td><td>valeur réglée</td><td>tolérance constructeur ± 1 à ± 2 dB</td></tr>
            <tr><td>Gain d’antenne</td><td>formule (rendement 55 %)</td><td>de −0,6 à +0,3 dB selon la fabrication et le montage</td></tr>
            <tr><td>Branchement ODU – antenne, connecteurs</td><td>0,5 dB par extrémité</td><td>0,3 à 1,2 dB (serrage, étanchéité)</td></tr>
            <tr><td>Propagation par ciel clair</td><td>espace libre + gaz</td><td>± 0,5 dB (réfraction, scintillation)</td></tr>
            <tr><td>Station VSAT</td><td>gain, BUC, LNB nominaux</td><td>tolérances BUC (−1 à +0,5 dB) et LNB (−0,8 à +0,4 dB)</td></tr></table>`,
        },
        {
          id: 'juger',
          title: 'Juger une liaison',
          html: `<ol><li><b>Calculer</b> le niveau attendu (onglet Bilan de liaison).</li>
            <li><b>Mesurer</b> par ciel clair, après pointage : RSL lu sur l’IDU (ou tension AGC de l’ODU convertie en dBm), Es/N0 lu sur le modem satellite.</li>
            <li><b>Comparer</b> : écart = mesure − calcul.</li></ol>
            <table><tr><th>Écart</th><th>Conclusion</th></tr>
            <tr><td>entre −3 et +3 dB</td><td><b>Conforme</b> : écart dû aux tolérances normales des équipements</td></tr>
            <tr><td>inférieur à −3 dB</td><td><b>Non conforme</b> : perte anormale à localiser (pointage, branchement humide, connecteur, obstacle) avant la réception des travaux</td></tr>
            <tr><td>supérieur à +3 dB</td><td><b>Suspect</b> : mesure meilleure que le calcul ; vérifier la lecture, la puissance d’émission réglée et les données du bilan</td></tr></table>
            <p>La tolérance exacte est fixée par le cahier des charges de recette de l’opérateur ou du maître d’ouvrage (souvent ± 2 à ± 3 dB). On vérifie aussi la modulation atteinte (ACM) et le taux d’erreurs, et l’on consigne tout dans le <b>rapport de recette</b>.</p>`,
        },
        {
          id: 'simulateur-recette',
          title: 'Dans le simulateur',
          html: `<ul><li><b>Fiche de recette</b> : onglet <b>Bilan de liaison</b>, sans sélection (cliquez sur le fond du canevas). Une ligne par sens de chaque liaison FH ou BLR (RSL reçu) et par station VSAT (Es/N0 voie aller) : saisissez la valeur mesurée, l’écart et la conclusion s’affichent.</li>
            <li>Où lire la mesure : sélectionnez la liaison, onglet Bilan de liaison ; en recette réaliste, le bilan affiche « RSL calculé » puis « RSL mesuré sur l’équipement de réception » (pour le satellite, la valeur Es/N0 du bilan est celle du modem).</li>
            <li>En mode <b>recette réaliste</b>, chaque liaison réelle s’écarte un peu du calcul (± 2,5 dB au plus pour une liaison sans défaut), de façon reproductible, comme sur le terrain. Combinée à des pannes cachées, la recette fait apparaître les liaisons <b>non conformes</b>.</li>
            <li><b>Rapport de recette</b> (bouton de la fiche) : document imprimable avec chaque mesure, l’écart, la conclusion et la conclusion générale (conforme, non conforme, incomplète). Les mesures sont enregistrées avec le fichier, reprises dans le dossier technique et jointes à la copie d’examen.</li></ul>
            <!--ens:simulateur-recette-->`,
        },
      ],
    },
    {
      id: 'fiche-pannes',
      group: G_FICHES,
      title: 'Pannes typiques et symptômes',
      sections: [
        {
          id: 'tableau-pannes',
          title: 'Du symptôme à la cause',
          html: `<table><tr><th>Symptôme</th><th>Mesure</th><th>Causes possibles</th></tr>
            <tr><td>Bond FH coupé, aucun signal reçu</td><td>Voyants des deux ODU ; RSL</td><td>ODU ou IDU hors service, câble IF coupé, canal ou polarisation différents</td></tr>
            <tr><td>Bond FH dégradé par ciel clair</td><td>RSL mesuré &lt; RSL calculé de plus de 3 dB</td><td>Antenne dépointée, branchement ODU – antenne humide, obstacle</td></tr>
            <tr><td>Débit réduit, modulation fixe</td><td>Paramètres ACM</td><td>ACM désactivée, modulation fixe trop élevée</td></tr>
            <tr><td>Abonné BLR sans service</td><td>RSL du CPE, voyants, ping</td><td>CPE hors service ou dépointé, VLAN d’accès erroné</td></tr>
            <tr><td>Station VSAT : Rx non verrouillé</td><td>Voyant Rx, Eb/N0 descendant</td><td>LNB, câble coaxial, parabole dépointée</td></tr>
            <tr><td>Station VSAT : Rx OK mais pas d’émission</td><td>Voyant Tx</td><td>BUC hors service, câble coaxial d’émission</td></tr>
            <tr><td>Radio OK mais un service ne passe pas</td><td>Ping, traceroute</td><td>VLAN non autorisé, adresse IP dans le mauvais réseau, câble réseau</td></tr>
            <tr><td>Terminal mobile près d’une BTS, mais sur le satellite</td><td>Voyant « Émission cellule » de la BTS ; RSRP terrestre calculé / mesuré</td><td>Module radio de la BTS, jarretière d’antenne, transmission de la BTS coupée, seuil de bascule du cœur mobile mal réglé</td></tr>
            <tr><td>Cellule satellite vue, inscription refusée</td><td>Message du terminal, paramètres du cœur mobile</td><td>Abonnement non autorisé sur le satellite, accord avec l’opérateur satellite absent</td></tr>
            <tr><td>Tous les terminaux d’un satellite sans service</td><td>Voyant « Poursuite satellite » de la station sol ; C/N du feeder</td><td>Station sol hors service ou mal poursuivie, orage sur la station sol, fibre station sol – cœur</td></tr>
            <tr><td>Objet IoT reçu mais jamais entendu par le satellite</td><td>Rubrique Doppler du bilan, paramètres de l’objet</td><td>Éphémérides périmées, mode NTN désactivé</td></tr>
            <tr><td>Terminal sans aucun réseau, voyant « Aucun réseau »</td><td>Voyants, bilans terrestre et satellite</td><td>Terminal hors service, antenne de toit du véhicule endommagée, terminal à l’intérieur</td></tr></table>
            <p>Méthode et rapport d’intervention : cours ${link('depannage', '', 'Maintenance et dépannage')}.</p>`,
        },
      ],
    },
    {
      id: 'fiche-uit',
      group: G_FICHES,
      title: 'Modèles UIT-R complets : cartes, P.530-19, P.618-14',
      sections: [
        {
          id: 'quand',
          title: 'Quand les utiliser',
          html: `<p>Les <b>modèles pédagogiques</b> (réglage par défaut) prennent des valeurs indicatives par zone climatique : ils suffisent pour comprendre un bilan et comparer des solutions. Les <b>modèles UIT-R complets</b> lisent les paramètres du lieu dans les cartes numériques de l’UIT et appliquent les recommandations en vigueur : ils servent à l’étude d’exécution et au dossier technique.</p>
            <ul><li>Réglages du projet → <b>Modèles de propagation : UIT-R complets</b> (${link('guide-propagation', 'climat', 'Climat et disponibilité')}).</li>
            <li>Cartes à importer sur chaque poste (${link('guide-fichiers', 'uit', 'Cartes numériques de l’UIT-R')}) ; sans elles, valeurs de secours et avertissement dans le bilan.</li>
            <li>Les sites doivent être placés au bon endroit (coordonnées réelles ou origine du plan) : les cartes sont lues au centre de chaque bond FH et au point de chaque station.</li>
            <li>Exercice complet : TP 22.</li></ul>`,
        },
        {
          id: 'cartes',
          title: 'Les cartes et leur usage',
          html: `<table><tr><th>Recommandation</th><th>Grandeur</th><th>Sert à</th></tr>
            <tr><td>P.837-8</td><td>R0,01 : intensité de pluie dépassée 0,01 % de l’année</td><td>Pluie des bonds FH (P.530) et des liaisons satellite (P.618)</td></tr>
            <tr><td>P.839-4</td><td>h0 : hauteur de l’isotherme 0 °C (hR = h0 + 0,36 km)</td><td>Longueur du trajet oblique sous la pluie (P.618)</td></tr>
            <tr><td>P.530-19</td><td>log K et dN75</td><td>Trajets multiples des bonds FH</td></tr>
            <tr><td>P.453-14</td><td>Nwet, terme humide de la réfractivité</td><td>Scintillation troposphérique (P.618)</td></tr>
            <tr><td>P.836-6</td><td>ρ : densité de vapeur d’eau au sol (et hauteur d’échelle, altitude de référence)</td><td>Gaz (P.676), ramenée à l’altitude du site</td></tr>
            <tr><td>P.1510-1</td><td>Température moyenne annuelle au sol</td><td>Gaz (P.676)</td></tr>
            <tr><td>P.840-9</td><td>mL, sL, PL : eau liquide des nuages (loi log-normale)</td><td>Nuages sur trajet Terre-espace</td></tr></table>
            <p>Entre les points de grille, la valeur est interpolée selon l’UIT-R <b>P.1144</b> (bilinéaire le plus souvent) : deux logiciels conformes donnent la même valeur au même endroit.</p>`,
        },
        {
          id: 'p530',
          title: 'Trajets multiples : UIT-R P.530-19',
          html: `<div class="formula">hc = (hr + he)/2 − d²/102 − ht   ;   vsr = min[(dN75/50)^1,8 · exp(−hc/(2,5·√d)), vsr,limite]<br>p0 = K · d^3,51 · (f² + 13)^0,447 · 10^(−0,376·tanh((hc − 147)/125) − 0,334·|εp|^0,39 − 0,00027·hL + 17,85·vsr)   (%)</div>
            <ul><li><b>K</b> (carte log K) : facteur géoclimatique du lieu ; <b>dN75</b> : infraréfraction des 75 premiers mètres (élevée au Sahel et sur les côtes humides).</li>
            <li><b>hc</b> : dégagement moyen du trajet au-dessus du terrain (he, hr : altitudes des antennes ; ht : altitude moyenne du terrain). Un trajet bas en climat chaud et humide est très exposé : p0 peut dépasser 100 %, voire 1 000 %.</li>
            <li><b>Leviers</b> : la hauteur des antennes agit sur p0 lui-même ; le diamètre n’agit que sur la marge (pw = p0 · 10^(−A/10) pour les évanouissements profonds). La méthode est valable pour p0 ≤ 2 000 % : au-delà, le bilan le signale.</li>
            <li><b>Mois le plus défavorable → année</b> : UIT-R P.841-7, pw = Q(p)·p avec Q = 2,85·p^−0,13, soit p ≈ 0,30·pw^1,15.</li></ul>`,
        },
        {
          id: 'interruptions',
          title: 'Interruptions et diversité (P.530-19 § 7)',
          html: `<table><tr><th>Terme</th><th>Période</th><th>Origine</th></tr>
            <tr><td>Pns = pw / 100</td><td>Mois le plus défavorable</td><td>Évanouissements non sélectifs (marge dépassée)</td></tr>
            <tr><td>Ps = 2,15·η·Kn·τm²/T²</td><td>Mois le plus défavorable</td><td>Évanouissements sélectifs (signature Kn du modem, à saisir sur l’IDU)</td></tr>
            <tr><td>PXP</td><td>Mois le plus défavorable</td><td>Dégradation de la XPD par temps clair (double polarisation, gain du XPIC)</td></tr>
            <tr><td>Ppluie, PXPR</td><td>Année moyenne</td><td>Affaiblissement et XPD pendant la pluie : la plus grande des deux</td></tr></table>
            <p><b>Diversité</b> (systèmes numériques, § 6.2.5) : d’espace (1+1 SD, écart vertical S) ou de fréquence (1+1 FD, écart Δf plafonné à 0,5 GHz ; validée de 2 à 11 GHz et de 30 à 70 km). Elle réduit Pns et Ps : Pd = (Pds^0,75 + Pdns^0,75)^(4/3). La diversité d’espace est en général la plus efficace ; elle demande un pylône assez haut.</p>
            <p>Disponibilité annuelle = temps clair ramené à l’année (P.841) + précipitations ; le bilan donne aussi le mois le plus défavorable.</p>`,
        },
        {
          id: 'p618',
          title: 'Liaison satellite : UIT-R P.618-14',
          html: `<div class="formula">AT(p) = AG + √((AR(p) + AC)² + AS(p)²)   pour 0,001 ≤ p ≤ 5 %   (nuages et gaz pris à 5 %)</div>
            <ul><li><b>AR</b> : pluie (R0,01, hR, k et α de la P.838 selon l’élévation et la polarisation), dominante en bandes Ku et Ka.</li>
            <li><b>AC</b> : nuages (P.840-9) ; <b>AS</b> : scintillation (Nwet, diamètre de l’antenne), sensible aux faibles élévations ; <b>AG</b> : gaz (P.676-13).</li>
            <li>Pour chaque voie (aller, retour), le simulateur cherche l’affaiblissement qui fait passer Es/N0 sous le seuil (bruit de ciel compris au descendant), puis le pourcentage de l’année où il est dépassé à la station émettrice et à la station réceptrice ; les deux s’additionnent.</li>
            <li>Leviers : diamètre et puissance du BUC (marge montante), ACM, bande plus basse (C) pour un site critique, diversité de site pour un téléport en bande Ka.</li></ul>`,
        },
        {
          id: 'd2d',
          title: 'Direct-to-Device : 3GPP TR 38.811, P.2109, P.531',
          html: `<ul><li><b>TR 38.811 § 6.6</b> : probabilité de visibilité directe, ombrage (σ) et encombrement par scénario (urbain dense, urbain, suburbain ou rural) et par bande (S, Ka), à l’angle de référence le plus proche ; scintillation ionosphérique d’environ 2,2 dB à 2 GHz à moins de 20° de latitude (zone de l’anomalie équatoriale).</li>
            <li><b>P.2109-2</b> : pénétration dans les bâtiments, médiane d’environ 15 dB à 2 GHz pour un bâtiment traditionnel, 30 dB pour un bâtiment à haute efficacité thermique.</li>
            <li><b>P.531-16</b> : retard de groupe (≈ 1,345·N_T/f²) et rotation de Faraday (en 1/f²) dus au contenu électronique de l’ionosphère ; sans effet sur le bilan en polarisation circulaire.</li></ul>`,
        },
        {
          id: 'limites',
          title: 'Limites, choix et validation',
          html: `<ul><li>Méthodes comparées à <b>743 exemples de validation</b> de l’UIT-R (pluie, scintillation, gaz, nuages, vapeur d’eau, température, réfractivité) et à Py452 (diffraction) : écarts inférieurs à 10⁻⁷ en général.</li>
            <li><b>Gaz sur trajet Terre-espace</b> : le simulateur suit le texte de la P.618-14 (gaz moyen) avec la méthode de référence de la P.676 (annexe 1) ; les exemples de l’UIT utilisent la méthode approchée (annexe 2) et une vapeur d’eau dépassée 5 % du temps : quelques dixièmes de dB d’écart à 20 GHz.</li>
            <li><b>Valeurs de secours</b> sans carte : climat choisi, P.530-17, atmosphère de référence P.835 (ρ = 7,5 g/m³), sans nuages ni scintillation ; toujours signalées.</li>
            <li>Les bonds BLR gardent les modèles pédagogiques.</li></ul>`,
        },
      ],
    },
    {
      id: 'fiche-constructeur',
      group: G_FICHES,
      title: 'Lire la documentation d’un constructeur',
      sections: [
        {
          id: 'radio',
          title: 'La fiche radio',
          html: `<p>La documentation technique d’une radio FH (« Product Description », « Technical Specifications ») donne, pour chaque bande, chaque largeur de canal et chaque modulation :</p>
            <table><tr><th>Grandeur</th><th>Ce qu’elle signifie</th><th>Piège courant</th></tr>
            <tr><td>Seuil de réception (dBm) à TEB 10⁻⁶</td><td>Niveau reçu minimal pour que la modulation fonctionne avec un taux d’erreur binaire de 10⁻⁶</td><td>Ne pas confondre avec le seuil à 10⁻³ (1 à 2 dB plus bas) ; vérifier le canal (28 ou 56 MHz : +3 dB)</td></tr>
            <tr><td>Puissance d’émission (dBm)</td><td>Puissance maximale garantie, souvent plus faible en modulation élevée (linéarité de l’amplificateur)</td><td>Valeur « typique » ou « garantie » ; mesurée au port de l’ODU ou après le coupleur</td></tr>
            <tr><td>Gain système (dB)</td><td>Puissance − seuil : la perte de parcours que la radio peut compenser, antennes non comprises</td><td>Sert à contrôler la saisie : Ptx − seuil doit le retrouver à ± 0,5 dB</td></tr>
            <tr><td>Débit (Mbit/s)</td><td>Débit radio de la modulation dans le canal</td><td>Débit Ethernet avec ou sans compression d’en-têtes</td></tr>
            <tr><td>Signature (Kn)</td><td>Sensibilité aux évanouissements sélectifs (P.530 § 7)</td><td>Souvent absente : la laisser vide plutôt que l’inventer</td></tr>
            <tr><td>XPIF (dB)</td><td>Gain d’annulation du XPIC en double polarisation</td><td>Donné pour une configuration co-canal précise</td></tr></table>
            <p>Recopiez ces valeurs dans le modèle de fiche (${link('guide-fichiers', 'catalogue', 'Catalogues constructeurs')}) avec la colonne <code>gain_systeme_db</code> : le simulateur signale toute modulation dont la saisie s’écarte de plus de <b>0,5 dB</b>.</p>`,
        },
        {
          id: 'antenne',
          title: 'Le fichier d’antenne',
          html: `<ul><li><b>Gain</b> (dBi, ou dBd = dBi − 2,15) à une fréquence : le simulateur le ramène à la fréquence du bond (+20·log(f / f0)).</li>
            <li><b>Ouverture à −3 dB</b> (≈ 70·λ / D) et <b>rapport avant / arrière</b> : dépointage et brouillages.</li>
            <li><b>Diagrammes</b> : Planet <code>.msi</code> (coupes horizontale et verticale) ou NSMA <code>.ant</code> (coupes HH, HV, VV, VH : copolarisation et polarisation croisée) ; affaiblissement en dB par rapport au maximum, angle par angle.</li>
            <li><b>XPD</b> : écart entre copolarisation et polarisation croisée dans l’axe ; il limite la double polarisation et le XPIC.</li></ul>`,
        },
        {
          id: 'controle',
          title: 'Contrôler à ± 0,5 dB',
          html: `<ol><li>Gain système de chaque modulation : Ptx − seuil = gain système publié, à ± 0,5 dB (contrôle automatique à l’import et dans le détail de la fiche).</li>
            <li>Suite des seuils : environ 3 dB par bit et par symbole de plus (16QAM → 32QAM → 64QAM…) ; un saut anormal trahit une faute de frappe.</li>
            <li>Exemple de bilan du constructeur ou rapport d’un logiciel de planification : le reproduire avec le simulateur à ± 0,5 dB (banc de validation, enseignant).</li>
            <li>Le <b>catalogue de démonstration</b> (bouton dans <b>Gérer les catalogues…</b>) donne des équipements fabriqués par le simulateur pour s’exercer : valeurs typiques, pas celles d’un constructeur.</li>
            <li>Exercice complet : TP 23.</li></ol>`,
        },
      ],
    },
  ];

  /* =================================================================
   * 4. SUPPORTS IMPRIMABLES (livrets A4, tools/livrets.js)
   * ================================================================= */
  const doc = (f, t) => `<a href="${f}" target="_blank" rel="noopener">${t}</a>`;
  const PRINT = [
    {
      id: 'print',
      group: G_PRINT,
      title: 'Livrets à imprimer',
      sections: [
        {
          id: 'livrets',
          title: 'Les livrets',
          html: `<p>Livrets au format A4, à ouvrir dans le navigateur puis à imprimer ou enregistrer en PDF (bouton « Imprimer » en haut de chaque livret). Ils sont fournis avec l’application et fonctionnent hors ligne.</p>
            <table><tr><th>Livret</th><th>Contenu</th></tr>
            <tr><td>${doc('tutoriels-imprimables.html', '📘 Tutoriels')}</td><td>19 tutoriels illustrés de captures d’écran (interface, bond FH, bilan, Fresnel, pluie et ACM, VSAT et pointage, LEO, BLR et VLAN, réseau IP et anneau, dépannage, recette, activités et examen ; puis, pour la Licence et le Master : carte et coordonnées, vue 3D et Google Earth, antenne active Massive MIMO, carte de couverture, mesures de terrain et recalage, révisions du projet), deux fiches mémo, grille d’auto-évaluation.</td></tr>
            <tr><td>${doc('tp-complementaires-imprimables.html', '📗 TP complémentaires')}</td><td>6 TP de 2 à 3 h avec fiches à compléter : étude d’un bond FH de 32 km, recette d’un réseau régional, dépannage sur sujet avec fiche d’intervention, avant-projet VSAT d’un site minier (appel d’offres) ; pour la Licence et le Master : couverture d’un bourg rural (Okumura-Hata, colline, C/I, vérification au TP 28), antenne active et périmètre de sécurité (gain d’un panneau, distance de conformité, balisage d’un toit, vérification au TP 27).</td></tr>
            <tr><td>${doc('exercices-imprimables.html', '📙 Exercices')}</td><td>Les 45 exercices des 9 séries, avec lignes de réponse, puis leurs corrigés détaillés.</td></tr></table>
            <p>Les <b>fiches apprenants</b> de chaque TP du simulateur s’impriment depuis la fenêtre des TP (bouton « 📄 Fiche apprenant »).</p>
            <!--ens:livrets-->`,
        },
      ],
    },
  ];

  /* =================================================================
   * Assemblage : guide + mesures + fiches + cours (labs.js)
   * ================================================================= */
  /* =================================================================
   * 5. FORMATION « RÉSEAUX SANS FIL » (accès réservé, contenu chiffré)
   *   Tant que le mot de passe n'a pas été saisi, un seul chapitre
   *   d'accès ; une fois MBV.Formation déchiffré (app.js), les modules.
   * ================================================================= */
  const G_FORM = 'Formation : réseaux sans fil';
  const esc = MBV.Html.esc; // html.js (échappement commun)
  const LETTRES = ['a', 'b', 'c', 'd', 'e'];
  function quizHtml(quiz) {
    return (
      '<ol class="f-quiz">' +
      quiz
        .map(
          (x) =>
            `<li><p>${esc(x.q)}</p><ol type="a">${x.choix.map((c) => `<li>${esc(c)}</li>`).join('')}</ol><details><summary>Voir la réponse</summary><p><b>${LETTRES[x.bonne]}) ${esc(x.choix[x.bonne])}</b> — ${esc(x.expl)}</p></details></li>`
        )
        .join('') +
      '</ol>'
    );
  }
  function ficheHtml(m) {
    return `<table class="f-fiche"><tr><th>Durée</th><td>${esc(m.duree)}</td></tr><tr><th>Public</th><td>${esc(m.public)}</td></tr><tr><th>Prérequis</th><td>${m.prerequis.map(esc).join(' ; ')}</td></tr><tr><th>Objectifs</th><td><ul>${m.objectifs.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></td></tr></table>`;
  }
  function formationChapters(F) {
    const names = Object.fromEntries(F.modules.map((m) => [m.id, m.num + ' — ' + m.title]));
    const prog = {
      id: 'formation-programme',
      group: G_FORM,
      title: 'Programme et parcours de formation',
      intro: '<p>Formation « Réseaux sans fil, de la théorie au terrain » : chaque module comprend un cours détaillé, des activités dans le simulateur, un quiz corrigé et des notes pour le formateur. Le livret imprimable du formateur est <code>formation-imprimable.html</code>.</p>',
      sections: [
        { id: 'modules', title: 'Modules disponibles', html: `<table><tr><th>Module</th><th>Contenu</th><th>Durée</th></tr>${F.modules.map((m) => `<tr><td>${link('form-' + m.id, '', esc(m.num + ' — ' + m.title))}</td><td>${esc(m.subtitle)}</td><td>${esc(m.duree)}</td></tr>`).join('')}</table>` },
        { id: 'parcours', title: 'Parcours', html: `<table><tr><th>Parcours</th><th>Public</th><th>Modules</th><th>Durée</th></tr>${(F.parcours || []).map((p) => `<tr><td><b>${esc(p.title)}</b></td><td>${esc(p.public)}</td><td>${p.modules.map((id) => esc(names[id] ? names[id].split(' — ')[0] : id.toUpperCase())).join(', ')}</td><td>${esc(p.duree || '')}</td></tr>`).join('')}</table>` },
      ],
    };
    return [prog].concat(
      F.modules.map((m) => ({
        id: 'form-' + m.id,
        group: G_FORM,
        title: `${m.num} — ${m.title}`,
        intro: `<p class="f-sub">${esc(m.subtitle)}</p>${ficheHtml(m)}`,
        sections: m.sections
          .concat([
            { id: m.id + '-simulateur', title: 'Dans le simulateur', html: m.simulateur },
            { id: m.id + '-quiz', title: 'Auto-évaluation', html: quizHtml(m.quiz) },
          ])
          .concat(m.formateur ? [{ id: m.id + '-formateur', title: 'Notes du formateur', html: `<div class="f-prof">${m.formateur}</div>` }] : [])
          .map((x) => Object.assign({}, x, { id: x.id.startsWith(m.id) ? x.id : m.id + '-' + x.id })),
      }))
    );
  }
  function lockedFormation() {
    return [
      {
        id: 'formation-acces',
        group: G_FORM,
        title: 'Formation : accès réservé',
        intro: '<p>Le programme de formation « Réseaux sans fil, de la théorie au terrain » est chiffré : il n’est lisible qu’avec le mot de passe de son auteur.</p>',
        sections: [
          {
            id: 'acces',
            title: 'Déverrouiller la formation',
            html: '<form class="f-unlock" data-formation-unlock autocomplete="off"><label for="f-mdp">Mot de passe</label><input type="password" id="f-mdp" required><button type="submit" class="btn btn-accent">Ouvrir la formation</button><div class="f-unlock-err" role="alert"></div></form><p class="small-muted">Contenu chiffré (AES-256). Le mot de passe est demandé une fois par session du navigateur.</p>',
          },
        ],
      },
    ];
  }

  const COURSE_GROUPS = { memo: G_MEMO };
  /** Version enseignant : notes, sections et chapitres réservés (docs-enseignant.js) ; null ailleurs. */
  const ENS = MBV.Edition.enseignant('docs', { doc, G_GUIDE });
  /** Passages réservés : <!--ens:nom--> remplacé par la note de l'enseignant, ou retiré. */
  const notesEns = (h) => (typeof h === 'string' ? h.replace(/<!--ens:([\w-]+)-->/g, (m, nom) => (ENS && ENS.notes[nom]) || '') : h);
  function avecEnseignant(chapitres) {
    const res = [];
    for (const c of chapitres) {
      const sections = (c.sections || []).concat(ENS ? ENS.sections[c.id] || [] : []);
      res.push(Object.assign({}, c, c.intro ? { intro: notesEns(c.intro) } : {}, c.sections ? { sections: sections.map((s) => (s.html ? Object.assign({}, s, { html: notesEns(s.html) }) : s)) } : {}));
      if (ENS && ENS.chapitresApres[c.id]) res.push(...ENS.chapitresApres[c.id]);
    }
    return res;
  }
  function build() {
    const course = (MBV.Course && Array.isArray(MBV.Course.chapters) ? MBV.Course.chapters : []).filter((c) => c.id !== 'guide');
    course.forEach((c) => {
      if (!c.group) c.group = COURSE_GROUPS[c.id] || G_COURS;
    });
    const form = MBV.Formation && Array.isArray(MBV.Formation.modules) ? formationChapters(MBV.Formation) : MBV.FormationEnc ? lockedFormation() : [];
    return avecEnseignant(GUIDE.concat(MESURES, FICHES, course, form, PRINT));
  }
  const chapters = build();
  const groups = () => GROUPS.slice(0, 5).concat(chapters.some((c) => c.group === G_FORM) ? [G_FORM] : [], GROUPS.slice(5));
  MBV.Docs = {
    groups: groups(),
    chapters,
    find: (id) => chapters.find((c) => c.id === id) || null,
    /** Reconstruit la documentation (après le déverrouillage de la formation). */
    rebuild() {
      chapters.splice(0, chapters.length, ...build());
      MBV.Docs.groups = groups();
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
