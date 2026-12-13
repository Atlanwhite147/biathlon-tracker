# Synthèse du panel de testeurs virtuels

Généré automatiquement par `scripts/agrege_panel.py` depuis 171 étapes relevées.

## Bilan

- PASS : 157 · FAIL : 9 · BLOQUE : 5
- Gravité des anomalies : Elevee 2, Moyenne 8, Faible 3
- Classes de défaut : 6

## Par persona

| Persona | PASS | FAIL | BLOQUE |
| --- | --- | --- | --- |
| P1 | 17 | 1 | 2 |
| P2 | 19 | 0 | 1 |
| P3 | 71 | 0 | 0 |
| P4 | 8 | 2 | 2 |
| P5 | 9 | 1 | 0 |
| P6 | 17 | 1 | 0 |
| P7 | 12 | 4 | 0 |
| P8 | 4 | 0 | 0 |

## Classes de défaut (cause racine)

### Divers (7 étapes)

Gravités : Moyenne 6

- P4 · ? · FAIL · A4-apres-seek-60000 · attendu «  » · observé «  »
- P4 · ? · FAIL · A4-mention · attendu «  » · observé «  »
- P4 · ? · BLOQUE · A5 · attendu «  » · observé «  »
- P4 · ? · BLOQUE · capture · attendu «  » · observé «  »
- P5 · ? · FAIL · #/site/kontiolahti?bare=1 (forme littérale du mandat) · attendu «  » · observé «  »
- P7 · ? · FAIL ·  · attendu «  » · observé «  »

### Honnêteté des données (2 étapes)

Gravités : Faible 2

- P1 · A3-ligne-ecart-mesure · FAIL · Recherche de « écart mesuré entre deux pointages officiels » et des nœuds .tv__impact sur  · attendu « Ligne d’honnêteté visible dans le panneau de cibles du mode TV » · observé « document.querySelectorAll('.tv__impact').length=0 sur les 9 positions  »
- P2 · X1 · BLOQUE · Recherche de la mention « écart mesuré entre deux pointages officiels » (.tv__impact) sur  · attendu « Mention d'impact de série observable si des pointages R/E officiels ex » · observé « 0 .tv__impact sur les 10 crans testés (max .tv__seek = 126719), cibles »

### Accessibilité (2 étapes)

Gravités : Elevee 2

- P7 · ? · FAIL · focus clavier du champ de recherche (6e Tab depuis skip-link) · attendu «  » · observé «  »
- P7 · ? · FAIL · aria-live non envahissant · attendu «  » · observé «  »

### performance (1 étapes)

Gravités : Moyenne 1

- P1 · A1-blocage-WebGL · BLOQUE · Sondage DOM juste après le clic, puis attente de 18 s avant toute conclusion · attendu « Réponse CDP en moins de 5 s, pas de conclusion « écran vide » avant 15 » · observé « RuntimeError « Runtime.evaluate timed out after 5s » pendant l’initial »

### données (1 étapes)

Gravités : Faible 1

- P1 · A1bis-etat-live-change · BLOQUE · Rechargement de l’accueil pour rejouer la chronométrie A1→A2 · attendu « Bannière « Suivre le direct » disponible pour une seconde mesure » · observé « a.live-banner absent, .spotlight ne contient plus que « PROCHAIN DÉPAR »

### Console / exception (1 étapes)

Gravités : Moyenne 1

- P6 · A2-6 · FAIL · Vérification que la 3D est visible au premier écran · attendu « Voir la 3D sans défilement inutile » · observé « FAIL : .scene à y=1141,5 px (h=240 px) en TV, canvas 300x150 à y=1189  »


Backlog : 0 nouvel(s) item(s) ajouté(s), 15 au total.

## Correctifs de cette passe (classes Élevée et Moyenne à faible risque)

Cinq classes corrigées après agrégation, vérifiées en local puis déployées :

| Item | Classe | Correctif | Vérifié |
| --- | --- | --- | --- |
| B14 | Accessibilité | `aria-live="polite"` retiré de l'horloge simulée (38 mutations / 3 s mesurées avant) | `getAttribute('aria-live')` = aucun ; horloge toujours lisible à la demande |
| B13 | Accessibilité | `.input:focus-visible` outline 2px `var(--ice)` | règle CSS présente, `outline: rgb(0,212,255) solid 2px` mesuré au focus |
| B10 | Honnêteté | note « 5/5 balles publiées · 4 cibles touchées » | texte relevé sur le panneau Cibles |
| B11 | Accessibilité | croix déjà présente sur les disques manqués (`.tsim__cross` + pseudo-éléments), pips manqués carrés | 1 croix sur le disque manqué, `border-radius: 2px` sur `.pip--miss` |
| B12 | Accessibilité | `role="img"` sur les disques et title/aria-label sur « sim. » | rôles et libellé « Simulation : position interpolée entre deux pointages officiels » relevés |

Classes laissées ouvertes, par choix explicite : B15 (remonter la 3D devant le panneau TV
ré-encombrerait l'écran épuré), B16 (forme d'URL `?bare=1` après le hash), B17 (découvrabilité
des 16 disciplines sur mobile), B18 (impact de série à rejouer sur une vraie session live).

**Faux positifs documentés, non corrigés** : l'absence de croix signalée par P4/P7 venait d'une
lecture des pseudo-éléments du disque plutôt que de l'enfant `.tsim__cross` ; l'absence de
`.tv__impact` sur une course terminée sans chronologie R/E est le comportement honnête attendu ;
« Réinitialiser » qui restaure le niveau « Coupe du monde » est la valeur par défaut du calendrier.

**Limites de la passe** : 5 BLOQUE (WebGL logiciel, `window.__errs` non injecté par une persona,
états live changeant entre deux mesures, `vision_analyze` en timeout). Aucune conclusion d'écran
vide n'en a été tirée. 198 lignes brutes → 171 étapes de test après normalisation des verdicts.

