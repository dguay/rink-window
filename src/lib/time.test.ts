import { describe, expect, it } from 'vitest';
import { GAMES } from '../data/schedule';
import { getTimeZoneCountryCode } from '../data/timezoneMetadata';
import {
  buildLocalTournamentDays,
  buildTimeZoneCatalog,
  CURATED_TIMEZONES,
  findNationGame,
  formatCompactUtcOffset,
  formatCountdownDuration,
  formatUtcOffset,
  getNextPuckCountdown,
  getSupportedTimeZones,
  getTimeZoneOffsetMinutes,
  getTimelineNowMarker,
  projectGameToTimeZone,
  searchTimeZones,
} from './time';

describe('Full IANA timezone catalog and search', () => {
  it('loads all browser-supported IANA timezones plus UTC and pins the 12 curated presets first', () => {
    const supported = getSupportedTimeZones();
    expect(supported.length).toBeGreaterThan(100);
    expect(supported).toContain('UTC');
    expect(supported).toContain('America/St_Johns');
    expect(
      supported.includes('Asia/Kathmandu') || supported.includes('Asia/Katmandu')
    ).toBe(true);
    expect(
      supported.includes('Asia/Kolkata') || supported.includes('Asia/Calcutta')
    ).toBe(true);
    expect(supported).toContain('Pacific/Chatham');

    const catalog = buildTimeZoneCatalog();
    expect(catalog.slice(0, CURATED_TIMEZONES.length).map((opt) => opt.id)).toEqual(
      CURATED_TIMEZONES.map((tz) => tz.id)
    );
    expect(catalog.slice(0, CURATED_TIMEZONES.length).every((opt) => opt.isCurated)).toBe(true);
    expect(catalog.slice(CURATED_TIMEZONES.length).every((opt) => !opt.isCurated)).toBe(true);
  });

  it('falls back gracefully when Intl.supportedValuesOf is unavailable or throws', () => {
    const throwingFn = () => {
      throw new Error('unsupported');
    };
    const fallbackIds = getSupportedTimeZones(throwingFn);
    expect(fallbackIds.length).toBeGreaterThan(40);
    for (const curated of CURATED_TIMEZONES) {
      expect(fallbackIds).toContain(curated.id);
    }
    expect(fallbackIds).toContain('America/St_Johns');
    expect(fallbackIds).toContain('Asia/Kathmandu');
    expect(fallbackIds).toContain('Asia/Kolkata');
    expect(fallbackIds).toContain('UTC');
  });

  it('computes half-hour and 45-minute UTC offsets and projects games accurately', () => {
    const opening = new Date(GAMES[0].utcStart); // 2026-12-26T18:00:00Z

    const nlOffset = getTimeZoneOffsetMinutes(opening, 'America/St_Johns');
    expect(nlOffset).toBe(-210);
    expect(formatUtcOffset(nlOffset)).toBe('UTC-03:30');
    expect(formatCompactUtcOffset(nlOffset)).toBe('UTC-3:30');

    const nepalOffset = getTimeZoneOffsetMinutes(opening, 'Asia/Kathmandu');
    expect(nepalOffset).toBe(345);
    expect(formatUtcOffset(nepalOffset)).toBe('UTC+05:45');
    expect(formatCompactUtcOffset(nepalOffset)).toBe('UTC+5:45');

    const nlOpening = projectGameToTimeZone(GAMES[0], 'America/St_Johns', '12h');
    expect(nlOpening.localDateKey).toBe('2026-12-26');
    expect(nlOpening.localMinutesFromMidnight).toBe(14 * 60 + 30);
    expect(nlOpening.localTimeLabel).toBe('2:30 PM');
    expect(nlOpening.tzAbbr).toBe('NST');
  });

  it('filters timezones by city, region/country, abbreviation, and UTC offset', () => {
    const catalog = buildTimeZoneCatalog();

    // City & punctuation variants for Newfoundland
    expect(searchTimeZones(catalog, "St. John's")[0]?.id).toBe('America/St_Johns');
    expect(searchTimeZones(catalog, 'America/St_Johns')[0]?.id).toBe('America/St_Johns');

    // Region / country (supports both modern city spellings and ICU canonical IANA IDs)
    expect(searchTimeZones(catalog, 'Newfoundland').map((o) => o.id)).toContain('America/St_Johns');
    expect(searchTimeZones(catalog, 'Nepal').some((o) => o.offsetMinutes === 345)).toBe(true);
    expect(searchTimeZones(catalog, 'Kathmandu').some((o) => o.offsetMinutes === 345)).toBe(true);
    expect(searchTimeZones(catalog, 'Kolkata').some((o) => o.offsetMinutes === 330)).toBe(true);
    expect(searchTimeZones(catalog, 'Sweden')[0]?.id).toBe('Europe/Stockholm');

    // Abbreviation
    expect(searchTimeZones(catalog, 'NST').map((o) => o.id)).toContain('America/St_Johns');
    const cetTopIds = searchTimeZones(catalog, 'CET')
      .slice(0, 2)
      .map((o) => o.id);
    expect(cetTopIds).toContain('Europe/Stockholm');
    expect(cetTopIds).toContain('Europe/Prague');
    expect(searchTimeZones(catalog, 'NPT').some((o) => o.offsetMinutes === 345)).toBe(true);

    // UTC offset (including compact and padded half-hour / 45-minute zones)
    expect(searchTimeZones(catalog, '-3:30').map((o) => o.id)).toContain('America/St_Johns');
    expect(searchTimeZones(catalog, 'UTC-03:30').map((o) => o.id)).toContain('America/St_Johns');
    expect(searchTimeZones(catalog, '+5:45').some((o) => o.offsetMinutes === 345)).toBe(true);
    expect(searchTimeZones(catalog, 'UTC+05:45').some((o) => o.offsetMinutes === 345)).toBe(true);

    // Empty query preserves full catalog
    expect(searchTimeZones(catalog, '   ')).toHaveLength(catalog.length);

    // Nonsense query returns empty list
    expect(searchTimeZones(catalog, 'zzzz-not-a-timezone')).toEqual([]);
  });

  it('supports country and abbreviation search across the full supported IANA catalog including legacy IDs', () => {
    const catalog = buildTimeZoneCatalog();

    // Every non-UTC browser-supported IANA timezone has a mapped country code
    const unmapped = catalog.filter(
      (opt) => opt.id !== 'UTC' && getTimeZoneCountryCode(opt.id) === null
    );
    expect(unmapped).toEqual([]);

    // Countries outside the curated presets resolve cleanly
    expect(searchTimeZones(catalog, 'Austria').map((o) => o.id)).toContain('Europe/Vienna');
    expect(searchTimeZones(catalog, 'Italy').map((o) => o.id)).toContain('Europe/Rome');
    expect(searchTimeZones(catalog, 'Spain').map((o) => o.id)).toContain('Europe/Madrid');
    expect(searchTimeZones(catalog, 'Poland').map((o) => o.id)).toContain('Europe/Warsaw');
    expect(searchTimeZones(catalog, 'Denmark').map((o) => o.id)).toContain('Europe/Copenhagen');
    expect(searchTimeZones(catalog, 'Greece').map((o) => o.id)).toContain('Europe/Athens');
    expect(searchTimeZones(catalog, 'Brazil').map((o) => o.id)).toContain('America/Sao_Paulo');
    expect(searchTimeZones(catalog, 'South Africa').map((o) => o.id)).toContain(
      'Africa/Johannesburg'
    );
    expect(
      searchTimeZones(catalog, 'Ukraine').some(
        (o) => o.id === 'Europe/Kiev' || o.id === 'Europe/Kyiv'
      )
    ).toBe(true);
    expect(
      searchTimeZones(catalog, 'Vietnam').some(
        (o) => o.id === 'Asia/Saigon' || o.id === 'Asia/Ho_Chi_Minh'
      )
    ).toBe(true);

    // Abbreviations cover non-curated zones across continents
    const eetIds = searchTimeZones(catalog, 'EET').map((o) => o.id);
    expect(eetIds).toContain('Europe/Athens');
    expect(eetIds).toContain('Europe/Helsinki');
    expect(eetIds).toContain('Africa/Cairo');

    const cetIds = searchTimeZones(catalog, 'CET').map((o) => o.id);
    expect(cetIds).toContain('Europe/Vienna');
    expect(cetIds).toContain('Europe/Rome');
    expect(cetIds).toContain('Europe/Madrid');

    expect(searchTimeZones(catalog, 'WET').map((o) => o.id)).toContain('Europe/Lisbon');
    expect(searchTimeZones(catalog, 'BRT').map((o) => o.id)).toContain('America/Sao_Paulo');
    expect(searchTimeZones(catalog, 'PHT').map((o) => o.id)).toContain('Asia/Manila');
    expect(searchTimeZones(catalog, 'SAST').map((o) => o.id)).toContain('Africa/Johannesburg');
  });

  it('routes US city and country searches to accurate US timezones instead of permanent-DST Canadian zones', () => {
    const catalog = buildTimeZoneCatalog();

    // Seattle and Los Angeles must resolve to America/Los_Angeles (PST, UTC-08:00), never Vancouver (PDT, UTC-07:00)
    const seattle = searchTimeZones(catalog, 'Seattle');
    expect(seattle[0]?.id).toBe('America/Los_Angeles');
    expect(seattle[0]?.offsetMinutes).toBe(-480);
    expect(seattle.map((o) => o.id)).not.toContain('America/Vancouver');

    const losAngeles = searchTimeZones(catalog, 'Los Angeles');
    expect(losAngeles[0]?.id).toBe('America/Los_Angeles');
    expect(losAngeles[0]?.offsetMinutes).toBe(-480);

    // Chicago must resolve to America/Chicago (CST, UTC-06:00), never Winnipeg (CDT, UTC-05:00)
    const chicago = searchTimeZones(catalog, 'Chicago');
    expect(chicago[0]?.id).toBe('America/Chicago');
    expect(chicago[0]?.offsetMinutes).toBe(-360);
    expect(chicago.map((o) => o.id)).not.toContain('America/Winnipeg');

    // New York resolves to America/New_York
    expect(searchTimeZones(catalog, 'New York')[0]?.id).toBe('America/New_York');

    // USA search returns US timezones and excludes Canadian permanent-DST zones
    const usaIds = searchTimeZones(catalog, 'USA').map((o) => o.id);
    expect(usaIds).toContain('America/Los_Angeles');
    expect(usaIds).toContain('America/Chicago');
    expect(usaIds).toContain('America/New_York');
    expect(usaIds).not.toContain('America/Vancouver');
    expect(usaIds).not.toContain('America/Winnipeg');
    expect(usaIds).not.toContain('America/Edmonton');
    expect(usaIds).not.toContain('America/Toronto');

    // Curated labels for Vancouver and Winnipeg do not conflate US cities with different winter offsets
    const vancouver = CURATED_TIMEZONES.find((tz) => tz.id === 'America/Vancouver');
    const winnipeg = CURATED_TIMEZONES.find((tz) => tz.id === 'America/Winnipeg');
    expect(vancouver?.label).not.toContain('Los Angeles');
    expect(winnipeg?.label).not.toContain('Chicago');
  });
});

describe('Spoiler-free live next puck-drop countdown', () => {
  it('formats countdown durations cleanly across days, hours, minutes, and seconds', () => {
    expect(formatCountdownDuration(2 * 86_400_000 + 3 * 3_600_000 + 5 * 60_000 + 9_000)).toBe(
      '2d 3h 05m'
    );
    // Seconds appear only once 24 hours or less remain.
    expect(formatCountdownDuration(86_400_000 + 1_000)).toBe('1d 0h 00m');
    expect(formatCountdownDuration(86_400_000)).toBe('24h 00m 00s');
    expect(formatCountdownDuration(86_400_000 - 1_000)).toBe('23h 59m 59s');
    expect(formatCountdownDuration(1 * 3_600_000 + 15 * 60_000)).toBe('1h 15m 00s');
    expect(formatCountdownDuration(42 * 60_000 + 7_000)).toBe('42m 07s');
    expect(formatCountdownDuration(45_000)).toBe('45s');
    expect(formatCountdownDuration(500)).toBe('1s');
  });

  it('computes pre-tournament opening countdown before Dec 26 opening puck drop', () => {
    const nowMs = Date.parse('2026-12-23T12:00:00Z'); // 3d 6h before G01 (2026-12-26T18:00:00Z)
    const info = getNextPuckCountdown(nowMs);
    expect(info).not.toBeNull();
    expect(info!.phase).toBe('pre-tournament');
    expect(info!.labelPrefix).toBe('Opening puck drop in');
    expect(info!.nextGame.id).toBe('g01');
    expect(info!.matchupLabel).toBe('CZE vs NOR');
    expect(info!.formattedCountdown).toBe('3d 6h 00m');
  });

  it('computes mid-tournament next puck drop without implying live scores or outcomes', () => {
    // 2026-12-26T19:15:00Z: G01 started at 18:00Z; next scheduled puck drop is G02 at 20:30Z (1h 15m away)
    const nowMs = Date.parse('2026-12-26T19:15:00Z');
    const info = getNextPuckCountdown(nowMs);
    expect(info).not.toBeNull();
    expect(info!.phase).toBe('during-tournament');
    expect(info!.labelPrefix).toBe('Next puck drop in');
    expect(info!.nextGame.id).toBe('g02');
    expect(info!.matchupLabel).toBe('SWE vs FIN');
    expect(info!.formattedCountdown).toBe('1h 15m 00s');
  });

  it('uses stage labels for TBD playoff matchups and hides once the final game puck drop passes', () => {
    // 30 minutes before Gold Medal Game (2027-01-06T01:30:00Z)
    const beforeGold = getNextPuckCountdown(Date.parse('2027-01-06T01:00:00Z'));
    expect(beforeGold).not.toBeNull();
    expect(beforeGold!.nextGame.id).toBe('g29');
    expect(beforeGold!.matchupLabel).toBe('Gold Medal Game');
    expect(beforeGold!.formattedCountdown).toBe('30m 00s');

    // Exact Gold Medal puck drop and post-tournament -> hidden
    expect(getNextPuckCountdown(Date.parse('2027-01-06T01:30:00Z'))).toBeNull();
    expect(getNextPuckCountdown(Date.parse('2027-01-07T00:00:00Z'))).toBeNull();
  });
});

describe('nation jump target', () => {
  const { days } = buildLocalTournamentDays('America/Edmonton');
  const target = (from: string, code: string) => {
    const found = findNationGame(days, from, code);
    return found && [found.day.dateKey, found.game.game.id, found.isEarlier];
  };

  it("finds the nation's next game day after the active day, across rest days and never the active day", () => {
    expect(target('2026-12-28', 'SWE')).toEqual(['2026-12-29', 'g14', false]);
    const [firstSwe, secondSwe] = days.filter((d) =>
      d.games.some((gv) => [gv.game.away.code, gv.game.home.code].includes('SWE'))
    );
    expect(target(firstSwe.dateKey, 'SWE')![0]).toBe(secondSwe.dateKey);
  });

  it('falls back to the nearest earlier game day when none follows', () => {
    const lastSwe = days
      .filter((d) => d.games.some((gv) => [gv.game.away.code, gv.game.home.code].includes('SWE')))
      .at(-1)!;
    expect(target('2027-01-05', 'SWE')!.slice(0, 1)).toEqual([lastSwe.dateKey]);
    expect(target('2027-01-05', 'SWE')![2]).toBe(true);
  });

  it('returns null for a nation without games', () => {
    expect(target('2026-12-28', 'XXX')).toBeNull();
  });
});

describe('Timeline current-time ("now") marker', () => {
  it('renders at the exact local-timezone minute when viewing today during the tournament', () => {
    const instantMs = Date.parse('2026-12-26T19:15:00Z');

    // Edmonton (UTC-6): 1:15 PM MDT = 795 min
    const edm = getTimelineNowMarker(instantMs, 'America/Edmonton', '2026-12-26', '12h');
    expect(edm).not.toBeNull();
    expect(edm!.minutesFromMidnight).toBe(795);
    expect(edm!.timeLabel).toBe('1:15 PM');
    expect(edm!.tzAbbr).toBe('MDT');

    // 24h formatting
    const edm24 = getTimelineNowMarker(instantMs, 'America/Edmonton', '2026-12-26', '24h');
    expect(edm24!.timeLabel).toBe('13:15');

    // Newfoundland half-hour zone (UTC-3:30): 3:45 PM NST = 945 min
    const nl = getTimelineNowMarker(instantMs, 'America/St_Johns', '2026-12-26', '12h');
    expect(nl).not.toBeNull();
    expect(nl!.minutesFromMidnight).toBe(945);
    expect(nl!.timeLabel).toBe('3:45 PM');
    expect(nl!.tzAbbr).toBe('NST');

    // Viewing a different date hides the marker
    expect(getTimelineNowMarker(instantMs, 'America/Edmonton', '2026-12-27', '12h')).toBeNull();
  });

  it('respects midnight timezone rollover across dates', () => {
    // 2026-12-26T23:30:00Z = Dec 27 00:30 CET in Stockholm, still Dec 26 5:30 PM MDT in Edmonton
    const instantMs = Date.parse('2026-12-26T23:30:00Z');
    expect(getTimelineNowMarker(instantMs, 'Europe/Stockholm', '2026-12-26', '24h')).toBeNull();

    const stockholm = getTimelineNowMarker(instantMs, 'Europe/Stockholm', '2026-12-27', '24h');
    expect(stockholm).not.toBeNull();
    expect(stockholm!.minutesFromMidnight).toBe(30);
    expect(stockholm!.timeLabel).toBe('00:30');
    expect(stockholm!.tzAbbr).toBe('CET');
  });

  it('hides before the tournament and once the final game has passed', () => {
    // Pre-tournament day (Dec 19 viewing Dec 26)
    expect(
      getTimelineNowMarker(Date.parse('2026-12-19T18:00:00Z'), 'America/Edmonton', '2026-12-26')
    ).toBeNull();

    // During Gold Medal Game (ends 2027-01-06T04:00:00Z -> Jan 5 10:00 PM MDT)
    const duringGold = getTimelineNowMarker(
      Date.parse('2027-01-06T02:30:00Z'),
      'America/Edmonton',
      '2027-01-05',
      '12h'
    );
    expect(duringGold).not.toBeNull();
    expect(duringGold!.minutesFromMidnight).toBe(20 * 60 + 30);

    // 1 minute after final game ends (still Jan 5 local date in Edmonton, must hide!)
    expect(
      getTimelineNowMarker(Date.parse('2027-01-06T04:01:00Z'), 'America/Edmonton', '2027-01-05')
    ).toBeNull();

    // Days after tournament ends
    expect(
      getTimelineNowMarker(Date.parse('2027-01-07T18:00:00Z'), 'America/Edmonton', '2027-01-05')
    ).toBeNull();
  });
});
