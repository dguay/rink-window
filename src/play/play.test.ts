import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES } from '../data/schedule';
import { currentPlayDay, isLiveDay, PLAY_DAYS } from './lib/days';
import { cleanDuelName, decodeDuel, encodeDuel, type Duel } from './lib/duel';
import { currentStreak, parseRecord, withResult, type PlayRecord } from './lib/record';

const PLAY_DIR = path.dirname(new URL(import.meta.url).pathname);

describe('tournament days', () => {
  it('covers 11 days with 29 games and rests on Jan 1 and Jan 3', () => {
    expect(PLAY_DAYS).toHaveLength(11);
    expect(PLAY_DAYS.flatMap((d) => d.games)).toHaveLength(GAMES.length);
    expect(PLAY_DAYS.filter((d) => d.isRest).map((d) => d.label)).toEqual(['Fri, Jan 1', 'Sun, Jan 3']);
  });

  it('opens the arena day for everyone, clamped to the tournament', () => {
    expect(currentPlayDay(new Date('2026-12-01T12:00:00Z')).dateKey).toBe('2026-12-26');
    // 02:00 UTC on Dec 28 is still Dec 27 in Edmonton.
    expect(currentPlayDay(new Date('2026-12-28T02:00:00Z')).dateKey).toBe('2026-12-27');
    expect(currentPlayDay(new Date('2027-02-01T12:00:00Z')).dateKey).toBe('2027-01-05');
  });

  it('counts a day as live on the arena date or the visitor date', () => {
    const stockholmMorning = new Date('2026-12-28T05:00:00Z');
    expect(isLiveDay('2026-12-28', stockholmMorning, 'Europe/Stockholm')).toBe(true);
    expect(isLiveDay('2026-12-28', stockholmMorning, 'America/Edmonton')).toBe(false);
  });
});

describe('duel links', () => {
  const duel: Duel = {
    version: 1,
    dateKey: '2027-01-05',
    name: 'Zoë Ågren',
    payload: Uint8Array.from([0, 255, 17, 128]),
  };

  it('round-trips every day, names in any script and any payload bytes', () => {
    for (const { dateKey } of PLAY_DAYS) {
      expect(decodeDuel(encodeDuel({ ...duel, dateKey }), 1)).toEqual({ ...duel, dateKey });
    }
    expect(encodeDuel(duel)).toMatch(/^[\w-]+$/);
  });

  it('rejects edited, truncated, foreign and old-version codes', () => {
    const code = encodeDuel(duel);
    const flipped = `${code.slice(0, 6)}${code[6] === 'A' ? 'B' : 'A'}${code.slice(7)}`;
    for (const bad of [null, '', 'x', '%%%', flipped, code.slice(0, -2), 'A'.repeat(5000)]) {
      expect(decodeDuel(bad, 1), String(bad).slice(0, 20)).toBeNull();
    }
    expect(decodeDuel(code, 2)).toBeNull();
  });

  it('strips control and bidi characters from names and caps their length', () => {
    expect(cleanDuelName('  A\u202Eb\u0000  c  ')).toBe('Ab c');
    expect(cleanDuelName('x'.repeat(40))).toHaveLength(16);
  });
});

describe('local record', () => {
  const live = (...dates: string[]): PlayRecord => ({
    name: '',
    days: Object.fromEntries(dates.map((d) => [d, { best: 1, live: true }])),
  });
  const on = (date: string) => new Date(`${date}T20:00:00Z`);

  it('counts consecutive live days through a rest day and survives an unplayed today', () => {
    const record = live('2026-12-31', '2027-01-01', '2027-01-02');
    expect(currentStreak(record, on('2027-01-02'))).toBe(3);
    expect(currentStreak(record, on('2027-01-03'))).toBe(3);
    expect(currentStreak(record, on('2027-01-04'))).toBe(0);
  });

  it('keeps the best run, and practice never earns or erases a live day', () => {
    let record = withResult({ name: '', days: {} }, '2026-12-26', { score: 5, live: false, detail: 'a' });
    expect(currentStreak(record, on('2026-12-26'))).toBe(0);
    record = withResult(record, '2026-12-26', { score: 3, live: true, detail: 'b' });
    expect(record.days['2026-12-26']).toEqual({ best: 5, live: true, detail: 'a' });
    record = withResult(record, '2026-12-26', { score: 9, live: false, detail: 'c' });
    expect(record.days['2026-12-26']).toEqual({ best: 9, live: true, detail: 'c' });
  });

  it('reads a corrupt or foreign store as empty', () => {
    for (const raw of [null, '', '{', '[]', '{"days":{"2026-12-26":{"best":"9"},"nope":{"best":1}}}']) {
      expect(parseRecord(raw)).toEqual({ days: {}, name: '' });
    }
  });
});

describe('play styles', () => {
  it('sizes every rule from the shared type scale', () => {
    const files = fs.readdirSync(PLAY_DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.css'));
    const css = files.map((f) => fs.readFileSync(path.join(PLAY_DIR, f), 'utf8')).join('\n');
    const sizes = [...css.matchAll(/(?<![\w-])font-size:\s*([^;]+);/g)].map((m) => m[1]);
    expect(sizes.filter((v) => !/^var\(--text-(xs|sm|md|lg|xl|2xl)\)$/.test(v))).toEqual([]);
  });
});
