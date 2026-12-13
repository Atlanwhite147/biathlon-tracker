# Panel P7 — Marc A. (malvoyant, lecteur d'écran, clavier seul, zoom 200 %, contraste élevé, prefers-reduced-motion)

- Date du test : 13/12/2026. Site en ligne : https://atlanwhite147.github.io/biathlon-tracker/ (bundle `index-uiQIAoDR.js` vérifié dans `[...document.scripts]`).
- Méthode : session navigateur unique `panel-p7`. `cdp('Emulation.setDeviceMetricsOverride', width=640, height=360, deviceScaleFactor=1, mobile=False)` (zoom 200 % simulé de 1280x720) dans **le même appel** que `new_tab` + `sleep(6)` ; l'override doit être appliqué **après** `new_tab` (appliqué avant, il est perdu : `innerWidth` retombait à 1490). `Emulation.setEmulatedMedia` avec `prefers-reduced-motion=reduce` et `prefers-contrast=more`, tous deux `matchMedia(...)=true`.
- AX tree : `cdp('Accessibility.getFullAXTree')` filtré en Python sur rôle + nom ; clavier simulé par `Input.dispatchKeyEvent` (`keyDown`/`keyUp`, `Page.bringToFront` au préalable). Bascule SSR non nécessaire : le DOM répondait.
- Lecture seule : aucune correction appliquée au site ou au code. Aucun chiffre inventé : toutes les valeurs ci-dessous sont des mesures DOM/AX/CSS.

## A1 — « Aller au contenu » puis parcours Tab

- Lien d'évitement : `<button type="button" class="skip-link">Aller au contenu</button>`. Hors focus `top: -72px` ; CSS `.skip-link:focus, .skip-link:focus-visible { outline-color: rgb(255,255,255); top: 12px; }` → au premier Tab, rect `x:12 y:12 w:155.73 h:41.59`, `outline: rgb(255,255,255) solid 2px`, `:focus-visible=true`. **PASS**.
- `Entrée` sur le skip-link → focus sur `<main id="contenu" class="app-main" tabindex="-1">`, `scrollY` 0 → 57, `location.hash` inchangé (`''`), focus conservé hors de l'en-tête ; `.app-main { outline: none }` (cible programmatique, non interactive). **PASS**.
- Ordre de focus calendrier après le skip : `live-banner` → `Voir la course` → `searchbox "Rechercher une ville ou un pays"` → chips `Tous`, `Coupe du monde`, `IBU Cup`, `Juniors`, `Autres`, `Toutes`, `Hommes`, `Femmes`, `Mixte`, `Toutes`… Règle globale `:where(a, button, input, summary, [tabindex]):focus-visible { outline: 2px solid var(--ice); outline-offset: 2px }` → mesuré `rgb(0,212,255) solid 2px` sur liens, boutons, `summary` ; `brand` et `event__head` `rgb(233,239,248) solid 3px`.
- **Échec focus visible** : le champ de recherche (`input.input`, `searchbox "Rechercher une ville ou un pays"`, nom via `<label>`) atteint au 6e Tab depuis le skip a `outline: rgb(233,239,248) none 3px` (style `none`), `box-shadow: rgba(0,0,0,0) 0px 0px 0px 0px`, bordure inchangée `rgba(255,255,255,0.16)`, `:focus-visible=true`. Aucun indicateur visible au clavier (`.input:focus { outline:none; box-shadow: rgba(0,212,255,0.12) 0 0 0 3px }` existe en CSS mais le style calculé au focus clavier est transparent).
- **0 piège dans le canvas** : en Mode TV, 45 Tab consécutifs (1 cycle complet de 28 arrêts + 17 arrêts du 2e), `CANVAS` focus = 0. Canvas : `<canvas data-engine="three.js r187" width="576" height="320" style="display:block;width:576.812px;height:320px;touch-action:auto">`, ni `tabindex` ni `role` ; la scène est nommée par une région AX (`Vue 3D, Le Grand-Bornand, cadrage vue d'ensemble` en vue Résultats, `Simulation TV` en vue TV). Ordre TV observé : skip → brand → `Calendrier` → `Direct` → `Calendrier` (backlink) → `Copier le lien` → `Fiche du site` → `DL.race-meta` (conteneur défilant focusable) → `Résultats` → `Replay` → `Mode TV` → `Vue d'ensemble` → `Pas de tir` → `Piste` → `Plein écran` → `Mettre en pause` → `×1` → curseur → `Direct` → `Nation suivie` → 5 lignes `tv__hit` → `Classement complet` → `Statistiques de la course` → retour au skip-link. **PASS**.

## A2 — AX tree (rôle + noms réels)

| Élément | Rôle AX | Nom AX réel | Propriétés mesurées |
| --- | --- | --- | --- |
| `<select aria-label="Nation suivie">` | `combobox` | `Nation suivie` | `hasPopup=menu`, `expanded=false`, 14 `option` (`AUT · 2` … `USA · 1`), `FRA · 5` selected ; `<label class="tv__nation-select">` visible `Suivre` |
| Bouton `.tv__play` | `button` | `Mettre en pause` | texte visible `Pause` |
| Bouton `.tv__speed` | `button` | `×1` | `title="Vitesse de simulation"` |
| Curseur `.tv__seek` | `slider` | `Avancer dans la simulation` | `valuemin=0`, `valuemax=120282`, `valuetext=19315` (valeur au moment de la mesure), `orientation=horizontal`, `settable=true` |
| Bouton `.tv__jump` | `button` | `Direct` | ligne de commandes `.tv__controls`, `title="Tours de ski ×30, pas de tir ×4 · 120 s de simulation"` |
| 5 disques `.tsim__disc` | `generic` (5 nœuds, non focusables) | `Balle 1 touchée` … `Balle 5 touchée` ; états mesurés aussi `Balle 1 non publiée` … et `Balle 5 manquée` | conteneur `.tsim__discs` `generic` nommé `Tir 4 · debout, 4 cibles touchées` (également `Tir 1 · couché, 5 cibles touchées`, `Tir 2 · couché, 0 cibles touchées`) ; note visible `.tv__targets-note` `5/5 balles · 4 cibles touchées` |
| `<details>` n°1 | `DisclosureTriangle` | `Classement complet ▾` | `expanded=false` |
| `<details>` n°2 | `DisclosureTriangle` | `Statistiques de la course ▾` (puis `Statistiques de la course ▴`) | `expanded=false` → `true` |

Compléments : en vue Résultats, les `<details>` sont `Statistiques de la course` et `Tirs détaillés`, et l'AX tree contient `table | "Classement final de la course, 30 athlètes classés"`, `region | "Chronométrage"`, `region | "Cibles du leader"`, `group | "Mode d'affichage de la course"`, `group | "Cadrage de la caméra"`. Champ de recherche : `searchbox | "Rechercher une ville ou un pays"`.
- **0 interactif sans nom accessible** : TV = 42 nœuds `focusable` dans l'AX tree, 1 sans nom (`main`, `tabindex=-1`, cible du skip-link, non interactif) ; calendrier = 122 `focusable`, 1 sans nom (le même `main`). Tous les boutons/liens/champs/résumés ont un nom. **PASS**.

## A3 — « touchée / manquée » et « sim. »

- Pips du classement/du TV : `<span class="pips pips--sm" role="img" aria-label="1 cible manquée">` (ou `"5 cibles touchées"`) → nœuds AX `image | "1 cible manquée"` / `"5 cibles touchées"` ; cellules de tableau AX portent déjà `5 cibles touchées 0 cible manquée …`. `.pip--hit` fond `rgb(61,220,151)`, `.pip--miss` fond `rgb(255,81,99)`, `aria-hidden="true"` sur chaque pip.
- État manqué mesuré sur les 5 disques (nation ITA, curseur `107839`) : conteneur `aria-label="Tir 4 · debout, 4 cibles touchées"`, disque 5 `aria-label="Balle 5 manquée"`, classe `tsim__disc--miss`, `background: radial-gradient(... rgb(64,49,47) … rgb(5,3,3) …)`, `box-shadow: rgba(255,120,96,0.85) 0 0 0 2px inset, …`, note `5/5 balles · 4 cibles touchées`.
- **Pas de croix** : `getComputedStyle(e,'::after').content` et `::before` = `none` sur `.pip--miss` comme sur `.tsim__disc--miss`, `innerText` vide, et la recherche de règles CSS `content:` correspondant à `disc|pip|miss|hit|×|✕|✖` renvoie `[]`. La distinction **visuelle** entre touchée et manquée reste portée par la seule couleur (vert/rouge), même si l'information textuelle, elle, est bien présente (`aria-label`, note, cellules). **Croix absente = échec du sous-critère « aria-label + croix »** ; « 0 info uniquement colorée » est **PASS côté lecteur d'écran**, réserve côté forme visuelle.
- « sim. » : 5 `<span class="tv__est">sim.</span>`, AX `StaticText | "sim."`, sans `title`, `aria-label` ni `<abbr>`. Équivalents textuels réellement présents : `Position reconstituée` (AX `StaticText`, à côté de chaque `sim.`), `p.tv__note` = `Reconstitution · ski ×30, tirs ×4 · positions estimées entre les tirs, pas mesurées.`, `title` de `.tv__controls` = `Tours de ski ×30, pas de tir ×4 · 120 s de simulation`, `p.stats__honnetete` = `Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé.`. **PASS** (l'abréviation elle-même n'est pas développée, mais le contexte explicite existe).

## A4 — Zoom 200 %, contraste, perte d'information

- `innerWidth=640`, `innerHeight=360`, `dpr=1` ; calendrier `docClientW=630`, **`docScrollW=630`** (`scrollWidth <= clientWidth`, écart 0), `docScrollH=7124` ; Mode TV `docClientW=630`, **`docScrollW=630`**, `docScrollH=1511`. `body { overflow-x: hidden }`. **Aucun scroll horizontal de page à 200 %**.
- Régions à défilement interne (mesurées) : `.filters__chips` DISCIPLINE `clientW=483 / scrollW=2142 / overflow-x:auto` (17 chips) ; focaliser la dernière (`Super sprint (qualifications) (2)`) porte `scrollLeft` 0 → 1659, rect `388…590` dans les 630 px, `outline: rgb(0,212,255) solid 2px` → l'info reste atteignable au clavier, mais seulement en tabulant. `.race-meta` `clientW=577 / scrollW=855 / overflow-x:auto`, dernier item `CHARGÉ LE Dimanche 13 décembre 2026 · 13:11:36 FINAL` initialement hors champ (`left 622 / right 881`) ; le `<dl>` est un scroller focusable clavier (9e Tab, `outline: rgb(233,239,248) auto 3px`), `ArrowRight` en `keyDown` fait `scrollLeft` 0 → 160, en `rawKeyDown` → 200, maximum 278 → item alors visible `left 344 / right 603`. Pas de perte d'information définitive, mais aucun libellé/indice sur ces deux régions défilantes.
- Contraste (ratio WCAG calculé depuis `getComputedStyle` et fond effectif `rgb(5,8,15)`, avec `prefers-contrast=more` actif) : `.stats__item dt` `rgb(167,182,202)` **9.72** à 10,88 px ; `.stats__note` `rgb(116,134,156)` **5.37** à 9,6 px ; `.stats__title` `rgb(0,212,255)` **11.32** à 12,16 px ; `.tv__bar-label` / `.tv__count` **5.37** à 10,88 px ; `.tv__targets-title` **11.32** à 11,52 px ; `.tv__targets-note` **5.37** à 9,92 px ; `.filters__label` (`NIVEAU`, `CATÉGORIE`, `STATUT`, `DISCIPLINE`) **5.37** à 9,6 px ; `.eyebrow` **11.32**, `.spotlight__label` **8**, `.status` **5.37**. Tous ≥ 4.5:1. **PASS**.
- `prefers-reduced-motion: reduce` respecté : règle `@media (prefers-reduced-motion: reduce) { .tsim__disc--hit, .tsim__disc--miss { animation: … none } }`, animation calculée `auto ease 0s 1 normal none running none`.
- **aria-live envahissant (échec)** : `[aria-live]` = `share__status` (`polite`, vide), `scene__caption` (`polite`, `Survolez ou touchez une ligne du classement`), `tv__status` (`polite`, chrono), et en vue Résultats `tsim` (`polite`, long bloc de texte de simulation). `p.tv__status aria-live="polite"` sans `aria-atomic` : **38 mutations en 3 s** pendant la simulation (échantillon `00:07`, `00:09`, `00:11`, `00:14`, `00:16`, `00:19`, `00:21`, `00:23`, `00:26`, `00:28`, `00:31`, `00:33` ; fin `01:35`), soit ~12,7 annonces/s ; autres relevés `17:09` → `18:14` → `18:24` en ~4,4 s ; 0 mutation en 3 s une fois la simulation terminée (`37:48`). **FAIL** du critère « aria-live non envahissant ».

## A5 — Déplier / replier « Statistiques de la course » au clavier

- `summary` focalisé : `details.open=false`, attribut `open=null`, AX `DisclosureTriangle | "Statistiques de la course ▾"`, `expanded=false`, `scrollY=878`.
- `Entrée` → `open=true`, attribut `open=""`, AX `expanded=true` et nom `Statistiques de la course ▴`, `scrollY=1248`, focus conservé sur le `summary`.
- `Espace` → `open=false`, attribut `open=null`, `scrollY=878` (repli) ; second `Entrée` → `open=true` à nouveau. `Classement complet ▾` reste `expanded=false`. **PASS**.
- Contenu déplié (12 paires `dt`/`dd` relevées) : `Taux de réussite 86.0 % / 516 / 600 balles publiées`, `Couché 90.7 % / 300 balles`, `Debout 81.3 % / 300 balles`, `Séries sans faute 60 / 120`, `Manqués par série 0.70`, `Pénalité (règlement) 84 tours de 150 m`, `Écarts publiés 30 sur 30 classés`, `Écart médian +1:12.2`, `1er → 2e +10.7`, `À moins de 10 s 1`, `À moins de 30 s 3`, `À moins de 60 s 10`.

## Critères

| Critère | Mesure réelle | Verdict |
| --- | --- | --- |
| 0 interactif sans nom accessible | 42 focusables TV / 122 calendrier, 1 sans nom chacun = `main#contenu` (`tabindex=-1`, non interactif) ; `combobox "Nation suivie"`, `slider "Avancer dans la simulation"`, `DisclosureTriangle "Classement complet ▾"` / `"Statistiques de la course ▾"` tous nommés | **PASS** |
| 0 info uniquement colorée | `role="img" aria-label="1 cible manquée"` / `"5 cibles touchées"`, disques `Balle 5 manquée` / `Balle N touchée`, notes `5/5 balles · 4 cibles touchées`, cellules AX textuelles, `sim.` expliqué par `Position reconstituée` + `p.tv__note` | **PASS** (réserve : aucune croix sur `.pip--miss` / `.tsim__disc--miss`, distinction visuelle uniquement colorée) |
| Pas de scroll horizontal à 200 % | `docScrollW=630 = docClientW=630` sur calendrier et TV ; 2 régions internes `2142/483` et `855/577` mais atteignables au clavier | **PASS** (réserve interne) |
| aria-live non envahissant | `tv__status` `polite` : 38 mutations / 3 s (~12,7/s), sans `aria-atomic` ; `tsim` `polite` sur un long bloc en vue Résultats | **FAIL** |
| Focus visible / 0 piège canvas | skip-link + Entrée → `main#contenu` ; 45 Tab sans focus `CANVAS` ; mais `searchbox` sans outline ni box-shadow au focus clavier | **PARTIEL** |

## Échecs / réserves (constats, sans correction)

1. **aria-live envahissant** : `p.tv__status aria-live="polite"` émet 38 mutations en 3 s pendant la simulation (chrono de `00:07` à `01:35`), sans `aria-atomic` ; un lecteur d'écran est saturé d'annonces de temps. Gravité : Élevée (persona lecteur d'écran).
2. **Focus invisible sur le champ de recherche** : `input.input` en `:focus-visible` a `outline: … none 3px`, `box-shadow` transparent et bordure inchangée ; Marc ne sait pas où il est après le 6e Tab. Gravité : Élevée.
3. **Pas de croix sur les cibles manquées** : `.pip--miss` (rouge `rgb(255,81,99)`) et `.tsim__disc--miss` n'ont ni glyphe `×`, ni pseudo-élément `content`, ni texte ; seul l'`aria-label` / la note portent l'information, la distinction visuelle reste purement colorée. Gravité : Moyenne.
4. **Régions défilantes internes non signalées** à 200 % : DISCIPLINE `2142/483` et `.race-meta` `855/577` ; l'info `CHARGÉ LE … FINAL` est hors champ jusqu'à Tab + `ArrowRight`, sans libellé ni indice de défilement sur le scroller. Gravité : Faible (atteignable au clavier).
5. **`sim.` non développé** (pas de `title`/`abbr`/`aria-label`), l'équivalent textuel dépend du voisinage (`Position reconstituée`, `p.tv__note`). Gravité : Faible.
6. Les 5 disques ont un rôle AX `generic` (et non `img`/`button`) : leurs noms `Balle N touchée/manquée` sont exposés mais sans rôle sémantique ni focus. Gravité : Faible (constat).

## Synthèse (5 lignes)

Marc atteint 100 % des infos au clavier : skip-link → `main#contenu`, 45 Tab sans piège canvas, 0 interactif sans nom AX (`combobox "Nation suivie"`, `slider "Avancer dans la simulation"`, 5 `Balle N …`, 2 `DisclosureTriangle`), Entrée/Espace sur `Statistiques de la course` conforme à `open`.
À 200 % : `scrollWidth=630=clientWidth`, contrastes 5.37 à 11.32, `prefers-reduced-motion` respecté, mais 2 régions à défilement interne non signalées.
Échecs : `tv__status` `aria-live="polite"` à 38 mutations/3 s, focus invisible du champ de recherche, aucune croix sur les cibles manquées (visuel uniquement coloré malgré les `aria-label`).
`sim.` a un équivalent textuel (`Position reconstituée`, `Reconstitution · ski ×30 …`) ; `touchée/manquée` est bien annoncé par `aria-label` et notes textuelles.
Lecture seule : aucune correction appliquée.
