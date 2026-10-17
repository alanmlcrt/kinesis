# Lab de mesure (onglet Analyser) — idée durcie, 17 octobre 2026

## Question
- Le lab répond à une seule question : **quel candidat tient l'objectif du client avec le moins de robots ?** Il peut aussi être lu à robots fixés : quel candidat fait le plus.
- Les données d'entrée sont 1 à 3 candidats (plan + exploitation) et une plage de robots. Le résultat est une courbe débit/robots par candidat. Le nombre de robots retenu est mesuré au robot près, jamais interpolé.
- Explorer (Concevoir + Simuler, un seul run) est distinct de trancher (Analyser). L'utilisateur cherche, le lab arbitre. Il n'y a pas d'optimiseur.

## Demande (cahier des charges client)
- Profil de commandes. Les commandes sont tirées au sort selon ce profil, par la graine, de façon déterministe.
- L'objectif s'exprime en **lignes de commande/h** ; les bacs/h passent dans Détails.
- Stock à loger et surface au sol maximale : deux contraintes facultatives et distinctes. Un candidat qui ne les respecte pas est éliminé, motif affiché. Elles remplacent la base de normalisation.
- Règle de choix du bac : fixée par l'architecture, non réglable. Le regroupement des commandes (par commande, batch, vague) fait partie du candidat.

## Mesure
- Le lab décide seul du protocole. Il vise une demi-largeur d'IC 95 % ≤ 5 % de la moyenne, avec un minimum de réplications et un plafond de temps (à **mesurer** avant de le fixer).
- Tenir l'objectif veut dire que la borne basse de l'IC est au-dessus de l'objectif. A et B sont « différents » si leurs IC sont disjoints, sinon « équivalents à ±5 % ».
- Un point qui ne converge pas est affiché « incertain », sans chiffre. Une réplication figée est marquée « blocage du pilotage » et n'est jamais comptée comme un débit faible.

## Écran
- Trois blocs : cahier des charges, verdict en une phrase avec les courbes et leur bande d'incertitude, tableau des essais. Détails est repliable (R, IC, graines, bacs/h, règle de choix du bac, version du code, mode expert).
- Ligne d'honnêteté permanente : `précision ±5 % · solveur non validé · modèles non calibrés · Détails`.
- Tableau des essais rangé par cahier des charges, conservé et exportable. Un essai est marqué « à refaire » si le moteur a changé.
- Visuel moderne : plus de vide, le verdict au premier plan. Les animations portent du sens uniquement (courbes au fil des réplications, bande qui se resserre, verdict en fondu, essai qui glisse à son rang), avec `prefers-reduced-motion` respecté.

## Rejeté
- Banc un-paramètre-à-la-fois (`sim/study.ts`) : il répond à une question que l'utilisateur ne se pose pas.
- Réglages de protocole à l'écran et avertissements empilés : c'est ce qui a fait échouer les écrans des étapes 6 et 7a.
- Bacs/h comme unité de verdict : cette unité pénalise le batch à tort.
- Base de normalisation choisie par l'utilisateur : remplacée par les contraintes du client.
- Optimiseur automatique.
- Suite de la validation académique MAPF 3D (étape 9) : le corpus officiel ne contient aucun trajet mobile.

## Ordre (décidé, avant la fin de l'étape 9, désormais suspendue)
1. Retirer « Rangement » du banc actuel : bug, son effet affiché est du bruit (ABC ne change que l'étiquette des bacs).
2. Étape Demande : commandes, lignes/h, regroupement, règle de choix du bac par architecture.
3. Étape Lab : nouvel écran, en gardant `campaign.ts` et les Workers, et en remplaçant `study.ts` et `Analysis.tsx`. Détection de blocage incluse.

## Fissures restantes
- `docs/SCOPE.md` ne définit pas l'utilisateur cible et donne la demande pour réglable alors qu'elle n'est pas implémentée.
- La durée réelle d'une campagne dans le navigateur n'est pas mesurée.
- Une précision de ±5 % près du coude peut ne jamais converger. Le plafond de temps décidera souvent à sa place.
- Le détail des profils de commandes et la taille des batchs sont à trancher à l'étape Demande.
