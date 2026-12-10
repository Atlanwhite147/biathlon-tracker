# Biathlon Tracker

Suivi du biathlon en direct : tout le calendrier IBU de la saison (Coupe du monde,
IBU Cup, Coupe junior, championnats, Jeux et festivals), les résultats, les tirs
pas de tir par pas de tir, et une vue 3D de chacun des 25 sites, bâtie sur le relief
saison 2026-2027.

Application **100 % statique** (Vite + React + TypeScript), hébergée sur GitHub
Pages. Aucun serveur applicatif : les données viennent d'un proxy public et d'un
repli figé dans le dépôt.

- Site : <https://atlanwhite147.github.io/biathlon-tracker/>
- API intermédiaire : <https://biathlon-proxy.bounette14701.workers.dev>

## Ce que fait le projet

- **Calendrier complet** de la saison IBU 2026-2027 (SeasonId `2627`) : 31
  événements, 25 sites, de Munich en octobre à Oslo-Holmenkollen en mars.
- **Résultats et classements** d'une course : temps, écarts, points de Coupe du
  monde, rangs de départ.
- **Tirs en direct** : chaque pas de tir (coucher / debout) avec le détail des
  cibles touchées.
- **Vue 3D réaliste** de chaque site : relief réel (SRTM/Copernicus, grille
  128×128 sur 2,6 km), réseau de pistes de ski de fond et bâtiments issus
  d'OpenStreetMap, pas de tir posé sur le tracé, tribunes et foule. Chaque site
  a sa géographie propre ; la scène ne retombe sur un modèle procédural que si
  le site n'a aucune piste cartographiée (Brasov, par exemple).
- **Repli statique** : si l'API est indisponible ou trop lente, l'application lit
  `public/data/season.json` et les derniers snapshots de course.

## D'où viennent les données

Les données proviennent de l'**API publique de l'IBU** (`sportapi`), exposée au
navigateur par un petit proxy Cloudflare Worker (`worker/worker.js`) qui ajoute
les en-têtes CORS et met les réponses en cache quelques secondes.

> Ce projet n'est **pas officiel** et n'est affilié ni à l'IBU ni à aucun
> organisateur. Les données sont fournies telles quelles, sans garantie.
> Merci de **ne pas marteler l'API** : le direct est déjà mis en cache côté
> Worker, et `scripts/snapshot.mjs` limite volontairement ses requêtes.

Endpoints utilisés par le proxy :

| Endpoint | Paramètre | Contenu |
| --- | --- | --- |
| `/api/Events` | `SeasonId` | calendrier d'une saison |
| `/api/Competitions` | `EventId` | courses d'un événement |
| `/api/Results` | `RaceId` | résultats d'une course |
| `/api/StartList` | `RaceId` | liste de départ |
| `/api/CupResults` | `CupId` | classement d'une coupe |
| `/status` | — | sessions live en cours |

## Architecture

```
.
├── index.html
├── src/
│   ├── App.tsx                  point d'entrée React
│   ├── data/
│   │   ├── types.ts             contrat de types partagé (API brute + modèle normalisé)
│   │   └── venues.ts            catalogue des 25 sites + résolution par événement
│   ├── lib/
│   │   ├── api.ts               appels au proxy (fetch + types bruts)
│   │   ├── normalize.ts         API brute -> RaceView / AthleteState
│   │   ├── useSeason.ts         chargement du calendrier (direct ou repli statique)
│   │   ├── useLive.ts           polling d'une course
│   │   └── time.ts              formatage des temps
│   ├── three/                   scène 3D (relief réel, piste, stade, bâtiments)
│   └── ui/                      écrans calendrier, course, site, composants
├── scripts/
│   ├── venues-build.mjs         génère la géométrie réelle des 25 sites
│   └── snapshot.mjs             génère le repli statique de public/data/
├── public/
│   └── data/                    snapshot commité (season.json + race-*.json)
├── worker/
│   └── worker.js                proxy Cloudflare Worker (CORS + cache)
└── .github/workflows/deploy.yml build + déploiement GitHub Pages
```

Les 31 événements du calendrier se répartissent sur 25 sites : Pokljuka reçoit
quatre rendez-vous (Coupe du monde, championnats d'Europe, IBU Cup, Mondiaux
para), Ridnaun, Brezno-Osrblie et Martell deux chacun. `venueForEvent()` résout
chaque événement vers son site, et retombe sur un profil procédural déterministe
pour tout site inconnu.

## Lancer en local

```bash
npm install
npm run dev          # http://localhost:5173/biathlon-tracker/
```

Le site interroge directement le proxy public : aucune clé ni variable
d'environnement n'est nécessaire.

### Régénérer le repli statique

```bash
npm run snapshot                                   # -> public/data (saison 2627)
node scripts/snapshot.mjs --out=/tmp/snap --force   # sortie jetable, sans cache
```

Options disponibles :

| Option | Défaut | Rôle |
| --- | --- | --- |
| `--season=2627` | `2627` | saison IBU à figer |
| `--out=public/data` | `public/data` | dossier de sortie |
| `--force` | — | ignore le cache local |
| `--concurrency=4` | `4` | requêtes simultanées vers le proxy |
| `--cache-ttl=900` | `900` | fraîcheur du cache local, en secondes |

Le script est idempotent : relancé, il réécrit les mêmes fichiers (seuls
`generatedAt` et `updatedAt` changent). Il tolère les 404 et les erreurs réseau,
puis affiche un résumé chiffré (événements, courses, fichiers, volume, requêtes).

Fichiers produits :

- `season.json` — `seasonId`, `generatedAt`, `source`, `stale`, les 31 `events`,
  `competitionsByEvent` (toutes les courses de chaque événement) et un index
  `races` (fichier, état, heure de départ, nombre d'athlètes) ;
- `race-<raceId>.json` — un `LiveRaceSnapshot` (`race`, `athletes`, `updatedAt`,
  `stale: true`) pour la **dernière course terminée** et la **prochaine course**
  de chaque événement.

Les réponses de l'API sont mises en cache dans `.cache/snapshot/<saison>/`
(ignoré par git) pour éviter de tout refaire à chaque exécution. Une course dont
la liste de départ n'est pas encore publiée produit un snapshot sans athlète
(`athletes: []`) : l'écran affiche alors la course, sans classement.

## Déploiement

Chaque `push` sur `main` déclenche `.github/workflows/deploy.yml` :

1. `npm ci`, puis `node scripts/snapshot.mjs` (tolérant à l'échec) ;
2. `npm run build` avec `VITE_BASE=/biathlon-tracker/` ;
3. publication de `dist/` via `actions/upload-pages-artifact` puis
   `actions/deploy-pages`.

Le workflow tourne aussi toutes les 3 heures (`cron: '0 */3 * * *'`) et à la
demande (`workflow_dispatch`), pour rafraîchir le snapshot sans commit.

Côté dépôt, une seule configuration à faire : **Settings → Pages → Source :
GitHub Actions**.

URL publiée : <https://atlanwhite147.github.io/biathlon-tracker/>

## Redéployer le proxy Worker

Le proxy est un Worker Cloudflare minimal (`worker/worker.js`) qui relaie l'API
IBU avec CORS et cache. En cas de changement d'endpoint ou de domaine :

```bash
cd worker
npx wrangler deploy
```

Le nom du Worker (`biathlon-proxy`) est défini dans la configuration Wrangler du
dossier `worker/` ; son URL doit rester synchronisée avec `PROXY_BASE` dans
`src/lib/api.ts` et avec la valeur par défaut de `scripts/snapshot.mjs`. Pour changer de proxy sans toucher
au code, définir `BIATHLON_PROXY` au moment du snapshot.

## Limites connues

- **Latence d'environ 10 secondes** : les données live sont interrogées par
  polling, il n'y a ni WebSocket ni push temps réel.
- **Pas de notifications** : le site ne prévient pas du départ d'une course.
- **Saison IBU de novembre à mars** : hors saison, le calendrier reste
  consultable mais il n'y a plus de course à suivre.
- **Snapshot daté** : `public/data/` est un instantané ; `stale: true` signale
  explicitement que les données ne sont pas live. Le cron de 3 h limite la
  fraîcheur à quelques heures en cas d'API coupée.
- **API non officielle** : elle peut changer de forme, renvoyer des 404 sur les
  courses futures ou être momentanément indisponible.
- **Vue 3D reconstituée** : le relief (SRTM/Copernicus, pas de 20 m environ) et
  le réseau de pistes (OpenStreetMap) sont réels, mais **la boucle de course
  exacte d'une épreuve n'est pas publiée** : elle est reconstituée en assemblant
  les pistes du site les plus proches, et l'ordre des virages n'est donc pas
  celui du jour. Les tribunes, la foule et l'orientation fine du pas de tir
  restent des choix de mise en scène. Trois sites n'ont pas de piste cartographiée
  dans OSM (Brasov notamment) et retombent sur le modèle procédural.

## Régénérer la géométrie des sites

```bash
node scripts/venues-build.mjs                 # les 25 sites (cache .cache/venues)
node scripts/venues-build.mjs --only=hochfilzen --force
node scripts/venues-build.mjs --half=1600 --grid=160   # emprise et résolution
```

Sources : tuiles d'élévation `terrarium` (SRTM/Copernicus) sur
`s3.amazonaws.com/elevation-tiles-prod`, et API OSM
`api.openstreetmap.org/api/0.6/map`. Aucune clé n'est nécessaire. Les données
OpenStreetMap sont sous licence **ODbL** : le pied de page du site crédite
« © OpenStreetMap contributors », à conserver si vous réutilisez ce travail.
