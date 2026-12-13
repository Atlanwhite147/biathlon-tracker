# Rapport P1 — Camille D. (fan occasionnelle TV, 1280×720)

Site testé : `https://atlanwhite147.github.io/biathlon-tracker/` (déployé, lecture seule, bundle `assets/index-uiQIAoDR.js`, commit `e7b87c47`). Session navigateur `panel-p1`. Override CDP `Emulation.setDeviceMetricsOverride(width=1280, height=720, deviceScaleFactor=1, mobile=False)` appliqué dans le même appel que `new_tab`, puis `time.sleep(6)` ; réappliqué après chaque nouvelle cible. Aucune modification de code, aucun chiffre inventé : toutes les valeurs ci-dessous sont des mesures DOM/CDP.

## Méthode et incident

- `window.__errs` n’est pas exposé nativement par le site : un collecteur (`error`, `unhandledrejection`, `console.error`) a été injecté en page ; il a renvoyé `[]` à chaque étape où il était actif, y compris après navigation SPA. Sur les chargements neufs, `__errs` est donc `undefined` avant injection.
- Un `Runtime.evaluate timed out after 5s` est survenu juste après le clic A1 (initialisation WebGL logiciel, 1 canvas). Aucune conclusion « écran vide » : attente de 18 s, puis reprise du DOM (5 disques, `bodyH=2004`, `errs=[]`). Le harnais SSR n’a pas été nécessaire puisque le DOM est redevenu pilotable ; aucune valeur n’a été reconstituée.
- À l’ouverture A3, la nouvelle cible CDP est revenue en 1490×903 (`sw=1480`) malgré l’override ; celui-ci a été réappliqué avant toute mesure (1280×720, `sw=1270`).

## Mesures par étape

| Étape | Action | Mesures réelles | Verdict |
| --- | --- | --- | --- |
| A0-environnement | new_tab + cdp Emulation.setDeviceMetricsOverride(1280,720,1,false) dans le même appel, time.sleep(6) | Titre « Calendrier IBU · Biathlon Tracker » ; innerWidth=1280, innerHeight=720, scrollWidth=1270, bodyH=6244, scrollY=0 ; window.__errs absent nativement (collecteur injecté ensuite) | PASS (aucune, mise en page) |
| A1-carte-EN-DIRECT | Lecture de la carte « EN DIRECT » / « PROCHAIN DÉPART » | section.spotlight x=63 y=211 w=1144 h=224 ; .spotlight__live x=63 y=211 w=522 h=224 texte « EN DIRECT \| COUPE DU MONDE \| Départ 12:15 \| Mass start femmes \| Le Grand Bornand · France · 12,5 km \| Suivre le direct » ; a.live-banner x=63 y=234 w=522 h=120 href=#/race/BT2627SWRLCP03SWMS ; .upnext x=595 y=211 w=612 h=224 « PROCHAIN DÉPART \| Mass start hommes — Le Grand Bornand \| Dimanche 13 décembre à 14:45 · 15 km » ; .countdown x=612 y=316 w=164 h=53 « 01 HEURES 34 MIN 33 SEC » ; sw=1270 | PASS (aucune, lisibilité) |
| A1-clic-Suivre-le-direct | Clic sur a.live-banner « Suivre le direct » (1 clic) | Clic=1 ; hash=#/race/BT2627SWRLCP03SWMS ; titre « Mass start femmes · Le Grand-Bornand · Biathlon Tracker » ; la mention « Suivre le direct » est un span .live-banner__cta (x=79 y=322 w=490 h=19) à l’intérieur du lien, donc clicable sur toute la bannière | PASS (aucune, navigation) |
| A1-blocage-WebGL | Sondage DOM juste après le clic, puis attente de 18 s avant toute conclusion | RuntimeError « Runtime.evaluate timed out after 5s » pendant l’initialisation WebGL (canvas 3D) ; après time.sleep(18) le DOM répond : 5 disques, bodyH=2004, errs=[] ; aucun écran vide conclu | BLOQUE (moyenne, performance) |
| A2-leader-et-ecarts | Lecture de l’écran course sans tableau | Panneau « Cibles du leader » x=706 y=448 w=501 h=343 : « 11 \| JEANMONNOT Lou \| FRA \| ÉTAT Arrivé \| RANG 1 \| TEMPS 32:15.3 \| ÉCART leader \| PÉNALITÉ Aucune cible manquée » ; section.tsim x=717 y=591 w=479 h=186 « TIR 4 · TIR DEBOUT 5/5 \| Tir debout \| Sans faute à ce pas de tir \| Dernier pas de tir publié » ; en-tête « FINAL Course terminée », « CHARGÉ LE 13 déc. 2026 · 13:10:27 · il y a 37 s », « DÉPART Dimanche 13 décembre à 12:15 » ; 30 classés, 2e KIRKEEIDE +10.7 | PASS (aucune, lisibilité) |
| A2-cinq-disques | Comptage des .tsim__disc et de leur état | 5 disques, tous .tsim__disc--hit donc blancs (CSS radial-gradient #ffffff→#c9dcf2), aria « Balle 1 : touchée » … « Balle 5 : touchée », w=34 h=34, y=645 (donc visibles dans le viewport 720), x=734/778/822/866/910 ; .tsim__disc--miss=0, --idle=0 ; 1 canvas | PASS (aucune, nouveauté) |
| A2-chrono-info | Sondage toutes les 0,3 s après navigation directe (0 clic) jusqu’à 5 disques + ÉCART + JEANMONNOT | Info atteinte à t=7,75 s (sonde 3), dont un sondage CDP bloqué 5 s à t=5,6 s par WebGL ; chemin A1 réel = 1 clic ; mesure in-page borne haute, pas de fabrication | PASS (faible, performance) |
| A2-console-overflow | Lecture window.__errs (collecteur injecté) et scrollWidth | window.__errs=[] (0 erreur/error, rejet ou console.error) sur A1→A5 ; scrollWidth=1270 <= innerWidth=1280 sur toutes les étapes mesurées ; bodyH=2004 | PASS (aucune, console) |
| A3-ouverture-mode-TV | new_tab ?tv=1&nat=FRA#/race/BT2627SWRLCP03SWPU + override + sleep(6), puis réapplication du viewport | À t=6 s la nouvelle cible CDP affichait 1490x903 (sw=1480) : override réappliqué → 1280x720, sw=1270 ; titre « Poursuite femmes · Le Grand-Bornand · Biathlon Tracker » ; .panel--tv x=706 y=375 w=501 h=395 ; .tv__controls x=707 y=417 w=499 h=44 ; select « Suivre »=FRA, « 5 athlètes », 20 nations ; seek min=0 max=126719 ; horloge 04:03→04:43 ; errs=[] | PASS (faible, mise en page) |
| A3-Lecture | Clic sur .tv__play « Pause » puis « Lecture » | Après Pause : libellé « Lecture », horloge 05:01, seek=16916, disques=5 ; horloge stable « 05:01 » après 1,2 s ; après Lecture : libellé « Pause », horloge 05:01 (pas de seconde visible, déformation temporelle ×4 au pas de tir) | PASS (faible, navigation) |
| A3-vitesse-x1-x2 | Clic sur .tv__speed | « ×1 » → « ×2 » en 1 clic ; horloge 05:01, seek=16916, sw=1270, errs=[] | PASS (aucune, navigation) |
| A3-curseur | Valeur 60000 envoyée au input.tv__seek (setter natif + input/change) | seek lu 60800 (avance 800 ms ×2), horloge 15:18, 5 disques, « CIBLES · TIR 2 · COUCHÉ \| 6 \| MICHELON \| 5/5 balles · 5 cibles touchées », bodyH=1150, sw=1270, errs=[] | PASS (aucune, navigation) |
| A3-Direct | Clic sur .tv__jump « Direct » | seek=126719 (=max), horloge 34:54, bouton « Lecture » (atEnd), 5 disques, « CIBLES · TIR 4 · DEBOUT \| 6 \| MICHELON \| 5/5 balles · 5 cibles touchées », errs=[] | PASS (aucune, navigation) |
| A3-balayage-disques | 9 positions du curseur (0, 15000, 25000, 40000, 60000, 80000, 100000, 120000, 126719), simulation en pause | 5 disques sur 8 des 9 positions (0 disque à seek=0, horloge 00:00, aucun pas de tir encore atteint) ; états observés : 5 idle (0/5 balles) à 15000, 40000, 100000 ; 5 hit (5/5) à 25000, 60000, 80000, 120000, 126719 ; 0 miss ; sw=1270 et errs=0 partout | PASS (faible, nouveauté) |
| A3-ligne-ecart-mesure | Recherche de « écart mesuré entre deux pointages officiels » et des nœuds .tv__impact sur les 9 positions + texte complet | document.querySelectorAll('.tv__impact').length=0 sur les 9 positions ; body.innerText.includes('écart mesuré entre deux pointages officiels')=false ; note affichée « Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées. » ; 0 impact sur E0/E1/E2/E3/E4/E5 | FAIL (faible, honnêteté) |
| A4-panneau-replie-avant | Mesure du <details> « Statistiques de la course » replié | open=false, rect x=706 y=936 w=501 h=39 (sous le viewport 720), bodyH=1150, panneaux .panel visibles dans le viewport=1 (Simulation TV), sw=1270 ; texte du repli = « Statistiques de la course » seul | PASS (aucune, mise en page) |
| A4-depliage-stats | Clic sur <summary> « Statistiques de la course » | open=true, rect h=444 (+405 px), bodyH=1555, panneaux visibles dans le viewport=1, sw=1270, errs=[] ; « Taux de réussite : 84.9 % : 1002 / 1180 balles publiées » ; Couché 88.1 % (590 balles), Debout 81.7 % (590 balles), Séries sans faute 107/236, Manqués par série 0.75, « Pénalité (règlement) : 178 tours de 150 m » ; « Par pas de tir : T1 87.8 % · T2 88.5 % · T3 80.7 % · T4 82.7 % » ; Écarts publiés 59 sur 59 classés, Écart médian +2:50.7, 1er → 2e +18.0, À moins de 10 s 1 / 30 s 3 / 60 s 5 ; honnêteté : « Taux calculés d'après les manqués publiés et le format, sans ordre balle par balle publié. Le règlement n'est pas une mesure. » et « Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé. » | PASS (aucune, honnêteté) |
| A4-repliage | Second clic sur le <summary> | open=false, h=39, bodyH=1150 (identique à l’avant), sw=1270, errs=[] | PASS (aucune, mise en page) |
| A5-retour-calendrier | Clic sur le lien de navigation « Calendrier » (href=#/) | url=?tv=1&nat=FRA#/, titre « Calendrier IBU · Biathlon Tracker », sw=1270 <= 1280, bodyH=6244, scrollY=0, errs=[], filtre DISCIPLINE présent, localStorage bt:nation='FRA', 0 disque ; carte .spotlight réduite à « PROCHAIN DÉPART » (la bannière EN DIRECT a disparu, la course mass start femmes étant passée en FINAL pendant le test) | PASS (faible, navigation) |
| A1bis-etat-live-change | Rechargement de l’accueil pour rejouer la chronométrie A1→A2 | a.live-banner absent, .spotlight ne contient plus que « PROCHAIN DÉPART \| Mass start hommes — Le Grand Bornand \| … \| 01 HEURES 31 MIN 12 SEC » ; sw=1270, errs=[] ; la chronométrie par clic n’a donc pas pu être rejouée (mesure de substitution : navigation directe à 7,75 s, 0 clic) | BLOQUE (faible, données) |

## Critères mesurables

| Critère | Résultat |
| --- | --- |
| ≤3 clics jusqu’à leader+écart+tir | **PASS** — 1 clic (A1 « Suivre le direct ») ; 0 clic en URL directe |
| ≤10 s jusqu’à l’info | **PASS (borne haute)** — 7,75 s mesurés en navigation directe, dont 5 s de sondage CDP bloqué par WebGL ; chemin avec clic non rejouable (bannière EN DIRECT disparue) |
| 5 disques `.tsim__disc` | **PASS** — 5/5 sur l’écran course, 5/5 sur 8 des 9 positions du mode TV (0 à `seek=0`) |
| 0 erreur console (`window.__errs`) | **PASS** — `[]` sur A1, A2, A3, A4, A5 |
| `scrollWidth <= innerWidth` | **PASS** — 1270 ≤ 1280 à toutes les étapes (1480 ≤ 1490 avant réapplication de l’override) |
| Panneau de stats replié sans bloc visible | **PASS** — `h=39`, `bodyH=1150`, 1 panneau visible ; ouvert `h=444`, `bodyH=1555`, 1 panneau visible |

## Échecs et réserves

- **FAIL (faible, honnêteté)** : la nouveauté « écart mesuré entre deux pointages officiels » n’est jamais affichée sur `?tv=1&nat=FRA#/race/BT2627SWRLCP03SWPU` : 0 nœud `.tv__impact` sur 9 positions du curseur et sur les 6 états de contrôle, texte absent du `body`. Seule la note « Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées. » est visible.
- **BLOQUE (moyenne, performance)** : blocage CDP/WebGL de ~5 s après le clic A1 (`Runtime.evaluate timed out`), DOM récupéré après 18 s.
- **BLOQUE (faible, données)** : la bannière « Suivre le direct » a disparu en cours de test (course passée en `FINAL`, `CHARGÉ LE 13:10:27`), empêchant une seconde chronométrie du chemin avec clic ; le spotlight ne montre plus que « PROCHAIN DÉPART ».
- **Réserve (faible)** : à `seek=0` du mode TV, 0 disque (aucun pas de tir atteint) ; l’horloge de simulation reste figée à « 05:01 » une seconde après reprise de la Lecture (déformation ×4 au pas de tir), ce qui peut dérouter une utilisatrice occasionnelle.

## Synthèse (5 lignes maximum)

Camille atteint le leader JEANMONNOT Lou (dossard 11, rang 1, 32:15.3, écart « leader ») et 5 cibles blanches en 1 clic, 7,75 s en URL directe.
Aucune erreur console ni débordement horizontal (1270 ≤ 1280) ; le panneau de stats replié n’ajoute aucun bloc visible (39 px).
Dépliage correct : 84,9 % (1002/1180 balles publiées), deux mentions d’honnêteté, écarts publiés 59/59, règlement 178 tours de 150 m.
Mode TV : Lecture, ×1→×2, curseur et Direct fonctionnent ; la ligne « écart mesuré entre deux pointages officiels » reste absente (FAIL faible).
Un blocage WebGL/CDP de ~5 s et la disparition de la bannière EN DIRECT (course terminée) bornent la chronométrie ; rien n’a été corrigé.
