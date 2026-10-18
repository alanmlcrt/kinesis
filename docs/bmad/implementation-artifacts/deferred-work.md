# Travail différé

- source_spec: `docs/bmad/implementation-artifacts/spec-demande-3-compteurs.md`
  summary: En flux, les lignes sont comptées en fin de service en station et les bacs (`shipped`) en bout de convoyeur ; « lignes par présentation » doit utiliser un seul événement.
  evidence: `completedServices` renvoie `shipped` en flux (`flow.ts`), alors que `Demand.served` compte en station ; le décalage fausserait le ratio exigé par `experiment-protocol` à l'étape Lab (présentations = `Σ visits` serait cohérent).
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-1-protocole-blocage.md`
  summary: Contrôler dans le navigateur l'affichage des réplications figées (« n figées », point sans chiffre) sur l'écran Analyser du lot 6.
  evidence: le scénario de `check/bench.mjs` n'a aucun point figé ; les branches d'affichage du lot 1 ne sont couvertes par aucune assertion.
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-1-protocole-blocage.md`
  summary: Décider comment une forte part de réplications figées pèse sur la convergence et le verdict (lots CAP-3 et CAP-5).
  evidence: une flotte à 28 figées sur 30 garde une moyenne sur les 2 restantes, biaisée vers le haut ; le balayage du 17 octobre montre des figements systématiques en Classique, AutoStore et Lifts.
