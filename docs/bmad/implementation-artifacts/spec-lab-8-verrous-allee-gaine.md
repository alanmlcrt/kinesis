---
title: 'Lab, CAP-8 suite : verrou par allée et par gaine, attente hors embouchure'
type: 'bugfix'
created: '2026-10-20'
baseline_commit: 'f3be6bdcd57a047a84295c0ed2234dfdb2c39fdf'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/docs/bmad/implementation-artifacts/spec-lab-7-blocages-classique-lifts.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Après le lot 7 (f3be6bd), Classique et Lifts en fenêtre, RHCR et cession restent figés sur les plans de campagne (36/36 et 18/18, `docs/bmad/lab-figees-apres.jsonl`). Diagnostic (`node check/waits.mjs`, classic-back et lifts-balanced 48 × 32, fenêtre, 25 %, graine 1) : des robots attendent sur l'embouchure d'une allée de grimpe ou à côté d'une gaine pour y entrer et bloquent la sortie du robot qui est dedans ; la rangée des embouchures sature, la cession d'un pas ne suffit plus.

**Approach :** Traiter allée de grimpe (Classique) et gaine (Lifts) comme des ressources à un seul occupant, prises au trajet engagé et rendues à la sortie (comme `s.lifts[].owner` aujourd'hui), et faire attendre les robots hors de leurs embouchures ; prototyper, mesurer, garder ce que la mesure justifie.

## Boundaries & Constraints

**Always :**
- Déterministe, `sim/` pur, aucun conflit (invariants pas à pas), trajet entier inchangé (`check/fingerprint.mjs` identique : les règles ne s'appliquent qu'en fenêtre, RHCR, cession).
- Mesure avant (copie `git archive` de HEAD) / après par `check/frozen.mjs`, un seul run par case, figées **et bacs servis** par profil et pilotage au journal (le verrou peut réduire le débit : son coût est rapporté, jamais caché).
- Les 12 petits cas du lot 7 et la gaine de 8 niveaux restent non figés ; le cas figé CAP-4 de `campaign.test.ts` reste un cas figé reproductible (remplacé s'il se débloque).

**Never :**
- Skypod ou AutoStore pires qu'avant (figées ou bacs) ; nouvelle méthode de pilotage ; modification de `launch.ts`, `convergence.ts`, de l'écran ; garantie d'absence de blocage revendiquée.

**Décisions (déléguées à Claude par Alan, « tu tranches seul ») :**
- **V1, verrou d'allée (Classique)** : allée = composante connexe (4-voisinage) de cases `column` ; un seul robot planifie dans une allée à la fois ; pris au `commit` d'un trajet qui y entre, rendu quand le robot termine un trajet hors de l'allée ; un trajet ne traverse pas une allée tenue par un autre.
- **V2, attente hors embouchure** : jamais d'arrêt (fin de préfixe, `terminalSafe`) sur une case voie voisine d'une allée (Classique) ou d'une cabine (Lifts), hors but.
- **V3, horizon des Lifts** : hypothèse à vérifier, R8 a échoué au lot 7 parce qu'attente hors embouchure + traversée + sortie dépassent 8 déplacements ; `controlFor` porte l'horizon des Lifts à `max(8, ceil(niveaux × liftSteps / 10) + 4)` (≤ 32) ; `check/frozen.mjs` utilise `controlFor` pour mesurer la configuration du Lab (avant comme après, même script).
- Une règle sans effet mesuré est retirée, chiffre au journal. Si V1 à V3 laissent Classique ou Lifts figés sur la campagne : diagnostic `check/waits.mjs` au journal, lot partiel, pas de règle supplémentaire.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Allée tenue | A dans l'allée, B veut y entrer | B attend hors embouchure ; A sort ; B entre | — |
| Allée libre | aucun robot dans l'allée | entrée sans attente | — |
| Gaine | robots des deux côtés de la gaine | aucun arrêt à côté de la cabine hors but | — |
| Trajet entier | 8 modèles | empreinte identique | — |
| Campagne | `check/frozen.mjs` | figées Classique + Lifts en baisse ; bacs par profil rapportés | — |

</frozen-after-approval>

## Code Map

- `web/src/sim/control.ts` -- `shaftFree` (l. 45, modèle du verrou), `commit` (l. ~270, prise de la cabine), `terminalSafe` dans `windowPath` (arrêts interdits : colonne, cabine R7), voisins filtrés de `windowSearch` et de la recherche fenêtre (`shaftFree` y est appliqué), `clear` (pas de côté : exclure allées tenues et embouchures si besoin).
- `web/src/sim/sim.ts` -- `step` : libération des cabines en fin de trajet (`lift.owner = -1` quand le trajet finit hors de la cabine) ; même endroit pour rendre l'allée. `s.lifts` sérialisable dans l'état ; un verrou d'allée peut vivre dans l'état (sérialisable) ou se déduire de `s.occupied`/trajets — au choix, déterministe.
- `web/src/sim/candidates.ts:10` -- `controlFor` (horizon des Lifts) ; utilisé par `main.tsx` et le Lab.
- `web/check/frozen.mjs:22` -- horizon 8 en dur, à remplacer par `controlFor`.
- `web/check/waits.mjs` -- diagnostic d'un figement ; `web/check/fingerprint.mjs` -- empreinte du trajet entier.
- `web/src/sim/control.test.ts` -- invariants `checked`, 12 petits cas du lot 7, gaine de 8 niveaux.

## Tasks & Acceptance

**Execution :**
- [x] Mesure « avant » : `check/frozen.mjs` (avec `controlFor`) sur une copie `git archive` de HEAD → `docs/bmad/lab-verrous-avant.jsonl`.
- [x] `web/src/sim/control.ts`, `sim.ts`, `candidates.ts` -- V1 à V3, prototypes mesurés sur la campagne réduite Classique + Lifts puis complète.
- [ ] (sans objet : V1 et V2 retirés sur mesure) `web/src/sim/control.test.ts` -- V1 (deux robots, une allée : jamais deux robots dans l'allée hors trajet entier), V2 (aucun arrêt sur embouchure hors but, pas à pas), cas de campagne débloqué si possible à coût de test raisonnable.
- [x] Mesure « après » → `docs/bmad/lab-verrous-apres.jsonl` ; empreinte du trajet entier identique.
- [x] `.agents/skills/experiment-protocol/SKILL.md` (règles gardées, chiffres), `docs/ARCHITECTURE.md` (verrou d'allée dans `control.ts`/`sim.ts`).

**Acceptance Criteria :**
- Given la campagne avant/après, then le journal donne figées et bacs par profil et pilotage, Classique + Lifts figées en baisse, Skypod et AutoStore pas pires.
- Given `npm test`, then tous les tests passent, dont V1 et V2 sous invariants.

## Implementation Notes

- **Lot partiel : aucune règle gardée**, `web/src/sim/` identique à f3be6bd. Seul changement de code : `check/frozen.mjs` mesure le pilotage du Lab (`controlFor` du dossier mesuré, horizon écrit dans chaque ligne du journal).
- Prototypes (retirés) : V1 = composantes 4-connexes de cases `column` en Classique, propriétaire dans l'état (`aisle`, `aisles`), pris au `commit` hors trajet entier, rendu en fin de trajet hors de l'allée, voisins filtrés dans `windowPath` (fenêtre et RHCR), allées et embouchures exclues des pas de côté de `clear` ; V2 = `terminalSafe` refuse les cases hors allée/cabine voisines d'une allée (Classique) ou d'une cabine au même niveau (Lifts), hors but ; V3 = `controlFor` Lifts `min(32, max(8, liftSteps / 5, ceil(niveaux × liftSteps / 10) + 4))` (10 sur lifts-balanced 48 × 32 à 4 niveaux).
- Campagne réduite (Classique back + cross et Lifts, fenêtre/RHCR/cession, 25/60/100 %, graines 1 et 2, 1 800 s, un seul run par case, `docs/bmad/lab-verrous-prototypes.jsonl`) — figées Classique /36 (bacs), Lifts /18 (bacs) : HEAD 36 (1 304), 18 (136) ; V1+V2+V3 36 (951), 17 (130) ; V1+V2 Classique + V3 36 (951), 18 (81) ; V1+V3 36 (533), 18 (81) ; V2+V3 36 (1 275), 17 (130) ; V3 seul 36 (1 304), 18 (81). Classique : V1 et V2 sans effet sur les figées, bacs en baisse → retirés. Lifts : V3 seul fait perdre des bacs (136 → 81) ; V2 Lifts + V3 débloque 1 case sur 18 (RHCR 25 % graine 1, 56 bacs) mais refige 4 des 6 petits cas Lifts du lot 7 à 600 s (horizon 8 ou 9 ; encore 1 à 2 sur 6 avec un horizon de 11 à 16), contrainte « petits cas non figés » violée → retiré, et V3 avec lui (sans effet utile seul).
- Petits cas du lot 7 (600 s) avec V1 à V3 : 5/12 figés (Classique fenêtre graine 2 à 174,1 s : robot à côté de l'embouchure haute d'une allée de 9 cases, but au bas, 1 + 9 déplacements > horizon 8, arrêt interdit sur l'embouchure ; 4 Lifts). V1 seul : 5 Classique sur 6 figés (A tenant l'allée attend que C quitte l'embouchure, C attend le verrou ; hors blocage mutuel au sens de R6).
- Diagnostic (`check/waits.mjs`, HEAD) : classic-back 48 × 32 fenêtre 25 % graine 1 : 53 robots, 38 bloqués, dernière ligne à 342,1 s, robots au travail au fond d'allées de 27 cases qui ne peuvent pas sortir en 8 déplacements sans arrêt en colonne, rangée des embouchures basse saturée ; avec V1+V2 : 48 bloqués, dernière ligne à 226,6 s. lifts-balanced fenêtre 25 % graine 1 : 36 robots, 33 bloqués, dernière ligne à 446,6 s, cycle entre un robot au niveau 3 qui veut descendre et un robot au sol qui veut monter, autour de la gaine (0, 0), seules cases d'accès voies, voisines parking.
- Diagnostic hors règle (non gardé, aucune règle ajoutée) : horizon 32 sans V1 à V3 sur Classique : classic-cross 18 → 5 figées (bacs 913 → 7 404), classic-back 18 → 18 (391 → 934). L'allée plus longue que l'horizon semble le mécanisme principal en Classique ; piste à décider par Alan (horizon du Classique hors trajet entier, hors V3 tel qu'écrit).
- Campagne complète (`check/frozen.mjs`, 192 cases) : avant (`git archive` de f3be6bd, `docs/bmad/lab-verrous-avant.jsonl`) 56/192, identique case par case à `lab-figees-apres.jsonl` ; après (code final, `lab-verrous-apres.jsonl`) 56/192, identique case par case (même moteur). Critère « Classique + Lifts figées en baisse » non atteint.

## Spec Change Log

## Review Triage Log

Revue en ligne par Claude, sans les trois couches : diff de code limité à `web/check/frozen.mjs` (9 lignes, `controlFor` du dossier mesuré, horizon écrit au journal), `sim/` identique octet pour octet à f3be6bd. Aucun constat.

## Verification

**Commands :**
- `node --test src/sim/control.test.ts src/sim/campaign.test.ts src/sim/rhcr.test.ts` (depuis `web/`) -- réussis.
- `npm test` -- aucune régression ; `FINGERPRINT_METHODS=whole node check/fingerprint.mjs <copie avant>/web/src/sim` -- identique.
- `node check/frozen.mjs <sim> <journal>` avant/après -- table au journal.
