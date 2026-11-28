# Feuille de route

Fusion du 28 novembre 2026. Le parcours courant utilise le Lab en lignes/h avec comparaison de plans ou variation d’un facteur. Simuler permet d’inspecter les articles dans leurs bacs. Les écrans gardent les unités et les conditions de mesure visibles.

Dans Analyser, les robots varient toujours (2 à 10 tailles réparties sur une plage), sur les mêmes plans, à demande et protocole constants.
Le 28 novembre (soir), Analyser est refait à la demande d’Alan en deux onglets. « Explorer un plan » : une grille, un seul facteur qui varie (robots, commandes, technologie, rangement, pilotage, regroupement, niveaux, remplissage, ascenseur), tout le reste fixé et affiché comme tel ; robots fixés à un nombre (barres par valeur) ou sur une plage (une courbe par valeur), ou robots qui varient. Expériences aussi en ligne de commande : `npm run experiment` (web/). « Comparer des plans » : 2 ou 3 grilles réglées côte à côte, robots et commandes communs. Graphes interactifs Recharts (lignes/h, par robot, temps perdu). Objectif, robots fixés seuls, capacité maximale et cahiers ne sont plus proposés à l’écran (moteur inchangé).

Outillage du 15 octobre 2026 : BMAD Method 6.12.4 installé localement pour Claude
Code et Codex (guide `docs/BMAD.md`). L'étape produit en cours reste inchangée.

Une étape à la fois. Une étape n'est cochée que si son critère « fini quand » est vérifié
dans le navigateur (`npm run check`) et rapporté. Les cadences sont mesurées, jamais estimées.

Ordre adapté à la demande du 10 octobre 2026 : étape 5 réalisée avant l'étape 4.

**Décision du 17 octobre 2026** (séance de forge, `docs/bmad/forge/lab-de-mesure-analyser/forged-idea.md`) :
étape 9 suspendue, seule sa détection de blocage passe à l'étape Lab. Ordre :
1) retirer « Rangement » du banc actuel (effet affiché = bruit, ABC ne change que
l'étiquette des bacs) ; 2) étape **Demande** (commandes tirées d'un profil, lignes/h,
regroupement, règle de choix du bac par architecture) ; 3) étape **Lab** (Analyser
refait : cahier des charges, verdict « moins de robots pour l'objectif », arrêt à ±5 %,
tableau des essais). 1) réalisé le 17 octobre ; 2) Demande réalisée le 17 octobre (`npm run verify` complet,
153 tests, 0 erreur console), cadrée le
17 octobre dans `docs/bmad/specs/spec-demande/SPEC.md` (cinq capacités : commandes
monolignes en file pleine, profil uniforme/concentré, regroupement ligne/batch, bac au
coût d'accès le plus faible, stock constant, plafond de batch par référence dans un
tableau (3 par défaut), 1 à 500 références (20 par défaut), seuil du concentré réglable
(20 %/80 % par défaut)) ; spec finalisée. Implémentation par `bmad-build`, un lot à la
fois : 0) mesure lignes/h définie dans `experiment-protocol` (fait le 17 octobre) ;
1) CAP-1 commandes (fait le 17 octobre, `sim/demand.ts`) ; 2) CAP-2 missions (fait le 17 octobre : bac de la ligne au coût d'accès le plus faible ; scène provisoire à 4 formes) ; 3) CAP-4 compteurs (fait le 17 octobre : `Demand.served`, lignes en attente et lignes/h lus dans `sim/`, campagne et Analyser encore en bacs/h jusqu'au Lab) ; 4) CAP-3 regroupement (fait le 17 octobre : `grouping` une ligne par visite par défaut ou batch par référence, plafond `caps` par référence, 3 par défaut, service station 16 pas par ligne ; moteur seul) ;
5) CAP-5 Concevoir et Simuler (fait le 17 octobre : carte Demande, lignes/h et lignes en attente du moteur dans Simuler,
un seul run ; couleur des bacs = rang de popularité). Étape en cours : 3) Lab (lots 0 à 6 faits, lots 7 et 8 partiels, en attente de relecture), cadrée le 17 octobre dans `docs/bmad/specs/spec-lab/SPEC.md` (8 capacités dont règles de sécurité contre les blocages, aucune question ouverte). Implémentation par `bmad-build`, un lot à la fois, découpage validé par Alan le 17 octobre : 0) protocole (convergence, blocage, robots retenus, durée) dans `experiment-protocol` (fait le 18 octobre, valeurs dépendant d'une mesure laissées au lot CAP-3) ; 1) CAP-4 détection de blocage (fait le 18 octobre : réplication sans ligne servie pendant ses 120 dernières secondes marquée `frozenSince`, exclue de `analyzeFleet`, « n figées » à côté de R dans l'Analyser actuel) ; 2) CAP-8 règles de sécurité (fait le 19 octobre : quatre règles dans `sim/control.ts`, cas figés A, D, E débloqués ; mesure avant/après `check/frozen.mjs`, un seul run par case : 92 réplications figées sur 192 avant (58c063f), 58 sur 192 après (ebf12da, règles R1 à R4 et planification périodique cumulées, part des règles seules non isolée) ; conflits nuls et déterminisme vérifiés par les tests ; Classique et Lifts en fenêtre/RHCR/cession restent figés, hors périmètre décidé par Alan) ; 3) CAP-2 candidats (fait le 19 octobre : `sim/candidates.ts`, demande du cahier commune, élimination motivée par stock, surface ou bacs, pilotage enregistré avec le plan ; motif affiché au lot 6) ; 3 bis) vitesse du pilotage (fait le 19 octobre, demandé par Alan : fenêtre/RHCR/cession planifient toute la flotte d'un coup chaque seconde contre une table de réservations partagée ; campagne CAP-8 complète en 9 min 15 s au lieu de plusieurs heures ; spec `spec-lab-vitesse-pilotage.md`) ; spec Lab révisée le 19 octobre avec les temps mesurés (chiffrage estimé dans `docs/bmad/specs/spec-lab/campaign-cost.md`) ; Q9 à Q12 tranchées par Alan (plage complète, durée simulée bornée d'avance, plafond de temps, lancement de 10 min au plus) ; Q13 à Q15 tranchées (grand plan : plage bornée par l'objectif ; verdict dépendant de la machine accepté ; durée simulée déduite du budget et du plan) ; Q16 et Q17 tranchées (grand plan = plage complète hors budget selon la vitesse mesurée au lancement ; durée plancher au-dessus de 120 s), révision finalisée ; 4) CAP-3 convergence (fait le 19 octobre, lot recadré : `sim/convergence.ts`, série `Replication.lines`, plafond = budget de 10 min du lancement reçu en booléen, minimum mesuré 2, durée simulée fixée par Alan à 1 800 s, horizon déclaré « lignes/h sur la première demi-heure », après mesure : aucun relevé avant 3 h n'est à ±5 % de la valeur à 3 h sur la plupart des plans ; `check/duration.mjs`) ; 5) CAP-5 verdict, moteur (fait le 19 octobre : `sim/launch.ts`, ordonnanceur robot par robot au coût estimé, clôture sous l'objectif, grand plan par sonde, saturation 7d tenue sur 10 % de la capacité, motifs budget/capacité/plateau ; contrôle réel `check/launch.mjs`, 10 min, un seul run : skypod-balanced 26 robots à 900 lignes/h, autostore-grid non atteint faute de budget, classic-back non atteint à capacité) ; 6) CAP-1, CAP-6, CAP-7 écran Analyser (fait le 19 octobre : `Analysis.tsx` réécrit en trois blocs, cahier des charges, verdict avec courbes, tableau des essais, Détails et mode expert ; cahiers et essais dans `localStorage`, essai d'une autre version « à refaire », export recalculable ; `study.ts` et `bench.mjs` supprimés ; `check/analyser.mjs` ; `npm run verify` complet, 193 tests, 0 erreur console ; spec `spec-lab-6-ecran-analyser.md`). 7) suite de CAP-8, Classique et Lifts (partiel, 20 octobre, spec `spec-lab-7-blocages-classique-lifts.md` : règles R6 cession mutuelle hors ordre et R7 pas d'arrêt en cabine gardées, R5 et R8 retirées sur mesure ; deux cas reproduits débloqués ; campagne `check/frozen.mjs` 58 → 56 figées sur 192, un seul run, mais Classique et Lifts en fenêtre/RHCR/cession toujours figés sur les plans 48 × 32, critère non atteint, suite à décider par Alan) ; 8) verrou d'allée, attente hors embouchure, horizon des Lifts (partiel, 20 octobre, spec `spec-lab-8-verrous-allee-gaine.md` : V1 à V3 prototypés et retirés sur mesure, aucune règle gardée, `check/frozen.mjs` mesure le pilotage du Lab ; campagne 56 → 56 figées sur 192 ; diagnostic : allées de 27 cases plus longues que l'horizon de 8 en Classique, horizon 32 débloque 13 cases classic-cross sur 18 sans règle, piste à décider par Alan). Les huit capacités de l'étape Lab sont livrées, limite acceptée par Alan le 20 octobre (après les lots 7 et 8, partiels) : Classique et Lifts n'offrent que le trajet entier (pilotage par défaut et seul proposé dans Concevoir), fenêtre, RHCR et cession s'y figeant ; piste écartée pour plus tard : horizon selon la longueur des allées ; capacité maximale (question par défaut, sans objectif, grille de 10 % de la capacité) et variantes d'un plan dans le Lab ajoutées le 21 octobre à la demande d'Alan, parcours testé par Claude ; prochaine action : relecture par Alan du parcours complet (signal de succès de `SPEC.md`), puis choix de l'étape suivante. Sous-étapes A2 et B du parcours retirées le 17 octobre (A2 dépendait du banc supprimé, B couverte par le Lab).
Contradictions de `SCOPE.md` corrigées le 17 octobre. Demandé pour plus tard par l'utilisateur : stock fini, ruptures,
mesure du réapprovisionnement et contenance par article.

Affinement visuel demandé le 11 octobre 2026 : interface et scène passées à un thème
clair et sobre, contrôlé sur ordinateur et fenêtre mobile. Étapes 7 (7a–7e) et 8 réalisées ; étape 9 suspendue le 17 octobre.
Affinement du 18 octobre : décor extérieur annulé à la demande de l’utilisateur,
remplacé par une grille infinie dans Simuler, autour d’un sol blanc délimité à
l’emprise de l’entrepôt (précision utilisateur). Étape Lab inchangée.
Affinement demandé ensuite : configurateur compact organisé autour d’un motif de
rangée, de blocs répétés et d’un aperçu avant génération ; édition manuelle et
implantation régulière conservées. La validation scientifique de l’étape 9 reste ouverte (suspendue).

Demande suivante du 11 octobre : priorité à un laboratoire ludique, avec parcours
Concevoir → Simuler → Analyser, lancement explicite, inspection des robots et courbes
du run activables : laboratoire interactif réalisé et vérifié. Le laboratoire ne valide
pas le solveur ; prochaine étape : voir la décision du 17 octobre ci-dessus.

- [x] **Concevoir en écran, matrice interactive, travée à 2 cellules (demande du 11 octobre).**
  Concevoir n’est plus une modale : matrice au centre (peinture à la souris, fantôme de
  pose, dimensions modifiées sur ses bords et par poignées), cartes de réglages,
  interface arrondie. Compositeur de « motif à répéter » retiré. Modèle : une travée =
  accès de grimpe + stockage, une cellule chacun (plus de cellule de montant) ; mesures
  antérieures non comparables. Vérifié : 82 tests, `npm run verify`, 0 erreur console.
  Carte du code : `docs/ARCHITECTURE.md`.
  Le 12 octobre : rangées continues (une travée par ligne), plans prêts densifiés ;
  limite de pilotage fenêtre/RHCR mesurée et documentée dans `docs/VALIDATION.md` ;
  en 2025+, passage au sol sous un robot en montée (accès traversable).
  Puis travée Exotec rayonnage | allée | rayonnage (brevet US11208264B2), modèles par
  technologie et tracé ligne/zone dans Concevoir ; dépôt public github.com/alanmlcrt/kinesis.
  Ensuite : tracé en un geste (clic/glisser-rectangle), rayonnages 2025+ jointifs (pas de 3),
  pilotage choisi dans Concevoir (RHCR par défaut hors classique), Mesurer et Pilotage retirés
  de Simuler ; flotte plus active (avance de 3 cycles au lieu d’attendre le dernier robot).
  Fusion du pinceau cloud (67a9ced) ; file de station à 2 robots contre le blocage
  définitif de la flotte autour des stations ; traînée du robot sélectionné dans Simuler.
  Le 13 octobre : quatrième pilotage « RHCR + cession » (un robot arrêté qui barre le
  passage s’écarte si cela débloque l’autre), non validé.
  Correction ciblée du 13 octobre : modèle dense à rangées jointives sur toute la largeur,
  sans la colonne vide introduite après chaque bloc de 12 rangées ; tests ciblés et
  application dans le navigateur vérifiés (suite complète dispensée par l’utilisateur).

Le 13 octobre : choix de pinceau Point/Ligne/Zone retiré de Concevoir ; dessin direct
au clic ou clic maintenu, gomme au clic droit et annulation par geste conservés.
Configuration affinée ensuite : Stock et flux / Rangement / Flotte, quatre choix de
rangement illustrés et aide sur le réapprovisionnement. « Rangement initial » devient
« Rangement » ; le flux actuel conserve les références/créneaux, sans affectation
dynamique d'arrivées arbitraires.
Schémas colorés comme les articles de la scène, lettres A/B/C/D pour les quatre
références ; A supposé le plus vendu, puis B, C et D. Choix « Par popularité » dans
Concevoir (valeur enregistrée `abc` conservée), sans données de vente réelles.
Le 17 octobre (étape Demande) : lettres A-D remplacées par les références numérotées et
une échelle de couleur par rang de popularité.
Le 14 octobre : réglage de flotte par un seul curseur, borné au nombre de robots
compatible avec le plan (300 au plus), nombre choisi sur la ligne du titre.
Champ et boutons −/+ retirés ; flotte ajustée si la capacité du plan diminue.

- [ ] **Articles, demande et méthodes de stockage (demande du 13 octobre).** Bacs
  monoarticle, contenu visuel associé aux références ; comparaison des placements et
  des architectures sur les mêmes commandes. Proposition et ordre : `docs/STORAGE.md`.
  Commandes monolignes, profil et regroupement réalisés à l'étape Demande (17 octobre) ;
  stock quantifié et méthodes fondées sur une demande réelle non implémentés.
  Précision utilisateur : stations de charge pour recevoir/ranger les articles et
  stations de décharge pour les prélever ; flux entrants/sortants et flotte commune
  proposés dans `docs/STORAGE.md`. Flux de caisses entières avec réapprovisionnement
  synthétique réalisé ; calendrier de demande et prélèvement d'unités à venir. Modèles physiques des deux
  stations réalisés (portique d’entrée, poste de sortie), posables et sauvegardés par
  type dans Concevoir ; cycle fermé conservé pour les anciens plans.
  - [x] Modèles physiques réception/préparation : pose, annulation, JSON, emprise et
    passage du robot chargé contrôlés ; 90 tests, build et contrôle navigateur réussis,
    captures ordinateur/mobile inspectées (13 octobre).
    Choix de charge/décharge désormais visible dès l’ouverture de Concevoir et activant
    directement la pose, correction vérifiée sur localhost:5173 (contrôle ciblé).
  - [x] Bacs monoarticle et rangement initial : quatre références d’exemple, formes et
    couleurs distinctes, aléatoire/proximité/par référence/ABC illustratif ; contenus
    et liserés conformes à `Bin.article`, transférés avec la caisse.
  - [x] Transfert animé robot/poste/robot : plateau élévateur, trois étapes moteur,
    pause et continuité ; durée de service illustrative passée à 1,6 s, mesures
    antérieures non directement comparables. Demande et prélèvement d’unités à venir.
  - [x] Entrées/sorties et convoyeurs dans les huit plans prêts : caisses expédiées
    réellement retirées, nouvelles caisses entrantes et rangement par la flotte,
    réapprovisionnement synthétique de même référence ; compteur de sorties en fin
    de convoyeur. Flux désactivable, anciens plans en cycle fermé. 99 tests et
    `npm run verify` complet réussis, 0 erreur console, captures ordinateur/mobile
    inspectées. Calendriers de commandes et quantités restent à réaliser.

- [ ] **Parcours, comparaison et missions (proposition validée le 12 octobre).** Étapes,
  une à la fois :
  - [x] **A. Banc d’essai (refait le 14 octobre)** : Analyser en un écran ; référence =
    plan appliqué, un paramètre à la fois (robots, pilotage, technologie,
    remplissage, niveaux, entrées, allée, rangées par bloc, stations, plans enregistrés),
    même protocole, effets classés avec IC 95 %. Vérifié : `npm run verify`, `bench.mjs`.
    Correction du 15 octobre vérifiée (100 tests, build, navigateur, Edge/Firefox) : durée complète (démarrage inclus) ou
    après chauffe, débits début/fin, classement incomplet sans effet « net » ; le
    débit sur durée complète ne constitue pas une mesure du régime établi.
    Remplacé par l'écran de l'étape Lab (décision du 17 octobre).
  - [ ] **C. Indicateurs resserrés** : densité, robots au coude, productivité par robot,
    occupation des stations (nouveau compteur moteur).
  - [ ] **D. Hypothèses** par architecture (vitesses, durées), marquées non calibrées.

- [x] **Laboratoire interactif (demande du 11 octobre).** Atelier d’entrée avec aperçu
  du plan appliqué, onglets, configuration puis lancement ; robot sélectionnable dans
  la scène et au clavier, fiche de son état et de ses cycles ; courbes activables de
  débit cumulé, temps perdu / trajet libre, cycle moyen terminé et bacs servis.
  *Fini quand* : valeurs conformes au moteur, pause et remise à zéro vérifiées,
  navigation clavier et captures ordinateur/mobile contrôlées, `npm run verify` réussi.
  Vérifié : 81 tests, zéro erreur console, captures inspectées, régressions
  Chromium/Edge/Firefox réussies ; quatre courbes actives et 20 robots à 60,1 images/s
  sur 2 s, p95 16,7 ms (un seul run, Iris Xe, 1280×800, 1×).

- [x] **0. La scène.** Projet Vite + React + TypeScript + React Three Fiber + drei dans `web/`.
  Un sol en grille, une lumière douce, une caméra orbitale. Script `npm run check`
  (Playwright) : ouvre la page, relève les erreurs console, mesure la cadence, prend une
  capture dans `web/check/`.
  *Fini quand* : `npm run build` et `npm run check` passent, 0 erreur console.

- [x] **1. Un robot.** Module `web/src/sim/` : une grille, un robot qui va d'une case à une
  autre par le plus court chemin, `step()` à pas fixe, graine explicite. Rendu interpolé
  entre deux pas. Boutons lecture / pause / vitesse. Test : même graine ⇒ même état.
  *Fini quand* : le mouvement est continu, la cadence mesurée est rapportée.

- [x] **2. Plusieurs robots.** Des robots font des allers-retours vers une station sans
  jamais occuper la même case (réservations simples). Robots dessinés en `InstancedMesh`.
  *Fini quand* : aucun conflit (testé dans `sim/`), cadence mesurée avec 20, 100 et 300 robots.

- [x] **3. Un entrepôt Skypod nouvelle génération (2025+).** Racks, allées et passages
  au sol sous racks, chemins de grimpe sur les montants équipés, montée et descente
  visibles, prise et dépôt latéraux des bacs. Un robot par colonne reste une hypothèse
  conservatrice du simulateur, pas une règle industrielle vérifiée. Sources et limites :
  `docs/SKYPOD.md`. Rendu détaillé : coques arrondies, roues et capteurs, bacs ouverts,
  profils de racks et rails, matériaux et ombres ; audit visuel dans `docs/RENDER.md`.
  *Fini quand* : aucun robot ne monte hors d'un chemin déclaré, les passages au sol
  respectent les obstacles et l'encombrement, les bacs sont pris et déposés uniquement
  depuis les accès compatibles au bon niveau (tests), la scène est lisible.

- [x] **4. Où ça bloque.** Temps perdu par cellule calculé dans `sim/`, affiché en 3D et en
  coupe par niveau ; débit et temps perdu du run en direct, marqués « un seul run ».

- [x] **5. Construire son entrepôt.** Réglages (dimensions, niveaux, stations, robots,
  rangement), éditeur de plan vu de dessus, quelques configurations toutes faites.
  Configurations de 4, 8 et 10 rangées, génération régulière, placement/effacement
  de travées et stations, remplissage et rangement initial configurables.
  Affinement compact du 11 octobre : motif de rangée et aperçu répété avant génération,
  blocs serrés et allées réglables comme parcours principal ; implantation régulière
  dans les réglages avancés, contours de travées et plan détaillé défilable sur téléphone.
  Consolidation : configurations validées et sauvegardées localement, annulation du plan,
  réglages d'implantation non générés signalés, remplacement de scène sans racks résiduels.
  Vérification renforcée : deux cycles par robot sur des cas limites, reprise dans les
  16 phases, concordance plan/instances, sauvegardes refusées et ressources GPU stables.
  *Fini quand* : plans valides sans chevauchement, flotte compatible avec les baies,
  déterminisme et cycle complet sur les plans configurés, édition vérifiée au clavier
  et à la souris dans le navigateur, interface mobile contrôlée.

- [x] **6. Mesurer.** Campagne de saturation : plusieurs tailles de flotte, réplications,
  intervalle de confiance, chauffe écartée, export + manifeste. Calcul hors du fil
  d'affichage (Web Worker) pour que l'interface ne gèle pas.

- [x] **7. Comparer.** Découpage validé par l'utilisateur le 11 octobre 2026. Objectif :
  stocker un maximum en sacrifiant un minimum de sol à la circulation, sans casser le débit
  (front de Pareto). Même protocole pour toutes les configurations, base de normalisation
  choisie par l'utilisateur, « solveur non validé » jusqu'à la validation de l'étape 9. Robots en cycle
  continu (mesure de saturation) pendant toute l'étape ; demande et affectation hors périmètre.
  - [x] **7a. Comparer des configurations.** Plans nommés et sauvegardés, même campagne sur
    2 ou 3 configurations, base choisie (capacité égale, emprise égale, Pareto) et vérifiée,
    courbes superposées, export multi-configuration.
  - [x] **7b. Plans par allées.** Générateur paramétré (nombre et largeur des allées,
    rangées adossées, allées transversales, position des stations) ; capacité, emprise et
    part du sol en circulation ; plans à colonne ou station inaccessible refusés.
  - [x] **7c. Génération classique.** Variante du même moteur sans passage sous les racks
    (emprise des travées bloquée, accès de grimpe terminal depuis l'allée). Choix dans
    l'éditeur, sauvegarde/annulation, plans réguliers et par allées, comparaison et export
    avec génération conservée ; accessibilité validée sur le graphe du moteur. Hypothèse
    documentée dans `docs/SKYPOD.md`, cycles, rendu, mobile et ressources GPU vérifiés.
  - [x] **7d. Exploration densité/débit.** Balayage des rangées par bloc et largeurs d'allée
    à emprise égale explicitement choisie, 15 combinaisons au plus, plans identiques
    dédoublonnés. Deux Workers en parallèle, mêmes flottes/graines/protocole, front de
    Pareto capacité/débit avec IC, seuil observé à 95 % du maximum (deux flottes suivantes
    requises) ou non identifié, défini d'abord dans `experiment-protocol`. Export complet
    recalculable ; annulation/erreur/clavier, ordinateur/mobile et régressions vérifiés.
  - [x] **7e. Méthodes de pilotage.** Pilotage du sol séparé dans `sim/control.ts` ; méthode
    actuelle à trajet entier et recherche espace-temps priorisée, avec préfixe engagé
    renouvelé à son terme (horizon de 2 à 32 déplacements). Comparaison sur un même plan,
    base choisie, mêmes flottes/graines/protocole. Budget reproductible par recherche,
    compteurs et temps réel total des réplications séparés, export recalculable.
    Cycles/déterminisme/reprise/sécurité/budgets, annulation/erreur/clavier et captures
    ordinateur/mobile vérifiés. Approche conservatrice sans garantie de progrès ;
    solveur non validé ; RHCR ajouté à l’étape 9, validation MAPF encore partielle.

- [x] **8. Ascenseurs et AutoStore**, ajoutés comme profils du même moteur :
  graphe d’étages et gaines exclusives, grille au sommet et creusage/restitution des piles,
  choix dans l’éditeur, placement/durée des gaines, sauvegarde et comparaison.
  Accès indépendants par étage, bacs déplacés puis restitués, puits temporaires privés
  et ports abstraits documentés dans `docs/PROFILES.md`. Vérification complète réussie :
  74 tests, parcours des deux profils et six réplications Worker conformes à Node,
  captures ordinateur/mobile et ressources GPU vérifiées. Solveur toujours non validé ;
  progrès et performance à grande flotte restent à traiter à l’étape 9.
  *Fini quand* : cycles, conservation des bacs, exclusivité, déterminisme et reprise
  vérifiés ; rendu conforme au moteur, parcours éditeur/campagne/export et captures
  ordinateur/mobile contrôlés, vérification complète réussie.

- [ ] **9. Passage à l'échelle et validation (suspendue le 17 octobre 2026 ; détection de
  blocage reprise par l'étape Lab).** Solveur à fenêtre glissante (RHCR), validation
  contre le jeu MAPF 3D (ICAPS 2024) ; décider, mesures à l'appui, si la simulation doit
  changer de technologie pour tenir des centaines de robots.
  RHCR priorisé ajouté au moteur, au run et aux campagnes ; noyau partagé avec les
  contrôles sur graphes officiels. Audit des 15 cartes/150 scénarios, trajets unitaires
  et sondes 20/100/300 à trois graines ; décision : conserver TypeScript/Workers.
  Validation scientifique encore ouverte : archives officielles téléchargées avec
  toutes les paires départ = arrivée ; scénarios mobiles dérivés explicitement,
  progression incomplète en flotte dense. Résultats et limites : `docs/VALIDATION.md`.
  Cadrage documentaire du 15 octobre :
  `docs/bmad/specs/spec-validation-etape-9/SPEC.md` et sa matrice de validation
  distinguent corpus officiel mobile, tâches encore absentes, progression dense,
  campagnes longues et décision de passage à l’échelle. Source officielle exploitable,
  critères de progression, matrice des campagnes et budgets d’acceptation restent à
  préciser ; aucune nouvelle mesure ni clôture de l’étape par ce cadrage.
  Premier lot implémenté le 15 octobre : audit CSV autonome et contrôle explicite
  du corpus officiel mobile (`benchmark -- --audit-only --require-mobile`), rapport
  écrit avant refus ; 290 000 paires locales stationnaires confirmées. Sondes dérivées
  conservées séparément. Ce lot outille CAP-1 sans lever le manque de corpus mobile.
  Vérifié : huit tests dédiés, 108 tests au total, benchmark puis `npm run verify`
  complets réussis, zéro erreur console, captures ordinateur/mobile inspectées.
  Lot CAP-2 : tâches aller-retour et buts partagés ajoutés au benchmark, sans changer
  le noyau. 54 sondes dérivées, aucun conflit détecté, mais aucune flotte entièrement
  revenue dans les 160 pas ; visites et retours séparés, scénarios et traces rejouables.
  Les 18 anciennes sondes gardent leurs résultats déterministes. Étape toujours ouverte.
  Vérifié : 16 tests ciblés, 116 tests au total, build et contrôle navigateur complet
  réussis, zéro erreur console, captures ordinateur/mobile inspectées.
  Diagnostic du 15 octobre : `docs/bmad/diagnostic-progression-mapf.md` et preuves
  rejouables. 1 135 occurrences de tâches demandent plus de 160 pas sans trafic ;
  huit cas rejoués, dont sept atteignent un état figé démontré sous la politique
  actuelle, un termine à 214 pas. Aucun budget de recherche épuisé. Horizon court,
  dégagement coopératif et occupation par les robots terminés à traiter ; simple
  prolongement insuffisant. Moteur inchangé, aucun verdict de validation acquis.
  Lot de détour (17 octobre 2026) : contournement d'un robot arrêté à son but,
  sans le déplacer, dans le benchmark et le pilotage RHCR de l'entrepôt ; guide
  spatial borné et préfixe sûr conservé. Régression de 11 pas, graphes dirigés,
  budgets, trajets engagés et ascenseurs vérifiés ; quatre tests nouveaux,
  `npm run verify` complet réussi (120 tests, build, navigateur, Edge/Firefox,
  zéro erreur console), captures ordinateur/mobile inspectées. Benchmark :
  1 856 retours contre 1 841, 11 cas en hausse / 36 identiques / 7 en baisse,
  aucune flotte entièrement revenue à 160 pas, aucun conflit détecté ni budget
  épuisé. Durées de ce benchmark suspendu exclues des conclusions matérielles.
  Étape ouverte : dégagement coopératif et ordre des retours restent à résoudre ;
  preuves et limites dans VALIDATION et docs/bmad/comparaison-detours-mapf.json.
