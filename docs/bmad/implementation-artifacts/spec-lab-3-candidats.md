---
title: 'Lab, lot 3 : candidats (CAP-2)'
type: 'feature'
created: '2026-10-19'
status: 'done'
baseline_commit: '8adde91d052a5392aed88be2831c8a017014a931'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Le Lab doit faire tourner 1 à 3 candidats (plans enregistrés complets) sous une même demande. Aujourd'hui, un plan enregistré perd son pilotage (`NamedPlan = { name, layout }`), et rien ne prépare les candidats : demande commune, contrôle des contraintes du cahier, élimination motivée.

**Approach:** Le pilotage est enregistré avec le plan, et un plan ancien sans pilotage reçoit le pilotage par défaut de sa technologie. Un module pur `sim/candidates.ts` prend un cahier minimal et 1 à 3 candidats. Il renvoie, pour chacun, soit une exécution prête (plan dont la demande est remplacée par celle du cahier, et pilotage), soit un motif d'élimination. La moteur et la campagne ne changent pas, ni l'écran : le motif sera affiché au lot 6.

## Boundaries & Constraints

**Always :**
- Le cahier remplace profil, références, part chaude, part de demande et file. Le regroupement (`grouping`) et les plafonds (`caps`) restent ceux du candidat.
- Il y a trois motifs d'élimination, vérifiés avant tout changement du plan, et le candidat éliminé n'est jamais simulé. (1) Les emplacements (`storageSlots`) sont moins nombreux que le stock à loger. (2) L'emprise (`footprint`) dépasse la surface max. (3) Les bacs (`binCount`) sont moins nombreux que les références du cahier. Chaque motif donne les deux nombres comparés.
- Stock à loger et surface max sont facultatifs : s'ils sont absents, ils n'éliminent rien.
- Les graines sont fournies par l'appelant, communes à tous les candidats (`replicationSeeds`). La suite de lignes dépend seulement de la graine et des réglages du cahier.
- Le pilotage par défaut est trajet entier en Classique et RHCR ailleurs, comme au chargement dans `main.tsx`. L'horizon vaut max(8, `liftSteps`/5).
- `sim/` reste pur et déterministe.

**Never :**
- Ni écran ni affichage du motif : ils viennent au lot 6 (CAP-1/6/7).
- Pas d'objectif, de flotte, de plage de robots, de convergence ou de verdict (CAP-3/5).
- Ne pas modifier `study.ts`, `Analysis.tsx` ni `campaign.ts`.
- Ne pas ramener les références du cahier au nombre de bacs : cela changerait la demande commune.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Nominal | 2 candidats valides, cahier 20 références | 2 exécutions ; même suite de lignes, graine par graine ; `grouping` et `caps` conservés | — |
| Stock | stock 600, candidat à 512 emplacements | éliminé : « 512 emplacements pour 600 à loger » | — |
| Surface | surface max 1000, emprise 1536 | éliminé : motif avec les deux nombres | — |
| Références | 300 références, candidat à 256 bacs | éliminé : motif avec les deux nombres | — |
| Nombre | 0 ou 4 candidats, noms vides ou en double | — | `RangeError` |
| Cahier invalide | références 0, profil inconnu | — | `RangeError` (règles de `validateLayout`) |
| Plan ancien | entrée enregistrée sans `method` | pilotage par défaut de sa technologie | — |
| Pilotage inconnu | `method: 'x'` enregistré | entrée ignorée, avertissement « illisibles » | — |

</frozen-after-approval>

## Code Map

- `web/src/preferences.ts` : `NamedPlan`, `loadPlans` et `savePlans`. Ajouter `method`, lu avec une valeur par défaut, et écrit à l'enregistrement.
- `web/src/preferences.test.ts` : les tests des plans nommés comparent par `deepEqual`, à mettre à jour avec `method`.
- `web/src/Editor.tsx:230` `savePlan` : enregistrer `method: pilot` (le pilotage affiché, déjà forcé à `whole` en Classique).
- `web/src/main.tsx:402` : le défaut de pilotage est en ligne. Le remplacer par la fonction partagée.
- `web/src/sim/demand.ts` : `DemandSettings`, `createDemand(seed, layout)`. La suite ne dépend que de la graine et de `demandSettings` ; à réutiliser sans le modifier.
- `web/src/sim/layout.ts` : `storageSlots`, `footprint`, `binCount`, `validateLayout` (valide `demand`), `Configuration['method']`.
- `web/src/sim/control.ts` : `Control`, `DEFAULT_CONTROL`.
- `web/src/sim/campaign.ts` : `replicationSeeds` et `runReplication(layout, fleet, seed, seconds, configuration, control)`, consommateurs des exécutions. Ne pas modifier.

## Tasks & Acceptance

**Execution :**
- [x] `web/src/sim/candidates.ts` : créer le module. Il contient `defaultMethod(layout)` et `controlFor(layout, method)`, le type `Brief` (réglages de demande sans `grouping` ni `caps`, plus `stock?` et `surface?`), et `prepareCandidates(brief, candidates)`. Ce dernier renvoie `{ name, layout, control } | { name, reason }` dans l'ordre reçu. Il valide d'abord le nombre (1 à 3) et les noms. Il valide ensuite le cahier, avant toute élimination, avec les règles de demande de `validateLayout` (profil, 1 à 500 références, part chaude, file) et des entiers positifs pour le stock et la surface. Un cahier invalide lève une erreur même si tous les candidats seraient éliminés.
- [x] `web/src/sim/candidates.test.ts` : couvrir la matrice. Même suite de lignes : pour chaque graine, `createDemand` sur chaque plan préparé, puis N `takeLine` identiques. Un éliminé n'a ni `layout` ni `control`. Ajouter l'immuabilité des plans reçus.
- [x] `web/src/preferences.ts` et `preferences.test.ts` : `method` relu et gardé ; plan ancien → défaut ; méthode inconnue → entrée ignorée.
- [x] `web/src/Editor.tsx` et `main.tsx` : enregistrer `pilot`, utiliser `defaultMethod`.
- [x] `docs/ARCHITECTURE.md` : une ligne pour `sim/candidates.ts`.

**Acceptance Criteria :**
- Given deux plans enregistrés depuis Concevoir avec deux pilotages différents, when ils sont relus par `loadPlans`, then chacun garde son pilotage.
- Given les exécutions de `prepareCandidates`, when elles passent dans `runReplication` avec la même graine, then aucune erreur, et les lignes tirées sont identiques d'un candidat à l'autre.

## Verification

**Commands :**
- `node --test src/sim/candidates.test.ts src/preferences.test.ts` (depuis `web/`) : tous réussis.
- `npm test` : aucune régression.
- `npm run build` : réussi (Editor et main touchés). Pas de `npm run check` : comportement visible inchangé, hormis le pilotage enregistré, couvert par le test de `preferences`.

## Implementation Notes

- `validateDemand(demand, bins = Infinity)` extrait de `validateLayout` (`sim/layout.ts`) pour valider le cahier sans plan ; mêmes règles et messages. Hors Code Map, choix de l'implémentation.
- `controlFor` ne force pas `whole` en Classique : l'éditeur le fait déjà (`pilot`), et un plan ancien sans pilotage reçoit `whole`.

## Review Triage Log

Revue à trois couches (Blind Hunter, Edge Case Hunter, Verification Gap) sur le diff depuis `8adde91`.

| Constat | Verdict | Preuve / suite |
|---|---|---|
| Classique enregistré ou candidat avec fenêtre/RHCR/cession accepté (BH, ECH ×2, VG) | low, rejeté | Inatteignable par l'interface : Concevoir force `whole` (`Editor.tsx:243`), plan ancien → `whole`. Il faudrait éditer `localStorage` à la main ; la correction ajouterait une garde. |
| `Candidate.method` non validé dans `prepareCandidates` (BH, ECH) | false | Les candidats viennent de `loadPlans`, qui rejette une méthode inconnue ; une méthode invalide échoue bruyamment dans `validateControl` à la création de la simulation. |
| Plafonds `caps` du candidat appliqués aux références du cahier (BH, ECH) | low, rejeté (voulu) | Décision gelée de la spec Lab : « regroupement et plafonds restent ceux du candidat ». `capOf` indexe par rang de popularité ; un tableau plus long est sans effet. Signalé à l'utilisateur (ambiguïté de `SCOPE.md`). |
| Horizon recopié dans `main.tsx:427` (BH) | false | Il part volontairement de `sim.control.horizon` : on change de plan sans perdre l'horizon courant. Pas le même calcul que le défaut. |
| `ARCHITECTURE.md` : « `controlFor` partagé avec main.tsx et preferences.ts » inexact (BH) | low, patch | Correction directe du texte. |
| `METHODS` de `preferences.ts` non typé (BH) | low, patch | Renommer une méthode dans `control.ts` rendrait les plans « illisibles » sans erreur de compilation ; typage direct. |
| Message « au plus le nombre de bacs du plan » pour un cahier sans plan (BH) | low, patch | Message affiché au lot 6 pour le cahier ; parenthèse conditionnelle. |
| Un candidat invalide fait échouer toute la préparation (BH) | false | Après application du cahier, `references ≤ bins` est garanti et le reste du plan a déjà été validé par `loadPlans`. |
| Ordre des motifs non épinglé ; `method: null`/`1` dans `loadPlans` (BH, VG) | low, rejeté | Ordre non spécifié et sans conséquence nommée ; `null` → défaut, `1` → entrée ignorée (code relu). |
| Pilotage enregistré depuis Concevoir jamais vérifié (VG, pré-vérifié) | medium, patch | Assertion de `.method` ajoutée à `check/demand.mjs`. |
| Nom renvoyé non nettoyé alors que l'unicité porte sur le nom nettoyé (ECH) | low, patch | `names[i]` renvoyé. |
| Plan TypeError sur un plan malformé (ECH) | false | Entrée inatteignable : les plans viennent de `parseLayout`. |
| Défaut de pilotage dupliqué dans l'éditeur (ECH) | false | `Editor.tsx:243` force `whole` en Classique, ce n'est pas le défaut d'un plan sans pilotage. |
| Journal et feuille de route absents du diff (BH) | false | Faits en fin de session (contrat AGENTS.md). |
