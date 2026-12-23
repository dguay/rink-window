import {
  GROUP_IDS,
  matchupAt,
  placeOf,
  summarize,
  teamName,
  winnerAt,
  type Picks,
} from './bracket';
import { flagDataUri, NATION_LOOKS } from './nations';
import { ownerTitle } from './words';

/** The shared picture: 4:5, so chat apps show it whole. */
export const PICTURE_WIDTH = 1080;
export const PICTURE_HEIGHT = 1350;

const DISPLAY = '"Barlow Condensed", "Helvetica Neue", Arial, sans-serif';
const TEXT = '"Source Sans 3", "Helvetica Neue", Arial, sans-serif';
const INK = '#0d1726';
const MUTED = '#475569';
const ICE = '#f4f7fb';
const RULE = '#cbd5e1';
const MARGIN = 48;

async function loadFlags(codes: readonly string[]): Promise<Map<string, HTMLImageElement>> {
  const entries = await Promise.all(
    codes.map(async (code) => {
      const image = new Image();
      image.src = flagDataUri(code);
      await image.decode();
      return [code, image] as const;
    })
  );
  return new Map(entries);
}

/** Draws finished picks to a PNG. Each font it uses is loaded first: a canvas does not wait. */
export async function drawPicture(picks: Picks, name: string): Promise<Blob> {
  const summary = summarize(picks);
  if (!summary) throw new Error('Only finished picks have a picture');
  const [flags] = await Promise.all([
    loadFlags([...picks.order.A, ...picks.order.B]),
    document.fonts.load(`800 40px ${DISPLAY}`, ownerTitle(name)),
    document.fonts.load(`600 32px ${DISPLAY}`),
    document.fonts.load(`600 24px ${TEXT}`),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_WIDTH;
  canvas.height = PICTURE_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  ctx.textBaseline = 'alphabetic';

  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    options: { color?: string; font?: string; weight?: number; align?: CanvasTextAlign; max?: number } = {}
  ) => {
    const { color = INK, font = DISPLAY, weight = 800, align = 'left', max } = options;
    let fitted = size;
    ctx.font = `${weight} ${fitted}px ${font}`;
    while (max && ctx.measureText(text).width > max && fitted > 14) {
      fitted -= 1;
      ctx.font = `${weight} ${fitted}px ${font}`;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  };
  const flag = (code: string, x: number, y: number, width: number) => {
    const height = (width * 2) / 3;
    ctx.drawImage(flags.get(code)!, x, y, width, height);
    ctx.strokeStyle = 'rgba(13, 23, 38, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, width, height);
  };

  ctx.fillStyle = ICE;
  ctx.fillRect(0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);

  // Champion: the winner's own colors and flag, the first thing a thumbnail shows.
  const heroHeight = 430;
  const look = NATION_LOOKS[summary.champion];
  // The tilted flag reaches furthest left beside the name (x 573), so the name shrinks to end here.
  const nameEdge = 540;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, PICTURE_WIDTH, heroHeight);
  ctx.clip();
  ctx.fillStyle = look.field;
  ctx.fillRect(0, 0, PICTURE_WIDTH, heroHeight);
  ctx.translate(870, 215);
  ctx.rotate((-10 * Math.PI) / 180);
  ctx.drawImage(flags.get(summary.champion)!, -270, -180, 720, 480);
  ctx.restore();
  write(ownerTitle(name), MARGIN, 84, 50, { color: look.ink, max: nameEdge - MARGIN });
  write('2027 World Juniors', MARGIN, 122, 28, { color: look.ink, font: TEXT, weight: 600 });
  write('Gold', MARGIN, 262, 44, { color: look.ink });
  write(teamName(summary.champion), MARGIN, 382, 132, { color: look.ink, max: 530 });

  // Medals
  const medalTop = heroHeight + 28;
  ([['Silver', summary.silver], ['Bronze', summary.bronze]] as const).forEach(([medal, code], i) => {
    const x = MARGIN + i * 500;
    flag(code, x, medalTop, 96);
    write(medal, x + 114, medalTop + 22, 25, { font: TEXT, weight: 600, color: MUTED });
    write(teamName(code), x + 114, medalTop + 62, 46, { max: 340 });
  });

  // Playoff games: winner in ink, loser muted. Re-seeding means no lines join the columns.
  const top = medalTop + 116;
  ctx.fillStyle = INK;
  ctx.fillRect(MARGIN, top - 20, PICTURE_WIDTH - 2 * MARGIN, 3);
  const game = (index: number, x: number, y: number) => {
    const matchup = matchupAt(picks, index)!;
    const winner = winnerAt(picks, index);
    matchup.forEach((code, side) => {
      const rowTop = y + side * 44;
      const won = code === winner;
      ctx.globalAlpha = won ? 1 : 0.55;
      flag(code, x, rowTop, 48);
      ctx.globalAlpha = 1;
      write(teamName(code), x + 62, rowTop + 27, 32, {
        color: won ? INK : MUTED,
        weight: won ? 800 : 600,
        max: 186,
      });
      write(placeOf(picks, code), x + 256, rowTop + 26, 22, { color: MUTED, font: TEXT, weight: 600 });
    });
  };
  const columns = [MARGIN, MARGIN + 346, MARGIN + 692];
  const heading = (text: string, x: number, y: number) => write(text, x, y, 34);
  heading('Quarterfinals', columns[0], top + 30);
  [1, 2, 3, 4].forEach((index, i) => game(index, columns[0], top + 52 + i * 106));
  heading('Semifinals', columns[1], top + 30);
  [5, 6].forEach((index, i) => game(index, columns[1], top + 52 + i * 106));
  heading('Relegation game', columns[1], top + 294);
  game(0, columns[1], top + 316);
  heading('Gold medal game', columns[2], top + 30);
  game(8, columns[2], top + 52);
  heading('Bronze medal game', columns[2], top + 188);
  game(7, columns[2], top + 210);

  // Group orders
  const groupTop = top + 520;
  ctx.fillStyle = RULE;
  ctx.fillRect(MARGIN, groupTop - 22, PICTURE_WIDTH - 2 * MARGIN, 2);
  GROUP_IDS.forEach((id, row) => {
    const y = groupTop + row * 68;
    write(`Group ${id}`, MARGIN, y + 32, 34);
    picks.order[id].forEach((code, i) => {
      const x = MARGIN + 130 + i * 174;
      write(String(i + 1), x, y + 31, 28, { color: MUTED });
      flag(code, x + 20, y + 5, 48);
      write(code, x + 78, y + 32, 32);
    });
  });

  // Footer
  ctx.fillStyle = INK;
  ctx.fillRect(0, PICTURE_HEIGHT - 76, PICTURE_WIDTH, 76);
  write('Make yours', MARGIN, PICTURE_HEIGHT - 27, 34, { color: '#ffffff' });
  write('worldjuniors.vercel.app/picks', PICTURE_WIDTH - MARGIN, PICTURE_HEIGHT - 28, 30, {
    color: '#ffffff',
    font: TEXT,
    weight: 600,
    align: 'right',
  });

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png')
  );
}
