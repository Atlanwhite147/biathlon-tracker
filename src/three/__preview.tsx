import { createRoot } from 'react-dom/client';
import VenueScene from './VenueScene';
import type { AthleteState, VenueProfile } from '../data/types';

const venue: VenueProfile = {
  id: 'hochfilzen',
  name: 'Hochfilzen',
  country: 'Autriche',
  nat: 'AUT',
  lat: 47.47,
  lon: 12.62,
  altitude: 1000,
  palette: {
    snow: '#eef4fa',
    ground: '#5a6472',
    tree: '#17302a',
    skyTop: '#173a63',
    skyBottom: '#d3e3f0',
    accent: '#e2403c',
  },
  seed: 1234,
  lapLength: 2500,
  climb: 62,
  rangeBearing: 25,
  stands: 3,
  terrain: 'alpine',
  crowd: 0.85,
};

const NATS = ['NOR', 'FRA', 'GER', 'SWE', 'ITA', 'AUT', 'SUI', 'CZE', 'POL', 'UKR'];
const NAMES = ['Bo', 'Quentin', 'Johannes', 'Sebastian', 'Tommaso', 'Simon', 'Niklaus', 'Michal', 'Kamil', 'Dmytro'];

const athletes: AthleteState[] = NAMES.map((name, i) => {
  const shooting = i === 2
    ? [{ stage: 0, prone: true, shots: [true, true, false, true] }]
    : i === 3
      ? [{ stage: 0, prone: true, shots: [true, true, true, true, false] }]
      : i === 4
        ? [{ stage: 0, prone: true, shots: [false, false, true, true] }]
        : [];
  const phase: AthleteState['phase'] = i === 2 || i === 3 ? 'shooting' : i >= 8 ? 'finished' : 'course';
  return {
    ibuId: `a${i}`,
    name,
    shortName: name,
    familyName: name,
    nat: NATS[i] ?? 'FRA',
    bib: i + 1,
    rank: i + 1,
    totalTime: 1200 + i * 22,
    behind: i * 22,
    shooting,
    misses: 1,
    penaltyLaps: 0,
    progress: [0.18, 0.27, 0.447, 0.451, 0.5, 0.62, 0.78, 0.9, 0.99, 1][i] ?? 0.5,
    phase,
    shootingStage: phase === 'shooting' ? 0 : null,
  };
});

const host = document.getElementById('root') ?? document.body;
createRoot(host).render(
  <div style={{ height: '100vh', width: '100vw' }}>
    <VenueScene venue={venue} athletes={athletes} />
  </div>,
);
