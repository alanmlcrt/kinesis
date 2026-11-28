---
id: SPEC-lab
companions:
  - campaign-cost.md
  - ../../forge/lab-de-mesure-analyser/forged-idea.md
  - ../spec-demande/SPEC.md
  - ../../../SCOPE.md
  - ../../../../.agents/skills/experiment-protocol/SKILL.md
  - ../../../../.agents/skills/design-direction/SKILL.md
sources: []
---

> **Contrat canonique**, dérivé de `.memlog.md` le 19 octobre 2026 (révision « temps mesurés » finalisée : lot 4 à recadrer sur ces décisions). En cas d'écart, ce noyau
> prime sur la forge et sur `SCOPE.md`.

# Étape Lab : nouvel écran Analyser

## Why

L'utilisateur dimensionne un entrepôt pour un cahier des charges client et doit trancher entre
ses candidats : lequel tient l'objectif, en lignes de commande/h, avec le moins de robots. Le
banc actuel (`sim/study.ts`, `Analysis.tsx`) répond à une autre question (un paramètre à la
fois), mesure en bacs/h, et ses IC dépassent souvent les écarts affichés ; les écrans des
étapes 6 et 7a ont échoué par excès de chiffres et d'avertissements. La demande existe
désormais dans le moteur (étape Demande) : le lab peut arbitrer.

## Capabilities

- **CAP-1**
  - **intent :** L'utilisateur saisit un cahier des charges : profil de commandes, objectif en lignes/h ou nombre de robots fixé, stock à loger et surface au sol maximale facultatifs.
  - **success :** Contrôle navigateur : un cahier saisi, nommé, se retrouve à l'identique après rechargement de la page.
- **CAP-2**
  - **intent :** L'utilisateur lance 1 à 3 candidats, chacun un plan enregistré complet (plan, pilotage, regroupement), sous la même demande ; un candidat hors contraintes est éliminé avec son motif, sans être simulé.
  - **success :** Test : tous les candidats d'un lancement reçoivent la même suite de lignes et les mêmes graines ; un candidat sous le stock à loger, au-dessus de la surface max ou avec moins de bacs que de références n'est jamais simulé et son motif est affiché ; un plan enregistré relu garde son pilotage.
- **CAP-3**
  - **intent :** Le lab décide seul du protocole : il ajoute des réplications jusqu'à une demi-largeur d'IC 95 % ≤ 5 % de la moyenne, avec un minimum de réplications et un plafond de temps ; un point non convergé est affiché « incertain », sans chiffre.
  - **success :** Test : une série convergente s'arrête dès le seuil atteint (et pas avant le minimum) ; une série qui atteint le plafond sans converger ne produit aucun chiffre.
- **CAP-4**
  - **intent :** Une réplication figée est détectée, marquée « blocage du pilotage » et exclue du débit.
  - **success :** Test de régression : un cas figé reproductible est marqué blocage et n'entre ni dans la moyenne ni dans l'IC.
- **CAP-5**
  - **intent :** Le verdict tient en une phrase : le candidat qui tient l'objectif avec le moins de robots (ou, à robots fixés, celui qui fait le plus), robots au robot près, jamais interpolés ; courbes lignes/h par robots, avec leur bande d'IC.
  - **success :** Test : chaque flotte de la plage est simulée, sans saut ni dichotomie ; sur un grand plan, la plage s'arrête à la première flotte qui tient l'objectif ; à robots fixés, une seule flotte par candidat ; le nombre de robots retenu est une flotte effectivement simulée dont la borne basse de l'IC dépasse l'objectif ; le verdict signale les IC qui se chevauchent. Contrôle navigateur : phrase et courbes conformes au résultat calculé.
- **CAP-6**
  - **intent :** Les essais sont rangés par cahier des charges dans un tableau conservé et exportable ; un essai obtenu avec une autre version du code est marqué « à refaire ».
  - **success :** Contrôle navigateur : essais retrouvés après rechargement ; export (données brutes + manifeste) suffisant pour recalculer le verdict ; essai d'une autre version marqué « à refaire ».
- **CAP-7**
  - **intent :** L'écran présente trois blocs (cahier des charges, verdict avec courbes, tableau des essais), un Détails repliable et une ligne d'honnêteté permanente ; les animations portent du sens uniquement.
  - **success :** `npm run check` : 0 erreur console, captures ordinateur et mobile inspectées, navigation clavier, animations absentes sous `prefers-reduced-motion`, audit `web-design-guidelines`.

- **CAP-8**
  - **intent :** Le pilotage applique des règles de sécurité qui empêchent les robots de se figer mutuellement, au lieu de seulement constater le blocage.
  - **success :** Mesure avant/après sur les plans prêts, mêmes graines : taux de réplications figées (critère CAP-4) en baisse, conflits toujours nuls, déterminisme conservé ; chiffres écrits dans le journal, sans extrapolation aux cas non mesurés.

## Constraints

- Tenir l'objectif = borne basse de l'IC 95 % au-dessus de l'objectif. L’écran signale les IC qui se chevauchent. Le seuil ±5 % porte sur la précision de chaque moyenne.
- Unité du verdict : lignes de commande/h. Bacs/h et lignes par présentation seulement dans Détails.
- Lignes par présentation compté sur un seul événement, la fin du service station, en flux comme en cycle fermé (différé de l'étape Demande).
- Aucun réglage de protocole à l'écran hors Détails (mode expert) ; pas d'avertissements empilés.
- Ligne d'honnêteté exacte : `précision ±5 % · solveur non validé · modèles non calibrés · Détails`.
- Détails contient : R, IC, graines, bacs/h, règle de choix du bac, version du code, mode expert.
- Stock à loger (en emplacements) et surface max (en cases de simulation, non calibrées) remplacent la base de normalisation ; éliminatoires, motif affiché. Aucune base choisie par l'utilisateur.
- Plage de robots déduite par le lab, jamais saisie, assez large pour couvrir plusieurs flottes et le point de saturation ; chaque flotte de la plage est simulée.
- Durée simulée d'une réplication : 1 800 s pour tout point, horizon déclaré, le verdict se lit « lignes/h sur la première demi-heure » (décision d'Alan du 19 octobre, après mesure : aucun relevé avant 3 h n'est à ±5 % de la valeur à 3 h sur la plupart des plans prêts, stabilité à 3 h non démontrée, incompatible avec le lancement de 10 min ; sur 1 800 s lignes/h dépasse la valeur à 3 h jusqu'à +73 %, un seul run par cas, 2 graines). Plus de 120 s, donc le figement reste détectable ; écrite dans `experiment-protocol`, modifiable seulement en mode expert.
- Réplication figée : aucune ligne servie pendant les 120 dernières secondes simulées de la réplication, alors que des lignes attendent (figée jusqu'à la fin ; un run lent qui repart n'est pas figé, décision d'Alan du 18 octobre). La détection reste en place même après CAP-8.
- Plage de robots : flottes croissantes d'un robot à partir de 1, arrêt au plateau confirmé (95 % du maximum tenu par les deux flottes suivantes, critère de 7d) ou à la capacité du plan. Grand plan = plage complète qui, au minimum de réplications et à 1 800 s, dépasse le budget d'après la vitesse mesurée au lancement ; aucun seuil en robots fixé d'avance. Sur un grand plan : plage bornée par l'objectif, robot par robot depuis 1, arrêt à la première flotte dont la borne basse de l'IC dépasse l'objectif ; plateau non vu (Q13).
- Règles de sécurité dans `sim/`, déterministes, sans aucun conflit introduit ; livrées avant le verdict. Aucune garantie d'absence de blocage revendiquée : le pilotage actuel n'en a pas (diagnostic de l'étape 9 : 7 cas rejoués sur 8 figés).
- Pilotage enregistré avec le plan (il se choisit déjà dans Concevoir) ; plan ancien sans pilotage : pilotage par défaut de sa technologie.
- Références du cahier plus nombreuses que les bacs d'un candidat : candidat éliminé avec motif (ramener les références changerait la demande commune).
- Règle de choix du bac fixée par l'architecture, non réglable ; le regroupement fait partie du candidat.
- Mêmes graines et même demande pour tous les candidats d'un lancement (nombres aléatoires communs).
- `campaign.ts` et les Workers sont gardés ; `study.ts` et `Analysis.tsx` sont remplacés, pas conservés en parallèle.
- Minimum de réplications mesuré sous Node (il ne dépend que de résultats simulés déterministes, donc pas de la machine), jamais estimé ; plafond = budget de temps du lancement, la vitesse seule dépend de la machine (mesurée au lancement, lot 6). Nombre de réplications, donc verdict, dépendant de la machine : accepté (Q14).
- Convergence, blocage et robots retenus définis dans `experiment-protocol` avant le code. `sim/` reste pur et déterministe.
- Un lancement (jusqu'à 3 candidats) dure au plus 10 min d'horloge (Q12).
- Animations : courbes dessinées au fil des réplications, bande qui se resserre, verdict en fondu, essai qui glisse à son rang ; rien d'autre.

## Non-goals

- Optimiseur ou génération automatique de candidats : l'utilisateur cherche, le lab arbitre.
- Banc un-paramètre-à-la-fois et croisement de paramètres.
- Plus de 3 candidats par lancement.
- Bacs/h comme unité de verdict ; base de normalisation choisie par l'utilisateur.
- Suite de la validation MAPF 3D (étape 9 suspendue) ; « solveur non validé » reste affiché.
- Stock fini, ruptures, réapprovisionnement mesuré, contenance par article, commandes multilignes.

## Success signal

Avec un cahier « objectif N lignes/h » et deux plans enregistrés, l'utilisateur lance l'essai et
lit une phrase du type « B tient N lignes/h avec n_B robots, A en demande n_A », chaque chiffre
issu d'une flotte simulée dont la borne basse de l'IC dépasse N ; l'essai reste dans le tableau
après rechargement et son export permet de refaire le calcul.

## Assumptions

- Lignes/h mesuré en durée complète par défaut (défaut de `experiment-protocol`) ; mode après chauffe dans le mode expert.
- Cahiers et essais conservés dans le `localStorage` du navigateur, comme les plans enregistrés.
- Le cahier remplace profil, références, seuil et file du plan ; regroupement et plafonds restent ceux du candidat.
- Temps mesurés le 19 octobre (moteur ebf12da, un seul run par cas) : 1 800 s simulées = 13,6 s réelles en médiane, 156 s au pire, 8 en parallèle ; en tirer une durée de campagne reste une estimation (`campaign-cost.md`).

- Plafond de temps porté par le lancement entier (10 min) : réponse « oui » à Q14 sans choix explicite entre flotte et lancement.
