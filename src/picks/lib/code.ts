import { NAME_PARAM, PICKS_LANDING_PATH, PICKS_PARAM } from '../../lib/landingRoutes';
import {
  currentStep,
  GROUP_IDS,
  GROUP_SIZE,
  GROUP_TEAMS,
  NO_PICKS,
  PLAYOFF_GAMES,
  type GroupId,
  type Picks,
  type Side,
} from './bracket';

/**
 * Finished picks as a six-letter code, so the whole prediction fits in a short link:
 * `/picks?p=<code>&by=<name>`. Two group orders (5! each) and nine picks fit in 23 bits; the last
 * letter is a checksum, so a mistyped or edited code opens as no picks instead of wrong ones.
 */
export const MAX_NAME_LENGTH = 16;

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
const BASE = ALPHABET.length;
const BODY_LENGTH = 5;
const ORDERS = 120;
const SIDES = 2 ** PLAYOFF_GAMES.length;

function orderToNumber(group: GroupId, order: readonly string[]): number {
  const left = [...GROUP_TEAMS[group]];
  let value = 0;
  for (const code of order) {
    const index = left.indexOf(code);
    value = value * left.length + index;
    left.splice(index, 1);
  }
  return value;
}

function numberToOrder(group: GroupId, value: number): string[] {
  const digits: number[] = [];
  let rest = value;
  for (let base = 1; base <= GROUP_SIZE; base += 1) {
    digits.unshift(rest % base);
    rest = Math.floor(rest / base);
  }
  const left = [...GROUP_TEAMS[group]];
  return digits.map((index) => left.splice(index, 1)[0]);
}

function checkLetter(body: string): string {
  let sum = 0;
  for (const letter of body) sum = (sum * 7 + ALPHABET.indexOf(letter) + 1) % BASE;
  return ALPHABET[sum];
}

export function encodePicks(picks: Picks): string {
  if (currentStep(picks).kind !== 'done') throw new Error('Only finished picks have a code');
  let value = 0;
  for (const group of GROUP_IDS) value = value * ORDERS + orderToNumber(group, picks.order[group]);
  value = value * SIDES + picks.sides.reduce<number>((bits, side) => bits * 2 + side, 0);
  let body = '';
  for (let i = 0; i < BODY_LENGTH; i += 1) {
    body = ALPHABET[value % BASE] + body;
    value = Math.floor(value / BASE);
  }
  return body + checkLetter(body);
}

export function decodePicks(raw: string | null): Picks | null {
  const code = raw?.trim().toLowerCase() ?? '';
  if (code.length !== BODY_LENGTH + 1 || [...code].some((c) => !ALPHABET.includes(c))) return null;
  const body = code.slice(0, BODY_LENGTH);
  if (checkLetter(body) !== code[BODY_LENGTH]) return null;
  let value = 0;
  for (const letter of body) value = value * BASE + ALPHABET.indexOf(letter);
  if (value >= ORDERS * ORDERS * SIDES) return null;
  let bits = value % SIDES;
  const sides: Side[] = [];
  for (let i = 0; i < PLAYOFF_GAMES.length; i += 1) {
    sides.unshift((bits % 2) as Side);
    bits = Math.floor(bits / 2);
  }
  const orders = Math.floor(value / SIDES);
  return {
    order: {
      A: numberToOrder('A', Math.floor(orders / ORDERS)),
      B: numberToOrder('B', orders % ORDERS),
    },
    sides,
  };
}

/** Keeps letters in any script; drops control characters, bidi overrides and extra spaces. */
export function cleanName(raw: string): string {
  const visible = raw
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...visible].slice(0, MAX_NAME_LENGTH).join('').trim();
}

export function buildPicksUrl(origin: string, picks: Picks, name: string): string {
  const by = cleanName(name);
  return `${origin}${PICKS_LANDING_PATH}?${PICKS_PARAM}=${encodePicks(picks)}${by ? `&${NAME_PARAM}=${encodeURIComponent(by)}` : ''}`;
}

export const PICKS_STORAGE_KEY = 'rink-window-picks';

export interface SavedPicks {
  picks: Picks;
  name: string;
}

/** Reads this browser's own picks, finished or not. Anything unexpected reads as no picks. */
export function parseSaved(raw: string | null): SavedPicks {
  const empty: SavedPicks = { picks: NO_PICKS, name: '' };
  try {
    const value = JSON.parse(raw ?? 'null') as { a?: unknown; b?: unknown; s?: unknown; name?: unknown } | null;
    if (!value || typeof value !== 'object') return empty;
    const name = typeof value.name === 'string' ? value.name.slice(0, 64) : '';
    const readOrder = (group: GroupId, list: unknown): string[] | null => {
      if (!Array.isArray(list) || new Set(list).size !== list.length) return null;
      // Four of five is never saved: the fourth tap places the fifth team too.
      if (list.length > GROUP_SIZE || list.length === GROUP_SIZE - 1) return null;
      return list.every((code) => GROUP_TEAMS[group].includes(code)) ? (list as string[]) : null;
    };
    const A = readOrder('A', value.a);
    const B = readOrder('B', value.b);
    const sides = Array.isArray(value.s) && value.s.every((s) => s === 0 || s === 1) ? value.s : null;
    if (!A || !B || !sides || sides.length > PLAYOFF_GAMES.length) return { ...empty, name };
    if (B.length > 0 && A.length < GROUP_SIZE) return { ...empty, name };
    if (sides.length > 0 && B.length < GROUP_SIZE) return { ...empty, name };
    return { picks: { order: { A, B }, sides: sides as Side[] }, name };
  } catch {
    return empty;
  }
}

export function serializeSaved({ picks, name }: SavedPicks): string {
  return JSON.stringify({ a: picks.order.A, b: picks.order.B, s: picks.sides, name });
}
