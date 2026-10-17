---
id: SPEC-validation-etape-9
companions:
  - matrice-validation.md
  - ../../../SCOPE.md
  - ../../../VALIDATION.md
  - ../../../VERIFICATION.md
  - ../../../ARCHITECTURE.md
  - ../../../PROFILES.md
  - ../../../../.agents/skills/experiment-protocol/SKILL.md
sources: []
---

# Validation restante de l’étape 9

Contrat dérivé du journal canonique `.memlog.md` et des documents référencés, le 15 octobre 2026. Lire les companions avec ce noyau ; les résultats historiques ne constituent pas une nouvelle validation.

## Why

L’étape 9 doit permettre de juger les résultats de Kinesis sur des preuves reproductibles. Le noyau RHCR existe et les sondes ont motivé le maintien de TypeScript/Workers, mais les archives MAPF 3D téléchargées ne contiennent aucun trajet non nul et la progression dense reste incomplète. Il faut lever ou qualifier ces limites avant toute conclusion scientifique.

## Capabilities

- **CAP-1**
  - **intent:** Disposer d’un corpus MAPF 3D mobile traçable pour évaluer le solveur contre la référence publiée.
  - **success:** Provenance, version, empreintes, audit des graphes et scénarios et cas mobiles sont reproductibles ; scénarios officiels et dérivés restent distingués. Sans corpus officiel exploitable, la reproduction publiée reste bloquée (V1).
- **CAP-2**
  - **intent:** Qualifier les tâches départ–but–départ et les destinations partagées encore absentes de la validation.
  - **success:** Leur sémantique et leurs cas de référence sont documentés ; chaque exécution fournit un verdict indépendant de sécurité et un bilan d’achèvement. L’écart à la référence est explicite (V2).
- **CAP-3**
  - **intent:** Établir où les pilotages restent sûrs et progressent dans les entrepôts denses de Kinesis.
  - **success:** Les cas retenus produisent des compteurs par réplication et des contre-exemples rejouables ; arrêt, famine et épuisement de budget sont distingués quand le diagnostic le permet. L’adaptation entrepôt est contrôlée séparément du benchmark synchrone (V3).
- **CAP-4**
  - **intent:** Évaluer le comportement de longue durée des trois architectures avec un protocole comparable.
  - **success:** Skypod, Ascenseurs et AutoStore disposent de campagnes exportées et recalculables, avec plans, charges, graines, réplications et IC 95 %. Les variantes Skypod sont explicites ; régime établi et durée complète ne sont pas mélangés (V4).
- **CAP-5**
  - **intent:** Décider sur preuves de la clôture de l’étape 9 et du maintien de la technologie.
  - **success:** Un dossier distingue validité du corpus, sécurité, progression, coût de recherche et coût de rendu ; il statue sur chaque critère convenu et conserve les limites et échecs. La décision technologique est justifiée par des mesures actuelles (V5).

## Constraints

- Conserver « solveur non validé » tant que les limites scientifiques demeurent ; aucune validation industrielle, garantie générale de progrès, de complétude ou d’optimalité n’est déduite des tests.
- Un seul moteur TypeScript pur, déterministe à graine et paramètres identiques ; préserver tâches, durées et ressources exclusives. Aucun changement de technologie ou ajout de dépendance décidé par ce cadrage.
- Appliquer `experiment-protocol` : graines explicites, R et IC Student 95 %, chauffe déclarée, données brutes et manifeste ; charge et base de normalisation explicites pour toute comparaison. Distinguer temps simulé, opérations et temps de calcul.
- Une chauffe MSER-5 acceptée ne prouve ni stationnarité ni progrès. Une absence de sortie ne suffit pas à diagnostiquer un blocage. Une mesure sur durée complète inclut le démarrage.
- Chaque future correction laisse une régression reproductible ; les contrôles ciblés précèdent `npm run verify` sur le code courant. Le benchmark MAPF est un contrôle séparé. Captures et concordance moteur/rendu sont vérifiées selon l’impact.
- Les critères Q1–Q4 ci-dessous sont fixés avant le verdict final ; aucun seuil n’est inventé par cette spec. Les décisions du contrat de travail du dépôt restent applicables.

## Non-goals

- Réaliser A2 (croisement), B (missions), C (indicateurs), D (hypothèses), les commandes ou les quantités d’articles.
- Prescrire un nouveau solveur, migrer le moteur, ajouter une dépendance ou calibrer un système industriel.
- Exécuter les campagnes dans ce cadrage, cocher l’étape 9 ou retirer la mention « solveur non validé ».

## Success signal

- Le cadrage est exploitable lorsque chaque manque a une preuve attendue et une règle de verdict dans `matrice-validation.md`. La validation produit sera acquise seulement après résolution des décisions ouvertes, exécution des contrôles et rapport des résultats ; aucun acquis historique ni contrôle documentaire ne suffit à clôturer l’étape 9.

## Assumptions

- Les flottes 20/100/300 et les graines 0/1/2 des sondes historiques sont un point de départ à reconfirmer, sans constituer une couverture suffisante ; les capacités des plans restent contraignantes.

## Open Questions

- **Q1 — Corpus :** quelle source/version officielle fournit les scénarios mobiles reproductibles ? Sans elle, seule une validation partielle sur scénarios dérivés est possible.
- **Q2 — Progression :** quels cas et critères d’achèvement, de famine et d’absence de progrès accepter pour chaque pilotage/profil, notamment le classique dense ?
- **Q3 — Campagnes :** quels plans, flottes, graines, durées et nombres de réplications composent la matrice finale des essais longs ?
- **Q4 — Passage à l’échelle :** quels budgets de calcul et de rendu, sur quelle machine et quelle durée d’observation, conditionnent le maintien technologique et la clôture ?
