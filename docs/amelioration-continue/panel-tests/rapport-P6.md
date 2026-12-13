# Rapport P6 — Nadia K., utilisatrice mobile uniquement

- **Conditions** : iPhone Safari simulé 390×844, `deviceScaleFactor=2`, `mobile=True` (`cdp('Emulation.setDeviceMetricsOverride', …)` dans le même appel que `new_tab` + `sleep(6)`), session `browser_exec` unique `panel-p6`, site en ligne, bundle `/biathlon-tracker/assets/index-uiQIAoDR.js`, 13 déc. 2026.
- **Règles** : lecture seule, français, aucun chiffre inventé, aucune correction. Toutes les captures (780×1688 natives) ont été redimensionnées en 390×844 avant analyse.
- **Voie** : navigateur piloté. Contexte WebGL obtenu (`drawingBufferWidth=300`, `drawingBufferHeight=150`, `getContext('webgl2')||getContext('webgl')` non nul) ; `Runtime.evaluate` n'a jamais expiré, la bascule SSR n'a pas été nécessaire. « Préparation de la scène 3D… » a été observé à un relevé de chargement de l'URL TV, sans erreur console.

## A1 — `scrollWidth` vs `innerWidth` sur les trois entrées

| URL | innerWidth | scrollWidth | bodyScrollWidth | scrollHeight | Verdict |
| --- | --- | --- | --- | --- | --- |
| `https://atlanwhite147.github.io/biathlon-tracker/` (calendrier) | 390 | 390 | 390 | 9024 (9177 au 1er relevé) | PASS |
| `…/#/race/BT2627SWRLCP03SWMS` (accueil direct, lien « Direct ») | 390 | 390 | 390 | 2344 | PASS |
| `…/?tv=1&nat=FRA#/race/BT2627SWRLCP03SMPU` (mode TV) | 390 | 390 | 390 | 1529 | PASS |

`scrollWidth === innerWidth` partout, y compris après dépliage des statistiques et après défilement horizontal des chips DISCIPLINE.

## A2 — Mode TV épuré

| Mesure | Relevé réel |
| --- | --- |
| `.race-layout` | **962,7 px** de haut (relevés stables après chargement complet), largeur 358,8 px, x=15,6, y=322,7 ; **1058,8 px** relevé à un instant de la simulation TV (contenu dynamique), sans débordement horizontal |
| `.tv__hit` | **62,8 px** de haut, 6 exemplaires identiques, largeur 356,8 px ; `line-height: 24px`, `font-size: 16px`, `padding: 7px` haut et bas, `display: grid`, 4 enfants répartis sur 2 niveaux de texte (y 607,3/607,6 puis 634,4) → **2 lignes par athlète** (24×2 + 14 = 62,8) |
| Ligne de commandes | **1 `.tv__controls`**, 356,8×43,8 px, 4 enfants (`Pause`, `×1`, `.tv__seek` 163,3×16 px, `Direct`) ; `.tv__head` 40,6 px (titre + chrono) ; `.tv__bar` 41 px (Suivre + select + compteur) |
| Bandes de commandes visibles à l'écran | 5 : `.topbar` 53 px (y=0), `.race-head__top` 28,8 px (y=73), `.race-view` 32,7 px (y=276), `.tv__controls` 43,8 px (y=364,3), `.tv__bar` 41 px (y=408,1) |
| Blocs saillants visibles | **3** : `.race-meta` 358,8×61,7 px (y=200,3), `.panel--tv` 358,8×704,3 px (y=322,7), frise imbriquée `.tv__track-wrap` 356,8×53 px (y=545,3). `.tv__list` 356,8×385,6 px sans bordure ; `.scene` (240 px), `.scene__bar` (46,5 px) et 2 autres `.panel` hors viewport ; `.live-bar` 0×0 |
| En-tête compact | `.race-layout` démarre à **y=322,7 px** en TV (38 % des 844 px) ; **y=468,7 px** sur l'accueil direct (56 %) |
| 3D au premier écran | **FAIL** : `.scene` à **y=1141,5 px** (h=240 px) en TV, canvas 300×150 à y=1189 ; `.scene` à **y=1859,7 px** et canvas à y=1907,2 sur l'accueil direct. Il faut défiler plus de 1000 px pour voir la 3D. |

À 390×844, les données essentielles de la simulation TV (chrono, contrôles, nation, 6 athlètes) tiennent dans le premier écran, mais la scène 3D non.

## A3 — « Statistiques de la course » déplié

| Mesure | Relevé |
| --- | --- |
| `<details>` « Statistiques de la course » | 39,2 px replié → **680,6 px** déplié (358,8 px de large, x=15,6, y=1090,3), `scrollWidth=359`, `clientWidth=359` |
| `.stats__grid` | 2 grilles : 328,8×245,8 px et 328,8×202,6 px ; `grid-template-columns: 328.812px` (1 colonne) ; `scrollWidth=329=clientWidth=329`, `overflow-x: visible` |
| `.stats__item` | **12 items**, `font-size: 16px`, largeur 328,8 px, hauteur 43,2 px (3 items) ou 28,8 px (9 items) ; **0 item clippé**, **0 item hors cadre**, `document.scrollWidth=390` |
| Après `scrollTo(0, 1060)` | 12/12 items entièrement dans le viewport ; `scrollHeight=2267` ; capture redimensionnée 390×844 confirmant libellés à gauche, valeurs à droite, notes longues passant à la ligne, aucun chevauchement ni texte coupé |

Valeurs réellement lues dans le DOM (course `BT2627SWRLCP03SMPU`) : Taux de réussite `86.6 %` (`1022 / 1180 balles publiées`), Couché `87.5 %` (`590 balles`), Debout `85.8 %` (`590 balles`), Séries sans faute `118 / 236`, Manqués par série `0.67`, Pénalité `158 tours de 150 m`, Écarts publiés `59 sur 59 classés`, Écart médian `+2:09.7`, `1er → 2e +6.8`, À moins de 10 s `5`, À moins de 30 s `6`, À moins de 60 s `10`. Les deux mentions d'honnêteté (`.stats__honnetete`) sont présentes : taux calculés d'après les manqués publiés et le format, et seuls les écarts officiellement publiés comptés.

## A4 — `<select>` de nation et persistance `bt:nation`

- `<select aria-label="Nation suivie">` dans `.tv__nation-select`, **21 options** (`AUT · 1` … `USA · 2`), rect **83×26 px** à x=69,4, y=415,1, visible.
- `?tv=1&nat=FRA` → `select.value=FRA`, compteur `6 athlètes`, lignes PERROT, LOMBARDOT, CLAUDE, CLAUDE, PATUREL, FILLON MAILLET. `bt:nation` valait `null` au tout premier relevé (8 s après navigation), puis `"FRA"`.
- Passage au doigt à `NOR` (événement `change`) → `select=NOR`, **`bt:nation="NOR"`**, `6 athlètes` NOR : LAEGREID, BOTN, FREY, CHRISTIANSEN, HEDEGART, ULDAL.
- Rechargement **sans `?nat=`** (`?tv=1#/race/BT2627SWRLCP03SMPU`) → `select=NOR`, `bt:nation="NOR"`, 6 lignes NOR, `.race-layout` 962,7 px, `.tv__hit` 62,8 px → **persistance confirmée**.
- Priorité du paramètre : avec `?nat=FRA` et `bt:nation="ITA"` (réécriture concurrente du banc), `select=FRA` est resté imposé, `6 athlètes` FRA, sur deux relevés espacés de 5 s.

## A5 — Calendrier : `.filters__row` et groupe DISCIPLINE

| Mesure | Relevé |
| --- | --- |
| `.filters` | 358,8×350,1 px, `scrollWidth=357=clientWidth=357` |
| `.filters__row` | **332,8×230,9 px** (x=28,6, y=742,2), `display: flex`, `overflow-x: visible`, 4 `.filters__group` de 53,2 px chacun |
| `.filters__group--discipline` | 332,8×53,2 px, `scrollWidth=333=clientWidth=333` |
| `.filters__chips` (enfant) | **scrollWidth=2162 px**, `clientWidth=333 px`, `overflow-x: auto`, hauteur 34,8 px, 17 enfants |
| Test de défilement au doigt | `scrollLeft` 0 → 200 : `document.scrollWidth` 390 → 390, `body.scrollWidth` 390 → 390, `.filters__row` reste 332,8×230,9 px → **pas de casse de mise en page à 390 px** |

Les chips qui dépassent (right jusqu'à 2168,5 px) restent confinées dans leur conteneur `overflow-x: auto` : aucun débordement du document.

## Critères

| Critère | Mesure | Verdict |
| --- | --- | --- |
| `scrollWidth === innerWidth` partout | 390 = 390 sur calendrier, accueil direct, TV, stats dépliées, chips défilées | PASS |
| Ligne athlète ≤ 2 lignes | `.tv__hit` 62,8 px pour `line-height: 24px` + padding 7+7 | PASS |
| En-tête compact | 5 bandes de commandes, 3 blocs saillants, `.race-layout` à y=322,7 px en TV | PASS (réserve en limites) |
| Stats lisibles sans débordement | 680,6 px déplié, grilles 328,8 px `sw=cw=329`, 12/12 items lisibles | PASS |
| Une ligne de commandes | 1 `.tv__controls` 43,8 px, 4 enfants | PASS |
| 0 erreur console | `window.__errs=[]` (hook `error`, `unhandledrejection`, `console.error`) sur chaque navigation | PASS |
| Voir la 3D sans défilement inutile | `.scene` y=1141,5 px (TV) / 1859,7 px (direct), canvas 300×150 à y=1189 / 1907,2 | **FAIL** |

## Limites et observations (aucune correction)

- **FAIL, gravité Moyenne** : la 3D est reléguée sous plus de 1000 px de contenu dans les deux vues de course ; l'objectif de la persona « voir la 3D et les données essentielles sans défilement inutile » n'est atteint que pour les données. Le contexte WebGL est bien disponible (pas de blocage justifiant une bascule SSR) ; « Préparation de la scène 3D… » est resté visible à un relevé de chargement de l'URL TV.
- **Gravité Faible** : `.race-meta` a `scrollWidth=844` pour `clientWidth=357` en `overflow-x: auto` ; sur la capture 390×844, la 3e cellule `PAS DE TIR | 4 · 2 couché · 2 debout` apparaît coupée à l'écran (lecture « 4 · 2 couche · 2 del »). Le DOM ne signale aucun clipping (`scrollWidth=clientWidth=126` pour l'item, `text-overflow: clip`, `white-space: nowrap`) : c'est le bandeau défilant qui masque la fin, pas un débordement de page. Une information essentielle demande un geste horizontal.
- **Gravité Faible** : en-tête de 322,7 px en TV (38 % du viewport) et 468,7 px en accueil direct (56 %) ; compact en nombre de bandes, mais coûteux en hauteur avant les données.
- **Gravité Aucune (limite du banc)** : `bt:nation` a été réécrit concurremment (`"ITA"` observé) par les autres personas partageant le contexte navigateur, comme déjà noté dans `rapport-P2.md`. Les tests de persistance ont été faits par rechargement du même onglet juste après l'action ; `?nat=FRA` est resté prioritaire sur le select.
- Hauteur de `.race-layout` variable selon l'horloge de simulation TV (962,7 px / 1058,8 px) ; les deux valeurs sont des relevés réels, aucune moyenne ni interpolation.

## Synthèse

18 étapes : 17 PASS, 1 FAIL (3D hors premier écran), 0 BLOQUE, 0 erreur console.
`scrollWidth=390=innerWidth` sur les 3 URLs et dans tous les états testés ; `.filters__row` 230,9 px, chips DISCIPLINE 2162/333 px scrollables sans casse.
TV : `.race-layout` 962,7 px, `.tv__hit` 62,8 px (2 lignes), 1 ligne de commandes de 43,8 px, 3 blocs saillants, en-tête 322,7 px.
Stats dépliées 680,6 px, 12 items lisibles, grilles 328,8 px sans débordement ; `<select>` 21 options, `bt:nation` restauré sans `?nat=`.
Réserves : 3D à y=1141,5 px (TV) / 1859,7 px (direct) et `.race-meta` 844/357 px coupant « PAS DE TIR » à 390 px.
