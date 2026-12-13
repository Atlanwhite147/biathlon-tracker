# Panel P8 — Léa P. (nouveau venu, lien partagé, cache vide, mobile)

- Date du test : 13/12/2026. Site en ligne : https://atlanwhite147.github.io/biathlon-tracker/ (bundle `index-uiQIAoDR.js`).
- Méthode : session navigateur unique `panel-p8`, override `Emulation.setDeviceMetricsOverride` 390x844 (`mobile=True`) dans le même appel que `new_tab` + `sleep(6)`. Sonde d'erreurs JS (`error` / `unhandledrejection`, injectée par `Page.addScriptToEvaluateOnNewDocument`) relevée après chaque étape : `[]` partout.
- Réseau coupé : `cdp('Network.enable')` puis `cdp('Network.setBlockedURLs', urls=['*biathlon-proxy*'])` + `localStorage.clear()` + rechargement ; réactivation `urls=[]`.
- Saisie de la recherche : le champ contrôlé n'a pas été alimenté par `fill_input`, la saisie a donc été faite avec le setter natif + événement `input` (valeur vérifiée : `Grand Bornand`).
- Lecture seule : aucune correction appliquée au site ou au code.

## A1 — Première visite sur l'accueil

Textes relevés (390x844, `document.body.innerText`) :

- Titre de l'onglet : `Calendrier IBU · Biathlon Tracker` ; `<h1>` : `Calendrier IBU` ; eyebrow : `SAISON 2026 – 2027`.
- Sous-titre : `Coupe du monde, IBU Cup, juniors et grands championnats — chaque course ouvre le chronométrage en direct et la vue 3D du site.`
- Indication d'heure : `Heures en heure locale` (`p.page-head__hint`, point décoratif `aria-hidden`, top 205 px). Pied de page : `Heures affichées en heure locale du navigateur.`
- Carte `EN DIRECT` (lien `#/race/BT2627SWRLCP03SWMS`) : `COUPE DU MONDE` / `Départ 12:15` / `Mass start femmes` / `Le Grand Bornand · France · 12,5 km` / `Suivre le direct`.
- `PROCHAIN DÉPART` : `Mass start hommes — Le Grand Bornand` ; `Coupe du monde · Dimanche 13 décembre à 14:45 · 15 km` ; compte à rebours `01 HEURES 35 MIN 25 SEC`, `Départ Dimanche 13 décembre à 14:45`, CTA `Voir la course` (`#/race/BT2627SWRLCP03SMMS`, top 456 px).
- Groupes de chips : `Niveau` (`aria-label="Niveau de compétition"`), `Catégorie`, `Statut`, `DISCIPLINE` (`aria-label="Discipline"`). État initial : `Niveau = Coupe du monde` (`aria-pressed="true"`), `Catégorie = Toutes`, `Statut = Toutes`, `DISCIPLINE = Toutes`. Compteur initial : `11 épreuves · 70 / 270 courses` (`p.filters__summary`, `aria-live="polite"`). 1 bouton `Réinitialiser`.
- Compréhension de DISCIPLINE : le libellé et les compteurs entre parenthèses (`Sprint (76)`, `Mass start (31)`…) sont lisibles, et le groupe est annoncé `Discipline` aux lecteurs d'écran. Mais sur 390 px la rangée défile horizontalement : 17 chips, 3 visibles (`Toutes`, `Individuel (36)`, `Individuel court (8)`), 14 hors champ, `scrollWidth 2162` / `clientWidth 333`, `overflow-x: auto`, 1 seule ligne (`top 787`), hauteur de chip 30 px, police 12,16 px ; aucun indicateur de défilement ni explication des nombres entre parenthèses. Intitulés peu parlants pour un nouveau venu : `Série 1 (2)`, `Mass start 60 (16)`, `Poursuite sprint (qualifications) (12)`. Le libellé `DISCIPLINE` est en majuscules dans le DOM alors que les autres groupes sont en casse normale (`Niveau`, `Catégorie`, `Statut`). Verdict : compréhensible sur le principe, mais découvrabilité faible sur mobile.

## A2 — Recherche « Grand Bornand » puis « Réinitialiser »

- Après saisie : valeur `Grand Bornand`, compteur `1 épreuve · 6 / 270 courses`, seule l'épreuve `7 – 13 déc. 2026 · France · Le Grand Bornand` reste affichée (`DÉCEMBRE 2026 · 1 épreuve`).
- Après clic `Réinitialiser` : valeur de recherche `""`, compteur `11 épreuves · 70 / 270 courses`, chips `Niveau = Coupe du monde`, `Catégorie = Toutes`, `Statut = Toutes`, `DISCIPLINE = Toutes`, 1 bouton `Réinitialiser` présent. Erreurs JS : `[]`.
- Réserve : au sens strict « 0 filtre restant », la chip `Coupe du monde` reste `aria-pressed="true"` (le bouton `Tous` ne l'est pas) et le compteur continue d'indiquer `70 / 270 courses` ; cliquer `Tous` donne `31 épreuves · 270 courses` et fait disparaître le bouton `Réinitialiser` (0 bouton). Le retour se fait donc à l'état initial du site, pas à « aucun filtre ».

## A3 — Chip DISCIPLINE puis les deux boutons « Réinitialiser »

- Clic `Sprint (76)` : compteur `9 épreuves · Sprint · 18 / 270 courses`, `DISCIPLINE = Sprint (76)` ; 1 seul bouton `Réinitialiser`. Après clic : `DISCIPLINE = Toutes`, compteur `11 épreuves · 70 / 270 courses`, recherche `""`.
- Clic `Série 1 (2)` : compteur `0 épreuve · Série 1 · 0 / 270 courses` ; état vide explicite `Aucune épreuve ne correspond à ces filtres.` + `Élargissez le niveau, la catégorie, la discipline ou le statut pour retrouver le calendrier.` ; **2 boutons** : `Réinitialiser` (pied des filtres) et `Réinitialiser les filtres` (carte d'état vide).
- Test des deux boutons : `Réinitialiser les filtres` puis (après avoir remis `Série 1 (2)`) `Réinitialiser` donnent chacun `DISCIPLINE = Toutes`, `Catégorie = Toutes`, `Statut = Toutes`, `Niveau = Coupe du monde`, compteur `11 épreuves · 70 / 270 courses`, recherche `""`, 1 bouton `Réinitialiser`. Erreurs JS : `[]`. Aucun écran blanc : l'état vide est accompagné d'un texte et d'une action.

## A4 — Proxy coupé + localStorage vidé + rechargement

- `localStorage` contenait 40 clés `bt:cache:v1:…` avant vidage ; vidage + blocage `*biathlon-proxy*` + rechargement.
- Bandeau détecté en **2,03 s** (sondes toutes les 0,25 s, donc < 5 s) : `<p class="calendar__stale" role="status">Calendrier de secours : le direct IBU est indisponible, les épreuves affichées proviennent du dernier relevé enregistré.</p>`.
- À l'apparition du bandeau : `white: false`, `document.body.innerText` de 6608 caractères, compteur `11 épreuves · 70 / 270 courses`, carte `EN DIRECT` et `PROCHAIN DÉPART` toujours présentes. Erreurs JS : `[]`.
- Après `urls=[]` + rechargement (6 s) : bandeau absent (`!!document.querySelector('.calendar__stale') === false`), accueil normal, compteur `11 épreuves · 70 / 270 courses`.

## A5 — `#/race/BT2627SWRLCP03SWMS` et état « Aucune donnée reçue pour cette course »

- À l'ouverture du lien (proxy actif) : page complète, pas d'état vide. Textes : `LE GRAND-BORNAND`, `Mass start femmes`, `France · Biathlon stadium « Sylvie Becaert »`, `DÉPART Dimanche 13 décembre à 12:15`, `DISTANCE 12,5 km`, `PAS DE TIR 4 · 2 couché · 2 debout`, `ENGAGÉS 30 athlètes`, `CHARGÉ LE Dimanche 13 décembre 2026 · 13:11:33`, `FINAL Course terminée`, `Classement final. Plus aucune donnée en direct n'est attendue.`, `Actualiser`, `Résultats`, `Replay`, `Mode TV`, `30 classés`, `Afficher la suite (20)`, `10 sur 30`. Aucune occurrence de `Aucune donnée reçue pour cette course`.
- Même URL avec proxy coupé + `localStorage.clear()` + rechargement : la page affiche toujours le classement final (`CHARGÉ LE … 13:06:40`, `FIGÉ Course terminée`), donc l'état visé n'a pas pu être observé sur cette course, même sans réseau.
- L'état existe dans le bundle : titre `Aucune donnée reçue pour cette course.`, explication `Cette course n'est pas encore ouverte par le service de chronométrage. Réessayez quelques minutes avant le départ.`, actions `Réessayer` (bouton) et `Retour au calendrier` (lien `#/`), plus un lien `Calendrier` en haut de page. Verdict : **explicite et orienté action** (2 actions), jamais un état vide muet.
- États voisins réellement rencontrés : `#/race/BT2627SWRLCP03SMMS` → `Avant le départ`, `Liste de départ`, `La liste de départ n'est pas encore publiée par l'IBU. Elle apparaît dès que le service de chronométrage ouvre la course, en général la veille au soir.` ; lien partagé invalide `#/race/BT2627SWRLCP99ZZZZ` → `Le flux de cette course est injoignable` / `Le proxy IBU est en erreur (HTTP 502). Le dernier pointage connu reste affiché.` / `Le serveur de résultats n'a pas répondu. Vous pouvez réessayer ou revenir au calendrier.` avec bouton `Réessayer` et lien `Calendrier`. Erreurs JS : `[]` dans tous les cas, aucun écran blanc.

## Critères

| Critère | Mesure réelle | Verdict |
| --- | --- | --- |
| ≤2 clics pour la prochaine course | 1 clic sur `Voir la course` → `#/race/BT2627SWRLCP03SMMS`, page `Mass start hommes`, `DÉPART Dimanche 13 décembre à 14:45`, `Avant le départ`, `30 au départ` | OK |
| 0 écran blanc | Accueil 6608 caractères lors du bandeau ; `white: false` ; pages de course non vides ; état vide `0 épreuve` accompagné d'un texte + action | OK |
| Bandeau de secours visible | `Calendrier de secours : …`, `role="status"`, en 2,03 s (< 5 s) | OK |
| 0 filtre restant après réinitialisation | Recherche `""`, `DISCIPLINE/Catégorie/Statut = Toutes`, compteur initial restauré ; mais `Niveau = Coupe du monde` (`aria-pressed="true"`) et `70 / 270 courses`, bouton `Réinitialiser` toujours visible | OK pour les filtres saisis, réserve sur le Niveau |
| 0 erreur JS non gérée | Sonde `error`/`unhandledrejection` = `[]` après A1, A2, A3 (dont état vide), A4 (coupure et réactivation), A5 (3 courses) | OK |

## Échecs / réserves (constats, sans correction)

1. DISCIPLINE : 17 chips sur une rangée à défilement horizontal, seulement 3 visibles sur 390 px (`scrollWidth 2162` / `clientWidth 333`), 14 masquées sans indice de défilement ni légende des compteurs ; libellés jargon (`Série 1 (2)`, `Mass start 60 (16)`, `Poursuite sprint (qualifications) (12)`) et casse `DISCIPLINE` différente des autres groupes.
2. `Réinitialiser` restaure le Niveau `Coupe du monde` et non `Tous` : une chip reste active (`aria-pressed="true"`), `70 / 270 courses`, et le bouton `Réinitialiser` reste affiché alors que Léa n'a rien filtré ; `Tous` donne `31 épreuves · 270 courses` et 0 bouton.
3. L'état `Aucune donnée reçue pour cette course.` n'est pas observable sur `#/race/BT2627SWRLCP03SWMS`, y compris proxy coupé et cache vidé : la course affiche son classement final ; le jugement sur cet état repose sur le texte du bundle (explicite, 2 actions), pas sur un rendu à l'écran.

## Synthèse (5 lignes)

Léa trouve la prochaine course en 1 clic et comprend les heures (`Heures en heure locale`, départ 14:45), sans écran blanc ni erreur JS.
Le bandeau `Calendrier de secours` apparaît en 2,03 s ; les deux boutons de réinitialisation ramènent bien à `Toutes` et à `11 épreuves · 70 / 270 courses`.
Réserves : DISCIPLINE n'expose que 3 de ses 17 chips sur 390 px, et `Réinitialiser` laisse `Coupe du monde` active.
L'état `Aucune donnée reçue pour cette course.` est explicite et propose `Réessayer` + `Retour au calendrier`, mais ne s'est pas affiché sur la course demandée.
Lecture seule : aucune correction effectuée.
