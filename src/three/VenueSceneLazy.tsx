/**
 * Chargement paresseux de la scene 3D : three.js et react-three-fiber pesent
 * l'essentiel du bundle, et le calendrier doit s'afficher sans les attendre.
 * Le composant est rendu dans un <Suspense> par ses appelants.
 */
import { lazy } from 'react';

const VenueSceneLazy = lazy(() => import('./VenueScene'));

export default VenueSceneLazy;
