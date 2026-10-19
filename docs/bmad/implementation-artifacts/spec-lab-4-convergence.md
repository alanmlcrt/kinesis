---
title: 'Lab, lot 4 : convergence (CAP-3)'
type: 'feature'
created: '2026-10-19'
status: 'ready-for-dev'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Le Lab doit décider seul combien de réplications faire pour une flotte d'un candidat : assez pour une demi-largeur d'IC 95 % ≤ 5 % de la moyenne en lignes/h, jamais moins qu'un minimum, jamais au-delà d'un plafond ; sinon « incertain », sans chiffre. Aujourd'hui une réplication ne porte aucune série de lignes (seulement des bacs), et minimum, plafond et durée simulée ne sont pas fixés (« à mesurer au lot CAP-3 »).

**Approach :** (1) Une réplication enregistre aussi ses lignes servies par fenêtre de 10 s. (2) Une fonction pure de `sim/` lit les réplications déjà faites d'un point (candidat × flotte) et répond : continuer, convergé (moyenne et demi-largeur en lignes/h) ou incertain. (3) Durée réelle d'une réplication mesurée, puis minimum, plafond et durée simulée écrits dans `experiment-protocol` avant d'être codés.

## Boundaries & Constraints

**Always :**
- Lignes/h en durée complète : lignes servies sur [0, T] / T (défaut d'`experiment-protocol`).
- IC 95 % Student (`interval`), sur les réplications non figées seulement (`frozenSince` absent).
- Convergé seulement si non figées ≥ minimum et demi-largeur ≤ 5 % de la moyenne ; moyenne nulle ou toutes figées : jamais convergé.
- Plafond atteint sans convergence : « incertain », ni moyenne ni demi-largeur dans le résultat.
- Ordre des réplications sans effet sur la décision (rangées par graine, `replicationSeeds`).
- `sim/` pur et déterministe ; valeurs du protocole écrites dans `experiment-protocol` avant le code qui les utilise.

**Never :**
- Pas de verdict, de plage de robots ni d'objectif (lot 5), pas d'écran ni de Worker (lot 6).
- Ne pas modifier `study.ts` ni `Analysis.tsx` (remplacés au lot 6) ; ne pas changer `served` (bacs) ni `analyzeFleet`.
- Aucune valeur de minimum, de plafond ou de durée estimée : seulement mesurée.

**Décisions d'Alan (19 octobre) :**
- Plafond en nombre de réplications (déterministe), valeur choisie d'après la durée réelle mesurée.
- Réplications figées : consomment le plafond, ne comptent pas dans le minimum ni dans l'IC.
- Durée réelle mesurée sous Node, un processus par réplication (comme `check/frozen.mjs`) ; écart à la lettre « dans le navigateur » de la spec Lab assumé, écrit dans `experiment-protocol`.
- Campagne CAP-8 « après » interrompue pendant la mesure, relancée ensuite depuis son journal.
- Durée simulée : 8 modèles prêts, flotte à 60 % de la capacité, pilotage par défaut, graines 1 et 2 ; lignes/h relevés à 1 800, 3 600, 7 200 et 10 800 s d'une même réplication ; durée retenue = la plus courte dont lignes/h reste à ±5 % de la valeur à 10 800 s sur tous les cas non figés.
- Lenteur du pilotage fenêtre/RHCR/cession jugée inexploitable : à corriger dans un lot dédié avant les campagnes du Lab, hors de ce lot. Ordre choisi (option b) : ce lot attend le lot d'optimisation, pour mesurer minimum et plafond sur le moteur rapide.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Convergente | séries peu dispersées, k = minimum non figées | `converged` dès k, pas à k − 1 | — |
| Sous le minimum | demi-largeur déjà ≤ 5 % mais k < minimum | `continue` | — |
| Non convergente | dispersion forte jusqu'au plafond | `uncertain`, aucun chiffre | — |
| Figées | réplications figées mêlées | exclues de l'IC (règle Q2 ci-dessous) | — |
| Aucune ligne | moyenne 0 | jamais `converged` | — |
| Entrée vide ou flottes mêlées | `[]`, deux flottes | — | `RangeError` |

</frozen-after-approval>

## Code Map

- `web/src/sim/campaign.ts:22` `Replication` ; `:69` `runReplication` : ajouter `lines: number[]` (incréments de `s.demand.served` par fenêtre), à côté de `served` (bacs) inchangé. `interval` (`:113`, Student, R de 2 à 30) et `replicationSeeds` réutilisés tels quels. `T975` limite R à 30 : plafond > 30 → étendre la table.
- `web/src/sim/convergence.ts` (nouveau) : `MIN_REPLICATIONS`, `MAX_REPLICATIONS`, `LAB_SECONDS` (valeurs mesurées) et `converge(reps)` → `{ state: 'continue' } | { state: 'converged', mean, half, n, frozen } | { state: 'uncertain', n, frozen }`.
- `web/src/sim/campaign.test.ts`, `candidates.test.ts`, `study.test.ts` : comparent des `Replication` par `deepEqual` ; vérifier qu'ils passent avec `lines`.
- `web/src/replication.worker.ts` : renvoie la réplication entière, rien à changer.
- `web/check/frozen.mjs` : modèle de script de mesure (un processus par réplication, journal JSONL, reprise).
- `.agents/skills/experiment-protocol/SKILL.md:122-135` : convergence et durée « à mesurer au lot CAP-3 », à compléter avec les valeurs et leur mesure.

## Tasks & Acceptance

**Execution :**
- [ ] `web/check/duration.mjs` -- mesure (décisions ci-dessus) : durée réelle par réplication et lignes/h aux durées testées, journal JSONL -- fixe durée, minimum et plafond sur une mesure.
- [ ] `.agents/skills/experiment-protocol/SKILL.md` -- écrire durée, minimum, plafond, règle des figées et la mesure qui les justifie -- protocole avant le code.
- [ ] `web/src/sim/campaign.ts` -- série `lines` dans `Replication` -- lignes/h recalculable depuis l'export.
- [ ] `web/src/sim/convergence.ts` + `convergence.test.ts` -- décision et matrice ci-dessus, déterminisme, indépendance à l'ordre.
- [ ] `docs/ARCHITECTURE.md` -- une ligne pour `sim/convergence.ts`.

**Acceptance Criteria :**
- Given les réplications d'une flotte qui converge, when on les présente une à une à `converge`, then la décision passe à `converged` exactement à la première réplication où minimum et seuil sont atteints ensemble.
- Given une flotte qui ne converge pas, when le plafond est atteint, then `uncertain` sans `mean` ni `half`.
- Given une réplication de `runReplication`, then `sum(lines)` = `demand.served` en fin de run.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands :**
- `node --test src/sim/convergence.test.ts src/sim/campaign.test.ts` (depuis `web/`) -- tous réussis.
- `npm test` -- aucune régression ; `npm run build` réussi.
- Pas de `npm run check` : aucun écran touché.
