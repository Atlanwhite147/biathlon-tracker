# Rapport P2 — Thomas B., supporter français

- **Conditions** : desktop 1440×900 (`Emulation.setDeviceMetricsOverride` dans le même appel que `new_tab` + `sleep(6)`), session `browser_exec` unique `panel-p2`, site en ligne, bundle `/biathlon-tracker/assets/index-uiQIAoDR.js` (commit e7b87c47), 13 déc. 2026.
- **Règles** : lecture seule, aucune modification de code, aucun chiffre inventé, aucune correction.
- **Voie** : navigateur piloté. `Runtime.evaluate` a expiré (5 s) au premier chargement (WebGL logiciel) ; le DOM est revenu après ~10 s, la bascule SSR n'a pas été nécessaire.

## A1 — `?tv=1&nat=FRA#/race/BT2627SWRLCP03SWPU`

| Mesure | Relevé |
| --- | --- |
| `<select aria-label="Nation suivie">` | `FRA` ; 20 options, dont `FRA · 5` et `NOR · 6` ; `bt:nation = null` au 1er chargement |
| Compteur | `5 athlètes` |
| Lignes TV | MICHELON (6), JEANMONNOT (15), SIMON (16), GUIGONNAT (12), BRAISAZ-BOUCHET (51) |
| Codes pays | Sur les **59** lignes du classement complet étendu : **5 FRA** (rangs 3, 5, 7, 10, 11 ; dossards 6, 15, 16, 12, 51), 6 NOR, 5 SWE, 5 SUI, 5 POL, 4 GER, 4 USA, 3 ITA, 3 AUT, 3 BUL, 2 CZE, 2 FIN, 2 BEL, 2 SVK, 2 EST, 2 LAT, 1 DEN, 1 MDA, 1 CAN, 1 UKR. Les 5 noms de la liste TV sont exactement les 5 lignes FRA → **100 % des lignes FRA**. |
| Hauteur d'une `.tv__hit` | **35,609375 px** (identique pour les 5) ; `line-height: 24px`, `font-size: 16px`, `padding: 7px 14px`, `display: grid`, colonnes `30px / 129.344px / 62px / 220px`. Rect du 1er : x 786.65625, y 659.421875, w 499.34375, h 35.609375. |
| Détails | `Classement complet` `open=false`, `Statistiques de la course` `open=false` |

Page : `1430 × 1234` px de contenu, viewport `1440 × 900`.

## A2 — NOR puis retour FRA

| État | Rangs | Positions (`.tv__pos-dot` / marqueurs) | Disques / pips |
| --- | --- | --- | --- |
| FRA initial | 7, 6, 21, 22, 12 | 39.5133 / 39.7523 / 38.0018 / 37.7533 / 38.6652 % | `Tir 1 · couché 6 MICHELON 5/5 balles · 5 cibles touchées`, 5 disques `hit` ; pips 5 `hit` sauf SIMON et GUIGONNAT (4 `hit` + 1 `miss`) |
| NOR | 2, 10, 9, 34, 43, 35 | 40 / 39.0223 / 39.2482 / 36.8901 / 36.1478 / 36.8099 % | `Tir 2 · couché 4 KIRKEEIDE 0/5 balles · 0 cible touchée`, 5 disques `idle` ; pips 5 `hit` pour KIRKEEIDE et ARNEKLEIV, 4 `hit` + 1 `miss` pour les 4 autres |
| FRA retour | 7, 6, 21, 22, 12 | 39.9421 / 40 / 38.4348 / 38.1834 / 39.0847 % | `Tir 2 · couché 15 JEANMONNOT 0/5 balles`, 5 disques `idle`, motif de pips identique au FRA initial |

- Les **écarts** suivent l'horloge de simulation (ex. MICHELON `+35.3` → `+35.7`), les **rangs** restent stables ; 6/6 lignes NOR et 5/5 lignes FRA portent `sim.`, `is-est` sur tous les marqueurs.
- Note affichée : « Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées. »
- **Concordance** : 0 `.hud` en mode TV (HUD 3D non rendu), `.scene__bar` présente, `.tv__bar` « Suivre / 5 athlètes », `.live-bar__state` « Course terminée · Classement final… ». Classement final FRA : 3, 5, 7, 10, 11 ; NOR : 1, 6, 8, 13, 36, 37 (KIRKEEIDE, KNOTTEN, ARNEKLEIV, JOHANSEN, YTTERHUS, TANDREVOLD). Les rangs du panneau TV sont des rangs de simulation datés et marqués `sim.`, jamais présentés comme officiels.

## A3 — Persistance `bt:nation`

1. Passage à NOR → `select=NOR`, `bt:nation="NOR"`, `6 athlètes`.
2. Rechargement du même onglet **sans `?nat=`** (`?tv=1#/race/BT2627SWRLCP03SWPU`) → `select=NOR`, `bt:nation="NOR"`, `6 athlètes`, les deux `<details>` repliés. Confirmé par un `location.reload()`.
3. Remise à FRA → `select=FRA`, `bt:nation="FRA"`, `5 athlètes`, 5 lignes.

## A4 — « Statistiques de la course » déplié

Clic sur le `<summary>` : `open=true` (et `d.open=true`), `Classement complet` resté `open=false`.

| Valeur demandée | Relevé |
| --- | --- |
| Taux de réussite | **84.9 %** — `1002 / 1180 balles publiées` |
| Couché | **88.1 %** — `590 balles` |
| Debout | **81.7 %** — `590 balles` |
| Pénalité (règlement) | **178 tours de 150 m** |
| Écarts publiés | **59 sur 59 classés** |

Autres valeurs réellement affichées : Séries sans faute `107 / 236`, Manqués par série `0.75`, par pas de tir `T1 87.8 % · T2 88.5 % · T3 80.7 % · T4 82.7 %`, Écart médian `+2:50.7`, `1er → 2e +18.0`, À moins de 10 s `1`, À moins de 30 s `3`, À moins de 60 s `5`.

**Deux mentions d'honnêteté** (`.stats__honnetete`) :
1. « Taux calculés d'après les manqués publiés et le format, sans ordre balle par balle publié. Le règlement n'est pas une mesure. »
2. « Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé. »

## A5 — Replis par défaut

Après rechargement réel : `Classement complet` `open=false` (`d.open=false`), `Statistiques de la course` `open=false` (`d.open=false`). Même état au 1er chargement A1 et au rechargement A3-2.

## Critères

| Critère | Mesure | Verdict |
| --- | --- | --- |
| 100 % des lignes FRA | 5/5 lignes TV = 5/5 lignes FRA du classement ; 6/6 NOR | PASS |
| Concordance HUD / panneau TV / classement | 0 HUD en mode TV ; nations, noms et dossards concordants ; rangs TV datés `sim.` | PASS |
| Chaque position estimée marquée « sim. » | `.tv__est` = `.tv__pos-head` = marqueurs `is-est` = lignes : 5/5, 6/6, 5/5, 6/6 | PASS |
| ≤ 2 lignes par athlète | 1 `.tv__hit` de 35,61 px pour un `line-height` de 24 px | PASS |
| 0 erreur console | `window.__p2err = []` (hook `console.error`, `console.warn`, `error`, `unhandledrejection`), pas de `vite-error-overlay` | PASS |
| Une seule ligne de commandes | 1 `.tv__controls`, 43,80 px, 4 enfants (`Pause`, `×1`, `.tv__seek`, `Direct`) | PASS |

## Limites et observations (aucune correction)

- **BLOQUE, gravité Aucune** : la mention « écart mesuré entre deux pointages officiels » (`.tv__impact`) n'apparaît sur aucun des 10 crans de simulation testés (`max = 126719`), cibles figées sur « Tir 1 · couché / 0/5 balles ». La course est terminée et en mode reconstitution, sans timeline de pointages R/E : aucun chiffre d'impact n'a été déduit ni inventé.
- **Environnement, gravité Faible** : `Target.getTargets` montre 26 cibles dans le même `browserContextId` (onglets d'autres personas) ; `bt:nation` a été réécrit concurremment pendant la passe. Les mesures A3 ont été prises par rechargement du même onglet juste après l'action. Limite du banc de test, pas un défaut applicatif.
- Un premier `new_tab` sans `?nat=` a affiché FRA avec `bt:nation=null` (onglet préexistant déjà monté du contexte partagé) ; le rechargement du même onglet, seul test valide de la persistance, a bien restauré NOR.

## Synthèse

20 étapes : 19 PASS, 1 BLOQUE (impact de série non observable sur course terminée), 0 FAIL.
La nation choisie pilote bien les 5 FRA / 6 NOR, `bt:nation` est restaurée sans `?nat=`, et les deux replis sont fermés par défaut.
Toutes les positions estimées portent `sim.` ; 35,61 px par ligne, 1 ligne de commandes, 0 erreur console, statistiques à dénominateurs explicites.
