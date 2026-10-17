---
title: 'Étape Demande, lot 3 (CAP-4) — compteurs de lignes servies et en attente, lignes/h'
type: 'feature'
created: '2026-10-17'
status: 'done'
baseline_commit: '87398e63efd29c439d98551eff3854d311081b86'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-demande/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Depuis le lot 2, chaque mission de sortie sert une ligne, mais le moteur ne compte
pas les lignes servies : seul un compteur du test (`missions.test.ts`) vérifie la conservation,
et aucun débit en lignes/h n'existe. L'étape Lab en a besoin comme unité principale.

**Approach:** Le moteur compte les lignes servies à l'événement défini par `experiment-protocol`
(fin du service à la station de préparation, flux et cycle fermé) ; les lignes en attente en
dérivent (générées − servies) ; le débit en lignes/h se calcule à partir de ce compteur.

## Boundaries & Constraints

**Always:**
- Compteur dans l'état JSON (`Demand.served`), incrémenté de `r.lines.length` juste avant le
  vidage de `r.lines` en fin de service, aux deux endroits existants (cycle fermé, flux). En flux,
  un poste de sortie occupé retarde la fin du service : le compteur ne bouge qu'une fois.
- En attente = `generated − served`, lignes portées par un robot incluses (définition du protocole) ;
  aucun second compteur.
- Lignes/h = lignes servies sur [0, T] / T, T = `tick × DT` (durée complète) ; 0 à T = 0.
- Bacs/h (`completedServices`) inchangé.
- `sim/` pur et déterministe ; reprise JSON en cours de run conserve le compteur.
- Portée (décision d'Alan, option A) : moteur seul, compteur et fonctions de lecture testées
  dans `sim/sim.ts` ; campagne et Analyser restent en bacs/h jusqu'à l'étape Lab.

**Never:** affichage dans Simuler ou Concevoir (CAP-5) ; batch (CAP-3) ; refonte d'Analyser
(étape Lab) ; série de lignes dans `campaign.ts` ou son export ; mode après chauffe pour les
lignes ; `Math.random()`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Conservation | 4 architectures × flux/cycle fermé, 2 cycles par robot | à chaque pas : `generated = served + en attente` et `en attente = file + Σ r.lines` | N/A |
| Une ligne par visite | même run | `served` = somme des `r.visits` (cycle fermé et flux) | N/A |
| Poste de sortie occupé | flux, robot en `service` bloqué par le port | `served` inchangé tant que le service n'est pas terminé | N/A |
| Début de run | `tick = 0` | lignes/h = 0, en attente = taille de file | N/A |
| Déterminisme | même graine deux fois ; reprise JSON au milieu | mêmes compteurs | N/A |

</frozen-after-approval>

## Code Map

- `web/src/sim/demand.ts` -- type `Demand` : ajouter `served` (initialisé à 0 dans `createDemand`).
- `web/src/sim/sim.ts` -- fin de service l. 287-301 : `r.lines.length = 0` en cycle fermé (l. 289)
  et en flux (l. 298, après le test du port l. 294) ; à côté de `completedServices` (l. 441),
  les fonctions de lecture. Ne toucher ni au choix de ligne/bac (l. 320-345), ni à `flow.ts`
  (`shipped` compté en bout de convoyeur, il reste la mesure bacs/h en flux).
- `web/src/sim/missions.test.ts` -- l. 17-34 : remplacer le compteur local `served` par
  `s.demand.served` et ajouter les cas de la matrice.
- `web/src/sim/campaign.ts` -- ne pas toucher (décision A).

## Tasks & Acceptance

**Execution:**
- [x] `web/src/sim/demand.ts` -- champ `served` -- compteur dans l'état JSON
- [x] `web/src/sim/sim.ts` -- incrément en fin de service, lectures en attente et lignes/h -- CAP-4
- [x] `web/src/sim/missions.test.ts` -- matrice (conservation par le moteur, visites, port occupé, début, reprise) -- critère CAP-4

**Acceptance Criteria:**
- Given `npm test`, then toutes les suites réussissent, sans changement d'état des robots ni des bacs (seul l'état de la demande gagne un champ).

## Implementation Notes

- Lectures `pendingLines(s)` et `linesPerHour(s)` à côté de `completedServices` dans `sim/sim.ts`.
- Critère « robots et bacs inchangés » contrôlé hors suite : script comparant le moteur de
  87398e6 et le moteur courant (4 architectures × flux/cycle fermé, 6 robots, 6 000 pas) :
  robots, bacs, tick et sorties identiques dans les 8 cas ; servies = visites partout.
- Test « poste occupé » : caisse fictive (1e9) posée sur un poste libre, seulement en test.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| Test poste occupé : caisse fictive écrase une vraie caisse sortante (edge ×2, blind) | low → patch | possible si la caisse précédente est encore au poste ; le robot est désormais choisi avec un poste libre |
| `findIndex` à −1 dans le test | false | en flux, la station d'un robot de sortie est toujours un poste (même recherche dans `step`) ; un −1 échouerait bruyamment |
| Lignes/h : `0.1` codé en dur, formule recopiée | low → patch (`DT` importé) ; cas calculé à la main rejeté | la recopie compare à la définition du protocole, suffisant pour une division |
| Critère « robots et bacs inchangés » sans test | low, vérifié autrement | comparaison avec 87398e6 dans les 8 cas : identique (voir notes) |
| Flux : lignes comptées en station, bacs (`shipped`) en bout de convoyeur, ratio lignes/présentation mélangerait deux événements | defer | antérieur (définition du protocole) ; aucun ratio calculé dans ce lot ; consigné dans deferred-work |
| Journal et feuille de route non mis à jour | false | faits en fin de lot, avant commit |
| Sections de spec vides, numéros de ligne périmés | rejeté | correction = modifier la spec ; sections remplies en fin de lot |
| État JSON ancien sans `served` → NaN | false | aucun `State` n'est persisté ni rechargé (seuls les plans) |
| Poste occupé testé seulement sur Skypod | low, rejeté | incrément identique pour toutes les architectures ; conservation testée sur les 4 |
| `served = Σ visites` faux avec le batch | low, rejeté | vrai dans ce lot ; CAP-3 adaptera ce test |

## Verification

**Commands:**
- `node --test src/sim/missions.test.ts src/sim/demand.test.ts src/sim/flow.test.ts src/sim/invariants.test.ts` (depuis `web/`) -- expected: tous réussis
- `npm test` (depuis `web/`) -- expected: réussi ; pas de build ni de contrôle navigateur (aucune interface touchée)
