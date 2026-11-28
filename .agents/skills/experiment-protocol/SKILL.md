---
name: experiment-protocol
description: Protocole de mesure de Kinesis — réplications, intervalle de confiance, chauffe, blocage, convergence, contraintes client, export et manifeste. À lire avant tout code de mesure, de campagne, d'indicateur affiché ou d'export de résultat.
---

# experiment-protocol

Un chiffre affiché est une affirmation. Il doit être reproductible et honnête sur sa
précision.

## Un run n'est pas un résultat

- Un indicateur calculé sur une seule exécution porte la mention **« un seul run »**.
- Un résultat de mesure = moyenne de **R réplications** (graines différentes, mêmes
  paramètres) avec son **intervalle de confiance à 95 %** (loi de Student, R − 1 degrés
  de liberté). R est un paramètre, affiché à côté du résultat.
- Les graines des réplications se déduisent de façon déterministe d'une graine de
  campagne, et sont enregistrées.

## Chauffe

- Pour une estimation du régime établi, le régime transitoire du démarrage (entrepôt vide, robots au repos) est **détecté et
  écarté** avant de mesurer. Méthode choisie et documentée ; la durée retenue est écrite
  dans le manifeste. Pas de durée fixe inventée.
- Méthode retenue (étape 6, `sim/campaign.ts`) : **MSER-5** sur les bacs servis par fenêtre
  de 10 s simulées, troncature cherchée dans la première moitié de la série seulement
  (en fin de série, deux lots égaux donnent une variance nulle). Minimum à cette limite :
  « chauffe non détectée », aucun chiffre affiché, allonger la durée. Chauffe d'une flotte
  = la plus longue de ses réplications, appliquée à toutes.

## Définitions

- Flux de caisses (`Layout.flow = through`) : une sortie est comptée seulement à la
  fin du convoyeur (40 pas = 4 s simulées). `shipped` alimente débit, courbes et
  campagnes via `completedServices`. En cycle fermé, la fin du service station reste
  l'événement compté. Ne pas mélanger ces deux charges dans une comparaison causale.
  Réapprovisionnement synthétique : après une sortie et 10 pas d'attente, première
  entrée libre, nouvelle caisse de même référence destinée au créneau libéré.
  `created` compte les arrivées ; `received` les mises en stock. Durées illustratives,
  non calibrées ; pas de commandes ni de quantités prélevées. Les cycles incluent aussi
  les missions d'entrée ; capacité du convoyeur : une caisse par station.

- Transfert station ajouté le 13 octobre 2026 : service de 16 pas (1,6 s simulée),
  contre 8 pas auparavant, pour rendre visibles montée, manipulation et retour de la
  caisse. Durée illustrative, non calibrée industriellement ; mesures de débit avant
  et après ce changement non directement comparables. Le catalogue/placement ABC
  d’exemple ne constitue pas une simulation de demande ou de prélèvement d’unités.

- **Temps perdu** : temps réel de passage moins temps de trajet libre, par cellule et au
  total, rapporté au temps de trajet libre. Mise en œuvre (`sim/sim.ts`, étape 4) : par
  trajet au sol (parking → colonne, colonne → station, station → colonne, colonne →
  parking), trajet libre = plus court chemin sur le même sol sans autre robot. Chaque pas
  d'attente après un premier refus (trajet, colonne ou bac occupé) compte à la case et au
  niveau où le robot attend ; le détour (cases parcourues au-delà du trajet libre) compte
  à la case de départ. La cadence d'essai normale (un essai tous les 10 pas) n'est pas
  comptée tant qu'aucun refus n'a eu lieu. En 7e, une attente inscrite dans le plan
  espace-temps pour éviter un conflit compte aussi, pas à pas à sa case ; elle ne compte
  pas comme déplacement et ne libère pas la colonne. Total rapporté aux trajets libres terminés.
- **Débit** : tâches terminées par unité de temps simulé ; après chauffe pour le
  régime établi, démarrage inclus pour la mesure explicite sur durée complète.
- **Emplacements** : travées × niveaux × 2 (un bac de chaque côté de l'allée de grimpe ;
  × 1 pour une pile AutoStore) — modèle du 12 octobre 2026. **Emprise** : largeur × profondeur
  du sol, en cases de simulation (non calibrées en mètres).
- **Sol libre** (modèle du 12 octobre 2026) : 1 − 3 × travées / emprise (1 × pour AutoStore).
  Une travée couvre 3 cases (rayonnage, allée de grimpe, rayonnage) : hypothèse du modèle,
  pas une surface Exotec. Dans Skypod 2025+, le sol sous stockage reste traversable : « libre »
  veut dire « sans stockage au-dessus », pas « seul endroit où l'on circule ».
  En classique, la case de stockage est bloquée au sol et l'accès reste une baie terminale.
  Résultats mesurés avant ce changement (3 × 2 cases) : non comparables aux nouveaux.
  Le sol libre n'est donc pas une mesure de la connectivité du graphe de circulation.
- **Débit maximal mesuré** d'une configuration : la plus haute moyenne de débit parmi ses
  flottes à chauffe détectée, donnée avec l'intervalle de cette flotte. Biaisée vers le haut
  (maximum de moyennes bruitées) : à lire avec son intervalle.
- **Front de Pareto** (étape 7a) : configurations qu'aucune autre ne bat ou n'égale à la fois
  en emplacements (plus), emprise (moins) et débit maximal mesuré (plus), avec au moins un
  critère strictement meilleur. Sans débit mesuré : hors front.
- Comparaison : mêmes graines pour toutes les configurations (nombres aléatoires communs),
  3 configurations au plus pour les courbes superposées de 7a (au-delà, les couleurs
  ne sont plus distinguables). L'exploration 7d utilise des points numérotés et un tableau.
- Toute nouvelle mesure reçoit une définition écrite ici avant d'être affichée.

## Lignes de commande/h (étape Demande, 17 octobre 2026)

- Une ligne = une commande monoligne (une référence), servie par une présentation de
  bac. **Événement compté** : fin du service à la station de préparation (16 pas),
  le même en flux et en cycle fermé. Un bac présenté sert 1 ligne (« une ligne par
  visite ») ou de 1 au plafond de sa référence (batch). Bacs/h garde sa définition.
- **Lignes/h** = lignes servies sur [0, T] / T en durée complète (défaut) ; après
  chauffe, MSER-5 sur les lignes servies par fenêtre de 10 s, mêmes règles que les bacs.
- **File toujours pleine** (taille réglable, 50 lignes par défaut, 1 à 1 000, exportée) : débit de saturation, une
  capacité, pas un taux de service. Tenir un objectif = borne basse de l'IC 95 % au-dessus
  (étape Lab).
- **En attente** = générées − servies, lignes déjà affectées à un robot incluses.
  Conservation vérifiée par test : générées = servies + en attente.
- **Demande commune** : la référence de la k-ième ligne dépend seulement de la graine de
  demande, du profil et de k ; identique pour tous les candidats comparés, indépendante
  des graines de placement et de pilotage. Une graine de demande dérivée par
  réplication, enregistrée.
- Lignes/h est l'unité principale ; bacs/h secondaire (il pénalise le batch à tort).
  Lignes par présentation = lignes servies / présentations, exporté.
- Profil concentré (20 % des références pour 80 % de la demande par défaut) :
  hypothèse illustrative, sans données de vente réelles.
- Export : profil, seuil, nombre de références, regroupement, plafonds, taille de file,
  graine de demande, compteurs bruts.
- Débits mesurés avant l'étape Demande (bacs/h, sans demande) : non comparables.

## Lab (étape Lab, définitions du 18 octobre 2026)

Écrites avant le code (spec `docs/bmad/specs/spec-lab/SPEC.md`). Minimum et durée
fixés le 19 octobre sur mesure sous Node, jamais estimés (ci-dessous).

- **Réplication figée** (blocage du pilotage) : aucune ligne servie (`demand.served`)
  pendant les 1 200 derniers pas (120 s simulées) de la réplication, donc figée jusqu'à la
  fin. La file est toujours pleine : des lignes attendent toujours. Un run lent qui repart
  compte normalement, pertes comprises. Réplication de moins de 120 s : jamais marquée.
  Détection en lecture seule (le moteur n'est pas modifié, aucun arrêt anticipé).
  `frozenSince` = dernier instant de service, en secondes simulées (0 si aucune ligne
  servie), exporté avec la réplication. Une réplication figée n'entre ni dans le débit, ni
  dans le temps perdu, ni dans la moyenne, ni dans l'IC ; leur nombre est donné à côté de
  R. Moins de 2 réplications non figées : aucun chiffre pour cette flotte. Constat, pas
  une preuve d'interblocage ; la détection reste en place après les règles de sécurité.
- **Convergence** (`sim/convergence.ts`, `converge`) : lignes/h en durée complète par
  réplication (lignes servies sur [0, T] / T, série `Replication.lines`) ; convergé quand au
  moins 2 réplications non figées (minimum) donnent une demi-largeur d'IC 95 % ≤ 5 % de la
  moyenne, moyenne nulle exclue. Plafond = budget de temps du lancement entier (10 min
  d'horloge, 1 à 3 candidats), reçu par `converge` sous forme de booléen « épuisé » : épuisé
  sans convergence = « incertain », aucun chiffre. Les figées consomment le budget, restent
  hors minimum et hors IC. Au-delà de 30 réplications, quantile de Student à 29 degrés
  (2,045), plus large que le vrai. Nombre de réplications dépendant de la machine (vitesse),
  accepté par Alan ; le minimum, lui, n'en dépend pas (résultats simulés déterministes).
- **Minimum, mesure du 19 octobre** (`node check/duration.mjs minimum 1800 <journal>`,
  journal `docs/bmad/lab-minimum.jsonl`) : 8 modèles prêts (48 × 32, 4 niveaux, 4 stations),
  flotte à 60 % de la capacité, pilotage par défaut, 10 graines (`replicationSeeds(1, 10)`),
  1 800 s. Critère : plus petit k ≥ 2 tel que, sur chaque cas ayant au moins k non figées, la
  moyenne des k premières soit à ±5 % de celle de toutes ; résultat k = 2. Recoupé en rejouant
  la règle pas à pas : partout où elle converge (Skypod en 3 à 6 réplications, Classique en 8
  et 10), moyenne à ±1,2 % de celle des 10 ; AutoStore grille et deux côtés non convergés à
  10 ; lifts-balanced figé 10/10, donc sans effet sur k ; autostore-two figé 1/10. Moyennes
  de référence des deux AutoStore elles-mêmes non convergées. k = 2 est la plus petite valeur
  possible : le critère ne l'a pas contredit, il ne la prouve pas. Un seul jeu de 10 graines
  par cas, flotte unique : rien n'est garanti pour d'autres flottes ou plans.
- **Robots retenus** : plus petite flotte effectivement simulée dont la borne basse de
  l'IC 95 % dépasse l'objectif ; jamais interpolée entre deux flottes.
- **Lecture des intervalles** : signaler le chevauchement des IC 95 %. La cible de ±5 % porte sur la précision de chaque moyenne. Établir une équivalence entre candidats demanderait un test dédié.
- **Plage de robots** (avec objectif) : flottes 1, 2, 3… simulées une à une, sans saut ni dichotomie,
  jusqu'au plateau confirmé (critère de saturation de 7d : 95 % du maximum tenu par les
  deux flottes suivantes) ou à la capacité du plan.
- **Tailles de flotte saisies** : 2 à 10 tailles distinctes dans la capacité de chaque plan.
  Chaque taille reçoit les graines dans le même ordre. Les flottes encore non convergées
  sont servies en priorité par nombre de réplications lancées croissant dans chaque plan.
  Un point non convergé à l’échéance est indiqué comme incertain. Aucun arrêt au plateau
  ni classement de capacité dans ce mode.
- **Mesures du graphe d'Analyser** (28 novembre 2026, `measures` dans `sim/launch.ts`), seulement aux points
  convergés en lignes/h ; ailleurs aucun point : **lignes/h** (moyenne et IC de convergence) ; **lignes/h par robot**
  = lignes/h ÷ flotte, IC divisé de même (exact, la flotte est fixe) ; **temps perdu** = moyenne et IC 95 % du rapport
  temps perdu / trajet libre en durée complète sur les mêmes réplications non figées (`analyzeFleet(…, true)`),
  descriptif : la convergence ne porte pas sur lui. Grilles prêtes d'Analyser : modèles `TEMPLATES` en 48 × 32,
  4 niveaux, 4 stations (« Étages et gaines » omis, même grille qu'« Équilibré »), demande 20 références, file de 50,
  profil concentré 20/80 par défaut ; 1 800 s simulées.
- **Exploration d'un seul facteur** (Analyser, 28 novembre 2026, `exploration` dans `sim/candidates.ts`) : un facteur
  varie (robots, commandes, technologie, rangement, pilotage, regroupement, niveaux, remplissage ou ascenseur), un
  candidat par valeur testée (2 à 9), tous les autres réglages fixés et affichés comme tels, mêmes graines. Robots qui
  varient : plage de flottes, courbe. Autre facteur : robots fixés (une flotte, mode « robots fixés » du lancement),
  une barre par valeur avec l'IC 95 % ; ou une plage de robots, une courbe par valeur (3 valeurs au plus). Commandes qui varient : seule exception à la demande commune, profil propre à
  chaque candidat (`Candidate.profile`), même graine de demande. Passer en Classique ou Ascenseurs impose le trajet
  entier : deux réglages changent, le nom de la valeur le dit. Les interactions entre facteurs ne sont pas mesurées.
- **Ligne de commande** (`web/experiment.mjs`, `npm run experiment`) : même préparation, même convergence et même
  verdict que l'écran ; les réplications du lancement sont écrites par `--out` et rejouables par `runReplication`. Le
  nombre de réplications dépend de la machine (budget en temps réel), comme dans le navigateur.
- **Rangements équivalents** (constat du 28 novembre) : à 100 % de remplissage, « Près des stations » et « Par
  popularité » donnent la même affectation des références (populaires près des stations, `assignArticles`) ; « Près
  des stations » ne diffère qu'en dessous de 100 % (choix des emplacements occupés). Chiffres identiques attendus.
- **Écart à la première valeur** (`influence` dans `sim/launch.ts`, infobulle des barres) : (lignes/h de la valeur −
  lignes/h de la première valeur testée) / lignes/h de la première, points convergés seulement. « Distingué » = IC 95 %
  disjoints ; chevauchants = écart non distingué (pas une équivalence). Biais connu : une moyenne arrêtée à R = 2 peut
  avoir une demi-largeur nulle quand deux réplications servent le même nombre de lignes (vu le 28 novembre, Équilibré
  à 30 robots : 498 et 498 lignes, graines suivantes 477 et 512).
- **Technologie d'une grille** (`withTechnology`, `sim/layout.ts`) : Skypod 2025+ et Ascenseurs sur toute grille à allées,
  Skypod classique seulement sur ses grilles (rayonnages au pas classique), AutoStore seulement sur ses grilles (piles).
  Combinaisons vérifiées le 28 novembre par `validateLayout` sur les 9 modèles.
- **Ordonnancement d'un lancement** (`sim/lab.ts`, lot 5) : prochaine réplication = celle du
  candidat au plus faible coût lancé estimé (somme des flottes de ses réplications lancées ×
  temps par robot de sa sonde ; rang le plus bas à égalité), à sa plus petite flotte
  ouverte à qui il manque une réplication (moins que le minimum lancées, ou aucune en
  cours) ; sinon ouverture de la flotte suivante, pour occuper les Workers. Graines au même
  rang pour tous les candidats et toutes les flottes. Point clos : convergé, ou au moins le
  minimum de non figées dont la borne haute de l'IC est sous l'objectif (il ne peut pas le
  tenir ; affiché « incertain », sans chiffre), dans tous les modes avec objectif. Robots retenus : plus petite flotte convergée
  dont la borne basse dépasse l'objectif, toutes les plus petites étant closes ; aucune flotte
  ouverte au-delà sur un grand plan. Plage complète : on continue au-delà, arrêt
  à la saturation (critère 7d sur flottes consécutives, convergées ou closes, plateau tenu
  sur 10 % de la capacité au-delà, au moins 2 flottes : au pas d'un robot, 2 flottes donnaient
  un faux plateau à 11 robots sur classic-back, contrôle réel du 19 octobre, un seul run) ou à la capacité. Robots fixés : une
  flotte par candidat. Budget épuisé : plus rien n'est lancé, non convergés « incertain »,
  candidat sans flotte retenue « non atteint » (budget épuisé, capacité atteinte ou plateau
  sous l'objectif).
- **Capacité maximale** (21 octobre 2026, demandé par Alan : le client ne connaît pas la capacité
  d'un entrepôt) : ni objectif ni robots fixés. Flottes sur une grille au pas de 10 % de la
  capacité (au moins 1 robot), capacité comprise, ouvertes jusqu'au plateau (plus petite flotte
  de la grille à 95 % du maximum suivie de 2 flottes de la grille toutes à 95 %) ou à la
  capacité ; grand plan ignoré. Point clos sans converger si sa borne haute est sous 95 % de la
  borne basse d'une autre flotte (il ne peut pas être sur le plateau). Pic = flotte convergée de
  plus forte moyenne (repère descriptif, biais haut du maximum de moyennes bruitées) ; robots
  retenus = début du plateau, à un pas de grille près ; rang par pic, plage close seulement
  (plateau ou capacité), mention des IC chevauchants ; budget épuisé : « plafond non
  trouvé, au moins (borne basse du pic) ». Au pas d'un robot, aucun des trois plans 48 × 32
  n'atteignait son plateau en 10 min (`docs/bmad/lab-max-10min.jsonl`, un seul run) ; grille et
  clôture (`docs/bmad/lab-max-grille-10min.jsonl`, un seul run, 4 threads) : skypod-balanced
  plateau à 75 robots, pic 1 344 lignes/h à 105 ; classic-back plateau à 176, pic 590 à 211 ;
  autostore-grid budget épuisé (forte dispersion, ±15 % entre graines à 48 robots).
- **Variantes** : un plan enregistré décliné sur un paramètre (niveaux, remplissage, rangement,
  regroupement, pilotage hors Classique et Lifts), 2 ou 3 valeurs, `variants` de
  `sim/candidates.ts` ; chaque variante est un candidat complet dans le manifeste, rien n'est
  enregistré dans Concevoir.
- **Grand plan** : `MIN_REPLICATIONS × s × capacité × (capacité + 1) / 2 / Workers` au-dessus
  du budget divisé par le nombre de candidats, avec s = temps d'une sonde (une réplication de
  1 800 s à 10 % de la capacité, au moins 1 robot) / sa flotte, sonde comprise dans le budget.
  Coût supposé proportionnel à la flotte d'après la mesure de cadrage du 19 octobre (journal
  `docs/bmad/lab-plage.jsonl`, un seul run, Node, 8 processus, 2 graines, 1 800 s, pilotage par
  défaut) : skypod-balanced 1 à 88 robots, 3 315 s de calcul, 0,9 s à 1 robot, 22,8 s à 88 ;
  autostore-grid 1 à 72 robots, 3 407 s, 0,7 s à 1 robot, 50,2 s à 72. Le temps par robot baisse
  quand la flotte grandit : la sonde surestime le coût (plus de grands plans), sans garantie.
- **Verdict** : avec un objectif, candidats rangés par robots retenus exacts ; à robots fixés,
  par moyenne, avec mention des IC qui se chevauchent.
- **Durée d'une réplication** : 1 800 s simulées pour tout point du Lab, horizon déclaré
  (décision d'Alan du 19 octobre) : le verdict se lit « lignes/h sur la première
  demi-heure », pas un régime établi. Modifiable seulement en mode expert. Mesure qui l'a
  motivée (`node check/duration.mjs floor <journal>`, journal `docs/bmad/lab-plancher.jsonl`,
  mêmes plans et flotte, graines 1 et 2, une réplication de 10 800 s par cas, lignes/h relevé
  de 300 à 10 800 s, un seul run par cas) : à ±5 % de la valeur à 10 800 s dès 300 s seulement
  en skypod-flow ; aucun relevé avant 10 800 s ne tient sur l'ensemble (stabilité à 3 h non
  démontrée : autostore-two bouge encore de −9 % entre 7 200 et 10 800 s) ; lignes/h baisse (classic-back 490 → 283, classic-cross
  556 → 415, autostore-two 840 → 682, skypod-dense 1 352 → 1 226 ; graine 1). Sur 1 800 s,
  lignes/h dépasse donc la valeur à 3 h jusqu'à +73 % (un seul run). Plus de 120 s : le figement reste
  détectable. Temps réel indicatif (Node, 8 en parallèle, un seul run) : une réplication de
  1 800 s à 60 % prend 2 s en Classique, 20 à 31 s en Skypod et AutoStore, 64 s en Lifts ;
  le temps par seconde simulée n'est à peu près constant qu'en Skypod.
- **Lancement à l'écran** (Analyser, lot 6, `Analysis.tsx` calqué sur `check/launch.mjs`) :
  min(4, cœurs − 1) Workers, au moins 1 ; sonde = une réplication par candidat à 10 % de la
  capacité (au moins 1 robot), graine du lancement, comprise dans le budget, non réutilisée ;
  sonde inachevée à l'échéance : aucun résultat. À l'échéance, réplications en cours abandonnées
  (ni comptées ni utilisées). Annulation ou Worker en erreur : tous les Workers arrêtés, aucun
  essai. Mode expert (Détails seulement) : durée simulée (> 120 s, multiple de 10 s,
  `LAB_SECONDS` par défaut ; autre durée = horizon déclaré « lignes/h sur les T premières
  secondes »), budget (30 à 600 s, 600 par défaut), graine (1 par défaut). Mesure après chauffe
  non disponible au Lab. Bacs/h (bacs servis sur [0, T] / T, `binsPerHour`) : Détails seulement,
  moyenne ± IC 95 % des non figées d'un point convergé.
- **Export du Lab** : `{ manifeste, launch, verdict }`. `launch` = `Launch` du lancement, réplications
  réduites à `configuration, fleet, seed, lines, served, frozenSince` ; `verdict(launch)` redonne
  `verdict` (recalcul contrôlé par `check/analyser.mjs`). Manifeste : version du code, date,
  statut du solveur, modèles non calibrés, cahier, candidats (plan, pilotage, règle de choix du bac,
  capacité, emplacements, emprise ; éliminés avec motif), protocole (durée, horizon, budget,
  Workers, convergence, tenir, chevauchement des IC, figée, sonde), graines, vitesse de
  sonde (temps réel, cette machine, un seul run). Chaque réplication se rejoue par
  `runReplication(plan, fleet, seed, durée, configuration, pilotage)`. Essai d'une autre version
  du code : marqué « à refaire ».
- **Règles de sécurité du pilotage (CAP-8), mesure avant/après** : `node check/frozen.mjs
  <dossier sim/> <journal.jsonl>` (depuis `web/`), 8 réplications en parallèle, résultat ajouté au journal
  dès qu'il arrive et reprise sans refaire les réplications abouties. Plans : les 8 modèles prêts de Concevoir
  (`templateLayout`, sol 48 × 32, 4 niveaux, 4 stations) ; pilotages trajet entier,
  fenêtre, RHCR et cession (horizon 8, budget 100 000) ; flottes à 25, 60 et 100 % de la
  capacité du plan (arrondi, au moins 1) ; graines 1 et 2 ; 1 800 s simulées, une
  réplication par case, un processus par réplication. Critère : réplication figée
  ci-dessus. « Avant » = copie du moteur au commit 58c063f (`git archive`), « après » =
  `src/sim` modifié ; mêmes plans, flottes, graines et durée. Résultat : nombre de
  réplications figées sur le total, et brut par modèle, pilotage, flotte et graine, écrit
  dans le journal. Conflits (deux robots au sol sur une case) contrôlés par les suites
  d'invariants, pas par ce script. Un seul run par case : pas d'IC ; le taux mesuré ne
  vaut que pour ces cas, aucune garantie d'absence de blocage. Temps réels bruts
  indicatifs (machine, parallélisme), sans conclusion.
- **Lot 7, Classique et Lifts (19 octobre 2026)** : deux règles gardées dans `sim/control.ts`.
  R6 : en blocage mutuel (trajet libre du bloqueur vers son but passant par le demandeur), le
  bloqueur cède quel que soit l'ordre des cycles ; hors blocage mutuel, l'ordre strict reste.
  R7 : jamais d'arrêt dans une cabine d'ascenseur hors but. Même protocole que CAP-8, « avant »
  = copie de 0ac295f (`docs/bmad/lab-figees-avant.jsonl`), « après » = code final
  (`docs/bmad/lab-figees-apres.jsonl`) : 58 → 56 figées sur 192 ; Classique et Lifts en
  fenêtre/RHCR/cession restent 36/36 et 18/18 figées (bacs servis cumulés 954 → 1 304 et
  0 → 136, figement plus tardif) ; AutoStore deux côtés en fenêtre 2 → 0 ; Skypod 0 → 0 ;
  trajet entier inchangé (empreinte identique). Cas reproduits sur petits plans (Classique
  20 × 16, 4 robots ; Lifts 24 × 16, 8 robots ; fenêtre/RHCR/cession, graines 1 et 2,
  1 800 s) : 10/12 figés avant, 0/12 après. Règles retirées sur mesure : R5 (but périmé,
  protection limitée au service et à la manutention) 57/192 avec R6 et R7 contre 56 sans,
  aucun effet sur les cas ; R8 (aucun arrêt à côté d'une gaine), R5 à R8 ensemble : 57/192,
  bacs Lifts 155 → 1 par rapport à R5 à R7, 3 petits cas Lifts sur 6 refigés (600 s). Un seul run par case, aucune garantie d'absence de blocage. Champ `ms` des journaux `lab-figees-*.jsonl` sans valeur (campagnes lancées en parallèle).
- **Lot 8, verrous d'allée et de gaine (20 octobre 2026)** : aucune règle gardée. `check/frozen.mjs` mesure désormais
  le pilotage du Lab (`controlFor` du dossier mesuré, horizon dans chaque ligne du journal). Prototypés et retirés sur
  mesure (campagne réduite Classique + Lifts, fenêtre/RHCR/cession, mêmes flottes, graines et durée, un seul run par
  case, `docs/bmad/lab-verrous-prototypes.jsonl`) : V1 verrou d'allée (un robot par allée de grimpe en Classique), V2
  aucun arrêt sur une embouchure d'allée ou de cabine hors but, V3 horizon Lifts `ceil(niveaux × liftSteps / 10) + 4`.
  Classique 36/36 figées dans toutes les combinaisons, bacs 1 304 → 533 à 1 275 ; Lifts 18/18 → 17/18 avec V2 et V3
  (bacs 136 → 130) mais 4 petits cas Lifts du lot 7 sur 6 refigés, V3 seul 136 → 81 bacs. Campagne complète avant
  (f3be6bd) et après : 56/192, identiques case par case. Diagnostic hors règle : horizon 32 en Classique, classic-cross
  18 → 5 figées, classic-back 18 → 18 (allées de 27 cases pour un horizon de 8). Un seul run par case, aucune garantie.

## Banc d'essai (Analyser, 14 octobre 2026 ; écran et `sim/study.ts` retirés le 19 octobre, remplacés par le Lab)

- Correction du 15 octobre : mode par défaut **durée complète**, démarrage inclus,
  sans troncature. Débit = sorties de 0 à T / T, même T pour tous les points ; IC
  Student entre réplications. Mesure d'une exploitation de durée finie, pas du régime
  établi. Le mode après chauffe reste disponible séparément, jamais mélangé dans un
  classement. Débits première/seconde moitié et nombre de réplications sans sortie
  en seconde moitié permettent de repérer vidange et arrêt (sans prouver un blocage).
  Classement incomplet : aucun écart ni mention « net » si une valeur manque.

- Un paramètre à la fois autour d'une référence (plan appliqué, sa flotte et son
  pilotage) ; tous les autres restent à leur valeur de référence. Module pur `sim/study.ts`.
- Paramètres : robots, pilotage, remplissage, niveaux (sur le plan même) ; rangement
  retiré le 17 octobre 2026 (référence/ABC sans effet sur les missions : effet = bruit) ;
  technologie, largeur d'allée, rangées par bloc, stations (plan régénéré depuis le modèle
  équilibré de la technologie, à la taille de la référence ; allées sans objet en
  AutoStore) ; plans enregistrés de même sol. En flux : nombre d'entrées (k stations du plan en
  entrée, réparties régulièrement, mêmes positions).
- **Flux et régime établi** (mesuré le 14 octobre, skypod-dense 40 × 22, 52 robots,
  fenêtre, 3 réplications de 3 h) : le stock initial se vide d'abord (≈ 2 200 bacs/h la
  première demi-heure) puis le débit se fixe sur la capacité des entrées (1 entrée :
  203 ± 70 ; 2 : 391 ± 40 ; 4 : 765 ± 46 bacs/h), chauffe retenue 4 100 à 5 250 s.
  Un run de 1 800 s ne voit que la vidange : chauffe non détectée. Durée par défaut du
  banc : 10 800 s. Réapprovisionnement synthétique : conclusion propre au modèle. Le flux entrée/sortie n'est pas un paramètre
  (charges différentes, voir Définitions).
- **Base : emprise au sol égale par construction** (dimensions jamais modifiées) ; affichée
  à côté des résultats et écrite dans l'export. Capacité de chaque point dans le tableau.
- Mesure : débit à flotte fixe (la flotte est elle-même un paramètre), R réplications,
  mêmes graines partout, IC 95 % Student. En mode après chauffe : MSER-5 par simulation ;
  chauffe non détectée, aucun débit établi affiché. La durée est un multiple de 10 s,
  pour que durée demandée et durée observée coïncident.
  Un point identique à la référence n'est calculé qu'une fois. 600 simulations au plus.
- **Effet** d'un paramètre : plus haute moins plus basse moyenne de débit parmi ses
  valeurs testées mesurables dans le mode choisi ; absent si une valeur manque,
  dépend des valeurs choisies. **Net** : IC 95 % de
  ces deux valeurs disjoints. Repère descriptif, sans correction des comparaisons
  multiples ; un plan « un à la fois » ne voit pas les interactions (croisement de deux
  paramètres : étape suivante). Classement des paramètres par effet décroissant.
- Export : paramètres, plans complets de chaque simulation, points, graines, chauffe,
  séries brutes et durées réelles par réplication (machine, sans IC) ; recalculable par
  `analyzeStudy`.

## Exploration densité/débit (7d, écran retiré le 14 octobre, remplacé par le banc d'essai)

- Famille : balayage des rangées par bloc et des largeurs d'allée, dimensions, niveaux,
  génération, stations, remplissage et rangement fixes. Plans identiques dédoublonnés,
  2 à 15 plans distincts. Base « emprise égale » explicitement acceptée par l'utilisateur.
  Même liste de flottes, mêmes graines et protocole pour tous ; une flotte incompatible
  avec un plan est refusée, jamais tronquée silencieusement.
- Front capacité/débit : Pareto sur les emplacements (plus) et le débit maximal mesuré
  (plus), à emprise égale. Classement descriptif des moyennes ; ne démontre pas une
  différence statistiquement significative. Les IC 95 % accompagnent chaque débit.
- Seuil de saturation observé : plus petite flotte testée dont la moyenne atteint
  95 % du débit maximal mesuré, avec au moins deux flottes testées plus grandes, toutes
  atteignant aussi 95 % de ce maximum. Chauffe détectée pour toutes les flottes et
  maximum strictement positif requis. Sinon « non identifié », élargir le balayage
  ou allonger la durée. Critère descriptif de plateau, pas une preuve de congestion
  ni une estimation entre les flottes testées. Seuil et tolérance de 5 % exportés.
- Deux Workers au plus exécutent les réplications en parallèle ; résultats réordonnés
  par plan, flotte et graine avant analyse. L'ordre de fin ne change pas les résultats.
  Annulation ou erreur : Workers terminés et aucun résultat partiel exportable.

## Méthodes de pilotage (7e)

- Comparaison sur un seul plan identique (capacité ET emprise égales), mêmes flottes,
  graines, affectation et protocole. Seul le pilotage du sol change ; colonnes exclusives
  et tours de flotte conservés. Méthode actuelle : BFS et réservation du trajet entier.
- Fenêtre : recherche priorisée par identifiant sur (case, temps), mouvements ou attentes
  de cinq pas ; préfixe engagé immuable, renouvelé à son terme. Source et destination
  réservées pendant chaque transit ; sommet final tenu jusqu'au prochain plan. Horizon
  en déplacements de 0,5 s. Approche conservatrice, sans garantie de progrès en flotte
  dense, ni revendication de RHCR validé (étape 9).
- **Planification périodique (19 octobre 2026, fenêtre, RHCR, cession)** : toute la flotte
  est planifiée d'un coup toutes les 10 pas (1 s, `PERIOD`), avant les déplacements, par
  identifiant croissant, contre une seule table de réservations (robots × instants)
  construite une fois par période et mise à jour à chaque trajet engagé ou cédé ; aucune
  recherche entre deux périodes. Préfixe engagé en RHCR et cession : au moins une période
  de déplacement (coupe au premier sommet tenable atteint à 10 pas ou plus), sinon tout le
  trajet trouvé ; en fenêtre, trajet vers le sommet tenable le plus proche du but dans
  l'horizon, comme avant.
  Attente sans trajet hors du but d'ici la période suivante comptée en temps perdu (un robot
  arrivé au but qui attend la période pour sa tâche suivante ne l'est pas, comme avant).
  Planification « à la RHCR » (fenêtre glissante priorisée), sans revendiquer de reproduire
  l'article ni ses résultats. Trajet entier
  inchangé pas à pas (empreinte `check/fingerprint.mjs`). Débits, figements et
  opérations antérieurs au 19 octobre en fenêtre/RHCR/cession : non comparables.
- Budget par recherche : nombre maximal d'opérations, jamais une durée réelle.
  Une opération = un candidat voisin examiné (carte des distances au but comprise, même
  quand elle est reprise du cache) ou un test temporel de collision. La table de
  réservations partagée n'est plus comptée par recherche. BFS libre servant au temps perdu exclu.
  Si épuisé : préfixe sûr déjà trouvé ou attente ; nombre d'épuisements exporté.
- Opérations, recherches et épuisements : totaux bruts des R réplications, chauffe
  incluse, reproductibles. Temps réel : durée totale des réplications (simulation,
  pilotage et collecte), mesurée uniquement dans le Worker ; observation du lot sur
  cette machine, chauffe incluse, sans IC ni influence sur les décisions du moteur.
  Les durées individuelles accompagnent les séries brutes dans l'export.

## Comparer

### Extension aux profils (étape 8)

- Même protocole pour Skypod, Ascenseurs et AutoStore ; profil et paramètres complets
  dans chaque plan exporté. Capacité = emplacements permanents, sans les puits
  temporaires AutoStore ; emprise = tout le plan, baies et puits inclus.
- Ascenseurs : trajet libre pondéré par la durée verticale déclarée. Recherche A*
  pour le trajet entier ; fenêtre en créneaux de 0,5 s avec transitions de plusieurs
  créneaux. Refuser un horizon plus court qu’une transition verticale.
- AutoStore : extractions, transports des bacs gênants et restitution font partie
  du cycle mesuré. Manutention et creusage ne sont pas de la congestion ; refus
  et détours restent du temps perdu, imputé à la grille au sommet.
- Géométrie, ports abstraits, réservations des gaines et puits temporaires privés
  explicités dans `docs/PROFILES.md`. Aucune conclusion industrielle calibrée.

- Une comparaison d'architectures exige une **base de normalisation choisie par
  l'utilisateur** (capacité de stockage égale, emprise au sol égale, ou front de Pareto).
  Jamais de valeur par défaut. La base est affichée sur le graphique et écrite dans
  l'export. Étape Lab : remplacée par le stock à loger (en emplacements) et la surface
  maximale (en cases de simulation, non calibrées), éliminatoires avec motif affiché ;
  aucune base choisie par l'utilisateur.
- Même protocole (R, chauffe, durée, demande) pour toutes les configurations comparées.

## Validation

- Correctif de détour (étape 9) : les robots arrêtés à leur but restent réservés
  immobiles pendant la fenêtre ; l'heuristique peut les contourner. Le guide spatial
  MAPF réutilise la recherche existante avec une visite par sommet ; il fournit un
  chemin dirigé valide, sans garantie de détour minimal. Ses explorations consomment
  le même budget d'opérations que la recherche temporelle. La recherche initiale
  reste prioritaire ; le guide n'est essayé que si son dernier sommet n'a plus de
  voisin de distance libre décroissante hors des robots arrêtés. Sa préparation
  est plafonnée à la moitié du budget restant ; si elle ne termine pas ou si la
  nouvelle recherche échoue, le préfixe sûr initial est conservé.
  Si le budget total est épuisé :
  préfixe sûr déjà trouvé ou attente, aucun déplacement d'un robot terminé.
  Dans l'entrepôt, la recherche
  pondérée existante compte aussi ses voisins examinés et conserve les durées
  verticales. Ce correctif ne garantit ni cession coopérative ni progrès global.
  Comparaisons avant/après : mêmes tâches, cartes, graines, horizon, durée et budget ;
  comptes déterministes par cas, temps bruts sans conclusion matérielle causale.

- Sondes MAPF aller-retour (CAP-2) : une visite est la première présence au but
  intermédiaire ; un retour est la première présence au départ après cette visite.
  Dates relues dans les trajectoires exécutées, `null` si absentes. Départ = but :
  tâche dégénérée terminée à t = 0, comptée séparément, sans preuve de mouvement.
  Retour individuel au pas suivant, sans délai de service ajouté ; le robot reste
  au départ une fois terminé. But partagé séquentiellement, jamais occupation simultanée.
- Groupes de 1/2/8 au plus, dernier groupe éventuellement plus court ; effectifs,
  tâches dérivées, positions finales, empreinte des trajectoires et des sources exportés.
  Limite de 160 pas dans les premières sondes : retour manquant = essai inachevé,
  pas une preuve d’impossibilité ou de blocage. Totaux du lot = occurrences de tâches
  sur des cas différents, sans moyenne comparative ni débit stationnaire implicite.
  Temps réel individuel : préparation des distances, exécution et contrôle inclus ;
  import et sérialisation exclus. Un seul run par cas/graine ; pas d’IC sur ces temps
  bruts ni de chauffe MSER, aucun classement statistique ou résultat industriel déduit.

- Étape 9 : audit des 15 graphes MAPF 3D et 150 CSV livrés ; les paires actuellement
  téléchargées ont départ = arrivée. Les essais mobiles utilisent une permutation
  circulaire explicite des départs officiels : scénarios dérivés, pas reproduction
  des résultats de l’article. Conflits de sommets/arêtes vérifiés indépendamment.
- RHCR priorisé : horizon w, exécution h puis suppression de la queue ; h = 1 sur
  le benchmark unitaire. Dans l’entrepôt, h atteint le premier sommet tenable sans
  gêner un trajet engagé ; transition verticale indivisible. Absence de garantie
  de complétude, de progrès global ou d’optimalité. Le statut reste non validé
  scientifiquement tant que les limites de progression/benchmark subsistent.
- Sondes de passage à l’échelle : trois graines, temps de calcul par réplication,
  moyenne et IC Student sur les durées réelles ; tâches achevées et budgets épuisés
  séparés. Fenêtres courtes : mesure de coût de calcul, sans conclusion de débit
  stationnaire. Aucune horloge réelle dans le moteur.

- Tant que le solveur de trafic n'est pas validé contre le jeu MAPF 3D (Wang et al.,
  ICAPS 2024), toute mesure porte **« solveur non validé »**.

## Instruments du run (11 octobre 2026)

- Lecture descriptive à 4 Hz réelles, 120 derniers relevés au plus ; abscisse en
  secondes simulées. Pas de nouveau relevé quand le compteur de pas est inchangé.
- Débit cumulé = `completedServices` / durée simulée depuis le lancement, en bacs/h.
- Temps perdu / trajet libre = lostSteps / freeSteps × 100 ; indéfini avant un trajet
  libre terminé, peut dépasser 100 %. Ce n’est pas une part du temps total.
- Cycle terminé : lancement initial (ou fin du précédent cycle du robot) jusqu’au
  retour complet ; attente, creusage, service et restitution inclus. Moyenne des
  durées des cycles terminés, pondérée par leur nombre ; cycles en cours exclus.
  Compteurs entiers cycleStart/cycleSteps dans le moteur, repris avec l’état JSON.
- Moyenne sans cycle terminé : afficher une absence de donnée, jamais zéro.
- Toutes ces courbes : « un seul run · solveur non validé · chauffe incluse » ;
  aucune réplication ni IC, aucune comparaison causale. Campagnes inchangées.

## Export

- Données brutes (par réplication, et par cellule quand c'est pertinent) + **manifeste**
  JSON : paramètres complets, graine de campagne et graines des réplications, R, chauffe
  retenue, base de normalisation, version du code (commit), date, statut du solveur.
- Un export doit suffire à refaire le calcul.

## Interdits

- Inventer un chiffre, une performance, une référence.
- Afficher un intervalle sans son niveau de confiance, ou une moyenne sans R.
