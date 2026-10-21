# Vérification des implémentations

Chaque modification est testée avant d'être déclarée terminée. Depuis `web/` :

Grille infinie (18 octobre, remplace le décor annulé) : `check/theme.mjs`, inclus dans
`npm run check`, vérifie les uniformes `infiniteGrid` et `followCamera` du composant
drei et l’absence du décor, puis le sol blanc aux dimensions du plan, opaque et
au-dessus de la grille extérieure. Captures habituelles `scene-20.png` et `mobile.png`.

Lot de détour des 15–17 octobre 2026 : quatre tests ajoutés dans `sim/rhcr.test.ts`.
Commande ciblée : `rtk proxy node --test --test-name-pattern "détour|trajet engagé" src/sim/rhcr.test.ts`.
Elle vérifie le détour complet de 11 pas autour d'un robot au but (graphes dirigé
et non dirigé), impossibilité/but occupé, budget insuffisant, préfixe sûr conservé,
long corridor et branches isolée/entrante sans rapport. L'entrepôt est avancé par
`step` jusqu'à l'arrivée, au sol puis par deux ascenseurs : déterminisme,
occupations/réservations, durées verticales et ressources contrôlés à chaque pas.
Un trajet engagé quittant sa position égale à son but reste traversable après
libération ; le blocage ne s'applique qu'aux robots sans trajet engagé.
Ces tests ciblés passent, suivis du benchmark complet puis de `npm run verify`,
sans chevauchement. Les résultats du benchmark et leurs limites sont dans
`VALIDATION.md` ; recalcul de la comparaison depuis la racine :
`rtk proxy node docs/bmad/comparer-detours-mapf.mjs`.
Vérification finale réussie le 17 octobre : 120/120 tests, build et contrôle
navigateur, zéro erreur console ; régressions Edge 155 et Firefox 157, captures
courantes ordinateur/mobile (dont RHCR) inspectées. Rapports :
`web/check/results.json`, `web/check/mapf3d/results.json` et
`docs/bmad/comparaison-detours-mapf.json`. Les temps du benchmark suspendu ne sont
pas retenus pour une conclusion matérielle ; limites et cadences dans VALIDATION.

Lot CAP-2 (aller-retour MAPF) : huit tests ajoutés à `check/mapf3d.test.mjs`
exercent visite puis retour, libération d’un but partagé sans disparition, tâches
dégénérées à t = 0, limite nulle/exacte, graphe orienté sans retour, but inaccessible,
budget épuisé, déterminisme et entrées invalides. Le contrôle indépendant est aussi
testé sur collisions de sommets, échanges d’arêtes, sauts et trajectoires invalides.
Les fixtures CLI contrôlent les empreintes de code et l’absence de révision Git
dans leur dossier isolé. Les sondes dérivées restent sans verdict scientifique acquis.
Construction du rapport testée sur IDs non contigus et ordre de sommets non numérique,
groupes 1/2/8 et groupe final incomplet ; JSON relu puis trajectoire rejouée pour
comparer SHA-256, visites et retours. Entiers non sûrs et tableaux troués refusés.

Régression historique des 18 sondes aller simples du lot CAP-2 au commit b42f62a,
depuis la racine après le benchmark de cette version
(les temps réels sont volontairement exclus) :

```powershell
@'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const before = JSON.parse(execFileSync('git', ['show', 'ab2b29fb99063a662dd5eabdce36a42f4c58d810:web/check/mapf3d/results.json']).toString())
const after = JSON.parse(readFileSync('web/check/mapf3d/results.json', 'utf8'))
const fields = ['map', 'seed', 'fleet', 'ticks', 'reached', 'moved', 'firstArrival', 'operations', 'exhausted']
const stable = (rows) => rows.map((r) => fields.map((key) => r[key]))
assert.equal(after.results.length, 18)
assert.equal(after.roundTrips.length, 54)
assert.deepEqual(stable(after.results), stable(before.results))
console.log('18 sondes deterministes identiques ; 54 sondes aller-retour presentes')
'@ | rtk proxy node --input-type=module
```

Contrôle exécuté avec succès ; les compteurs par tâche et les empreintes des sources
du rapport ont également été contrôlés. Les sondes aller-retour ne terminent aucune
flotte complète dans les 160 pas de cette première série ; ce n’est pas une preuve
de blocage définitif. Résultats et conventions dans `VALIDATION.md`.
Vérification complète finale réussie : 116/116 tests, build, check et régressions
Edge 155/Firefox 157, 0 erreur console. Captures du build courant sur ordinateur/mobile
inspectées ; aucun benchmark lancé en parallèle de cette suite.

Premier lot étape 9 (audit MAPF) : `check/mapf3d.test.mjs`, inclus dans `npm test`,
couvre graphes orientés/IDs non contigus, BOM/CRLF/espaces, champs absents, colonnes,
entiers, scénarios invalides, doublons d’agents/départs, buts partagés, comptage
numérique des paires et corpus incomplets. Rapport conservé avant refus mobile et
erreur d’écriture couverts sans archives. `npm run benchmark -- --audit-only` réussit
sur le lot local ; avec `--require-mobile`, code 1 attendu (zéro paire mobile), audit
conservé. Benchmark complet : 18 sondes dérivées sans conflit détecté, arrivées
identiques au lot historique ; solveur toujours non validé.
Validation finale de ce lot : huit nouveaux tests, **108/108 tests** au total,
`npm run verify` complet réussi, 0 erreur console ; Edge 155 et Firefox 157,
captures finales ordinateur/mobile inspectées. Benchmark final exécuté avant la
suite complète, sans autre commande de test/mesure de cette session en parallèle.

Correction du banc du 15 octobre (banc, `study.test.ts` et `check/bench.mjs` retirés le 19 octobre, remplacés par l'écran du Lab ci-dessous) : `study.test.ts` couvrait durée complète avec vidange
puis arrêt, débit nul, absence de trajet libre, IC, déterminisme de l'analyse,
compatibilité du mode après chauffe, séries invalides et durée non multiple de 10 s.
Un effet partiellement mesuré restait sans écart ni mention net. `check/bench.mjs`
exécutait et recalculait les exports des deux modes, vérifie les diagnostics et le maintien
du libellé du protocole réellement calculé lorsque l'utilisateur change le prochain
mode ; parcours annulation/erreur/onglets/clavier et captures ordinateur/mobile.
Validation finale : npm run verify complet réussi, 100/100 tests, build, check et Edge/Firefox, 0 erreur console. Captures du résumé et du tableau début/fin sur ordinateur/mobile inspectées ; chiffres et limites consignés dans JOURNAL.md. Solveur toujours non validé.

Diagnostic Node du 15 octobre (un lot, R = 2, graine de campagne 1, IC 95 % Student) :
`templateLayout('skypod-dense', 40, 22, 4, 8)` avec `flow: 'through'`, 52 robots,
10 800 s, pilotages de `DEFAULT_CONTROL` sauf la méthode. Même taille/capacité que
la capture utilisateur, sans prétendre reproduire ses paramètres non fournis.

| Pilotage | Durée complète (bacs/h) | Après chauffe MSER (bacs/h) | Sans sortie sur la seconde moitié |
|---|---:|---:|---:|
| Entier | 523 ± 127 | 525 ± 123 | 0 / 2 |
| Fenêtre | 592 ± 108 | 210 ± 408 | 0 / 2 |
| RHCR | 569 ± 13 | 215 ± 178 | 0 / 2 |
| Cession | 463 ± 1 218 | 100 ± 1 274 | 1 / 2 |

Les deux modes répondent à des questions différentes ; le débit sur durée complète
ne remplace pas une estimation de long terme. Détection MSER acceptée ne prouve pas
la stationnarité ni le progrès du solveur : une réplication Cession cesse ici de
produire des sorties sur la seconde moitié. Pas d'attribution à un blocage précis
sans inspection de l'état ; réapprovisionnement synthétique et solveur non validé.

Curseur de flotte : `check/articles.mjs` contrôle Home/End et flèches, clic souris,
nombre affiché synchronisé, absence de l'ancien champ, borne supérieure et réduction
automatique lors d'un changement de plan ; captures `fleet-slider-desktop.png` /
`fleet-slider-mobile.png`. Curseur borné à la capacité du plan, 300 robots au plus ;
modifier le brouillon ne lance pas la simulation. Les anciens scénarios de saisie de
301 robots passent désormais par un remplissage invalide pour contrôler le refus
d'application sans modification du run ni de la sauvegarde ; flottes invalides toujours
couvertes par les tests du moteur et de persistance.
Vérification de la carte compacte du 14 octobre : npm run verify complet réussi
(99/99 tests, build, check et Edge/Firefox), 0 erreur console ; captures
ordinateur/mobile du build final inspectées. Parcours profils et champs génériques
adaptés au curseur après un premier arrêt sur l'ancien name=robots.

Configuration du rangement (13 octobre) : `check/articles.mjs` contrôle les quatre
radios du groupe Rangement, l'absence de l'ancien libellé, la sélection par flèche au
clavier et l'aide dépliable pour les nouvelles caisses. Application, sauvegarde et
concordance des articles/rendu restent contrôlées. Captures `storage-desktop.png` et
`storage-mobile.png` pour les schémas et descriptions. Aucun changement du moteur :
le flux conserve les références et créneaux existants, AutoStore réinsère au sommet.
Vérification complète réussie : 99/99 tests, build, check et régressions Edge/Firefox,
0 erreur console. Parcours articles relancé avec capture ordinateur à 1280 × 1200,
capturant l'aide ouverte sans découpe du conteneur ; ordinateur/mobile inspectés.
Affinement couleur : même palette partagée entre schémas/légende et scène,
contrôle des quatre couleurs présentes et de la correspondance des pastilles.
Symboles distincts pour les références, lettres de classe conservées pour ABC.
Vérification couleur complète réussie : 99/99 tests, build et check, 0 erreur console ;
captures ordinateur/mobile inspectées sur le build courant.
Affinement suivant : lettres A/B/C/D sur chaque bac coloré et sa légende, A supposé
le plus vendu. Choix « Par popularité » ; `check/articles.mjs` vérifie la légende
A/B/C/D et les rangées D/C/B/A vers la sortie, avec la mention de l'ordre supposé.
La valeur sauvegardée `abc` et l'ordre de placement moteur restent compatibles.
Vérification lettres réussie : 99/99 tests, build et check complet, 0 erreur console.
Capture ordinateur complète refaite à 1280 × 1600 avec assertion A/B/C/D sur le build ;
captures ordinateur/mobile inspectées.

Dessin direct du 13 octobre : `check/brush.mjs` vérifie l’absence du sélecteur
Point/Ligne/Zone, le clic simple, le trait rapide de 11 travées sans trou et son
annulation unique, le clic droit sur un rayonnage, l’effacement continu de 16
travées et son annulation sans changer d’outil. Captures `brush-desktop.png` et
`brush-mobile.png` inspectées ; aucun choix de pinceau de remplacement.

Flux de caisses du 13 octobre : `flow.test.ts` couvre huit modèles avec au moins
une entrée/sortie, import/validation (anciens ports sans type et entrée invalide),
disparition exacte à la fin du convoyeur, nouvelle identité et port indisponible
jusqu'à la prise. Quatre architectures, 10 000 pas chacune : conservation des caisses,
identités/références, occupation, continuité des poses, expéditions/réceptions,
déterminisme et reprise JSON. `check/flow.mjs` applique les huit modèles par l'UI,
vérifie les trois meshes convoyeur, pause, caisse invisible après sortie, nouvelle
caisse à l'entrée puis rangement, sauvegarde et captures ordinateur/mobile.
Les contrôles historiques du générateur régulier désactivent explicitement le flux
lorsqu'ils exercent les anciens plans à une station. Durées non calibrées et
réapprovisionnement synthétique ; commandes et quantités non couvertes à ce stade.
Dernier `npm run verify` complet réussi : 99/99 tests, build, parcours navigateur
et régressions Edge/Firefox ; 0 erreur console. Captures `flow-overview.png`,
`flow-outgoing.png`, `flow-incoming.png`, `flow-mobile.png` inspectées ; ressources
stables à 35 géométries/9 textures dans le scénario de stations mixtes après trois
remplacements. Iris Xe, 1280×800, 1×, 5 s, un seul run : démonstration 20/100/300 robots
60,0/60,0/56,4 images/s ; dense/équilibré en flux 29,5/14,8 images/s. Les grands plans
restent coûteux ; fenêtres mobiles simulées, aucun appareil physique ni calibration.

Articles et transferts du 13 octobre : 93/93 tests et build réussis via `npm run verify` ;
après correction d’un nom de mesh entrant en collision avec le contrôle des équipements,
build et `npm run check` complet réussis, 0 erreur console. `articles.test.ts` couvre
stock par référence identique entre méthodes, graine séparée, regroupement/ABC,
stock rare, quatre architectures, conservation/reprise, trajectoire et durée de service.
`check/articles.mjs` exerce les trois rangements, la sauvegarde, le contenu des instances
conforme au moteur, trois étapes de transfert avec plateau au contact, pause et mobile.
Captures `articles-*.png` et `station-transfer-{3,8,13}.png` inspectées. Remplacements
stables à 32 géométries/9 textures sur le scénario mixte. Dernier passage Iris Xe,
1280×800, 1×, 5 s, un seul run : 20/100/300 robots à 58,4/60,0/58,2 images/s,
p95 16,8/16,7/16,8 ms ; dense/équilibré à 33,8/18,7 images/s. Catalogue et ABC
illustratifs, quantités et demande non modélisées ; service passé de 0,8 à 1,6 s,
résultats de débit antérieurs non directement comparables.

Stations physiques du 13 octobre : 90/90 tests et build réussis via `npm run verify`.
Après correction de deux contrôles navigateur, `npm run check` complet réussi, 0 erreur
console. `layout.test.ts` couvre les types, JSON, redimensionnement et ancien format.
`check/stations.mjs` couvre pose des deux types, annulation, clavier, sauvegarde et
rechargement, matrices conformes, emprise d’une cellule, passage du robot avec bac,
trois remplacements sans accumulation (27 géométries/9 textures sur le scénario mixte).
Captures `station-receiving.png`, `station-dispatch.png`, leurs versions mobiles et
`stations-editor-mobile.png` inspectées. Cadences du dernier passage : 20/100/300
robots à 58,2/60,0/44,1 images/s, p95 16,8/16,7/33,4 ms ; plans dense/équilibré
22,8/13,2 images/s (Iris Xe, 1280×800, 1×, 5 s, un seul run). Les grands plans ne
garantissent pas 60 images/s ; les variations entre passages ne sont pas attribuées
aux modèles physiques. Les flux entrants/sortants d’articles restent non implémentés.

Ajout visuel du 13 octobre : 89/89 tests, build et `npm run check` réussis, garde-fous
du dépôt et `git diff --check` réussis. Contenu des bacs : quatre pièces instanciées,
couleurs par sommet, objets contenus dans le volume intérieur, matrices identiques
au bac en mouvement et en pause (`assertRenderedPlan`, `check.mjs`). Captures
`bin-detail.png`, `bin-contents.png`, `scene-20.png` et `mobile.png` inspectées.
0 erreur console. 20/100/300 robots : 59,6/51,0/26,9 images/s, p95 16,8/33,4/66,6 ms
(1280×800, Iris Xe, 1×, 5 s, un seul run). Tests Node et sonde ciblée exécutés en
parallèle au début de la vérification navigateur : ces cadences ne permettent pas
d’attribuer un écart au contenu ajouté. Le catalogue et les commandes proposés dans
`STORAGE.md` ne sont pas implémentés et ne sont donc pas validés par ces contrôles.

```powershell
rtk npm run verify
```

Cette commande exécute les tests Node, construit le code courant puis ouvre ce build
dans les navigateurs. Un échec arrête la commande ; les résultats JSON ne sont remplacés
qu'après la réussite de tous les contrôles. Le serveur de test et les profils de navigateur
sont isolés de l'app et des données de l'utilisateur.

## Correspondance entre comportements et contrôles

Laboratoire interactif (11 octobre) : `sim/lab.test.ts` contrôle les frontières exactes
des durées de cycle, deux cycles dans les trois profils, déterminisme et reprise JSON.
`check/lab.mjs` exerce l’atelier initial sans pas simulé, configuration/fermeture/focus,
lancement explicite, vraie projection et clic sur une instance 3D, sélection par
identifiant, position conforme au moteur, quatre courbes dont la moyenne de cycles,
absence de données avant un cycle, pause, remise à zéro sans panneau résiduel,
tous les instruments désactivés, onglets au clavier, accès direct Analyser,
captures ordinateur et fenêtre mobile. Cadence relevée avec quatre courbes actives,
20 robots, vitesse 1× pendant 2 s (un seul run, pas un benchmark industriel).
Captures : `lab-workshop.png`, `lab-robot.png`, `lab-live.png`,
`lab-mobile-workshop.png`, `lab-mobile-robot.png`, `lab-mobile-live.png`.

Dernier passage : `npm run verify` réussi le 11 octobre 2026 (Claude, 21:51 UTC), 82 tests ;
avant : 81 tests, build et
contrôles navigateur du laboratoire interactif et des fonctionnalités existantes,
zéro erreur console (`check/results.json` : 2026-10-11T20:54:08.206Z).
Captures finales ordinateur/mobile de l’atelier, du robot, des courbes et de la
congestion inspectées, ainsi que le configurateur mobile. Quatre courbes actives,
20 robots, 1280×800, 1×, 2 s : 60,1 images/s, p95 16,7/max 16,8 ms, un seul run.
Les nouveaux parcours sont contrôlés dans Chromium ; les régressions Edge/Firefox
passent. Le plan par allées à 154 travées/72 robots atteint 60,0 images/s, p95
16,7/max 16,8 ms (Iris Xe/ANGLE D3D11, 1280×800, graine 1, vitesse 1×, 5 s, un seul run).
Les recettes du motif restent des réglages du brouillon, le plan appliqué est sauvegardé.

Refonte de Concevoir et travée à 2 cellules (11 octobre, Claude) : `check/pattern.mjs`
retiré avec le compositeur de motif. Les parcours éditeur de `check.mjs`, `classic.mjs`,
`profiles.mjs`, `remaining.mjs` et `lab.mjs` passent par l’écran : presets `data-preset`,
pose par clic sur `[data-cell="x,z"]`, dimensions sur la matrice (champ, −/+, aria-invalid
hors bornes), architecture en pastilles radio (flèches au clavier), Gomme, abandon du
brouillon en quittant l’onglet, application → Simuler en pause à t = 0, curseur clavier
borné lu dans l’`aria-label` du plan. `layout.test.ts` couvre `resizeLayout` (stations du
bord suivies, stockage hors sol retiré, retour exact au plan de départ, tailles refusées)
et les travées adjacentes. `check.mjs` tire la poignée de largeur, peint une rangée de
10 travées puis vérifie qu’une seule annulation retire tout le geste (régression du
historique capturé trop tard, corrigé pendant la refonte).

Étape 9 : `rhcr.test.ts` exerce la fenêtre w/période h, la suppression de la queue,
les échanges d’arêtes, le repli sûr, les erreurs, le déterminisme/reprise JSON,
les cycles sur trois profils, les budgets et les transitions d’ascenseur indivisibles.
`check/rhcr.mjs` exerce le sélecteur du run, pause/mouvement, comparaison Worker/Node,
export, clavier/focus et mobile. Captures `rhcr-live.png`, `rhcr-settings.png`,
`rhcr-mobile.png`.

`npm run benchmark` audit/import des archives officielles, 15 graphes, 150 CSV,
trajets non nuls à un robot, 18 sondes multi-robots et contrôle indépendant des
conflits. Données brutes dans `check/mapf3d/results.json`. Ce benchmark scientifique
partiel reste séparé de la suite navigateur ; anomalie des scénarios et limites
de progression explicitées dans `docs/VALIDATION.md`.

| Comportement implémenté | Contrôle reproductible |
|---|---|
| Déplacement, réservations, grimpe, transfert et retour | `sim.test.ts`, `layout.test.ts`, `invariants.test.ts` : cellules et colonnes exclusives, trajets adjacents, bacs identifiés, continuité, cycles complets |
| Graines et reprise | Déterminisme pas à pas, graines aux bornes, reprise JSON dans les 16 phases, ordre des équipements ; rechargement du plan avec graine 4294967295 dans Edge/Firefox |
| Validation des configurations | Plans, coordonnées, capacité, graines, version JSON ; champs vides, hors limites et fractionnaires dans l'éditeur |
| Persistance locale | `preferences.test.ts` : lecture/écriture, copies indépendantes, données invalides, lecture refusée, quota dépassé, conservation des données précédentes |
| Brouillon et annulation | Placement/effacement avec assertions après chaque action, 55 modifications puis exactement 50 annulations, fermeture sans application |
| Protections de l'éditeur | Dernier rack/station non effaçable, remplissage invalide refusé sans modifier run/sauvegarde, flotte bornée et ajustée à la capacité du plan, champs d'implantation non générés refusés |
| Commandes et focus | Vitesses 1×/2×/5×/10× contrôlées par le compteur de pas, pause immobile, application pendant la lecture, clavier, Espace et Échap, restauration du focus |
| Rendu et ressources | Instances aux positions du plan, pièces synchronisées, matrices finies, contact bac/support, station hors des roues, absence de racks résiduels et de croissance géométries/textures GPU |
| Caméra | Rotation par glisser, zoom à la molette et redimensionnement sans avancer le moteur en pause |
| Toucher et formats d'écran | Contexte Chromium tactile, placement/application/rechargement en 360×640, 844×390 et 768×1024, panneau dans l'écran |
| Grandes configurations | Compact : 220 robots/320 bacs ; étendu : 300/720 ; maximal : 80×64, 12 rangées, 8 niveaux, 300 robots/1920 bacs ; mouvements actifs et cadence réellement mesurée |
| Navigateurs et chargement | Chromium, Edge et Firefox ; cycle, pause, stockage et rechargement ; erreurs console et ressource favicon servie par le build |

Les tests unitaires sont dans `web/src/`. Les scénarios navigateur sont dans
`web/check/check.mjs` et `web/check/remaining.mjs`. Les résultats sont dans
`web/check/results.json` et les captures dans `web/check/` ; ils doivent être inspectés.

## Préparer les navigateurs

Les contrôles supplémentaires utilisent Edge installé sur Windows et le Firefox
fourni par la dépendance Playwright existante. Installation de son binaire de test :

```powershell
rtk proxy node node_modules/playwright/cli.js install firefox
```

Cela n'ajoute pas de dépendance npm au projet. Les versions effectivement testées sont
écrites dans les résultats. La suite échoue si un navigateur requis ne peut pas démarrer.

## Temps perdu (étape 4)

| Comportement | Contrôle |
|---|---|
| Temps perdu = durée réelle − durée libre, attente sur place | `congestion.test.ts`, robot seul bloqué 40 pas vs jumeau libre |
| Idem avec repli par la baie (détour + attente) | `congestion.test.ts`, répartition colonne/baie |
| Cumul par case = total, valeurs ≥ 0, rien en hauteur, 0 pour un robot seul | `congestion.test.ts`, 1 et 300 robots, 4000 pas |
| Déterminisme et reprise JSON avec les nouveaux champs | tests existants (`deepEqual` sur l'état complet) |
| Texture 3D et coupe 2D identiques au moteur, case max en jaune viridis | `check.mjs`, 100 robots en pause |
| Maximum et lecture au survol égaux au moteur | `check.mjs` |
| Coupe par niveau au clavier, plan 3D à la bonne hauteur | `check.mjs`, niveau 2 |
| Mentions « un seul run », « solveur non validé », « chauffe incluse » | `check.mjs` |
| Rien ne change en pause | `check.mjs` |
| Panneau replié par défaut sur téléphone, déplié dans l'écran sans chevaucher les commandes | `check.mjs`, 390×844 |
| Régression : le choix de flotte au clavier ne déplace plus le focus ni n'ouvre l'éditeur | `check.mjs` |

## Campagne de mesure (étape 6)

| Comportement | Contrôle |
|---|---|
| Graines de réplication déterministes, distinctes, 32 bits | `campaign.test.ts` |
| MSER-5 : transitoire écarté, stationnaire intact, dérive non détectée | `campaign.test.ts` |
| Régression : pas de troncature en fin de série sur deux lots égaux | `campaign.test.ts` |
| IC 95 % Student (R = 2 et 5, valeurs calculées à la main) | `campaign.test.ts` |
| Réplication déterministe et identique au moteur pas à pas | `campaign.test.ts` |
| Chauffe commune, débit et ratio après chauffe | `campaign.test.ts`, séries synthétiques |
| Paramètres refusés (flottes vides/en double/hors capacité, R, durée, graine) | `campaign.test.ts`, `check.mjs` |
| Annulation sans résultat partiel | `check.mjs` |
| Scène fluide pendant un calcul qui avance réellement | `check.mjs` (p95 et progression mesurées) |
| Export : graines, commit, mentions ; Worker et Node identiques ; résultats recalculés | `check.mjs` |
| Tableau = export, focus rendu à « Mesurer », pas de débordement mobile | `check.mjs` |

## Comparaison de configurations (étape 7a)

| Comportement | Contrôle |
|---|---|
| 1 à 3 configurations, noms uniques, base absente pour une seule | `campaign.test.ts`, `check.mjs` |
| Base obligatoire dès deux configurations ; capacité/emprise vérifiées sur les plans | `campaign.test.ts`, `check.mjs` (messages avec les valeurs) |
| Flotte hors capacité d'une configuration : refus nommant la configuration | `campaign.test.ts` |
| Front de Pareto, débit maximal mesuré | `campaign.test.ts`, recalcul de l'export dans `check.mjs` |
| Plans nommés : aller-retour, entrées invalides ignorées, stockage refusé sans écrasement | `preferences.test.ts` |
| Nom en double refusé, 4e configuration désactivée, suppression avec focus conservé | `check.mjs` |
| Export multi-configuration recalculable, mêmes graines pour toutes | `check.mjs` |
| Trois séries distinguables (couleur validée + forme), légende | `check.mjs`, captures inspectées |

## Plans par allées (étape 7b)

| Comportement | Contrôle |
|---|---|
| Rangées serrées dans un bloc, allées entre blocs, transversales, allée devant les stations, stations sur 1 ou 2 côtés | `aisles.test.ts` (positions attendues) |
| Emplacements, emprise, sol libre, flotte possible ; plus d'allées = moins d'emplacements | `aisles.test.ts` |
| Réglages refusés (bloc, allée, transversale, front, côtés, stations, plus de 512 travées) | `aisles.test.ts`, `check.mjs` |
| Chaque colonne et station joignable, chaque robot finit un cycle (3 plans dont le plus dense) | `aisles.test.ts` |
| Génération dans l'éditeur, mesures affichées, enregistrement (nom en double refusé) | `check.mjs` |
| Plan dense appliqué : instances conformes, flotte limitée aux baies, cadence mesurée | `check.mjs` |
| Comparaison de deux plans générés à emprise égale, export recalculé | `check.mjs` |

## Génération classique (étape 7c)

| Comportement | Contrôle |
|---|---|
| Cinq cases bloquées par travée, accès de grimpe depuis l'allée, passages 2025+ conservés | `classic.test.ts` |
| Anciennes sauvegardes compatibles, génération conservée en JSON, génération inconnue refusée | `classic.test.ts`, `classic.mjs` (rechargement) |
| Plans réguliers/par allées, transversales, stations sur deux côtés, erreurs de placement/flotte récupérables | `classic.test.ts`, `classic.mjs` |
| Dimensions hors limites refusées avant les boucles de génération, sans gel de l'interface | `classic.test.ts` (deux générations), `classic.mjs` |
| Deux cycles par robot, occupations/réservations, continuité et bacs : classique dense 72 robots, transversales, stockage rare à huit niveaux | `invariants.test.ts` |
| Déterminisme, graines différentes, reprise JSON et réplication conforme au moteur | `classic.test.ts` |
| Choix au clavier, annulation, sauvegarde nommée, mobile, emprise 3D conforme au moteur et sans résidu au retour 2025+, ressources GPU stables entre générations | `classic.mjs`, captures classic inspectées |
| Comparaison classique/2025+ à capacité égale, export avec génération, Worker identique au moteur Node et résultats recalculés | `classic.mjs` |

## Interface claire (demande du 11 octobre 2026)

| Comportement | Contrôle |
|---|---|
| Fond Three.js et sol clairs, fond neutre de coupe clair, commandes regroupées | `theme.mjs` sur le build courant |
| Contraste texte normal et erreurs ≥ 4,5:1 ; boutons actifs et lettres des plans ≥ 4,5:1 ; commandes et séries ≥ 3:1 | `theme.mjs` |
| Éditeur, campagne et scènes 2025+/classique lisibles sur fond clair | captures ordinateur et mobile réellement inspectées |
| Focus, clavier, hover, erreurs récupérables, scènes actives/pause, mobile et remplacement des ressources | parcours existants de `check.mjs`, `classic.mjs` et `remaining.mjs` |

## Analyser — écran du Lab (lot 6, 19 octobre 2026 ; remplace le banc d'essai du 14 octobre)

| Comportement | Contrôle |
|---|---|
| Bacs/h en durée complète depuis la série `served` (Détails seulement) | `convergence.test.ts` |
| Cahiers : aller-retour à l'identique, entrées invalides ignorées et signalées, écriture refusée | `preferences.test.ts` |
| Essais : aller-retour, parties discordantes (rangs, configuration, pilotage) rejetées, verdict recalculé au chargement, quota dépassé signalé | `preferences.test.ts` |
| Champs invalides refusés avec le message de `sim/` (nom, candidats, références, objectif, robots au-delà de la capacité, tous éliminés avec motif) | `analyser.mjs` |
| Lancement court réel : phrase et courbes conformes à `verdict(export)`, réplications rejouées identiques sous Node ; robots fixés (« fait m ± h », équivalences, « incertain ») ; échéance du budget atteinte, export recalculable | `analyser.mjs` |
| Annulation et erreur de Worker sans essai ni Worker résiduel ; lancement poursuivi en changeant d'onglet ; interface fluide pendant le calcul | `analyser.mjs` |
| Rechargement : cahier et essai identiques, autre version du code « à refaire », entrée illisible signalée ; suppression confirmée | `analyser.mjs` |
| Clavier jusqu'à Lancer et Détails, aucune animation sous `prefers-reduced-motion`, mobile sans débordement | `analyser.mjs`, captures `analyser-*.png` inspectées |
| Capacité maximale par défaut, variantes d'un plan (refus 1 valeur, 9 niveaux), phrase conforme à `verdict(export)`, aucun plan ajouté dans Concevoir | `analyser.mjs`, captures `analyser-max.png`, `analyser-variants*.png` ; plateau en 10 min sur trois plans 48 × 32 : `node check/launch.mjs <journal> max 600` |

Les anciens écrans Campagne/Exploration et leurs contrôles (`exploration.mjs`, `control.mjs`,
parties campagne de `check.mjs`, `classic.mjs`, `profiles.mjs`, `rhcr.mjs`) sont retirés
avec eux ; le tableau ci-dessous décrit l'étape 7d telle qu'elle a été vérifiée alors.

## Exploration densité/débit (étape 7d, écran retiré le 14 octobre)

| Comportement | Contrôle |
|---|---|
| Famille à emprise égale dans les deux générations, capacité variable, plans identiques dédoublonnés | `exploration.test.ts` |
| Base explicite, 15 combinaisons maximum, listes/paramètres/flottes invalides refusés sans troncature | `exploration.test.ts`, `exploration.mjs` |
| Seuil de plateau : 95 % du maximum, deux flottes suivantes, chauffe détectée partout, zéro/absence/décroissance refusés | `exploration.test.ts` sur séries synthétiques |
| Résultats indépendants de l'ordre de fin, réplications incomplètes/en double refusées | `exploration.test.ts` |
| Deux Workers réellement actifs, calcul qui progresse, annulation/erreur récupérable/fermeture sans Worker résiduel ni export partiel | `exploration.mjs` |
| Export recalculé, plans complets, base/graines/chauffe/IC, front et seuil ; chaque réplication identique au moteur Node | `exploration.mjs` |
| Focus conservé au lancement, Échap pendant le calcul, retour aux campagnes, scène conservée, écran mobile sans débordement | `exploration.mjs`, captures ordinateur/mobile inspectées |

## Méthodes de pilotage (étape 7e)

| Comportement | Contrôle |
|---|---|
| Pilotage du sol séparé, méthode actuelle conservée, paramètres invalides refusés | `control.test.ts`, identité des séries avec/sans sélection explicite |
| Fenêtre renouvelée, cycles, continuité, colonnes, bacs et réservations | `control.test.ts`, deux cycles par robot dans les deux générations, 300 robots, horizons 2/32 |
| Déterminisme et reprise JSON pendant les phases observées | `control.test.ts`, états complets identiques pas à pas |
| Budget en opérations, épuisement sans réservation résiduelle, attente comptée | `control.test.ts` |
| Traversée d'une source libérée dans le futur, attente temporelle, pas de collision | `control.test.ts`, couloir à deux robots et stress de flotte |
| Régression : attendre sur une colonne conserve son verrou, sans double compte du temps perdu | `control.test.ts` |
| Planification périodique (19 octobre) : recherches seulement aux pas de période, attente hors du but comptée en temps perdu, aucun conflit sur les 8 modèles × fenêtre/RHCR/cession | `control.test.ts`, `invariants.test.ts` |
| Trajet entier inchangé pas à pas après la planification périodique | `FINGERPRINT_METHODS=whole node check/fingerprint.mjs <sim/ du commit d2a60e9>` (hors `npm test`) |
| Temps réel de 8 cas lents | `node check/speed.mjs`, un seul run par cas, machine non chargée |
| Même plan et base explicite, paramètres vides/invalides, deux plans refusés | `control.mjs` |
| Worker, annulation après progression, erreur récupérable, focus et fermeture pendant le calcul | `control.mjs` |
| Export avec paramètres, séries, opérations et durées ; Worker identique à Node, résultats recalculés | `control.mjs`, huit réplications, deux méthodes et flottes 2/4 |
| Tableau conforme à l'export, aucun changement du plan affiché, mobile sans débordement | `control.mjs`, captures control/settings sur ordinateur et mobile |

## Étape 8 — profils Ascenseurs et AutoStore

Contrôles ajoutés dans `web/src/sim/profiles.test.ts` et `web/check/profiles.mjs` :

- Plans valides/invalides, copie et JSON, gaines chevauchées, durée et horizon refusés,
  placement/effacement/annulation et sauvegarde du profil.
- Deux cycles par robot avec trajet entier et fenêtre ; unicité des cellules d’étage,
  exclusivité des gaines, conservation des bacs et des piles, reprise déterministe,
  positions continues, cohérence du temps perdu. Accès à deux bacs d’une même
  colonne sur des étages différents. Creusage de sept bacs au-dessus d’une cible,
  restauration de l’ordre, réservations multiples sans animation des autres bacs,
  remplissages 1/33/99 %, gaine unique lente et huit niveaux.
- Sécurité, conservation et budget à 300 robots pendant 5 000 pas dans chaque profil.
  Ces contrôles ne prétendent pas garantir le progrès ou la performance à cette échelle.
- Navigateur : deux cycles de quatre robots, comparaison des matrices affichées aux
  positions du moteur, grilles/étages et coupe au sommet, dégagement vertical des
  bacs, remplacements répétés avec ressources stables, sauvegarde/rechargement,
  erreurs récupérables, ordinateur/mobile et comparaison/export de trois profils.
  Six réplications Worker recalculées dans Node avec le même protocole et la base
  capacité égale explicitement choisie.

Résultats définitifs et commandes : entrée datée de l’étape 8 dans `docs/JOURNAL.md`.
Captures : `lifts*.png`, `autostore*.png`, `profiles-compare*.png` dans `web/check/`.
Hypothèses et limites : `docs/PROFILES.md`. Validation MAPF/RHCR : étape 9.

## Limites à conserver dans les rapports

Le contexte tactile et les tailles de fenêtre simulent des appareils : ils ne valident
pas leur GPU, leur autonomie ou leur navigateur réel. Aucun téléphone/tablette physique
ni Safari n'est accessible dans cette vérification Windows. Les captures ne constituent
pas un audit de lecteur d'écran. Les tests couvrent les scénarios indiqués, pas toutes
les combinaisons possibles. Les cadences sont des observations sur cette machine, un
seul run par cas, sans conclusion scientifique sur le trafic industriel.

Passage du 11 octobre 2026 avant les extensions pilotage/profils/RHCR : `npm run verify` réussit, 64 tests unitaires,
tous les scénarios navigateur (dont thème clair, classique/comparaison/export, régressions
Edge et Firefox, exploration parallèle sur cinq plans) et 0 erreur console. Contraste minimal des textes courants : 5,61:1.
Captures du thème clair réellement inspectées sur ordinateur et fenêtre mobile.
Classique dense à 72 robots/154 travées : 60,0 images/s,
p95 16,7 ms, max 16,8 ms. Compact à 220 robots : 60,0 images/s ; étendu à 300 robots :
59,2 images/s, p95 16,8 ms, max 33,4 ms ; maximal à 300 robots/1920 bacs :
35,2 images/s, p95 33,4 ms, max 50,0 ms
(Iris Xe/ANGLE D3D11, 1280×800, graine 1, vitesse 1×, 5 s, un seul run par cas).
La variation de cadence du plan maximal par rapport aux passages antérieurs n'a pas
été isolée. Ressources GPU stables entre générations (classique : 18 géométries et
7 textures ; 2025+ : 17 et 7). La variante classique a été contrôlée dans Chromium ;
les parcours existants ont aussi été vérifiés dans Edge et Firefox.
Exploration dans Chromium : deux Workers actifs, 30 réplications (cinq plans, flottes
2/4/8, R = 2, 800 s, graine 3) identiques à Node, export entièrement recalculé ; seuils
non identifiés sur ce petit balayage. Plateau positif et cas limites vérifiés sur données
synthétiques. Scène active pendant le calcul : 60,0 images/s, p95/max 16,8 ms sur 0,5 s,
un seul run. Les captures exploration/settings sur ordinateur et mobile sont inspectées.
Le dernier contrôle physique `adb devices -l` du 10 octobre ne trouvait aucun appareil connecté.

Pilotage 7e : huit réplications (plan de démonstration, méthodes entière/fenêtre, flottes
2/4, R = 2, 800 s, graine 3, horizon 8, budget 100000), toutes identiques à Node,
résultats et opérations recalculés. Chauffe non détectée en fenêtre à quatre robots :
débit masqué dans l'interface. Aucun gain démontré par ce petit contrôle de parcours.
Scène active à 20 robots pendant le calcul de fenêtre : 60,0 images/s, p95 16,7 ms,
max 16,8 ms sur 0,5 s, un seul run. Annulation après progression réelle, erreur et
reprise, fermeture au clavier, disparition du Worker, table/export conformes ; captures
control/settings sur ordinateur et mobile réellement inspectées. Le temps réel exporté
couvre simulation, pilotage et collecte, chauffe incluse ; ce n'est pas un temps isolé
du solveur. Pas de garantie de progrès de la méthode priorisée sur tous les plans.

Demande dans Concevoir et lignes/h dans Simuler (17 octobre, étape Demande, CAP-5) :
`check/demand.mjs` contrôle la carte Demande (défauts, carte jamais touchée = plan sans
`demand`, réglage concentré 30/70, 12 références, file 80, batch et plafond, annulation,
brouillon isolé, application, rechargement, plan enregistré, modèle et génération qui gardent
la demande, profil uniforme avec X/Y masqués, cinq valeurs hors bornes refusées avec message),
les lignes/h et lignes en attente affichées égales au moteur (début de run et après service),
la fiche du robot (référence, lignes portées), la couleur des bacs et contenus par rang de
popularité, et la mise en page mobile (tableau des plafonds défilant, sans débordement).
Captures `demand-desktop.png`, `demand-mobile.png`. Un seul run, chauffe incluse.
