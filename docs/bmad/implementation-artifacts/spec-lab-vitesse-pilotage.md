---
title: 'Lab : replanification périodique de la flotte (fenêtre, RHCR, cession)'
type: 'feature'
created: '2026-10-19'
status: 'done'
baseline_commit: 'd2a60e979c7c164e406c1e453a00865ec1db312e'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Les pilotages fenêtre, RHCR et cession sont trop lents pour le Lab (« pas exploitable », Alan, 19 octobre). Cause mesurée : un robot sans trajet relance seul une recherche à chaque pas de 0,1 s (`sim.ts:253`), en reconstruisant chaque fois la vue des trajets des autres. Profil (lifts-balanced, RHCR, 86 robots, 120 s simulées, 245 s réelles, machine chargée) : 75 399 recherches, 2,6 milliards d'opérations ; une flotte figée met 46 à 102 min réelles pour 1 800 s simulées.

**Approach :** Stratégie A choisie par Alan (19 octobre), schéma du RHCR publié (Li et al.) : toute la flotte est planifiée d'un coup, à intervalle fixe, par ordre de priorité, contre une seule table de réservations mise à jour à chaque trajet engagé. Entre deux planifications, chaque robot suit le préfixe engagé ou attend sur sa case. Accélérations sans effet déjà faites (voisins, cartes des distances en cache, réservations sans allocation) conservées.

## Boundaries & Constraints

**Always :**
- Période de planification : 10 pas (1 s), la cadence existante des départs de tâche (`s.tick % 10`). À chaque période, avant les déplacements, chaque robot sans trajet restant décide et planifie, par identifiant croissant ; aucune recherche entre deux périodes.
- Préfixe engagé : au moins une période de déplacement si le trajet trouvé le permet (coupe au premier sommet tenable atteint à 10 pas ou plus), sinon tout le trajet trouvé.
- Table partagée construite une fois par période, mise à jour à chaque engagement et à chaque cession ; mêmes règles de sûreté qu'aujourd'hui (source et destination tenues pendant la transition), donc aucun conflit.
- Règles R1 à R4 (CAP-8), budget et horizon conservés ; trajet entier (`whole`) identique pas à pas au commit de départ.
- Déterminisme ; `sim/` pur ; caches portés par l'état, non énumérables.
- Mesures, un seul run par cas, machine non chargée : temps réel et lignes servies avant/après sur les cas les plus lents de CAP-8, puis campagne CAP-8 complète relancée sur ce code (taux de figées, critère CAP-4). Aucun gain revendiqué hors des cas mesurés.

**Never :**
- Pas de planification conjointe optimale (CBS, PBS) ni de changement du modèle de tâches.
- Pas de Worker, d'écran, ni du lot 4 ; pas de révision de la spec Lab dans ce lot (elle suit, chiffres en main).

</frozen-after-approval>

## Code Map

- `web/src/sim/sim.ts:210` `step` : boucle unique par robot ; `:253` replanification de continuation à chaque pas (hors `whole`) ; `:306` décisions de départ (choix du bac, `admitted`, `route`) à `tick % 10 === id % 10`. À scinder pour fenêtre/RHCR/cession : une phase « décider et planifier » en tête de `step` aux pas de période, puis la boucle de déplacement sans recherche. `whole` garde le chemin actuel.
- `web/src/sim/control.ts` : `route`, `windowPath` (réservations reconstruites à chaque appel, déjà en tampon `stamps` ; à remplacer par des compteurs par (instant, case) partagés pour la période), coupe du préfixe (« Adaptive execution period »), `clear` (cession : chemin temporaire du cédant à ajouter puis retirer de la table), `cache(s)`.
- `web/check/fingerprint.mjs` : empreinte pas à pas ; vérifie `whole` inchangé contre la copie du commit de départ.
- `web/check/frozen.mjs` : campagne CAP-8 à relancer (journal neuf).
- Tests à surveiller : `control.test.ts`, `rhcr.test.ts`, `invariants.test.ts` (conflits), cas figés A, D, E de CAP-8.

## Tasks & Acceptance

**Execution :**
- [x] `web/src/sim/control.ts` -- table partagée par période (construire, marquer, démarquer), utilisée par `windowPath` et `clear` ; coupe du préfixe à une période au moins.
- [x] `web/src/sim/sim.ts` -- phase de planification périodique pour fenêtre/RHCR/cession ; plus aucune recherche hors période ; `whole` inchangé.
- [x] Tests (`control.test.ts`, `invariants.test.ts`) -- aucune recherche hors période ; aucun conflit sur les 8 modèles × 3 pilotages ; déterminisme ; cas A, D, E de CAP-8 rejoués.
- [x] `.agents/skills/experiment-protocol/SKILL.md` -- section pilotage : période, préfixe, mesures avant/après.
- [x] `docs/ARCHITECTURE.md` -- déroulé d'un pas pour fenêtre/RHCR/cession.
- [x] Mesures avant/après, puis campagne CAP-8 relancée ; chiffres bruts dans le journal.

**Acceptance Criteria :**
- Given fenêtre, RHCR ou cession, when un robot attend un trajet, then `controlStats.searches` n'augmente qu'aux pas multiples de 10.
- Given `whole`, when `check/fingerprint.mjs` rejoue les cas, then 0 écart sur les cas `whole`.
- Given les cas les plus lents de CAP-8, sur machine non chargée, then temps réels et lignes servies avant/après écrits bruts.

## Implementation Notes

- Temps 1 (accélérations sans effet) fait avant le changement de stratégie : table de voisins, cartes des distances en cache (clé : but, départ hors voie, robots arrêtés), réservations en tampon, opérations évitées comptées dans le budget (`spend(count)`). Tests `control` et `invariants` 25/25 ; empreinte complète en cours au moment du changement.

## Spec Change Log

- 19 octobre : stratégie renégociée par Alan (A, replanification périodique) à la place de l'attente fixe de 5 pas après échec.

## Review Triage Log

Revue à trois couches (Blind Hunter, Edge Case Hunter, Verification Gap) sur le diff depuis `d2a60e9`.

| Constat | Verdict | Preuve / suite |
|---|---|---|
| Attente hors du but jamais épinglée par un test (VG, mutation non détectée) | medium, patch | Test ajouté ; il a révélé que le premier pas d'attente n'était pas compté : corrigé dans `sim.ts` (compté une fois, au pas où le robot s'arrête). |
| Aucun test de conflit sur les 8 modèles × fenêtre/RHCR/cession (ECH, revendication de la spec) | medium, patch | Test ajouté dans `control.test.ts` (8 modèles 24 × 16, 60 % de la capacité, 120 s, invariant pas à pas) ; la tâche citait `invariants.test.ts` à tort. |
| Protocole : plancher d'une période annoncé pour fenêtre aussi (BH) | low, patch | En fenêtre, le trajet va au sommet tenable le plus proche du but dans l'horizon, sans coupe courte ; texte corrigé. |
| Mention « schéma RHCR, Li et al. » trop affirmative (BH) | low, patch | Remplacée par « à la RHCR », sans revendiquer l'article. |
| Table partagée périmée si un robot est modifié hors `retrace` dans un même pas (BH, ECH) | low, patch (commentaire) | Inatteignable dans `step` (planification avant déplacements) ; tests qui modifient l'état travaillent sur des copies sans cache. Invariant écrit sur `Cache`. |
| Clé du cache des distances sans le sol (BH) | low, patch (commentaire) | Le sol ne change jamais pendant une simulation (`layoutFloor` seulement à la création) ; invariant écrit. |
| Empreinte : état observable incomplet ; `JSON.parse` non protégé ; temps sous 8 processus (BH, ECH) | low, patch | Champs ajoutés (pertes par case, cases occupées, colonnes, piles, bacs, robots) ; sortie illisible = ligne d'erreur ; temps retirés de l'empreinte. Trajet entier revérifié. |
| `speed.mjs` sans version ni machine, source des cas non dite (BH) | low, patch | Version de Node, processeur et source des cas imprimés. Pas de chauffe JIT : un seul run, chiffres bruts, sans comparaison revendiquée. |
| ARCHITECTURE et VERIFICATION sans les nouveaux contrôles (BH) | low, patch | Lignes ajoutées. ROADMAP et JOURNAL : fin de session (contrat AGENTS.md). |
| `PERIOD` et le `10` du trajet entier (BH) | low, patch | Indépendants voulus (trajet entier identique) ; commentaire de `PERIOD` corrigé. |
| Préfixe finissant hors période : attente jusqu'à la période suivante (BH, ECH) | false | Voulu par la spec (« suit le préfixe engagé ou attend sur sa case ») ; attente au plus `PERIOD` − 1 pas après la fin du préfixe, comptée en temps perdu. |
| Repli « tout le trajet » non tenable (ECH) | false | `windowSearch` ne rend qu'un trajet dont le dernier sommet passe `terminal` ; comportement antérieur inchangé. |
| Robot arrivé au but qui attend la période pour sa tâche suivante, non compté (ECH) | low, rejeté | Comme avant (départs à `tick % 10 === id % 10`, sans temps perdu) ; écrit dans le protocole. |
| Dépassement de `stamp` à 2^31 (ECH) | low, rejeté | Plus de deux milliards de recherches sur un même état : hors de portée des durées du Lab. |
| Budget : BFS complète sur cache manquant, table non comptée (BH) | low, rejeté | Résultat identique (opérations comptées en bloc) ; seul le temps CPU diffère. Changement de définition écrit dans le protocole ; l'export porte la version du code. |
| Tests assouplis (3 → 4 robots, 60 → 90, préfixe ≥ période) (BH) | low, rejeté | Les cas visent un comportement (figement, cession, plancher) toujours épinglé ; `rhcr.test.ts:109` fixe le trajet exact. |
| `FINGERPRINT_PARALLEL` négatif (ECH) | low, rejeté | Variable d'outillage, erreur bruyante. |
| Empreinte hors `npm test` (VG) | low, rejeté | Elle exige une copie du moteur de référence ; documentée dans VERIFICATION.md. |

## Verification

**Commands :**
- `node --test src/sim/control.test.ts src/sim/invariants.test.ts src/sim/rhcr.test.ts` (depuis `web/`) -- réussis.
- `node check/fingerprint.mjs <copie du commit de départ>` -- 0 écart sur `whole`.
- `npm test` -- aucune régression ; `npm run build` réussi.
