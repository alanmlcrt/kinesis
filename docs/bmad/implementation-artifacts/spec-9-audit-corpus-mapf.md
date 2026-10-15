---
title: 'Étape 9 — audit explicite du corpus MAPF 3D'
type: 'feature'
created: '2026-10-15'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - '{project-root}/docs/bmad/specs/spec-validation-etape-9/SPEC.md'
  - '{project-root}/docs/VALIDATION.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problème :** Le benchmark connaît les paires départ = arrivée, mais ne fournit pas d’audit autonome avec un refus automatisable du corpus officiel sans mouvement. Son import CSV n’a pas de régression dédiée et accepte certains champs manquants via la conversion numérique.

**Approche :** Commencer CAP-1 par un audit indépendant du solveur : importer strictement les graphes/scénarios, compter les paires officielles stationnaires et mobiles, écrire un rapport traçable puis refuser explicitement un corpus entièrement stationnaire lorsque ce contrôle est demandé. Conserver les sondes dérivées existantes et le statut scientifique partiel. Ni interface, ni moteur, ni dépendance, ni seuil de progrès ne sont modifiés.

</frozen-after-approval>

## Implementation Notes

- Route courte : aucun choix d’usage non résolu pour cet audit, aucune opération irréversible ; changements limités à `web/check/mapf3d.mjs`, son test Node, la commande `npm test` et la documentation de preuve. Le corpus mobile absent reste une limite scientifique et ne bloque pas cet outil.
- Réutiliser l’import ZIP et les graphes existants ; extraire l’audit pour les deux chemins, avec option `--audit-only` et contrôle `--require-mobile`. Rapport écrit avant le refus ; aucun probe lors d’un audit seul. Les tests synthétiques n’affirment rien sur la provenance d’un corpus scientifique.
- Régressions prévues : graphes orientés et IDs non contigus ; champs vides/fractionnaires/hors borne ; colonnes invalides ; doublons d’agents/départs ; buts partagés autorisés ; comparaison numérique départ/but ; corpus vide/incomplet ; rapport conservé avant l’erreur.
- Vérification : tests ciblés, audit réel positif et refus attendu du contrôle mobile, benchmark complet puis `npm run verify` (tests/build/navigateur), inspection des captures produites. Pas de clôture de l’étape 9.
- Implémentation : audit CSV partagé par les deux modes, rapport indépendant avec empreintes et comptages par fichier ; mode audit sans passage au solveur. Graphes relus pour les sondes après l’audit pour éviter de conserver tous les graphes simultanément en mémoire.
- Revue indépendante effectuée ; les quatre constats sont corrigés avec régressions. Huit tests dédiés passent, dont cinq lancements CLI sur des ZIP miniatures fabriqués dans un dossier temporaire, sans archives officielles ni modification des fichiers utilisateur.
- Contrôle de provenance ajouté : une archive dont les empreintes diffèrent ne reçoit pas automatiquement la date historique du téléchargement ; test CLI sur les fixtures. Aucun nouveau téléchargement ni changement du décodeur ZIP.
- Revue : seule couche configurée Blind Hunter exécutée sur le diff du lot ; aucune couche configurée omise. Les modifications antérieures du dépôt ont été exclues de cette revue et de l’indexation du commit de ce lot.
- Validation finale : benchmark puis `npm run verify` exécutés séquentiellement, réussite des 108 tests, du build et des contrôles navigateur avec zéro erreur console. Edge/Firefox réussis ; captures finales ordinateur/mobile inspectées. Le contrôle mobile négatif est un refus attendu du corpus, distinct d’un échec de test.

## Review Triage Log

- **medium, corrigé** — Un nom de carte répété dans deux dossiers pouvait masquer une carte absente ; unicité contrôlée et contre-exemple ajouté.
- **medium, corrigé** — Dix fichiers ne garantissaient pas les graines 0–9 nécessaires aux sondes ; suffixes et unicité contrôlés, remplacement et duplication testés.
- **medium, corrigé** — Un CSV de carte orphelin échappait à l’audit ; couverture de tous les fichiers Nodes/Edges contrôlée, régression ajoutée.
- **medium, corrigé** — Les tests de fonctions ne couvraient pas le branchement CLI ; processus réels sur fixtures testent audit seul, contrôle mobile positif/négatif, absence d’écriture des résultats de sondes et option inconnue.
- **medium, corrigé après relecture** — L’audit du parcours CLI précédent pouvait masquer une absence d’écriture avant le refus ; le test supprime désormais le rapport avant chaque appel strict et exige sa recréation.
