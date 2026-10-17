---
title: 'Étape Demande, lot 4 (CAP-3) — regroupement ligne/batch par référence, plafond par référence'
type: 'feature'
created: '2026-10-17'
status: 'done'
route: 'dispatch'
baseline_commit: '07b8f0892333b72c5796ac58ea1d03b867392f58'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-demande/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Chaque mission de sortie porte exactement une ligne (`r.lines.length === 1`) : le
regroupement des commandes, attribut du candidat selon la spec Demande (CAP-3), n'existe pas, et
deux candidats ne peuvent pas différer par lui.

**Approach:** Le plan porte un regroupement à deux valeurs, « une ligne par visite » ou « batch
par référence », et un plafond par référence. En batch, la mission prend, avec la plus ancienne
ligne servable, les lignes suivantes de la même référence déjà en file, jusqu'au plafond de cette
référence ; toutes voyagent avec le bac et sont servies à la fin du même service station.

## Boundaries & Constraints

**Always:**
- Réglages dans `DemandSettings` (donc sauvegardés avec le plan) : `grouping?: 'line' | 'batch'`
  et `caps?: number[]` (plafond de la référence d'indice i, 3 si absent). Champs facultatifs :
  plan sans eux = valeurs par défaut, `parseLayout` ne crée aucun champ absent.
- Regroupement par défaut : une ligne par visite (décision d'Alan) ; résultats des lots 2-3 inchangés.
- Durée du service station : 16 pas par ligne portée (décision d'Alan) ; le batch n'économise que
  les trajets. Mission sans ligne (entrée) : 16 pas, inchangé.
- Validation : `grouping` ∈ {line, batch} ; chaque plafond entier de 1 à 1 000 (borne de la
  file) ; au plus 500 entrées ; entrées au-delà du nombre de références ignorées.
- Lignes prises au moment du choix de la mission, dans la file telle qu'elle est avant les
  remplacements : la ligne choisie puis les suivantes de même référence, ordre de la file. Chaque
  ligne prise est remplacée (file pleine). Lignes réservées au robot : aucun autre robot ne les sert.
- La suite des références générées ne dépend pas du regroupement (CAP-1) ; seules les missions
  changent. Compteur `served`, conservation et lignes/h inchangés dans leur définition.
- Même chemin en flux et en cycle fermé, quatre architectures ; `sim/` pur et déterministe ;
  copie de `caps` dans `createSim` (un brouillon modifié ne touche pas le run).

**Never:** réglages dans Concevoir, affichage des lignes/h (CAP-5) ; vague ; quantités ; lignes
ajoutées en cours de trajet ou à la station ; `Math.random()`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Une ligne par visite | regroupement absent ou `line` | comportement et état identiques à 07b8f08 | N/A |
| Batch | 4 architectures × flux/cycle fermé, `batch`, peu de références | en service de sortie : 1 ≤ `r.lines.length` ≤ plafond, toutes = `bin.article` ; au moins une mission à plusieurs lignes ; conservation | N/A |
| Plafond par référence | `caps: [1, 2]` | jamais plus de 1 ligne pour la réf. 0, 2 pour la réf. 1, 3 pour les autres | N/A |
| Même demande | même graine, `line` puis `batch` | même suite de références générées ; missions différentes | N/A |
| Sauvegarde | plan `batch` + `caps` → JSON → `parseConfiguration` | relu à l'identique, champs inconnus retirés | N/A |
| Durée du service | batch, robot portant 3 lignes | `service` dure 48 pas ; 16 pas avec 1 ligne ou en entrée | N/A |
| Réglage invalide | `grouping: 'wave'`, plafond 0, 1,5 ou 1 001 | refusé | `RangeError` |

</frozen-after-approval>

## Code Map

- `web/src/sim/demand.ts` -- `DemandSettings` (+ `grouping`, `caps`), `DEFAULT_DEMAND` inchangé
  sauf décision 1 ; lecture du plafond d'une référence. `takeLine` réutilisé tel quel.
- `web/src/sim/layout.ts` -- validation l. 206-212 (ajouter regroupement et plafonds) ;
  `parseLayout` l. 346 (recopier `grouping`, `caps` s'ils existent).
- `web/src/sim/sim.ts` -- `createSim` l. 85 (copie de `demand` : copier aussi `caps`) ; prise de
  ligne l. 344 `r.lines.push(takeLine(...))` : en batch, prendre aussi les indices suivants de même
  référence (relevés avant tout `takeLine`, pris du plus grand au plus petit pour garder les
  indices valides). Ne toucher ni au choix du bac (l. 322-336), ni à la fin de service (l. 287-301).
  Fin de service l. 288 : `STATION_STEPS × max(1, r.lines.length)` ; vérifier les autres usages
  de `STATION_STEPS` (`stationStage`, rendu, tests) pour qu'ils suivent la même durée.
- `web/src/sim/missions.test.ts` -- l. 25 `r.lines.length === 1` et l. 32 « une ligne par
  visite » restent pour `line` ; ajouter les cas batch.
- `web/src/sim/demand.test.ts` -- l. 56-80 bornes et sauvegarde : ajouter regroupement et plafonds.
- `web/src/Analysis.tsx` l. 47 -- export : `plan` contient déjà `demand`, rien à faire.

## Tasks & Acceptance

**Execution:**
- [x] `web/src/sim/demand.ts` -- réglages et plafond par référence -- CAP-3
- [x] `web/src/sim/layout.ts` -- validation et relecture -- sauvegarde à l'identique
- [x] `web/src/sim/sim.ts` -- prise des lignes en batch, copie de `caps` -- CAP-3
- [x] `web/src/sim/missions.test.ts`, `demand.test.ts` -- matrice ci-dessus -- critère CAP-3

**Acceptance Criteria:**
- Given `npm test`, then toutes les suites réussissent.
- Given le moteur de 07b8f08 et le moteur courant, plan sans regroupement, when 4 architectures × flux/cycle fermé tournent 6 000 pas, then états identiques (hors champs nouveaux absents).

## Implementation Notes

- `capOf`/`DEFAULT_CAP` dans `demand.ts` ; `serviceSteps(r)` exporté de `sim.ts`, utilisé par la fin de
  service, `stationStage` et les deux interpolations de `binPosition` (transfert étalé sur la durée).
- Prise en batch : indices relevés avant toute prise, pris du dernier au premier ; `r.lines` reste
  homogène (une seule référence).
- Critère « état identique à 07b8f08 » contrôlé hors suite (comme au lot 3) : script comparant les
  deux moteurs, 4 architectures × flux/cycle fermé, 6 robots, 6 000 pas : identique dans les 8 cas.
- Implémentation par sous-agent, arrêté par Alan pendant `npm test` ; vérifications reprises ici.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| Plafonds à trous (tableau en mémoire) acceptés, sauvés en `null`, relecture refusée (edge) | low → patch | `some` saute les trous ; `Array.from(caps)` dans la validation, cas `Array(2)` ajouté au test |
| Plafonds sans batch acceptés sans effet (edge) | false | voulu : les plafonds se conservent quand on bascule le regroupement (tableau de Concevoir, CAP-5) |
| Rendu du transfert (`binPosition`, `stationStage`) non testé à plusieurs lignes (gap, blind) | medium → patch | test « transfert station en batch » : 48 pas, sommet à mi-service, continuité, étapes aux tiers |
| Critère de non-régression contre 07b8f08 sans test (blind) | low, vérifié autrement | script de comparaison, 8 cas identiques (notes) ; pas de copie de l'ancien moteur dans la suite |
| Durée du service en flux vérifiée par `>=` seulement (blind) | low, rejeté | formule unique `serviceSteps`, vérifiée à l'égalité en cycle fermé et par le test de transfert |
| Reprise JSON d'un run en batch non testée (blind) | low → patch | deux cas batch ajoutés au test de déterminisme et de reprise |
| Rendu modifié sans contrôle navigateur (blind) | low → patch | `npm run build` puis `npm run check` lancés, 0 erreur console |
| Animation du transfert étalée sur 48 pas (blind) | false | voulu : l'affichage suit la durée du service du moteur |
| ARCHITECTURE, JOURNAL, ROADMAP non mis à jour (blind) | low → patch | ARCHITECTURE corrigé ; journal et feuille de route en fin de lot |
| `DEFAULT_CAP = 3` sans source (blind) | low → patch | commentaire : décision d'Alan, spec Demande |
| Test « line » vs batch : même suite par construction (blind) | low, rejeté | c'est exactement le critère CAP-3 ; servies > visites testé dans le test batch |
| `demandSettings` appelé à chaque départ de mission (blind) | low, rejeté | une fois par mission, coût négligeable |

## Verification

**Commands:**
- `node --test src/sim/missions.test.ts src/sim/demand.test.ts src/sim/flow.test.ts src/sim/invariants.test.ts` (depuis `web/`) -- expected: tous réussis
- `npm test` (depuis `web/`) -- expected: réussi
- `npm run build` puis `npm run check` (rendu du transfert modifié) -- expected: 0 erreur console
