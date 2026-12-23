import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { PICKS_COPY } from '../src/picks/copy';

const ROOT_JS_BUDGET_BYTES = 510_000;
const STORAGE_KEY = 'rink-window-picks';
const A = ['SWE', 'USA', 'FIN', 'SVK', 'GER'];
const B = ['CAN', 'CZE', 'SUI', 'LAT', 'NOR'];
/** Canada over Switzerland for gold, Sweden bronze, Norway relegated. */
const SIDES = [0, 0, 1, 0, 0, 1, 0, 0, 1];
const CODE = '2etgdm';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** Opens /picks with picks already made in this browser. */
async function openWith(page: Page, saved: { a: readonly string[]; b: readonly string[]; s: readonly number[]; name?: string }, url = '/picks') {
  await page.goto('/picks');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify({ name: '', ...saved })]);
  await page.goto(url);
}
const FINISHED = { a: A, b: B, s: SIDES };

async function pickAll(page: Page, pick: (testId: string) => Promise<void>) {
  for (const [group, order] of [['A', A], ['B', B]] as const) {
    await expect(page.getByTestId(`group-${group}`)).toBeVisible();
    for (const [i, code] of order.slice(0, 4).entries()) {
      await pick(`team-${code}`);
      await expect(page.getByTestId(`team-${code}`)).toHaveText(new RegExp(`^${i + 1}`));
    }
  }
  const winners = ['GER', 'SWE', 'SUI', 'CAN', 'CZE', 'SUI', 'CAN', 'SWE', 'CAN'];
  const titles = [
    'Relegation game',
    ...[1, 2, 3, 4].map((n) => `Quarterfinal ${n} of 4`),
    'Semifinal 1 of 2',
    'Semifinal 2 of 2',
    'Bronze medal game',
    'Gold medal game',
  ];
  for (const [i, code] of winners.entries()) {
    await expect(page.getByTestId('picks-title')).toHaveText(titles[i]);
    await pick(`team-${code}`);
  }
  await expect(page.getByTestId('picks-title')).toHaveText('Your picks are in');
}

test.describe('/picks page', () => {
  test('the schedule links to it once, on a 44px target, without loading its code', async ({ page }) => {
    const errors = watchErrors(page);
    const scripts: string[] = [];
    page.on('response', (res) => {
      if (/\/assets\/.*\.js$/.test(res.url())) scripts.push(path.basename(new URL(res.url()).pathname));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-05', { waitUntil: 'load' });
    const link = page.locator('header a[href="/picks"]');
    await expect(link).toHaveCount(1);
    const box = (await link.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(390);

    const rootScripts = [...new Set(scripts)];
    const size = rootScripts.reduce((sum, name) => sum + fs.statSync(`dist/assets/${name}`).size, 0);
    expect(rootScripts.some((name) => name.startsWith('PicksPage'))).toBe(false);
    expect(size).toBeLessThanOrEqual(ROOT_JS_BUDGET_BYTES);

    await link.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Group A' })).toBeVisible();
    await expect(page).toHaveTitle(PICKS_COPY.title);
    expect(errors).toEqual([]);
  });

  test('taps through both groups and nine games to a shareable picture and link', async ({ page, context }) => {
    const errors = watchErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/picks');
    await pickAll(page, (id) => page.getByTestId(id).click());

    await page.getByTestId('picks-name').fill('Sam');
    const picture = page.getByTestId('picks-picture');
    await expect(picture).toHaveJSProperty('naturalWidth', 1080);
    await expect(picture).toHaveJSProperty('naturalHeight', 1350);

    await page.getByTestId('copy-link').click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('Canada gold, Switzerland silver, Sweden bronze');
    expect(text).toContain(`/picks?p=${CODE}&by=Sam`);

    const download = page.waitForEvent('download');
    await page.getByTestId('save-picture').click();
    expect((await download).suggestedFilename()).toBe('my-2027-world-juniors-picks.png');
    expect(errors).toEqual([]);
  });

  test('works from the keyboard alone', async ({ page }) => {
    await page.goto('/picks');
    await pickAll(page, async (id) => {
      const target = page.getByTestId(id);
      for (let i = 0; i < 12 && !(await target.evaluate((el) => el === document.activeElement)); i += 1) {
        await page.keyboard.press('Tab');
      }
      await expect(target).toBeFocused();
      await page.keyboard.press('Enter');
    });
  });

  test('undo takes back one tap, even while the last one is still settling', async ({ page }) => {
    await openWith(page, { a: A.slice(0, 3), b: [], s: [] });
    await expect(page.getByTestId('picks-question')).toHaveText('Who gets the last playoff spot?');
    // Both clicks in one go: the undo has to land inside the moment the fourth tap is held.
    await page.evaluate(async () => {
      const tap = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click();
      tap('team-SVK');
      await new Promise((resolve) => setTimeout(resolve, 60));
      tap('undo');
    });
    await page.waitForTimeout(700);
    await expect(page.getByTestId('picks-question')).toHaveText('Who finishes third?');
    await expect(page.getByTestId('team-SVK')).toHaveAttribute('data-state', 'open');

    await openWith(page, { a: A, b: B, s: [0] });
    await expect(page.getByTestId('picks-title')).toHaveText('Quarterfinal 1 of 4');
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('picks-title')).toHaveText('Relegation game');
  });

  test('a double tap picks one game only, and a reload resumes there', async ({ page }) => {
    await openWith(page, { a: A, b: B, s: [] });
    await page.getByTestId('team-GER').dblclick();
    await expect(page.getByTestId('picks-title')).toHaveText('Quarterfinal 1 of 4');
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByTestId('picks-title')).toHaveText('Quarterfinal 1 of 4');
  });

  test('a friend opens the link, makes their own picks, and sees both side by side', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/picks?p=${CODE}&by=Sam`);
    await expect(page.getByTestId('picks-title')).toHaveText('Sam’s picks');
    await expect(page.getByTestId('picks-picture')).toBeVisible();
    await expect(page.getByRole('figure')).toContainText('Gold: Canada. Silver: Switzerland. Bronze: Sweden.');
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

    await page.getByTestId('make-mine').click();
    for (const code of ['FIN', 'SWE', 'USA', 'SVK', 'CAN', 'CZE', 'SUI', 'LAT']) await page.getByTestId(`team-${code}`).click();
    for (let left = 9; left > 0; left -= 1) {
      const title = await page.getByTestId('picks-title').textContent();
      await page.getByTestId('duel').getByRole('button').first().click();
      await expect(page.getByTestId('picks-title')).not.toHaveText(title!);
    }
    await expect(page.getByTestId('comparison')).toBeVisible();
    await expect(page.getByTestId('picks-title')).toHaveText(/You.*Sam/);
    expect(errors).toEqual([]);
  });

  test('a friend’s link compares with finished picks and never replaces them', async ({ page }) => {
    const mine = { a: ['USA', 'SWE', 'FIN', 'SVK', 'GER'], b: B, s: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
    await openWith(page, mine, `/picks?p=${CODE}&by=Sam`);
    await expect(page.getByTestId('comparison')).toBeVisible();
    await page.goto('/picks');
    await expect(page.getByTestId('comparison')).toHaveCount(0);
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
    expect(saved).toMatchObject(mine);
  });

  test('your own link shows your picks, and a damaged link starts normally', async ({ page }) => {
    await openWith(page, { ...FINISHED, name: 'Sam' }, `/picks?p=${CODE}&by=Sam`);
    await expect(page.getByTestId('picks-title')).toHaveText('Your picks are in');
    await expect(page.getByTestId('comparison')).toHaveCount(0);

    const errors = watchErrors(page);
    await page.evaluate(() => localStorage.clear());
    await page.goto('/picks?p=2etgdn&by=Sam');
    await expect(page.getByTestId('picks-title')).toHaveText('Group A');
    expect(errors).toEqual([]);
  });

  test('a refused clipboard leaves the link on screen to copy by hand', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
      document.execCommand = () => false;
    });
    await openWith(page, FINISHED);
    await page.getByTestId('copy-link').click();
    await expect(page.getByTestId('copy-link-manual').getByRole('textbox')).toHaveValue(new RegExp(`/picks\\?p=${CODE}`));
  });

  test('shares the picture and the link through the phone’s share sheet', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.canShare = () => true;
      navigator.share = async (data) => {
        (window as unknown as { shared: unknown }).shared = { text: data!.text, type: data!.files![0].type };
      };
    });
    await openWith(page, FINISHED);
    await page.getByTestId('share-btn').click();
    const shared = await page.evaluate(() => (window as unknown as { shared: { text: string; type: string } }).shared);
    expect(shared.type).toBe('image/png');
    expect(shared.text).toContain(`/picks?p=${CODE}`);
  });

  test('copies the picture itself, and says what to do when the browser refuses', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openWith(page, FINISHED);
    await page.getByTestId('copy-picture').click();
    await expect(page.getByTestId('copy-picture')).toHaveText('Picture copied');
    const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => [...item.types]));
    expect(types).toContain('image/png');

    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.reload();
    await page.getByTestId('copy-picture').click();
    await expect(page.getByTestId('wrap')).toContainText('Press and hold it to copy, or save it.');
  });

  for (const [where, saved, title] of [
    ['the finish', FINISHED, 'Your picks are in'],
    ['the middle of a run', { a: A, b: B, s: [0, 0] }, 'Quarterfinal 2 of 4'],
  ] as const) {
    test(`reset from ${where} clears everything, and undo brings it back`, async ({ page }) => {
      await openWith(page, saved);
      await expect(page.getByTestId('picks-title')).toHaveText(title);
      await page.getByTestId('reset').click();
      await expect(page.getByTestId('picks-question')).toHaveText('Cleared. Who finishes first?');
      await expect(page.getByTestId('picks-title')).toBeFocused();
      await expect(page.getByTestId('reset')).toHaveCount(0);
      await page.getByRole('button', { name: 'Undo the reset' }).click();
      await expect(page.getByTestId('picks-title')).toHaveText(title);

      await page.getByTestId('reset').click();
      await page.getByTestId('team-FIN').click();
      await page.reload();
      await expect(page.getByTestId('team-FIN')).toHaveText(/^1/);
      await expect(page.getByTestId('picks-question')).toHaveText('Who finishes second?');
    });
  }

  test('opens offline after only the schedule was visited', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.goto(`/picks?p=${CODE}`);
    await expect(page.getByTestId('picks-title')).toHaveText('Your friend’s picks');
    await expect(page.getByTestId('picks-picture')).toHaveJSProperty('naturalWidth', 1080);
    expect(errors).toEqual([]);
    await context.close();
  });

  for (const [width, height] of [[320, 568], [390, 664], [844, 390], [1280, 860]]) {
    test(`fits ${width}x${height} with 44px targets and even halves`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const states = [
        { a: A.slice(0, 3), b: [], s: [] },
        { a: A, b: B, s: [0, 0] },
        FINISHED,
      ];
      for (const [i, state] of states.entries()) {
        await openWith(page, state);
        await expect(page.getByTestId('picks-title')).toBeVisible();
        const layout = await page.evaluate(() => ({
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          overflowY: document.documentElement.scrollHeight - window.innerHeight,
          small: [...document.querySelectorAll('button, a, input')]
            .map((el) => ({ id: el.outerHTML.slice(0, 80), box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width < 44 || box.height < 44)
            .map(({ id }) => id),
          halves: [...document.querySelectorAll('.team-duel .team-band')].map((el) => {
            const box = el.getBoundingClientRect();
            return Math.round(box.width * box.height);
          }),
        }));
        expect(layout.overflowX).toBeLessThanOrEqual(0);
        expect(layout.small).toEqual([]);
        if (i < 2) expect(layout.overflowY).toBeLessThanOrEqual(0);
        if (i === 1) expect(Math.abs(layout.halves[0] / layout.halves[1] - 1)).toBeLessThan(0.02);
      }
    });
  }

  test('reduced motion keeps every pick working without movement', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWith(page, { a: A, b: B, s: [] });
    const duration = await page.getByTestId('team-GER').evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(Number.parseFloat(duration)).toBeLessThan(0.01);
    await page.getByTestId('team-GER').click();
    await expect(page.getByTestId('picks-title')).toHaveText('Quarterfinal 1 of 4');
  });
});
