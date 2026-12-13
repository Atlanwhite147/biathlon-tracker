# Panel P5 — Sophie V. (entraîneure) — Replay, honnêteté des mesures, mode bare

- Date : 13 décembre 2026 · Desktop 1600×900 (`Emulation.setDeviceMetricsOverride` dans l'appel de `new_tab`) · session `browser_exec` unique `panel-p5`.
- Cible : `https://atlanwhite147.github.io/biathlon-tracker/`, bundle chargé `assets/index-uiQIAoDR.js` (vérifié à chaque page).
- Lecture seule : aucune correction, aucune écriture dans l'app. Aucun chiffre inventé ; toutes les valeurs ci-dessous sont des relevés DOM, de fibres React ou du moteur `replay` chargé.
- Instrumentation console : `Page.addScriptToEvaluateOnNewDocument` (hook `console.error`, `error`, `unhandledrejection`, `console.warn`) avant chaque navigation.

## Synthèse (5 lignes)

Replay fonctionnel et honnête : 7 chapitres (6 « instant reconstitué », 1 « instant officiel »), libellés T1..T4 et tag RECONSTITUTION relevés.
Panneau « Statistiques de la course » replié (39 px) après le Chronométrage (924 px) : le replay n'est pas cassé, 0 erreur console.
Stats de tir annoncées « calculées », « sans ordre balle par balle publié », « Le règlement n'est pas une mesure ».
HUD broadcast complet ; 0 saut de position : max |ΔloopT| = 0,0184 sur 21 260 paires consécutives, 0 dépassement > 0,025.
`?bare=1` avant le hash masque bien « Courses du site » ; la forme littérale `#/site/kontiolahti?bare=1` ne l'active pas (query dans le hash).

## A1 — Bascule Replay et timeline

**Verdict : PASS** · Gravité : aucune · Capture : `/home/alban/.hermes/bot-desktop/xdg/browser-harness/tmp/p-b924a6bca576/shot.png`

- `#/race/BT2627SWRLCP03SWPU` → titre « Poursuite femmes · Le Grand-Bornand · Biathlon Tracker ». Bascule : `Replay` `aria-pressed=true`, `Résultats` false, `Mode TV` false.
- `.replay-panel` : hauteur 795 px, largeur 1144 px, y=434. Tag `RECONSTITUTION`, horloge `0:00.0 / 34:54.3`, `input.replay-range` min 0 / max 2094.3 / step 0.1. Moteur `replay.duration = 2094.3` s, `replay.highlights.length = 23`.
- 7 chapitres (`.replay-chapter`), dont 6 `is-estimated` avec `aria-label` terminé par « instant reconstitué. » : `0:00.0 Depart simultane` ; `4:31.7 5 passages au tir` (Tir 1 couche) ; `9:40.1 5 passages au tir` (Tir 2 couche) ; `14:57.2 5 passages au tir` (Tir 3 debout) ; `16:09.7 Nouveau leader · KIRKEEIDE Maren` ; `21:21.3 5 passages au tir` (Tir 4 debout). Dernier chapitre `27:14.3 Arrivee · KIRKEEIDE Maren en 27:14.3` : « instant officiel. ».
- Libellés T1..T4 relevés : dans le panneau Tirs, `Tir 1`, `Tir 2` sous « COUCHÉ » et `Tir 3`, `Tir 4` sous « DEBOUT » (aria : « Couché, tir 1 : à venir », etc.) ; dans les stats, `Par pas de tir : T1 87.8 % · T2 88.5 % · T3 80.7 % · T4 83.4 %` ; dans la timeline, `Tir 1 couche`, `Tir 2 couche`, `Tir 3 debout`, `Tir 4 debout`.
- Mentions de reconstitution relevées (texte visible) : « Reconstitution de la course à partir des temps finaux et des tirs officiels. », tag « RECONSTITUTION », bouton « Reconstitution », « Positions et écarts interpolés entre les passages officiels : la reconstitution est plausible, pas officielle. », « Dernier passage au pas de tir (reconstitution). », « Tracé reconstitué à partir des pistes du site », titre « Écart reconstitué, pas officiel ». La forme féminine exacte « Position reconstituée » est présente en Mode TV, avec la note « Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées. ».
- Parcours réel de la timeline (valeur du range → horloge → `.replay-now`) :

| v (s) | horloge | événement courant |
|---|---|---|
| 0 | 0:00.0 / 34:54.3 | DÉPART · Depart simultane |
| 300 | 5:00.0 / 34:54.3 | PAS DE TIR · Tir 1 couche · VITTOZZI L. · sans faute |
| 600 | 10:00.0 / 34:54.3 | PAS DE TIR · Tir 2 couche · OEBERG E. · sans faute |
| 900 | 15:00.0 / 34:54.3 | PAS DE TIR · Tir 3 debout · OEBERG E. · 2 manques |
| 1290 | 21:30.0 / 34:54.3 | PAS DE TIR · Tir 4 debout · OEBERG E. · 1 manque |
| 1634.3 | 27:14.3 / 34:54.3 | ARRIVÉE · Arrivee · KIRKEEIDE Maren en 27:14.3 |

À chaque pas, les 4 libellés `Tir 1`…`Tir 4` restent présents et le tag de mode reste `RECONSTITUTION`.

## A2 — Replay non cassé par « Statistiques de la course »

**Verdict : PASS** · Gravité : aucune

- Ordre des blocs (y absolu, hauteur, largeur) : `.replay-panel` (y=434, h=795, w=1144) → `.race-layout` (y=1243, h=975, w=1144) → `.scene` (y=1243, h=684, w=627) et `.race-panels` (y=1243, h=975, w=501).
- Dans `.race-panels` : 1) `section.panel--table` « Chronométrage » (y=1243, h=924, w=501) ; 2) `details.tv-fold` « Statistiques de la course » (y=2179, h=39 replié, w=501) ; 3) `div.panel--stats` (y=2219, h=404 une fois ouvert, w=501).
- Ouverture du panneau : `details.open=true`, hauteur 444 px. Le range, l'horloge et les chapitres du replay restent opérants après l'ouverture (parcours de timeline puis sélection d'athlète réalisés ensuite). Aucun décalage ni erreur : `window.__errs = []`, `window.__warns = []`.
- Observation neutre : « Tirs détaillés » n'est pas rendu en vue Replay (le bloc est conditionné à la vue direct) ; ce n'est pas signalé comme défaut.

## A3 — Stats de tir annoncées comme calculées

**Verdict : PASS** · Gravité : aucune

- Contenu relevé de `.panel--stats` : `Taux de réussite 85.1 %` (`1000 / 1175 balles publiées`), `Couché 88.1 %` (`590 balles`), `Debout 82.1 %` (`585 balles`), `Séries sans faute 107 / 235`, `Manqués par série 0.74`, `Pénalité (règlement) 175 tours de 150 m`, `Par pas de tir : T1 87.8 % · T2 88.5 % · T3 80.7 % · T4 83.4 %`.
- Phrase d'honnêteté : « Taux calculés d'après les manqués publiés et le format, sans ordre balle par balle publié. Le règlement n'est pas une mesure. » ; pour le peloton : « Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé. » (`Écarts publiés 59 sur 59 classés`, `Écart médian +2:24.4`, `1er → 2e +17.2`, `À moins de 10 s 1`, `À moins de 30 s 3`, `À moins de 60 s 5`).
- Aucune animation de tir présentée comme mesure : note « Les balles d'un pas de tir apparaissent à la sortie du stand. » ; à 4:35.0 (`Tir 1` = « Au tir », aria « Couché, tir 1 : au tir »), aucune balle affichée ; à 5:20.0, `Tir 1` = `5/5` en un seul lot, `Tir 2/3/4` = « À venir ». Titres « Écart reconstitué, pas officiel » et « Dernier passage au pas de tir (reconstitution). ».

## A4 — Athlète suivi, HUD broadcast, absence de saut

**Verdict : PASS** · Gravité : aucune · Capture : idem A1 (HUD broadcast visible)

- Sélection via `.replay-gap-row` « Suivre OEBERG Elvira, 1er, leader ». `.hud__broadcast` (`role=group`, aria-label « Étiquette broadcast ») : `SUIVI | OEBERG Elvira | Dossard 1 | SWE | Écart +17.2` (à 27:14.3) ; HUD complet : `RANG 2`, `ÉCART AU LEADER +17.2`, `ÉCART AU POURSUIVANT +7.0`, `TIRS 17/20 cibles`, `PÉNALITÉ 3 manquées · 3 tours de pénalité`, `ÉTAT En piste`. Légende de scène « Sélection : OEBERG Elvira », « Caméra suiveuse ».
- `loopT` instrumenté (moteur `replay.at(t,'continuous')` lu depuis la fibre React, sans déclencher de rendu 3D) : 419 images de 0 à 2094.3 s par pas de 5 s ; 24 721 athlètes avec `loopT` numérique ; 21 260 paires consécutives en phase `course`/`shooting` ; **max |ΔloopT| (wrap 0..1) = 0,018401539251955423**, 0 paire > 0,025, 0 `loopT` nul.
- Série de l'athlète suivi (`BTSWE22602199901`) : 0 à t=0 ; 0,01840153925195535 à t=5 ; 0,0736061570078214 à t=20 ; 0,368030785039107 à t=100 ; `loopT=0` en phase `shooting` (`stage 0` à t=275, `stage 1` à t=588/600, `stage 2` à t=900, `stage 3` à t=1289/1300) ; `phase=finished`, `loopT=0` à partir de t=1700. Entrées au stand continues (0,9863 à t=268 → 0 à t=275 ; 0,9996 à t=580 → 0 à t=588 ; 0,9869 à t=1281 → 0 à t=1289).
- Observation de la scène : HUD broadcast visible sur la capture ; le canvas 3D n'est pas peint dans cette capture (WebGL logiciel lent), sans conclusion d'écran vide. Comptage de téléportations : **0**.
- Deux `Runtime.evaluate timed out` (>5 s) sur des appels longs, dus au WebGL logiciel : mesures reprises par appels courts, aucune bascule SSR nécessaire, DOM et moteur exploitables, 0 erreur console associée.

## A5 — « Courses du site » et `?bare=1`

**Verdict : PASS pour la forme canonique / ÉCHEC pour la forme littérale du mandat** · Gravité : Faible (forme d'URL)

| URL | `location.search` | classe `.site` | « Courses du site » | Autres mesures |
|---|---|---|---|---|
| `#/site/kontiolahti` | `''` | `site` | **présent** : `Courses du site · 6` (`details.site-roster`, h=37) | titre « Kontiolahti · Biathlon Tracker », `Les 10 derniers classés` h=37 |
| `#/site/kontiolahti?bare=1` (forme du mandat) | `''` | `site` | **présent** : `Courses du site · 6` | `location.hash = #/site/kontiolahti?bare=1`, 0 erreur console |
| `?bare=1#/site/kontiolahti` | `?bare=1` | `site site--bare` | **absent** | `.site-head` `display:none`, `.site-scene__view` h=899 (viewport 900), `details` restant « Les 10 derniers classés » rectH=0 |

Le code lit `window.location.search` : le `?bare=1` placé après le hash n'est pas une query HTTP, donc le mode bare ne s'active pas avec l'URL littérale du mandat, alors qu'il masque bien la liste avec la query avant le hash. Aucune correction apportée.

## Critères et limites

- 0 téléportation : PASS (mesure `loopT`, 21 260 paires, max 0,0184 pour un pas de 5 s).
- Mention de reconstitution : PASS (« RECONSTITUTION », « instant reconstitué », « Position reconstituée » en Mode TV, « positions estimées entre les tirs, pas mesurées »).
- `?bare=1` masque la liste : PASS en forme canonique, ÉCHEC en forme `...#/site/kontiolahti?bare=1`.
- 0 erreur console : PASS sur toutes les pages (`console.error`, `error`, `unhandledrejection`), 0 avertissement.
- Choix arbitrés non signalés comme défauts : low-poly, absence de cibles 3D, 3 vues 3D seulement, panneaux repliés par défaut, pas de zoom molette.
- Lecture seule : aucun fichier de l'app modifié ; seuls ce rapport et `rapport-P5.jsonl` sont écrits.
