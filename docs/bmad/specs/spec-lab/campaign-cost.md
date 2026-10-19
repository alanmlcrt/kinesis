# Durée réelle d'une campagne du Lab : chiffrage du 19 octobre 2026

**Estimation calculée depuis des temps mesurés, pas une mesure de campagne.** Elle sert à
choisir la règle de plage ; minimum, plafond et durée simulée restent à mesurer (lot 4).

## Mesures d'entrée (moteur ebf12da, un seul run par cas, Node 22.22)

- Campagne CAP-8 (`check/frozen.mjs`) : 192 réplications de 1 800 s simulées, 8 processus
  en parallèle, 9 min 15 s d'horloge ; temps par réplication : médiane 13,6 s, maximum 156 s ;
  somme des temps 4 244 s, soit un parallélisme effectif de 7,6.
- 8 cas lents de 300 s simulées (`check/speed.mjs`), un à la fois : 0,4 à 5,4 s.
- Pilotage par défaut (`defaultMethod`) : trajet entier en Classique, RHCR ailleurs.
  Temps d'une réplication de 1 800 s à pleine capacité, sous 8 en parallèle (moyenne des
  2 graines) :

| Modèle | Pilotage | Capacité (robots) | t à capacité | Figées (sur 6) |
|---|---|---|---|---|
| skypod-dense | RHCR | 107 | 33 s | 0 |
| skypod-balanced | RHCR | 146 | 28 s | 0 |
| skypod-flow | RHCR | 260 | 40 s | 0 |
| classic-back | trajet entier | 211 | 2 s | 0 |
| classic-cross | trajet entier | 224 | 7 s | 0 |
| lifts-balanced | RHCR | 144 | 151 s | 6 |
| autostore-grid | RHCR | 72 | 56 s | 0 |
| autostore-two | RHCR | 94 | 61 s | 0 |

## Hypothèses du calcul (non mesurées)

1. Temps d'une flotte n interpolé linéairement entre (0, 0) et les flottes mesurées à
   25, 60 et 100 % de la capacité.
2. Temps proportionnel à la durée simulée. **Démentie hors Skypod le 19 octobre** (`check/duration.mjs floor`, un seul run) : temps par seconde simulée à peu près constant en Skypod RHCR, divisé par 2 à 3 entre 300 et 10 800 s en Classique et AutoStore. Indice seulement : 300 s seuls → 1 800 s sous
   charge donnent un rapport de 5 à 13 selon les cas (charge différente, pas une preuve).
3. Horloge = somme des temps / 7,6 (parallélisme mesuré sous Node). Le navigateur
   (`Analysis.tsx`) lance au plus 4 Workers : au moins deux fois plus long, non mesuré.
4. Plateau atteint à la capacité (pire cas de la règle actuelle) ; un plateau plus tôt
   raccourcit d'autant.

## Unité de coût : une passe sur la plage, 1 réplication par flotte, 1 800 s

Somme des temps de réplication, pilotage par défaut :

| Modèle | 1 à 25 % | 1 à 60 % | 1 à 100 % (règle actuelle) |
|---|---|---|---|
| skypod-flow | 15 min | 59 min | 122 min |
| skypod-balanced | 4 min | 22 min | 48 min |
| skypod-dense | 3 min | 16 min | 38 min |
| autostore-two | 5 min | 26 min | 61 min |
| autostore-grid | 1 min | 9 min | 29 min |
| classic-cross | 0 min | 2 min | 9 min |
| classic-back | 0 min | 2 min | 5 min |
| lifts-balanced (toujours figé) | 6 min | 46 min | 156 min |

Horloge d'une campagne ≈ unité / 7,6 × R × (T / 1 800) × nombre de candidats.

## Règle actuelle (1 à plateau, robot par robot)

Pire candidat non figé (skypod-flow, 122 min / 7,6 ≈ 16 min d'horloge par passe) :

| R par flotte | T simulé | 1 candidat | 3 candidats |
|---|---|---|---|
| 5 | 1 800 s | 1,3 h | 4,0 h |
| 10 | 1 800 s | 2,7 h | 8,0 h |
| 10 | 3 600 s | 5,3 h | 16 h |
| 10 | 10 800 s | 16 h | 48 h |
| 30 | 10 800 s | 48 h | 144 h |

Candidat le plus léger (classic-back, trajet entier) : moins d'une minute par passe ;
10 réplications de 10 800 s ≈ 40 min par candidat. R = 5, 10, 30 sont des valeurs de
calcul : le minimum réel n'est pas mesuré, et la convergence peut en demander plus.

## Options (aucune décidée)

Coût rapporté au pire candidat non figé, en horloge, sous les hypothèses ci-dessus.

- **A. Règle actuelle.** Robots au robot près sur toute la plage, plateau visible.
  16 min × R × T/1 800 × candidats : impraticable dès R = 10 et T = 10 800 s (48 h pour 3).
- **B. Pas grossier (10 % de la capacité, 10 flottes) puis affinage au robot près entre les
  deux flottes qui encadrent l'objectif.** Passe d'environ 21 min de somme, ≈ 2,8 min
  d'horloge, soit ≈ 6 fois moins que A ; R = 10, T = 10 800 s, 3 candidats ≈ 8,3 h.
  Robots retenus : toujours une flotte simulée, au robot près, non interpolée. Change :
  courbes à 10 points hors affinage (CAP-5 « sans saut » à réécrire) ; suppose que
  lignes/h ne repasse pas au-dessus de l'objectif sous l'encadrement (faux si la courbe
  n'est pas croissante avant le coude).
- **C. Plage bornée par l'objectif : robot par robot depuis 1, arrêt à la première flotte
  dont la borne basse de l'IC dépasse l'objectif.** Coût proportionnel à l'objectif
  (objectif tenu vers 60 % de la capacité : 59 / 122 de A). Robots au robot près conservés ;
  plateau et saturation non vus (contredit la décision Q1 d'Alan, « voir le point
  de saturation ») ; à robots fixés, rien ne change.
- **D. Durée simulée plus courte.** Coût proportionnel à T : 3 600 s divise par 3 le coût
  à 10 800 s. Aucun effet sur la règle des robots. T n'est pas encore mesuré : le critère
  approuvé du lot 4 (durée la plus courte à ±5 % de 10 800 s) peut retenir 10 800 s.
- **E. Réplications différenciées : passe de repérage à R minimum, convergence complète
  seulement sur les flottes qui encadrent l'objectif.** Coût de repérage ÷ (R plafond /
  R minimum). Courbes de repérage à IC larges, souvent « incertain » ; même règle de robots
  que B ou C pour la flotte retenue.

B, C, D et E se combinent. Exclu par le protocole : mélanger deux durées simulées dans une
même courbe (même T pour tous les points).

## Décisions d'Alan du 19 octobre et budget de 10 min

Retenu : option D (plage complète conservée, durée simulée bornée d'avance), plafond de
temps, lancement de 10 min au plus. Budget par candidat pour 3 candidats : 3,3 min
d'horloge. Produit R × T admissible par flotte, sous Node (estimation, mêmes hypothèses) :

| Modèle | Passe à R = 1, 1 800 s | R × T max par flotte | Exemple à R = 2 |
|---|---|---|---|
| skypod-flow | 16 min | ≈ 375 s | T ≈ 190 s |
| autostore-two | 8 min | ≈ 750 s | T ≈ 375 s |
| skypod-balanced | 6,3 min | ≈ 950 s | T ≈ 475 s |
| classic-back | 0,7 min | ≈ 9 000 s | T ≈ 4 500 s |

Navigateur (4 Workers) non mesuré : budget réel plus bas. Le figement se lit sur les
120 dernières secondes ; une réplication de moins de 120 s n'est jamais marquée.
