/** Racine de l'application : coquille, navigation et selection d'ecran. */
import { useEffect } from 'react';
import { useSeason } from './lib/useSeason';
import { HashLink, useHashRoute } from './ui/router';
import { useDocumentTitle, useNow } from './ui/hooks';
import { liveRaces } from './ui/season';
import { SiteHeader } from './ui/components/SiteHeader';
import { EmptyState } from './ui/components/common';
import { CalendarScreen } from './ui/calendar/CalendarScreen';
import { RaceScreen } from './ui/race/RaceScreen';
import { SiteScreen } from './ui/site/SiteScreen';

function NotFound({ path }: { path: string }) {
  return (
    <div className="notfound">
      <EmptyState title="Cette adresse ne correspond à aucune page.">
        <p>
          Le lien est peut-être incomplet ou obsolète. Adresse demandée :{' '}
          <code className="code">#{path}</code>
        </p>
        <HashLink to="/" className="button button--primary">
          Ouvrir le calendrier
        </HashLink>
      </EmptyState>
    </div>
  );
}

export default function App() {
  const route = useHashRoute();
  const season = useSeason();
  const now = useNow(30_000);
  const live = liveRaces(season, now)[0] ?? null;

  const routeKey =
    route.kind === 'calendar'
      ? 'calendar'
      : route.kind === 'race'
        ? `race:${route.raceId}`
        : route.kind === 'site'
          ? `site:${route.venueId}`
          : 'unknown';

  useDocumentTitle(
    route.kind === 'calendar'
      ? 'Calendrier IBU · Biathlon Tracker'
      : route.kind === 'unknown'
        ? 'Page introuvable · Biathlon Tracker'
        : '',
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [routeKey]);

  const focusMain = () => {
    const main = document.getElementById('contenu');
    if (!main) return;
    main.focus();
    main.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="app">
      <button type="button" className="skip-link" onClick={focusMain}>
        Aller au contenu
      </button>

      <SiteHeader route={route} liveRaceId={live?.competition.RaceId ?? null} />

      <main id="contenu" className="app-main" tabIndex={-1}>
        {route.kind === 'calendar' ? <CalendarScreen season={season} /> : null}
        {route.kind === 'race' ? <RaceScreen key={route.raceId} raceId={route.raceId} /> : null}
        {route.kind === 'site' ? <SiteScreen venueId={route.venueId} season={season} /> : null}
        {route.kind === 'unknown' ? <NotFound path={route.path} /> : null}
      </main>

      <footer className="footer">
        <p>
          <span className="footer__brand">Biathlon Tracker</span> — calendrier et chronométrage
          IBU, tirs en direct et sites en 3D.
        </p>
        <p className="footer__note">
          Données de course : IBU. Relief : SRTM/Copernicus. Pistes et bâtiments :
          © OpenStreetMap contributors (ODbL). Orthophotos : IGN BD ORTHO (Licence
          Ouverte 2.0) pour la France, Esri, Maxar et Earthstar Geographics ailleurs.
          Heures affichées en heure locale du navigateur.
        </p>
      </footer>
    </div>
  );
}
