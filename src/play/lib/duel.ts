import { findPlayDay, PLAY_DAYS } from './days';

/**
 * A friend duel lives entirely in the link: `/play?vs=<code>`. The code packs the day, the
 * sender's name and a game-specific byte payload (their run, not just a number, so it can be
 * replayed and checked) behind a version and a checksum. Links are untrusted input: anything
 * malformed parses to null and the visitor simply gets the day's challenge.
 */
export interface Duel {
  /** Bump when the payload layout or a seed changes, so an old link never lies. */
  version: number;
  dateKey: string;
  /** Sender's name, possibly empty. */
  name: string;
  payload: Uint8Array;
}

export const DUEL_PARAM = 'vs';
export const MAX_DUEL_NAME_LENGTH = 16;
const MAX_CODE_LENGTH = 1200;

/** Keeps letters in any script; drops control characters, bidi overrides and extra spaces. */
export function cleanDuelName(raw: string): string {
  const visible = raw
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...visible].slice(0, MAX_DUEL_NAME_LENGTH).join('').trim();
}

function checksum(bytes: ArrayLike<number>): number {
  let sum = 7;
  for (let i = 0; i < bytes.length; i += 1) sum = (sum * 31 + bytes[i]) % 65521;
  return sum;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): Uint8Array | null {
  if (!/^[\w-]+$/.test(code) || code.length > MAX_CODE_LENGTH) return null;
  try {
    const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

export function encodeDuel({ version, dateKey, name, payload }: Duel): string {
  const day = findPlayDay(dateKey);
  if (!day) throw new Error(`Not a tournament day: ${dateKey}`);
  const nameBytes = new TextEncoder().encode(cleanDuelName(name));
  const body = [version, day.number, nameBytes.length, ...nameBytes, ...payload];
  const sum = checksum(body);
  return toBase64Url(Uint8Array.from([...body, sum >> 8, sum & 255]));
}

export function decodeDuel(code: string | null, version: number): Duel | null {
  const bytes = code ? fromBase64Url(code) : null;
  if (!bytes || bytes.length < 5 || bytes[0] !== version) return null;
  const body = bytes.subarray(0, -2);
  if (checksum(body) !== bytes[bytes.length - 2] * 256 + bytes[bytes.length - 1]) return null;
  const nameEnd = 3 + body[2];
  if (nameEnd > body.length) return null;
  const day = PLAY_DAYS.find((d) => d.number === body[1]);
  if (!day) return null;
  return {
    version,
    dateKey: day.dateKey,
    name: cleanDuelName(new TextDecoder().decode(body.subarray(3, nameEnd))),
    payload: body.slice(nameEnd),
  };
}

export function buildDuelUrl(origin: string, duel: Duel): string {
  return `${origin}/play?${DUEL_PARAM}=${encodeDuel(duel)}`;
}
