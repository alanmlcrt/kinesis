---
title: 'Lab, CAP-8 suite : blocages du pilotage en Classique et Lifts'
type: 'bugfix'
created: '2026-10-19'
baseline_commit: '0ac295f2111232f367cafe14fa88b8aeac4c5a9f'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/docs/bmad/implementation-artifacts/spec-lab-2-securite-pilotage.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** En fenêtre, RHCR et cession, les plans Classique et Lifts se figent : le Lab n'y donne pas de verdict fiable (renvoyé par le lot 2, `deferred-work.md`). Deux cas reproduits le 19 octobre sur le moteur actuel (5f58671, pilotage inchangé depuis ebf12da) :
- **Classique** (`classic-back` 20 × 16, 4 niveaux, 2 stations, fenêtre, 4 robots, graine 1 ; figé à 200,1 s, test `campaign.test.ts`) : A, chargé, au bas de l'allée de grimpe x = 4 (case colonne, but périmé = sa case de rayonnage, phase `bufferToStation`), veut sortir ; C attend à l'embouchure (4, 11) pour entrer vers sa colonne. Aucune cession : `clear` refuse que C cède (moins de cycles que A), et refuse que A cède (`nodeOf(b) === b.goal`, but périmé ; aucune case de côté dans l'allée). Sortie par le haut impossible : 9 cases d'allée pour un horizon de 8, arrêt interdit sur une colonne.
- **Lifts** (`lifts-balanced` 24 × 16, 3 niveaux, 2 stations, fenêtre, 8 robots, graine 1 ; plus rien après 293,6 s) : D, dans la cabine (22, 0) au niveau 3 qu'il possède, veut sortir sur ce niveau ; les trois cases voisines de la gaine sont tenues par B, F, G arrêtés là, qui attendent l'ascenseur pour descendre. Un robot peut aussi s'arrêter dans la cabine et la garder.

**Approach :** Règles générales de pilotage dans `sim/control.ts` (et `sim.ts` si le but périmé s'y corrige), prototypées puis gardées seulement si la mesure avant/après les justifie ; aucune garantie d'absence de blocage revendiquée.

## Boundaries & Constraints

**Always :**
- Déterministe, `sim/` pur, aucun conflit introduit (invariants pas à pas des tests de `control.test.ts`), trajet entier inchangé (`check/fingerprint.mjs` identique sur les 8 modèles).
- Mesure avant (HEAD au début du lot, copie `git archive`) / après avec `check/frozen.mjs`, mêmes graines, un seul run par case ; chiffres au journal sans extrapolation.
- Les cas Classique et Lifts ci-dessus deviennent des tests de régression ; le test CAP-4 de `campaign.test.ts` garde un cas figé reproductible (autre cas si celui-ci se débloque).

**Never :**
- Ni Skypod ni AutoStore pire qu'avant sur la mesure (même nombre de figées ou moins) ; ni nouvelle méthode de pilotage, ni second moteur, ni modification de `launch.ts`, `convergence.ts` ou de l'écran.

**Décisions (déléguées à Claude par Alan, « tu tranches seul, réalisable ») — règles à prototyper, dans cet ordre :**
- **R5, but à jour** : un robot qui a quitté son travail (phase de trajet en attente) n'est plus pris pour un robot arrivé ; `clear` ne protège que les robots en service ou en manutention.
- **R6, cession mutuelle prioritaire** : si le trajet libre du bloqueur vers son but passe par le demandeur (blocage mutuel, déjà testé par `clear`), le bloqueur cède quel que soit l'ordre des cycles ; hors blocage mutuel, l'ordre strict reste.
- **R7, cabine** : jamais d'arrêt dans une cabine d'ascenseur hors but (comme l'accès de grimpe).
- **R8, abords de gaine** : jamais d'arrêt sur une case voisine d'une gaine hors but (prototypé seul au lot 2 sans déblocage ; retesté avec R7).
- Une règle sans effet mesuré sur les cas ou la campagne est retirée, avec son chiffre au journal. Verrou de sens par allée et réservation verticale d'un seul tenant : seulement si R5 à R8 laissent les deux cas figés, prototypés et mesurés de la même façon.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Embouchure Classique | cas Classique ci-dessus, 600 s | non figé ; invariants tenus | — |
| Gaine encerclée | cas Lifts ci-dessus, 600 s | non figé ; invariants tenus | — |
| Trajet entier | 8 modèles | empreinte identique | — |
| Campagne | `check/frozen.mjs` | figées Classique + Lifts en baisse, autres profils pas pires | — |
| Déterminisme | même graine deux fois | réplication identique | — |

</frozen-after-approval>

## Code Map

- `web/src/sim/control.ts` -- `clear` (l. 281-314 : ordre strict l. 291, `nodeOf(b) === b.goal` l. 292, `mutual` l. 293-298), `terminalSafe` dans `windowPath` (l. 178-184 : interdiction d'arrêt sur colonne), `shaftFree`, `commit` (propriété des cabines).
- `web/src/sim/sim.ts` -- `decide` (l. 212-283 : `r.goal` reste la case de rayonnage en `bufferToStation`), `step` (l. 285+ : période de planification, libération de cabine en fin de trajet).
- `web/src/sim/control.test.ts` -- tests A, D, E du lot 2 et invariants pas à pas, modèle des nouveaux tests.
- `web/src/sim/campaign.test.ts:70-80` -- cas figé CAP-4 (Classique 4 robots), à remplacer s'il se débloque.
- `web/check/frozen.mjs` -- campagne 8 modèles × 4 pilotages × 25/60/100 % × 2 graines, 1 800 s, journal repris ; `web/check/fingerprint.mjs` -- empreinte du trajet entier.
- `web/check/waits.mjs` -- diagnostic d'un figement : graphe « qui attend qui », cycles, robots en bout de chaîne.

## Tasks & Acceptance

**Execution :**
- [x] Mesure « avant » : `check/frozen.mjs` sur une copie `git archive` de HEAD (journal dans `docs/bmad/lab-figees-avant.jsonl`).
- [x] `web/src/sim/control.ts` (et `sim.ts` si besoin) -- R5 à R8 -- prototypes mesurés sur les deux cas, gardés selon l'effet.
- [x] `web/src/sim/control.test.ts`, `campaign.test.ts` -- cas Classique et Lifts non figés sous invariants ; cas figé CAP-4 conservé.
- [x] Mesure « après » sur le code final (`docs/bmad/lab-figees-apres.jsonl`) ; `check/fingerprint.mjs` identique.
- [x] `.agents/skills/experiment-protocol/SKILL.md` ou `docs/VALIDATION.md` -- règles gardées et chiffres ; `docs/ARCHITECTURE.md` si `control.ts` change de rôle.

**Acceptance Criteria :**
- Given la campagne avant/après, when on compte les figées par profil et pilotage, then Classique + Lifts en fenêtre/RHCR/cession baissent, Skypod et AutoStore ne montent pas, et la table est au journal.
- Given les tests, when `npm test` tourne, then les deux cas reproduits sont non figés, sans conflit, et déterministes.

## Implementation Notes

- Gardées : R6 (`clear` : blocage mutuel calculé dès que l'ordre interdit la cession, ou toujours en fenêtre/RHCR ; cède alors quel que soit l'ordre) et R7 (`terminalSafe` : pas d'arrêt sur une case `lift` hors but). `sim.ts` inchangé.
- Retirées sur mesure : R5 (protection limitée à service/manutention, but du cédant remis à sa nouvelle case en `bufferTo*`) : aucun effet sur les deux cas, campagne 57/192 contre 56 sans ; R8 (pas d'arrêt à côté d'une gaine) : 3 petits cas Lifts sur 12 refigés à 600 s, campagne 57/192, bacs Lifts 155 → 1.
- Cas (fenêtre/RHCR/cession × graines 1, 2) : 600 s, 7/12 figés avant, 0/12 après ; 1 800 s, 10/12 → 0/12. Ablation : sans R6, Classique fenêtre graine 1 refigé à 200,1 s ; sans R7 (et sans R8), 4 cas Lifts sur 6 figés.
- Campagne (`check/frozen.mjs`, 192 cases, un seul run) : 58 → 56. Classique et Lifts en fenêtre/RHCR/cession : 36/36 et 18/18 avant comme après (bacs cumulés 954 → 1 304, 0 → 136). AutoStore deux côtés fenêtre 2 → 0, Skypod 0 → 0, trajet entier 2 → 2. **Critère d'acceptation « Classique + Lifts baissent » non atteint** : les plans 48 × 32 se figent par d'autres mécanismes que les deux cas reproduits. Le recours prévu (verrou de sens, réservation verticale d'un seul tenant) n'était autorisé que si les deux cas restaient figés : non déclenché, signalé à Alan.
- Test CAP-4 : classic-back 20 × 16, 8 robots, fenêtre, graine 2, figé à 168,6 s. `rhcr.test.ts` : coupe RHCR ascenseurs désormais hors cabine (attente modifiée par R7).
- Empreinte trajet entier (`FINGERPRINT_METHODS=whole`) : 16 cas, 0 écart. `npm test` 196/196.

## Spec Change Log

## Review Triage Log

Couche « lacunes de vérification » bloquée sans rapport (watchdog) ; ses angles recoupent les deux autres couches.

| Constat (couche) | Verdict | Suite |
|---|---|---|
| Critère « Classique + Lifts baissent » non atteint, lot dit « fait » dans la feuille de route (aveugle, cas limites) | high | patch : lot marqué partiel, verdict peu fiable en Classique et Lifts signalé ; suite à décider par Alan |
| « lots 0 à 6 faits » et « huit capacités livrées » devenus inexacts (aveugle) | medium | patch |
| R7 empêcherait toute montée si la traversée de gaine dépasse l'horizon (aveugle) | false : mesuré, lifts-balanced 24 × 16 à 8 niveaux, horizon 8, 4 robots : 30 à 31 lignes en 600 s, non figé, en fenêtre, RHCR et cession | rejeté ; test de régression ajouté |
| Pas de côté de `clear` vers une cabine, but exempté de R7 (cas limites) | medium | patch : cabine exclue des cases de côté ; campagne remesurée |
| `corridor` typé sans `yield` ; R6 non testé en RHCR ; case 60 non expliquée (aveugle, cas limites) | low, correction directe | patch |
| 2 des 12 petits cas seulement en tests (aveugle) | medium | patch : test des 12 cas à 600 s |
| R6 : cessions alternées possibles (aveugle, cas limites) | maybe-false, low : aucune oscillation mesurée ; une alternance sans ligne servie serait marquée figée par CAP-4 | rejeté |
| Budget épuisé lu comme « pas mutuel » en cession (cas limites) | low : budget de 100 000 opérations par recherche | rejeté |
| Débits Skypod et AutoStore non rapportés (aveugle) | low | patch : journal (Skypod 36 844 → 36 839 bacs, AutoStore 15 492 → 15 623) |
| Scripts de diagnostic dans le dossier temporaire (aveugle) | low | patch : `web/check/waits.mjs` |
| Chiffres R8 « 3 sur 12 », temps `ms` des journaux sans valeur non signalés (aveugle) | low | patch : protocole corrigé |
| Cas figé CAP-4 d'origine remplacé (cas limites) | false : remplacement prévu par la spec si le cas se débloque | rejeté |
| ARCHITECTURE non touché, VALIDATION/VERIFICATION (aveugle) | false : rôle de `control.ts` inchangé | rejeté |

## Verification

**Commands :**
- `node --test src/sim/control.test.ts src/sim/campaign.test.ts` (depuis `web/`) -- réussis.
- `npm test` -- aucune régression ; `node check/fingerprint.mjs <copie avant>/src/sim` -- identique.
- `node check/frozen.mjs <dossier sim> <journal>` avant et après -- table au journal.
