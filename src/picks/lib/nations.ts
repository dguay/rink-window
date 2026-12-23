/**
 * Flag artwork and the field color each nation fills its half of the screen with. The same SVG
 * text draws the page and the shared picture. `ink` on `field` is at least 4.5:1 (tested).
 */
export interface NationLook {
  field: string;
  ink: string;
  /** Where the flag's emblem or cross sits, as a share of its width: kept in view on narrow fields. */
  focus: number;
}

export const NATION_LOOKS: Record<string, NationLook> = {
  CAN: { field: '#d80621', ink: '#ffffff', focus: 0.5 },
  CZE: { field: '#11457e', ink: '#ffffff', focus: 0.36 },
  FIN: { field: '#f4f7fb', ink: '#002f6c', focus: 0.38 },
  GER: { field: '#15171c', ink: '#ffce00', focus: 0.5 },
  LAT: { field: '#9d2235', ink: '#ffffff', focus: 0.5 },
  NOR: { field: '#00205b', ink: '#ffffff', focus: 0.38 },
  SVK: { field: '#0b4ea2', ink: '#ffffff', focus: 0.3 },
  SWE: { field: '#fecc00', ink: '#003f66', focus: 0.38 },
  SUI: { field: '#da291c', ink: '#ffffff', focus: 0.5 },
  USA: { field: '#2a2a56', ink: '#ffffff', focus: 0.34 },
};

const rect = (x: number, y: number, w: number, h: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;

/**
 * Nordic crosses share one construction. The cross is the base and the corners go on top, so a cross
 * in the field's own color runs into it without a seam when the flag is rotated.
 */
function nordic(field: string, cross: string, inner?: string): string {
  const corners = (x: number, y: number, right: number, bottom: number, fill: string) =>
    [
      rect(0, 0, x, y, fill),
      rect(right, 0, 90 - right, y, fill),
      rect(0, bottom, x, 60 - bottom, fill),
      rect(right, bottom, 90 - right, 60 - bottom, fill),
    ].join('');
  return [
    rect(0, 0, 90, 60, inner ?? cross),
    inner ? corners(30, 26, 38, 34, cross) : '',
    corners(26, 22, 42, 38, field),
  ].join('');
}

function star(cx: number, cy: number, r: number): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 === 0 ? r : r * 0.382;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  });
  return `<polygon points="${points.join(' ')}" fill="#fff"/>`;
}

function usa(): string {
  const stripe = 60 / 13;
  const stripes = Array.from({ length: 7 }, (_, i) => rect(0, i * 2 * stripe, 90, stripe, '#b22234'));
  const canton = { w: 40, h: 7 * stripe };
  const stars: string[] = [];
  for (let row = 0; row < 9; row += 1) {
    const offset = row % 2;
    for (let col = 0; col < 6 - offset; col += 1) {
      stars.push(
        star((canton.w / 12) * (1 + 2 * col + offset), (canton.h / 10) * (row + 1), 1.35)
      );
    }
  }
  return [rect(0, 0, 90, 60, '#fff'), ...stripes, rect(0, 0, canton.w, canton.h, '#3c3b6e'), ...stars].join('');
}

const MAPLE_LEAF =
  'm4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z';

/** Artwork inside a 90 by 60 box. */
const FLAGS: Record<string, string> = {
  CAN: `${rect(0, 0, 90, 60, '#d80621')}${rect(21, 0, 48, 60, '#fff')}<path transform="translate(-15 0) scale(.0125)" d="${MAPLE_LEAF}" fill="#d80621"/>`,
  CZE: `${rect(0, 0, 90, 60, '#11457e')}<polygon points="0,0 90,0 90,30 45,30" fill="#fff"/><polygon points="0,60 90,60 90,30 45,30" fill="#d7141a"/>`,
  FIN: nordic('#fff', '#002f6c'),
  GER: `${rect(0, 0, 90, 20, '#000')}${rect(0, 20, 90, 20, '#dd0000')}${rect(0, 40, 90, 20, '#ffce00')}`,
  LAT: `${rect(0, 0, 90, 60, '#9d2235')}${rect(0, 24, 90, 12, '#fff')}`,
  NOR: nordic('#ba0c2f', '#fff', '#00205b'),
  SVK: `${rect(0, 0, 90, 20, '#fff')}${rect(0, 20, 90, 20, '#0b4ea2')}${rect(0, 40, 90, 20, '#ee1c25')}<path d="M12 13h30v19c0 9-7 14-15 17-8-3-15-8-15-17z" fill="#ee1c25" stroke="#fff" stroke-width="2.4"/><path d="M15 38c1-3 4-4 6-3 1-3 4-4 6-4s5 1 6 4c2-1 5 0 6 3-3 4-7 7-12 8.700-5-1.700-9-4.700-12-8.700z" fill="#0b4ea2"/><path d="M25.500 35V28h-6v-3h6v-3.500h-4.500v-3h4.500V15h3v3.500H33v3h-4.500V25h6v3h-6v7z" fill="#fff"/>`,
  SWE: nordic('#006aa7', '#fecc00'),
  SUI: `${rect(0, 0, 90, 60, '#da291c')}${rect(39, 12, 12, 36, '#fff')}${rect(27, 24, 36, 12, '#fff')}`,
  USA: usa(),
};

export function flagSvg(code: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 60" width="900" height="600">${FLAGS[code] ?? rect(0, 0, 90, 60, '#475569')}</svg>`;
}

export function flagDataUri(code: string): string {
  return `data:image/svg+xml,${encodeURIComponent(flagSvg(code))}`;
}
