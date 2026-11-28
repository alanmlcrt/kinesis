# AGENTS.md — contrat de travail (Claude et Codex)

<!-- bmad:context -->
<!-- Vérifié le 2026-10-17 contre 467607e (arbre de travail non commité). Géré par bmad-project-context ; le contenu entre ces marqueurs est remplacé au rafraîchissement. Garder hors des marqueurs ce qui doit être préservé. -->

## Kinesis

Studio 3D dans le navigateur pour comprendre et optimiser un entrepôt robotisé. React +
React Three Fiber + drei, TypeScript strict, Vite, dans `web/`. Périmètre : `docs/SCOPE.md` ;
étape en cours : `docs/ROADMAP.md` ; carte du code : `docs/ARCHITECTURE.md`. Un seul contrat
pour Claude (via `CLAUDE.md` → `@AGENTS.md`) et Codex (lit ce fichier directement).

## Politique

- Jamais sans accord explicite de l'utilisateur : ajouter une dépendance, créer un remote,
  `git push`, `git merge` vers `main`.
- Ne jamais contourner le hook `pre-commit` (`--no-verify`) ; s'il échoue, corriger la cause.
- Une étape à la fois, celle de `docs/ROADMAP.md` : ne pas commencer la suivante ni préparer
  le terrain pour plus tard.
- Le plus simple qui marche : aucune abstraction pour un besoin futur.
- Un bug trouvé se corrige avant d'ajouter quoi que ce soit.
- N'inventer aucun chiffre, aucune performance, aucune référence ; une cadence est mesurée,
  jamais estimée.
- Un manque ou une contradiction dans `docs/SCOPE.md` se signale à l'utilisateur, sans trancher.
- Ne jamais présenter des tests réussis comme une garantie de tous les usages futurs.

## Début et fin de session (Claude et Codex travaillent à tour de rôle)

- Avant toute autre action : lire `docs/ROADMAP.md`, puis `docs/JOURNAL.md` depuis le haut
  au moins jusqu'à la dernière entrée de l'autre agent ; `git status` et `git log --oneline -10`
  pour voir le travail non commité ou commité par l'autre.
- Lire `docs/SCOPE.md` et `docs/VERIFICATION.md` avant de modifier un comportement,
  `docs/ARCHITECTURE.md` avant de modifier la structure (et le tenir à jour).
- Dire dans la première réponse ce qui a changé depuis la dernière session.
- En fin de session, avant de rendre la main : entrée en tête de `docs/JOURNAL.md`, signée
  `- AAAA-MM-JJ — Claude — …` ou `— Codex — …`, et feuille de route à jour.
- En cochant une étape, relire toute `docs/ROADMAP.md` et corriger chaque mention devenue
  fausse (« reste à réaliser », ordre des étapes).
- Rapporter ce qui marche, ce qui ne marche pas et les chiffres mesurés, puis attendre
  l'utilisateur.

## Où sont les choses

- Lire le skill concerné avant de commencer et le citer dans le rapport (`.agents/skills/`,
  vu par Claude via la jonction `.claude/skills/`) :
  - `ponytail` : toujours, avant d'écrire du code.
  - `simulation-core` : avant de toucher à `web/src/sim/`.
  - `realtime-3d` : avant la scène 3D ou tout code exécuté à chaque image.
  - `design-direction` : avant toute interface, visualisation ou mise en page ; prime sur
    `ui-ux-design` (à lire avant de concevoir un écran).
  - `experiment-protocol` : avant tout code de mesure, de campagne, d'indicateur affiché ou d'export.
  - `web-design-guidelines` : audit d'un écran avant de le déclarer fini ; `web-accessibility` :
    clavier, focus, ARIA, contraste.
- BMAD 6.12.4 (`docs/BMAD.md`, skills `bmad-*`) : ses workflows obéissent à ce contrat, aux
  skills Kinesis et à l'étape en cours ; leurs documents vont dans `docs/bmad/`.
- Documents du projet : uniquement dans `docs/`.
- Expériences sans navigateur : `npm run experiment -- --help` (depuis `web/`), mêmes fonctions `sim/` que
  l'écran Analyser ; `--out` garde le lancement complet,
  rejouable et importable dans Analyser (bouton « Importer ») ; rapports gardés dans `docs/bmad/experiences/`.

## Lancer et vérifier

- Toutes les commandes npm se lancent depuis `web/` : il n'y a pas de `package.json` à la racine.
- Ne pas lancer `npm run verify` par défaut : long et coûteux en jetons. Vérifier ce qui vient
  d'être implémenté et ce qu'il peut affecter, avec les tests ciblés
  (`node --test src/sim/<module>.test.ts`, ou `check/mapf3d.test.mjs`).
- Interface, scène ou rendu modifiés : `npm run build` puis `npm run check`, seul contrôle
  navigateur. Il sert `web/dist` via `vite preview` : sans build préalable, il teste l'ancien.
- `npm run verify` complet seulement en cochant une étape de la feuille de route, ou à la
  demande de l'utilisateur. Le hook `pre-commit` lance déjà garde-fous, `npm test` et build.
- Ne pas lancer `npm run benchmark` en même temps que `npm run check` : le chevauchement fausse
  les cadences et les temps mesurés ; les enchaîner.
- Couvrir le parcours normal, les cas limites et les erreurs récupérables touchés ; toute
  correction de bug laisse un contrôle de régression reproductible.
- Contrôler invariants du moteur, déterminisme et concordance moteur/rendu quand ils sont
  concernés, ainsi que redémarrages et ressources de la scène.
- Changement d'interface : inspecter les captures réellement produites dans `web/check/`, sur
  ordinateur et fenêtre mobile ; les assertions seules ne valident pas le rendu.
- Un échec bloque « terminé » : corriger puis relancer les contrôles touchés. Consigner dans le
  journal commandes, cas exercés, résultats mesurés et limites restantes.
- Sorties shell : Claude passe par `rtk` automatiquement (hook) ; Codex préfixe les commandes
  bavardes (`rtk npm test`, `rtk npm run build`, `rtk git status`).

## Conventions qui diffèrent des habitudes

- `web/src/sim/` est un module TypeScript pur, sans React ni three.js, seule source de vérité :
  aucune règle du modèle dans les composants React ou la scène. Seule exception déclarée :
  l'interpolation d'affichage entre deux pas.
- Un seul moteur, plusieurs profils d'architecture : jamais de second moteur par technologie.
- Déterminisme à graine donnée : pas de `Math.random()` ni d'horloge dans `sim/`.
- Tests : lanceur intégré `node --test`, jamais vitest ou jest.
- Toute mesure affichée suit `experiment-protocol` (réplications, IC, base de normalisation,
  « un seul run » quand c'en est un).

## Pièges connus

- Les demandes ne sont souvent pas menées à terme : avant de conclure, reprendre la demande
  point par point et nommer explicitement ce qui n'est pas fait ou pas vérifié.

<!-- /bmad:context -->
