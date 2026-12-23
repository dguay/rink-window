export type TournamentRound =
  | 'Preliminary'
  | 'Relegation'
  | 'Quarterfinal'
  | 'Semifinal'
  | 'Bronze Medal'
  | 'Gold Medal';

export type TournamentGroup = 'Group A' | 'Group B' | null;

export interface TeamSlot {
  code: string;
  name: string;
  isTbd: boolean;
  bracketNote?: string;
}

export interface VenueInfo {
  id: 'edmonton' | 'red-deer';
  arena: string;
  shortArena: string;
  city: string;
  province: string;
}

export interface TournamentGame {
  id: string;
  gameNumber: number;
  utcStart: string;
  durationMinutes: number;
  arenaDate: string;
  arenaTimeLabel: string;
  round: TournamentRound;
  group: TournamentGroup;
  stageLabel: string;
  away: TeamSlot;
  home: TeamSlot;
  venue: VenueInfo;
  isMedalGame?: boolean;
  isPlayoff?: boolean;
}

export const VENUES: Record<'edmonton' | 'red-deer', VenueInfo> = {
  edmonton: {
    id: 'edmonton',
    arena: 'Rogers Place',
    shortArena: 'Rogers Place',
    city: 'Edmonton',
    province: 'AB',
  },
  'red-deer': {
    id: 'red-deer',
    arena: 'Marchant Crane Centrium',
    shortArena: 'Centrium',
    city: 'Red Deer',
    province: 'AB',
  },
};

export const TEAMS: Record<string, TeamSlot> = {
  CAN: { code: 'CAN', name: 'Canada', isTbd: false },
  CZE: { code: 'CZE', name: 'Czechia', isTbd: false },
  FIN: { code: 'FIN', name: 'Finland', isTbd: false },
  GER: { code: 'GER', name: 'Germany', isTbd: false },
  LAT: { code: 'LAT', name: 'Latvia', isTbd: false },
  NOR: { code: 'NOR', name: 'Norway', isTbd: false },
  SVK: { code: 'SVK', name: 'Slovakia', isTbd: false },
  SWE: { code: 'SWE', name: 'Sweden', isTbd: false },
  SUI: { code: 'SUI', name: 'Switzerland', isTbd: false },
  USA: { code: 'USA', name: 'United States', isTbd: false },
};

export const TOURNAMENT_META = {
  name: '2027 IIHF World Junior Championship',
  shortName: '2027 World Juniors',
  hostCities: 'Edmonton and Red Deer, Alberta',
  dateSpan: 'Dec 26, 2026 to Jan 5, 2027',
  arenaTimeZone: 'America/Edmonton',
  sourceAttribution:
    'Schedule from the IIHF and Hockey Canada.',
  sourceUrl: 'https://www.iihf.com/en/events/2027/wm20',
  organizerName: 'International Ice Hockey Federation (IIHF)',
  organizerUrl: 'https://www.iihf.com/',
  hockeyCanadaUrl:
    'https://www.hockeycanada.ca/en-ca/team-canada/men/junior/2026-27/world-championship/stats/schedule',
} as const;

/**
 * All 29 verified official scheduled puck drops for the 2027 IIHF World Junior Championship
 * (December 26, 2026 to January 5, 2027 in Edmonton and Red Deer, Alberta).
 * Local arena times use America/Edmonton (permanent UTC-6 / MDT effective Nov 1, 2026),
 * stored canonically in ISO-8601 UTC.
 */
export const GAMES: readonly TournamentGame[] = [
  // Saturday, December 26, 2026 (Opening Day / Boxing Day)
  {
    id: 'g01',
    gameNumber: 1,
    utcStart: '2026-12-26T18:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-26',
    arenaTimeLabel: '12:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.CZE,
    home: TEAMS.NOR,
    venue: VENUES.edmonton,
  },
  {
    id: 'g02',
    gameNumber: 2,
    utcStart: '2026-12-26T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-26',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.SWE,
    home: TEAMS.FIN,
    venue: VENUES['red-deer'],
  },
  {
    id: 'g03',
    gameNumber: 3,
    utcStart: '2026-12-26T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-26',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.CAN,
    home: TEAMS.SUI,
    venue: VENUES.edmonton,
  },
  {
    id: 'g04',
    gameNumber: 4,
    utcStart: '2026-12-27T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-26',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.USA,
    home: TEAMS.GER,
    venue: VENUES['red-deer'],
  },

  // Sunday, December 27, 2026
  {
    id: 'g05',
    gameNumber: 5,
    utcStart: '2026-12-27T18:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-27',
    arenaTimeLabel: '12:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.LAT,
    home: TEAMS.CZE,
    venue: VENUES.edmonton,
  },
  {
    id: 'g06',
    gameNumber: 6,
    utcStart: '2026-12-27T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-27',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.SVK,
    home: TEAMS.SWE,
    venue: VENUES['red-deer'],
  },
  {
    id: 'g07',
    gameNumber: 7,
    utcStart: '2026-12-27T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-27',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.SUI,
    home: TEAMS.NOR,
    venue: VENUES.edmonton,
  },
  {
    id: 'g08',
    gameNumber: 8,
    utcStart: '2026-12-28T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-27',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.GER,
    home: TEAMS.FIN,
    venue: VENUES['red-deer'],
  },

  // Monday, December 28, 2026
  {
    id: 'g09',
    gameNumber: 9,
    utcStart: '2026-12-28T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-28',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.SVK,
    home: TEAMS.USA,
    venue: VENUES['red-deer'],
  },
  {
    id: 'g10',
    gameNumber: 10,
    utcStart: '2026-12-28T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-28',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.CAN,
    home: TEAMS.LAT,
    venue: VENUES.edmonton,
  },

  // Tuesday, December 29, 2026
  {
    id: 'g11',
    gameNumber: 11,
    utcStart: '2026-12-29T18:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-29',
    arenaTimeLabel: '12:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.SUI,
    home: TEAMS.CZE,
    venue: VENUES.edmonton,
  },
  {
    id: 'g12',
    gameNumber: 12,
    utcStart: '2026-12-29T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-29',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.FIN,
    home: TEAMS.USA,
    venue: VENUES['red-deer'],
  },
  {
    id: 'g13',
    gameNumber: 13,
    utcStart: '2026-12-29T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-29',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.NOR,
    home: TEAMS.CAN,
    venue: VENUES.edmonton,
  },
  {
    id: 'g14',
    gameNumber: 14,
    utcStart: '2026-12-30T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-29',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.SWE,
    home: TEAMS.GER,
    venue: VENUES['red-deer'],
  },

  // Wednesday, December 30, 2026
  {
    id: 'g15',
    gameNumber: 15,
    utcStart: '2026-12-30T19:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-30',
    arenaTimeLabel: '1:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.NOR,
    home: TEAMS.LAT,
    venue: VENUES.edmonton,
  },
  {
    id: 'g16',
    gameNumber: 16,
    utcStart: '2026-12-30T22:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-30',
    arenaTimeLabel: '4:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.GER,
    home: TEAMS.SVK,
    venue: VENUES['red-deer'],
  },

  // Thursday, December 31, 2026 (New Year's Eve)
  {
    id: 'g17',
    gameNumber: 17,
    utcStart: '2026-12-31T18:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-31',
    arenaTimeLabel: '12:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.LAT,
    home: TEAMS.SUI,
    venue: VENUES.edmonton,
  },
  {
    id: 'g18',
    gameNumber: 18,
    utcStart: '2026-12-31T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-31',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.FIN,
    home: TEAMS.SVK,
    venue: VENUES['red-deer'],
  },
  {
    id: 'g19',
    gameNumber: 19,
    utcStart: '2026-12-31T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-31',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Preliminary',
    group: 'Group B',
    stageLabel: 'Group B Preliminary',
    away: TEAMS.CZE,
    home: TEAMS.CAN,
    venue: VENUES.edmonton,
  },
  {
    id: 'g20',
    gameNumber: 20,
    utcStart: '2027-01-01T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2026-12-31',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Preliminary',
    group: 'Group A',
    stageLabel: 'Group A Preliminary',
    away: TEAMS.USA,
    home: TEAMS.SWE,
    venue: VENUES['red-deer'],
  },

  // Saturday, January 2, 2027 (Relegation and Quarterfinals)
  {
    id: 'g21',
    gameNumber: 21,
    utcStart: '2027-01-02T16:00:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-02',
    arenaTimeLabel: '10:00 AM MDT',
    round: 'Relegation',
    group: null,
    stageLabel: 'Relegation Game',
    away: { code: '5A', name: '5th Group A', isTbd: true, bracketNote: 'Fifth in Group A vs fifth in Group B (winner stays in Top Division)' },
    home: { code: '5B', name: '5th Group B', isTbd: true, bracketNote: 'Fifth in Group A vs fifth in Group B (winner stays in Top Division)' },
    venue: VENUES.edmonton,
    isPlayoff: true,
  },
  {
    id: 'g22',
    gameNumber: 22,
    utcStart: '2027-01-02T18:00:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-02',
    arenaTimeLabel: '12:00 PM MDT',
    round: 'Quarterfinal',
    group: null,
    stageLabel: 'Quarterfinal 1',
    away: { code: 'QF1', name: 'Quarterfinal 1', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    home: { code: 'TBD', name: 'Teams set Dec 31', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    venue: VENUES['red-deer'],
    isPlayoff: true,
  },
  {
    id: 'g23',
    gameNumber: 23,
    utcStart: '2027-01-02T20:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-02',
    arenaTimeLabel: '2:30 PM MDT',
    round: 'Quarterfinal',
    group: null,
    stageLabel: 'Quarterfinal 2',
    away: { code: 'QF2', name: 'Quarterfinal 2', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    home: { code: 'TBD', name: 'Teams set Dec 31', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    venue: VENUES.edmonton,
    isPlayoff: true,
  },
  {
    id: 'g24',
    gameNumber: 24,
    utcStart: '2027-01-02T23:00:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-02',
    arenaTimeLabel: '5:00 PM MDT',
    round: 'Quarterfinal',
    group: null,
    stageLabel: 'Quarterfinal 3',
    away: { code: 'QF3', name: 'Quarterfinal 3', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    home: { code: 'TBD', name: 'Teams set Dec 31', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    venue: VENUES['red-deer'],
    isPlayoff: true,
  },
  {
    id: 'g25',
    gameNumber: 25,
    utcStart: '2027-01-03T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-02',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Quarterfinal',
    group: null,
    stageLabel: 'Quarterfinal 4',
    away: { code: 'QF4', name: 'Quarterfinal 4', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    home: { code: 'TBD', name: 'Teams set Dec 31', isTbd: true, bracketNote: 'Pairings set after Dec 31 preliminary standings' },
    venue: VENUES.edmonton,
    isPlayoff: true,
  },

  // Monday, January 4, 2027 (Semifinals)
  {
    id: 'g26',
    gameNumber: 26,
    utcStart: '2027-01-04T21:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-04',
    arenaTimeLabel: '3:30 PM MDT',
    round: 'Semifinal',
    group: null,
    stageLabel: 'Semifinal 1',
    away: { code: 'SF1', name: 'Semifinal 1', isTbd: true, bracketNote: 'Quarterfinal winners reseeded by group finish' },
    home: { code: 'TBD', name: 'Reseeded Jan 2', isTbd: true, bracketNote: 'Quarterfinal winners reseeded by group finish' },
    venue: VENUES.edmonton,
    isPlayoff: true,
  },
  {
    id: 'g27',
    gameNumber: 27,
    utcStart: '2027-01-05T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-04',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Semifinal',
    group: null,
    stageLabel: 'Semifinal 2',
    away: { code: 'SF2', name: 'Semifinal 2', isTbd: true, bracketNote: 'Quarterfinal winners reseeded by group finish' },
    home: { code: 'TBD', name: 'Reseeded Jan 2', isTbd: true, bracketNote: 'Quarterfinal winners reseeded by group finish' },
    venue: VENUES.edmonton,
    isPlayoff: true,
  },

  // Tuesday, January 5, 2027 (Medal Games)
  {
    id: 'g28',
    gameNumber: 28,
    utcStart: '2027-01-05T21:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-05',
    arenaTimeLabel: '3:30 PM MDT',
    round: 'Bronze Medal',
    group: null,
    stageLabel: 'Bronze Medal Game',
    away: { code: 'L26', name: 'Semifinal 1 Loser', isTbd: true, bracketNote: 'Third place medal matchup at Rogers Place' },
    home: { code: 'L27', name: 'Semifinal 2 Loser', isTbd: true, bracketNote: 'Third place medal matchup at Rogers Place' },
    venue: VENUES.edmonton,
    isPlayoff: true,
    isMedalGame: true,
  },
  {
    id: 'g29',
    gameNumber: 29,
    utcStart: '2027-01-06T01:30:00Z',
    durationMinutes: 150,
    arenaDate: '2027-01-05',
    arenaTimeLabel: '7:30 PM MDT',
    round: 'Gold Medal',
    group: null,
    stageLabel: 'Gold Medal Game',
    away: { code: 'W26', name: 'Semifinal 1 Winner', isTbd: true, bracketNote: '2027 World Junior Championship final at Rogers Place' },
    home: { code: 'W27', name: 'Semifinal 2 Winner', isTbd: true, bracketNote: '2027 World Junior Championship final at Rogers Place' },
    venue: VENUES.edmonton,
    isPlayoff: true,
    isMedalGame: true,
  },
] as const;
