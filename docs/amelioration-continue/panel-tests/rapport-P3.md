# P3 — Élise R. (statisticienne / data journaliste) — Rapport de contrôle

Cible : site en ligne https://atlanwhite147.github.io/biathlon-tracker/ (bundle `assets/index-uiQIAoDR.js`).
Session navigateur unique `panel-p3`, `Emulation.setDeviceMetricsOverride` 1280×720 dans le même appel que `new_tab` + `sleep(6)`.
Méthode : calcul indépendant en Python sur `/tmp/smpu-final.json` (formules `hits/shots`, 5 balles par série, alternance `PPSS`, écarts = seul champ `Behind` publié), recoupement par le harnais SSR `.harness/impl.mjs`, relevé DOM en lecture seule. Aucune correction apportée.

## Synthèse (5 lignes)
A1 : 0 écart entre le calcul Python indépendant et l'ensemble des valeurs numériques du panneau déplié.
A2 : les 3 mentions d'honnêteté sont présentes, mot pour mot ; A3 : aucune métrique absente affichée comme 0.
A4 : 16 chips DISCIPLINE (codes réels, libellés français, compteurs exacts), résumé `18 / 270 courses` juste, 18 courses Sprint listées et aucune d'une autre discipline.
A5 : les 6 courses de `#/site/kontiolahti` existent dans `public/data/season.json`, liens `#/race/<RaceId>` exacts.
Verdict : 0 écart, 0 libellé divergent, 0 chiffre sans provenance, 0 échec.

## A1 — Calcul indépendant vs panneau « Statistiques de la course » (#/race/BT2627SWRLCP03SMPU, déplié)

Source brute : `/tmp/smpu-final.json` — `RaceId` BT2627SWRLCP03SMPU, `DisciplineId` PU, `NrShootings` 4, `PenaltySeconds` 0, 60 lignes `Results`.
Formules indépendantes : série = un token de `Shootings` (4 tokens par athlète) ; `length = max(5, manqués)` ; `touches = length − manqués` ; couché = pas de tir 1–2, debout = 3–4 ; taux = touches / balles × 100 ; écarts = `Behind` publiés, triés, médiane = valeur centrale ; `1er → 2e` = `Behind` du rang 2.

| Métrique | Calcul indépendant (Python) | Affiché dans le panneau | Provenance du chiffre | Écart |
| --- | --- | --- | --- | --- |
| Séries | 236 | 118 / 236 (dénominateur) | 236 tokens `Shootings` non vides sur 60 lignes | 0 |
| Balles | 1180 | 1022 / 1180 balles publiées | 236 × 5 (format, aucun ordre balle par balle publié) | 0 |
| Touches | 1022 | 1022 / 1180 balles publiées | 1180 − 158 manqués publiés | 0 |
| Manqués | 158 | 158 tours de 150 m | somme des tokens = somme des `ShootingTotal` (158) | 0 |
| Taux global | 86.610169… % → 86.6 % | 86.6 % | 1022 / 1180 | 0 |
| Taux couché | 87.457627… % → 87.5 % | 87.5 % (590 balles) | 516 / 590 | 0 |
| Taux debout | 85.762712… % → 85.8 % | 85.8 % (590 balles) | 506 / 590 | 0 |
| Séries sans faute | 118 / 236 | 118 / 236 | 118 séries à 0 manqué | 0 |
| Manqués par série | 0.669492… → 0.67 | 0.67 | 158 / 236 | 0 |
| Par pas de tir | T1 85.4 · T2 89.5 · T3 86.8 · T4 84.7 % | T1 85.4 % · T2 89.5 % · T3 86.8 % · T4 84.7 % | 252/295, 264/295, 256/295, 250/295 | 0 |
| Pénalité (règlement) | 158 tours de 150 m | 158 tours de 150 m | `penaltyRule(158, 0)` = traduction du règlement, pas une mesure | 0 |
| Écarts publiés | 59 sur 59 classés | 59 sur 59 classés | 59 `Behind` non nuls ; 59 rangs > 0 ; 1 DNS (COLTEA George, `Behind` null) | 0 |
| Écart médian | 129.7 s → +2:09.7 | +2:09.7 | 30e écart publié sur 59 : `+2:09.7` (GERMAIN Maxime, rang 30) | 0 |
| 1er → 2e | 6.8 s → +6.8 | +6.8 | `Behind` du rang 2 (GIACOMEL Tommaso) = `+6.8` | 0 |
| À moins de 10 s | 5 | 5 | 0.0 / +6.8 / +7.7 / +7.8 / +9.0 | 0 |
| À moins de 30 s | 6 | 6 | les 5 précédents + +11.1 | 0 |
| À moins de 60 s | 10 | 10 | 10 écarts publiés < 60 s | 0 |

Recoupement harnais SSR (`node .harness/impl.mjs`, mêmes données) : `series 236, balls 1180, hits 1022, misses 158, rate 86.6, clean 118, meanMisses 0.67, prone 87.4576…, standing 85.7627…, timestamped false` ; `peloton {classified:59, published:59, median:129.7, firstSecond:6.8, under10:5, under30:6, under60:10}` ; `penalite 158 tours de 150 m`. 7 contrôles internes `OK`. Aucun écart avec le calcul Python ni avec l'affichage.

## A2 — Mentions d'honnêteté (relevé DOM, `p.stats__honnetete`)

1. « calculés d'après les manqués publiés » : présent dans « Taux calculés d'après les manqués publiés et le format, sans ordre balle par balle publié. Le règlement n'est pas une mesure. »
2. « sans ordre balle par balle publié » : présent dans la même phrase (cohérent avec `timestamped: false` du harnais).
3. « aucun écart reconstitué ni comblé » : présent dans « Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé. »

Vérification de fond : les 59 écarts du panneau proviennent tous du champ `Behind` publié ; la médiane affichée est exactement l'écart publié du rang 30 (`+2:09.7`), donc aucune reconstitution `totalTime − leaderTime` n'est nécessaire ici. Aucun libellé divergent par rapport à `src/ui/race/RaceStats.tsx`.

## A3 — Métriques absentes (« non publié »)

- Sur SMPU : 0 occurrence de « non publié » dans le panneau, et aucune métrique absente n'est affichée comme 0 — toutes les valeurs attendues sont non nulles et publiées (59/59 écarts, 236 séries).
- Mécanisme vérifié dans le bundle déployé : `non publié` est le repli des valeurs nulles (`pct(null)`, « Séries sans faute », « Écart médian », « 1er → 2e », « Écarts publiés », « À moins de … »), jamais `0`.
- Course sans données `#/race/BT2627SWRLCP04SMSP` (0 athlète) : le panneau n'est pas rendu du tout (`details` vide), aucun 0 de métrique de tir ou de peloton ; les « 0 athlète / 0 au tir » visibles sont des comptes réels, pas des métriques comblées.
- Autre course `#/race/PB2627SWRLCP01IMPQ` : panneau complet et cohérent, 0 occurrence de « non publié », mention « 52 × 15 s = 13 min de pénalité » conforme à `penaltyRule` (règlement, pas une mesure).

## A4 — Filtre DISCIPLINE (calendrier, vue par défaut Coupe du monde)

16 chips de discipline + « Toutes » ; 16 codes distincts réellement présents dans `public/data/season.json` (`competitionsByEvent`), 270 courses au total. Aucun chip pour `MR` (Relais mixte), absent de la saison : pas de code inventé.

| Chip affiché | Code | Compteur affiché | Compteur `season.json` | Écart |
| --- | --- | --- | --- | --- |
| Individuel (36) | IN | 36 | 36 | 0 |
| Individuel court (8) | SI | 8 | 8 | 0 |
| Mass start (31) | MS | 31 | 31 | 0 |
| Mass start 60 (16) | M6 | 16 | 16 | 0 |
| Poursuite (20) | PU | 20 | 20 | 0 |
| Poursuite sprint (finale) (12) | PF | 12 | 12 | 0 |
| Poursuite sprint (qualifications) (12) | PQ | 12 | 12 | 0 |
| Relais (28) | RL | 28 | 28 | 0 |
| Relais mixte simple (17) | SR | 17 | 17 | 0 |
| Série 1 (2) | H1 | 2 | 2 | 0 |
| Série 2 (2) | H2 | 2 | 2 | 0 |
| Série 3 (2) | H3 | 2 | 2 | 0 |
| Série 4 (2) | H4 | 2 | 2 | 0 |
| Sprint (76) | SP | 76 | 76 | 0 |
| Super sprint (finale) (4) | SF | 4 | 4 | 0 |
| Super sprint (qualifications) (2) | SQ | 2 | 2 | 0 |

Libellés : tous français et issus de la source unique `disciplineLabel` (`src/ui/format.ts` + `src/data/disciplines.json`) ; les codes `H1`–`H4` sont rendus « Série 1 » … « Série 4 » par la règle `/^H\d+$/ → Série ${id.slice(1)}`, présente dans le bundle déployé. 0 libellé divergent.

Compteur « X / Y courses » :
- Avant filtre : « 11 épreuves · 70 / 270 courses » → 11 événements de niveau 1 (`Level:1`), 70 courses de ce niveau, 270 courses publiées au total : exact.
- Après clic « Sprint (76) » : « 9 épreuves · Sprint · 18 / 270 courses » → 18 courses `SP` parmi les événements de niveau 1, réparties sur 9 épreuves, sur 270 courses publiées : exact.

Après filtre Sprint : 18 lignes `.race-list .race-row` dans `.months`, 9 cartes `.event`, 18 liens `#/race/<RaceId>`, tous avec `race-row__name = « Sprint »` et `aria-label` « Sprint, … ». Les 18 `RaceId` relevés correspondent exactement, dans l'ordre, aux 18 compétitions `DisciplineId: "SP"` des événements de niveau 1 de `season.json` : BT2627SWRLCP01SMSP, BT2627SWRLCP01SWSP, BT2627SWRLCP02SWSP, BT2627SWRLCP02SMSP, BT2627SWRLCP03SWSP, BT2627SWRLCP03SMSP, BT2627SWRLCP04SMSP, BT2627SWRLCP04SWSP, BT2627SWRLCP05SWSP, BT2627SWRLCP05SMSP, BT2627SWRLCP07SWSP, BT2627SWRLCP07SMSP, BT2627SWRLCH__SMSP, BT2627SWRLCH__SWSP, BT2627SWRLCP08SMSP, BT2627SWRLCP08SWSP, BT2627SWRLCP10SMSP, BT2627SWRLCP10SWSP. Aucune course d'une autre discipline (Individuel, Poursuite, Relais…) ne reste listée.

## A5 — Courses du site `#/site/kontiolahti`

Relevé : `details.site-roster` « Courses du site · 6 », 6 lignes, toutes « Terminée » ; événement `BT2627SWRLCP01` (Kontiolahti, Finlande).

| # | Libellé affiché | Lien | Présent dans `season.json` | `DisciplineId` / `catId` / `StartTime` |
| --- | --- | --- | --- | --- |
| 1 | Individuel, Hommes | `#/race/BT2627SWRLCP01SMIN` | oui (`competitionsByEvent`) | IN / SM / 2026-11-26T15:15:00Z |
| 2 | Individuel, Femmes | `#/race/BT2627SWRLCP01SWIN` | oui (`competitionsByEvent`) | IN / SW / 2026-11-27T15:15:00Z |
| 3 | Relais mixte simple, Mixte | `#/race/BT2627SWRLCP01MXSR` | oui (`competitionsByEvent`) | SR / MX / 2026-11-28T12:10:00Z |
| 4 | Relais, Mixte | `#/race/BT2627SWRLCP01MXRL` | oui (`competitionsByEvent`) | RL / MX / 2026-11-28T14:15:00Z |
| 5 | Sprint, Hommes | `#/race/BT2627SWRLCP01SMSP` | oui (`competitionsByEvent`) | SP / SM / 2026-11-29T12:00:00Z |
| 6 | Sprint, Femmes | `#/race/BT2627SWRLCP01SWSP` | oui (`competitionsByEvent`) | SP / SW / 2026-11-29T15:15:00Z |

Les 6 libellés sont composés de `disciplineLabel` + `categoryLabel` (Individuel, Relais mixte simple, Relais, Sprint ; Hommes/Femmes/Mixte) ; les dates affichées (« Jeudi 26 novembre à 16:15 », « Vendredi 27 novembre à 16:15 », « Samedi 28 novembre à 13:10 », « Samedi 28 novembre à 15:15 », « Dimanche 29 novembre à 13:00 », « Dimanche 29 novembre à 16:15 ») correspondent aux `StartTime` convertis en heure locale. Le lien « Dernière course » pointe aussi sur `#/race/BT2627SWRLCP01SWSP` avec le libellé brut IBU « Women's 7.5km Sprint — Kontiolahti · 7,5 km » (description officielle non traduite, pas un libellé divergent de la table de disciplines). 5 des 6 courses n'ont pas de fichier de résultats dans `season.json.races` (33 entrées) mais existent bien dans `competitionsByEvent` : les liens sont corrects.

## Verdicts et échecs

- Verdicts : A1 CONFORME (0 écart sur 20 valeurs, provenance établie) ; A2 CONFORME (3 mentions) ; A3 CONFORME (0 métrique absente affichée 0) ; A4 CONFORME (16 codes, libellés, compteurs, filtrage) ; A5 CONFORME (6 courses, 6 liens).
- Échecs : aucun.
- Fichiers créés : `rapport-P3.md`, `rapport-P3.jsonl`. Aucun fichier source modifié (lecture seule, aucune correction).
