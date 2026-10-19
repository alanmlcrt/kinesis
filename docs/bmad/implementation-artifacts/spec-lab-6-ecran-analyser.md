---
title: 'Lab, lot 6 : écran Analyser (CAP-1, CAP-6, CAP-7)'
type: 'feature'
created: '2026-10-19'
baseline_commit: '5f586711b8a20146997621334215860e9eec4bcb'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-lab/SPEC.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/.agents/skills/design-direction/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem :** Le moteur du Lab (candidats, convergence, ordonnanceur, verdict : lots 3 à 5) n'a pas d'écran ; l'onglet Analyser montre encore le banc « un paramètre à la fois » en bacs/h (`study.ts`, `Analysis.tsx`), que la spec Lab remplace.

**Approach :** Réécrire `Analysis.tsx` en trois blocs (cahier des charges, verdict avec courbes, tableau des essais), avec un Détails repliable et la ligne d'honnêteté ; le lancement suit `check/launch.mjs` (sonde, `largePlan`, `nextJob`, `verdict`) dans les Workers existants ; cahiers et essais conservés dans `localStorage` ; `study.ts`, `study.test.ts` et `check/bench.mjs` supprimés.

## Boundaries & Constraints

**Always :**
- Toute règle et tout chiffre viennent de `sim/` (`prepareCandidates`, `largePlan`, `nextJob`, `verdict`, `linesPerHour`, plus `binsPerHour` à ajouter dans `convergence.ts`) ; le composant ne fait que mettre en forme.
- Ligne d'honnêteté exacte et permanente : `précision ±5 % · solveur non validé · modèles non calibrés · Détails` (« Détails » ouvre le Détails) ; horizon déclaré « lignes/h sur la première demi-heure » à côté du verdict.
- Point non convergé : « incertain », sans chiffre ; robots retenus = flotte simulée, jamais interpolée.
- Export d'un essai recalculable : `verdict(launch exporté)` redonne le verdict exporté ; manifeste avec version du code, cahier, candidats (plan, pilotage, règle de choix du bac), protocole, graines, vitesse de sonde.
- Essai d'une autre version du code (`__COMMIT__`) marqué « à refaire ».
- Animations seulement : courbes au fil des réplications, bande qui se resserre, verdict en fondu, essai qui glisse à son rang ; aucune sous `prefers-reduced-motion`.

**Never :**
- Aucun réglage de protocole hors Détails (mode expert). Aucune dépendance ajoutée. Ne pas modifier `launch.ts`, `converge`, `candidates.ts` (sauf bug trouvé). Pas d'optimiseur ni plus de 3 candidats.

**Décisions (déléguées à Claude par Alan, « tu tranches seul, réalisable ») :**
- Cahier = nom, profil (uniforme/concentré, X %/Y %), références, file, objectif lignes/h **ou** robots fixés, stock et surface max facultatifs, et les noms des 1 à 3 plans enregistrés choisis comme candidats. Lancer enregistre le cahier ; plusieurs cahiers, choisis dans une liste.
- Mode expert (dans Détails) : durée simulée (> 120 s, multiple de 10 s, 1 800 par défaut), budget (30 à 600 s, 600 par défaut), graine (1 par défaut). Mesure « après chauffe » non faite (renvoyée : `deferred-work.md`).
- Workers : min(4, cœurs − 1), au moins 1 ; sonde = une réplication à 10 % de la capacité, graine du lancement, comprise dans le budget, non réutilisée ; à l'échéance, réplications en cours abandonnées. Annuler : rien n'est conservé.
- Essai conservé = cahier, candidats, `Launch` (réplications réduites à `configuration, fleet, seed, lines, served, frozenSince`), verdict, date, code ; quota `localStorage` dépassé : message, essai gardé en mémoire et exportable ; bouton Supprimer par essai.
- « Équivalents à ±5 % » gardé (libellé de SPEC.md) ; définition exacte « IC 95 % chevauchants » dans Détails et le manifeste.
- Courbes : SVG, une ligne par candidat (lignes/h en fonction des robots, points convergés seulement, bande d'IC), couleurs `--c1..--c3` sur `:root` doublées d'un nom en bout de courbe et d'une forme de marqueur ; objectif en tirets ; flotte retenue marquée.

## I/O & Edge-Case Matrix

| Scénario | Entrée | Sortie attendue | Erreur |
|---|---|---|---|
| Objectif tenu | 2 candidats, objectif N | phrase « B tient N lignes/h avec n_B robots, A en demande n_A » | — |
| Non atteint | budget, capacité ou plateau | « A n'atteint pas N lignes/h » + motif | — |
| Éliminé | stock, surface ou bacs | candidat non simulé, motif dans le verdict | — |
| Tous éliminés | — | aucun lancement, motifs affichés | message |
| Robots fixés | n robots | « À n robots, A fait m ± h lignes/h… », équivalence | `RangeError` si n > capacité, affichée |
| Champ invalide | références 0, objectif vide, 0 ou 4 plans | Lancer refusé | message de `sim/` |
| Rechargement | cahier et essais enregistrés | identiques ; essai d'un autre code « à refaire » | entrée illisible ignorée, signalée |
| Worker en erreur | — | arrêt de tous les Workers, message, relance possible | `role=alert` |

</frozen-after-approval>

## Code Map

- `web/src/Analysis.tsx` -- à réécrire ; garder la signature `Analysis({ active, … })` monté en permanence (`main.tsx:494`), `#analysis-title`, la classe de mise en page `.bench` (grille board + side, mobile en colonne : `lab.css:160-212`), le pool de Workers et `download()` comme modèles.
- `web/check/launch.mjs` -- modèle exact du lancement (sonde, budget restant, `largePlan(cap, s, workers, budget − sonde, n)`, boucle `nextJob`/`pending`/`results`, réveil des Workers inactifs).
- `web/src/sim/launch.ts` -- `Launch`, `nextJob`, `verdict` (`retained`, `reason`, `points[].decision`, `order`, `equivalent`, `saturation`) ; `validateLaunch` lève les erreurs à afficher.
- `web/src/sim/candidates.ts` -- `prepareCandidates(brief, candidates)`, `Brief`, `Prepared` (motif `reason`).
- `web/src/sim/convergence.ts` -- `linesPerHour`, `LAB_SECONDS`, `TOLERANCE`, `MIN_REPLICATIONS` ; ajouter `binsPerHour` (série `served`).
- `web/src/replication.worker.ts` -- typé sur `studyJobs` : retyper en `{ layout, fleet, seed, seconds, configuration, control }`.
- `web/src/preferences.ts` -- `loadPlans` (candidats) ; ajouter cahiers et essais au même style (clé versionnée, entrées illisibles ignorées et signalées), tests dans `preferences.test.ts`.
- `web/src/sim/sim.ts` -- `binRule(layout)` pour Détails et manifeste ; `layout.ts` : `storageSlots`, `footprint`, `validateLayout`.
- `web/src/Editor.tsx:377-392` -- libellés de la carte Demande à reprendre (profil, X %/Y %, références, file).
- `web/check/bench.mjs` -- remplacé par `check/analyser.mjs` (appelé depuis `check.mjs:609`) ; `check/lab.mjs:101,130` utilise `.bench` et `#analysis-title`.
- `web/src/sim/study.ts`, `study.test.ts` -- supprimés ; aucun autre import (`grep study`).
- `web/index.html` -- jetons `:root` (ajouter `--c1..--c3`, clair et sombre si le thème sombre existe).

## Tasks & Acceptance

**Execution :**
- [x] `web/src/sim/convergence.ts` (+ test) -- `binsPerHour` -- bacs/h de Détails venu de `sim/`.
- [x] `web/src/preferences.ts` + `preferences.test.ts` -- `loadBriefs/saveBriefs`, `loadTrials/saveTrials` -- CAP-1, CAP-6.
- [x] `web/src/replication.worker.ts` -- retypage -- plus de `study`.
- [x] `web/src/Analysis.tsx`, `web/src/lab.css`, `web/index.html` -- écran trois blocs, Détails, mode expert, export, animations -- CAP-7.
- [x] Supprimer `web/src/sim/study.ts`, `study.test.ts`, `web/check/bench.mjs` -- remplacés.
- [x] `web/check/analyser.mjs` + `check.mjs` -- contrôle navigateur (ci-dessous) ; `check/lab.mjs` si un sélecteur change.
- [x] `docs/ARCHITECTURE.md`, `.agents/skills/experiment-protocol/SKILL.md` (export du Lab), `docs/bmad/implementation-artifacts/deferred-work.md` (après chauffe).

**Acceptance Criteria :**
- Given un cahier saisi et nommé, when la page est rechargée, then il est retrouvé à l'identique (CAP-1).
- Given un lancement court (mode expert : 300 s simulées, budget 40 s, 2 petits plans), when il se termine, then la phrase et les courbes correspondent à `verdict` recalculé sous Node depuis l'export, et des réplications rejouées sous Node sont identiques (CAP-5, CAP-6).
- Given un essai enregistré, when la page est rechargée, then il est dans le tableau ; when son champ code est modifié, then il est marqué « à refaire ».
- Given l'écran en 1280 × 800 et 390 × 844, then 0 erreur console, aucun débordement horizontal, captures inspectées, clavier jusqu'à Lancer et Détails, aucune animation sous `prefers-reduced-motion`, audit `web-design-guidelines` consigné (CAP-7).
- Given un lancement en cours, when on annule ou qu'un Worker échoue, then plus aucun Worker et aucun essai ajouté.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| Constat (couche) | Verdict | Suite |
|---|---|---|
| Plan du cahier supprimé/renommé : nom invisible qui bloque Lancer (aveugle, cas limites) | medium | patch : pastille « (introuvable) » décochable |
| Cahier nommé jamais lancé perdu au rechargement, CAP-1 (cas limites) | medium | patch : bouton « Enregistrer le cahier » |
| `parseTrial` accepte un essai incohérent, écran planté au rendu ; verdict stocké non recalculé ; `control` non validé (aveugle, cas limites, vérification) | medium | patch : cohérence vérifiée, verdict recalculé au chargement, test |
| Mode robots fixés jamais lancé dans le contrôle (vérification, aveugle) | medium | patch : lancement à robots fixés, phrase contre `verdict(export)` |
| Changement d'onglet en cours de lancement et fluidité plus contrôlés (vérification, aveugle, cas limites) | medium | patch : onglets pendant le lancement, p95 mesuré |
| `docs/VERIFICATION.md` cite `bench.mjs` et `study.test.ts` supprimés (cas limites) | medium | patch |
| Vitesse de sonde fictive (1 s/robot) affichée pendant la sonde (cas limites) | low, correction directe | patch |
| Graduations fractionnaires en double sur l'axe des robots (cas limites) | low, correction directe | patch |
| Libellés des courbes rognés ou superposés, surtout sur mobile (aveugle ; capture `analyser-mobile-verdict.png`, Claude) | medium | patch |
| Capture ordinateur décalée : `.bench` en `overflow: hidden` défilé par `scrollIntoView` (capture `analyser-desktop.png`, Claude) | medium | patch : `overflow: clip` |
| Zone `role=status` annoncée chaque seconde, `<progress>` sans nom (aveugle) | low, accessibilité de base | patch |
| Erreur périmée après modification d'un champ expert (aveugle) | low, correction directe | patch |
| `FROZEN_STEPS / 10` en dur ; index `candidats` du manifeste ≠ `configuration` si un éliminé précède (aveugle, vérification) | medium : rejoueur externe sur le mauvais plan | patch : `FROZEN_STEPS * DT`, `configuration` dans le manifeste |
| Durée experte sans borne haute ; validation dans le composant (aveugle) | low : mode expert, paramètre de protocole pas une règle du modèle | rejeté |
| Cahier par noms de plans, plan modifié sous le même nom (aveugle) | low : l'essai conserve le plan exact (manifeste, Détails) | rejeté |
| Taille d'un essai contre le quota `localStorage` non mesurée (aveugle) | maybe-false : mesurer la taille d'un essai de 10 min | defer |
| Lancement avec éliminé en tête jamais contrôlé (vérification) | low | defer |
| Chemin « budget épuisé pendant la sonde » non contrôlé (vérification) | low | defer |
| Sonde mesurée à 0 s par une horloge grossière (cas limites) | low : réplication de 1 800 s, jamais 0 s en pratique | rejeté |
| `__COMMIT__` identique pour deux builds modifiés non commités (cas limites) | low : essais de travail non commité, cas de développeur | rejeté |
| `onmessageerror` non géré (cas limites) | low : clonage structuré de données simples | rejeté |
| Sonde de 10 800 s > 30 s sous charge, contrôle instable (cas limites) | maybe-false, low : petits plans, sonde de quelques secondes observée | rejeté |
| Journal, feuille de route, audit non consignés (aveugle) | false : fin de session (étape 5) | rejeté |

## Verification

**Commands :**
- `node --test src/sim/convergence.test.ts src/preferences.test.ts` (depuis `web/`) -- réussis.
- `npm test` -- aucune régression (tests de `study` retirés avec le module).
- `npm run build` puis `npm run check` -- Analyser vérifié, 0 erreur console ; captures `analyser-*.png` inspectées sur ordinateur et mobile.
