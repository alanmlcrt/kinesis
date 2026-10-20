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
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-2-securite-pilotage.md`
  summary: Lifts en fenêtre ou RHCR se fige (gaines encerclées, montée de plusieurs niveaux plus longue que l'horizon) ; piste : réserver le trajet vertical d'un seul tenant.
  evidence: lifts-balanced 40×22, fenêtre, 28 robots, graine 1 : 0 ligne servie en 1 h, avant et après les règles R1 à R4.
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-2-securite-pilotage.md`
  summary: Classique en fenêtre ou RHCR se fige (embouchures d'allées de grimpe occupées, face-à-face en voie unique) ; piste : verrou de sens par allée.
  evidence: classic-back 40×22, fenêtre, 34 robots, graine 1 : 9 lignes en 1 h puis figé ; prototype avec interdiction d'arrêt aux embouchures : 40 lignes, toujours figé.
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-6-ecran-analyser.md`
  summary: Mesure « après chauffe » au Lab (MSER-5 sur les lignes servies par fenêtre de 10 s), prévue par SPEC.md (Assumptions) dans le mode expert, non faite au lot 6.
  evidence: `converge` et `verdict` ne lisent que lignes/h en durée complète (`linesPerHour`) ; brancher la chauffe toucherait `converge`/`launch.ts`, hors du lot 6 (écran seul).
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-6-ecran-analyser.md`
  summary: Affichage des réplications figées (colonne « Figées », point « incertain ») non exercé dans le navigateur.
  evidence: `check/analyser.mjs` (deux petits plans 24 × 16, 300 s et 1 800 s) n'impose aucun cas figé et n'en vérifie pas l'affichage ; reprend l'entrée du lot 1 ci-dessus.
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-6-ecran-analyser.md`
  summary: Aucun contrôle navigateur d'un lancement où un candidat éliminé précède un candidat simulé (rangs `configuration` décalés par rapport à l'ordre du cahier).
  evidence: `check/analyser.mjs` ne lance que des candidats tous simulés ; le décalage n'est couvert que par la logique de `simulated()` et le champ `configuration` du manifeste.
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-6-ecran-analyser.md`
  summary: Chemin « Budget épuisé pendant la sonde : aucun résultat » non contrôlé.
  evidence: aucun test ni contrôle navigateur ne fait expirer le budget avant la fin de la sonde (budget minimal 30 s, sondes des petits plans en moins d'une seconde).
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-6-ecran-analyser.md`
  summary: Taille d'un essai enregistré face au quota d'environ 5 Mo du `localStorage` non mesurée.
  evidence: un essai garde plans et séries `lines`/`served` de chaque réplication (jusqu'à plus de 1 000 réplications au contrôle) ; seul le message de quota dépassé est testé (`preferences.test.ts`, stockage simulé).
- source_spec: `docs/bmad/implementation-artifacts/spec-lab-7-blocages-classique-lifts.md`
  summary: Après R6 et R7, Classique et Lifts en fenêtre/RHCR/cession restent figés sur tous les plans 48 × 32 de la campagne (36/36 et 18/18), bien que les deux cas reproduits sur petits plans soient débloqués ; décider si l'on prototype verrou de sens et réservation verticale (non autorisés par la spec, les deux cas n'étant plus figés).
  evidence: `docs/bmad/lab-figees-avant.jsonl` / `lab-figees-apres.jsonl` : 58 → 56 figées, gain seulement en AutoStore deux côtés ; bacs Classique 954 → 1 304, Lifts 0 → 136 (figement plus tardif).
