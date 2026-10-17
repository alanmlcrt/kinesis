# Travail différé

- source_spec: `docs/bmad/implementation-artifacts/spec-demande-3-compteurs.md`
  summary: En flux, les lignes sont comptées en fin de service en station et les bacs (`shipped`) en bout de convoyeur ; « lignes par présentation » doit utiliser un seul événement.
  evidence: `completedServices` renvoie `shipped` en flux (`flow.ts`), alors que `Demand.served` compte en station ; le décalage fausserait le ratio exigé par `experiment-protocol` à l'étape Lab (présentations = `Σ visits` serait cohérent).
