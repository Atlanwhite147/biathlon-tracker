# Ce que les fans de biathlon aiment voir

Recherche web documentée, 13 décembre 2026. Rapport complet produit par quatre sous-agents
(recherche fans, recherche UX second écran, audit du code, conception du panel de testeurs).
Les constats ci-dessous séparent les **faits sourcés** des **déductions** pour le produit.

## Hiérarchie des attentes (faits)

1. **Le tir en direct est le cœur du suspense.** L'IBU décrit « Tens of thousands of fans follow
   every shooting in silence », « Targets turn black or white. Misses are instantly punished. Time
   gaps shift in real time », « everything can change in the space of one single shot », et revendique
   6,2 M de spectateurs par semaine de Coupe du monde, 45 M pour les Mondiaux 2025. Le whitepaper
   « Engaging Gen Z » (1 500 réponses + 100 participants de focus groups, 6 marchés) mesure que
   l'excitation est la première raison de suivre le biathlon, avec « OFTEN THE RESULTS ARE COMPLETELY
   RE-SHUFFLED AT THE LAST SHOOTING OR IN THE LAST LAP ». Messaoud Benterki (L'Équipe) :
   « Sur un tir, il y a un suspense de dingue ».
2. **Classement en direct, écarts et temps intermédiaires sont le standard de lisibilité.**
   L'IBU cite « Modern broadcasts enhance this with data, split times, on-screen graphics » ;
   Wikipedia précise que les temps intermédiaires sont pris à plusieurs points de la piste et à
   chaque séance de tir ; Biathlon.LIVE annonce « ranks, shooting, penalty loops and time gaps update
   live » ; Flashscore affiche une colonne « Shooting ».
3. **Les fans avancés veulent une vraie granularité** : Course Time / Range Time / Shooting Time /
   Ski Time / Penalty Time (fil r/biathlon épinglé comme ressource), pourcentage de réussite, temps
   de tir, vitesse de ski (realbiathlon.com publie ces statistiques et une analyse « Shooting Speed
   vs Accuracy » sur 172 765 balles). Un fan reproche explicitement à une commentatrice de
   « Makes up shooting percentages » : la fiabilité de la statistique est une attente.
4. **Comparer deux athlètes et suivre une progression** est une demande récurrente :
   realbiathlon.com (« Directly compare race results of two athletes in a single chart »),
   Biathlon.LIVE (« head-to-head results across the whole season »), outils CLI de remontada,
   lectrice française demandant « qui est encore capable d'être sur le podium à la fin de la saison ».
   « Accroître ma connaissance du sport » est la 5e motivation du whitepaper Gen Z.
5. **Les pénalités doivent être quantifiées** : 150 m de boucle par cible manquée (sprint, poursuite,
   mass start, relais), 1 minute par manquée à l'individuel, 3 balles de rechange en relais,
   75 m en relais mixte simple. Velocitra/RealBiathlon chiffrent « penaltyAreaTime » : ~7 s sans
   tour, « about 25 to 30 s more per loop ».
6. **Les incrustations TV sont un sujet de réclamation précis** (fil à 108 points) :
   « Showing all 30 sets of targets at once is a mess! », « Bib numbers would be an improvement »,
   souhait de « rester plus longtemps au pas de tir ». L'IBU a déployé des caméras IA de pas de tir
   permettant à L'Équipe de montrer tous les Français quel que soit leur rang final.
7. **Histoires, rivalités et incarnation pèsent autant que la donnée froide** :
   « SUPPORTING MY COUNTRY » au 2e rang et « SEEING MY FAVOURITE ATHLETES IN ACTION » au 3e rang
   des motivations ; 80 % des fans suivent hommes et femmes ; le succès français est attribué à
   Fourcade, Fillon Maillet et à l'équipe de France féminine.
8. **Les formats structurent l'attente** : 9 formats IBU, « Les courses à confrontation créent une
   excitation et une dramaturgie différentes, plus fortes. […] Les relais fonctionnent très, très
   bien ».
9. **Public français massif** : 1 M de téléspectateurs en moyenne par course sur L'Équipe en
   2025-26, record 1,7 M pour la mass start féminine de Nové Město, 1,9 M pour celle des Mondiaux
   2025, 1,1 M de moyenne au Grand-Bornand 2025 ; « 9 de nos dix meilleures audiences sur l'année ».
   Public familial, attaché aux Bleus ; « Si un Français joue la gagne sur le dernier tir […] ça se
   voit automatiquement sur l'audience ».
10. **Second écran et personnalisation sont mesurés** : enquête IBU 2021 (13 000 réponses,
    83 pays) « A biathlon app and a personalisation of your biathlon experience remain in high
    demand » ; appli officielle 370 000 utilisateurs actifs, Red Dot 2022, datacenter « tracking
    every shot ». Les fans réclament des exports exploitables plutôt que des PDF, et bricolent
    (CLI, fantasy « Biathleague ») quand les données manquent.
11. **Limites des sources officielles, documentées par les fans** : rapports d'analyse en PDF seul,
    top 20 difficile à dépasser, temps parfois absents, datacenter derrière login sur mobile.

## Ce que ça implique pour l'app (déductions)

- Les **pointages intermédiaires de la session siwidata** correspondent exactement à ce que la TV et
  les stades montraient déjà : ce n'est pas un gadget, c'est le standard de lisibilité.
- Un **panneau de cinq cibles lisible, le dossard, l'ordre réel des balles quand la donnée existe**
  et l'indication de fraîcheur priment sur l'effet visuel.
- Un suivi **en français, centré sur les Bleus**, cible le cœur du public ; le mode TV par nation
  est donc la bonne brique.
- **Ne jamais inventer** : distinguer « flux en attente de publication » et « flux cassé », annoncer
  toute valeur reconstituée/interpolée, ne jamais présenter une série non publiée comme un sans-faute.
- Un site statique qui expose des **exports et des vues partageables** répond à une frustration
  documentée.

## Second écran : faits UX sourcés

- IBM 2025 (20 864 fans, 12 pays) : 73 % utilisent une appli dédiée, 40 % pour l'information
  centralisée, 35 % pour les mises à jour en direct quand ils ne peuvent pas regarder ; 77 % font
  une activité supplémentaire en regardant depuis chez eux. IBM 2026 : les stats live sont la
  fonctionnalité qui croît le plus (30 %), 44 % privilégient l'exactitude contre 23 % la rapidité.
- Sezen, ACM IMX 2023 (28 participants) : le **tap bat le swipe** en phase de jeu ; 11/14 atteignent
  les stats en 6 s ou moins avec le tap contre 2/14 avec le swipe.
- Smashing Magazine 2025, Material Design, ArcGIS, Microsoft, Fuselab : hiérarchie à trois niveaux,
  ~5 blocs saillants maximum, indicateur de fraîcheur, deltas de rang, micro-animations de 200 à
  400 ms, réordonnancement < 300 ms, divulgation progressive, couleur jamais seule, contraste 3:1,
  respect de `prefers-reduced-motion` et des régions ARIA live.
- Flashscore/Sofascore : ordre « score, heure, statut » > événements clés > statistiques >
  contexte, et **stabilité visuelle** : les mises à jour qui déplacent les éléments dégradent l'usage.
- 2Coders 2026 : le **mode « pas de spoiler »** est un vrai besoin et reste mal servi (test de
  F1, MotoGP, MLB, Coupe du monde 2026).
- MDN / web.dev / Chrome : le **push en arrière-plan exige un serveur** (service worker, VAPID).
  Une app statique ne peut offrir que des alertes locales pendant la session.
- `fouteox/biathlon-app` (open source français) : « Mis à jour à 13:42 », fondu du classement quand
  trop de lignes bougent, annonce « ce qui a changé », distinction points chronométrés / estimés
  avec la marge annoncée, rejeu chapitré ×1/×2/×5/×10.

## Sources principales

IBU : biathlonworld.com (« why we love it / fan TV favourite », « inside IBU / marketing »,
« competition formats », « biathlon fan survey results », whitepaper « Engaging Gen Z »),
newsroom.ibm.com (2025, 2026), realbiathlon.com, velocitra.com/docs/biathlon/concepts/shooting,
biathlon.live/en/app, en.wikipedia.org/wiki/Biathlon, reddit.com/r/biathlon (via l'archive publique
PullPush, reddit bloquant les extracteurs), sportmag.fr, lemonde.fr, satellifacts.com,
netstorage.lequipe.fr, biathlon-legrandbornand.com, olympics.com, sportbusiness.com,
smashingmagazine.com, m2.material.io, developer.mozilla.org, web.dev, github.com/fouteox/biathlon-app,
2coders.com, eprints.lancs.ac.uk (Sezen).

Les URL exactes et les notes méthodologiques sont conservées dans les rapports de sous-agents de la
session du 13 décembre 2026. Chiffres d'audience et citations repris des éditeurs/IBU, non
revérifiés auprès de Médiamétrie.
