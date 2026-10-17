---
title: 'Étape Demande, lot 1 (CAP-1) — commandes tirées d''un profil, file pleine'
type: 'feature'
created: '2026-10-17'
status: 'done'
route: 'dispatch'
baseline_commit: 'c1d98c467488e7d17e8835b778d7fec063f84f04'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-demande/SPEC.md'
  - '{project-root}/.agents/skills/simulation-core/SKILL.md'
  - '{project-root}/.agents/skills/experiment-protocol/SKILL.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Le moteur n'a aucune demande : rien ne dit quelle référence un client veut,
donc aucun débit en lignes/h n'est mesurable (SPEC CAP-1).

**Approach:** Un module pur `sim/demand.ts` tire des commandes monolignes (une référence
chacune) selon le profil du plan, dans une file toujours pleine portée par l'état du
moteur. La k-ième ligne générée ne dépend que de la graine du run, du profil et de k :
deux candidats lancés avec la même graine reçoivent la même suite. Aucun consommateur
dans ce lot (CAP-2 servira les lignes).

## Boundaries & Constraints

**Always:**
- Paramètres de demande dans `Layout.demand` (sauvegardés avec le plan) : `profile`
  `'uniform' | 'concentrated'`, `references` entier 1–500 et ≤ nombre de bacs du plan
  (20 par défaut), `hot`/`share` (X % des références font Y % de la demande, entiers,
  1 ≤ X < Y ≤ 99, 20/80 par défaut), `queue` entier 1–1 000 (50 par défaut).
  Profil par défaut : concentré 20/80 (décision d'Alan, hypothèse illustrative).
  Champ absent (anciens plans) = valeurs par défaut.
- Profil concentré : avec probabilité Y %, référence uniforme parmi les
  max(1, round(X % × N)) premières (0 = la plus demandée) ; sinon parmi les autres.
  Si toutes sont « chaudes », tirage uniforme sur toutes.
- Générateur de demande propre, initialisé depuis la graine du run par un mélange
  constant ; il ne consomme jamais `s.rng` (placement, pilotage inchangés).
- État JSON simple : `s.demand = { rng, generated, lines: number[] }` (références en
  attente, ordre d'arrivée). Servir une ligne la retire et en tire aussitôt une nouvelle.
- `parseLayout` ne garde que les champs connus ; `validateLayout` refuse toute valeur
  hors bornes avec un message en français.

**Never:** `Math.random()`/horloge ; changer l'attribution des articles aux bacs, le
catalogue `ARTICLES`, le rendu ou les missions (lots CAP-2 et CAP-5) ; regroupement,
plafonds, compteurs servies (CAP-3, CAP-4) ; interface.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Même graine, plans différents | graine 7, deux plans/pilotages différents, même `demand` | mêmes 1 000 premières références générées | N/A |
| Autre graine | graines 7 et 8 | suites différentes | N/A |
| File pleine | servir 200 lignes à des positions variées | `lines.length === queue` après chaque service | N/A |
| Concentré | 20/80, N = 20, 10 000 tirages | part des 4 premières références proche de 80 % | N/A |
| N = 1 | `references: 1` | toujours la référence 0 | N/A |
| Hors bornes | `references` 0 ou 501 ou > bacs, `queue` 0, X ≥ Y | plan refusé | `RangeError` |
| Ancien plan | `demand` absent | défauts appliqués, `parseLayout` ne crée pas le champ | N/A |

</frozen-after-approval>

## Code Map

- `web/src/sim/layout.ts` -- type `Layout` (l. 3), `validateLayout` (l. 155), `parseLayout`
  (l. 328), `storageSlots` ; bacs = max(1, floor(emplacements × fill / 100)) comme `createSim`.
- `web/src/sim/sim.ts` -- type `State` (l. 34), `createSim` (l. 62) : créer `s.demand`
  après les bacs ; ne pas toucher `random(s)` ni la mission l. 312.
- `web/src/sim/articles.ts` -- exemple de générateur xorshift à graine mélangée (l. 17) ;
  ne pas modifier dans ce lot.
- `web/src/sim/demand.ts` -- nouveau : défauts, tirage d'une référence, création de la
  file, `serveLine(demand, layout, index)`.
- `web/src/sim/articles.test.ts` -- style de test à suivre (`node --test`, `assert/strict`).

## Tasks & Acceptance

**Execution:**
- [x] `web/src/sim/demand.ts` -- défauts, générateur, `createDemand`, `serveLine` -- module pur unique de la demande
- [x] `web/src/sim/layout.ts` -- champ `demand?`, validation des bornes, copie dans `parseLayout` -- plan sauvegardé et relu à l'identique
- [x] `web/src/sim/sim.ts` -- `State.demand` créé dans `createSim` -- demande portée par l'état JSON
- [x] `web/src/sim/demand.test.ts` -- couvrir chaque ligne de la matrice -- critère CAP-1

**Acceptance Criteria:**
- Given un plan avec `demand`, when `parseConfiguration` le relit, then `demand` est identique.
- Given deux `createSim` de même graine et paramètres, when on compare `s.robots`, `s.bins`, `s.rng`, then ils sont identiques à ceux d'avant ce lot (demande sans effet sur le reste).
- Given `npm test`, then toute la suite passe.

## Implementation Notes

- Fichiers : `sim/demand.ts` et `sim/demand.test.ts` (nouveaux), `sim/layout.ts` (`Layout.demand`, bornes, `parseLayout`, `binCount` partagé avec `createSim`), `sim/sim.ts` (`State.demand`, copie de `demand` dans le plan du run).
- Générateur : mulberry32 sur `seed ^ 0x2545f491`, deux tirages par ligne en profil concentré.
- Identité avec c1d98c4 vérifiée par empreinte SHA-256 de robots, bacs, `rng` et `shipped` (défaut, dense à 60 %, AutoStore).
- Reste pour CAP-2 : un ancien plan prend 20 références par défaut sans contrôle du nombre de bacs ; une file ne porte que des références, sans identifiant de ligne. Le test « sans effet » fait 300 pas et devra être revu quand les missions serviront des lignes.

## Spec Change Log

## Review Triage Log

| Constat | Verdict | Preuve |
|---|---|---|
| `demand` partagé par référence entre brouillon et run (`createSim` copie racks/stations, pas `demand`) | low → patch | `{ ...layout }` garde l'objet ; contredit l'invariant écrit l. 73 ; correction d'une ligne |
| `serveLine` relit les réglages du plan à chaque appel | low → patch (même cause) | `s.layout` est la copie du run : une fois `demand` copié, seule une mutation de l'état lui-même change les tirages |
| Borne « ≤ bacs » recopie `storageSlots` et l'arrondi de `createSim` ; branche AutoStore non testée | medium → patch | formule dupliquée `layout.ts:208` ; aucun test AutoStore ni lien avec `createSim().bins.length` |
| Test « même suite » fait `step()` avant de comparer : cassera dès CAP-2 | low → patch | `generated()` part de `d.lines` courant ; aujourd'hui `step` ne sert aucune ligne |
| Mulberry32 : flux demande = flux missions d'une autre graine, décalé | low, rejeté | décalage pseudo-aléatoire sur 2³² ; recouvrement improbable sur les durées simulées ; inhérent à tout état initial de ce générateur |
| `DEFAULT_DEMAND` mutable | low, rejeté | aucun code ne le modifie |
| `createDemand` sur plan non validé | false | `createSim` appelle `validateLayout` avant |
| X < Y exigé aussi en uniforme | false | la spec fixe 1 ≤ X < Y ≤ 99 sans condition ; défauts 20/80 valides |
| Pas de test de référence figée par rapport à c1d98c4 | low, rejeté | vérifié par empreinte SHA-256 lors de l'implémentation ; tests de déterminisme existants |
| Distribution concentrée partiellement testée | low, rejeté | bornes `[top, N)` correctes à la lecture ; part des chaudes testée |
| `s.rng` non testé à remplissage < 100 % | false | `createDemand` n'utilise que son propre état, jamais `random(s)` |
| Cas d'erreur incomplets (chaînes, `{}`, décimaux) | low, rejeté | `Number.isInteger` et profil inconnu les refusent déjà |
| `docs/ARCHITECTURE.md` non mis à jour ; `tsconfig.tsbuildinfo` non suivi | low → fait en fin de lot | fichier de build supprimé ; carte du code mise à jour avant commit |

## Verification

**Commands:**
- `node --test src/sim/demand.test.ts src/sim/articles.test.ts src/sim/layout.test.ts src/sim/sim.test.ts` (depuis `web/`) -- expected: tous réussis
- `npm test` (depuis `web/`) -- expected: suite complète réussie
