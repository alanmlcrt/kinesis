---
title: 'Aménager les abords de l’entrepôt'
type: 'feature'
created: '2026-10-18'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Rendre les alentours de l’entrepôt agréables à regarder dans la scène existante : parking, voitures, lampadaires et environnement paysager. Intégrer des volumes précis inspirés du soin Anatomy, dans le rendu React Three Fiber existant. Conserver les modifications locales, conformément à l’accord utilisateur du 18 octobre.

</frozen-after-approval>

## Implementation Notes

- 18 octobre, décision utilisateur ultérieure : annuler cet aménagement et afficher seulement une grille infinie. Composant, palette et contrôle des abords retirés ; cadrage d’origine restauré. Ce document conserve la trace de la livraison annulée.

- Aucun effet irréversible ni dépendance ajoutée ; petit ajout de présentation, sans règle de simulation. Route oneshot.
- `web/src/scene/Surroundings.tsx` : décor statique fusionné par matériau, ressources libérées au remplacement ; palette dans `scene/assets.ts`.
- `web/src/main.tsx` : montage et cadrage élargi ; `web/check/check.mjs` et `web/check/surroundings.mjs` : dégagement, changements de dimensions, captures ordinateur/mobile.
- Composition : socle paysager, voie d’accès, parking, trottoir et passage piéton. Pièces : bordures, séparateurs, lignes de places, butées ; voitures (carrosserie, habitacle, vitrage, pare-chocs, phares, roues et moyeux) ; lampes (socle, boulons, mât, bras, tête, diffuseur) ; arbres (fosse, terre, tronc, houppiers) ; bancs (pieds, traverses, lattes, dossier) et bornes. Plus de 40 pièces physiques, répétées et regroupées.
- Le décor est illustratif et reste hors du plateau et de ses convoyeurs. La demande explicite de décor prime sur la règle antérieure « pas de décor » de design-direction. Aucun panneau, interaction ou mesure nouveau ; aucun shader, animation ou éclairage dynamique supplémentaire.
- Vérifier avec build puis check du projet, inspecter les captures réelles, relever limites et résultats. Ne pas cocher d’étape produit Lab.
- Build réussi ; scénario dédié réussi : 15 lots de matériau, 37 176 triangles hors socle, cinq remplacements, zéro erreur console. Contrôle complet en cours.

## Review Triage Log

- `low`, corrigé : plantations dépassant du socle ; socle allongé, bord avant au-delà des fosses.
- `low`, corrigé : lampes arrière sans contact au sol ; base allongée jusqu’au gazon.
- `low`, corrigé : pneus à .05 au-dessus de l’asphalte ; voiture entière abaissée de .05.
- `medium`, corrigé : test GPU répétant les mêmes dimensions sans reconstruire ; deux allers-retours 16/80, trois compteurs comparés après rendu.
- `medium`, corrigé : dégagement contrôlé seulement aux sommets ; AABB conservatrices de chaque triangle à toutes les hauteurs, hors socle sous le sol.
- `low`, corrigé pour le cadrage : recul accru ; panneau replié par la commande existante pour capture d’ensemble. La capture mobile recharge à 390 px pour vérifier l’état initial prévu. Le comportement du panneau déjà ouvert lors d’un redimensionnement est préexistant et hors de ce changement de décor ; aucune nouvelle interaction.
- Relecture des corrections par le même agent : aucun défaut induit identifié par lecture ; captures et check final restent à confirmer par l’exécutant.
- Vérification finale : `npm run build`, `npm run check` et garde-fous `node ../scripts/repo.mjs` réussis ; zéro erreur console, parcours et régressions existants réussis. Captures surroundings ordinateur/détail/mobile, scene-20 et mobile réellement inspectées. Audit web-design-guidelines : aucun contrôle ou interaction ajouté, aucune animation ; instruments existants conservés. Adaptation des principes Anatomy à la scène R3F : pas d’audit SVG ni de second moteur graphique.
- Cadences observées sur Iris Xe/ANGLE D3D11, 1280×800, 1×, cinq secondes, un seul run : 20/100/300 robots à 36,5/25,0/22,4 images/s, p95 33,4/50,0/50,1 ms ; stress maximal 300 à 18,2 images/s, p95 66,7 ms. Campagne `frozen.mjs` de Claude active en parallèle (parent 45764 et huit processus enfants observés) : observations sous charge concurrente, aucune conclusion comparative de performance. Aucun benchmark lancé par Codex, campagne laissée intacte.
