# Matrice de validation — étape 9

État documentaire au 15 octobre 2026. Dérivé de `.memlog.md` et des sources citées. « Acquis » désigne une preuve historique, sans réexécution dans ce cadrage.

## Acquis et portée

| Preuve existante | Ce qu’elle établit | Ce qu’elle laisse ouvert |
|---|---|---|
| `VALIDATION.md` : audit de 15 graphes, 150 CSV, 290 000 paires départ = arrivée ; empreintes de deux archives | Anomalie du lot téléchargé et import contrôlé des graphes officiels | Provenance d’un lot officiel mobile ; aucun mouvement validé par les paires triviales |
| Trajet non nul optimal à un robot sur chacun des 15 graphes, comparé à une recherche en largeur | Correction de ces trajets unitaires | Sécurité et progression multi-robots |
| Deux cartes × trois graines × flottes 20/100/300, buts par permutation des départs, w = 8, h = 1, budget 100 000, limite 160 pas | Sondes dérivées avec contrôle indépendant des conflits et données brutes | Reproduction du papier ; nombreuses arrivées incomplètes ; comportement de longue durée |
| Noyau RHCR partagé ; tests moteur des trois profils, déterminisme, reprise et ascenseurs indivisibles | Contrôles distincts du noyau et de l’adaptation sur les cas exercés | Équivalence à la version RHCR des auteurs ou garantie sur tous les entrepôts |
| Maintien TypeScript/Workers motivé dans `VALIDATION.md` | Décision provisoire : progression algorithmique et rendu distincts du langage | Budgets d’acceptation et réévaluation sur l’état courant |
| `VERIFICATION.md`, correction du banc du 15 octobre : 100 tests et vérification navigateur réussis | Fonctionnement contrôlé des deux modes de mesure, export et diagnostics | Validation scientifique du solveur ; MSER accepté ne prouve pas le régime établi |

Les temps et cadences détaillés restent dans leurs sources avec leur date, machine et protocole. Les modèles de travée, de service et de flux ont changé depuis les sondes du 11 octobre : ne pas attribuer un écart de débit au seul pilotage entre versions.

## Preuves restantes

| Lot / capacité | Contrôles et preuve attendue | Règle de verdict |
|---|---|---|
| **V1 — CAP-1 : corpus** | Retrouver un lot officiel mobile ; consigner URL/version/date/empreintes, format, orientation et coûts des arêtes, sommets et appartenances départ/but. Refaire l’audit des 15 cartes et 150 scénarios connus, ou documenter précisément le changement de corpus. Conserver séparément le lot dégénéré et les permutations dérivées. Fournir commande et audit brut. | Aucun trajet trivial ne compte comme validation mobile. Sans lot officiel exploitable, reproduction publiée bloquée et étape ouverte ; Q1 ne se résout pas par substitution silencieuse. Licence de redistribution non vérifiée : conserver le mécanisme de téléchargement local documenté. |
| **V2 — CAP-2 : tâches** | Décrire et exercer les départ–but–départ et destinations partagées ; fixer l’occupation/libération des buts d’après la référence avant de juger le solveur. Contrôler indépendamment sommets, échanges d’arêtes et appartenance au graphe. Garder identités, arrivées, pas, déplacements, budget et cas non terminés. | Aucun conflit dans les exécutions acceptées ; achèvement jugé selon Q2. Les cas et conventions non établis empêchent un verdict scientifique sur cette famille. Ne pas inventer la sémantique du papier à partir des sondes locales. |
| **V3 — CAP-3 : entrepôts denses** | Rejouer plans denses et rangées continues, dont classique ; comparer entier, fenêtre, RHCR et RHCR + cession sur la même charge. Distinguer noyau synchrone h = 1 et engagement adaptatif avec priorités fixes de l’entrepôt. Capturer état/graine/paramètres et progression individuelle ; examiner réservations, files de station, colonnes, descente sous trafic, gaines, piles et restitution. | Sécurité, conservation, déterminisme et reprise vérifiés ; aucun échec masqué dans la moyenne. Une fenêtre sans sortie est un signal, pas une preuve de blocage : diagnostic et contre-exemple nécessaires. Progrès/famine jugés selon Q2, sans garantie générale déduite. |
| **V4 — CAP-4 : campagnes longues** | Couvrir Skypod 2025+, variante classique, Ascenseurs et AutoStore ; définir plans et flottes compatibles selon Q3. Réplications à graines explicites communes, mêmes paramètres hors variable testée, base de normalisation choisie pour architectures. Séparer flux synthétique de caisses et cycle fermé ; mesurer sorties/cycles, séries début/fin et réplicats sans sortie. Exporter et recalculer les deux modes séparément. | R, IC 95 %, durée et chauffe déclarés. Sans chauffe détectée : pas de débit établi. Démarrage inclus : résultat de durée finie. Pas de classement complet si valeurs manquantes ; vidange du stock initial ou arrêt tardif restent visibles. La durée historique de 3 h n’est pas une garantie de stationnarité. |
| **V5 — CAP-5 : coût et décision** | Relever temps total par réplication, opérations/recherches/épuisements et arrivées, environnement et version exacte. Séparer import, préparation, recherche et vérification selon leur inclusion dans la mesure ; distinguer calcul Worker et simulation affichée. Mesurer cadre d’observation long selon Q4, cadence/p95/pics et ressources au redémarrage. Confronter aux budgets convenus et actualiser `VALIDATION.md` et la feuille de route avec un verdict borné. | Un solveur rapide sans progrès n’est pas validé. Une limite de rendu n’impose pas une migration moteur. Maintenir TypeScript/Workers sauf preuve contraire discutée ; migration et dépendance demandent l’accord explicite prévu au dépôt. Sans Q1–Q4 résolus et preuves exécutées, étape 9 ouverte. |

## Règles de mesure et de provenance

- Pour le benchmark fini, temps mesuré hors moteur ; pas de chauffe MSER sur un coût d’exécution fini. Les sondes historiques utilisent R = 3 et IC Student sur les temps ; les temps du banc restent des observations machine par réplication sans IC, selon le protocole existant.
- Budget reproductible en opérations, jamais piloté par l’horloge réelle. Préparation des distances/réservations et recherche n’ont pas la même inclusion budgétaire ; la documenter. Un épuisement n’est ni une collision ni une preuve d’impossibilité.
- Une comparaison de pilotages conserve plan, charge, graines et protocole. Une comparaison d’architectures rend explicites capacité, emprise ou Pareto ; aucune base choisie silencieusement.
- Manifeste : paramètres complets des plans et pilotages, graines, R, durée, mode, chauffe, base, version, date, statut du solveur, environnement et séries brutes. Sur un dépôt modifié, identifier aussi les modifications réellement testées : le hash HEAD seul ne décrit pas l’expérience.
- Le modèle reste illustratif : transitions verticales du benchmark distinctes des gaines exclusives Kinesis ; durées et gabarits non calibrés ; flux synthétique sans calendrier de commandes ; ABC sans ventes réelles.

## Ordre et contrôles de clôture

1. Résoudre Q1 et fixer les cas/sémantiques de V2 ; fixer Q2–Q4 avant toute campagne dont dépend un verdict d’acceptation. Un corpus indisponible n’empêche pas les diagnostics internes V3–V5, mais interdit une clôture scientifique.
2. Rejouer les contre-exemples et corriger les défauts concernés avant d’ajouter une fonctionnalité. Chaque correction laisse un contrôle de régression ; conserver les états permettant de distinguer arrêt, famine, ressource occupée et budget épuisé.
3. Exécuter les contrôles ciblés nouveaux, puis depuis `web/`, `rtk npm run benchmark` et `rtk npm run verify` sur le code courant. `verify` enchaîne `npm test`, `npm run build`, `npm run check` ; un échec bloque le verdict « terminé ».
4. Vérifier, selon impact, invariants et conservation, déterminisme/reprise, concordance Worker/Node, mouvements et pause, redémarrages/ressources, annulation/erreurs récupérables/export, clavier et régressions Chromium/Edge/Firefox. Inspecter les captures réellement produites sur ordinateur et fenêtre mobile pour toute interface touchée. Mobile physique non couvert par ces captures.
5. Produire les résultats bruts, exports recalculés, commandes, cas, environnement, limites et verdict par lot. Actualiser `VALIDATION.md`, `VERIFICATION.md`, le journal et toutes les mentions devenues fausses de la feuille de route. Cocher l’étape seulement si les critères scientifiques convenus et les contrôles navigateur sont satisfaits.

## Traçabilité et divergences documentaires

| Source existante | Contenu déterminant conservé | Destination |
|---|---|---|
| `docs/ROADMAP.md`, étape 9 | RHCR, référence MAPF 3D, centaines de robots, décision technologique, étape ouverte | Why, CAP-1/5, V1/V5 |
| `docs/VALIDATION.md`, implémentation et sources | Incomplétude RHCR, différences noyau/adaptation, corpus et empreintes, limites des sondes | CAP-1/2/3, acquis, V1–V3 |
| `docs/VALIDATION.md`, reste à valider | Tâches retour, buts partagés, progression dense, essais longs sur trois architectures | CAP-2/3/4, V2–V4 |
| `docs/SCOPE.md` | Un seul moteur, déterminisme, normalisation choisie, statut scientifique et limites industrielles | Constraints, règles de mesure ; companion adopté |
| `experiment-protocol/SKILL.md` | R/IC, graines, chauffe, budget, modes, exports, définitions des événements | Constraints, V3–V5 ; companion adopté |
| `docs/PROFILES.md` | Exclusivité/durée des gaines, accès par étage, creusage/restitution et ports abstraits | V3/V4 ; companion adopté |
| `docs/VERIFICATION.md` | Contrôles existants, commandes, diagnostics récents du banc, limites navigateur | Acquis et clôture ; companion adopté |
| `docs/ARCHITECTURE.md` | Frontière moteur/rendu, Analyser et pool Worker actuels | CAP-3/5 et provenance ; companion adopté |
| `docs/JOURNAL.md`, 13–15 octobre | RHCR + cession non validé ; refonte Analyser ; modes corrigés ; 100 tests historiques | Acquis, V3/V4, divergences ci-dessous |

`VALIDATION.md` décrit encore un écran **Mesurer** et une vérification à **80 tests** du 11 octobre. L’architecture, la vérification et le journal décrivent désormais **Analyser** et **100 tests** au 15 octobre. Ces preuves datées restent distinctes : ne pas présenter l’ancien parcours RHCR comme une validation actuelle du banc. Les compteurs/exports de RHCR + cession et son comportement restent à qualifier dans V3. Les mentions historiques « trois profils » comprennent Skypod et ses deux variantes : le classique n’est pas écarté des essais denses.

La contradiction d’interface est signalée ici sans réécriture des sources adoptées. La référence exacte des tâches du papier et les critères Q1–Q4 restent ouverts ; ce cadrage ne prétend pas avoir consulté à nouveau l’article ni les serveurs du benchmark.
