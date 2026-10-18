---
title: 'Étape Lab, lot 1 — définitions du protocole (lot 0) et détection de blocage (CAP-4)'
type: 'feature'
created: '2026-10-17'
status: 'done'
baseline_commit: '62a72beaac3994474ecc43564246f7a98c6b97cb'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Une réplication figée compte aujourd'hui comme un débit faible et tire la moyenne
vers le bas. Or les figements sont fréquents : sur un balayage mesuré (1 h simulée, 7 plans ×
4 pilotages × 3 flottes × 2 graines), tous les runs Classique et AutoStore en fenêtre, RHCR ou
cession se figent ; Skypod en cession, 4 runs sur 22. La spec Lab exige que les
définitions (convergence, blocage, robots retenus, durée) soient écrites dans
`experiment-protocol` avant le code.

**Approach:** Lot 0 : écrire ces définitions dans `experiment-protocol`. Les valeurs qui
dépendent d'une mesure (durée d'une réplication, minimum de réplications, plafond) sont marquées
« à mesurer au lot CAP-3 ». CAP-4 : `runReplication` relève la dernière ligne servie du moteur
et marque la réplication figée ; `analyzeFleet` exclut les réplications figées de la moyenne et
de l'IC, et donne leur nombre, affiché à côté de R dans l'écran Analyser actuel.

## Boundaries & Constraints

**Always:**
- Décision d'Alan (18 octobre) : figée = aucune ligne servie (`s.demand.served`) pendant les
  1 200 derniers pas (120 s simulées) de la réplication, soit figée jusqu'à la fin. Un run lent
  qui repart compte normalement, pertes comprises. La file est toujours pleine : des lignes
  attendent toujours. Réplication plus courte que 120 s : jamais marquée.
- La détection lit le moteur sans le modifier : robots, bacs et séries `served/lost/free`
  restent identiques à la base.
- Réplication figée : dernier instant de service enregistré (`frozenSince`, secondes simulées,
  0 si aucune ligne servie), exporté avec elle. Elle n'entre ni dans le débit, ni dans le temps
  perdu, ni dans la moyenne, ni dans l'IC. Moins de 2 réplications utilisables : aucun chiffre
  pour cette flotte.
- Décision d'Alan : exclusion dans `analyzeFleet`, donc aussi dans l'écran Analyser actuel, qui
  affiche « n figées » à côté de R dès qu'il y en a une.
- `sim/` pur et déterministe ; tests `node --test`.

**Never:** règles de sécurité (CAP-8) ; série de lignes/h dans la campagne, convergence,
verdict, plage de robots (lots suivants) ; arrêt anticipé d'une réplication ; refonte
d'Analyser (lot 6).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Cas figé | AutoStore grille 20×16, 6 niveaux, 4 ports, fenêtre, 7 robots, graine 1, 600 s | marqué figé (12 lignes puis plus rien, mesuré) | N/A |
| Run sain | démo, trajet entier, 87 robots, graine 1, 600 s (plus long trou mesuré 41 s) | non marqué | N/A |
| Run qui repart | Lifts 40×22, trajet entier, 28 robots, graine 1 (trou de plus de 120 s puis reprise, mesuré), durée choisie pour finir hors d'un trou | non marqué | N/A |
| Trop court | réplication de moins de 120 s sans ligne servie | non marquée | N/A |
| Exclusion | 3 réplications synthétiques dont 1 figée | débit, temps perdu, moyenne et IC = ceux des 2 autres ; 1 figée comptée | N/A |
| Trop peu | 2 réplications dont 1 figée | aucun chiffre (moyenne et demi-largeur NaN, `detected` faux), 1 figée comptée | N/A |
| Déterminisme | même graine deux fois | même réplication, même `frozenSince` | N/A |

</frozen-after-approval>

## Code Map

- `.agents/skills/experiment-protocol/SKILL.md` -- nouvelle section « Lab » : blocage,
  convergence (demi-largeur IC 95 % ≤ 5 % de la moyenne, minimum de réplications non figées,
  plafond ; non convergé = « incertain », aucun chiffre), robots retenus (plus petite flotte
  simulée dont la borne basse dépasse l'objectif, sans interpolation), équivalence (IC
  chevauchants = « équivalents à ±5 % »), plage (1, 2, 3… jusqu'au plateau confirmé du critère 7d
  ou à la capacité), durée fixée par le lab. Mettre à jour la ligne « base de normalisation » :
  remplacée par stock à loger et surface max.
- `web/src/sim/campaign.ts` -- `Replication` (l. 14) gagne `frozenSince?: number` (présent
  seulement si figée) ; `runReplication` (l. 67-79) suit le dernier pas où `s.demand.served` a
  changé ; `FleetResult` gagne `frozen: number` ; `analyzeFleet` (l. 117-128) filtre avant le
  calcul. `interval` (l. 107) suppose n ≥ 2 : ne pas l'appeler en dessous.
- `web/src/sim/sim.ts` -- lecture seule : `s.demand.served` (incrémenté l. 293 et 302).
- `web/src/sim/study.ts` -- `analyzeStudy` (l. 103) : `frozenSince` facultatif, anciens exports
  lisibles ; diagnostics première/seconde moitié (l. 117-123) inchangés, ils lisent toutes les
  réplications.
- `web/src/Analysis.tsx` -- ligne méta l. 195 (`R = …`) et cellule du tableau l. 211 : ajouter
  « · n figées » quand n > 0 ; `detected` faux par manque de réplications ne doit pas afficher
  « chauffe non détectée » à tort (afficher « figées » à la place). Export l. 72 : les réplications
  portent déjà `frozenSince`.
- `web/check/bench.mjs` l. 124 -- compare Worker et Node par `deepEqual` : le champ doit être
  identique des deux côtés (même fonction).

## Tasks & Acceptance

**Execution:**
- [x] `.agents/skills/experiment-protocol/SKILL.md` -- section Lab (lot 0) -- définitions avant le code
- [x] `web/src/sim/campaign.ts` -- détection, champ, exclusion, compte -- CAP-4
- [x] `web/src/sim/campaign.test.ts` -- matrice ci-dessus -- régression CAP-4
- [x] `web/src/Analysis.tsx` -- « n figées » à côté de R et dans le tableau -- décision d'Alan

**Acceptance Criteria:**
- Given `npm test`, then toutes les suites réussissent et les séries des réplications non
  figées sont inchangées.

## Implementation Notes

- Cas « run qui repart » : `lifts-balanced` 40×22, 3 niveaux, 2 stations, 28 robots, graine 1,
  trajet entier : aucune ligne avant le pas 2 484, puis service ; 300 s finissent 51,6 s après
  la dernière ligne (mesuré dans le test). 110 s : non marquée ; 120 s sans ligne : figée depuis 0.
- Cas figé : `autostore-grid` 20×16, 6 niveaux, 4 ports, fenêtre, 7 robots, graine 1, 600 s :
  12 lignes, dernière à 206 s (`frozenSince` = 206).
- Démo 87 robots, graine 1, 600 s : plus long trou mesuré ici 24,5 s (la spec citait 41 s,
  mesure non reproduite à l'identique ; non marquée dans les deux cas).
- Analyser : flotte sans chiffre faute de réplications utilisables affichée « n figées » (et non
  « chauffe non détectée ») ; l'alerte de chauffe ne compte plus ces points.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| Infobulle du graphique « 1 réplications figées » (edge, blind, verif) | low → patch | pluriel fixe l. 105 ; correction directe |
| « R = 5 · 7 figées » : total sur toutes les simulations à côté d'un R par point (edge, blind) | medium → patch | somme sur `a.results` ; lisible comme 7 sur 5 |
| Manifeste d'export sans la règle de figement (edge, blind) | medium → patch | `definitions` inchangé ; le protocole exige un export suffisant pour refaire le calcul |
| Garde `steps >= FROZEN_STEPS` redondante (verif) | low → patch (suppression) | `steps − lastLine ≥ 1200` l'implique ; le test « 110 s » ne teste pas de branche distincte |
| `FROZEN_STEPS` absent d'ARCHITECTURE (blind) | low → patch | export public non listé |
| Affichage « n figées » d'Analyser jamais contrôlé dans le navigateur (verif) | medium → defer | aucun point figé dans le scénario de `check/bench.mjs` ; écran remplacé au lot 6, contrôle à y prévoir |
| Part élevée de figées : moyenne biaisée vers le haut sur les survivantes (blind) | medium → defer | conséquence de la règle d'exclusion décidée ; à trancher pour convergence et verdict (lots CAP-3 et CAP-5) |
| `analyzeFleet([])` plante sur `all[0]` (edge, blind) | false | inatteignable : `validateCampaign` impose R ≥ 2 et `analyzeStudy` refuse une réplication manquante |
| `frozenSince` nul ou NaN non validé dans `analyzeStudy` (edge) | false | aucune réplication n'est relue depuis un fichier : elles viennent toutes du Worker |
| Effet « incomplet » sans motif quand un point est figé (edge) | false | le graphique affiche « figées » au point concerné et le tableau « n figée(s) » |
| Journal non écrit (blind) | false | écrit en fin de lot, avant commit |
| « Trou mesuré 41 s » du run sain non reproduit (blind) | rejeté | 41 s = plus long trou sur 1 h simulée (balayage de planification), 24,5 s sur 600 s : deux mesures de durées différentes ; correction = modifier la spec |
| Condition « des lignes attendent » non vérifiée (blind) | low, rejeté | file toujours pleine par construction (`takeLine` retire puis tire aussitôt) ; stock fini hors périmètre |
| Cas non testés : MSER avec exclusion, durées non multiples, tout figé (blind) | low, rejeté | même filtre avant le calcul dans les deux modes ; durées multiples de 10 s imposées par le banc ; tout figé = cas « trop peu » |
| Invariant implicite `throughput.length` (blind) | low, rejeté | commenté dans `Analysis.tsx` ; écran remplacé au lot 6 |
| `frozenSince` fractionnaire, `Math.round(1 / DT)` (blind) | false | 10 exact ; `lastLine * DT` produirait 206,00000000000003 |
| Diagnostics première/seconde moitié incluent les figées (blind) | low, rejeté | décision de la spec (inchangés) ; « sans sortie en fin » signale justement les figées |
| Libellé du résumé de `bench.mjs` et assertion générique l. 128 (verif) | low, rejeté | journal de contrôle seulement ; échec bruyant si un point devient figé |
| Date `created`, liste des tâches, critère d'acceptation (blind) | rejeté | correction = modifier la spec |

## Verification

**Commands:**
- `node --test src/sim/campaign.test.ts src/sim/study.test.ts` (depuis `web/`) -- expected : tous réussis
- `npm test` (depuis `web/`) -- expected : réussi
- `npm run build` puis `npm run check` (depuis `web/`) -- expected : 0 erreur console ; captures
  d'Analyser inspectées (ordinateur et mobile)
