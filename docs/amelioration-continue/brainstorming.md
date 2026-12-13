# Brainstorming du 13 décembre 2026

Trois sous-agents ont travaillé en parallèle à partir de `recherche.md` et de l'audit du code :
valeur fan, faisabilité technique, second écran / lisibilité. Synthèse des classements.

## Classement « valeur fan » (impact 1-5)

| Rang | Idée | Impact | Effort | Appui recherche |
| --- | --- | --- | --- | --- |
| 1 | « Une balle, tout change » : gros plan unique au pas de tir, dossard, ordre réel des balles, encart « ce qu'a changé cette série » | 5 | moyen | P01, P07 |
| 2 | Fiche « Stats vérifiables » : % de réussite, temps de tir, Range/Shooting/Ski/Penalty Time, formule et dénominateur affichés, pénalités quantifiées | 5 | moyen | P03, P04, P06 |
| 3 | « Duel » : comparer deux athlètes, courbe de progression depuis les seuls pointages officiels | 5 | moyen (MVP) | P02, P05, P13 |
| 4 | Distinguer « en attente de publication » et « flux cassé » : 4 états de flux, prochaine tentative | 4 | faible | P14, P16 |
| 5 | « Mes Bleus » : nation et favoris persistés, filtres mass start / relais | 4 | faible | P08, P13 |
| 6 | Mode « sans spoiler » : décalage contrôlé et résultats masqués | 4 | moyen | P14 |

TOP 3 recommandé : 1, 2, 3. Règle transversale : toute valeur dérivée porte sa formule et
son dénominateur ; aucune métrique affichée quand une entrée requise manque ; les snapshots
`public/data` sont datés et ne servent pas de statistiques de saison.

## Classement « faisabilité technique »

Les 4 plus sûres (aucun hook dans `RaceScreen`, aucun panneau frère dans `.race-panels`,
aucun nouveau fichier CSS, hors de la TDZ connue) : liste des courses d'un site, stats de
peloton, tri alternatif du chronométrage, filtre calendrier par discipline / site.

Écartées pour cette passe car elles touchent aux hooks live, à l'ordre des panneaux ou à des
données reconstituées : agrégat de cadence de tir, courbe d'évolution du rang, résumé du replay,
panneau de pointages en mode TV, classement par nation, statistiques de tir en panneau dédié.

Pièges retenus : `const { race } = snapshot` déclaré après le `useMemo` de fusion ; ordre des
panneaux piloté par CSS (`order`) ; `parseShootings` fabrique l'ordre des balles depuis le nombre
de manqués ; `gapOf` reconstitue les écarts ; `events` tronqué à 80 ; `raceFilterActive` doit
inclure tout nouveau filtre ; `useLiveRace` appelé inconditionnellement dans `SiteScreen`.

## Classement « second écran et lisibilité »

TOP 3 : fraîcheur horodatée (44 % privilégient l'exactitude), stats en un seul tap dans les
`<details>` existants (11/14 atteignent les stats en ≤6 s avec le tap), mode « sans spoiler » +
replay chapitré.Principes directeurs : ≤5 blocs saillants, couleur jamais seule, contraste 3:1,
micro-animations 200-400 ms, `prefers-reduced-motion`, personnalisation 100 % `localStorage`,
aucun push (impossible sans serveur).

## Décision d'implémentation de cette passe

Retenues, en combinant impact et sûreté :

1. **Statistiques vérifiables** (tirs + peloton) dans un panneau replié, avec formule,
   dénominateur et « non publié » quand la donnée manque.
2. **« Ce qu'a changé cette série »** dans le panneau de cibles du mode TV, à partir des rangs
   officiels aux pointages d'entrée et de sortie du pas de tir.
3. **Nation persistée** en `localStorage` (personnalisation locale, aucun serveur).
4. **Filtre calendrier par discipline** et **liste des courses d'un site** (quick wins sûrs).

Reportées au backlog pour une passe suivante : Duel, mode sans spoiler, états de flux explicites,
tri alternatif du chronométrage, alertes locales in-app, courbe de rang.
