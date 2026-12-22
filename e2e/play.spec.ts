import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { PLAY_COPY } from '../src/play/copy';

const ROOT_JS_BUDGET_BYTES = 510_000;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test.describe('/play frame', () => {
  test('the schedule links to the game once, on a 44px target, without loading its code', async ({ page }) => {
    const errors = watchErrors(page);
    const scripts: string[] = [];
    page.on('response', (res) => {
      if (/\/assets\/.*\.js$/.test(res.url())) scripts.push(path.basename(new URL(res.url()).pathname));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-05', { waitUntil: 'load' });
    const link = page.locator('header a[href="/play"]');
    await expect(link).toHaveCount(1);
    const box = (await link.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(390);

    const rootScripts = [...new Set(scripts)];
    const size = rootScripts.reduce((sum, name) => sum + fs.statSync(`dist/assets/${name}`).size, 0);
    expect(rootScripts.some((name) => name.startsWith('PlayPage'))).toBe(false);
    expect(size).toBeLessThanOrEqual(ROOT_JS_BUDGET_BYTES);

    await link.click();
    await expect(page.getByRole('heading', { level: 1, name: PLAY_COPY.name })).toBeVisible();
    await expect(page).toHaveTitle(PLAY_COPY.title);
    expect(errors).toEqual([]);
  });

  test('opens offline after only the schedule was visited', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.goto('/play?day=2027-01-01');
    await expect(page.getByTestId('play-day-2027-01-01')).toHaveAttribute('aria-current', 'date');
    expect(errors).toEqual([]);
    await context.close();
  });

  test('a broken duel link opens the current day instead of failing', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/play?vs=not-a-real-code');
    await expect(page.locator('.play-day[aria-current]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
