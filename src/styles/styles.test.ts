import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const STYLES_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOKENS = fs.readFileSync(path.join(STYLES_DIR, 'tokens.css'), 'utf8');
const APP_CSS = fs.readFileSync(path.join(STYLES_DIR, 'app.css'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(STYLES_DIR, '../../index.html'), 'utf8');
const SCREEN_CSS = APP_CSS.slice(0, APP_CSS.indexOf('@media print'));

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
}

describe('modular type scale', () => {
  it('defines exactly six steps with a 12px floor at every breakpoint', () => {
    const declarations = [...TOKENS.matchAll(/(--text-[\w-]+):\s*([^;]+);/g)];
    expect(new Set(declarations.map(([, name]) => name)).size).toBe(6);
    for (const [, name, value] of declarations) {
      expect(value, name).toMatch(/^[\d.]+rem$/);
      expect(parseFloat(value) * 16, name).toBeGreaterThanOrEqual(12);
    }
  });

  it('sizes every on-screen rule from the scale', () => {
    const sizes = [...SCREEN_CSS.matchAll(/(?<![\w-])font-size:\s*([^;]+);/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(50);
    // The root size anchors the rem scale; everything else goes through a token.
    expect(sizes.filter((v) => !/^var\(--text-(xs|sm|md|lg|xl|2xl)\)$/.test(v))).toEqual(['16px']);
    expect(SCREEN_CSS).not.toMatch(/(?<![\w-])font:\s/);
  });
});

describe('font preloads', () => {
  it('preloads the display weight the masthead and hero readouts render with', () => {
    const preloads = [...INDEX_HTML.matchAll(/<link\s[^>]*rel="preload"[^>]*>/g)].map(
      ([tag]) => tag.match(/href="([^"]+)"/)![1]
    );
    const heroWeights = ['.brand-title', '.rink-heading', '.results-title', '.game-puckdrop'].map(
      (selector) => {
        const body = ruleBody(APP_CSS, selector);
        expect(body, selector).toContain('font-family: var(--font-display)');
        return body.match(/font-weight:\s*(\d+)/)![1];
      }
    );
    expect(new Set(heroWeights).size).toBe(1);

    const face = TOKENS.split('@font-face').find(
      (block) =>
        block.includes('"Barlow Condensed"') &&
        block.includes(`font-weight: ${heroWeights[0]};`) &&
        block.includes('U+0000-00FF')
    )!;
    const displayFile = face.match(/url\("([^"]+)"\)/)![1];
    expect(preloads).toEqual([displayFile, '/fonts/source-sans-3-latin.woff2']);
  });
});

type Rgba = [number, number, number, number];

function darkToken(name: string): string {
  const value = ruleBody(TOKENS, ':root[data-theme="dark"]').match(
    new RegExp(`${name}:\\s*([^;]+);`)
  );
  expect(value, name).not.toBeNull();
  return value![1];
}

function parseColor(value: string): Rgba {
  const hex = value.match(/^#([\da-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255, 1];
  }
  const parts = value.match(/^rgba?\(([^)]+)\)$/)![1].split(',').map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

const dark = (name: string) => parseColor(darkToken(name));

function over(top: Rgba, base: Rgba): Rgba {
  const mix = (i: 0 | 1 | 2) => top[i] * top[3] + base[i] * (1 - top[3]);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('dark night-arena ice', () => {
  const page = dark('--bg-arena');
  const sheet = dark('--ice-sheet');
  // Brightest layer of each decorative gradient: the worst case for light marks on the ice.
  const brightest = (name: string) =>
    [...darkToken(name).matchAll(/rgba\([^)]+\)/g)]
      .map(([c]) => parseColor(c))
      .filter((c) => luminance(c) > 0.5)
      .sort((a, b) => b[3] - a[3])[0];
  const litSheet = over(brightest('--ice-floodlight'), over(brightest('--ice-zamboni-bands'), sheet));
  const veil = (c: Rgba) => over(dark('--ice-frost-veil'), c);
  const windowed = (c: Rgba) => over(dark('--ice-window-fill'), c);

  it('is a cool slate sheet, clearly lighter than the page, brightest inside the window', () => {
    expect(sheet[2]).toBeGreaterThan(sheet[0] + 20);
    expect(contrast(veil(sheet), page)).toBeGreaterThanOrEqual(1.5);
    expect(contrast(windowed(sheet), page)).toBeGreaterThanOrEqual(2);
    expect(luminance(windowed(sheet))).toBeGreaterThan(luminance(veil(sheet)));
  });

  it('keeps red and blue markings visible through the frost veil and inside the window', () => {
    for (const token of ['--ice-goal-line-opacity', '--ice-circle-opacity', '--ice-crease-opacity']) {
      expect(Number(darkToken(token)), token).toBe(1);
    }
    for (const token of ['--ice-line-red', '--ice-line-blue']) {
      const line = over(dark(token), litSheet);
      expect(contrast(veil(line), veil(litSheet)), `${token} outside`).toBeGreaterThanOrEqual(3);
      expect(contrast(windowed(line), windowed(litSheet)), `${token} inside`).toBeGreaterThanOrEqual(3);
    }
  });

  it('gives informative marks 3:1 against the ice they sit on', () => {
    const inside = windowed(litSheet);
    const outside = veil(litSheet);
    // Fitting trails draw at 92% and spilling trails at 62% in app.css.
    expect(contrast(over([...dark('--trail-fit').slice(0, 3), 0.92] as Rgba, inside), inside)).toBeGreaterThanOrEqual(3);
    expect(contrast(over([...dark('--trail-muted').slice(0, 3), 0.62] as Rgba, outside), outside)).toBeGreaterThanOrEqual(3);
    for (const token of [
      '--ice-window-border',
      '--puck-rubber-border',
      '--accent-cobalt',
      '--medal-border',
      '--now-marker-line',
    ]) {
      expect(contrast(dark(token), inside), `${token} inside`).toBeGreaterThanOrEqual(3);
      expect(contrast(dark(token), outside), `${token} outside`).toBeGreaterThanOrEqual(3);
    }
  });
});
