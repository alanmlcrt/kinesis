# Articles, demande et placement — proposition du 13 octobre 2026

Demande de l’utilisateur : comparer le placement des articles et les architectures
en fonction de la demande, avec un seul type d’article par bac. Proposition à examiner ;
le moteur actuel ne simule pas encore de commandes ni de quantités d’articles.

Réalisé ensuite le 13 octobre : catalogue d’exemple dans `sim/articles.ts` (quatre
références, noms, formes et classes ABC illustratives), `Bin.article` persistant dans
l’état, affectation initiale aléatoire, par référence ou par accès aux stations de
sortie (proximité/ABC). Même nombre de bacs par référence entre règles, graine séparée
des missions. En ABC, classement géométrique avec hauteur ou profondeur du stock ;
aucun historique de demande réel. Trois objets de la même référence illustrent chaque
bac ; formes/couleurs et liseré permettent de lire le rangement, référence dans la fiche
robot. Pas de quantités prélevées à ce stade.

Affinement de Concevoir : lettres A/B/C/D identifiant ces quatre références, dans
l'ordre de popularité supposé (A le plus vendu). Le choix « Par popularité » expose
la règle existante `abc`, qui ordonne déjà les références par coût d'accès croissant.
Les lettres du schéma identifient les articles, pas les anciennes classes ABC du
catalogue ; aucune fréquence ni commande réelle n'est ajoutée par ce changement.

Le service actuel anime maintenant une dépose au poste, un maintien puis un retour
sur le support du robot, avec un plateau élévateur. Pose et étape viennent du moteur,
pause/vitesse/interpolation conservées. Service de 16 pas (1,6 s), contre 8 auparavant :
les anciens résultats de débit ne sont pas directement comparables. La caisse et sa
référence restent conservées ; cette animation ne simule pas encore une arrivée de
marchandises ni une commande consommant des unités en cycle fermé.

Demande suivante réalisée : les plans prêts activent un flux de caisses entières,
avec au moins une entrée et une sortie. Les robots déposent les caisses sur le
convoyeur sortant ; elles disparaissent au bout, après 4 s simulées. Après 1 s
d'attente et dès qu'une entrée se libère, une nouvelle caisse de même référence
arrive par le convoyeur entrant, puis un robot la range dans le créneau libéré.
Pour AutoStore, insertion au sommet de la pile. Un seul bac par port, priorité aux
réceptions prêtes, conservation `initial + created - shipped = caisses présentes`.
Numéros physiques uniques ; capacité mémoire bornée par les créneaux initiaux.
Le flux se désactive dans Concevoir pour retrouver le cycle fermé. Anciennes
configurations compatibles. Durées illustratives, approvisionnement automatique
sans commandes ni quantités : les calendriers indépendants proposés restent à faire.

## Choix indépendants

- Architecture : Skypod 2025+, classique, Ascenseurs ou AutoStore, profils existants.
- Placement : règle qui affecte les bacs d’articles aux emplacements accessibles.
- Demande : calendrier de commandes, références et quantités, indépendant du placement.
- Réception : calendrier d’arrivées d’articles et stations d’entrée, indépendant des commandes.
- Pilotage et affectation : identiques entre deux placements comparés ; modifiables
  dans une comparaison distincte pour identifier ce qui produit un écart.

Des configurations de données et des fonctions pures suffisent pour cette séparation.
Conserver le moteur unique, sans système de plugins ni nouvelle dépendance.

## Méthodes de placement proposées

| Méthode | Règle proposée | Ce que la comparaison permettra d’examiner |
|---|---|---|
| Aléatoire | Affectation des bacs aux emplacements par graine | Référence sans priorité liée à la demande |
| Proximité | Remplir les emplacements par coût de trajet libre vers les stations | Effet du trajet et de la concentration du stock |
| ABC | Trier les articles par fréquence prévue ; placer les plus demandés aux emplacements au coût d’accès le plus faible | Effet d’une demande concentrée sur certaines références |
| Affinité de commande | Rapprocher les références souvent présentes dans la même commande | Temps de préparation des commandes à plusieurs lignes |
| Répartition des articles fréquents | Répartir leurs bacs entre zones et stations au lieu de les concentrer | Effet de la répartition de charge et de la congestion |

Aucun gain de performance n’est présumé. Pour AutoStore, le coût d’accès inclut la
profondeur et les opérations de creusage ; la simple distance au sol ne suffit pas.
ABC et affinité utilisent une prévision ou un historique fourni au début de l’essai,
jamais les commandes futures de l’essai. Le stock total par référence reste identique.

## Articles et bacs

Un article possède une référence, un nom, un volume unitaire, une forme et une couleur
de représentation. Un bac contient une référence unique et une quantité entière ; une
référence peut être présente dans plusieurs bacs. Les quantités doivent respecter le
volume utilisable déclaré du bac. Les volumes sont des paramètres du scénario,
pas des dimensions industrielles prétendument calibrées.

Le moteur porte les quantités disponibles et réservées. Le rendu affiche la forme et
la couleur de la référence ; le niveau de remplissage suit la quantité. La référence
figure dans l’inspection pour que la couleur ne soit pas le seul moyen d’identification.
Un échantillon visuel borné peut représenter une grande quantité, avec cette convention
expliquée ; pas de mesh React par unité. Les objets affichés actuellement représentent
la référence du bac, et ne constituent pas encore une quantité métier.

## Demande et exécution

### Stations d’entrée et de sortie — précision de l’utilisateur

La station de charge reçoit les articles, remplit un bac monoarticle et charge le
robot pour le rangement. La station de décharge reçoit un bac prélevé dans le stock
et retire les quantités demandées. Libellés proposés dans l’interface : « Réception »
et « Préparation », pour distinguer le chargement de marchandises de la batterie.

Cycle d’entrée proposé : arrivée d’un lot (référence, quantité) → attente à la
réception → bac et destination réservés → chargement → transport → dépôt en stock.
La méthode de stockage choisit l’emplacement de dépôt. Une place sans bac ou un bac
compatible avec de la capacité disponible peut recevoir le lot ; un bac d’une autre
référence ne le peut pas. Première version : un robot transporte un bac à la fois,
comme dans le moteur actuel. Remplir un bac partiel exige de l’amener à la réception.

Cycle de sortie proposé : commande → réservation des unités dans un ou plusieurs
bacs → transport vers la préparation → prélèvement → retour du bac et rangement.
Un bac partiellement vidé conserve sa référence ; un bac vide peut être réaffecté
après libération de ses réservations. Aucun article ne disparaît pendant le transport.

Nombre, position, durée de chargement/prélèvement et capacité des files sont réglables
par type de station. Réception et préparation utilisent la même flotte au départ :
leurs missions se disputent donc les robots et les voies. Politique initiale proposée :
plus ancienne mission réalisable, avec départages déterministes, identique entre les
méthodes comparées. Le choix d’une priorité entrée/sortie reste un facteur distinct.

Entrepôt plein, manque de bac, rupture ou station saturée : la mission reste en attente,
avec une cause explicite. Réserver les ressources avant d’engager le transport pour
éviter qu’un robot chargé n’arrive sans destination. Les arrivées externes ne sont
jamais supprimées pour masquer une saturation : elles restent comptées en attente.

Les deux stations sont désormais modélisées en 3D et posables par type dans Concevoir :
réception à portique/rouleaux, préparation à table/carton/terminal. Le type se conserve
dans le plan sauvegardé, les anciens plans utilisent la préparation par défaut.
Le plan initial comprend une réception et trois préparations. Le service actuel reste
le cycle illustratif commun ; ces types physiques n’exécutent pas encore les flux décrits.

Ces cycles sont proposés, pas encore implémentés. Le modèle de réception des articles
ne simule pas les équipements extérieurs à l’entrepôt.

Une commande contient une ou plusieurs lignes (référence, quantité) et une date
d’arrivée. Le fait qu’un bac soit monoarticle n’impose pas une commande monoarticle.
Proposition initiale : plusieurs lignes possibles, une commande affectée à une station,
visites des bacs nécessaires et prélèvements comptés par ligne. Une commande n’est
terminée que lorsque toutes ses quantités ont été prélevées.

Scénarios proposés : demande uniforme, demande concentrée sur quelques références,
articles fréquemment commandés ensemble, pics de commandes et changement de popularité.
Le débit d’arrivée et la distribution des tailles de commande sont réglables. Prévoir
un calendrier importé en JSON et un générateur déterministe ; aucun import commercial
spécifique nécessaire à la première version.

Stock fini : une rupture met la ligne en attente, elle ne compte pas comme une commande
terminée. Les arrivées de réapprovisionnement doivent être explicites et communes aux
méthodes comparées. Pour isoler la circulation, un mode à stock constant peut restituer
les unités après service, mais doit être identifié comme un essai de saturation sans
épuisement. Ne pas mélanger ses résultats avec ceux du stock fini.

## Comparaisons

Préparer une fois le calendrier de demande et le stock initial de chaque réplication,
ainsi que le calendrier des réceptions,
avec des graines distinctes du placement et du pilotage. Rejouer ces entrées sur chaque
méthode : une différence de consommation du générateur aléatoire ne doit pas changer
les commandes. Changer un seul facteur par comparaison ; puis croiser architecture
et placement sur la même base explicitement choisie (capacité, emprise ou Pareto).

Mesures à définir dans `experiment-protocol` avant implémentation : commandes complètes
par heure simulée, délai arrivée–fin (moyenne et p95), commandes en attente en fin d’essai,
unités réellement servies, distance parcourue par unité servie, temps perdu et ruptures.
Ajouter les unités rangées par heure, le délai arrivée–mise en stock, les attentes et
l’occupation des stations d’entrée/sortie. Le stock se conserve entre unités reçues,
en attente, transportées, stockées et sorties. Tester réception seule, préparation
seule et flux mixtes à plusieurs intensités, sur les mêmes calendriers par méthode.
Inclure les commandes inachevées dans le compte rendu : le délai des seules commandes
terminées peut masquer les plus longues attentes.

Réplications, IC 95 %, export du catalogue, stock, placement, demande et paramètres.
Pour une charge stationnaire, appliquer la chauffe existante après adaptation de sa
mesure aux commandes. Pour un pic ou un scénario fini non stationnaire, conserver
la chronologie entière et comparer les réplications du scénario : ne pas supprimer
le pic comme une chauffe. Solveur toujours non validé scientifiquement.

## Ordre proposé

1. Catalogue, bacs monoarticle, quantités et représentation fidèle des articles.
2. Stations de réception/préparation, arrivées, commandes et prélèvements,
   conservation/réservations du stock, ruptures et entrepôt plein explicites.
3. Placement aléatoire et ABC sur la même demande ; comparaison reproductible.
4. Affinité, répartition et comparaison des architectures, une extension à la fois.

Critères de vérification : mêmes commandes rejouées, stock conservé, aucune unité
réservée deux fois, reprise JSON déterministe, commandes partielles/ruptures traitées,
contenu affiché conforme et ressources de rendu stables après remplacement du scénario.
