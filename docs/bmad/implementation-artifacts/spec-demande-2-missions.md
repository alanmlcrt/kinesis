---
title: 'Étape Demande, lot 2 (CAP-2) — missions dictées par les lignes, bac au coût d''accès le plus faible'
type: 'feature'
created: '2026-10-17'
status: 'done'
route: 'dispatch'
baseline_commit: 'd497bd44c9d9c78c91d9c3a35f0816967dd1b554'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-demande/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/realtime-3d/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Un robot inactif prend le bac `(id + retours × 31) % bacs`, quelle que soit la
référence (`sim/sim.ts` l. 315) : les commandes du lot 1 ne servent à rien et aucun débit ne
reflète une demande. Les bacs ne portent que 4 articles d'exemple.

**Approach:** Les bacs portent les N références de la demande. Chaque mission de sortie prend
la plus ancienne ligne de la file dont la référence a un bac libre, et ce bac est celui de la
référence au coût d'accès le plus faible vers la station du robot. La ligne quitte la file
(remplacée aussitôt) et voyage avec le robot jusqu'à la fin du service. Même chemin en flux et
en cycle fermé, pour les quatre architectures.

## Boundaries & Constraints

**Always:**
- Nombre de références par défaut (plan sans `demand`) = min(20, nombre de bacs) (décision
  d'Alan) ; un `demand.references` explicite reste borné par la validation existante.
- `assignArticles` répartit les bacs sur ces N références (au lieu de 4), avec les mêmes
  règles de rangement ; chaque référence a au moins un bac. Référence 0 = la plus demandée.
- Coût d'accès d'un bac vers la station `r.station` : distance de Manhattan colonne→station
  + niveau ; AutoStore : distance + nombre de bacs au-dessus dans la pile. Départage par
  identifiant de bac. Bac libre = les conditions actuelles (stocké en flux, non réservé, non
  porté, colonne libre hors ascenseurs).
- Station : règle actuelle conservée (`(id + retours) % sorties` en flux, station fixe du
  robot en cycle fermé) ; elle est fixée avant le choix du bac.
- La ligne n'est retirée de la file qu'en cas de succès de la réservation et du trajet ;
  sinon elle reste, ordre inchangé. Aucune ligne servable : attente comptée comme
  aujourd'hui (`want(false)`).
- Lignes portées par le robot dans l'état JSON (`Robot.lines: number[]`, références), vidées
  à la fin du service station ; toujours vides pour une mission d'entrée, de creusage ou de
  restitution. Renommer `serveLine` en `takeLine` (prise ≠ service).
- Coût par tentative proportionnel aux bacs des références en file, jamais file × tous les
  bacs ; cadence mesurée par `npm run check`, rapportée.
- Rendu minimal pour ne pas casser la scène : forme et couleur = référence modulo 4 ; fiche
  du robot dans Simuler : « Référence n », 1-indexée. Export du banc : champ décrivant la
  règle de choix du bac de l'architecture.

**Never:** compteurs de lignes servies, lignes/h (CAP-4) ; batch (CAP-3) ; réglages dans
Concevoir, couleurs distinctes, légende à N références (CAP-5) ; `Math.random()`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Bac présenté conforme | 4 architectures × flux/cycle fermé, 2 cycles par robot | à chaque pas en `service` d'une sortie, `bin.article` ∈ `r.lines`, `r.lines.length === 1` | N/A |
| Plus faible coût | 1 référence, plusieurs bacs libres | le bac de coût minimal (départage par id) est pris | N/A |
| Ligne non servable | plus ancienne ligne sans bac libre | une ligne plus récente servable est prise ; l'autre reste en tête | N/A |
| Ancien plan à peu de bacs | plan sans `demand`, 6 bacs | 6 références, toutes avec un bac ; cycles complets | N/A |
| Conservation | tout run | générées = file + Σ `r.lines` + lignes servies à ce jour (compteur de test) | N/A |
| Déterminisme | même graine, deux fois ; reprise JSON en cours de run | états identiques | N/A |

</frozen-after-approval>

## Code Map

- `web/src/sim/sim.ts` -- mission de sortie l. 297-326 (formule l. 315-316 à supprimer), fin de service l. 283-296 (cycle fermé l. 285, flux l. 289-296), `createSim` (bacs et `assignArticles` l. 107), type `Robot`. Ne pas toucher les missions d'entrée (`receive`), le creusage AutoStore (`autoPickup`), `admitted`, ni le temps perdu.
- `web/src/sim/demand.ts` -- `demandSettings` (défaut borné par `binCount`), `serveLine` → `takeLine`.
- `web/src/sim/articles.ts` -- `assignArticles` : remplacer `ARTICLES.length` par N ; `ARTICLES` reste le catalogue de formes.
- `web/src/sim/layout.ts` -- `binCount` (déjà partagé).
- `web/src/main.tsx` l. 46-52, 103, 136 ; `web/src/scene/assets.ts` l. 106 -- groupes d'instances par forme : indexer par `article % ARTICLES.length`.
- `web/src/Lab.tsx` l. 56 -- fiche du robot.
- `web/src/Analysis.tsx` l. 37 `manifest` -- ajouter la règle de choix du bac.
- Tests à adapter : `articles.test.ts` (inventaire sur 4 articles, `rare.bins[0].article < ARTICLES.length`), `demand.test.ts` (test « sans effet » après 300 pas : la demande change désormais les missions ; garder l'indépendance à la création et de `s.rng`).

## Tasks & Acceptance

**Execution:**
- [x] `web/src/sim/demand.ts` -- défaut min(20, bacs), `takeLine` -- décision d'Alan, nom juste
- [x] `web/src/sim/articles.ts` -- N références -- bacs porteurs de la demande
- [x] `web/src/sim/sim.ts` -- choix ligne + bac, `Robot.lines`, vidage en fin de service, formule supprimée -- CAP-2
- [x] `web/src/main.tsx`, `web/src/scene/assets.ts`, `web/src/Lab.tsx` -- forme/couleur modulo 4, fiche « Référence n » -- scène intacte
- [x] `web/src/Analysis.tsx` -- règle de choix du bac dans le manifeste -- critère CAP-2
- [x] `web/src/sim/missions.test.ts` + tests adaptés -- matrice -- critère CAP-2

**Acceptance Criteria:**
- Given le code, when on cherche `* 31`, then la formule n'existe plus dans `sim/`.
- Given `npm run build` puis `npm run check`, then 0 erreur console, captures ordinateur et mobile inspectées, cadence mesurée rapportée.

## Implementation Notes

- Mission de creusage AutoStore : la ligne est prise au choix du bac cible, donc portée pendant le
  creusage qui précède le service (`r.lines.length === 1` avec `job === 'dig'`). La garder vide
  pendant le creusage obligerait à la laisser en file, ce qui casserait « aucun bac ne sort sans
  ligne ». Vides garantis pour entrée et restitution. Écart à la lettre de *Always*, à arbitrer.
- Index `State.binsByReference` (bacs par référence, créé une fois) : chaque tentative examine au
  plus une fois chaque référence en file (`Set`), coût ≤ Σ bacs des références en file.
- `profiles.test.ts` : deux tests dépendaient de la formule supprimée (extraction profonde
  AutoStore, deux étages d'une colonne d'ascenseurs) ; ils forcent désormais la ligne en tête
  avec une référence par bac.
- `check/check.mjs`, `check/articles.mjs` : groupe d'articles = référence modulo 4, fiche
  « Référence n » ; `check/bench.mjs` vérifie `regleChoixBac` dans l'export.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| `bin-detail.png` : caméra dans un rayonnage (relevé à l'inspection des captures) | medium → patch | capture inspectée : vue bouchée ; le cadrage suit le bac porté, qui a changé avec les missions |
| Couleur des bacs (`setColorAt`, modulo 4) non vérifiée ; `check.mjs` code `% 4` en dur | low → patch | aucune assertion sur les couleurs d'instance ; trois modules différents pour le même modulo |
| Titre du test « sans effet sur la flotte » devenu faux | low → patch | la demande dicte maintenant les missions ; seul `s.rng` et l'état initial sont vérifiés |
| Robot qui porte la ligne pendant le creusage AutoStore | rejeté (correction = modifier la spec) | le creusage fait partie de la même mission de sortie (`job` passe de `dig` à `serve`) ; vider la ligne ferait sortir un bac sans ligne |
| Trajet refusé vers le bac le moins coûteux : pas d'essai du suivant | low, rejeté | conforme à la spec (ligne laissée en file), nouvel essai 10 pas plus tard, comme avant |
| Référence hors `binsByReference`, article ≥ N, références > bacs réels | false | même `demandSettings(plan)` pour la file et les bacs ; `floor(i·N/B) < N` ; `binCount` = nombre réel de bacs |
| `finishCycle` avec des lignes non vides | false | aucune mission de sortie ne se termine sans service |
| Scène modulo 4 vs fiche « Référence n » ; légende de Concevoir à 4 articles | rejeté (intention) | rendu provisoire décidé dans la spec, légende et couleurs au lot 5 ; limite consignée au journal |
| Coût par tentative, `Set` alloué | low, rejeté | une tentative tous les 10 pas par robot ; chaque référence examinée une fois, donc au plus file + bacs ; cadence `check` inchangée à 300 robots |
| `Robot.lines` tableau ; lignes servies non comptées | rejeté (spec) | tableau pour le batch (CAP-3) ; compteur au lot CAP-4 |
| Coût des ascenseurs sans la gaine | rejeté (décision d'Alan) | règle validée : trajet jusqu'à la station + niveau |
| `binRule` en texte libre ; tests à valeurs codées (19, 20, `reservedBy = 99`) ; flux à 6 bacs non testé ; `articles.mjs` renvoie 4 identifiants | low, rejetés | sans effet sur un usage courant ; correctifs hors correction directe |
| Journal, feuille de route non mis à jour | fait en fin de lot | — |

## Verification

**Commands:**
- `node --test src/sim/missions.test.ts src/sim/demand.test.ts src/sim/articles.test.ts src/sim/flow.test.ts src/sim/invariants.test.ts` (depuis `web/`) -- expected: tous réussis
- `npm test`, puis `npm run build` et `npm run check` (depuis `web/`) -- expected: réussis, 0 erreur console

**Manual checks:**
- Captures `web/check/` ordinateur et mobile : bacs et contenus visibles, fiche robot lisible.
