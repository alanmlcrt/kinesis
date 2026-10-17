---
id: SPEC-demande
companions:
  - ../../forge/lab-de-mesure-analyser/forged-idea.md
  - ../../../STORAGE.md
  - ../../../SCOPE.md
  - ../../../../.agents/skills/experiment-protocol/SKILL.md
sources: []
---

> **Contrat canonique**, dérivé de `.memlog.md` le 17 octobre 2026. En cas d'écart, ce noyau
> prime sur `STORAGE.md` (proposition du 13 octobre) et sur `SCOPE.md`.

# Étape Demande

## Why

Le lab doit répondre à « quel candidat tient l'objectif du client, en lignes de commande/h,
avec le moins de robots ». Aujourd'hui, le moteur n'a aucune demande : un robot inactif prend
le bac `(id + retours × 31) % bacs` (`sim/sim.ts`, l. 312), quel que soit l'article. Le débit
mesuré ne dit donc rien d'une demande client, et le lab ne peut rien trancher. Cette étape
est le prérequis de l'étape Lab (décision du 17 octobre).

## Capabilities

- **CAP-1**
  - **intent :** Le moteur tire des commandes monolignes (une référence) d'un profil et d'une graine, dans une file toujours pleine, à l'identique pour tous les candidats comparés.
  - **success :** Test : même profil et même graine donnent la même suite de commandes, quel que soit le plan, le pilotage ou le regroupement ; une autre graine donne une autre suite ; la file n'est jamais vide.
- **CAP-2**
  - **intent :** Chaque mission de sortie sert une ou plusieurs lignes en attente ; le bac est désigné par la règle de choix propre à l'architecture.
  - **success :** Test : tout bac présenté en préparation porte la référence d'une ligne servie ; la formule `(id + retours × 31)` a disparu, en flux comme en cycle fermé ; la règle de chaque architecture figure dans l'export.
- **CAP-3**
  - **intent :** Le regroupement des commandes est un attribut du candidat.
  - **success :** Sur la même suite de commandes, deux regroupements produisent des missions différentes. Le regroupement est sauvegardé avec le plan et relu à l'identique.
- **CAP-4**
  - **intent :** Le moteur compte les lignes servies et en attente ; le débit de saturation en lignes/h est l'unité principale, bacs/h secondaire.
  - **success :** Test de conservation : lignes générées = servies + en attente.
- **CAP-5**
  - **intent :** Profil et regroupement se choisissent dans Concevoir ; Simuler affiche les lignes/h du run, marqué « un seul run ».
  - **success :** Contrôle navigateur (`npm run check`) : choix sauvegardés, valeur affichée égale à celle du moteur, captures ordinateur et mobile inspectées, 0 erreur console.

## Constraints

- File de commandes toujours pleine : on mesure la capacité maximale (stress test), pas un taux de service. Taille de la file réglable dans Concevoir, 50 lignes par défaut, de 1 à 1 000.
- Une ligne est servie à la fin du service à la station de préparation, en flux comme en cycle fermé.
- Le robot sert la plus ancienne ligne en attente dont la référence a un bac libre ; départage déterministe. Station de sortie : règle actuelle `(id + retours) % sorties`, coût d'accès calculé vers elle.
- Règle de choix du bac, commune au moteur et non réglable : le bac libre de la référence au coût d'accès le plus faible (trajet jusqu'à la station, niveau, profondeur de pile pour AutoStore), départage déterministe.
- Profil de commandes à deux valeurs : uniforme ou concentré. Le seuil du concentré (X % des références font Y % de la demande) est réglable dans Concevoir, 20 % / 80 % par défaut, affiché comme hypothèse illustrative.
- Regroupement à deux valeurs : une ligne par visite, ou batch par référence (un bac présenté sert les lignes en attente de sa référence, jusqu'au plafond de cette référence). Plafond réglé par référence dans un simple tableau de paramètres dans Concevoir, 3 lignes par défaut. Pas de vague.
- Stock constant : une ligne = une présentation de bac, sans quantités ni rupture.
- Nombre de références réglable dans Concevoir, de 1 à 500 et au plus le nombre de bacs, 20 par défaut ; quatre formes existantes réutilisées avec des couleurs distinctes, référence lisible dans la fiche du bac.
- Une seule demande pour tous les candidats comparés, avec une graine distincte de celles du placement et du pilotage.
- `sim/` reste pur et déterministe, sans `Math.random()` ni horloge.
- La mesure lignes/h est définie dans `experiment-protocol` avant le code. Les débits antérieurs, en bacs/h et sans demande, sont marqués non comparables.

## Non-goals

- Commandes multilignes : l'opérateur rassemble des sous-commandes monolignes, hors modèle.
- Stock fini, ruptures, mesure du réapprovisionnement et contenance en unités par article (ex. 1 unité par bac pour un article, 5 pour un autre) : demandés par Alan pour plus tard, inscrits à la feuille de route.
- Débit d'arrivée des commandes, calendrier, pics, vagues.
- Écran Lab et refonte d'Analyser (`study.ts`, `Analysis.tsx`) : étape suivante.
- Contraintes client stock à loger et surface au sol maximale : étape Lab.
- Optimiseur ; méthodes de placement par affinité ou répartition.
- Calendrier de réception indépendant, import JSON de calendrier.
- Énergie, pannes, humains dans les allées.

## Success signal

Sur un plan prêt, deux candidats qui ne diffèrent que par le regroupement reçoivent
exactement les mêmes commandes. Simuler affiche pour chacun ses lignes de commande/h
(un seul run), et aucun bac ne sort sans ligne à servir.

## Assumptions

- Le réapprovisionnement synthétique de même référence est conservé tel quel.

## Open Questions

Aucune.

Contradictions de `SCOPE.md` corrigées le 17 octobre à la demande d'Alan : demande définie,
base de normalisation remplacée au Lab par les contraintes client, utilisateur cible défini.
