---
title: 'Lab, lot 5 : plage, budget et verdict (CAP-5)'
type: 'feature'
created: '2026-10-19'
status: 'done'
baseline_commit: '0a9cd481cbc97326aab7aba7c2805c14f70f9e08'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Le Lab sait décider si un point (candidat × flotte) a convergé (lot 4), mais pas quelles réplications lancer, ni dans quel ordre, ni quand s'arrêter dans un budget de 10 min, ni quel candidat l'emporte. Mesure de cadrage du 19 octobre : une plage complète à 2 réplications de 1 800 s coûte déjà 3 315 s de calcul (skypod-balanced, 1 à 88 robots) et 3 407 s (autostore-grid, 1 à 72 robots), sous Node.

**Approach :** Fonctions pures dans `sim/` : un ordonnanceur qui donne la prochaine réplication à lancer d'après les résultats reçus et les réplications en cours, et un verdict calculé sur ces résultats. Un script Node joue un lancement réel de 10 min pour mesurer ce qu'il produit.

## Boundaries & Constraints

**Always :**
- Plage robot par robot depuis 1, sans saut ; chaque point par `converge` (lot 4), T = `LAB_SECONDS`, graines `replicationSeeds(seed, …)` communes à tous les candidats et à toutes les flottes, au même rang.
- Robots retenus = plus petite flotte convergée dont la borne basse de l'IC dépasse l'objectif, toutes les flottes plus petites du candidat étant closes.
- Ordonnanceur et verdict déterministes à résultats donnés, indépendants de l'ordre d'arrivée ; aucune horloge dans `sim/` (budget et vitesse arrivent en paramètres).
- Budget épuisé : plus aucune réplication ; points non convergés « incertain » ; candidat sans flotte retenue = « non atteint », avec son motif (budget épuisé ou capacité atteinte).

**Never :**
- Ni écran, ni Worker, ni cahier saisi, ni export (lot 6). Ne pas modifier `study.ts`, `Analysis.tsx`, `converge`.
- Aucune flotte interpolée ; aucun chiffre pour un point non convergé.

**Décisions (déléguées à Claude par Alan, « tu tranches, réalisable ») :**
- Grand plan, par candidat : `MIN_REPLICATIONS × secondsPerRobot × capacité × (capacité + 1) / 2 / workers > budget / candidats`. Coût d'une réplication supposé proportionnel à la flotte : mesure de cadrage, un seul run, 2 plans (`docs/bmad/lab-plage.jsonl`). `secondsPerRobot` = temps d'une sonde (une réplication de 1 800 s à 10 % de la capacité, au moins 1 robot) / sa flotte ; mesuré le 19 octobre, le temps par robot baisse quand la flotte grandit, donc la sonde surestime le coût (prudent : plus de grands plans).
- Point clos : convergé, ou au moins `MIN_REPLICATIONS` non figées dont la borne haute de l'IC est sous l'objectif (il ne peut pas tenir l'objectif ; « incertain », sans chiffre), dans tous les modes avec objectif. Sur un grand plan, aucune flotte ouverte au-delà d'une flotte retenue. Plage complète (petit plan) : on continue au-delà, arrêt à la saturation (critère 7d sur les points convergés) ou à la capacité. Révisé après le premier contrôle réel (délégation d'Alan) : sans clôture par l'objectif, la flotte 1 de classic-back (≈ 60 lignes/h, forte dispersion) a pris 122 réplications sans converger.
- Robots fixés : une flotte par candidat, jusqu'à convergence.
- Ordre des réplications : le candidat au plus faible coût lancé estimé, Σ flottes × `secondsPerRobot` de sa sonde (rang le plus bas à égalité) ; révisé après le premier contrôle réel : au compte de réplications, classic-back (16 ms par réplication) n'a reçu que quelques secondes de calcul sur 10 min ; puis sa plus petite flotte ouverte à qui il manque une réplication (minimum non atteint, ou aucune en cours) ; sinon ouverture de la flotte suivante (anticipation, pour occuper les Workers).
- Verdict, objectif : candidats rangés par robots retenus ; robots fixés : par moyenne, « équivalents à ±5 % » si les IC se chevauchent. Avec un objectif, deux candidats sont comparés par leurs robots exacts, pas par IC.
- Contrôle de réalisme : `check/lab.mjs` joue un lancement de 10 min sous Node, 4 processus (nombre maximal de Workers de `Analysis.tsx`), 3 candidats (skypod-balanced, autostore-grid, classic-back), objectif 900 lignes/h. Résultat brut (robots retenus ou motif, durée, réplications) écrit au journal ; ce lancement ne garantit pas d'autres cahiers.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Objectif tenu | flottes 1..k−1 closes, k convergée borne basse > objectif | robots retenus k, plus aucune réplication du candidat | — |
| Flotte plus petite encore ouverte | k tient, k − 1 ouverte | réplication pour k − 1 ; k non retenue | — |
| Sous l'objectif | 2 non figées, borne haute < objectif | flotte close sans convergence, « incertain » | — |
| Budget épuisé | `exhausted` | aucune réplication ; non convergés « incertain » ; « non atteint, budget » | — |
| Capacité atteinte | toutes flottes closes, aucune ne tient | « non atteint, capacité » | — |
| Saturation (petit plan) | critère 7d satisfait | aucune flotte ouverte au-delà | — |
| Robots fixés | flotte n | réplications seulement à n ; rang par moyenne, équivalence si IC chevauchants | — |
| Ordre d'arrivée | mêmes résultats permutés | même prochaine réplication, même verdict | — |
| Entrée invalide | objectif ≤ 0, flotte fixée > capacité, 0 ou 4 candidats | — | `RangeError` |

</frozen-after-approval>

## Code Map

- `web/src/sim/convergence.ts` : `converge`, `linesPerHour`, `MIN_REPLICATIONS`, `LAB_SECONDS`, `TOLERANCE` à réutiliser tels quels.
- `web/src/sim/campaign.ts` : `runReplication(layout, fleet, seed, seconds, configuration, control)`, `interval`, `replicationSeeds` ; `Replication.configuration` = rang du candidat.
- `web/src/sim/candidates.ts` : `prepareCandidates(brief, candidates)` (demande commune, éliminés avec motif), `defaultMethod`, `controlFor`.
- `web/src/sim/layout.ts` : `validateLayout` (capacité), `templateLayout(id, 48, 32, 4, 4)` ; `web/src/sim/demand.ts:7` `DEFAULT_DEMAND` comme `Brief` du contrôle.
- Critère 7d (`experiment-protocol`, « Seuil de saturation observé ») : plus petite flotte dont la moyenne atteint 95 % du maximum, au moins deux flottes plus grandes toutes aussi à 95 % ; à recoder (l'ancien code de 7d n'existe plus).
- `web/check/duration.mjs` : modèle de script (un processus par réplication via `execFile`).
- `docs/bmad/lab-plage.jsonl` : mesure de cadrage (temps et lignes/h par flotte, 2 graines).

## Tasks & Acceptance

**Execution :**
- [x] `.agents/skills/experiment-protocol/SKILL.md` -- section Lab : grand plan et sonde, clôture d'un point, ordre des réplications, verdict, mesure de cadrage -- protocole avant le code.
- [x] `web/src/sim/launch.ts` + `launch.test.ts` -- `saturation`, `largePlan`, `nextJob(launch)`, `verdict(launch)` ; matrice ci-dessus -- CAP-5 moteur.
- [x] `web/check/launch.mjs` -- lancement de 10 min sous Node, 4 processus, sonde comprise dans le budget -- réalisme mesuré.
- [x] `docs/ARCHITECTURE.md` -- `sim/launch.ts` et `check/launch.mjs`.

**Acceptance Criteria :**
- Given un lancement simulé dans les tests (réplications synthétiques), when on appelle `nextJob` jusqu'à `null`, then chaque flotte de 1 à la flotte retenue a au moins une réplication et aucune flotte n'est sautée.
- Given `check/launch.mjs` terminé, then le journal donne durée, réplications lancées et verdict par candidat, marqué « un seul run ».

## Implementation Notes

- Fichiers : `sim/launch.ts` + `launch.test.ts` et `check/launch.mjs` (et non `lab.*` : `sim/lab.test.ts` et `check/lab.mjs` existaient déjà — test des cycles et contrôle navigateur de Simuler — ; écrasés par erreur à la première écriture, restaurés depuis git après la revue).
- `Launch.secondsPerRobot` ajouté (partage au coût) ; motif `plateau` ajouté à budget et capacité (saturation vue sous l'objectif).
- Contrôle réel (`check/launch.mjs`) : 4 threads persistants d'un même processus (comme les Workers), pas 4 processus.
- Premier contrôle réel (journal `docs/bmad/lab-lancement-1.jsonl`, règles d'origine, un seul run) : skypod-balanced 26 robots (945 ± 35 lignes/h, n = 4) ; autostore-grid non atteint, budget, jusqu'à 46 robots ; classic-back bloqué à 2 flottes (flotte 1 : 122 réplications sans converger). Deux règles révisées (bloc figé, délégation d'Alan), puis rien au-dessus d'une flotte qui tient sur un grand plan (flotte 28 de skypod : 18 réplications perdues au deuxième contrôle).

- Après revue : saturation calculée aussi sur les points clos (moyenne au minimum), flottes consécutives ; puis, sur le contrôle réel suivant (journal `docs/bmad/lab-lancement-2.jsonl`), faux plateau à 11 robots sur classic-back (lignes/h ≈ 250 de 11 à 14 robots, encore en hausse ensuite) : au pas d'un robot, « deux flottes suivantes à 95 % » ne suffit pas ; plateau exigé sur 10 % de la capacité au-delà (au moins 2 flottes), décision de Claude par délégation.
- Contrôle réel final (code commité, journal `docs/bmad/lab-lancement.jsonl`, résumé en dernière ligne, un seul run, Node 22.22, 4 threads, objectif 900 lignes/h, budget 600 s) : 600,0 s d'horloge, sonde 3,4 s, 4 réplications abandonnées à l'échéance. skypod-balanced : grand plan, 91 réplications, **26 robots retenus, 945 ± 35 lignes/h (n = 4)**. autostore-grid : grand plan, 121 réplications, non atteint (budget épuisé, flottes 1 à 45). classic-back : petit plan, 432 réplications (410 s de calcul), non atteint (capacité, 211 robots parcourus, ≈ 600 lignes/h à 211, pas de plateau vu).

## Spec Change Log

## Review Triage Log

| Constat (couche) | Verdict | Suite |
|---|---|---|
| `sim/lab.test.ts` écrasé, test des cycles perdu (vérification, aveugle, cas limites) | high | patch : restauré depuis git ; nouveaux tests dans `launch.test.ts` |
| `check/lab.mjs` écrasé, `npm run check` cassé (vérification, aveugle, cas limites) | high | patch : restauré ; script de lancement dans `check/launch.mjs` |
| Saturation jamais vue sous l'objectif avec dispersion réelle (aveugle) | medium | patch : saturation aussi sur les points clos (moyenne au minimum) ; test à ±15 % |
| Saturation sur flottes non consécutives (cas limites) | medium | patch : flottes consécutives exigées, test |
| Graine en double après retrait d'une réplication (cas limites) | medium : `converge` lèverait « Graine répétée » | patch : première graine non utilisée, test |
| `closed` non trié par graine (aveugle, cas limites) | low, correction directe | patch |
| Robots fixés sans motif budget (aveugle, cas limites) | low, correction directe | patch, test |
| Plateau à la capacité dit « capacité » (aveugle, cas limites) | low | patch : saturation vue avant la capacité |
| Capacités et paramètres de `largePlan` non validés (aveugle, cas limites) | low, garde directe | patch, tests |
| Échéance avec réplications en cours non testée (aveugle) | low | patch : test |
| Thread en échec sans chemin d'erreur, argv NaN (aveugle, cas limites) | medium : verdict faux sur sortie 0 | patch : erreur rapportée, sortie 1, argv validés |
| Budget du grand plan sans retirer la sonde (cas limites) | low | patch : budget − temps de sonde |
| Résumé absent du journal, critère 2 (aveugle, cas limites) | medium | patch : résumé en dernière ligne du journal |
| Robots fixés sans arrêt hors convergence (aveugle) | false : partage au coût, un candidat dispersé n'a que sa part tant que les autres travaillent | rejeté |
| Robots fixés non convergés absents de `order` (cas limites) | false : ils restent dans `candidates` avec leur point « incertain » ; affichage au lot 6 | rejeté |
| « Équivalents à ±5 % » contre chevauchement d'IC (aveugle) | rejeté : libellé imposé par SPEC.md (contrainte d'Alan) | rejeté, signalé au lot 6 |
| Sonde à froid, sondes concurrentes (aveugle) | low : sonde prudente par construction, sans garantie déjà écrite | rejeté |
| `validateLaunch` ne vérifie ni rangs ni flottes des résultats (aveugle) | low : appelant unique interne | rejeté |
| `pool[c]` au-delà de 4 candidats (cas limites) | false : 3 candidats au plus, `validateLaunch` | rejeté |
| « 4 processus » contre 4 threads (cas limites) | rejeté : correctif = éditer la spec ; noté ci-dessus | rejeté |
| Change log vide, vérification non consignée (aveugle) | rejeté : correctif = éditer la spec ; consigné au journal | rejeté |
| Tests faibles (partage, ordre d'arrivée), paragraphe du protocole dense (aveugle) | low | rejeté |

## Verification

**Commands :**
- `node --test src/sim/launch.test.ts src/sim/lab.test.ts` (depuis `web/`) -- tous réussis.
- `npm test` -- aucune régression ; `npm run build` réussi.
- `node check/launch.mjs <journal>` -- terminé en 10 min d'horloge au plus.
- `npm run build` puis `npm run check` -- contrôle navigateur de Simuler intact (`check/lab.mjs` restauré).
