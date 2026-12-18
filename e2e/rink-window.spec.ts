import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseIcsEvent } from '../src/lib/ics';

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 860 },
] as const;

const THEMES = ['dark', 'light'] as const;

test.describe('Rink Window public launch E2E verification', () => {
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`cold start Opening Night (${vp.name}, ${theme}) renders above the fold, magnetically snaps empty window, and exports valid .ics`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        page.on('pageerror', (err) => errors.push(String(err)));

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?tz=America/Edmonton&day=2026-12-26&theme=${theme}`);

        await expect(page.getByRole('heading', { name: 'Rink Window' })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByTestId('game-card-g01')).toBeVisible();
        await expect(page.getByTestId('game-card-g01')).toContainText('Czechia');
        await expect(page.getByTestId('game-card-g01')).toContainText('Norway');

        // Verify mobile above-the-fold payoff
        if (vp.width <= 390) {
          const cardBox = await page.getByTestId('game-card-g01').boundingBox();
          expect(cardBox).not.toBeNull();
          expect(cardBox!.y).toBeLessThan(620);
        }

        // Confirm zero horizontal overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        // Drag into empty early morning slot and release -> magnetic snap to 12:00 PM CZE vs NOR
        const rink = page.getByTestId('rink-surface');
        const box = await rink.boundingBox();
        expect(box).not.toBeNull();

        await page.mouse.move(box!.x + box!.width * 0.16, box!.y + box!.height * 0.5);
        await page.mouse.down();
        await page.mouse.move(box!.x + box!.width * 0.18, box!.y + box!.height * 0.5, {
          steps: 4,
        });
        await page.mouse.up();

        await expect(page.getByTestId('snap-feedback')).toContainText('Snapped to next puck drop');
        await expect(page.getByTestId('game-card-g01')).toBeVisible();

        // One-tap .ics download & RFC 5545 verification
        const downloadPromise = page.waitForEvent('download');
        await page.getByTestId('ics-btn-g01').click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe('wjc2027-g01-cze-vs-nor.ics');

        const downloadedPath = await download.path();
        expect(downloadedPath).toBeTruthy();
        const icsText = await readFile(downloadedPath!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20261226T180000Z');
        expect(parsed.dtEnd).toBe('20261226T203000Z');
        expect(parsed.alarmTrigger).toBe('-PT15M');

        await expect(page.getByTestId('calendar-toast')).toContainText('Calendar file ready');

        // Verify Google Calendar link integrity
        const gcalHref = await page.getByTestId('gcal-btn-g01').getAttribute('href');
        expect(gcalHref).toContain('https://calendar.google.com/calendar/render?');
        expect(gcalHref).toContain('20261226T180000Z%2F20261226T203000Z');

        expect(errors).toEqual([]);
      });
    }
  }

  test('dragging center of 4h window at 360px moves the window instead of resizing it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark&start=720&duration=240');

    const sled = page.getByTestId('window-sled');
    const before = await sled.boundingBox();
    expect(before).not.toBeNull();

    await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
    await page.mouse.down();
    await page.mouse.move(before!.x + before!.width / 2 + 42, before!.y + before!.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
    await page.waitForTimeout(350);

    const after = await sled.boundingBox();
    expect(after).not.toBeNull();
    // Width must stay unchanged (moved, not resized)
    expect(Math.abs(after!.width - before!.width)).toBeLessThan(3);
    expect(after!.x).toBeGreaterThan(before!.x + 15);
  });

  test('cold start TBD bracket game (Jan 2 Quarterfinals and Jan 5 Gold Medal) renders clear TBD copy, scrolls active day into view, and exports valid .ics', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-02&theme=dark&duration=360');

    await expect(page.getByTestId('game-card-g21')).toContainText('Relegation Game');
    await expect(page.getByTestId('game-card-g22')).toContainText('Quarterfinal 1');
    await expect(page.getByTestId('game-card-g22')).toContainText('Teams set after Dec 31 standings');

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('ics-btn-g22').click();
    const download = await downloadPromise;
    const icsText = await readFile((await download.path())!, 'utf8');
    const parsed = parseIcsEvent(icsText);
    expect(parsed.dtStart).toBe('20270102T180000Z');
    expect(parsed.summary).toBe('WJC 2027 Quarterfinal 1 (Teams TBD)');

    // Cold-start Jan 5 at 390px mobile: active day chip must auto-scroll into viewport!
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-05&theme=dark&duration=1440');
    await page.waitForTimeout(250);
    const jan5Box = await page.locator('[data-day-key="2027-01-05"]').boundingBox();
    expect(jan5Box).not.toBeNull();
    expect(jan5Box!.x).toBeGreaterThanOrEqual(0);
    expect(jan5Box!.x + jan5Box!.width).toBeLessThanOrEqual(395);

    await expect(page.getByTestId('game-card-g28')).toContainText('Bronze Medal Game');
    await expect(page.getByTestId('game-card-g29')).toContainText('Gold Medal Game');
    expect(errors).toEqual([]);
  });

  test('cold start midnight timezone crossing (Europe/Stockholm) keeps midnight puck unclipped and shows clear rollover copy', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&theme=dark&start=0&duration=240');

    // Verify 12:00 AM puck and its label are NOT clipped at left board
    const rinkBox = await page.getByTestId('rink-surface').boundingBox();
    const midnightLabelBox = await page
      .locator('[data-game-id="g03"] .puck-label')
      .boundingBox();
    expect(rinkBox).not.toBeNull();
    expect(midnightLabelBox).not.toBeNull();
    expect(midnightLabelBox!.x).toBeGreaterThanOrEqual(rinkBox!.x);

    await expect(page.getByTestId('game-card-g03')).toBeVisible();
    await expect(page.getByTestId('game-card-g03')).toContainText('12:00 AM');
    await expect(page.getByTestId('game-card-g03')).toContainText('CET');
    await expect(page.getByTestId('game-card-g03')).toContainText('Dec 26, 5:00 PM in Edmonton');
    await expect(page.getByTestId('game-card-g03').getByTestId('midnight-crossing-badge')).toContainText(
      'Next day for you: Sun, Dec 27'
    );

    await expect(page.getByTestId('game-card-g04')).toBeVisible();
    await expect(page.getByTestId('game-card-g04')).toContainText('2:30 AM');
    expect(errors).toEqual([]);
  });

  test('360px calendar buttons never overflow or shift neighbor on confirmation, and resize handles hit-test above pucks', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');

    const card = page.getByTestId('game-card-g01');
    const cardBox = await card.boundingBox();
    const gcalBtn = page.getByTestId('gcal-btn-g01');
    const gcalBefore = await gcalBtn.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(gcalBefore).not.toBeNull();
    expect(gcalBefore!.x + gcalBefore!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width - 10);

    // Trigger .ics download and verify zero overflow and zero neighbor button jump
    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('ics-btn-g01').click();
    await dlPromise;
    await page.waitForTimeout(150);
    const gcalAfter = await gcalBtn.boundingBox();
    expect(gcalAfter).not.toBeNull();
    expect(gcalAfter!.x + gcalAfter!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width - 10);
    expect(Math.abs(gcalAfter!.x - gcalBefore!.x)).toBeLessThanOrEqual(1);

    // Verify both resize handles hit-test cleanly to .resize-handle (never occluded by pucks)
    const hitResults = await page.evaluate(() => {
      return ['resize-left', 'resize-right'].map((tid) => {
        const el = document.querySelector(`[data-testid="${tid}"]`);
        if (!el) return 'missing';
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit?.closest(`[data-testid="${tid}"]`) ? 'ok' : hit?.className || 'other';
      });
    });
    expect(hitResults).toEqual(['ok', 'ok']);

    // Verify 390px day strip visibly peeks chip 6
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');
    const chip6Box = await page.locator('[data-day-key="2026-12-31"]').boundingBox();
    expect(chip6Box).not.toBeNull();
    expect(chip6Box!.x).toBeLessThan(380);
  });

  test('360px rest day renders cleanly without wrapped duration buttons or hidden banner', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-01&theme=dark');

    await expect(page.getByTestId('empty-window-card')).toBeVisible();
    const btnYs = await page.locator('.duration-btn').evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().y))
    );
    // All 5 duration buttons sit on the exact same single row
    expect(new Set(btnYs).size).toBe(1);
  });

  test('contains zero em dashes or middle dots in rendered UI copy', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark&duration=1440');
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('—');
    expect(bodyText).not.toContain('·');
  });
});
