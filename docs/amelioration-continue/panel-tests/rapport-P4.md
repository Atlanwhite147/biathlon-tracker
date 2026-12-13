# Panel P4 — Karim L. (parieur / fantasy)

Mobile 390×844, dsf 2, `mobile=True`, session unique `panel-p4`, 4G non émulée (réseau réel du navigateur). Lecture seule, aucune correction.
URL : `https://atlanwhite147.github.io/biathlon-tracker/?tv=1&nat=FRA&hide=batiments,arbres,piste,pasdetir,portique,panneaux#/race/BT2627SWRLCP03SMPU`
Bundle chargé : `index-uiQIAoDR.js`. Date du relevé : dimanche 13 décembre 2026, 13:09:50 CET (`Date.now()=1797163790234`).

## Synthèse (5 lignes)
Fraîcheur et concordance O/X, rangs, écarts : PASS (13 s d'ancienneté, médiane et 1er→2e recalculées à l'identique).
Honnêteté des taux de tir : PASS (mention exacte présente) ; 5 disques : PASS, croix sur balle manquée : FAIL.
Mention « balles publiées » dans le panneau Cibles : FAIL (libellé réel « 0/5 balles · 0 cible touchée »).
`scrollWidth == innerWidth == 390` avant et après dépliage ; 0 échec réseau sur 10 requêtes.
Console : critère « 0 erreur » BLOQUÉ (`window.__errs` undefined) ; analyse visuelle BLOQUÉE (vision_analyze timeout).

## A1 — Fraîcheur, géométrie, panneaux
| Mesure | Valeur relevée |
|---|---|
| Horodatage affiché | `CHARGÉ LE Dimanche 13 décembre 2026 · 13:09:37` + badge `FINAL`, en-tête `Terminée` |
| Maintenant | `13:09:50` → écart **13 s**, cohérent (course terminée, pas de polling à attendre) |
| Horloge simulée (`.tv__age`) | `05:07` au 1er relevé, `05:47` au 2e, `10:01` après `seek=60000` |
| Contrôles TV | `title="Tours de ski ×30, pas de tir ×4 · 118 s de simulation"`, `seek max=118138`, `value=22248` à 05:47, `value=31048` relevé ensuite (observation sans conclusion) |
| `.race-layout` | `w=359 px`, `h=963 px`, `top=323 px` (replié) ; `h=6403 px` après dépliage des 2 `<details>` + « Afficher la suite (49) » |
| `.race-panels` | **3** enfants : `panel panel--tv`, `tv-fold`, `tv-fold` (2 `<details>` fermés initialement) |
| Overflow | `innerWidth=390`, `scrollWidth=390`, `bodyScrollWidth=390` ; idem après dépliage intégral |

Verdict A1 : **PASS**. Pas de « il y a N min » calculé, mais date complète + heure, pas d'heure seule ambiguë.

## A2 — Statistiques ↔ Classement complet
`Statistiques de la course` déplié :
- `Écarts publiés` : **59 sur 59 classés**
- `Écart médian` : **+2:09.7**
- `1er → 2e` : **+6.8**
- `À moins de 10 s` 5 · `À moins de 30 s` 6 · `À moins de 60 s` 10
- Note : « Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé. »
- Taux : `86.6 %` (`1022 / 1180 balles publiées`), couché `87.5 %` (590 balles), debout `85.8 %` (590 balles), `Séries sans faute 118 / 236`, `Manqués par série 0.67`, `Pénalité (règlement) 158 tours de 150 m`, `Par pas de tir : T1 85.4 % · T2 89.5 % · T3 86.8 % · T4 84.7 %`.

`Classement complet` déplié puis « Afficher la suite (49) » : `59 classés · 1 au départ`, 59 lignes + en-tête (60 `<tr>`), `Classement final de la course, 59 athlètes classés`, pied « 1 athlète au départ, sans temps ni tir publié. »
- Rang 1 `LAEGREID S.` `29:53.9` `LEADER` ; rang 2 `GIACOMEL T.` `30:00.7` `+6.8` → 30:00.7 − 29:53.9 = **+6.8**, identique à la stat.
- Rang 30 `GERMAIN M.` `+2:09.7` → médiane des 59 écarts (leader = 0) = 129,7 s = **+2:09.7**, identique à la stat.
- Recalcul des seuils sur les 59 écarts : `<10 s` = 5, `<30 s` = 6, `<60 s` = 10, identiques aux stats.

Verdict A2 : **PASS** — concordance exacte, aucun écart reconstitué ni chiffre divergent entre panneaux.
Observation (pas un défaut chiffré) : le panneau TV affiche des rangs/écarts de simulation (`PERROT 10 +5.2`, `LOMBARDOT 21 +14.8`, `CLAUDE 25 +17.8`, `CLAUDE 9 +2.7`, `PATUREL 15 +12.1`, `FILLON MAILLET 35 +25.5`) alors que le classement final donne `PERROT 4 +7.8`, `LOMBARDOT 10 +59.7`. Ces états sont annoncés (`Position reconstituée` + pastille `sim.`, et « Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées. »).

## A3 — Mention d'honnêteté sur les taux de tir
Présente, texte exact :
> Taux calculés d'après les manqués publiés et le format, sans ordre balle par balle publié. Le règlement n'est pas une mesure.

Verdict A3 : **PASS**.

## A4 — Panneau Cibles
État initial (`.tv__targets`, `CIBLES · TIR 1 · COUCHÉ`, `16 LOMBARDOT`) : **5** `<span class="tsim__disc tsim__disc--idle">`, `aria-label` « Balle 1 non publiée » … « Balle 5 non publiée », conteneur `aria-label="Tir 1 · couché, 0 cibles touchées"`, note `0/5 balles · 0 cible touchée`.

Après `seek=60000` (`.tv__age` `10:01`, `CIBLES · TIR 1 · COUCHÉ`, `6 PERROT`) : 5 disques, **4** `tsim__disc--hit` + **1** `tsim__disc--miss` (`aria-label="Balle 5 manquée"`), note `5/5 balles · 4 cibles touchées`. Plus tard, `CIBLES · TIR 4 · DEBOUT` : 5 `hit`, `5/5 balles · 5 cibles touchées`.

- **Croix sur la balle manquée : FAIL.** CSS calculé de `.tsim__disc--miss` : fond `radial-gradient` sombre et `box-shadow: rgba(255,120,96,0.85) 0 0 0 2px inset, rgba(255,90,64,0.3) 0 0 14px`, `::before`/`::after` = `none`, aucun `background-image` en croix ; `.pip--miss` = fond `rgb(255,81,99)`, `::before`/`::after` = `none`. Le manqué est signalé par la couleur et l'`aria-label`, pas par une croix dessinée. Sur 390×844, les disques mesurent 25 px (CSS `@media (max-width:959px)` : 27 px annoncés).
- **Mention « balles publiées » : FAIL** dans ce panneau. Libellés réels : `0/5 balles · 0 cible touchée` et `5/5 balles · 4 cibles touchées`. Le mot « publiées » n'apparaît que dans les statistiques (`1022 / 1180 balles publiées`).
- Verdict A4 : **FAIL partiel** (5 disques OK, croix et libellé attendus absents), gravité faible à moyenne pour un parieur qui lit la fraîcheur des balles.

## A5 — Console et réseau
- `window.__errs` : **`undefined`** (`typeof 'undefined'`) → aucune instrumentation d'erreurs dans la page ; `cdp('Log.enable')` renvoie `{}` sans entrées exploitables. Le critère « 0 erreur console » n'est donc **pas mesurable** (BLOQUE), pas « 0 erreur » démontré.
- `performance.getEntriesByType('resource')` : 9 entrées au premier relevé, 10 au dernier (ajout de `ortho/le-grand-bornand.jpg`) ; toutes `responseStatus: 200` : `assets/index-uiQIAoDR.js`, `assets/index-BLAERa6R.css`, `api/Results?RaceId=BT2627SWRLCP03SMPU`, `biathlon-proxy.bounette14701.workers.dev/status`, `assets/VenueScene-DF--zKBC.js`, `assets/venueKit-DRAeJJCH.js`, `assets/VenueMinimap-C3x0frO4.js`, `assets/VenueMinimap-D6NnpkM3.css`, `venues/le-grand-bornand.json`, `ortho/le-grand-bornand.jpg`. Durées mesurées 1 à 28 ms (cache/navigateur, pas une mesure 4G).
- Aucun texte contenant « erreur / error / échec » dans les éléments feuilles du DOM, aucune bannière d'erreur visible.
- Verdict A5 : **BLOQUE** sur le seul critère console ; réseau PASS.

## Capture
`shot.png` original 780×1688 (dsf 2) redimensionné en **390×844** : `/home/alban/.hermes/cache/scratch/p4-shot-390x844.png`. `vision_analyze` a expiré deux fois (`Request timed out`) : aucune conclusion visuelle n'a été tirée de la capture ; les constats ci-dessus reposent sur le DOM et les styles calculés. WebGL n'a pas bloqué le DOM (pas de bascule SSR nécessaire).

## Verdicts par critère
| Critère | Verdict |
|---|---|
| \|horodatage affiché − maintenant\| cohérent | PASS (13 s, `FINAL`) |
| Rangs / écarts identiques entre panneaux | PASS (médiane, 1er→2e, seuils recalculés) |
| 5 disques | PASS |
| Croix sur une balle manquée | FAIL (couleur seule) |
| Mention « balles publiées » au panneau Cibles | FAIL (libellé différent) |
| Honnêteté des taux de tir | PASS |
| 0 erreur console | BLOQUE (`window.__errs` undefined) |
| `scrollWidth == innerWidth` | PASS (390 = 390) |

Détails machine : `rapport-P4.jsonl` (une mesure/verdict par ligne).
