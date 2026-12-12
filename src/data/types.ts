/**
 * Contrat de types partage par toute l'application.
 *
 * Deux familles :
 *  - les types "bruts" qui refletent exactement l'API IBU (sportapi) ;
 *  - les types "normalises" consommes par l'UI et la scene 3D.
 *
 * Regle : aucun composant ne parle a l'API directement, tout passe par
 * src/lib/api.ts qui renvoie les types bruts ci-dessous.
 */

/* ------------------------------------------------------------------ */
/* API IBU : calendrier                                                */
/* ------------------------------------------------------------------ */

export interface IbuEvent {
  SeasonId: string;
  Trimester: string | null;
  EventId: string;
  StartDate: string;
  EndDate: string;
  FirstCompetitionDate: string | null;
  Description: string;
  EventSeriesNr: string | null;
  ShortDescription: string;
  Altitude: string | null;
  OrganizerId: string;
  Organizer: string;
  OrganizerColor: string;
  Nat: string;
  NatLong: string;
  MedalSetId: string | null;
  EventClassificationId: string;
  /** 1 = Coupe du monde, 2 = IBU Cup, 3 = Junior Cup, 4 = autres (Grand Prix, festivals), 6 = parallele */
  Level: number;
  /** decalage horaire du site en heures */
  UTCOffset: number;
  IsActual: boolean;
  IsCurrent: boolean;
  EventStatusId: number;
  EventStatus: string;
  Notes: string | null;
}

/* ------------------------------------------------------------------ */
/* API IBU : competitions d'un evenement                               */
/* ------------------------------------------------------------------ */

export type DisciplineId = 'IN' | 'SP' | 'PU' | 'MS' | 'RL' | 'SR' | 'SI' | 'MR';
export type CategoryId = 'SM' | 'SW' | 'MX' | string;

export interface IbuCompetition {
  RaceId: string;
  /** longueur en km (chaine) */
  km: string;
  catId: CategoryId;
  DisciplineId: DisciplineId;
  StatusId: number;
  StatusText: string;
  ScheduleStatus: string | null;
  ResultStatus: string | null;
  HasLiveData: boolean;
  IsLive: boolean;
  StartTime: string;
  Description: string;
  ShortDescription: string;
  Location: string;
  ResultsCredit: string | null;
  TimingCredit: string | null;
  HasAnalysis: boolean;
  StartMode: string;
  /** nombre de pas de tir (2 sprint, 4 individuel/poursuite/mass) */
  NrShootings: number;
  NrSpareRounds: number;
  HasSpareRounds: boolean;
  /** secondes de penalite par cible manquee (60 en individuel) */
  PenaltySeconds: number;
  NrLegs: number;
  /** une lettre par pas de tir : P = couche, S = debout (ex "PPSS") */
  ShootingPositions: string;
  LocalUTCOffset: number;
  RSC: string;
  GenderOrder: number | null;
  PointsValid: boolean;
}

/* ------------------------------------------------------------------ */
/* API IBU : resultats / liste de depart                               */
/* ------------------------------------------------------------------ */

export interface IbuResultRow {
  StartOrder: number | null;
  ResultOrder: number | null;
  IRM: string | null;
  IBUId: string;
  IsTeam: boolean;
  Name: string;
  ShortName: string;
  FamilyName: string | null;
  GivenName: string | null;
  Nat: string;
  Bib: string;
  Leg: number | null;
  Rank: string | null;
  /** cumul des tirs par pas de tir, ex "0+1+2" ; null tant qu'aucun tir */
  Shootings: string | null;
  ShootingTotal: string | null;
  RunTime: string | null;
  TotalTime: string | null;
  WC: string | null;
  NC: string | null;
  NOC: string | null;
  StartTime: string | null;
  StartInfo: string | null;
  StartRow: number;
  StartLane: number;
  BibColor: string | null;
  /** ecart en secondes sur le leader, ex "12.3" */
  Behind: string | null;
  StartGroup: string | null;
  TeamId: string | null;
  PursuitStartDistance: number;
  Result: string | null;
  LegRank: number | null;
  TeamRankAfterLeg: number | null;
  StartConfirmed: boolean | null;
  ParaSportClass: string | null;
  ParaPercentage: string | null;
  ParaDeltaTime: string | null;
  ParaGuideName: string | null;
  ParaRealTime: string | null;
  RankingPoints: string | null;
  PictureUri: string | null;
}

export interface IbuRacePayload {
  RaceId: string;
  IsStartList: boolean;
  IsResult: boolean;
  Competition: IbuCompetition;
  SportEvt: IbuEvent;
  Results: IbuResultRow[];
}

/** une session du service live (une course en cours de traitement) */
export interface IbuLiveSession {
  SessionId: string;
  Guid: string;
  Domain: string;
  IsActive: boolean;
  IsLive: boolean;
  IsInitialized: boolean;
  Description: string;
  RemotedSessionLiveTimeSec: number;
  IsRemoted: boolean;
  /** "BTH:BT2627SWRLCP03SWSP" */
  MetaInfo: string;
  IsReplicatedFrom: string;
  StartTime: string;
}

/* ------------------------------------------------------------------ */
/* Modele normalise (UI + 3D)                                          */
/* ------------------------------------------------------------------ */

export type RaceState = 'upcoming' | 'live' | 'finished';

export interface AthleteShooting {
  /** index du pas de tir (0 = premier) */
  stage: number;
  prone: boolean;
  /** une entree par balle tiree : true = cible touchee */
  shots: boolean[];
  /** horodatages reels (ms) fournis par la session live siwidata, si disponibles */
  recordedAt?: number[];
}

/** Un passage de relais (relais uniquement). */
export interface AthleteLeg {
  /** numero du passage, 1 a 4 */
  leg: number;
  name: string;
  nat: string;
  /** temps cumule a la sortie de ce passage, en secondes */
  time: number | null;
  shooting: AthleteShooting[];
}

export interface AthleteState {
  ibuId: string;
  name: string;
  shortName: string;
  familyName: string;
  nat: string;
  bib: number | null;
  rank: number | null;
  /** temps total en secondes, null si pas encore parti ou pas de temps */
  totalTime: number | null;
  /** ecart sur le leader en secondes (0 pour le leader) */
  behind: number | null;
  /** tirs deja effectues, dans l'ordre */
  shooting: AthleteShooting[];
  /** nombre total de cibles manquees */
  misses: number;
  /** penalites estimees en secondes (tours de penalite non comptes ici) */
  penaltyLaps: number;
  /** position normalisee sur la course entiere, 0 = depart, 1 = arrivee */
  progress: number;
  /**
   * Position physique sur la boucle 3D, 0 = stade, 1 = retour au stade.
   * Une course de 7,5 km se court en 3 tours d'une boucle de 2,5 km : le
   * `progress` abstrait (1/3 au premier tir) n'est pas l'endroit ou se trouve
   * l'athlete. Le moteur de replay fournit ce champ pour que la 3D place
   * l'athlete au stade a chaque passage au pas de tir.
   */
  loopT?: number | null;
  /** etat sportif deduit */
  phase: 'waiting' | 'course' | 'shooting' | 'finished';
  /** pas de tir en cours (index), null sinon */
  shootingStage: number | null;
  /** detail des passages, pour les relais */
  legs?: AthleteLeg[];
  /**
   * Secondes entre le premier depart et le sien (courses a intervalles :
   * sprint, individuel). Null quand l'heure de depart n'est pas fournie.
   */
  startOffset?: number | null;
  /** heure de depart ISO, telle que publiee par l'IBU */
  startTime?: string | null;
}

export interface RaceView {
  raceId: string;
  eventId: string;
  title: string;
  discipline: DisciplineId;
  disciplineLabel: string;
  category: 'hommes' | 'femmes' | 'mixte';
  venueId: string;
  venueName: string;
  country: string;
  startTime: string;
  state: RaceState;
  km: number;
  stages: number;
  /** P/S par pas de tir */
  shootingPattern: string;
  penaltySeconds: number;
  location: string;
}

export interface LiveRaceSnapshot {
  race: RaceView;
  athletes: AthleteState[];
  /** date ISO du dernier rafraichissement reussi */
  updatedAt: string;
  /** true si les donnees viennent du cache statique du depot */
  stale: boolean;
  /**
   * true quand l'IBU sert encore la liste de depart (`IsStartList`) : les
   * `Shootings` et les temps ne sont pas publies. Pendant une course en cours,
   * c'est le cas le plus frequent, et il ne faut pas promettre des cibles
   * balle par balle que le flux ne contient pas.
   */
  isStartList: boolean;
}

/* ------------------------------------------------------------------ */
/* Sites de competition (vue 3D)                                       */
/* ------------------------------------------------------------------ */

export interface VenuePalette {
  /** couleur de la neige */
  snow: string;
  /** sol / sous-bois */
  ground: string;
  /** silhouettes d'arbres */
  tree: string;
  /** ciel haut */
  skyTop: string;
  /** ciel bas / brume */
  skyBottom: string;
  /** couleur d'accent du site (dossards, fanions) */
  accent: string;
}

export interface VenueProfile {
  /** identifiant stable, ex "hochfilzen" */
  id: string;
  name: string;
  country: string;
  /** code CIO a 3 lettres */
  nat: string;
  lat: number;
  lon: number;
  altitude: number;
  palette: VenuePalette;
  /**
   * graine deterministe : la meme valeur produit exactement le meme relief
   * et le meme trace de piste pour un site donne.
   */
  seed: number;
  /** longueur du tour de piste en metres */
  lapLength: number;
  /** denivele total du tour en metres */
  climb: number;
  /** orientation du pas de tir en degres (0 = nord) */
  rangeBearing: number;
  /** nombre de tribunes */
  stands: number;
  /** caracteristiques visuelles : foret dense, versant, plaine... */
  terrain: 'alpine' | 'forest' | 'nordic' | 'plateau';
  /** foule estimee (0-1) pilote la densite des spectateurs */
  crowd: number;
}

/** geometrie calculee pour un site, consommee par la scene 3D */
export interface VenueGeometry {
  profile: VenueProfile;
  /** trace du tour, en metres, plan XZ (y = hauteur) */
  track: Array<[number, number, number]>;
  /** position du stade (pas de tir + tribunes) */
  stadium: { x: number; z: number; rangeBearing: number };
  /** lignes du pas de tir (autant que de pas de tir) */
  shootingLines: Array<{ stage: number; x: number; z: number; facing: number }>;
  /** volume des tribunes */
  grandstands: Array<{ x: number; z: number; width: number; depth: number; height: number; rotation: number }>;
  /** hauteur du terrain par echantillon (grille 64x64) */
  heightfield: { size: number; samples: number; heights: number[] };
  /**
   * Geometrie reelle du site (relief SRTM/Copernicus, pistes et batiments
   * OpenStreetMap). Absente quand le site n'a pas de donnees : la scene
   * retombe alors sur la generation procedurale.
   */
  real?: {
    buildings: Array<{ points: Array<[number, number]>; height: number }>;
    tracks: Array<{ kind: string; points: Array<[number, number]> }>;
    elevationMin: number;
    elevationMax: number;
  } | null;
}
