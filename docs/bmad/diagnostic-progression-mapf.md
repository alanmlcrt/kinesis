# Diagnostic de la progression MAPF — étape 9

15 octobre 2026. Diagnostic du lot CAP-2 au commit `b42f62a` ; moteur et application
inchangés. **Solveur non validé.**

Historique conservé : après le correctif de détour, son script refuse normalement
les empreintes du code courant. Son rejeu exige les sources et le rapport MAPF de
`b42f62ae9571c47ad9b5632fc6d2cdb7df459dbf`, avec ce script et les archives locales.
Les nouveaux résultats sont dans `../VALIDATION.md` et
`comparaison-detours-mapf.json` ; les chiffres ci-dessous restent ceux du diagnostic initial.

La progression incomplète combine une durée d'observation insuffisante et des états
figés du planificateur. Augmenter seulement la durée ne résout pas les seconds.
Aucun épuisement du budget de recherche n'apparaît dans les 54 sondes initiales.

## Mesures et reproduction

Depuis la racine, avec Node 22.22.0, Python standard et les deux archives locales :

```powershell
rtk proxy node docs/bmad/diagnostic-progression-mapf.mjs
```

[Script avec assertions](diagnostic-progression-mapf.mjs),
[résultats et empreintes](diagnostic-progression-mapf.json).
Le script contrôle les hashes des archives et du code contre le rapport CAP-2,
calcule les bornes libres des 7 560 occurrences de tâches, puis rejoue huit cas :
deux cartes, graine 0, flottes 20/300, groupes de buts 1/8. Le SHA-256 de chaque
trajectoire à 160 pas doit correspondre à l'original. Les quatre cas encore mobiles
sont prolongés jusqu'à 640 pas au plus ; leur préfixe doit rester identique.

Définitions utilisées :

- Borne libre : distance dirigée départ–but + distance dirigée but–départ, sans
  autres robots. Une borne supérieure à 160 exclut un retour dans ce délai ; une
  borne inférieure ne garantit pas la faisabilité multiagent.
- Dernier mouvement : dernier pas où au moins un robot change de sommet.
- État figé : depuis le même état, aucune des N rotations cycliques de priorité ne
  produit de mouvement engagé. Positions et phases restent alors identiques ; le
  planificateur déterministe répète les mêmes décisions indéfiniment avec ces
  paramètres. Une queue immobile d'au moins N pas fournit aussi cette preuve.
- Coupure par robots terminés : but courant inaccessible après retrait du graphe
  des sommets occupés par les robots revenus, immobiles selon la convention CAP-2.
- Ablations : une décision à priorité initiale 0 depuis l'état final, en changeant
  seulement l'horizon à 32 ou en retirant les robots terminés. Leur retrait change
  le modèle ; ces expériences ne constituent pas une correction proposée.

Ce sont des comptes déterministes par scénario dérivé, sans débit, IC ou conclusion
de performance matérielle. Les conflits sont vérifiés indépendamment sur les
trajectoires rejouées et les décisions d'ablation.

## Une partie des tâches ne tient pas dans 160 pas

Toutes les tâches ont un aller et un retour accessibles dans le graphe libre.

| Carte | Plus longue borne libre | Bornes > 160 | Retours absents malgré une borne ≤ 160 |
|---|---:|---:|---:|
| Petite `25_5_2_5_2_1` | 106 | 0 | 3 270 |
| Grande `50_10_5_10_5_2` | 294 | 1 135 | 1 314 |

Les 1 135 occurrences trop longues et les 4 584 autres retours absents expliquent
ensemble les 5 719 retours manquants du lot initial. Ce découpage n'attribue pas
toutes les secondes à un blocage : attentes et détours peuvent dépasser la marge.
Dans chacun des huit cas sélectionnés, la tâche de borne maximale rejouée seule
termine exactement à sa borne libre.

## Des arrêts persistants sont reproduits

Tous les cas ci-dessous utilisent la graine 0, horizon 8, exécution d'un pas,
budget de 100 000 opérations par recherche.

| Carte | Robots | Groupe | Retours à 160 | Dernier mouvement à 160 | Prolongement / preuve |
|---|---:|---:|---:|---:|---|
| Petite | 20 | 1 | 15 | 57 | Figé pour les 20 rotations |
| Petite | 20 | 8 | 15 | 98 | Figé pour les 20 rotations |
| Petite | 300 | 1 | 10 | 50 | Figé pour les 300 rotations |
| Petite | 300 | 8 | 18 | 66 | Figé pour les 300 rotations |
| Grande | 20 | 1 | 11 | 160 | 18 retours à 640 ; dernier mouvement 282, puis figé |
| Grande | 20 | 8 | 15 | 160 | 20 retours, terminé à 214 |
| Grande | 300 | 1 | 108 | 160 | 140 retours à 640 ; dernier mouvement 267, puis figé |
| Grande | 300 | 8 | 60 | 160 | 68 retours à 640 ; dernier mouvement 217, puis figé |

Sept des huit cas sélectionnés aboutissent ainsi à un état figé sous la politique
actuelle. Ce choix exploratoire ne mesure pas leur fréquence sur les 54 sondes.
Les groupes changent aussi les buts assignés : ce tableau n'isole pas un effet
causal de leur taille.

## Mécanismes identifiés

Dans `web/src/sim/rhcr.ts`, `rollingWindow` réserve initialement chaque robot comme
immobile sur toute la fenêtre. Les recherches prioritaires remplacent ensuite ces
réservations une par une. `windowSearch` n'accepte qu'une destination de fenêtre
strictement plus proche du but, tenable jusqu'à la fin de la fenêtre. Un détour
reste possible si cette amélioration est atteinte dans la fenêtre ; un dégagement
coopératif sans cette amélioration est refusé. Si tous attendent, la rotation des
priorités peut laisser exactement le même état.

Sur les quatre états figés de la petite carte, passer seulement l'horizon à 32
produit respectivement **1, 3, 18 et 37 mouvements au premier pas**, sans épuisement
de budget dans ces décisions. Cela démontre une sensibilité à l'horizon, sans
garantir l'achèvement avec 32.

Les robots terminés contribuent aussi à l'obstruction : les retirer produit
respectivement **2, 3, 1 et 7 mouvements au premier pas**. Dans le cas 20 robots,
groupe 1, un des cinq robots inachevés n'a même plus de chemin vers son but courant
si les robots terminés restent immobiles ; aucun dans les trois autres états
examinés à 160. L'absence de coupure n'exclut pas des détours ou des interactions.
Faire disparaître ces robots fausserait la convention CAP-2.

Le script contient également un contre-exemple synthétique de 15 sommets et deux
robots : le solveur reste immobile pendant 20 pas, alors qu'une trajectoire fournie
accomplit les deux allers-retours en 16 pas, sans conflit, chaque robot restant chez
lui une fois revenu. Ce témoin isole un défaut de complétude ; il ne remplace pas
les cartes officielles. Sa trajectoire a été contrôlée indépendamment. Une première
version du témoin a été rejetée pour collision par ce contrôle, puis remplacée.

## Suite recommandée dans l'étape 9

1. Conserver séparément « limite atteinte encore mobile » et « état figé démontré »
   dans les preuves de progression ; choisir une durée tenant compte des trajets libres.
2. Utiliser le témoin comme régression pour une stratégie de dégagement coopératif
   ou de résolution des dépendances. Conserver sécurité, déterminisme, budgets et
   convention des robots terminés ; augmenter l'horizon seul n'offre aucune garantie.
3. Rejouer ensuite les mêmes tâches et graines, puis tester les campagnes longues
   dans les trois profils. La portée du diagnostic reste le benchmark unitaire ;
   l'adaptateur entrepôt et ses transitions doivent être vérifiés séparément.

Le diagnostic ne fournit pas de raison de changer de langage : aucun budget de
recherche n'est épuisé dans ces sondes et les arrêts sont reproductibles dans les
décisions du planificateur. Il ne mesure pas le coût d'un futur solveur plus complet.
Le corpus officiel mobile manque toujours et l'étape 9 reste ouverte.

Les assertions du script, les huit rejeux, les quatre prolongements et les contrôles
de sécurité constituent les vérifications de ce diagnostic. Aucune modification
du moteur, du benchmark initial ou de l'interface ; suites applicatives et captures
non relancées pour cette analyse en lecture seule. Aucune dépendance ajoutée.
