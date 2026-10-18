---
title: 'Étape Lab, lot 2 (CAP-8) — règles de sécurité du pilotage contre les figements'
type: 'feature'
created: '2026-10-18'
status: 'in-review'
baseline_commit: '58c063f0b3d017fbd16dfc2f454d9e153dfe19c1'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Les pilotages fenêtre, RHCR et cession se figent souvent (balayage du 17 octobre :
Classique et AutoStore dans tous les runs, Skypod en cession 4 sur 22). Quatre mécanismes ont
été diagnostiqués sur des états figés reproductibles :
- (A) AutoStore : toute la grille est « colonne », or un arrêt intermédiaire sur une colonne est
  interdit, donc aucun but à plus de 8 déplacements n'est atteignable ;
- (D) RHCR coupe le trajet au premier sommet tenable, qui peut être une attente sur place ;
  combiné à la cession, deux robots oscillent sans fin (Skypod dense, cession, 53 robots, graine 1) ;
- (E) échange de places : deux robots arrêtés visent chacun la case de l'autre (AutoStore) ;
- Classique et Lifts : embouchures d'allées et de gaines engorgées.

**Approach:** Décision d'Alan (18 octobre) : règles générales d'abord. Quatre règles dans
`sim/control.ts`, prototypées et mesurées sur une copie du moteur. Classique et Lifts en fenêtre ou
RHCR restent des figements connus : le Lab les marque « figées ». Mesure avant/après du taux de
réplications figées sur les plans prêts, avec un script reproductible.

## Boundaries & Constraints

**Always:**
- R1 : l'interdiction de s'arrêter sur une case `column` autre que le but ne s'applique pas en
  AutoStore (pas d'accès de grimpe à libérer : les robots roulent au sommet).
- R2 : RHCR et cession ne coupent jamais le trajet sur une attente sur place : le premier sommet
  tenable retenu est le premier atteint *après* avoir quitté la case de départ.
- R3 : une cession n'est retenue que si le trajet obtenu par le demandeur le fait quitter sa case.
- R4 : en fenêtre et RHCR, cession seulement en blocage mutuel : le trajet libre du bloqueur vers
  son but passe par la case du demandeur. Cession inchangée par ailleurs ; trajet entier inchangé.
- Aucun conflit introduit (jamais deux robots sur une case, réservations respectées) ; `sim/` pur
  et déterministe ; ordre strict des cessions conservé (jamais de cession tour à tour).
- Mesure (décision d'Alan) : 8 modèles prêts de Concevoir (sol 48 × 32, 4 niveaux, 4 stations)
  × 4 pilotages × flottes à 25/60/100 % de la capacité × graines 1 et 2, 1 800 s simulées,
  critère de figement du lot 1, avant (copie de 58c063f) et après. Protocole écrit dans
  `experiment-protocol` avant la mesure ; chiffres bruts dans le journal, sans extrapolation.
- Aucune garantie d'absence de blocage revendiquée.

**Never:** réservation verticale d'un seul tenant (Lifts), verrou de sens dans les allées
(Classique), interdiction d'arrêt aux embouchures (prototypée, sans déblocage mesuré) ; nouveau
pilotage ; changement d'horizon ou de budget ; affichage.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| A (prototype) | AutoStore grille 20×16, 6 niveaux, 4 ports, fenêtre, 7 robots, graine 1 | non figé (prototype : 312 lignes en 1 h, avant 12) | N/A |
| E (prototype) | même plan, RHCR, 17 robots, graine 2 | non figé (prototype : 566 lignes en 1 h) | N/A |
| D (prototype) | Skypod dense 40×22, 6 niveaux, 4 stations, cession, 53 robots, graine 1, 1 800 s | non figé (prototype : 1 177 lignes en 1 h, avant 513 et figé) | N/A |
| Trajet entier | tout plan | même état pas à pas qu'avant (aucune règle ne le touche) | N/A |
| Invariants | suites existantes | réussies, conflits nuls | N/A |

</frozen-after-approval>

## Code Map

- `web/src/sim/control.ts` -- `terminalSafe` (l. 121-128) : R1 ; troncature adaptative (l. 141-146,
  `if (terminalSafe(time * cells + previous))`) : R2 (`previous !== from`) ; `route` (l. 191) :
  `clear` appelée pour tout pilotage hors trajet entier, en mode mutuel hors cession (R4) ;
  `clear` (l. 214-244) : R3 (`path.every((n) => n === from)` refusé) et R4 (après les gardes
  existantes, `search(s, c, b.goal, false, spend)` puis remontée des parents : `from` sur ce trajet).
  Prototype complet : copie du moteur dans le scratchpad de la session (déjà mesuré, ci-dessus).
- `web/src/sim/control.test.ts`, `rhcr.test.ts`, `invariants.test.ts` -- tests existants du pilotage :
  les adapter seulement si une attente de comportement change, jamais pour masquer un conflit.
- `web/check/frozen.mjs` -- script de mesure déjà écrit (non commité) : `node check/frozen.mjs
  [dossier sim/]`, un processus par réplication, JSON trié. Mesure « avant » lancée sur une copie de
  58c063f (`git archive`) ; ne pas pointer la mesure sur `src/sim` pendant qu'on le modifie.
- `.agents/skills/experiment-protocol/SKILL.md` -- section Lab : protocole de la mesure CAP-8.

## Tasks & Acceptance

**Execution:**
- [x] `.agents/skills/experiment-protocol/SKILL.md` -- protocole de la mesure avant/après -- avant le code
- [x] `web/src/sim/control.ts` -- R1 à R4 -- CAP-8
- [x] `web/src/sim/control.test.ts` -- un test de régression par mécanisme (A, D, E), sur le cas reproductible le moins coûteux mesuré -- critère CAP-8
- [ ] `web/check/frozen.mjs` -- mesure « après » sur `src/sim` modifié ; comparer à la mesure « avant » -- critère CAP-8

**Acceptance Criteria:**
- Given les mesures avant et après, when on compte les réplications figées, then le taux baisse, les
  conflits restent nuls, et les chiffres bruts (par modèle et pilotage) sont dans le journal.
- Given `npm test`, then toutes les suites réussissent.

## Implementation Notes

- R1 à R4 dans `control.ts` : le prototype du scratchpad, sans l'interdiction d'arrêt aux embouchures
  ni dans les gaines (exclues par la spec).
- Cas mesurés, copie de 58c063f contre code modifié : A (AutoStore 20×16, fenêtre, 7 robots, graine 1)
  figé depuis 206 s, 12 lignes en 1 h → non figé ; D (Skypod dense 40×22, cession, 53 robots,
  graine 1, 1 800 s) figé depuis 1 522,1 s → non figé ; E (AutoStore, RHCR, 17 robots, graine 2)
  figé depuis 682 s → non figé, avec cession mutuelle. Trajet entier : empreinte de l'état complet
  identique avant/après sur les 8 modèles (32 × 20, 12 robots, 3 000 pas, graine 1).
- R3 ne peut plus se déclencher avec R2 : les recherches ne retiennent qu'un sommet strictement plus
  proche du but, et R2 ne coupe jamais sur la case de départ. Gardé comme filet (règle de la spec),
  sans test possible ; à retirer si Alan le souhaite.
- Test du lot 1 « réplication figée » : le cas AutoStore ne se fige plus (R1) ; remplacé par
  Classique 20×16, 4 niveaux, 2 stations, fenêtre, 3 robots, graine 1, figé depuis 147,9 s.
- Tests ajoutés : A, D, E (A et E sous contrôle d'invariants pas à pas, tous profils), R2 (coupe en
  RHCR), R4 (bloqueur non mutuel : aucune cession ; mutuel : cession). D ≈ 130 s sous charge.
- Mesure avant/après (`check/frozen.mjs`, 192 runs par côté) : en cours au commit du code. « Avant »
  sur une copie `git archive` de 58c063f ; « après » relancée sur le code commité quand « avant » finit.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| `frozen.mjs` : `JSON.parse` sans protection, lignes d'erreur sans `fleet` (tri NaN), erreurs comptées dans le total (blind, edge ×4, verif) | medium → patch | une sortie parasite perd tout le balayage ; une erreur fait baisser le taux de figement |
| R3 non épinglé par un test (verif, mutation) | medium → patch | retour arrière de la ligne : toutes les suites restent vertes |
| Filtre mutuel R4 non épinglé (verif, mutation) | medium → patch | suppression du bloc `if (mutual)` : toutes les suites restent vertes |
| Test D ne protège pas R2 seul (verif, mutation) | low → patch | échoue seulement avec R2 et R3 retirés ensemble |
| Plans A et E jamais passés aux contrôles d'invariants (verif, blind) | medium → patch | « aucun conflit introduit » exigé par la spec |
| Unités « bacs » au lieu de « lignes » dans les commentaires ; script absent d'ARCHITECTURE (blind) | low → patch | chiffres du prototype = `demand.served` |
| Délai maximal par réplication dans `frozen.mjs` (edge) | rejeté | un run long est une mesure ; le couper changerait le protocole validé |
| Capacité nulle d'un modèle (edge) | false | les 8 modèles à 48 × 32 sont valides |
| Copie « avant » différente au-delà de `control.ts` (blind) | false | entre 58c063f et l'arbre, seul `control.ts` change dans `sim/` |
| Trajet entier sans test pas à pas (blind) | low, vérifié autrement | empreinte de l'état complet identique avant/après sur les 8 modèles (notes du sous-agent) |
| Test D lent dans `npm test` (blind) | low, rejeté | cas le moins coûteux mesuré ; durée consignée |
| Critère d'acceptation trop faible, régressions de débit non suivies (blind) | rejeté | correction = modifier la spec ; les bacs par cas seront comparés dans le journal |
| Coût des nouvelles recherches dans la scène (blind) | maybe-false → vérifié | `npm run check` (cadences) relancé après les mesures, jamais en même temps |
| Retour de `path` entier si aucune coupe tenable (blind) | low, rejeté | le robot replanifie au pas suivant ; aucun figement mesuré par ce chemin |
| R4 aveugle aux cases non traversables (blind) | low, rejeté | limite consignée : peut expliquer une part des figements Classique et Lifts, hors périmètre |
| Égalités du BFS dans le test mutuel, budget partagé (edge ×2) | low, rejeté | déterministe ; heuristique assumée |
| Coupe au retour sur la case de départ (edge) | false | `previous !== from` porte sur le sommet courant, un retour ultérieur reste une coupe possible après départ |
| R1 propre à AutoStore (blind) | false | règle explicite de la spec |

## Verification

**Commands:**
- `node --test src/sim/control.test.ts src/sim/rhcr.test.ts src/sim/invariants.test.ts src/sim/campaign.test.ts` (depuis `web/`) -- expected : tous réussis
- `npm test` (depuis `web/`) -- expected : réussi
- `node check/frozen.mjs` (depuis `web/`) -- expected : moins de réplications figées qu'avant
