# Architecture de Kinesis

Carte du code pour reprendre le projet vite et le faire évoluer sans tout relire.
À tenir à jour à chaque changement de structure (nouveau module, nouvelle frontière,
nouveau point d’extension). Dernière mise à jour : 28 novembre 2026.

## Vue d’ensemble

Outillage des agents : BMAD Method 6.12.4 dans `_bmad/`, 29 skills `bmad-*` dans
`.agents/skills/`, partagés avec Claude par la jonction existante. Configuration
durable dans `_bmad/custom/config.toml`, productions dans `docs/bmad/` ; guide
d'installation et d'utilisation : `docs/BMAD.md`. Aucun module applicatif ajouté.

```
web/src/
  sim/            moteur pur (TypeScript, sans DOM/React/three) — seule source de vérité
  scene/          géométries et matériaux 3D (three.js), sans règle du modèle
  main.tsx        coquille de l’app : onglets, horloge, scène 3D, commandes de lecture
  Editor.tsx      écran Concevoir (matrice + cartes)
  Lab.tsx         instruments de Simuler (fiche robot, courbes en direct)
  Congestion.tsx  « Où ça bloque » : carte de temps perdu 3D + coupe 2D
  Analysis.tsx    écran Analyser : « Explorer un plan » (grille, un facteur qui varie, le reste fixé ; barres ou courbe) et « Comparer des plans » (2-3 grilles réglées, courbes), graphes Recharts
  trialCsv.ts     export des points de chaque flotte, avec réplications, état et IC à 95 %
  replication.worker.ts  une réplication hors du fil d’affichage (pool de Workers)
  preferences.ts  sauvegarde locale (configuration appliquée, plans nommés avec leur pilotage, cahiers et essais du Lab)
  lab.css         styles des écrans ; jetons de couleur et base dans index.html
web/experiment.mjs  expériences en ligne de commande (npm run experiment) : grille, un facteur, robots, worker_threads ; mêmes fonctions sim/ qu'Analyser
web/serve-static.mjs  sert le build de production (npm run serve depuis web/)
web/check/        contrôles navigateur Playwright (npm run check), captures, results.json
  mapf3d.mjs     import/audit CSV MAPF officiel, contrôle mobile et sondes dérivées séparées
  mapf3d.test.mjs régressions des imports/audit, incluses dans npm test, sans archives
scripts/repo.mjs  garde-fous du dépôt (documents, hook pre-commit, jonction des skills)
```

Flux d’une session : **Concevoir** (brouillon `Layout`) → « Appliquer le plan » →
`createSim(seed, count, layout, control)` → **Simuler** (`step()` à pas fixe dans
`useFrame`, rendu interpolé) → **Analyser** (réplications indépendantes dans des Workers,
sur les mêmes fonctions `sim/` que les tests Node).

## Frontières (à ne pas casser)

1. `sim/` n’importe rien d’autre que `sim/`. Il tourne tel quel dans Node, un Worker et
   le navigateur. Pas de `Math.random`, de date ni d’horloge (skill `simulation-core`).
2. Le rendu lit l’état, ne l’écrit jamais. Exception déclarée : l’interpolation
   d’affichage entre deux pas (`Robots` dans `main.tsx`).
3. Toute règle du modèle (accessibilité, chevauchement, capacité, mesures) vit dans
   `sim/` ; l’interface appelle ces fonctions et affiche leurs erreurs (`RangeError`
   en français, prêtes à montrer).
4. Les nombres affichés viennent de `sim/` (`layoutMetrics`, `analyzeFleet`, compteurs
   du `State`) ; aucun calcul de mesure dans un composant, sauf mise en forme.

## Le moteur (`web/src/sim/`)

| Module | Rôle | Entrées / sorties clés |
|---|---|---|
| `geometry.ts` | Contrat géométrique partagé moteur/plan/scène | `GEOMETRY`, `LEVEL_HEIGHT` |
| `layout.ts` | Plan : type `Layout`, `withTechnology` / `technologyOf` (technologie appliquée à une grille), validation (dont `validateDemand`), graphe du sol, générateurs, édition | `validateLayout` → nb de baies ; `layoutFloor` ; `editLayout` ; `resizeLayout` ; `regularLayout` ; `aisleLayout` ; `withProfile` ; `layoutMetrics` ; `parseConfiguration` |
| `articles.ts` | Catalogue de formes et affectation initiale des N références de la demande aux bacs | `ARTICLES` (4 formes, rendu = référence modulo 4), `assignArticles` ; chaque référence a au moins un bac, graine indépendante des missions, stock par référence identique entre règles |
| `demand.ts` | Demande client : commandes monolignes tirées d'un profil, file toujours pleine | `DEFAULT_DEMAND`, `demandSettings` (plan sans demande : min(20, bacs) références), `createDemand`, `takeLine`, `capOf` (plafond par référence, `DEFAULT_CAP` = 3) ; réglages dans `Layout.demand` (dont `grouping` : une ligne par visite par défaut ou batch par référence, `caps`), état `State.demand`, générateur propre dérivé de la graine du run (jamais `s.rng`) ; lignes prises par les missions de sortie de `sim.ts` |
| `flow.ts` | Ports, progression des convoyeurs et réapprovisionnement synthétique | `createPorts`, `advanceFlow`, `conveyorPosition`, `binVisible` ; état sérialisable, durée fixe, une caisse par port |
| `sim.ts` | État et pas de temps | `createSim` → `State` ; `step(state)` : en fenêtre/RHCR/cession, phase de planification de toute la flotte en tête du pas tous les `PERIOD` = 10 pas (`decide` pour les départs de tâche), puis déplacements sans recherche ; en trajet entier, `decide` dans la boucle à `tick % 10 === id % 10` ; mission de sortie = plus ancienne ligne servable, bac de sa référence au coût d'accès le plus faible (`State.binsByReference`, `Robot.lines` jusqu'à la fin du service ; en batch, lignes suivantes de même référence jusqu'au plafond ; service station `serviceSteps` = 16 pas par ligne ; `binRule` pour l'export) ; `robotPosition` / `binPosition` pour le rendu |
| `control.ts` | Pilotage au sol (trajet entier, fenêtre, RHCR priorisé) ; table de réservations partagée par période, caches (voisins, distances au but) non énumérables sur l'état | `route`, `search`, `Control` |
| `candidates.ts` | Lab : 1 à 9 candidats (grille + réglages) sous la demande commune d'un cahier | `prepareCandidates(brief, candidates)` → par candidat `{ name, layout, control }` (demande du cahier, `grouping`/`caps` du candidat) ou `{ name, reason }` (stock, surface ou bacs insuffisants, jamais simulé) ; `defaultMethod` (pilotage par défaut, aussi utilisé par `main.tsx` et `preferences.ts`), `controlFor` (aussi utilisé par `main.tsx`) ; `Settings`, `settingsOf`, `configure(nom, grille, réglages)`, `exploration(grille, réglages fixés, facteur, valeurs)` (un candidat par valeur, 2 à 9), `Candidate.profile` (commandes propres quand elles varient), libellés `VARY` / `TECHNOLOGIES` |
| `rhcr.ts` | Noyau de recherche à fenêtre glissante, aussi utilisé sur graphes MAPF | `windowSearch`, `rollingWindow` |
| `campaign.ts` | Protocole de mesure : réplications (bacs et lignes par fenêtre), chauffe MSER-5, IC 95 %, réplications figées exclues, Pareto, base de normalisation | `validateCampaign`, `runReplication`, `FROZEN_STEPS`, `analyzeFleet`, `pareto` |
| `convergence.ts` | Lab : décision de convergence d'un point (candidat × flotte), lignes/h en durée complète, budget du lancement reçu en booléen | `converge(reps, exhausted, minimum)` → `continue`, `converged` (moyenne, demi-largeur) ou `uncertain` (sans chiffre) ; `linesPerHour`, `binsPerHour` (Détails seulement), `MIN_REPLICATIONS`, `LAB_SECONDS` |
| `launch.ts` | Lab : `measures` (trois mesures d'un point convergé) et `influence` (écart à la première valeur), Analyser ; ordonnancement d'un lancement (1 à 3 candidats, robot par robot, ou grille de 10 % de la capacité en capacité maximale, budget reçu en booléen) et verdict | `nextJob(launch)` → prochaine réplication ou `null` ; `verdict(launch)` → robots retenus ou motif (budget, capacité, plateau), points, pic (capacité maximale), ordre, équivalences à robots fixés et en capacité maximale ; `largePlan`, `saturation` (critère 7d) |

Modèle de cellules : sol `width × depth`, 4 voisins. Cases paires (x et z pairs) =
emplacements (baie de stationnement, station, accès de grimpe) ; lignes et colonnes
impaires = voies. **Travée = rayonnage | allée de grimpe | rayonnage** (x − 1, x, x + 1 ;
x pair), un bac par côté et par niveau (`Bin.side`), posable sur toute ligne. L’allée se
traverse au sol, même sous un robot qui grimpe (`onGround` dans `sim.ts`). Rayonnages :
voies en 2025+, bloqués en classique (dos à dos jointifs). AutoStore : piles sur toute
cellule. Modèles par technologie : `TEMPLATES` / `templateLayout` (`layout.ts`). Limite :
2 500 travées. Profils
(`layout.profile`) : `skypod` (défaut, `generation` 2025+ ou classic), `lifts`
(gaines, graphe multi-étages), `autostore` (grille au sommet, piles). Un seul moteur :
un profil = données + quelques branches explicites dans `layoutFloor`, `floorNeighbors`,
`sim.ts` et le rendu.

## L’interface (`web/src/*.tsx`)

- `main.tsx` : `App` tient la simulation active (`useRef`, hors état React pour ne pas
  re-rendre à chaque image), l’onglet (fragment d’URL `#concevoir|#simulation|#analyser`),
  la révision (clé qui remplace proprement toutes les instances 3D) et `apply()`.
  L’horloge `clock` (lecture, vitesse, accumulateur) est un objet module lu par `useFrame`.
  `Trail` : robot sélectionné, traînée des 240 dernières positions (anneau tampon, dégradé)
  et nœuds engagés restants `r.path[pathIndex..pathLength)`, dessinés sans test de profondeur.
  Hors de Simuler, le `Canvas` passe en `frameloop="never"` : la scène cachée ne se
  redessine plus pendant Concevoir et Analyser.
- `Editor.tsx` : brouillon local (`draft`, historique de 50), gestes pointeur (peinture
  interpolée, clic droit = gomme, clic maintenu, poignées) et clavier ; grille et équipements
  mémorisés (le survol ne les recrée pas) ; bornes de pose lues dans `rackBounds`, toute
  validation passe par `sim/layout.ts`.
  Choix de rangement illustrés par des schémas de principe statiques, sans calcul de
  placement dans React ; radios natives, descriptions et aide au réapprovisionnement.
  Carte « Demande » : écrit `draft.demand` au premier réglage (annulable), conservé par les
  modèles et « Générer le plan » (références ramenées au nombre de bacs) ; carte jamais
  touchée = plan sans `demand`.
  Ne connaît pas la scène ; rend la main par `onApply(layout, count)`.
- `Lab.tsx`, `Congestion.tsx` : lecture à 4 Hz du `State` ; historique borné ; lignes/h et
  en attente lus par `linesPerHour` / `pendingLines` du moteur, avant bacs/h.
- `Analysis.tsx` : toujours monté (un lancement continue hors de l’onglet). Deux onglets. Explorer :
  1 grille (8 modèles `TEMPLATES` en 48 × 32 + plans enregistrés), 2 « Ce qui varie » (un facteur
  parmi robots, commandes et les `Settings`, ses valeurs en pastilles, bloc seul teinté), 3 « Ce qui
  reste fixé » (tous les autres, robots compris : un nombre ou une plage ; valeurs proposées filtrées par `withTechnology` et
  `defaultMethod`) → `exploration` ou un seul `configure` si les robots varient. Comparer : 2 ou 3
  emplacements grille + réglages → `configure`, robots (plage) et commandes communs. Lancement :
  `prepareCandidates`, sonde, `largePlan`, boucle `nextJob` sur min(4, cœurs − 1) Workers, échéance,
  `verdict`. Résultat : robots fixés (`launch.fleet`) = barres par valeur avec moustaches d'IC et écart
  à la première valeur (`influence`) ; sinon courbes selon les robots (3 séries au plus, d'où 3 valeurs au plus avec une
  plage). La boucle de lancement est recopiée dans `experiment.mjs` (à factoriser si elle change encore). Trois mesures
  de `measures()`. Essai = brief, candidats, `Launch` (réplications réduites, lost/free gardés),
  verdict, date, `__COMMIT__`, protocole ; 10 derniers gardés, export CSV (`trialCsv`), « Importer » un rapport `experiment.mjs --out` (ou un essai), verdict recalculé.
- Styles : jetons (`--accent`, `--radius`, `--shadow`…) sur `:root` dans `index.html`,
  écrans dans `lab.css`. Couleurs de la scène : `PALETTE` dans `scene/assets.ts`.
  `colors.ts` définit viridis (temps perdu) et `POPULARITY` / `referenceColor` (rang de
  popularité des références, posé par instance au montage sur bacs et contenus, schémas et
  légende de l'éditeur) ; aucun import de three.js dans l'éditeur.
  `binParts` comporte trois pièces ; `articleParts` est instancié par référence, une
  instance par bac du groupe (trois objets de cette même référence dans sa géométrie).
  `Bin.article` vient du moteur, index et groupes mémorisés à l’initialisation. Le liseré
  du bac est teinté par référence. Corps et contenu partagent la même matrice animée.
  Deux pièces de `transferLiftParts` suivent le dessous de la caisse pendant son
  élévation. `binPosition` décrit la pose au poste et `stationStage` les trois étapes ;
  l’affichage les interpole, sans calculer les règles de service.
  Stations : socle commun `stationParts`, portique `receivingParts` pour la réception,
  poste `dispatchParts` pour la préparation, instanciés par type dans `Warehouse`.
  `Layout.stations` accepte `kind: inbound | outbound`, conservé en JSON et au
  redimensionnement ; absence de type = préparation (anciens plans compatibles).
  Le type choisit le modèle physique et le rôle en flux de caisses (`Layout.flow`).
  Les plans prêts activent ce flux dans Concevoir ; anciens plans sans `flow` en cycle
  fermé. `Bin.id` est un index stable de créneau ; `serial` identifie la caisse physique.
  Sortie → absent → nouvelle arrivée → prise → stockage : tableaux d'instances bornés,
  caisse absente masquée (articles inclus), interpolation interrompue à sa réapparition.
  `conveyorParts` fusionne trois géométries pour tous les ports, libérées au remplacement.
  Ports en bordure, orientation vers le bord le plus proche ; AutoStore au toit.

Le sol blanc de l’entrepôt suit exactement l’emprise simulée (largeur × profondeur).
La grille extérieure drei utilise `infiniteGrid` et `followCamera`, avec un fondu au loin.
Elle est légèrement plus basse que le sol opaque : la limite du rectangle blanc reste
visible et la grille ne traverse pas l’intérieur. Cadrage centré sur l’entrepôt, sans décor.

## Points d’extension (recettes)

- **Nouvelle mesure du plan** : l’ajouter à `layoutMetrics` (+ test), l’afficher dans la
  carte « Bilan du plan » de `Editor.tsx`. Si elle sert aux comparaisons, l’ajouter au
  calcul dans `sim/` (comme `measures`), au sélecteur `METRICS` d'`Analysis.tsx` et à `experiment-protocol` (définition, unité).
- **Nouvelle mesure de run** : compteur dans `State` incrémenté par `step()` (+ test
  d’invariant), lu par `Lab.tsx` (`metrics`) et, pour les campagnes, par
  `runReplication`/`analyzeFleet`.
- **Nouvel outil d’édition** : branche dans `editLayout` (validation incluse) puis bouton
  dans la barre d’outils de `Editor.tsx` ; peinture, ligne, zone et annulation suivent seules.
- **Nouveau modèle de plan** : entrée dans `TEMPLATES` et branche dans `templateLayout`
  (`layout.ts`), test de cycles dans `layout.test.ts` ; la carte apparaît seule.
- **Contrôles navigateur** : valeurs attendues via `web/check/plans.mjs` (`expected`,
  `usePlan`, `resetPlan`), calculées par le moteur.
- **Nouveau profil d’architecture** : valeur de `Layout['profile']`, règles dans
  `validateLayout`/`layoutFloor`/`floorNeighbors`/`sim.ts`, pastille dans `ARCHITECTURES`
  (`Editor.tsx`), géométrie dans `scene/assets.ts`, test de cycles dans `profiles.test.ts`,
  hypothèses dans `docs/PROFILES.md`.
- **Nouvelle méthode de pilotage** : `Control['method']` et branche dans `control.ts`,
  option dans `Controls` (`main.tsx`), `METHODS` (`Editor.tsx` et `Analysis.tsx`).
- **Nouvel onglet/écran** : entrée dans la liste des onglets de `App`, composant dédié ;
  le run se met en pause hors de Simuler (`navigate`).

## Couplages connus (dette assumée)

- `main.tsx` mélange coquille d’app, scène 3D et commandes (≈ 390 lignes) : à découper
  en `Scene.tsx` / `Controls.tsx` quand un deuxième écran 3D ou une nouvelle commande
  l’exigera.
- Libellés courts des méthodes/rangements dupliqués entre `Editor.tsx` et `Analysis.tsx`.
- `campaign.ts` garde `pareto`, `peak` et les bases capacité/Pareto, plus utilisés par
  l’interface depuis le banc d’essai (testés, conservés).
- La plupart des styles de base sont dans `index.html`.
- Les contrôles navigateur s’appuient sur les libellés accessibles et quelques attributs
  (`data-cell`, `data-preset`, `name`) : changer un libellé impose de mettre à jour
  `web/check/*.mjs`.

## Vérifier

`node check/frozen.mjs <dossier sim/> <journal.jsonl>` (reprise possible) (depuis `web/`, hors `npm run verify`) compte les
réplications figées des 8 modèles prêts × 4 pilotages × 3 flottes × 2 graines, pilotage du Lab
(`controlFor` du dossier mesuré, depuis le lot 8), un processus par réplication ; mesure avant/après des règles de sécurité (protocole dans `experiment-protocol`).
`node check/duration.mjs floor <journal.jsonl>` et `minimum <T> <journal.jsonl>` (même reprise, hors `npm run verify`)
mesurent lignes/h de 300 à 10 800 s et le minimum de réplications du Lab (8 modèles prêts à 60 %, protocole dans
`experiment-protocol`) ; sortie en échec si une réplication a échoué.
`node check/launch.mjs <journal.jsonl> [objectif] [budget_s]` (hors `npm run verify`) joue un lancement réel du Lab sous Node
(3 plans prêts, sonde comprise, 4 threads persistants comme les Workers, réplications en cours abandonnées à l'échéance,
résumé en dernière ligne du journal, sortie en échec si une réplication échoue).
`FINGERPRINT_METHODS=whole node check/fingerprint.mjs <dossier sim/ de référence>` compare pas à pas deux moteurs
(empreinte de l'état observable) ; `node check/speed.mjs [<dossier sim/>]` donne temps réel et lignes servies de 8 cas
lents, un à la fois (machine non chargée, un seul run).

`npm run benchmark -- --audit-only` écrit `check/mapf3d/audit.json` sans solveur ;
`--require-mobile` refuse un corpus sans paire officielle mobile après écriture du
rapport. Le benchmark sans option conserve les sondes dérivées dans un autre rapport,
`check/mapf3d/results.json` ; aucune réussite de l’audit ne valide le solveur.
`runRoundTrip` dans `check/mapf3d.mjs` orchestre les tâches de benchmark
départ–but–départ autour de `rollingWindow` inchangé ; les buts partagés sont libérés
individuellement et les robots terminés restent présents. Le contrôleur indépendant
relit les trajectoires exécutées ; le rapport garde tâches, visites/retours, états
finaux, limites, hash de trajectoire et empreintes des deux sources exécutées.
Cette orchestration de benchmark ne change pas les missions de l’application.

Correctif suivant (15 octobre) : `rollingWindow` guide les détours autour des robots
déjà à leur but par un guide spatial dirigé, dans le budget de recherche ; le guide
réutilise `windowSearch`, avec une visite par sommet et seul le but comme terminal.
Il ne garantit pas le détour minimal et ne remplace pas les réservations temporelles.
Le guide est essayé seulement après la recherche initiale, si son dernier sommet
ne dispose plus de voisin plus proche hors de ces obstacles ; il utilise au plus
la moitié du budget restant et le préfixe sûr initial reste disponible en repli.
`control.ts/windowPath` exclut de même les robots au but
sans trajet engagé de sa distance pondérée RHCR. Les réservations restent
la source de sécurité ; les trajets engagés et durées verticales sont conservés.
Ce mécanisme ne résout pas les dépendances entre retours futurs.

`npm test` (Node, `sim/` et préférences) → `npm run build` → `npm run check`
(Playwright : parcours, erreurs console, cadence, captures dans `web/check/`) ;
`npm run verify` enchaîne tout. Règles détaillées : `docs/VERIFICATION.md`.
