---
title: 'Étape 9 — détours autour des robots immobilisés à leur but'
type: 'bugfix'
created: '2026-10-15'
status: 'done'
route: 'oneshot'
baseline_commit: 'b42f62ae9571c47ad9b5632fc6d2cdb7df459dbf'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="Poursuite autorisée par l’utilisateur ; premier correctif borné issu du diagnostic">

## Intent

Une distance libre guide parfois un robot vers un raccourci occupé durablement par
un autre robot arrivé à son but. Aucun sommet plus proche n'étant accessible dans
l'horizon, le robot attend même quand un détour existe. Corriger ce cas dans le
benchmark et le pilotage RHCR de l'entrepôt en guidant la recherche autour des
robots sans trajet engagé et déjà à leur but, sans les déplacer. Garder les
réservations, durées verticales, déterminisme et budget d'opérations.

Régression exigée : sur le graphe du diagnostic, A en2 vers0 doit contourner B
immobile en1 et arriver en11 pas avec horizon8, B restant en1. Couvrir aussi un
graphe dirigé, absence de détour, budget insuffisant, et le même mécanisme dans
l'entrepôt. Les trajets engagés restent traversables après leur libération prévue.
Mesurer l'effet sur les 54 sondes CAP-2 sans inventer de garantie de progrès.

Ce lot ne résout pas la cession de paire ni la prévention des retours qui coupent
les futures missions ; le témoin complet à deux allers-retours peut encore échouer.
Aucune dépendance, modification d'interface, migration ou nouvelle méthode de
pilotage ; étape 9 ouverte et solveur non validé.

</frozen-after-approval>

## Implementation Notes

- Investigation : `rhcr.ts/rollingWindow` et `control.ts/windowPath` utilisent le
  même `windowSearch`, mais produisent leurs heuristiques et réservations selon
  leurs graphes respectifs. `control.ts/clear` propose déjà une cession distincte,
  conservée. Tous les appels ont été recherchés avant modification.
- Aucune action irréversible ni choix produit supplémentaire. Travail antérieur
  conservé dans le dépôt partagé ; autorisation de poursuivre déjà donnée.
- Vérification : tests ciblés, benchmark séquentiel, puis `npm run verify`
  (tests/build/navigateur), captures ordinateur/mobile inspectées ; revue indépendante.
- Le diagnostic antérieur reste un historique au code antérieur : conserver ses
  fichiers et empreintes, ne pas le réécrire avec les nouveaux résultats.
- Implémentation : distance dirigée contrainte MAPF quand un robot arrêté est plus
  proche du but ; préparation limitée à la moitié du budget, repli sur la distance
  libre si elle ne termine pas. Dans l'entrepôt, distance pondérée existante
  contournant les robots au but sans trajet engagé. Aucun état persistant ajouté.
- Quatre tests ciblés passent : détour de11 pas (graphe dirigé et non dirigé),
  obstacle sans détour/but occupé/budget épuisé, obstacles sans rapport dans une
  composante isolée ou une branche entrante, long corridor, parcours complet par
  `step` au sol et par ascenseurs, source libérée par un trajet engagé, déterminisme,
  occupations/réservations et libération des gaines. Une assertion initiale de
  libération de la gaine occupée à l'arrivée a été corrigée selon le contrat existant.
- Premières exécutions ciblée et benchmark interrompues après corrections de revue ;
  leurs mesures ne sont pas retenues. Version finale relancée séquentiellement.

## Review Triage Log

- medium, corrigé : reconstruction globale pour un robot terminé sans rapport ;
  filtre sur la distance et régressions isolée/branche dirigée entrante ; préparation
  plafonnée pour garder du budget à la recherche existante.
- medium, corrigé : le précontrôle glouton de trajet consommait tout le budget sur
  un long corridor et ne garantissait pas de trouver un trajet alternatif optimal ;
  supprimé, corridor de120 arêtes/budget100 désormais vérifié.
- medium, corrigé : couverture du trajet engagé absente malgré le nom du test ;
  ajout d'un robot quittant sa position actuellement égale à son but et contrôle
  de l'attente temporelle pour utiliser sa source après libération.
- medium, corrigé : premier contrôle entrepôt limité à `route` ; parcours complet
  ajouté par `step`, invariants et état identique après chaque pas.
- medium, corrigé : absence de détour pondéré avec ascenseurs ; parcours sur deux
  gaines, transitions de20 pas entières et ressources vérifiées.
- Relecture indépendante finale : aucun nouveau problème concret identifié.
  Limite conservée : préparation contrainte incomplète ⇒ heuristique libre, donc
  détour non garanti avec un budget insuffisant ; pas de garantie de progrès global.

## Évolution vérifiée de l’implémentation

- La préparation inverse globale décrite dans les premières notes a été abandonnée
  après les mesures intermédiaires : trop d'opérations à grande flotte. Version
  retenue : guide spatial ciblé par `windowSearch`, visite unique par sommet, chemin
  dirigé valide sans garantie de plus court détour.
- Le plan initial est calculé avant le guide. Celui-ci n'est essayé que si le
  dernier sommet n'a plus de voisin de distance libre décroissante hors des robots
  au but. Sa préparation utilise au plus la moitié du budget restant ; tout préfixe
  sûr initial est conservé si le guide ou la nouvelle recherche échoue.
- Relecture de cette version : aucun nouveau problème concret identifié ; si le
  plan initial épuise le budget, aucun guide ne peut être préparé. Couvert par les
  contrôles d'épuisement et de conservation du préfixe.
- Les attentes anormales des outils ont traversé les 15–17 octobre ; les durées
  brutes du benchmark concerné incluent ces suspensions et ne sont pas utilisées
  comme preuve de performance matérielle.
- Vérification finale le 17 octobre : quatre tests ciblés passent, benchmark complet
  et comparaison des tâches/empreintes réussis, puis `npm run verify` complet :
  120/120 tests, build, contrôle navigateur, Edge 155/Firefox 157, zéro erreur console.
  Captures courantes ordinateur/mobile et RHCR inspectées. Aucun constat de revue
  différé. Compteurs de retours sur 54 cas : 1 841 → 1 856 ; 11 cas en hausse,
  36 identiques, 7 en baisse ; aucune flotte entièrement revenue à 160 pas.
