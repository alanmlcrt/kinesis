---
title: 'Étape Demande, lot 5 (CAP-5) — demande réglée dans Concevoir, lignes/h affichées dans Simuler'
type: 'feature'
created: '2026-10-17'
status: 'done'
route: 'dispatch'
baseline_commit: '54fd1d5bc0f1730e16e272ca2c776ddd9cbe9b63'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-demande/SPEC.md'
  - '{project-root}/.agents/skills/design-direction/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
  - '{project-root}/.agents/skills/realtime-3d/SKILL.md'
  - '{project-root}/.agents/skills/web-accessibility/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Profil, nombre de références, file, regroupement et plafonds existent dans le moteur
(`Layout.demand`, lots 1 à 4) mais ne se règlent que par JSON ; les lignes/h ne sont affichées
nulle part ; la légende du rangement et la scène ne connaissent encore que 4 articles.

**Approach:** Une carte « Demande » dans Concevoir règle `Layout.demand` (enregistré avec le plan,
relu à l'identique) ; Simuler affiche les lignes/h du run, unité principale, bacs/h secondaire,
marquées « un seul run » ; références lisibles dans la scène, la légende et la fiche du robot.

## Boundaries & Constraints

**Always:**
- Carte « Demande » (Concevoir, réglages à droite) : profil uniforme / concentré ; si concentré,
  X % des références pour Y % de la demande (20/80 par défaut, mention « hypothèse illustrative »
  visible) ; nombre de références (1 à min(500, bacs du plan), défaut min(20, bacs)) ; taille de
  file (1 à 1 000, défaut 50) ; regroupement une ligne par visite / batch par référence ; en batch,
  tableau des plafonds, une ligne par référence (3 par défaut, 1 à 1 000), défilant si long.
- Valeurs hors bornes : message d'erreur existant de `validateLayout`, à l'application ou à
  l'enregistrement ; « Annuler la modification » et le brouillon isolé continuent de marcher.
- Plan sans demande et carte jamais touchée : aucun champ `demand` créé (résultats inchangés).
- Simuler : lignes/h = `linesPerHour(sim)` du moteur, rien recalculé dans React ; affiché avant
  bacs/h dans la ligne en direct d'« Où ça bloque » et en courbe « Lignes/h » activée par défaut
  dans « Courbes en direct » ; en attente affiché ; mentions « un seul run · chauffe incluse ».
- Fiche du robot : référence 1-indexée et nombre de lignes portées.
- Légende du rangement : référence 1 = la plus demandée ; plus de lettres A-D ni de 4 noms fixes.
- Couleurs des références (décision d'Alan, option b) : couleur = rang de popularité sur une
  échelle séquentielle lisible par les daltoniens (référence 1, la plus demandée, à la dernière),
  forme = référence modulo 4 ; la légende du rangement montre cette échelle avec ses extrémités.
- Couleurs définies à un seul endroit (`colors.ts`), jamais en dur ; scène en instances, aucune
  allocation par image (`realtime-3d`).
- Clavier, focus visible, libellés associés (`web-accessibility`) ; captures ordinateur et mobile.

**Never:** refonte d'Analyser ou de la campagne (étape Lab, restent en bacs/h) ; IC ou chauffe sur
les lignes/h de Simuler ; nouvelle dépendance ; règle du modèle dans React.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Réglage appliqué | concentré 30/70, 12 réf., file 80, batch, plafond réf. 2 = 1 → Appliquer | `sim.layout.demand` égal aux choix ; rechargement de la page : mêmes valeurs dans la carte | N/A |
| Plan enregistré | même réglage → « Enregistrer pour comparer » | plan nommé relu avec la même demande | N/A |
| Affichage | run en cours | lignes/h affichées = `linesPerHour(sim)` arrondi ; en attente = `pendingLines(sim)` | N/A |
| Début de run | t = 0 | 0 lignes/h, en attente = taille de file | N/A |
| Hors bornes | 0 référence, 600 réf., X ≥ Y, file 1 001, plafond 0 | plan non appliqué | message d'erreur visible |
| Plan sans demande | carte jamais touchée | plan appliqué sans champ `demand` | N/A |
| Mobile | fenêtre 390 × 844 | carte utilisable, tableau des plafonds défilant, sans débordement horizontal | N/A |

</frozen-after-approval>

## Code Map

- `web/src/Editor.tsx` -- nouvelle carte après « Rangement » ; réutiliser `Stepper` et `Pills` ;
  `finished()` l. 225 (ajouter `demand` seulement si la carte a été modifiée ou si le plan en avait
  un) ; annulation l. 274 (restaurer l'état de la carte) ; légende du rangement l. 359-363 et
  textes A-D l. 23, 363, 367 ; `binCount` (`sim/layout.ts`) pour la borne affichée.
- `web/src/Congestion.tsx` l. 84-87 -- ligne en direct : lignes/h, en attente, puis bacs/h.
- `web/src/Lab.tsx` l. 28-35 (relevés), `metrics` (définition des courbes) -- courbe « Lignes/h » ;
  fiche l. 55 -- lignes portées.
- `web/src/sim/sim.ts` -- `linesPerHour`, `pendingLines` (lecture seule, ne pas modifier).
- `web/src/colors.ts`, `web/src/scene/assets.ts` l. 10-14, 106-114, `web/src/main.tsx` l. 46-53,
  104, 137 -- couleur des contenus par rang (`setColorAt` déjà utilisé l. 53, une couleur par bac
  au montage, rien par image) ; réutiliser l'échelle `VIRIDIS` de la coupe (`Congestion.tsx`) si elle
  est partagée, sinon la déplacer dans `colors.ts`.
- `web/check/articles.mjs` l. 40-50 -- assertions sur 4 pastilles A-D à remplacer ; ajouter au même
  module (ou `check/demand.mjs` appelé par `check.mjs`) les cas de la matrice et les captures
  `demand-desktop.png`, `demand-mobile.png`.

## Tasks & Acceptance

**Execution:**
- [x] `web/src/Editor.tsx` -- carte Demande, légende du rangement -- CAP-5
- [x] `web/src/Congestion.tsx`, `web/src/Lab.tsx` -- lignes/h, en attente, lignes portées -- CAP-5
- [x] `web/src/colors.ts`, `scene/assets.ts`, `main.tsx` -- couleurs des références par rang de popularité
- [x] `web/src/lab.css` -- mise en page de la carte et du tableau, mobile
- [x] `web/check/articles.mjs` (+ `check.mjs`) -- matrice, captures -- critère CAP-5

**Acceptance Criteria:**
- Given `npm run build` puis `npm run check`, then 0 erreur console, captures Demande ordinateur et mobile produites et inspectées, valeur affichée égale à celle du moteur.
- Given `npm test`, then toutes les suites réussissent.

## Implementation Notes

- Implémentation par sous-agent, figé après ses contrôles ; diff relu, vérifications et captures reprises ici.
- Contrôle navigateur dans `web/check/demand.mjs` (permis par la spec), appelé par `check.mjs`.
- `PALETTE.contents` devient blanc : la couleur de référence est posée par instance au montage
  (bacs et contenus) ; `carton` garde l'ancienne teinte pour les stations.
- Échelle de popularité `POPULARITY` (teinte unique, foncé → clair) au lieu de viridis, déjà
  utilisé pour le temps perdu dans la même scène (constat de relecture).
- X/Y validés seulement pour le profil concentré (`sim/layout.ts`), test ajouté dans `demand.test.ts`.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| Demande gardée par modèle et « Générer le plan » sans contrôle (gap) | medium → patch | étapes ajoutées dans `demand.mjs`, `deepEqual` après chaque application |
| Modèle ou génération vers un plan à moins de bacs que de références : modèle refusé, génération invalide (edge, blind) | medium → patch | `fitDemand` ramène les références au nombre de bacs du nouveau plan |
| X/Y validés alors que masqués en profil uniforme : application refusée sans champ visible (blind) | medium → patch | validation limitée au profil concentré, test unitaire |
| Légende fausse en profil uniforme (« la plus demandée ») (blind) | medium → patch | texte propre au profil uniforme, vérifié dans `demand.mjs` |
| Viridis pour la popularité et le temps perdu dans la même scène (blind) | medium → patch | échelle `POPULARITY` distincte, monotone en luminance |
| Légende « Réf. 0 / NaN » si champ vidé (edge) | low → patch | `capRows || '—'` |
| Libellé « Article » dans la fiche (blind) | low → patch | « Référence », contrôle adapté |
| `.1` codé en dur dans le contrôle (blind) | low → patch | `DT` importé et passé au navigateur |
| Journal des captures incomplet (blind) | low → patch | `demand-{desktop,mobile}.png` ajoutés |
| Documents non mis à jour (blind) | low → patch | ARCHITECTURE, VERIFICATION ; journal et feuille de route en fin de lot |
| Plafonds conservés après baisse des références (edge, blind) | low, rejeté | entrées au-delà ignorées par le moteur (lot 4) ; les retrouver en remontant est voulu |
| Défaut de références calculé depuis les champs plutôt que le brouillon (edge) | false | `finished()` applique les champs : c'est le plan que reçoit le moteur |
| Message vide de la courbe Lignes/h erroné (edge) | false | `linesPerHour` vaut 0 au départ, jamais nul : la liste n'est jamais vide |
| « Un seul run » absent de la ligne en direct (edge, blind) | false | mention en tête du panneau « Où ça bloque », juste au-dessus |
| Contrôle dans `demand.mjs` et non `articles.mjs` (edge) | false | la spec autorise `check/demand.mjs` |
| Schémas sur 4 références, légende sur N (blind) | low, rejeté | la légende le dit (« Schémas sur 4 références ») |
| « En attente » inclut les lignes portées (blind) | false | définition du protocole (lignes affectées à un robot incluses) |
| Couleur n'identifie plus une référence (blind) | false | décision d'Alan (option b) ; référence dans la fiche |
| Attentes fixes dans le contrôle (blind) | low, rejeté | même pratique que les autres contrôles ; pas d'échec observé |
| Cas non testés : 1 référence, < 20 bacs, clavier des radios (blind) | low, rejeté | `Pills` déjà contrôlé au clavier ailleurs ; défaut min(20, bacs) testé au moteur |

## Verification

**Commands:**
- `npm test` (depuis `web/`) -- expected: réussi
- `npm run build` puis `npm run check` (depuis `web/`) -- expected: 0 erreur console ; cadences rapportées (un seul run)

**Manual checks (if no CLI):**
- Inspecter `web/check/demand-desktop.png`, `demand-mobile.png`, `transfer.png`, `mobile.png`.
