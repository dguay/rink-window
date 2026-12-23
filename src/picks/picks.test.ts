import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  currentStep,
  GROUP_TEAMS,
  matchupAt,
  NO_PICKS,
  pickSide,
  placeTeam,
  PLAYOFF_GAMES,
  STEP_COUNT,
  stepsDone,
  summarize,
  undo,
  winnerAt,
  type Picks,
  type Side,
} from './lib/bracket';
import { buildPicksUrl, cleanName, decodePicks, encodePicks, parseSaved, serializeSaved } from './lib/code';
import { comparePicks } from './lib/compare';
import { NATION_LOOKS } from './lib/nations';
import { describePicks, ownerTitle, shareText } from './lib/words';

const A = ['SWE', 'USA', 'FIN', 'SVK', 'GER'];
const B = ['CAN', 'CZE', 'SUI', 'LAT', 'NOR'];

function build(a: readonly string[], b: readonly string[], sides: readonly Side[]): Picks {
  let picks = NO_PICKS;
  for (const code of a.slice(0, 4)) picks = placeTeam(picks, 'A', code);
  for (const code of b.slice(0, 4)) picks = placeTeam(picks, 'B', code);
  for (const side of sides) picks = pickSide(picks, side);
  return picks;
}

function permutations(list: readonly string[]): string[][] {
  if (list.length < 2) return [[...list]];
  return list.flatMap((head, i) =>
    permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [head, ...rest])
  );
}

const DONE = build(A, B, [0, 0, 1, 0, 0, 1, 0, 0, 1]);

describe('bracket', () => {
  it('takes the ten nations of the schedule, five in each group', () => {
    expect([...GROUP_TEAMS.A].sort()).toEqual([...A].sort());
    expect([...GROUP_TEAMS.B].sort()).toEqual([...B].sort());
  });

  it('fills fifth place from the fourth tap and ignores repeats and teams of the other group', () => {
    const full = build(A, [], []);
    expect(full.order.A).toEqual(A);
    expect(placeTeam(full, 'A', 'GER')).toBe(full);
    expect(placeTeam(NO_PICKS, 'A', 'CAN')).toBe(NO_PICKS);
    expect(pickSide(full, 0)).toBe(full);
  });

  it('crosses the groups in the quarterfinals and sends both fifth places to relegation', () => {
    const picks = build(A, B, [0, 0, 0, 0]);
    expect([0, 1, 2, 3, 4].map((i) => matchupAt(picks, i))).toEqual([
      ['GER', 'NOR'],
      ['SWE', 'LAT'],
      ['USA', 'SUI'],
      ['CAN', 'SVK'],
      ['CZE', 'FIN'],
    ]);
    expect(matchupAt(picks, 5)).toBeNull();
  });

  it('re-seeds the semifinals: best against worst group place, tournament seeding on ties', () => {
    // Winners 1A SWE, 3B SUI, 1B CAN, 2B CZE.
    const picks = build(A, B, [0, 0, 1, 0, 0]);
    expect(matchupAt(picks, 5)).toEqual(['SWE', 'SUI']);
    expect(matchupAt({ ...picks, sides: [...picks.sides, 0] }, 6)).toEqual(['CAN', 'CZE']);
    // All four lower sides win: 4B, 3B, 4A, 3A.
    const upsets = build(A, B, [0, 1, 1, 1, 1]);
    expect(matchupAt(upsets, 5)).toEqual(['FIN', 'SVK']);
    expect(matchupAt({ ...upsets, sides: [...upsets.sides, 0] }, 6)).toEqual(['SUI', 'LAT']);
  });

  it('sends semifinal losers to bronze and winners to gold', () => {
    expect(matchupAt(DONE, 7)).toEqual(['SWE', 'CZE']);
    expect(matchupAt(DONE, 8)).toEqual(['SUI', 'CAN']);
    expect(summarize(DONE)).toMatchObject({
      champion: 'CAN',
      silver: 'SUI',
      bronze: 'SWE',
      fourth: 'CZE',
      relegated: 'NOR',
    });
    expect(currentStep(DONE).kind).toBe('done');
    expect(stepsDone(DONE)).toBe(STEP_COUNT);
  });

  it('gives every possible set of playoff picks two different teams per game', () => {
    for (let bits = 0; bits < 2 ** PLAYOFF_GAMES.length; bits += 1) {
      const picks = build(A, B, PLAYOFF_GAMES.map((_, i) => ((bits >> i) & 1) as Side));
      const { champion, silver, bronze, fourth, semifinalists } = summarize(picks)!;
      expect(new Set([champion, silver, bronze, fourth])).toEqual(new Set(semifinalists));
      expect(semifinalists).toHaveLength(4);
    }
  });

  it('undoes one tap at a time back to the start', () => {
    let picks = DONE;
    let taps = 0;
    while (picks.order.A.length > 0) {
      picks = undo(picks);
      taps += 1;
    }
    expect(taps).toBe(4 + 4 + PLAYOFF_GAMES.length);
    expect(undo(build(A, [], [])).order.A).toEqual(['SWE', 'USA', 'FIN']);
    expect(undo(NO_PICKS)).toBe(NO_PICKS);
  });
});

describe('picks code', () => {
  it('round-trips every group order and every set of playoff picks', () => {
    const orders = permutations(GROUP_TEAMS.A);
    const others = permutations(GROUP_TEAMS.B);
    const codes = new Set<string>();
    const check = (picks: Picks) => {
      const code = encodePicks(picks);
      codes.add(code);
      expect(decodePicks(code)).toEqual(picks);
    };
    orders.forEach((order, i) => check({ order: { A: order, B: others[119 - i] }, sides: DONE.sides }));
    for (let bits = 0; bits < 512; bits += 1) {
      check({ order: { A, B }, sides: PLAYOFF_GAMES.map((_, i) => ((bits >> i) & 1) as Side) });
    }
    expect(codes.size).toBeGreaterThan(620);
  });

  it('keeps published links working: this code must always mean these picks', () => {
    expect(encodePicks(DONE)).toBe('2etgdm');
    expect(decodePicks(' 2ETGDM ')).toEqual(DONE);
  });

  it('refuses a code with any one letter changed, and junk', () => {
    const letters = '23456789abcdefghjkmnpqrstuvwxyz';
    const code = encodePicks(DONE);
    for (let i = 0; i < code.length; i += 1) {
      for (const letter of letters) {
        if (letter === code[i]) continue;
        expect(decodePicks(code.slice(0, i) + letter + code.slice(i + 1))).toBeNull();
      }
    }
    for (const junk of [null, '', '2etgd', '2etgdmm', '2etg0m', '<b>hi!']) expect(decodePicks(junk)).toBeNull();
  });

  it('puts a cleaned name in the link and leaves it out when empty', () => {
    expect(buildPicksUrl('https://x.test', DONE, ' Zoé  & Co ')).toBe('https://x.test/picks?p=2etgdm&by=Zo%C3%A9%20%26%20Co');
    expect(buildPicksUrl('https://x.test', DONE, '   ')).toBe('https://x.test/picks?p=2etgdm');
    expect(cleanName('A\u202Eb\u0000c\nd')).toBe('Abcd');
    expect([...cleanName('x'.repeat(40))]).toHaveLength(16);
  });
});

describe('saved picks', () => {
  it('restores finished and unfinished picks', () => {
    for (const picks of [NO_PICKS, build(['SWE', 'USA'], [], []), build(A, B, [0, 1]), DONE]) {
      expect(parseSaved(serializeSaved({ picks, name: 'Sam' }))).toEqual({ picks, name: 'Sam' });
    }
  });

  it('reads damaged or impossible data as no picks', () => {
    const bad = [
      null,
      'nope',
      '7',
      '[]',
      '{"a":"SWE"}',
      JSON.stringify({ a: ['SWE', 'SWE'], b: [], s: [] }),
      JSON.stringify({ a: ['CAN'], b: [], s: [] }),
      JSON.stringify({ a: A.slice(0, 4), b: [], s: [] }),
      JSON.stringify({ a: ['SWE'], b: ['CAN'], s: [] }),
      JSON.stringify({ a: A, b: [], s: [0] }),
      JSON.stringify({ a: A, b: B, s: [2] }),
      JSON.stringify({ a: A, b: B, s: Array(10).fill(0) }),
    ];
    for (const raw of bad) expect(parseSaved(raw).picks).toEqual(NO_PICKS);
  });
});

describe('words and comparison', () => {
  it('describes every game of the picture', () => {
    const lines = describePicks(DONE);
    expect(lines[0]).toBe('Gold: Canada. Silver: Switzerland. Bronze: Sweden.');
    expect(lines).toContain('Relegation game: Germany stays up over Norway.');
    expect(lines).toHaveLength(1 + PLAYOFF_GAMES.length + 2);
    expect(shareText(DONE)).toContain('Canada gold');
    expect([ownerTitle(''), ownerTitle('Sam'), ownerTitle('Alexis')]).toEqual(['My picks', 'Sam’s picks', 'Alexis’ picks']);
  });

  it('counts what two people share, with shared teams first on both sides', () => {
    const theirs = build(['FIN', 'SWE', 'USA', 'GER'], B, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const semis = comparePicks(DONE, theirs).find((row) => row.label === 'Semifinals')!;
    expect(semis.shared.every((code, i) => semis.mine[i] === code && semis.theirs[i] === code)).toBe(true);
    expect(comparePicks(DONE, DONE).every((row) => row.shared.length === row.mine.length)).toBe(true);
    expect(winnerAt(theirs, 0)).not.toBeNull();
  });
});

describe('look', () => {
  it('keeps every team name readable on its field', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    expect(Object.keys(NATION_LOOKS).sort()).toEqual([...A, ...B].sort());
    for (const { field, ink } of Object.values(NATION_LOOKS)) {
      const [low, high] = [luminance(field), luminance(ink)].sort((x, y) => x - y);
      expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('takes every font size from the type scale', () => {
    const css = readFileSync(new URL('./picks.css', import.meta.url), 'utf8');
    for (const [, value] of css.matchAll(/font-size:\s*([^;]+);/g)) expect(value).toMatch(/var\(--text-/);
  });
});
