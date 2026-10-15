---
title: 'Étape 9 — tâches MAPF aller-retour et buts partagés'
type: 'feature'
created: '2026-10-15'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - '{project-root}/docs/VALIDATION.md'
  - '{project-root}/docs/bmad/specs/spec-validation-etape-9/SPEC.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problème :** Le benchmark ne vérifie encore que des trajets aller simples. Il ne distingue pas la visite d’un but intermédiaire du retour au départ, ni la congestion de buts partagés demandée par CAP-2.

**Approche :** Ajouter au benchmark des tâches départ–but–départ utilisant le noyau RHCR existant, sans modifier le moteur ni l’application. Le retour commence individuellement après la visite du but ; les robots restent dans le graphe, y compris après leur retour. Contrôler indépendamment les mouvements exécutés, les conflits et les dates de visite/retour. Garder les sondes aller simples et leur protocole inchangés ; distinguer les nouveaux scénarios dérivés et les tâches inachevées. Aucune clôture scientifique ni nouveau seuil de progression n’est décidé.

</frozen-after-approval>

## Implementation Notes

- Route courte : extension locale de `web/check/mapf3d.mjs` et de ses tests, sans nouvel appelant applicatif ni changement irréversible ; les conventions du benchmark sont explicites et les inconnues de clôture scientifique restent hors de ce lot.
- Réutiliser `rollingWindow`, `distances`, l’import CSV et le contrôle de sécurité. Replanification h = 1, horizon 8, budget 100 000 et limite 160 conservés. Pas de durée de service ajoutée : la visite occupe un instant discret ; au pas suivant le robot cherche son départ. Cette orchestration conservatrice n’est pas le planificateur multi-but des auteurs.
- Scénarios dérivés : deux cartes et graines 0/1/2, flottes 20/100/300 existantes. Départs = premières positions du CSV ; buts = positions suivantes, distinctes des départs, partagées par groupes de 1, 2 ou 8 au plus. Dernier groupe éventuellement plus court, effectif exporté. Les paires officielles restent inchangées dans l’audit.
- Export : tâches avec IDs CSV et sommets officiels, paramètres, dates individuelles de visite/retour ou absence, état final, compteurs et empreinte de la trajectoire exécutée. Les trajectoires sont contrôlées puis condensées par hash ; les entrées suffisent à rejouer le calcul déterministe.
- Cas à tester : trajet simple complet, buts partagés successifs sans disparition, départ = but à t = 0 (tâche dégénérée explicitement comptée), budget épuisé, limite nulle/exacte, retour impossible sur graphe orienté, déterminisme, entrées invalides et rejet indépendant d’une collision/échange/hors-graphe.
- Vérification : tests ciblés, revue indépendante avec corrections, benchmark puis `npm run verify` séquentiels, captures finales ordinateur/mobile inspectées et journal/feuille de route actualisés. Ne pas lancer la longue suite avant la fin des corrections de revue.
- Implémenté dans les deux fichiers prévus : sept tests nouveaux, 15 tests ciblés réussis. Noyau et application inchangés. Retour et visite relus depuis la trajectoire exécutée ; limites atteintes et phases finales exportées explicitement.
- Provenance du code : révision Git complète quand disponible, plus SHA-256 du script de benchmark et du noyau RHCR. Les hashes identifient le code réellement exécuté, même si le dépôt diffère du commit indiqué ; la révision seule ne suffit pas.
- Seule couche de revue configurée (Blind Hunter) lancée, aucune couche omise ; modifications antérieures exclues du périmètre.
- Après revue : construction/export isolés dans `derivedRoundTrip`, avec test de relecture JSON puis rejeu de l’empreinte sur des IDs non contigus et un ordre de sommets non numérique. Huit tests nouveaux, 16 tests ciblés réussis. Cardinalités 18 aller simples/54 aller-retour imposées au benchmark.
- Validation finale : benchmark et comparaison historique réussis, puis `npm run verify` complet : 116/116 tests, build, contrôle navigateur et Edge/Firefox, 0 erreur console. Captures ordinateur/mobile du build courant inspectées. La mention « done » concerne ce lot d’implémentation, l’étape 9 et la validation scientifique restant ouvertes.

## Review Triage Log

- **low, corrigé** — Limite entière non sûre acceptée ; `Number.isSafeInteger` et contre-exemple ajoutés. Pas de plafond scientifique inventé : le benchmark utilise toujours 160 pas.
- **medium, corrigé** — Trajectoire trouée à t = 0 acceptée par `every` ; vérification de tous les indices et régression ajoutées, entrées de tâches également contrôlées.
- **medium, corrigé** — Construction/export non exercés ; fonction extraite et testée pour groupes 1/2/8, groupe final incomplet, buts disjoints, identités et positions officielles.
- **medium, corrigé** — Empreinte sans contrôle de rejeu ; rapport sérialisé puis relu et rejoué sur graphe à IDs non contigus, hash et dates comparés.
- **medium, corrigé et vérifié** — Conservation des sondes initiales : cardinalité assertée ; comparaison des neuf champs déterministes des 18 sondes au rapport du commit `ab2b29fb99063a662dd5eabdce36a42f4c58d810` réussie après le benchmark, hors temps réels. Commande reproductible dans VERIFICATION.
- Relecture des corrections : aucun défaut résiduel démontrable trouvé ; comparaison historique encore requise avant conclusion.
- Comparaison historique réussie ; intégrité des deux empreintes de code et des compteurs du rapport contrôlée. 54 sondes/7 560 occurrences, 3 090 visites et 1 841 retours, zéro cas entièrement achevé à 160 pas. Aucun conflit détecté ; aucun progrès global ou état bloqué définitivement n’en est déduit.
