---
title: 'Lab, lot 4 : convergence (CAP-3), recadré sur la spec du 19 octobre'
type: 'feature'
created: '2026-10-19'
status: 'done'
baseline_commit: '27a4cd3c14a76739de65b03d171f6d9d1ad2730b'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/docs/bmad/specs/spec-lab/campaign-cost.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Le Lab doit décider seul quand une flotte d'un candidat a assez de réplications : demi-largeur d'IC 95 % ≤ 5 % de la moyenne en lignes/h, jamais sous un minimum, « incertain » sans chiffre si le budget de temps du lancement s'épuise avant. Une réplication ne porte aujourd'hui aucune série de lignes, et le minimum n'est pas mesuré.

**Approach :** (1) Une réplication enregistre ses lignes servies par fenêtre de 10 s. (2) Une fonction pure de `sim/` répond, pour un point (candidat × flotte) : continuer, convergé ou incertain (budget épuisé, signal du lancement). (3) Le minimum est mesuré sous Node, la durée est fixée à 1 800 s (horizon déclaré), puis écrits dans `experiment-protocol` avant d'être codés.

## Boundaries & Constraints

**Always :**
- Lignes/h en durée complète : lignes servies sur [0, T] / T.
- IC 95 % Student (`interval`), sur les non figées seulement (`frozenSince` absent). Les figées consomment le budget et restent hors minimum et hors IC.
- Convergé ssi non figées ≥ minimum et demi-largeur ≤ 5 % de la moyenne ; moyenne nulle : jamais convergé. Budget épuisé sans convergence : `uncertain`, sans moyenne ni demi-largeur. Convergence et épuisement ensemble : convergé.
- Décision indépendante de l'ordre des réplications fournies.
- `sim/` pur et déterministe ; aucune horloge dans `sim/` (le budget arrive sous forme de booléen).

**Never :**
- Ni plage, ni grand plan, ni calcul de durée, ni verdict (lot 5) ; ni Worker, ni mesure de vitesse au lancement, ni écran (lot 6).
- Ne pas modifier `study.ts`, `Analysis.tsx`, `served` (bacs) ni `analyzeFleet`.
- Aucune valeur inventée : minimum mesuré, durée décidée par Alan sur mesure.

**Décisions (déléguées à Claude par Alan le 19 octobre, « tu tranches, réalisable ») :**
- Plafond = budget de 10 min d'horloge porté par le lancement entier ; ce lot n'en connaît que le signal « épuisé ».
- Minimum mesuré sous Node : il ne dépend que de résultats simulés déterministes, donc de rien sur la machine. Seule la vitesse dépend de la machine (lot 6).
- Durée simulée (décision d'Alan du 19 octobre, après mesure) : **T = 1 800 s pour tout point du Lab, horizon déclaré** ; le verdict se lit « lignes/h sur la première demi-heure ». Le critère de plancher prévu (±5 % de la valeur à 10 800 s) a donné 10 800 s, incompatible avec le lancement de 10 min ; il est abandonné, sa mesure reste au journal (`docs/bmad/lab-plancher.jsonl`). Lignes/h sur 1 800 s surestime le régime de 3 h jusqu'à +73 % (classic-back 490 contre 283) : écrit dans `experiment-protocol` et à afficher au lot 6. La durée n'est plus déduite du budget.
- Mesure du minimum : mêmes 8 modèles à 60 %, 10 graines (`replicationSeeds(1, 10)`), T = 1 800 s. Minimum = plus petit k ≥ 2 tel que, sur chaque cas ayant au moins k non figées, la moyenne des k premières (ordre des graines) soit à ±5 % de la moyenne de toutes les non figées du cas.
- Au-delà de 30 réplications, le quantile de Student à 29 degrés de liberté est conservé (2,045) : il est plus large que le vrai, donc prudent.
- Orientation pour le lot 5, non codée ici : grand plan = plage complète au minimum de réplications et à 1 800 s hors budget ; budget restant consacré aux réplications de convergence.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Convergente | séries peu dispersées, k = minimum non figées | `converged` à k, `continue` à k − 1 | — |
| Sous le minimum | demi-largeur ≤ 5 %, k < minimum, budget restant | `continue` | — |
| Budget épuisé | dispersion forte, `exhausted` | `uncertain`, ni `mean` ni `half` | — |
| Épuisé mais convergé | seuil atteint et `exhausted` | `converged` | — |
| Figées mêlées | figées + non figées | figées comptées dans `frozen`, hors IC et minimum | — |
| Aucune ligne | moyenne 0 | jamais `converged` | — |
| Entrée vide ou mêlée | `[]`, deux flottes ou candidats | — | `RangeError` |

</frozen-after-approval>

## Code Map

- `web/src/sim/campaign.ts:16` `Replication`, `:69` `runReplication` : ajouter `lines: number[]` (incréments de `s.demand.served` par fenêtre, la boucle les suit déjà dans `lines`). `:110` `T975`, `:113` `interval` : indice borné à 29 degrés de liberté. `replicationSeeds` réutilisé.
- `web/src/sim/convergence.ts` (nouveau) : `MIN_REPLICATIONS` (mesuré), `LAB_SECONDS` (1 800), `linesPerHour(rep)`, `converge(reps, exhausted, minimum = MIN_REPLICATIONS)` → `{ state: 'continue', n, frozen } | { state: 'converged', mean, half, n, frozen } | { state: 'uncertain', n, frozen }`.
- `web/check/frozen.mjs` : modèle à copier (un processus par réplication, journal JSONL, reprise, `templateLayout(id, 48, 32, 4, 4)`). `defaultMethod`/`controlFor` dans `sim/candidates.ts:8`.
- Tests comparant des `Replication` par `deepEqual` (`campaign.test.ts`, `candidates.test.ts`, `study.test.ts`) : doivent passer avec `lines`.
- `.agents/skills/experiment-protocol/SKILL.md:122-135` : convergence et durée « à mesurer au lot CAP-3 ».
- `docs/bmad/specs/spec-lab/SPEC.md:105` : « fixés après mesure… dans le navigateur » à aligner (minimum sous Node, durée 1 800 s, vitesse au lancement) ; ligne 96 (durée déduite du budget) à remplacer.

## Tasks & Acceptance

**Execution :**
- [x] `web/src/sim/campaign.ts` -- série `lines`, quantile au-delà de R = 30 -- base de la mesure et de la décision.
- [x] `web/check/duration.mjs` -- mode `floor` (10 800 s, relevés de lignes et de temps réel, mesure qui a conduit à la décision de durée) et mode `minimum` (10 graines à T donné), journal JSONL avec reprise -- mesure du minimum.
- [x] `.agents/skills/experiment-protocol/SKILL.md` + `docs/bmad/specs/spec-lab/SPEC.md:105` -- durée 1 800 s et son biais mesuré, minimum, règle du budget et des figées, mesures et commande -- protocole avant le code.
- [x] `web/src/sim/convergence.ts` + `convergence.test.ts` -- décision, matrice ci-dessus, indépendance à l'ordre -- CAP-3.
- [x] `docs/ARCHITECTURE.md` -- une ligne pour `sim/convergence.ts`.

**Acceptance Criteria :**
- Given une réplication de `runReplication`, then `sum(lines)` = `demand.served` en fin de run.
- Given des réplications présentées une à une à `converge`, then `converged` apparaît exactement à la première où minimum et seuil sont atteints ensemble.
- Given la mesure du minimum terminée, then le minimum codé est celui du journal, et le résultat brut est écrit dans `docs/JOURNAL.md` (« un seul run par cas », cas figés nommés).

## Implementation Notes

- Mesure du plancher faite le 19 octobre (moteur 27a4cd3 + `lines`, Node, 8 en parallèle, un seul run par cas, journal `docs/bmad/lab-plancher.jsonl`) : **aucun relevé avant 10 800 s ne tient** (la fonction rendait 10 800 s, valeur de référence qui tient par construction ; corrigé en `null` après revue). Lignes/h en durée complète n'est à ±5 % de sa valeur à 10 800 s avant ce relevé que pour skypod-flow (1 128 → 1 141). Il baisse encore après 1 800 s ailleurs : classic-back 490 → 283, classic-cross 556 → 415, autostore-two 840 → 682 (encore −9 % entre 7 200 et 10 800 s), skypod-dense 1 352 → 1 226. lifts-balanced est figé aux deux graines. Temps réel d'une réplication de 10 800 s : 5 à 6 s en Classique (trajet entier), 117 à 163 s en Skypod et AutoStore (RHCR), 296 à 349 s en Lifts. Temps par seconde simulée à peu près constant en RHCR (Skypod 13 à 15 ms/s sur toute la durée), décroissant en Classique et AutoStore (×0,3 à ×0,5 entre 300 et 10 800 s) : « coût proportionnel à T » ne tient qu'en Skypod.
- Conséquence : avec ce plancher, un lancement de 10 min ne tient pas la plage bornée par l'objectif hors Classique. Signalé à Alan avant la mesure du minimum ; décision : horizon court déclaré, T = 1 800 s (bloc figé).

## Spec Change Log

## Review Triage Log

| Constat (couche) | Verdict | Suite |
|---|---|---|
| Minimum par défaut jamais testé (vérification) | medium : tous les appels passaient `minimum` | patch : `MIN_REPLICATIONS = 2` et appel sans minimum testés |
| Séries vides, durées mêlées (vérification, aveugle, cas limites) | medium : `0/0` → NaN silencieux ; deux horizons dans un IC | patch : `RangeError` + tests |
| Graine en double (aveugle, cas limites) | medium : un doublon resserre l'IC | patch : `RangeError` + test |
| `interval` à n < 2 (cas limites) | false : `converge` exige minimum ≥ 2, `analyzeFleet` filtre déjà | rejeté |
| Plancher « 10 800 s » artefact de méthode (aveugle) | medium : le relevé de référence tient par construction | patch : `null` si seul lui tient ; textes « aucun relevé ne tient, stabilité à 3 h non démontrée » |
| Critère du minimum faible, cas sautés (aveugle, cas limites) | low : k = 2 non contredit, pas prouvé | patch : `skipped` dans le résumé (lifts-balanced), limite écrite dans le protocole |
| +73 % sans « un seul run » dans SPEC.md (aveugle) | low | patch |
| `campaign-cost.md` garde l'hypothèse 2 démentie (aveugle) | medium : le lot 5 s'y appuierait | patch : hypothèse marquée démentie hors Skypod |
| Journal non écrit (aveugle, cas limites) | medium | patch : entrée de fin de session |
| Bloc figé réécrit sans change log (aveugle) | rejeté : correctif = éditer la spec ; renégociation par Alan, consignée au journal | rejeté |
| Sortie 0 malgré des erreurs (aveugle) | low, correction directe | patch : `process.exitCode = 1` |
| Boucle `floor` non recoupée avec `runReplication` (aveugle) | false : recoupé, 245 = 245 (classic-back), 676 = 676 (skypod-dense), graine 1, 1 800 s | rejeté |
| `duration.mjs` absent d'ARCHITECTURE (aveugle) | low, ajout direct | patch |
| `TOLERANCE` en double (aveugle) | low, correction directe | patch : importé de `sim/convergence.ts` |
| Bornes `T975` à 30/31, T non multiple de 10 s (aveugle, cas limites) | low : T = 1 800 s, quantile testé à 40 | rejeté |
| Répartition des lignes par fenêtre non testée (vérification) | low : seule la somme sert | rejeté |
| Logique de résumé de `duration.mjs` non testée (vérification) | low : script de mesure ponctuel, résultats relus à la main | rejeté |
| Ligne de journal corrompue, journal d'un autre moteur, `DURATION_PARALLEL` négatif (cas limites) | low : mêmes limites que `frozen.mjs`, journaux de mesure ponctuels | rejeté |

## Verification

**Commands :**
- `node --test src/sim/convergence.test.ts src/sim/campaign.test.ts` (depuis `web/`) -- tous réussis.
- `npm test` -- aucune régression ; `npm run build` réussi.
- `node check/duration.mjs floor <journal>` puis `minimum 1800 <journal>` -- terminés sans erreur.
- Pas de `npm run check` : aucun écran touché.
