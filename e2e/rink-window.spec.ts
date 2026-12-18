import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseIcsEvent, parseIcsEvents } from '../src/lib/ics';

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 860 },
] as const;

const THEMES = ['dark', 'light'] as const;

test.describe('Rink Window public launch full 3x2x2 Playwright matrix', () => {
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`Case 1 Opening Night (${vp.name}, ${theme}) reveals only games that fit, snaps empty window, and exports valid .ics`, async ({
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
        // Default 4h window (11:15 AM to 3:15 PM) fits ONLY G01 (12:00 PM to 2:30 PM), NOT G02 (2:30 PM to 5:00 PM)
        await expect(page.getByTestId('results-heading')).toHaveText('1 game fits your window');
        await expect(page.getByTestId('game-card-g01')).toBeVisible();
        await expect(page.getByTestId('game-card-g02')).toHaveCount(0);

        if (vp.width <= 390) {
          const cardBox = await page.getByTestId('game-card-g01').boundingBox();
          expect(cardBox).not.toBeNull();
          expect(cardBox!.y).toBeLessThan(620);
        }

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

        const icsText = await readFile((await download.path())!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20261226T180000Z');
        expect(parsed.dtEnd).toBe('20261226T203000Z');
        expect(parsed.alarmTrigger).toBe('-PT15M');

        await expect(page.getByTestId('calendar-toast')).toContainText('Calendar file ready');

        const gcalHref = await page.getByTestId('gcal-btn-g01').getAttribute('href');
        expect(gcalHref).toContain('https://calendar.google.com/calendar/render?');
        expect(gcalHref).toContain('20261226T180000Z%2F20261226T203000Z');
        expect(errors).toEqual([]);
      });

      test(`Case 2 TBD Bracket Game (${vp.name}, ${theme}) renders clear TBD details, excludes overrunning QF, and exports valid .ics`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        page.on('pageerror', (err) => errors.push(String(err)));

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?tz=America/Edmonton&day=2027-01-02&theme=${theme}&duration=360`);

        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        // 6h window (9:15 AM to 3:15 PM) fits G21 (10:00-12:30) and G22 (12:00-2:30), excludes G23 (2:30-5:00)
        await expect(page.getByTestId('results-heading')).toHaveText('2 games fit your window');
        await expect(page.getByTestId('game-card-g21')).toContainText('Relegation Game');
        await expect(page.getByTestId('game-card-g22')).toContainText('Quarterfinal 1');
        await expect(page.getByTestId('game-card-g22')).toContainText('Teams set after Dec 31 standings');
        await expect(page.getByTestId('game-card-g23')).toHaveCount(0);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        const downloadPromise = page.waitForEvent('download');
        await page.getByTestId('ics-btn-g22').click();
        const download = await downloadPromise;
        const icsText = await readFile((await download.path())!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20270102T180000Z');
        expect(parsed.dtEnd).toBe('20270102T203000Z');
        expect(parsed.summary).toBe('WJC 2027 Quarterfinal 1 (Teams TBD)');
        expect(errors).toEqual([]);
      });

      test(`Case 3 Midnight Timezone Crossing (${vp.name}, ${theme}) renders Europe/Stockholm rollover unclipped and exports valid .ics`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        page.on('pageerror', (err) => errors.push(String(err)));

        await page.setViewportSize({ width: vp.width, height: vp.height });
        // Europe/Stockholm Dec 27 00:00 to 04:00 CET: fits G03 (12:00 AM to 2:30 AM), excludes G04 (2:30 AM to 5:00 AM)
        await page.goto(`/?tz=Europe/Stockholm&day=2026-12-27&theme=${theme}&start=0&duration=240`);

        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const rinkBox = await page.getByTestId('rink-surface').boundingBox();
        const midnightLabelBox = await page
          .locator('[data-game-id="g03"] .puck-label')
          .boundingBox();
        expect(rinkBox).not.toBeNull();
        expect(midnightLabelBox).not.toBeNull();
        expect(midnightLabelBox!.x).toBeGreaterThanOrEqual(rinkBox!.x);

        await expect(page.getByTestId('results-heading')).toHaveText('1 game fits your window');
        await expect(page.getByTestId('game-card-g03')).toBeVisible();
        await expect(page.getByTestId('game-card-g03')).toContainText('12:00 AM');
        await expect(page.getByTestId('game-card-g03')).toContainText('CET');
        await expect(page.getByTestId('game-card-g03')).toContainText('Dec 26, 5:00 PM in Edmonton');
        await expect(page.getByTestId('game-card-g03').getByTestId('midnight-crossing-badge')).toContainText(
          'Next day for you: Sun, Dec 27'
        );
        await expect(page.getByTestId('game-card-g04')).toHaveCount(0);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        const downloadPromise = page.waitForEvent('download');
        await page.getByTestId('ics-btn-g03').click();
        const download = await downloadPromise;
        const icsText = await readFile((await download.path())!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20261226T230000Z');
        expect(parsed.dtEnd).toBe('20261227T013000Z');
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
    expect(Math.abs(after!.width - before!.width)).toBeLessThan(3);
    expect(after!.x).toBeGreaterThan(before!.x + 15);
  });

  test('cold-start Jan 5 Gold Medal day scrolls active day into view at 390px and shows both medal games on Full day', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-05&theme=dark&duration=1440');
    await page.waitForTimeout(250);
    const jan5Box = await page.locator('[data-day-key="2027-01-05"]').boundingBox();
    expect(jan5Box).not.toBeNull();
    expect(jan5Box!.x).toBeGreaterThanOrEqual(0);
    expect(jan5Box!.x + jan5Box!.width).toBeLessThanOrEqual(395);

    await expect(page.getByTestId('game-card-g28')).toContainText('Bronze Medal Game');
    await expect(page.getByTestId('game-card-g29')).toContainText('Gold Medal Game');
  });

  test('360px calendar buttons never overflow or shift neighbor on confirmation, resize handles hit-test cleanly, and day 6 peeks at 390px', async ({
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

    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('ics-btn-g01').click();
    await dlPromise;
    await page.waitForTimeout(150);
    const gcalAfter = await gcalBtn.boundingBox();
    expect(gcalAfter).not.toBeNull();
    expect(gcalAfter!.x + gcalAfter!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width - 10);
    expect(Math.abs(gcalAfter!.x - gcalBefore!.x)).toBeLessThanOrEqual(1);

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

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');
    const chip6Box = await page.locator('[data-day-key="2026-12-31"]').boundingBox();
    expect(chip6Box).not.toBeNull();
    expect(chip6Box!.x).toBeLessThan(380);
  });

  test('keyboard ArrowRight and ArrowLeft navigate smoothly forward and backward without trapping at 4h or 2.5h', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');

    const sled = page.getByTestId('window-sled');
    await sled.focus();

    // Exact reproduction sequence from F-3: 4x ArrowRight from 11:15 AM (4h) snaps to G02 at 1:45 PM
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(page.getByTestId('game-card-g02')).toBeVisible();
    await expect(page.getByTestId('game-card-g01')).toHaveCount(0);

    // Stepping backward with ArrowLeft must escape G02 and return cleanly to G01
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('ArrowLeft');
    }
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(page.getByTestId('game-card-g02')).toHaveCount(0);

    // Switch to 2.5h (150m): ArrowRight jumps to G02, then ArrowLeft immediately returns to G01
    await page.getByRole('button', { name: '2.5h window' }).click();
    await sled.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('game-card-g02')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
  });

  test('360px rest day renders cleanly and UI contains zero em dashes or middle dots', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-01&theme=dark');

    await expect(page.getByTestId('empty-window-card')).toBeVisible();
    const btnYs = await page.locator('.duration-btn').evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().y))
    );
    expect(new Set(btnYs).size).toBe(1);

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark&duration=1440');
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('—');
    expect(bodyText).not.toContain('·');
  });

  test('duration trails mark fitting and spilling games accurately and mobile compact puck labels stay visible', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    await expect(
      page.locator('[data-trail-game-id="g01"][data-in-window="true"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-trail-game-id="g02"][data-in-window="false"]')
    ).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('[data-game-id="g01"] .puck-matchup-mini')).toBeVisible();
    await expect(page.locator('[data-game-id="g01"] .puck-matchup-compact')).toBeVisible();
    await expect(page.locator('[data-game-id="g01"] .puck-matchup-compact')).toHaveText('CZE/NOR');
  });

  test('rest day shows rest heading, disables duration presets, and jumps to Jan 2 via rink rest button', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-01&theme=light');

    await expect(page.getByTestId('window-readout')).toHaveText('Rest day (no games scheduled)');
    const durationBtns = page.locator('.duration-btn');
    const count = await durationBtns.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i += 1) {
      await expect(durationBtns.nth(i)).toBeDisabled();
    }

    await page.getByTestId('rink-rest-btn').click();
    await expect(page.locator('[data-day-key="2027-01-02"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('game-card-g21')).toBeVisible();
  });

  test('DayStrip exposes WAI-ARIA tablist and tabpanel semantics with ArrowRight keyboard navigation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const tablist = page.getByRole('tablist', { name: 'Tournament dates' });
    await expect(tablist).toBeVisible();
    const tabpanel = page.getByRole('tabpanel');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'day-tab-2026-12-26');

    const day1Tab = page.locator('#day-tab-2026-12-26');
    await expect(day1Tab).toHaveAttribute('role', 'tab');
    await expect(day1Tab).toHaveAttribute('aria-selected', 'true');
    await day1Tab.focus();
    await page.keyboard.press('ArrowRight');

    const day2Tab = page.locator('#day-tab-2026-12-27');
    await expect(day2Tab).toHaveAttribute('aria-selected', 'true');
    await expect(day2Tab).toBeFocused();
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'day-tab-2026-12-27');
  });

  test('timezone and selected day persist across page reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    await page.getByTestId('timezone-select').selectOption('Europe/Stockholm');
    await page.locator('[data-day-key="2026-12-28"]').click();

    await expect(page.getByTestId('timezone-select')).toHaveValue('Europe/Stockholm');
    await expect(page.locator('[data-day-key="2026-12-28"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await page.reload();

    await expect(page.getByTestId('timezone-select')).toHaveValue('Europe/Stockholm');
    await expect(page.locator('[data-day-key="2026-12-28"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  test('Europe/Stockholm shows SF + Bronze and Gold stage markers and Ends at midnight badge on G06', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&duration=1440&theme=light');

    await expect(page.locator('[data-day-key="2027-01-05"]')).toContainText('SF + Bronze');
    await expect(page.locator('[data-day-key="2027-01-06"]')).toContainText('Gold');
    await expect(
      page.getByTestId('game-card-g06').getByTestId('midnight-crossing-badge')
    ).toContainText('Ends at midnight');
  });

  test('multi-game batch .ics export on Full Day downloads a valid 4-event calendar file', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&theme=light');

    const batchBtn = page.getByTestId('batch-ics-btn');
    await expect(batchBtn).toContainText('Add all 4 games (.ics)');

    const downloadPromise = page.waitForEvent('download');
    await batchBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('wjc2027-2026-12-26-4-games.ics');

    const icsText = await readFile((await download.path())!, 'utf8');
    const events = parseIcsEvents(icsText);
    expect(events).toHaveLength(4);
    expect(events.every((ev) => ev.alarmTrigger === '-PT15M')).toBe(true);
  });

  test('team highlighter marks matching days and game cards without hiding other fitting games', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&theme=light');

    await page.getByTestId('nation-select').selectOption('SWE');

    await expect(page.locator('[data-day-key="2026-12-26"]')).toHaveAttribute(
      'data-nation-match',
      'true'
    );
    await expect(page.getByTestId('game-card-g02')).toHaveAttribute('data-highlighted', 'true');
    // Other fitting games remain visible (highlight, do not hide)
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(page.getByTestId('game-card-g03')).toBeVisible();
    await expect(page.getByTestId('game-card-g04')).toBeVisible();
  });

  test('guide drawer has no dangling aria-controls, transfers focus, never overlaps rink, and closes on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const helpBtn = page.getByTestId('rink-help-btn');
    await expect(helpBtn).not.toHaveAttribute('aria-controls');
    await helpBtn.click();

    const drawer = page.getByTestId('rink-help-popover');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute('role', 'dialog');
    await expect(helpBtn).toHaveAttribute('aria-controls', 'rink-help-popover');

    // Focus must move inside the guide dialog
    const focusInsideDrawer = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="rink-help-popover"]');
      return Boolean(dialog && document.activeElement && dialog.contains(document.activeElement));
    });
    expect(focusInsideDrawer).toBe(true);

    // Drawer must not overlap the rink surface
    const drawerBox = await drawer.boundingBox();
    const rinkBox = await page.getByTestId('rink-surface').boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(rinkBox).not.toBeNull();
    expect(drawerBox!.y + drawerBox!.height).toBeLessThanOrEqual(rinkBox!.y + 1);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('—');
    expect(bodyText).not.toContain('·');

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(helpBtn).not.toHaveAttribute('aria-controls');
    await expect(helpBtn).toBeFocused();
  });

  test('DayStrip exposes descriptive aria-labels on Rest Day and active game days', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    await expect(page.locator('#day-tab-2027-01-01')).toHaveAttribute(
      'aria-label',
      /Friday, January 1.*Rest day/i
    );
    await expect(page.locator('#day-tab-2026-12-26')).toHaveAttribute(
      'aria-label',
      /Saturday, December 26.*4 games.*Open/i
    );
  });

  test('focusing window sled causes 0px vertical layout shift on results-section', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const results = page.locator('.results-section');
    const before = await results.boundingBox();
    expect(before).not.toBeNull();

    // Use keyboard Tab / focus so :focus-visible engages
    await page.getByTestId('window-sled').focus();
    await page.waitForTimeout(80);

    const after = await results.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.y - before!.y)).toBe(0);
  });

  test('360px CalendarPlus icon renders uncrushed (>=14px) and 390px staggered puck labels have 0px vertical overlap', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const iconBox = await page.locator('[data-testid="ics-btn-g01"] svg').boundingBox();
    expect(iconBox).not.toBeNull();
    expect(iconBox!.width).toBeGreaterThanOrEqual(14);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const overlapPx = await page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('.puck-label')).map((el) =>
        el.getBoundingClientRect()
      );
      let maxOverlap = 0;
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          const a = labels[i];
          const b = labels[j];
          const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (xOverlap > 0 && yOverlap > 0) {
            maxOverlap = Math.max(maxOverlap, yOverlap);
          }
        }
      }
      return maxOverlap;
    });
    expect(overlapPx).toBe(0);
  });

  test('Undo button appears after magnetic snap and restores previous window', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light&start=960&duration=240');

    const initialReadout = await page.getByTestId('window-readout').innerText();
    const rink = page.getByTestId('rink-surface');
    const box = await rink.boundingBox();
    expect(box).not.toBeNull();

    // Drag into empty early morning slot -> snaps to G01 at 12:00 PM
    await page.mouse.move(box!.x + box!.width * 0.14, box!.y + box!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.16, box!.y + box!.height * 0.5, { steps: 4 });
    await page.mouse.up();

    const undoBtn = page.getByTestId('undo-snap-btn');
    await expect(undoBtn).toBeVisible();
    await expect(page.getByTestId('game-card-g01')).toBeVisible();

    await undoBtn.click();
    await expect(page.getByTestId('window-readout')).toHaveText(initialReadout);
    await expect(undoBtn).toHaveCount(0);
  });

  test('team highlight SWE off-day cue jumps to next SWE game, clears cleanly, and never dims TBD playoff day', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-28&theme=light');

    await page.getByTestId('nation-select').selectOption('SWE');
    await expect(page.getByTestId('nation-offday-cue')).toContainText('Sweden');
    await expect(page.locator('[data-day-key="2027-01-02"]')).not.toHaveAttribute(
      'data-nation-dim',
      'true'
    );

    await page.getByTestId('nation-jump-btn').click();
    await expect(page.locator('[data-day-key="2026-12-29"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('game-card-g14')).toHaveAttribute('data-highlighted', 'true');

    await page.getByTestId('nation-clear-btn').click();
    await expect(page.getByTestId('nation-select')).toHaveValue('');
    await expect(page.getByTestId('nation-clear-btn')).toHaveCount(0);
  });

  test('Full Day ArrowRight narrows to 4h window and all key views have zero em dashes or middle dots', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&theme=light');

    const sled = page.getByTestId('window-sled');
    await expect(sled).toHaveAttribute('data-full-day', 'true');
    await sled.focus();
    await page.keyboard.press('ArrowRight');

    await expect(sled).toHaveAttribute('data-full-day', 'false');
    await expect(page.getByRole('button', { name: '4h window' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    const urlsToVerify = [
      '/?tz=America/Edmonton&day=2026-12-26&theme=light',
      '/?tz=America/Edmonton&day=2026-12-26&theme=dark&duration=1440',
      '/?tz=America/Edmonton&day=2027-01-01&theme=light',
    ];
    for (const url of urlsToVerify) {
      await page.goto(url);
      await page.getByTestId('rink-help-btn').click();
      const text = await page.locator('body').innerText();
      expect(text).not.toContain('—');
      expect(text).not.toContain('·');
    }
  });
});
