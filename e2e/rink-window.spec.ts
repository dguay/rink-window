import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { buildGameEventUid, parseIcsEvent, parseIcsEvents } from '../src/lib/ics';
import {
  buildRobotsTxt,
  buildSitemapXml,
  ROBOTS_TXT_CONTENT_TYPE,
  SITEMAP_XML_CONTENT_TYPE,
} from '../src/lib/seo';
import { GAMES, TEAMS } from '../src/data/schedule';
import { PRERENDER_JS_CLASS, PRERENDER_OVERVIEW_ID } from '../src/lib/prerender';
import { SITE_DESCRIPTION, SITE_TITLE } from '../src/lib/site';
import { LANDING_PAGE_PATHS } from '../src/lib/landingRoutes';
import { getStaticFeedDefinitions } from '../src/lib/feeds';
import { createTimelineScale } from '../src/lib/timelineScale';

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 860 },
] as const;

const THEMES = ['dark', 'light'] as const;

/** Opening day in Edmonton starts at noon, so its empty night is folded up to 10 AM. */
const openingScale = createTimelineScale(600);

/** Picks an item from the results header's `Tools & export` menu. */
const useTool = async (page: Page, testId: string) => {
  await page.getByTestId('tools-menu-btn').click();
  await page.getByTestId(testId).click();
};

/** Downloads one game's file through its `Add to Calendar` menu. */
const addIcs = async (page: Page, gameId: string) => {
  await page.getByTestId(`add-btn-${gameId}`).click();
  await page.getByTestId(`ics-btn-${gameId}`).click();
};

test.describe('2027 World Juniors public launch full 3x2x2 Playwright matrix', () => {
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

        await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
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
        await addIcs(page, 'g01');
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe('wjc2027-g01-cze-vs-nor.ics');

        const icsText = await readFile((await download.path())!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20261226T180000Z');
        expect(parsed.dtEnd).toBe('20261226T203000Z');
        expect(parsed.alarmTrigger).toBe('-PT15M');

        await expect(page.getByTestId('calendar-toast')).toContainText('Calendar file ready');

        await page.getByTestId('add-btn-g01').click();
        const gcalHref = await page.getByTestId('gcal-btn-g01').getAttribute('href');
        expect(gcalHref).toContain('https://calendar.google.com/calendar/render?');
        expect(gcalHref).toContain('20261226T180000Z%2F20261226T203000Z');
        expect(errors).toEqual([]);
      });

      test(`Case 2 Confirmed Bracket Game (${vp.name}, ${theme}) renders confirmed teams, excludes overrunning QF, and exports valid .ics`, async ({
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
        await expect(page.getByTestId('game-card-g22')).toContainText('Finland');
        await expect(page.getByTestId('game-card-g22')).toContainText('Switzerland');
        await expect(page.getByTestId('game-card-g23')).toHaveCount(0);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        const downloadPromise = page.waitForEvent('download');
        await addIcs(page, 'g22');
        const download = await downloadPromise;
        const icsText = await readFile((await download.path())!, 'utf8');
        const parsed = parseIcsEvent(icsText);
        expect(parsed.dtStart).toBe('20270102T180000Z');
        expect(parsed.dtEnd).toBe('20270102T203000Z');
        expect(parsed.summary).toBe('WJC 2027 Quarterfinal 1: Finland vs Switzerland');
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
        await addIcs(page, 'g03');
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
    const copyBtn = page.getByTestId('copy-game-btn-g01');
    const copyBefore = await copyBtn.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(copyBefore).not.toBeNull();
    expect(copyBefore!.x + copyBefore!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);

    const dlPromise = page.waitForEvent('download');
    await addIcs(page, 'g01');
    await dlPromise;
    await expect(page.getByTestId('add-btn-g01')).toContainText('File ready');
    const copyAfter = await copyBtn.boundingBox();
    expect(copyAfter).not.toBeNull();
    expect(Math.abs(copyAfter!.width - copyBefore!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(copyAfter!.x - copyBefore!.x)).toBeLessThanOrEqual(1);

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

    // Shrink to the 2.5h (150m) floor: ArrowRight jumps to G02, then ArrowLeft immediately returns to G01
    await page.getByRole('button', { name: '3h window' }).click();
    await sled.focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('[');
    await expect(page).toHaveURL(/duration=150/);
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

    // The next playing day is named once, with nothing listed under it
    await expect(page.getByTestId('results-heading')).toHaveText('Next up: Sat, Jan 2');
    await expect(page.locator('.results-meta')).toBeVisible();
    await expect(page.locator('.results-meta')).toHaveText('5 games, first puck drop 10:00 AM MDT');
    await expect(page.getByTestId('games-list')).toBeEmpty();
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

    await expect(page.getByTestId('window-readout')).toHaveText('Rest day (Fri, Jan 1)');
    const durationBtns = page.locator('.duration-btn');
    const count = await durationBtns.count();
    expect(count).toBe(4);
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

    const combobox = page.getByTestId('timezone-combobox');
    await combobox.click();
    await combobox.fill('Stockholm');
    await page.keyboard.press('Enter');
    await page.locator('[data-day-key="2026-12-28"]').click();

    await expect(combobox).toHaveAttribute('data-value', 'Europe/Stockholm');
    await expect(page.locator('[data-day-key="2026-12-28"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await page.reload();

    await expect(page.getByTestId('timezone-combobox')).toHaveAttribute(
      'data-value',
      'Europe/Stockholm'
    );
    await expect(page.locator('[data-day-key="2026-12-28"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  test('Europe/Stockholm shows SF/BRZ and Gold stage markers and Ends at midnight badge on G06', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&duration=1440&theme=light');

    await expect(page.locator('[data-day-key="2027-01-05"]')).toContainText('SF/BRZ');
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
    await expect(batchBtn).toHaveText('Add all 4 games');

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
    await expect(drawer).toHaveAttribute('role', 'region');
    await expect(helpBtn).toHaveAttribute('aria-controls', 'rink-help-popover');

    // Focus must move inside the guide dialog
    const focusInsideDrawer = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="rink-help-popover"]');
      return Boolean(dialog && document.activeElement && dialog.contains(document.activeElement));
    });
    expect(focusInsideDrawer).toBe(true);

    // Drawer must not overlap the rink surface: it opens under its trigger in the rink footer
    const drawerBox = await drawer.boundingBox();
    const rinkBox = await page.getByTestId('rink-surface').boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(rinkBox).not.toBeNull();
    expect(drawerBox!.y).toBeGreaterThanOrEqual(rinkBox!.y + rinkBox!.height - 1);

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
      'Saturday, December 26, 2026: 4 games'
    );
  });

  test('focusing window sled causes 0px vertical layout shift and 0px hint overlap with axis or rink', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    await page.evaluate(() => document.fonts.ready);

    const results = page.locator('.results-section');
    const before = await results.boundingBox();
    expect(before).not.toBeNull();

    // Use focus so :focus-visible engages
    await page.getByTestId('window-sled').focus();
    await page.waitForTimeout(80);

    const after = await results.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.y - before!.y)).toBe(0);

    const hintMetrics = await page.evaluate(() => {
      const hint = document.querySelector('.rink-keyboard-hint')?.getBoundingClientRect();
      const axis = document.querySelector('.rink-axis-desktop')?.getBoundingClientRect();
      const rink = document.querySelector('[data-testid="rink-surface"]')?.getBoundingClientRect();
      if (!hint || !axis || !rink) return null;
      return {
        hintTop: hint.top,
        axisBottom: axis.bottom,
        rinkBottom: rink.bottom,
      };
    });
    expect(hintMetrics).not.toBeNull();
    expect(hintMetrics!.hintTop).toBeGreaterThanOrEqual(hintMetrics!.axisBottom - 0.5);
    expect(hintMetrics!.hintTop).toBeGreaterThanOrEqual(hintMetrics!.rinkBottom);

    // On phones the hint floats below the axis, so focus still moves nothing.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    const phoneBefore = await results.boundingBox();
    await page.getByTestId('window-sled').focus();
    await page.keyboard.press('Shift');
    await expect(page.locator('.rink-keyboard-hint')).toHaveCSS('opacity', '1');
    expect((await results.boundingBox())!.y).toBe(phoneBefore!.y);
  });

  test('360px CalendarPlus icon renders uncrushed (>=14px) and 390px staggered puck labels have 0px vertical overlap', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const iconBox = await page.locator('[data-testid="add-btn-g01"] svg').first().boundingBox();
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

  test('team link on an explicit off-day stays there with a cue that jumps to the next SWE game, clears cleanly, and never dims a matching or TBD playoff day', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-28&team=SWE&theme=light');

    await expect(page.locator('[data-day-key="2026-12-28"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('nation-offday-cue')).toContainText('Sweden');
    await expect(page.locator('[data-day-key="2027-01-02"]')).not.toHaveAttribute(
      'data-nation-dim',
      'true'
    );

    await expect(page.locator('[data-day-key="2027-01-04"]')).not.toHaveAttribute('data-nation-dim', 'true');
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

  test('24h clock toggle switches displayed times to 12:00 and 00:00 and persists across reload via ?clock=24', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const clockBtn = page.getByTestId('clock-toggle-btn');
    await expect(clockBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('game-card-g01')).toContainText('12:00 PM');

    await clockBtn.click();
    await expect(clockBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(clockBtn.locator('[data-selected]')).toHaveText('24h');
    await expect(page).toHaveURL(/clock=24/);
    await expect(page.getByTestId('game-card-g01').locator('.game-puckdrop')).toHaveText('12:00');
    await expect(page.locator('.rink-axis-desktop')).toContainText('00:00');

    await page.reload();
    await expect(page.getByTestId('clock-toggle-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('game-card-g01').locator('.game-puckdrop')).toHaveText('12:00');

    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240&clock=24&theme=light');
    await expect(page.getByTestId('game-card-g03').locator('.game-puckdrop')).toHaveText('00:00');
  });

  test('confirmed quarterfinal and TBD playoff rows name each stage once, with only the relegation stakes as a note', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-02&duration=1440&theme=light');

    const relCard = page.getByTestId('game-card-g21');
    await expect(relCard.locator('.nation-emblem')).toHaveCount(2);
    await expect(relCard.locator('.team-name').nth(0)).toHaveText('Germany');
    await expect(relCard.locator('.team-name').nth(1)).toHaveText('Norway');

    await expect(relCard.locator('.tbd-note')).toHaveText('Winner stays in Top Division');
    await expect(page.getByTestId('game-card-g22').getByText('Quarterfinal 1')).toHaveCount(1);
    await expect(page.getByTestId('game-card-g22').locator('.stage-tag')).toHaveCount(1);
    await expect(page.getByTestId('game-card-g25')).toContainText('Canada');
    await expect(page.getByTestId('game-card-g25')).toContainText('Slovakia');

    await page.goto('/?tz=America/Edmonton&day=2027-01-04&duration=1440&theme=light');
    await expect(page.getByTestId('game-card-g26').getByText('Semifinal 1', { exact: true })).toHaveCount(1);
    await expect(page.getByTestId('game-card-g26').locator('.stage-tag')).toHaveCount(0);

    await page.goto('/?tz=America/Edmonton&day=2027-01-05&duration=1440&theme=light');
    const bronzeCard = page.getByTestId('game-card-g28');
    const goldCard = page.getByTestId('game-card-g29');
    await expect(bronzeCard.locator('.nation-emblem').nth(0)).toContainText('SF1 L');
    await expect(goldCard.locator('.nation-emblem').nth(0)).toContainText('SF1 W');

    await expect(page.locator('.tbd-note')).toHaveCount(0);
  });

  test('team optgroups, full-team Sweden .ics export, and Sweden pinning on Dec 27 Stockholm Full Day', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&duration=1440&theme=light');

    const optgroupLabels = await page
      .locator('[data-testid="nation-select"] optgroup')
      .evaluateAll((els) => els.map((el) => el.getAttribute('label')));
    expect(optgroupLabels).toEqual(['Group A', 'Group B']);

    await page.getByTestId('nation-select').selectOption('SWE');

    const firstCardTestId = await page
      .locator('[data-testid="games-list"] article')
      .first()
      .getAttribute('data-testid');
    expect(firstCardTestId).toBe('game-card-g06');
    await expect(page.getByTestId('game-card-g06')).toHaveAttribute('data-highlighted', 'true');

    const nationIcsBtn = page.getByTestId('batch-ics-btn');
    await expect(nationIcsBtn).toHaveText('Add all 5 Sweden games');

    const downloadPromise = page.waitForEvent('download');
    await nationIcsBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('wjc2027-swe-5-games.ics');

    const icsText = await readFile((await download.path())!, 'utf8');
    const events = parseIcsEvents(icsText);
    expect(events).toHaveLength(5);
    expect(events.map((ev) => ev.uid)).toContain(buildGameEventUid(23));
    expect(events.every((ev) => ev.alarmTrigger === '-PT15M')).toBe(true);
  });

  test('invalid query params show persistent role="alert" warning toast', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&team=XYZ&start=9999&theme=light');

    const toast = page.getByTestId('calendar-toast');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute('role', 'alert');
    await expect(toast).toHaveAttribute('data-tone', 'warning');
    await expect(toast).toContainText(/team/i);
    await expect(toast).toContainText(/start time/i);

    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(toast).toHaveCount(0);
  });

  test('smooth 3h shrink, All-mode puck Undo via z key, ? Guide shortcut, and skip link target', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    await expect(page.locator('.skip-link')).toHaveAttribute('href', '#matching-games');

    // Smooth 3h shrink keeps G01 matched without triggering magnetic snap feedback
    await page.getByRole('button', { name: '3h window' }).click();
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(page.getByTestId('snap-feedback')).not.toHaveAttribute('data-snapped', 'true');

    // Switch to All day, click a puck to narrow -> Undo button appears, z restores Full Day
    await page.getByRole('button', { name: 'All day window' }).click();
    const sled = page.getByTestId('window-sled');
    await expect(sled).toHaveAttribute('data-full-day', 'true');

    await page.locator('[data-game-id="g02"]').click();
    await expect(sled).toHaveAttribute('data-full-day', 'false');
    await expect(page.getByTestId('undo-snap-btn')).toBeVisible();

    await page.keyboard.press('z');
    await expect(sled).toHaveAttribute('data-full-day', 'true');
    await expect(page.getByTestId('undo-snap-btn')).toHaveCount(0);

    // '?' key toggles Guide drawer open and closed
    await page.keyboard.press('?');
    await expect(page.getByTestId('rink-help-popover')).toBeVisible();
    await page.keyboard.press('?');
    await expect(page.getByTestId('rink-help-popover')).toHaveCount(0);
  });

  test('mobile 390px has zero overlapping ::before hit aprons, compact axis, and SVK/SWE inside rink bounds', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-27&team=SWE&theme=light');

    await expect(page.locator('.rink-axis-compact')).toBeVisible();
    await expect(page.locator('.rink-axis-desktop')).toBeHidden();

    // Trigger Undo button so we also verify its target against the row of actions below it
    await page.getByTestId('next-puck-btn').click();
    await expect(page.getByTestId('undo-snap-btn')).toBeVisible();

    const geometry = await page.evaluate(() => {
      const beforeBox = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el, '::before');
        if (!cs || cs.content === 'none') {
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        }
        const topOff = parseFloat(cs.top) || 0;
        const bottomOff = parseFloat(cs.bottom) || 0;
        const leftOff = parseFloat(cs.left) || 0;
        const rightOff = parseFloat(cs.right) || 0;
        return {
          top: r.top + topOff,
          bottom: r.bottom - bottomOff,
          left: r.left + leftOff,
          right: r.right - rightOff,
        };
      };
      const overlaps = (
        a: { top: number; bottom: number; left: number; right: number } | null,
        b: { top: number; bottom: number; left: number; right: number } | null
      ) => {
        if (!a || !b) return -1;
        const xOv = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOv = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return xOv > 0 && yOv > 0 ? Math.min(xOv, yOv) : 0;
      };

      const themeApron = beforeBox('.theme-btn');
      const nationClearApron = beforeBox('.nation-clear-btn');
      const tzApron = beforeBox('.tz-picker');
      const nationApron = beforeBox('.nation-picker');
      const durationApron = beforeBox('.duration-btn');
      const rinkRect = document.querySelector('[data-testid="rink-surface"]')?.getBoundingClientRect();
      const undoApron = beforeBox('.undo-snap-btn');
      const nextPuckApron = beforeBox('[data-testid="next-puck-btn"]');
      const svkSweLabel = document.querySelector('[data-game-id="g06"] .puck-matchup-mini')?.getBoundingClientRect();

      return {
        themeVsNationClear: overlaps(themeApron, nationClearApron),
        tzVsNation: overlaps(tzApron, nationApron),
        durationVsRink: overlaps(
          durationApron,
          rinkRect
            ? { top: rinkRect.top, bottom: rinkRect.bottom, left: rinkRect.left, right: rinkRect.right }
            : null
        ),
        undoVsNextPuck: overlaps(undoApron, nextPuckApron),
        svkSweBottomMargin:
          rinkRect && svkSweLabel ? Math.round(rinkRect.bottom - svkSweLabel.bottom) : -1,
      };
    });

    expect(geometry.themeVsNationClear).toBe(0);
    expect(geometry.tzVsNation).toBe(0);
    expect(geometry.durationVsRink).toBe(0);
    expect(geometry.undoVsNextPuck).toBe(0);
    expect(geometry.svkSweBottomMargin).toBeGreaterThanOrEqual(4);
  });

  test('320px narrow phone, 844x390 phone landscape, and 768px tablet portrait adapt cleanly with zero overlap or overflow', async ({
    browser,
  }) => {
    // 1. 320x568 small phone: zero horizontal overflow, readable timezone width, zero puck matchup overlap
    const phoneCtx = await browser.newContext({
      viewport: { width: 320, height: 568 },
      hasTouch: true,
      isMobile: true,
    });
    const phonePage = await phoneCtx.newPage();
    await phonePage.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    await phonePage.evaluate(() => document.fonts.ready);

    const phoneMetrics = await phonePage.evaluate(() => {
      const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const tzWidth = document.querySelector('.tz-picker')?.getBoundingClientRect().width ?? 0;
      const matchups = Array.from(document.querySelectorAll('.puck-matchup-mini')).map((el) =>
        el.getBoundingClientRect()
      );
      let maxOverlap = 0;
      for (let i = 0; i < matchups.length; i += 1) {
        for (let j = i + 1; j < matchups.length; j += 1) {
          const x = Math.min(matchups[i].right, matchups[j].right) - Math.max(matchups[i].left, matchups[j].left);
          const y = Math.min(matchups[i].bottom, matchups[j].bottom) - Math.max(matchups[i].top, matchups[j].top);
          if (x > 0 && y > 0) maxOverlap = Math.max(maxOverlap, Math.min(x, y));
        }
      }
      return { overflowX, tzWidth, maxOverlap };
    });
    expect(phoneMetrics.overflowX).toBeLessThanOrEqual(1);
    expect(phoneMetrics.tzWidth).toBeGreaterThanOrEqual(190);
    expect(phoneMetrics.maxOverlap).toBe(0);
    await phoneCtx.close();

    // 2. 844x390 phone landscape: entire ice rink sits above the fold
    const landscapeCtx = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    });
    const landscapePage = await landscapeCtx.newPage();
    await landscapePage.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const rinkBox = await landscapePage.getByTestId('rink-surface').boundingBox();
    expect(rinkBox).not.toBeNull();
    expect(rinkBox!.y).toBeGreaterThan(0);
    expect(rinkBox!.y + rinkBox!.height).toBeLessThanOrEqual(340);
    const landscapeOverflow = await landscapePage.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(landscapeOverflow).toBeLessThanOrEqual(1);
    await landscapeCtx.close();

    // 3. 768x1024 tablet portrait (coarse pointer): day strip shows fade mask, touch targets >= 44px
    const tabletCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
      isMobile: false,
    });
    const tabletPage = await tabletCtx.newPage();
    await tabletPage.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    await expect(tabletPage.locator('.day-strip-scroll')).toHaveAttribute(
      'data-fade-right',
      'true'
    );

    const tabletMetrics = await tabletPage.evaluate(() => {
      const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const strip = document.querySelector('.day-strip-scroll');
      const mask = strip ? window.getComputedStyle(strip).maskImage : 'none';
      const durBtnH = document.querySelector('.duration-btn')?.getBoundingClientRect().height ?? 0;
      const calBtnH = document.querySelector('.cal-btn-primary')?.getBoundingClientRect().height ?? 0;
      return { overflowX, mask, durBtnH, calBtnH };
    });
    expect(tabletMetrics.overflowX).toBeLessThanOrEqual(1);
    expect(tabletMetrics.mask).not.toBe('none');
    expect(tabletMetrics.durBtnH).toBeGreaterThanOrEqual(44);
    expect(tabletMetrics.calBtnH).toBeGreaterThanOrEqual(44);
    await tabletCtx.close();
  });

  test('scroll-safe touch on rink lets vertical swipe scroll page while puck tap and horizontal drag still operate window', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 700 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await ctx.newPage();
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&start=675&duration=360&theme=light');
    await page.waitForTimeout(200);

    const cdp = await ctx.newCDPSession(page);
    const readoutBefore = await page.getByTestId('window-readout').innerText();
    const rinkBox = await page.getByTestId('rink-surface').boundingBox();
    expect(rinkBox).not.toBeNull();

    // Vertical touch swipe across bare ice scrolls page without shifting window
    const sx = Math.round(rinkBox!.x + rinkBox!.width * 0.2);
    const sy = Math.round(rinkBox!.y + rinkBox!.height * 0.5);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: sx, y: sy, id: 1 }],
    });
    for (let step = 1; step <= 8; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: sx, y: sy - step * 18, id: 1 }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);

    const scrollYAfterSwipe = await page.evaluate(() => window.scrollY);
    expect(scrollYAfterSwipe).toBeGreaterThan(50);
    await expect(page.getByTestId('window-readout')).toHaveText(readoutBefore);

    // Scroll back to top and tap puck G03 -> centers window on G03
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);

    const g03Box = await page.locator('[data-game-id="g03"] .puck-disc').boundingBox();
    expect(g03Box).not.toBeNull();
    await page.touchscreen.tap(g03Box!.x + g03Box!.width / 2, g03Box!.y + g03Box!.height / 2);
    await expect(page.getByTestId('game-card-g03')).toBeVisible();
    const readoutAfterTap = await page.getByTestId('window-readout').innerText();

    // Horizontal touch drag on window sled moves window across the ice
    const sledBox = await page.getByTestId('window-sled').boundingBox();
    expect(sledBox).not.toBeNull();
    const hx = Math.round(sledBox!.x + sledBox!.width * 0.5);
    const hy = Math.round(sledBox!.y + sledBox!.height * 0.5);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: hx, y: hy, id: 2 }],
    });
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: hx - step * 10, y: hy, id: 2 }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(250);

    const readoutAfterDrag = await page.getByTestId('window-readout').innerText();
    expect(readoutAfterDrag).not.toBe(readoutAfterTap);

    await ctx.close();
  });

  test('polish regressions: uniform topbar control height, active off-day tab indicator, and full-width mobile rest-day actions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-28&team=SWE&theme=light');

    const topbarHeights = await page.evaluate(() =>
      ['.tz-picker', '.clock-btn', '.nation-picker', '.theme-btn'].map((selector) =>
        Math.round(document.querySelector(selector)!.getBoundingClientRect().height)
      )
    );
    expect(new Set(topbarHeights).size).toBe(1);

    // The selected day keeps its ink indicator across the full tab even when the team is off.
    const activeOffday = await page.evaluate(() => {
      const tab = document.querySelector('[data-day-key="2026-12-28"]')!;
      const bar = tab.querySelector('.day-chip-indicator')!;
      return {
        widthDelta: Math.abs(
          tab.getBoundingClientRect().width - bar.getBoundingClientRect().width
        ),
        height: bar.getBoundingClientRect().height,
        color: window.getComputedStyle(bar).backgroundColor,
      };
    });
    expect(activeOffday.widthDelta).toBeLessThanOrEqual(1);
    expect(activeOffday.height).toBeGreaterThanOrEqual(3);
    expect(activeOffday.color).toBe('rgb(13, 23, 38)');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-01&theme=light');

    const restShareSpan = await page.evaluate(() => {
      const share = document.querySelector('[data-testid="share-menu-btn"]')!.getBoundingClientRect();
      const guide = document.querySelector('[data-testid="rink-help-btn"]')!.getBoundingClientRect();
      const row = document.querySelector('.rink-quick-actions')!.getBoundingClientRect();
      return Math.abs(share.left - row.left) + Math.abs(row.right - guide.right);
    });
    expect(restShareSpan).toBeLessThanOrEqual(2);
  });

  test('copies formatted plain-text snippets for individual games and active windows with accessible toast and fallback', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const copied: string[] = [];
      (window as unknown as { __copiedTexts: string[]; __failClipboard: boolean }).__copiedTexts =
        copied;
      (window as unknown as { __failClipboard: boolean }).__failClipboard = false;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if ((window as unknown as { __failClipboard: boolean }).__failClipboard) {
              throw new Error('Clipboard permission denied');
            }
            copied.push(text);
          },
        },
      });
    });

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(
      '/?tz=Europe/Stockholm&day=2026-12-27&duration=1440&clock=24&team=SWE&theme=dark'
    );

    // 1. Copy individual game snippet (G03: CAN vs SUI at 00:00 CET, Next day for you, 24h arena ref)
    await page.getByTestId('copy-game-btn-g03').click();
    await expect(page.getByTestId('copy-game-btn-g03')).toHaveText('Copied');
    const toast = page.getByTestId('calendar-toast');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute('role', 'status');
    await expect(toast).toContainText('Copied Canada vs Switzerland');

    // 2. Copy active multi-game window snippet (4 games, Sweden pinned first)
    await page.getByTestId('share-menu-btn').click();
    await page.getByRole('menuitem', { name: 'Copy text plan' }).click();
    await expect(page.getByTestId('share-menu-btn')).toContainText('Plan copied');
    await expect(toast).toContainText('Watch plan copied for 4 games');

    const copiedTexts = await page.evaluate(
      () => (window as unknown as { __copiedTexts: string[] }).__copiedTexts
    );
    expect(copiedTexts).toHaveLength(2);

    const [singleGameText, windowText] = copiedTexts;
    expect(singleGameText).toContain('2027 World Juniors: Canada vs Switzerland');
    expect(singleGameText).toContain('Puck drop: Sun, Dec 27 at 00:00 CET (ends ~02:30 CET)');
    expect(singleGameText).toContain('Note: Next day for you: Sun, Dec 27');
    expect(singleGameText).toContain('Arena time: Dec 26, 17:00 in Edmonton');
    expect(singleGameText).toContain('Venue: Rogers Place, Edmonton');
    expect(singleGameText).toContain('Schedule link: http');
    expect(singleGameText).not.toContain('—');
    expect(singleGameText).not.toContain('·');

    expect(windowText).toContain('2027 World Juniors Watch Plan: Sun, Dec 27');
    expect(windowText).toContain('Window: Full day (CET), Stockholm (4 games), highlighted: Sweden');
    expect(windowText).toContain('1. 21:30 CET (ends ~00:00 CET): Slovakia vs Sweden');
    expect(windowText).toContain('Note: Ends at midnight');
    expect(windowText).toContain('Arena time: Dec 27, 14:30 in Red Deer');
    expect(windowText).toContain('Schedule link: http');
    expect(windowText).not.toContain('—');
    expect(windowText).not.toContain('·');

    // 3. Graceful fallback when clipboard access is unavailable
    await page.evaluate(() => {
      (window as unknown as { __failClipboard: boolean }).__failClipboard = true;
    });
    await page.getByTestId('share-menu-btn').click();
    await page.getByTestId('share-copy-plan').click();

    await expect(toast).toHaveAttribute('role', 'alert');
    await expect(toast).toHaveAttribute('data-tone', 'warning');
    await expect(toast).toContainText('Copying was blocked');

    const fallbackPanel = page.getByTestId('snippet-fallback-panel');
    await expect(fallbackPanel).toBeVisible();
    const fallbackValue = await page.getByTestId('snippet-fallback-textarea').inputValue();
    expect(fallbackValue).toBe(windowText);

    await page.keyboard.press('Escape');
    await expect(fallbackPanel).toHaveCount(0);

    // The link has the same manual fallback, then copies for real once the clipboard is back
    await page.getByTestId('share-menu-btn').click();
    await page.getByRole('menuitem', { name: 'Copy link' }).click();
    await expect(fallbackPanel).toBeVisible();
    const linkText = await page.getByTestId('snippet-fallback-textarea').inputValue();
    expect(Object.fromEntries(new URL(linkText).searchParams)).toMatchObject({
      tz: 'Europe/Stockholm',
      day: '2026-12-27',
      start: '0',
      duration: '1440',
      team: 'SWE',
    });
    await page.evaluate(() => {
      (window as unknown as { __failClipboard: boolean }).__failClipboard = false;
    });
    await page.getByTestId('share-menu-btn').click();
    await page.getByRole('menuitem', { name: 'Copy link' }).click();
    await expect(page.getByTestId('share-menu-btn')).toContainText('Link copied');
    await expect(fallbackPanel).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __copiedTexts: string[] }).__copiedTexts.at(-1))
    ).toBe(linkText);
  });

  test('Print schedule invokes window.print and renders compact high-contrast multi-day sheet for all 29 games or highlighted nation in dark mode', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __printCalls: number }).__printCalls = 0;
      window.print = () => {
        // The menu must be gone by the time the browser captures the page.
        if (document.querySelector('[role="menu"]')) return;
        (window as unknown as { __printCalls: number }).__printCalls += 1;
      };
    });

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&clock=24&theme=dark');

    // Screen mode: print sheet is hidden, Print schedule item triggers window.print()
    await expect(page.getByTestId('print-schedule-sheet')).toBeHidden();
    const toolsBtn = page.getByTestId('tools-menu-btn');
    const printBtn = page.getByTestId('print-schedule-btn');
    await toolsBtn.click();
    await expect(printBtn).toHaveText('Print scheduleAll 29 games');
    await printBtn.click();
    expect(
      await page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls)
    ).toBe(1);

    // Emulate print media from dark mode -> full 29-game sheet in black-on-white light ink
    await page.emulateMedia({ media: 'print' });
    const printSheet = page.getByTestId('print-schedule-sheet');
    await expect(printSheet).toBeVisible();
    await expect(page.locator('.topbar')).toBeHidden();
    await expect(page.locator('.app-main')).toBeHidden();
    await expect(page.locator('.site-footer')).toBeHidden();

    await expect(page.getByTestId('print-sheet-scope')).toHaveText(
      'Full Tournament Schedule (29 Games)'
    );
    await expect(printSheet.locator('[data-print-game-id]')).toHaveCount(29);
    await expect(printSheet).toContainText('Local times: Stockholm (CET), 24h clock');
    await expect(printSheet).toContainText('00:00 CET');
    await expect(printSheet).toContainText('Next day for you: Sun, Dec 27');
    await expect(printSheet).toContainText('Ends at midnight');
    await expect(printSheet).toContainText('Arena: Dec 26, 17:00 in Edmonton');
    await expect(printSheet).toContainText('Finland vs Switzerland');
    await expect(printSheet).toContainText('Semifinal 1 (Teams TBD)');
    await expect(printSheet).toContainText('IIHF 2027 World Junior Championship');
    await expect(printSheet).toContainText('Hockey Canada Schedule');

    const printStyles = await page.evaluate(() => {
      const bodyCs = window.getComputedStyle(document.body);
      const sheetCs = window.getComputedStyle(
        document.querySelector('[data-testid="print-schedule-sheet"]')!
      );
      const rowCs = window.getComputedStyle(document.querySelector('.print-game-row')!);
      const dayHeaderCs = window.getComputedStyle(document.querySelector('.print-day-header')!);
      const text = (document.querySelector('[data-testid="print-schedule-sheet"]') as HTMLElement)
        .innerText;
      return {
        bodyBg: bodyCs.backgroundColor,
        sheetColor: sheetCs.color,
        rowBreakInside: rowCs.breakInside,
        dayHeaderBreakAfter: dayHeaderCs.breakAfter,
        hasEmDash: text.includes('—'),
        hasMiddleDot: text.includes('·'),
      };
    });
    expect(printStyles.bodyBg).toBe('rgb(255, 255, 255)');
    expect(printStyles.sheetColor).toBe('rgb(0, 0, 0)');
    expect(printStyles.rowBreakInside).toBe('avoid');
    expect(printStyles.dayHeaderBreakAfter).toBe('avoid');
    expect(printStyles.hasEmDash).toBe(false);
    expect(printStyles.hasMiddleDot).toBe(false);

    // Switch back to screen, highlight Sweden, and verify nation-scoped print sheet (5 games)
    await page.emulateMedia({ media: 'screen' });
    await page.getByTestId('nation-select').selectOption('SWE');
    await toolsBtn.click();
    await expect(printBtn).toHaveText('Print schedule5 Sweden games');

    await page.emulateMedia({ media: 'print' });
    await expect(page.getByTestId('print-sheet-scope')).toHaveText('Sweden Schedule (5 Games)');
    await expect(printSheet).toContainText('Confirmed schedule for Sweden.');
    await expect(printSheet).not.toContainText('after Dec 31 preliminary standings');
    await expect(printSheet.locator('[data-print-game-id]')).toHaveCount(5);
    await expect(printSheet).toContainText('Czechia vs Sweden');
    await expect(printSheet).toContainText('Sweden vs Finland');
    await expect(printSheet).toContainText('Slovakia vs Sweden');

    // Light-mode, 12h clock print pass (Toronto EST) verifies 12h local/arena times and black-on-white ink
    await page.emulateMedia({ media: 'screen' });
    await page.goto('/?tz=America/Toronto&day=2026-12-26&clock=12&theme=light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.emulateMedia({ media: 'print' });
    await expect(printSheet).toBeVisible();
    await expect(page.locator('.topbar')).toBeHidden();
    await expect(page.locator('.app-main')).toBeHidden();
    await expect(page.getByTestId('print-sheet-scope')).toHaveText(
      'Full Tournament Schedule (29 Games)'
    );
    await expect(printSheet.locator('[data-print-game-id]')).toHaveCount(29);
    await expect(printSheet).toContainText('Local times: Toronto (EST), 12h clock');
    await expect(printSheet).toContainText('1:00 PM EST');
    await expect(printSheet).toContainText('Ends ~3:30 PM');
    await expect(printSheet).toContainText('Arena: Dec 26, 12:00 PM in Edmonton');

    const lightPrintStyles = await page.evaluate(() => {
      const bodyCs = window.getComputedStyle(document.body);
      const sheetCs = window.getComputedStyle(
        document.querySelector('[data-testid="print-schedule-sheet"]')!
      );
      const text = (document.querySelector('[data-testid="print-schedule-sheet"]') as HTMLElement)
        .innerText;
      return {
        bodyBg: bodyCs.backgroundColor,
        sheetColor: sheetCs.color,
        hasEmDash: text.includes('—'),
        hasMiddleDot: text.includes('·'),
      };
    });
    expect(lightPrintStyles.bodyBg).toBe('rgb(255, 255, 255)');
    expect(lightPrintStyles.sheetColor).toBe('rgb(0, 0, 0)');
    expect(lightPrintStyles.hasEmDash).toBe(false);
    expect(lightPrintStyles.hasMiddleDot).toBe(false);
  });

  test('tablet-portrait 768px and 820px with highlighted nation keeps the results heading on one line beside its actions', async ({
    page,
  }) => {
    for (const width of [768, 820] as const) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto(
        '/?tz=Europe/Stockholm&day=2026-12-27&duration=1440&clock=24&team=USA&theme=dark'
      );

      const metrics = await page.evaluate(() => {
        const heading = document.querySelector('[data-testid="results-heading"]')!;
        const range = document.createRange();
        range.selectNodeContents(heading);
        const title = range.getBoundingClientRect();
        const meta = document.querySelector('.results-meta')?.getBoundingClientRect();
        const batch = document.querySelector('.batch-ics-btn')?.getBoundingClientRect();
        const tools = document.querySelector('.tools-btn')?.getBoundingClientRect();
        const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const overlaps = (a: DOMRect | undefined, b: DOMRect | undefined) => {
          if (!a || !b) return -1;
          const xOv = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const yOv = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          return xOv > 0 && yOv > 0 ? Math.min(xOv, yOv) : 0;
        };
        return {
          titleLines: new Set([...range.getClientRects()].map((rect) => rect.top)).size,
          titleVsBatch: overlaps(title, batch),
          metaVsBatch: overlaps(meta, batch),
          batchVsTools: overlaps(batch, tools),
          overflowX,
        };
      });

      expect(metrics.titleLines).toBe(1);
      expect(metrics.titleVsBatch).toBe(0);
      expect(metrics.metaVsBatch).toBe(0);
      expect(metrics.batchVsTools).toBe(0);
      expect(metrics.overflowX).toBeLessThanOrEqual(1);
    }
  });

  test('built static .ics feeds serve directly with text/calendar headers, valid RFC 5545 events, and 404 for unknown feeds', async ({
    request,
  }) => {
    const nationCodes = ['can', 'cze', 'fin', 'ger', 'lat', 'nor', 'sui', 'svk', 'swe', 'usa'];

    const allRes = await request.get('/feeds/all.ics');
    expect(allRes.status()).toBe(200);
    expect(allRes.headers()['content-type']).toContain('text/calendar; charset=utf-8');
    expect(allRes.headers()['cache-control'] ?? '').not.toContain('immutable');
    const allEvents = parseIcsEvents(await allRes.text());
    expect(allEvents).toHaveLength(29);
    expect(new Set(allEvents.map((e) => e.uid)).size).toBe(29);

    for (const code of nationCodes) {
      const res = await request.get(`/feeds/${code}.ics`);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('text/calendar; charset=utf-8');
      expect(res.headers()['cache-control'] ?? '').not.toContain('immutable');
      const events = parseIcsEvents(await res.text());
      const teamGames = GAMES.filter((game) => [game.away.code, game.home.code].includes(code.toUpperCase()));
      expect(events.map((event) => event.uid)).toEqual(teamGames.map((game) => buildGameEventUid(game.gameNumber)));
      expect(teamGames.filter((game) => game.round === 'Preliminary')).toHaveLength(4);
      if (code === 'can' || code === 'svk') {
        const quarterfinal = events.find((event) => event.uid === buildGameEventUid(25));
        expect(quarterfinal).toMatchObject({
          dtStart: '20270103T013000Z',
          summary: 'WJC 2027 Quarterfinal 4: Canada vs Slovakia',
        });
      }
    }

    const missingFeedRes = await request.get('/feeds/does-not-exist.ics');
    expect(missingFeedRes.status()).toBe(404);
    expect(await missingFeedRes.text()).not.toContain('<!doctype html>');

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['cache-control'] ?? '').toContain('no-cache');
    const swText = await swRes.text();
    expect(swText).not.toContain('"/feeds/all.ics"');
    expect(swText).toContain("cache: 'no-cache'");
  });

  test('robots.txt and sitemap.xml serve as real text/XML (never the HTML shell) on the canonical origin', async ({
    page,
    request,
  }) => {
    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    expect(robotsRes.headers()['content-type']).toBe(ROBOTS_TXT_CONTENT_TYPE);
    const robotsText = await robotsRes.text();
    expect(robotsText).toBe(buildRobotsTxt());
    expect(robotsText).toContain('User-agent: *');
    expect(robotsText).toContain('Allow: /');
    expect(robotsText).toContain('Sitemap: https://worldjuniors.vercel.app/sitemap.xml');
    expect(robotsText).not.toMatch(/Disallow/i);
    expect(robotsText.toLowerCase()).not.toContain('<!doctype html>');

    const sitemapRes = await request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    expect(sitemapRes.headers()['content-type']).toBe(SITEMAP_XML_CONTENT_TYPE);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toBe(buildSitemapXml());
    expect(sitemapText.toLowerCase()).not.toContain('<!doctype html>');

    // Browser XML parser confirms the sitemap is well-formed and lists the canonical root plus
    // every clean-URL landing page.
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    const parsed = await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const ns = 'http://www.sitemaps.org/schemas/sitemap/0.9';
      return {
        parseErrors: doc.getElementsByTagName('parsererror').length,
        rootName: doc.documentElement.localName,
        rootNs: doc.documentElement.namespaceURI,
        locs: Array.from(doc.getElementsByTagNameNS(ns, 'loc')).map((el) => el.textContent),
      };
    }, sitemapText);
    expect(parsed).toEqual({
      parseErrors: 0,
      rootName: 'urlset',
      rootNs: 'http://www.sitemaps.org/schemas/sitemap/0.9',
      locs: [
        'https://worldjuniors.vercel.app/',
        ...LANDING_PAGE_PATHS.map((p) => `https://worldjuniors.vercel.app${p}`),
      ],
    });
  });

  test('deep links with timezone, day, and window params keep a single canonical link and canonical OG/Twitter URLs after boot', async ({
    page,
  }) => {
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240');
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('results-heading')).toBeVisible();

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    await expect(canonical).toHaveAttribute('href', 'https://worldjuniors.vercel.app/');

    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://worldjuniors.vercel.app/'
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://worldjuniors.vercel.app/og-card.png'
    );
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
      'content',
      'https://worldjuniors.vercel.app/og-card.png'
    );
    await expect(page).toHaveTitle(SITE_TITLE);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      SITE_DESCRIPTION
    );

    const headUrls = await page.evaluate(() =>
      Array.from(document.head.querySelectorAll('link[href^="http"], meta[content^="http"]')).map(
        (el) => el.getAttribute('href') ?? el.getAttribute('content') ?? ''
      )
    );
    expect(headUrls.length).toBeGreaterThanOrEqual(4);
    for (const url of headUrls) {
      expect(url.startsWith('https://worldjuniors.vercel.app/')).toBe(true);
      expect(url).not.toContain('?');
    }
  });

  test('web app manifest metadata, PNG icons, and the live calendar feed tab work across desktop and mobile without em dashes or overflow', async ({
    browser,
    request,
  }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()['content-type']).toContain('application/manifest+json');
    const manifest = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };
    expect(manifest.name).toBe('2027 World Juniors Schedule');
    expect(manifest.short_name).toBe('WJC 2027');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status()).toBe(200);
      expect(iconRes.headers()['content-type']).toContain('image/png');
    }

    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest'
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/icons/apple-touch-icon.png'
    );

    const openFeedTab = async () => {
      await useTool(page, 'export-feeds-btn');
      await page.getByRole('tab', { name: 'Live calendar feed' }).click();
    };
    const feedPanel = page.getByRole('tabpanel', { name: 'Live calendar feed' });
    const subscribeLink = page.getByRole('link', { name: 'Subscribe in Calendar' });
    await openFeedTab();
    await expect(feedPanel).toBeVisible();
    await expect(subscribeLink).toHaveAttribute(
      'href',
      'webcal://worldjuniors.vercel.app/feeds/all.ics'
    );
    await expect(page.getByTestId('feed-game-count')).toHaveText('29 games');

    // Switch the feed directly in the dialog to Canada
    await page.getByTestId('feed-scope-select').selectOption('can');
    await expect(subscribeLink).toHaveAttribute(
      'href',
      'webcal://worldjuniors.vercel.app/feeds/can.ics'
    );
    await expect(page.getByTestId('feed-game-count')).toHaveText('5 games');

    // The topbar team highlight picks the feed the dialog opens on
    await page.keyboard.press('Escape');
    await page.getByTestId('nation-select').selectOption('SWE');
    await openFeedTab();
    await expect(page.getByTestId('feed-scope-select')).toHaveValue('swe');
    await expect(subscribeLink).toHaveAttribute(
      'href',
      'webcal://worldjuniors.vercel.app/feeds/swe.ics'
    );

    // One-tap copy updates the clipboard, the button, and the status line, and keeps the link hidden
    await page.getByTestId('feed-copy-btn').click();
    await expect(page.getByTestId('feed-copy-btn')).toHaveText('Link copied');
    await expect(page.getByTestId('feed-status')).toContainText('Link copied');
    await expect(page.getByTestId('feed-link-input')).toHaveCount(0);
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe('https://worldjuniors.vercel.app/feeds/swe.ics');

    // Spoiler-free client notes and zero forbidden punctuation
    await page.getByTestId('calendar-help').locator('summary').click();
    const subscribeText = await feedPanel.innerText();
    expect(subscribeText).toMatch(/Apple Calendar/i);
    expect(subscribeText).toMatch(/Google Calendar/i);
    expect(subscribeText).toMatch(/Outlook/i);
    expect(subscribeText).not.toContain('—');
    expect(subscribeText).not.toContain('·');

    // Mobile 390px dark mode has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');
    await openFeedTab();
    await expect(feedPanel).toBeVisible();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(1);

    await context.close();
  });

  test('service worker precaches clean-URL shell (excluding /index.html and .ics feeds) and supports first offline reload even when /index.html 308-redirects to /', async ({
    browser,
    request,
  }) => {
    // Reproduce Vercel cleanUrls: true behavior: /index.html redirects 308 -> /
    const cleanUrlRes = await request.get('/index.html', { maxRedirects: 0 });
    expect(cleanUrlRes.status()).toBe(308);
    expect(cleanUrlRes.headers()['location']).toBe('/');

    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    // Wait for service worker registration, activation, and page control
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          });
          setTimeout(resolve, 4000);
        });
      }
      return Boolean(reg.active);
    });

    // Confirm shell cache holds non-redirected '/' shell and excludes /index.html and static .ics feeds
    const cacheInfo = await page.evaluate(async () => {
      const names = await caches.keys();
      const shellName = names.find((n) => n.startsWith('rink-window-shell-'));
      if (!shellName) return { paths: [] as string[], shellRedirected: null as boolean | null };
      const cache = await caches.open(shellName);
      const keys = await cache.keys();
      const shellResp = await cache.match('/');
      return {
        paths: keys.map((req) => new URL(req.url).pathname),
        shellRedirected: shellResp ? shellResp.redirected : null,
      };
    });
    expect(cacheInfo.paths).toContain('/');
    expect(cacheInfo.paths).not.toContain('/index.html');
    expect(cacheInfo.shellRedirected).toBe(false);
    expect(cacheInfo.paths).toContain('/manifest.webmanifest');
    expect(cacheInfo.paths.some((p) => p.startsWith('/fonts/'))).toBe(true);
    expect(cacheInfo.paths.some((p) => p.startsWith('/feeds/') || p.endsWith('.ics'))).toBe(false);
    expect(cacheInfo.paths).not.toContain('/robots.txt');
    expect(cacheInfo.paths).not.toContain('/sitemap.xml');

    // Crawler files fetched under SW control come straight from the network as text/XML.
    const crawlerFiles = await page.evaluate(async () => {
      const results: { path: string; status: number; type: string; text: string }[] = [];
      for (const p of ['/robots.txt', '/sitemap.xml']) {
        const res = await fetch(p);
        results.push({
          path: p,
          status: res.status,
          type: res.headers.get('content-type') ?? '',
          text: await res.text(),
        });
      }
      // The SW must not have cached them on the way through either.
      const cachedAfterFetch: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) cachedAfterFetch.push(new URL(req.url).pathname);
      }
      return { controlled: Boolean(navigator.serviceWorker.controller), results, cachedAfterFetch };
    });
    expect(crawlerFiles.controlled).toBe(true);
    expect(crawlerFiles.cachedAfterFetch).not.toContain('/robots.txt');
    expect(crawlerFiles.cachedAfterFetch).not.toContain('/sitemap.xml');
    expect(crawlerFiles.results.map(({ path, status, type }) => ({ path, status, type }))).toEqual([
      { path: '/robots.txt', status: 200, type: 'text/plain; charset=utf-8' },
      { path: '/sitemap.xml', status: 200, type: 'application/xml; charset=utf-8' },
    ]);
    for (const file of crawlerFiles.results) {
      expect(file.text.toLowerCase()).not.toContain('<!doctype html>');
    }

    // First offline reload immediately after initial load (no second online navigation)
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('results-heading')).toHaveText('1 game fits your window');
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await useTool(page, 'export-feeds-btn');
    await expect(page.getByTestId('export-feeds-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('export-feeds-modal')).toHaveCount(0);

    // Timezone switching works offline
    const combobox = page.getByTestId('timezone-combobox');
    await combobox.click();
    await combobox.fill('Stockholm');
    await page.keyboard.press('Enter');
    await expect(combobox).toHaveAttribute('data-value', 'Europe/Stockholm');
    await expect(page.getByTestId('game-card-g01')).toContainText('CET');

    // Client-side .ics download works offline
    const downloadPromise = page.waitForEvent('download');
    await addIcs(page, 'g01');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('wjc2027-g01-cze-vs-nor.ics');
    const icsText = await readFile((await download.path())!, 'utf8');
    const parsed = parseIcsEvent(icsText);
    expect(parsed.dtStart).toBe('20261226T180000Z');
    expect(parsed.dtEnd).toBe('20261226T203000Z');

    // Back online: static feed request succeeds network-first
    await context.setOffline(false);
    const feedText = await page.evaluate(async () => {
      const res = await fetch('/feeds/all.ics');
      return { status: res.status, text: await res.text() };
    });
    expect(feedText.status).toBe(200);
    expect(parseIcsEvents(feedText.text)).toHaveLength(29);
    expect(errors).toEqual([]);

    await context.close();
  });

  test('cookie-free Vercel Web Analytics loads its script outside the SPA shell, stays out of service worker caches, and keeps offline reload clean', async ({
    browser,
    request,
  }) => {
    // /_vercel/* never falls through to the HTML shell
    const scriptRes = await request.get('/_vercel/insights/script.js');
    expect(scriptRes.status()).toBe(200);
    expect(scriptRes.headers()['content-type']).toContain('javascript');
    expect(await scriptRes.text()).not.toContain('<!doctype');
    const beaconRes = await request.post('/_vercel/insights/view', { data: { o: '/' } });
    expect(beaconRes.status()).toBe(204);

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    const analyticsLoaded = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/_vercel/insights/script.js'
    );
    await page.goto('/?tz=America/Edmonton&day=2026-12-26');
    const firstLoad = await analyticsLoaded;
    expect(firstLoad.status()).toBe(200);
    expect(firstLoad.headers()['content-type']).toContain('javascript');

    // No analytics cookies are ever set
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe('');

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          });
          setTimeout(resolve, 4000);
        });
      }
    });

    // Under service worker control, the analytics script and a beacon go to the network
    await page.reload();
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.locator('script[src="/_vercel/insights/script.js"]')).toHaveCount(1);
    await page.evaluate(async () => {
      await fetch('/_vercel/insights/script.js');
      await fetch('/_vercel/insights/view', { method: 'POST', body: '{}' });
    });

    const cachedPaths = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) paths.push(new URL(req.url).pathname);
      }
      return paths;
    });
    expect(cachedPaths).toContain('/');
    expect(cachedPaths.filter((p) => p.startsWith('/_vercel/'))).toEqual([]);

    // Offline reload still renders the precached shell with no console or page errors
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await page.waitForLoadState('load');
    expect(errors).toEqual([]);

    await context.close();
  });

  test('configurable reminder lead time persists across reloads and updates VALARM across single, batch, team, and custom .ics downloads', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&team=SWE&theme=light');

    const toolsBtn = page.getByTestId('tools-menu-btn');
    const modal = page.getByTestId('export-feeds-modal');
    const nation = page.getByTestId('nation-select');
    const expectReminder = async (label: string) => {
      await toolsBtn.click();
      await expect(page.getByTestId('reminder-tool')).toHaveText(`Reminder lead time${label}`);
      await page.keyboard.press('Escape');
    };
    // The tool opens the dialog on its reminder choice, with the current value focused.
    const changeReminder = async (from: number, to: number) => {
      await useTool(page, 'reminder-tool');
      const current = page.getByTestId(`builder-reminder-${from}`);
      await expect(current).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toBeFocused();
      await page.getByTestId(`builder-reminder-${to}`).click();
      await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
      await expect(toolsBtn).toBeFocused();
    };

    await expectReminder('15 min');

    // Switch to 30m, reload, and verify persistence + VALARM in single, batch, and team exports
    await changeReminder(15, 30);
    await expectReminder('30 min');

    await page.reload();
    await expectReminder('30 min');

    const single30Promise = page.waitForEvent('download');
    await addIcs(page, 'g01');
    const single30Ics = await readFile((await (await single30Promise).path())!, 'utf8');
    expect(parseIcsEvent(single30Ics).alarmTrigger).toBe('-PT30M');

    await nation.selectOption('');
    const batch30Promise = page.waitForEvent('download');
    await page.getByTestId('batch-ics-btn').click();
    const batch30Ics = await readFile((await (await batch30Promise).path())!, 'utf8');
    const batch30Events = parseIcsEvents(batch30Ics);
    expect(batch30Events).toHaveLength(4);
    expect(batch30Events.every((ev) => ev.alarmTrigger === '-PT30M')).toBe(true);

    await nation.selectOption('SWE');
    const team30Promise = page.waitForEvent('download');
    await page.getByTestId('batch-ics-btn').click();
    const team30Ics = await readFile((await (await team30Promise).path())!, 'utf8');
    const team30Events = parseIcsEvents(team30Ics);
    expect(team30Events).toHaveLength(5);
    expect(team30Events.every((ev) => ev.alarmTrigger === '-PT30M')).toBe(true);

    // Switch to None (0), reload, and verify VALARM is cleanly omitted in every download
    await changeReminder(30, 0);
    await expectReminder('None');

    await page.reload();
    await expectReminder('None');

    const singleNonePromise = page.waitForEvent('download');
    await addIcs(page, 'g01');
    const singleNoneIcs = await readFile((await (await singleNonePromise).path())!, 'utf8');
    expect(singleNoneIcs).not.toContain('BEGIN:VALARM');
    expect(parseIcsEvent(singleNoneIcs).alarmTrigger).toBeNull();

    await nation.selectOption('');
    const batchNonePromise = page.waitForEvent('download');
    await page.getByTestId('batch-ics-btn').click();
    const batchNoneIcs = await readFile((await (await batchNonePromise).path())!, 'utf8');
    expect(batchNoneIcs).not.toContain('BEGIN:VALARM');
    expect(parseIcsEvents(batchNoneIcs).every((ev) => ev.alarmTrigger === null)).toBe(true);

    await nation.selectOption('SWE');
    const teamNonePromise = page.waitForEvent('download');
    await page.getByTestId('batch-ics-btn').click();
    const teamNoneIcs = await readFile((await (await teamNonePromise).path())!, 'utf8');
    expect(teamNoneIcs).not.toContain('BEGIN:VALARM');
    expect(parseIcsEvents(teamNoneIcs).every((ev) => ev.alarmTrigger === null)).toBe(true);

    // Change to 60m before a custom download -> writes -PT60M
    await useTool(page, 'export-feeds-btn');
    await expect(page.getByTestId('builder-reminder-0')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('builder-reminder-60').click();

    const custom60Promise = page.waitForEvent('download');
    await page.getByTestId('builder-download-btn').click();
    const custom60Ics = await readFile((await (await custom60Promise).path())!, 'utf8');
    const custom60Events = parseIcsEvents(custom60Ics);
    expect(custom60Events).toHaveLength(7); // Sweden's 5 games plus bronze and gold
    expect(custom60Events.every((ev) => ev.alarmTrigger === '-PT60M')).toBe(true);
    await page.keyboard.press('Escape');
    await expectReminder('60 min');
  });

  test('custom download deduplicates nations and stages, supports All 29 preset, traps keyboard focus, and restores focus on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');

    const openBtn = page.getByTestId('tools-menu-btn');
    await useTool(page, 'export-feeds-btn');

    const modal = page.getByTestId('export-feeds-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toHaveAttribute('role', 'dialog');
    await expect(modal).toHaveAttribute('aria-modal', 'true');

    // Focus must move inside the modal and stay trapped on Shift+Tab / Tab
    const closeBtn = page.getByTestId('export-feeds-close');
    await expect(closeBtn).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const focusStillInsideAfterShiftTab = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="export-feeds-modal"]');
      return Boolean(dialog && document.activeElement && dialog.contains(document.activeElement));
    });
    expect(focusStillInsideAfterShiftTab).toBe(true);

    // An empty selection disables download
    await page.getByTestId('builder-clear-btn').click();
    await expect(page.getByTestId('builder-match-count')).toHaveText('0 games selected');
    await expect(page.getByTestId('builder-download-btn')).toBeDisabled();

    // Combine CAN + CZE (share g19 in Group B -> 9 deduplicated games) + Gold Medal (1) = 10 games
    await page.getByTestId('builder-team-CAN').click();
    await expect(page.getByTestId('builder-match-count')).toHaveText('5 games selected');

    await page.getByTestId('builder-team-CZE').click();
    await expect(page.getByTestId('builder-match-count')).toHaveText('9 games selected');

    await page.getByTestId('builder-stage-gold-medal').click();
    await expect(page.getByTestId('builder-match-count')).toHaveText('10 games selected');

    const customDlPromise = page.waitForEvent('download');
    await page.getByTestId('builder-download-btn').click();
    const customDl = await customDlPromise;
    expect(customDl.suggestedFilename()).toBe('wjc2027-custom-10-games.ics');

    const customIcs = await readFile((await customDl.path())!, 'utf8');
    const customEvents = parseIcsEvents(customIcs);
    expect(customEvents).toHaveLength(10);
    expect(new Set(customEvents.map((e) => e.uid)).size).toBe(10);
    const encoder = new TextEncoder();
    for (const line of customIcs.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    // All 29 games preset
    await page.getByTestId('builder-preset-all').click();
    await expect(page.getByTestId('builder-match-count')).toHaveText('29 games selected');

    const allDlPromise = page.waitForEvent('download');
    await page.getByTestId('builder-download-btn').click();
    const allDl = await allDlPromise;
    expect(allDl.suggestedFilename()).toBe('wjc2027-all-29-games.ics');
    const allIcs = await readFile((await allDl.path())!, 'utf8');
    expect(parseIcsEvents(allIcs)).toHaveLength(29);

    // Copy hygiene inside builder (including the help steps)
    const help = page.getByTestId('calendar-help');
    await help.locator('summary').click();
    await expect(help.getByRole('listitem')).toHaveCount(3);
    const modalText = await modal.innerText();
    expect(modalText).not.toContain('—');
    expect(modalText).not.toContain('·');

    // Escape closes modal and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(openBtn).toBeFocused();
  });

  test('game cards expose Outlook Web links and calendar help opens cleanly on demand across desktop and mobile', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      for (const theme of THEMES) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?tz=America/Edmonton&day=2026-12-26&theme=${theme}`);

        // Outlook Web compose link sits alongside .ics and Google Calendar
        await page.getByTestId('add-btn-g01').click();
        const outlookLink = page.getByTestId('outlook-btn-g01');
        await expect(outlookLink).toBeVisible();
        const href = await outlookLink.getAttribute('href');
        expect(href).not.toBeNull();
        const parsedUrl = new URL(href!);
        expect(parsedUrl.hostname).toBe('outlook.live.com');
        expect(parsedUrl.pathname).toBe('/calendar/0/deeplink/compose');
        expect(parsedUrl.searchParams.get('startdt')).toBe('2026-12-26T18:00:00Z');
        expect(parsedUrl.searchParams.get('enddt')).toBe('2026-12-26T20:30:00Z');
        expect(parsedUrl.searchParams.get('subject')).toContain('Czechia vs Norway');
        expect(parsedUrl.searchParams.get('location')).toContain('Rogers Place');
        expect(parsedUrl.searchParams.get('body')).toContain(
          'https://www.iihf.com/en/events/2027/wm20'
        );
        await page.keyboard.press('Escape');

        // The help steps live only in the dialog, collapsed by default
        const helpPanel = page.getByTestId('calendar-help');
        await expect(helpPanel).toHaveCount(0);
        const openBtn = page.getByTestId('tools-menu-btn');
        await useTool(page, 'export-feeds-btn');
        await expect(helpPanel).toHaveCount(1);
        await expect(helpPanel.getByRole('list')).toBeHidden();

        await helpPanel.locator('summary').click();
        await expect(helpPanel.getByRole('list')).toBeVisible();
        await expect(helpPanel).toContainText('Apple Calendar');
        await expect(helpPanel).toContainText('Google Calendar');
        await expect(helpPanel).toContainText('Outlook');

        const bodyText = await page.locator('body').innerText();
        expect(bodyText).not.toContain('—');
        expect(bodyText).not.toContain('·');

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        await page.keyboard.press('Escape');
        await expect(helpPanel).toHaveCount(0);
        await expect(openBtn).toBeFocused();
      }
    }
  });

  test('Export & Feeds keeps focus stable across App re-renders and its download confirmation reverts cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    // The dialog must NOT steal focus on reminder change or download, and the download button must revert from "File ready"
    const openBtn = page.getByTestId('tools-menu-btn');
    await useTool(page, 'export-feeds-btn');
    await expect(page.getByTestId('export-feeds-close')).toBeFocused();

    await page.getByTestId('builder-clear-btn').click();
    await page.getByTestId('builder-team-CAN').click();
    const reminder60Btn = page.getByTestId('builder-reminder-60');
    await reminder60Btn.focus();
    await reminder60Btn.click();
    await expect(reminder60Btn).toBeFocused();

    const downloadBtn = page.getByTestId('builder-download-btn');
    const dlPromise = page.waitForEvent('download');
    await downloadBtn.click();
    await dlPromise;

    await expect(downloadBtn).toHaveAttribute('data-confirmed', 'true');
    await expect(downloadBtn).toContainText('File ready');
    await expect(downloadBtn).toBeFocused();

    // The next step is announced in place, where a toast would cover the phone footer
    await expect(page.getByTestId('export-feeds-modal').getByRole('status')).toContainText('Open the file to add them to your calendar');

    // Download button must revert back from "File ready" after ~2.4s
    await expect(downloadBtn).toHaveAttribute('data-confirmed', 'false', { timeout: 5000 });
    await expect(downloadBtn).toHaveText('Download 5 games');

    // Pressing Escape after multiple App re-renders must still restore focus to the trigger
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('export-feeds-modal')).toHaveCount(0);
    await expect(openBtn).toBeFocused();
  });

  test('custom download opens ready to use, and presets and Clear drive the count and the .ics content', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    const count = page.getByTestId('builder-match-count');
    const downloadBtn = page.getByTestId('builder-download-btn');
    const preset = (name: string) => page.getByRole('button', { name, exact: true });
    const downloadGameNumbers = async () => {
      const promise = page.waitForEvent('download');
      await downloadBtn.click();
      const events = parseIcsEvents(await readFile((await (await promise).path())!, 'utf8'));
      return events.map((ev) => GAMES.find((g) => buildGameEventUid(g.gameNumber) === ev.uid)?.gameNumber);
    };
    const playoffs = GAMES.filter((g) => g.isPlayoff).map((g) => g.gameNumber);

    // No highlight: the playoffs are preselected
    await useTool(page, 'export-feeds-btn');
    await expect(page.getByRole('tab', { name: 'Custom download' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(preset('Playoffs & Medals')).toHaveAttribute('aria-pressed', 'true');
    await expect(downloadBtn).toHaveText(`Download ${playoffs.length} games`);
    expect(await downloadGameNumbers()).toEqual(playoffs);

    await preset('Gold & Bronze').click();
    await expect(count).toHaveText('2 games selected');
    await expect(preset('Playoffs & Medals')).toHaveAttribute('aria-pressed', 'false');
    await preset('All 29 games').click();
    await expect(downloadBtn).toHaveText('Download 29 games');

    await preset('Clear').click();
    await expect(count).toHaveText('0 games selected');
    await expect(downloadBtn).toBeDisabled();
    await page.keyboard.press('Escape');

    // Highlighted nation: its games plus bronze and gold
    await page.getByTestId('nation-select').selectOption('CAN');
    await useTool(page, 'export-feeds-btn');
    await expect(page.getByTestId('builder-team-CAN')).toHaveAttribute('aria-pressed', 'true');
    await expect(downloadBtn).toHaveText('Download 7 games');
    expect(await downloadGameNumbers()).toEqual([3, 10, 13, 19, 25, 28, 29]);

    // Its group already contains the preliminary games; the quarterfinal is still included
    await page.getByTestId('builder-stage-group-b').click();
    await expect(count).toHaveText('13 games selected');
  });

  test('Export & Feeds tabs follow the arrow keys, keep choices, trap focus, and speak plain hockey-fan language', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
      await useTool(page, 'export-feeds-btn');
      const modal = page.getByTestId('export-feeds-modal');
      const download = page.getByRole('tab', { name: 'Custom download' });
      const feed = page.getByRole('tab', { name: 'Live calendar feed' });
      await page.getByTestId('builder-preset-medals').click();

      const checkTab = async () => {
        const help = modal.locator('details');
        await expect(help).toHaveCount(1);
        await help.locator('summary').click();
        expect(await modal.innerText()).not.toMatch(
          /RFC 5545|stable event IDs|webcal|HTTPS URL|UTC times|[\u2014\u00b7]/i
        );
        expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        // Focus cycles inside the dialog in both directions, whatever the tab holds.
        for (const [from, key] of [
          [modal.locator('.builder-footer-btn').last(), 'Tab'],
          [page.getByTestId('export-feeds-close'), 'Shift+Tab'],
        ] as const) {
          await from.focus();
          await page.keyboard.press(key);
          expect(await modal.evaluate((el) => el.contains(document.activeElement))).toBe(true);
          await expect(from).not.toBeFocused();
        }
      };

      await checkTab();
      await expect(modal.getByRole('group', { name: /Reminder/ })).toHaveCount(1);

      await download.focus();
      await page.keyboard.press('ArrowRight');
      await expect(feed).toBeFocused();
      await expect(feed).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel', { name: 'Live calendar feed' })).toContainText(
        'always 15 min'
      );
      await checkTab();

      await feed.focus();
      await page.keyboard.press('Home');
      await expect(download).toBeFocused();
      await expect(page.getByTestId('builder-match-count')).toHaveText('2 games selected');
      await page.keyboard.press('ArrowLeft');
      await expect(feed).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);

      // The page itself ends after the games with the attribution footer.
      expect(
        await page.evaluate(() => document.querySelector('.app-main')!.lastElementChild!.id)
      ).toBe('rink-schedule-panel');
      await expect(page.locator('.site-footer')).toContainText('IIHF');
    }
  });

  test('feed link stays hidden until copying fails or the visitor asks for it', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
      });
    });
    const linkInput = page.getByTestId('feed-link-input');
    const expectSelected = async () => {
      await expect(linkInput).toBeFocused();
      await expect(linkInput).toHaveValue('https://worldjuniors.vercel.app/feeds/can.ics');
      expect(
        await linkInput.evaluate((el: HTMLInputElement) =>
          el.value.slice(el.selectionStart!, el.selectionEnd!)
        )
      ).toBe('https://worldjuniors.vercel.app/feeds/can.ics');
    };

    for (const trigger of ['feed-copy-btn', 'feed-show-link-btn']) {
      await page.goto('/calendar?team=CAN');
      await expect(page.getByTestId('feed-scope-select')).toHaveValue('can');
      await expect(linkInput).toHaveCount(0);
      await page.getByTestId(trigger).click();
      await expectSelected();
      await expect(page.getByTestId('feed-status')).toContainText('Copy the selected link');
      await expect(page.getByTestId('feed-copy-btn')).toHaveText('Copy feed link');
    }
  });

  test('searchable IANA timezone combobox supports presets, half-hour zones, WCAG AA keyboard flow, and mobile touch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const combobox = page.getByTestId('timezone-combobox');
    await expect(combobox).toHaveAttribute('role', 'combobox');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).not.toHaveAttribute('aria-controls');

    // Open with empty query: curated presets pinned at top
    await combobox.click();
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    const listbox = page.getByTestId('timezone-listbox');
    await expect(listbox).toBeVisible();
    await expect(listbox).toHaveAttribute('role', 'listbox');
    const listboxId = await listbox.getAttribute('id');
    expect(listboxId).toBeTruthy();
    await expect(combobox).toHaveAttribute('aria-controls', listboxId!);

    const firstGroupHeading = listbox.locator('.tz-group-heading').first();
    await expect(firstGroupHeading).toHaveText('North America');
    await expect(listbox.locator('[data-tz-id="America/Edmonton"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // Zero em dashes or middle dots inside open timezone popover
    const popoverText = await page.getByTestId('timezone-popover').innerText();
    expect(popoverText).not.toContain('—');
    expect(popoverText).not.toContain('·');

    // Keyboard ArrowDown / ArrowUp updates aria-activedescendant, Escape closes cleanly
    const initialActive = await combobox.getAttribute('aria-activedescendant');
    await page.keyboard.press('ArrowDown');
    const nextActive = await combobox.getAttribute('aria-activedescendant');
    expect(nextActive).toBeTruthy();
    expect(nextActive).not.toBe(initialActive);
    await page.keyboard.press('ArrowUp');
    await expect(combobox).toHaveAttribute('aria-activedescendant', initialActive!);

    await page.keyboard.press('Escape');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).not.toHaveAttribute('aria-controls');
    await expect(combobox).toBeFocused();

    // Search half-hour Newfoundland zone by UTC offset (-3:30) and select via Enter
    await combobox.click();
    await combobox.fill('-3:30');
    const stJohnsOption = listbox.locator('[data-tz-id="America/St_Johns"]');
    await expect(stJohnsOption).toBeVisible();
    await page.keyboard.press('Enter');

    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).toHaveAttribute('data-value', 'America/St_Johns');
    await expect(page).toHaveURL(/tz=America%2FSt_Johns/);
    // Game 1 (18:00Z) in America/St_Johns (UTC-3:30) is 2:30 PM NST
    await expect(page.getByTestId('game-card-g01')).toContainText('2:30 PM');
    await expect(page.getByTestId('game-card-g01')).toContainText('NST');

    // Search 45-minute zone (+5:45) and verify Nepal appears
    await combobox.click();
    await combobox.fill('+5:45');
    await expect(listbox.locator('[role="option"]').first()).toContainText('UTC+05:45');

    // Search by country name across full catalog (Austria -> Europe/Vienna) and abbreviation (EET -> Europe/Athens)
    await combobox.fill('Austria');
    await expect(listbox.locator('[data-tz-id="Europe/Vienna"]')).toBeVisible();
    await combobox.fill('EET');
    await expect(listbox.locator('[data-tz-id="Europe/Athens"]')).toBeVisible();

    // Search US city (Seattle) selects America/Los_Angeles (PST, 10:00 AM), not Vancouver (PDT, 11:00 AM)
    await combobox.fill('Seattle');
    await page.keyboard.press('Enter');
    await expect(combobox).toHaveAttribute('data-value', 'America/Los_Angeles');
    await expect(page.getByTestId('game-card-g01')).toContainText('10:00 AM');
    await expect(page.getByTestId('game-card-g01')).toContainText('PST');

    // Switching to a European zone auto-defaults to 24h clock when clock wasn't manually set
    await combobox.click();
    await combobox.fill('Europe/Stockholm');
    await page.keyboard.press('Enter');
    await expect(combobox).toHaveAttribute('data-value', 'Europe/Stockholm');
    await expect(page.getByTestId('clock-toggle-btn')).toHaveAttribute('aria-pressed', 'true');

    // Mobile 390px viewport opens cleanly with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await combobox.click();
    await expect(listbox).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await listbox.locator('[data-tz-id="America/Edmonton"]').click();
    await expect(combobox).toHaveAttribute('data-value', 'America/Edmonton');
  });

  test('clock-mocked pre-tournament countdown omits seconds, stays quiet while the opener fits, and hides timeline now marker', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-12-23T12:00:00Z') });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const countdown = page.getByTestId('live-countdown');
    await expect(countdown).toBeVisible();
    await expect(countdown).toHaveAttribute('data-phase', 'pre-tournament');
    await expect(countdown).toContainText('Opening puck drop in');
    await expect(page.getByTestId('live-countdown-timer')).toHaveText('3d 6h 00m');
    await expect(page.getByTestId('timeline-now-marker')).toHaveCount(0);

    // The opener is already listed below, so the strip never repeats its matchup or time.
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(countdown).toContainText('In your window');
    await expect(countdown).not.toContainText('CZE');
    await expect(countdown).not.toContainText('12:00');
    const readout = await page.getByTestId('window-readout').innerText();
    await countdown.click();
    await expect(page.getByTestId('game-card-g01')).toBeFocused();
    await expect(page.getByTestId('window-readout')).toHaveText(readout);

    await page.clock.runFor(5000);
    await expect(page.getByTestId('live-countdown-timer')).toHaveText('3d 5h 59m');

    // On another day the strip names the game, and the whole strip jumps to it.
    await page.locator('[data-day-key="2026-12-28"]').click();
    await expect(page.getByTestId('live-countdown-matchup')).toHaveText('CZE vs NOR');
    await expect(countdown).toContainText('Sat, Dec 26, 12:00 PM MDT');
    await expect(countdown).toHaveAccessibleName(
      'Opening puck drop in 3d 5h 59m, CZE vs NOR, Sat, Dec 26, 12:00 PM MDT. Jump to game'
    );
    const text = await countdown.innerText();
    expect(text).not.toContain('—');
    expect(text).not.toContain('·');
    await countdown.click({ position: { x: 4, y: 40 } });
    await expect(page.locator('[data-day-key="2026-12-26"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(countdown).toContainText('In your window');
  });

  test('clock-mocked mid-tournament countdown and timeline now marker position accurately across timezones and respect reduced motion', async ({
    page,
  }) => {
    // Dec 26 19:15:00Z = 1:15 PM MDT in Edmonton (795m), 3:45 PM NST in St. John's (945m)
    await page.clock.install({ time: new Date('2026-12-26T19:15:00Z') });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');

    const countdown = page.getByTestId('live-countdown');
    await expect(countdown).toBeVisible();
    await expect(countdown).toHaveAttribute('data-phase', 'during-tournament');
    await expect(countdown).toContainText('Next puck drop in');
    await expect(page.getByTestId('live-countdown-timer')).toHaveText('1h 15m 00s');
    await expect(page.getByTestId('live-countdown-matchup')).toHaveText('SWE vs FIN');

    const nowMarker = page.getByTestId('timeline-now-marker');
    await expect(nowMarker).toBeVisible();
    await expect(nowMarker).toHaveAttribute('data-minutes', '795');
    await expect(nowMarker).toHaveAttribute('data-time-label', '1:15 PM');

    // Verify exact pixel alignment on the mapped track and reduced-motion compliance
    const markerMetrics = await page.evaluate((expectedPercent) => {
      const track = document.querySelector('.rink-track')!.getBoundingClientRect();
      const marker = document.querySelector('[data-testid="timeline-now-marker"]')!.getBoundingClientRect();
      const nowDotAnim = window.getComputedStyle(document.querySelector('.rink-now-dot')!).animationName;
      const markerCenterX = marker.left + marker.width / 2;
      const expectedCenterX = track.left + (expectedPercent / 100) * track.width;
      return {
        deltaPx: Math.abs(markerCenterX - expectedCenterX),
        nowDotAnim,
      };
    }, openingScale.toPercent(795));
    expect(markerMetrics.deltaPx).toBeLessThanOrEqual(2);
    expect(markerMetrics.nowDotAnim).toBe('none');

    // Advance clock 1 minute -> countdown and now marker both update
    await page.clock.runFor(60_000);
    await expect(page.getByTestId('live-countdown-timer')).toHaveText('1h 14m 00s');
    await expect(nowMarker).toHaveAttribute('data-minutes', '796');
    await expect(nowMarker).toHaveAttribute('data-time-label', '1:16 PM');

    // Viewing another date hides the now marker; clicking the countdown strip jumps back to G02
    await page.locator('[data-day-key="2026-12-27"]').click();
    await expect(nowMarker).toHaveCount(0);

    await page.getByTestId('live-countdown').click();
    await expect(page.locator('[data-day-key="2026-12-26"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('game-card-g02')).toBeVisible();
    await expect(nowMarker).toBeVisible();

    // Switching to half-hour Newfoundland zone shifts now marker to 3:46 PM NST (946m)
    const combobox = page.getByTestId('timezone-combobox');
    await combobox.click();
    await combobox.fill('America/St_Johns');
    await page.keyboard.press('Enter');
    await expect(nowMarker).toHaveAttribute('data-minutes', '946');
    await expect(nowMarker).toHaveAttribute('data-time-label', '3:46 PM');
  });

  test('clock-mocked post-tournament state hides both countdown and timeline now marker gracefully', async ({
    page,
  }) => {
    // 5 minutes after Gold Medal Game ends (2027-01-06T04:00:00Z), still Jan 5 local date in Edmonton
    await page.clock.install({ time: new Date('2027-01-06T04:05:00Z') });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2027-01-05&theme=light');

    await expect(page.getByTestId('game-card-g28')).toBeVisible();
    await expect(page.getByTestId('live-countdown')).toHaveCount(0);
    await expect(page.getByTestId('timeline-now-marker')).toHaveCount(0);
  });
});

test.describe('rink framing, rail grips, share menu and nation auto-jump (#25)', () => {
  const OPENING = '/?tz=America/Edmonton&day=2026-12-26&theme=light';

  /** Real hit boxes (a centered ::before apron included) of everything a visitor can press in the rink. */
  const readHitBoxes = (page: Page) =>
    page.evaluate(() => {
      const names = ['.duration-btn', '.resize-grip', '.puck-marker', '.rink-footer-row button', '.rink-rest-btn', '.nation-jump-btn'];
      return [...document.querySelectorAll<HTMLElement>(names.join(','))].map((el) => {
        const r = el.getBoundingClientRect();
        const apron = window.getComputedStyle(el, '::before');
        const has = apron.content !== 'none' && apron.position === 'absolute';
        const width = Math.max(r.width, has ? parseFloat(apron.width) : 0);
        const height = Math.max(r.height, has ? parseFloat(apron.height) : 0);
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        return {
          name: `${el.className} ${el.dataset.testid ?? el.dataset.gameId ?? el.textContent}`,
          left: cx - width / 2,
          right: cx + width / 2,
          top: cy - height / 2,
          bottom: cy + height / 2,
        };
      });
    });

  type Box = { name: string; left: number; right: number; top: number; bottom: number };
  const overlapping = (boxes: Box[]) =>
    boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter(
          (b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
        )
        .map((b) => `${a.name} x ${b.name}`)
    );

  const dragBy = async (page: Page, testId: string, dx: number, release = true) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 8 });
    if (release) await page.mouse.up();
  };

  const windowParams = (page: Page) => {
    const params = new URL(page.url()).searchParams;
    return ['day', 'start', 'duration'].map((key) => params.get(key)).join(' ');
  };

  for (const vp of VIEWPORTS) {
    test(`a day without a morning puck drop folds its night: games fill the sheet and ticks stay true (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(OPENING);
      await expect(page.getByTestId('rink-fold')).toHaveText('Quiet until 10 AM');

      const sheet = await page.evaluate(() => {
        const track = document.querySelector('.rink-track')!.getBoundingClientRect();
        const percent = (x: number) => ((x - track.left) / track.width) * 100;
        const trails = [...document.querySelectorAll('.puck-duration-trail')].map((el) =>
          el.getBoundingClientRect()
        );
        return {
          span: percent(Math.max(...trails.map((t) => t.right))) - percent(Math.min(...trails.map((t) => t.left))),
          foldEnd: percent(document.querySelector('.rink-fold')!.getBoundingClientRect().right),
          ticks: [...document.querySelectorAll<HTMLElement>('.rink-axis-tick')]
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width > 0)
            .map(({ el, r }) => ({
              hour: Number(el.dataset.hour),
              percent: percent(r.left + r.width / 2),
              left: r.left,
              right: r.right,
            })),
          pucks: [...document.querySelectorAll<HTMLElement>('.puck-marker')].map((el) => {
            const r = el.getBoundingClientRect();
            return percent(r.left + r.width / 2);
          }),
        };
      });
      expect(sheet.span).toBeGreaterThan(60);
      expect(sheet.foldEnd).toBeCloseTo(10, 0);
      expect(sheet.ticks.length).toBeGreaterThanOrEqual(5);
      expect([sheet.ticks[0].hour, sheet.ticks.at(-1)!.hour]).toEqual([0, 24]);
      sheet.ticks.forEach((tick, i) => {
        expect(Math.abs(tick.percent - openingScale.toPercent(tick.hour * 60))).toBeLessThan(0.5);
        if (i > 0) expect(tick.left).toBeGreaterThan(sheet.ticks[i - 1].right + 2);
      });
      [720, 870, 1020, 1170].forEach((minute, i) => {
        expect(Math.abs(sheet.pucks[i] - openingScale.toPercent(minute))).toBeLessThan(0.5);
      });

      // After-midnight games keep the plain 24-hour scale, and all of them are on the sheet.
      await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&theme=light');
      await expect(page.getByTestId('rink-fold')).toHaveCount(0);
      await expect(page.locator('.puck-marker')).toHaveCount(4);
    });

    test(`grips never touch a puck or label, by default or with a puck on the window edge (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const query of [
        'tz=America/Edmonton&day=2026-12-26',
        'tz=America/Edmonton&day=2026-12-26&start=720&duration=150',
        'tz=America/Edmonton&day=2027-01-02&start=600&duration=270',
        'tz=Europe/Stockholm&day=2026-12-27&start=0&duration=150',
        'tz=Europe/Stockholm&day=2026-12-27&start=1140&duration=300',
      ]) {
        await page.goto(`/?${query}&theme=light`);
        await page.evaluate(() => document.fonts.ready);
        const { grips, others } = await page.evaluate(() => {
          const boxes = (selector: string) =>
            [...document.querySelectorAll(selector)]
              .map((el) => {
                const { left, right, top, bottom } = el.getBoundingClientRect();
                return { name: `${el.className} ${el.textContent}`, left, right, top, bottom };
              })
              .filter((b) => b.right > b.left);
          return {
            grips: boxes('.resize-grip'),
            others: boxes('.puck-disc, .puck-label, .puck-matchup-mini'),
          };
        });
        const pucks = (await readHitBoxes(page)).filter((b) => b.name.startsWith('puck-marker'));
        expect(grips).toHaveLength(2);
        for (const grip of grips) {
          expect(grip.right - grip.left).toBeGreaterThanOrEqual(44);
          expect(grip.bottom - grip.top).toBeGreaterThanOrEqual(44);
          for (const other of [...others, ...pucks]) {
            expect(overlapping([grip, other]), query).toEqual([]);
          }
        }
        expect(overlapping(others.filter((b) => !b.name.startsWith('puck-disc'))), query).toEqual([]);
      }
    });
  }

  test('dragging and resizing follow the pointer through the fold, reach midnight, and keep the 2.5h floor', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(OPENING);
    await expect(page).toHaveURL(/start=675&duration=240/);
    const track = (await page.locator('.rink-track').boundingBox())!;
    const px = (from: number, to: number) =>
      ((openingScale.toPercent(to) - openingScale.toPercent(from)) / 100) * track.width;

    // End grip: 3:15 PM to 5:15 PM lands on the same mapped position, and the edge is under the pointer.
    await dragBy(page, 'resize-right', px(915, 1035));
    await expect(page).toHaveURL(/start=675&duration=360/);
    await expect(page.getByTestId('window-readout')).toContainText('11:15 AM to 5:15 PM');

    // Start grip crosses into the folded hours and reaches midnight.
    await dragBy(page, 'resize-left', px(675, 300));
    await expect(page).toHaveURL(/start=300&duration=735/);
    await dragBy(page, 'resize-left', -200);
    await expect(page).toHaveURL(/start=0&duration=1035/);

    // Pushing one edge past the other stops at 150 minutes.
    await page.goto(OPENING);
    await dragBy(page, 'resize-right', -400);
    await expect(page).toHaveURL(/start=720&duration=150/); // 11:15 AM fits nothing, so it snaps on release
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&start=720&duration=150');
    await expect(page.getByTestId('window-readout')).toContainText('12:00 PM to 2:30 PM');
    await expect(page.locator('.duration-btn[aria-pressed="true"]')).toHaveCount(0);
  });

  test('edge times show only while adjusting, by pointer or keyboard, and stay inside the page at both ends', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240&theme=light');
      const start = page.getByTestId('resize-left');
      const end = page.getByTestId('resize-right');
      await expect(start).toHaveText('');

      await dragBy(page, 'resize-right', 40, false);
      await expect(start).toHaveText('12:00 AM');
      const readout = await page.getByTestId('window-readout').innerText();
      expect(readout).toContain(`12:00 AM to ${await end.innerText()}`);
      await page.mouse.up();
      await expect(end).toHaveText('');

      for (const [query, key, left, right] of [
        ['start=0&duration=240', '[', '12:00 AM', '3:30 AM'],
        ['start=1185&duration=240', 'ArrowRight', '8:00 PM', '12:00 AM'],
      ]) {
        await page.goto(`/?tz=Europe/Stockholm&day=2026-12-28&${query}&theme=light`);
        await page.getByTestId('window-sled').focus();
        await page.keyboard.press(key);
        await expect(start).toHaveText(left);
        await expect(end).toHaveText(right);
        await expect(page.getByTestId('window-readout')).toContainText(`${left} to ${right}`);
        await page.waitForTimeout(700); // the window springs into place
        const clipped = await page.evaluate(() =>
          [...document.querySelectorAll('.resize-grip-tab')].filter((tab) => {
            const r = tab.getBoundingClientRect();
            const deck = document.querySelector('.rink-deck')!.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + 2, r.top + r.height / 2);
            const far = document.elementFromPoint(r.right - 2, r.top + r.height / 2);
            return r.left < deck.left || r.right > deck.right || !tab.contains(top) || !tab.contains(far);
          }).length
        );
        expect(clipped).toBe(0);
      }
      await page.getByTestId('share-menu-btn').focus();
      await expect(start).toHaveText('');
    }
  });

  test('header and footer stay quiet: four presets, plain fit rule, no default count, Undo named per pointer', async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(OPENING);
    await expect(page.locator('.duration-btn')).toHaveText(['3h', '4h', '6h', 'All']);
    await expect(page.locator('.rink-deck-header')).toContainText('Games you can watch start to finish');
    await expect(page.locator('.rink-deck-header')).not.toContainText('Guide');
    await expect(page.getByTestId('snap-feedback')).toBeEmpty();
    await expect(page.getByTestId('fit-status')).toHaveText('1 of 4 games fits the window');
    await expect(page.getByTestId('fit-status')).toHaveAttribute('role', 'status');
    await page.getByTestId('next-puck-btn').click();
    await expect(page.getByTestId('snap-feedback')).toContainText('Jumped to next puck drop');
    await expect(page.getByRole('button', { name: 'Undo (Z)' })).toBeVisible();

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const phonePage = await phone.newPage();
    await phonePage.goto(OPENING);
    await phonePage.getByTestId('next-puck-btn').tap();
    await expect(phonePage.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    await phone.close();
  });

  test('Share is one keyboard-friendly menu with a link and a text plan', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(OPENING);
    const trigger = page.getByTestId('share-menu-btn');
    const menu = page.getByRole('menu', { name: 'Share' });
    const link = page.getByRole('menuitem', { name: 'Copy link' });
    const plan = page.getByRole('menuitem', { name: 'Copy text plan' });
    await expect(page.getByRole('button', { name: /copy window|share window/i })).toHaveCount(0);

    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(link).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(plan).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(link).toBeFocused();
    await page.keyboard.press('End');
    await expect(plan).toBeFocused();
    for (const item of [link, plan]) {
      const box = (await item.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await page.keyboard.press('ArrowUp');
    await expect(plan).toBeFocused();
    await page.getByTestId('window-readout').click();
    await expect(menu).toHaveCount(0);

    // A rest day has a link to share but no plan.
    await page.goto('/?tz=America/Edmonton&day=2027-01-01');
    await trigger.click();
    await expect(link).toBeFocused();
    await expect(plan).toBeDisabled();
  });

  test('highlighting an off-day nation jumps to its next game day, and Undo restores day, window and highlight', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-28&start=840&duration=360&theme=light');
    await expect(page.getByTestId('results-heading')).toHaveText('2 games fit your window');
    const select = page.getByTestId('nation-select');
    const tab = (day: string) => page.locator(`[data-day-key="${day}"][aria-selected="true"]`);

    for (const undo of ['button', 'key'] as const) {
      await select.focus();
      await select.selectOption('SWE');
      await expect(tab('2026-12-29')).toHaveCount(1);
      await expect(page.getByTestId('game-card-g14')).toHaveAttribute('data-highlighted', 'true');
      await expect(page.getByTestId('snap-feedback')).toContainText('Jumped to the next Sweden game');
      await expect(page.getByTestId('nation-offday-cue')).toHaveCount(0);
      // Focus is still on the picker here, so the shortcut has to work from it.
      if (undo === 'button') await page.getByTestId('undo-snap-btn').click();
      else await page.keyboard.press('z');
      await expect(select).toHaveValue('');
      await expect.poll(() => windowParams(page)).toBe('2026-12-28 840 360');
      await expect(page.getByTestId('undo-snap-btn')).toHaveCount(0);
    }

    // A nation whose game already fits the window never moves the visitor.
    const playing = GAMES.find((g) => g.id === 'g09')!.home.code;
    await select.selectOption(playing);
    await expect(select).toHaveValue(playing);
    expect(windowParams(page)).toBe('2026-12-28 840 360');
    await expect(page.getByTestId('undo-snap-btn')).toHaveCount(0);

    // Changing the highlight after a jump keeps the way back, without reverting the newer choice.
    await select.selectOption('SWE');
    await expect(tab('2026-12-29')).toHaveCount(1);
    await page.getByTestId('nation-clear-btn').click();
    await page.getByTestId('undo-snap-btn').click();
    await expect(tab('2026-12-28')).toHaveCount(1);
    await expect(select).toHaveValue('');

    // No later game: the nearest earlier one.
    await page.goto('/?tz=America/Edmonton&day=2027-01-05&theme=light');
    await select.selectOption('SWE');
    await expect(page.getByTestId('snap-feedback')).toContainText('Jumped back to the last Sweden game');
    await expect(page.locator('[data-testid="games-list"] [data-highlighted="true"]')).toHaveCount(1);
  });

  test('highlighting a team that plays outside the window moves the window to its game, with Undo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Toronto&day=2026-12-26&start=735&duration=240&theme=light');
    const select = page.getByTestId('nation-select');
    const batch = page.getByTestId('batch-ics-btn');
    const highlighted = page.locator('[data-testid="games-list"] [data-highlighted="true"]');
    await expect(page.getByTestId('game-card-g01')).toBeVisible();

    await select.selectOption('CAN');
    await expect(highlighted).toHaveCount(1);
    await expect(page.getByTestId('snap-feedback')).toContainText('Showing 6:00 PM');
    await expect(batch).toHaveText('Add all 5 Canada games');
    await expect.poll(() => windowParams(page)).toBe('2026-12-26 1035 240');

    await page.getByTestId('undo-snap-btn').click();
    await expect(select).toHaveValue('');
    await expect(page.getByTestId('snap-feedback')).toContainText(
      'Restored previous window and highlight.'
    );
    await expect.poll(() => windowParams(page)).toBe('2026-12-26 735 240');

    // Moving the window off the team's game takes the team's batch button away with it.
    await select.selectOption('CAN');
    await expect(batch).toBeVisible();
    await page.getByRole('button', { name: /^Center window on Czechia/ }).click();
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(batch).toHaveCount(0);

    // A link that names no start opens on the team's game; an explicit start is kept.
    await page.goto('/?tz=America/Toronto&day=2026-12-26&team=CAN');
    await expect(highlighted).toHaveCount(1);
    await page.goto('/?tz=America/Toronto&day=2026-12-26&start=735&duration=240&team=CAN');
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await expect(highlighted).toHaveCount(0);
    await expect(batch).toHaveCount(0);

    // Picking a day where nothing fits the window, or a new timezone, also leads with the team.
    await page.goto('/?tz=America/Toronto&day=2026-12-28&start=0&duration=240&team=CAN');
    await page.locator('[data-day-key="2026-12-26"]').click();
    await expect(highlighted).toHaveCount(1);
    await page.goto('/?tz=America/Toronto&day=2026-12-26&start=735&duration=240&team=CAN');
    await page.getByTestId('timezone-combobox').click();
    await page.getByRole('option', { name: /Vancouver/ }).first().click();
    await expect(highlighted).toHaveCount(1);
  });

  test('a team link opens on the named day, or on the first game day when it names none', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const openingTeams = GAMES.slice(0, 4).flatMap((g) => [g.away.code, g.home.code]);
    const [code] = Object.keys(TEAMS).filter(
      (c) => !TEAMS[c].isTbd && !openingTeams.includes(c) && GAMES.some((g) => [g.away.code, g.home.code].includes(c))
    );
    await page.goto(`/?tz=America/Edmonton&team=${code}`);
    await expect(page.locator('[data-testid="games-list"] [data-highlighted="true"]')).toHaveCount(1);
    await page.goto(`/?tz=America/Edmonton&day=2026-12-26&team=${code}`);
    await expect(page.locator('[data-day-key="2026-12-26"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('nation-offday-cue')).toBeVisible();
  });

  test('phone controls all have separate 44px targets, with no overflow or truncated text', async ({
    page,
  }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [query, jump] of [
        ['day=2026-12-26', true],
        ['day=2027-01-02&duration=1440', false],
        ['day=2027-01-02&start=600&duration=150', true],
        ['day=2026-12-28&team=SWE', false],
        ['day=2027-01-01', false],
      ] as const) {
        await page.goto(`/?tz=America/Edmonton&${query}&theme=light`);
        await page.evaluate(() => document.fonts.ready);
        if (jump) {
          await page.getByTestId('next-puck-btn').click();
          await expect(page.getByTestId('undo-snap-btn')).toBeVisible();
          await page.waitForTimeout(700); // the window springs into place
        }
        const layout = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          truncated: [...document.querySelectorAll('.rink-deck *')]
            .filter(
              (el) =>
                el.clientWidth > 1 &&
                el.scrollWidth > el.clientWidth + 1 &&
                window.getComputedStyle(el).overflowX !== 'visible' &&
                !el.matches('.rink-surface')
            )
            .map((el) => el.className),
        }));
        expect(layout, `${width} ${query}`).toEqual({ overflow: 0, truncated: [] });
        if (width === 360) continue;
        const boxes = await readHitBoxes(page);
        expect(boxes.length).toBeGreaterThan(5);
        for (const box of boxes) {
          expect(box.right - box.left, `${query} ${box.name}`).toBeGreaterThanOrEqual(43.9);
          expect(box.bottom - box.top, `${query} ${box.name}`).toBeGreaterThanOrEqual(43.9);
        }
        expect(overlapping(boxes), query).toEqual([]);
      }
    }
  });
});

test.describe('editorial type scale, night arena and unboxed chrome (#24)', () => {
  // Boxed-chrome layout this issue replaced, measured at 390x844.
  const PREVIOUS_390 = { topbarHeight: 128.5, rinkTop: 338.3 };

  test('topbar controls are frameless 44px targets, theme is an icon button, and the rink never moves down at 390px', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/?tz=America/Edmonton&day=2026-12-26&team=SUI&theme=light');
      await page.evaluate(() => document.fonts.ready);

      const chrome = await page.evaluate(() =>
        [
          '.brand-mark',
          '.tz-picker',
          '.nation-picker',
          '.nation-clear-btn',
          '.clock-btn',
          '.theme-btn',
        ].map((selector) => {
          const el = document.querySelector(selector)!;
          const cs = window.getComputedStyle(el);
          const { width, height } = el.getBoundingClientRect();
          return { selector, width, height, border: cs.borderTopWidth, shadow: cs.boxShadow };
        })
      );
      for (const item of chrome) {
        expect(item.border, item.selector).toBe('0px');
        expect(item.shadow, item.selector).toBe('none');
        if (item.selector === '.brand-mark') continue;
        expect(item.width, item.selector).toBeGreaterThanOrEqual(44);
        expect(item.height, item.selector).toBeGreaterThanOrEqual(44);
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const topbarBox = await page.locator('.topbar').boundingBox();
    const rinkBox = await page.getByTestId('rink-surface').boundingBox();
    expect(topbarBox!.height).toBeLessThanOrEqual(PREVIOUS_390.topbarHeight);
    expect(rinkBox!.y).toBeLessThanOrEqual(PREVIOUS_390.rinkTop);

    const themeBtn = page.getByTestId('theme-toggle');
    await expect(themeBtn).toHaveText('');
    await expect(themeBtn).toHaveAccessibleName('Switch to dark mode');
    await themeBtn.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(themeBtn).toHaveAccessibleName('Switch to light mode');

    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(themeBtn).toBeFocused();
    expect(await themeBtn.evaluate((el) => window.getComputedStyle(el).outlineStyle)).toBe('solid');
  });

  for (const [state, time, query] of [
    ['over 24h, already fits', '2026-12-16T05:00:00Z', 'day=2026-12-26'],
    ['over 24h, elsewhere', '2026-12-16T05:00:00Z', 'day=2026-12-28'],
    ['under 24h, elsewhere', '2026-12-25T18:00:01Z', 'day=2026-12-28'],
    ['long stage name', '2027-01-05T10:00:00Z', 'day=2026-12-28'],
  ] as const) {
    test(`countdown strip is one unboxed 44px button that never clips on phones (${state})`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date(time) });
      for (const width of [390, 360]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/?tz=America/Edmonton&${query}&theme=dark`);
        await page.evaluate(() => document.fonts.ready);
        const strip = page.getByTestId('live-countdown');
        await expect(strip).toBeVisible();
        const metrics = await strip.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const rule = document.querySelector('.topbar')!.getBoundingClientRect();
          const cs = window.getComputedStyle(el);
          const parts = [...el.querySelectorAll('*')]
            .map((node) => node.getBoundingClientRect())
            .filter((r) => r.width > 0);
          return {
            tag: el.tagName,
            nested: el.querySelectorAll('button, a').length,
            height: box.height,
            borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
            animations: el.getAnimations({ subtree: true }).length,
            gapBelowRule: box.top - rule.bottom,
            widthDelta: Math.abs(box.width - rule.width),
            escapes: parts.some(
              (r) =>
                r.left < box.left - 0.5 ||
                r.right > box.right + 0.5 ||
                r.top < box.top - 0.5 ||
                r.bottom > box.bottom + 0.5
            ),
            clipped: [el, ...el.querySelectorAll('span')].some(
              (node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1
            ),
            labelsOverlap: (() => {
              const [label, target] = [...el.children].map((c) => c.getBoundingClientRect());
              return label.right > target.left;
            })(),
            pageOverflow:
              document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        expect(metrics, `${width}px`).toMatchObject({
          tag: 'BUTTON',
          nested: 0,
          borders: ['0px', '0px', '0px', '0px'],
          animations: 0,
          escapes: false,
          clipped: false,
          labelsOverlap: false,
        });
        expect(metrics.height).toBeGreaterThanOrEqual(44);
        expect(Math.abs(metrics.gapBelowRule)).toBeLessThanOrEqual(1);
        expect(metrics.widthDelta).toBeLessThanOrEqual(1);
        expect(metrics.pageOverflow).toBeLessThanOrEqual(1);
      }
      await expect(page.getByTestId('live-countdown-timer')).toHaveText(
        time.startsWith('2026-12-16') ? /^\d+d \d+h \d\dm$/ : /^\d+h \d\dm \d\ds$/
      );
    });
  }

  test('day rail is one connected strip with hairlines, no Open tag, muted stages, and gold only for medals', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');

    const readRail = () =>
      page.evaluate(() => {
        const probe = document.createElement('span');
        document.body.append(probe);
        const resolve = (token: string) => {
          probe.style.color = `var(${token})`;
          return window.getComputedStyle(probe).color;
        };
        const muted = resolve('--ink-muted');
        const golds = ['--accent-gold', '--medal-bg'].map(resolve);
        probe.remove();
        const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
        return {
          muted,
          tabs: tabs.map((tab, i) => {
            const cs = window.getComputedStyle(tab);
            const box = tab.getBoundingClientRect();
            const tag = tab.querySelector('.day-tag');
            const hairline = window.getComputedStyle(tab, '::before');
            const dots = [...tab.querySelectorAll('.day-dot')].map(
              (dot) => window.getComputedStyle(dot).backgroundColor
            );
            return {
              key: tab.dataset.dayKey,
              name: tab.getAttribute('aria-label')!,
              text: tab.textContent!,
              border: cs.borderTopWidth,
              gap: i > 0 ? Math.abs(box.left - tabs[i - 1].getBoundingClientRect().right) : 0,
              hairline: hairline.content === 'none' ? null : hairline.width,
              tag: tag?.textContent ?? null,
              tagColor: tag ? window.getComputedStyle(tag).color : null,
              goldDots: dots.filter((c) => golds.includes(c)).length,
              goldText: [...tab.querySelectorAll('span')].some(
                (el) => el.textContent && golds.includes(window.getComputedStyle(el).color)
              ),
            };
          }),
        };
      });

    const rail = await readRail();
    expect(rail.tabs).toHaveLength(11);
    rail.tabs.forEach((tab, i) => {
      expect(tab.border, tab.key).toBe('0px');
      expect(tab.gap, tab.key).toBeLessThanOrEqual(0.5);
      expect(tab.hairline, tab.key).toBe(i === 0 ? null : '1px');
      expect(`${tab.name} ${tab.text}`, tab.key).not.toMatch(/open/i);
    });
    expect(rail.tabs.filter((t) => t.tag).map((t) => t.tag)).toEqual(['QFs', 'Semis', 'Medals']);
    for (const tag of ['QFs', 'Semis']) {
      expect(rail.tabs.find((t) => t.tag === tag)!.tagColor).toBe(rail.muted);
    }
    expect(rail.tabs.filter((t) => t.goldText || t.goldDots > 0).map((t) => t.key)).toEqual([
      '2027-01-05',
    ]);

    // In Stockholm bronze lands a local day before gold: there only its medal dot is gold.
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&theme=light');
    const stockholm = await readRail();
    expect(
      stockholm.tabs
        .filter((t) => t.goldText || t.goldDots > 0)
        .map(({ key, goldText, goldDots }) => ({ key, goldText, goldDots }))
    ).toEqual([
      { key: '2027-01-05', goldText: false, goldDots: 1 },
      { key: '2027-01-06', goldText: true, goldDots: 1 },
    ]);
  });

  /** Every visible text run with its size, styling, and WCAG contrast over composited backgrounds. */
  const auditText = (page: Page) =>
    page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      // Paints colors bottom to top, so alpha and color-mix() resolve exactly as on screen.
      const flatten = (layers: string[]) => {
        ctx.clearRect(0, 0, 1, 1);
        for (const layer of layers) {
          ctx.fillStyle = layer;
          ctx.fillRect(0, 0, 1, 1);
        }
        return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const elements = new Set<Element>(document.querySelectorAll('input, select, textarea'));
      while (walker.nextNode()) {
        if (walker.currentNode.textContent!.trim()) elements.add(walker.currentNode.parentElement!);
      }
      return [...elements]
        .filter(
          (el) =>
            !el.closest('script, style, option, .sr-only, .skip-link, :disabled') &&
            el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            el.getBoundingClientRect().width > 1
        )
        .map((el) => {
          const cs = window.getComputedStyle(el);
          const backgrounds: string[] = [];
          for (let node: Element | null = el; node; node = node.parentElement) {
            backgrounds.unshift(window.getComputedStyle(node).backgroundColor);
          }
          const [hi, lo] = [flatten(backgrounds), flatten([...backgrounds, cs.color])]
            .map(luminance)
            .sort((a, b) => b - a);
          const size = parseFloat(cs.fontSize);
          const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
          return {
            label: `${el.className || el.tagName}: ${(el.textContent || '').slice(0, 40)}`,
            className: String(el.className),
            size,
            display: cs.fontFamily.includes('Barlow'),
            uppercase: cs.textTransform === 'uppercase',
            contrast: (hi + 0.05) / (lo + 0.05),
            required: large ? 3 : 4.5,
          };
        });
    });

  const HEADLINE_CLASSES = /\b(brand-title|rink-heading|results-title|game-puckdrop)\b/;

  for (const vp of VIEWPORTS) {
    test(`every view keeps the 12px floor, sentence-case supporting type, and AA contrast in the night arena (${vp.name})`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date('2026-12-26T19:15:00Z') });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: vp.width, height: vp.height });

      const check = async (view: string, surface = '.games-list') => {
        // Entrance fades must finish, or the audit would skip the surface it is here to read.
        await expect
          .poll(() =>
            page.locator(surface).evaluate((el) => {
              for (let node: Element | null = el; node; node = node.parentElement) {
                if (window.getComputedStyle(node).opacity !== '1') return false;
              }
              return true;
            })
          )
          .toBe(true);
        const runs = await auditText(page);
        expect(runs.length, view).toBeGreaterThan(40);
        expect(runs.filter((r) => r.size < 12).map((r) => r.label), view).toEqual([]);
        expect(
          runs
            .filter((r) => (r.display || r.uppercase) && !HEADLINE_CLASSES.test(r.className))
            .map((r) => r.label),
          view
        ).toEqual([]);
        expect(
          runs
            .filter((r) => r.contrast < r.required)
            .map((r) => `${r.label} (${r.contrast.toFixed(2)})`),
          view
        ).toEqual([]);
      };

      await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=dark');
      await expect(page.getByTestId('timeline-now-marker')).toBeVisible();
      await check('opening day');
      await page.getByTestId('rink-help-btn').click();
      await check('guide', '.help-drawer');
      await page.keyboard.press('Escape');
      await page.getByTestId('tools-menu-btn').click();
      await check('tools menu', '.action-menu');
      await page.keyboard.press('Escape');
      await page.getByTestId('add-btn-g01').click();
      await check('calendar menu', '.action-menu');
      await page.getByTestId('ics-btn-g01').click();
      await check('file toast', '.toast-banner');
      await useTool(page, 'export-feeds-btn');
      await page.getByTestId('builder-team-CAN').click();
      await page.getByTestId('calendar-help').locator('summary').click();
      await check('custom download', '.export-feeds-modal');
      await page.getByRole('tab', { name: 'Live calendar feed' }).click();
      await page.getByTestId('calendar-help').locator('summary').click();
      await page.getByTestId('feed-show-link-btn').click();
      await check('live calendar feed', '.export-feeds-modal');
      await page.keyboard.press('Escape');
      await page.getByTestId('timezone-combobox').click();
      await check('timezone list', '.tz-listbox-popover');

      for (const query of [
        'tz=Europe/Stockholm&day=2026-12-27&duration=1440&team=SWE',
        'tz=America/Edmonton&day=2026-12-28&team=SWE',
        'tz=America/Edmonton&day=2027-01-01',
        'tz=America/Edmonton&day=2027-01-02&duration=1440',
        'tz=America/Edmonton&day=2027-01-05&duration=1440',
        'tz=America/Edmonton&day=2026-12-26&start=0&duration=150',
      ]) {
        await page.goto(`/?${query}&theme=dark`);
        await expect(page.getByTestId('results-heading')).toBeVisible();
        await check(query);
      }
    });
  }

  test('preloaded fonts are exactly the ones the first paint uses, on the app and on landing pages', async ({
    page,
  }) => {
    for (const path of ['/', '/sweden']) {
      await page.goto(path);
      await expect(page.getByTestId('results-heading')).toBeVisible();
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready;
        const title = window.getComputedStyle(document.querySelector('.brand-title')!);
        return {
          weight: title.fontWeight,
          preloads: [...document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')]
            .map((link) => new URL(link.href).pathname)
            .sort(),
          fetched: [
            ...new Set(
              performance
                .getEntriesByType('resource')
                .map((entry) => new URL(entry.name).pathname)
                .filter((name) => name.endsWith('.woff2'))
            ),
          ].sort(),
        };
      });
      expect(fonts.preloads).toEqual([
        `/fonts/barlow-condensed-${fonts.weight}-latin.woff2`,
        '/fonts/source-sans-3-latin.woff2',
      ]);
      expect(fonts.fetched).toEqual(fonts.preloads);
    }
  });
});

test.describe('ruled schedule ledger, menus and touch targets (#27)', () => {
  const OPENING = '/?tz=America/Edmonton&day=2026-12-26&theme=light';

  test('results header holds one contextual batch button and one Tools & export menu', async ({
    page,
  }) => {
    const buttons = page.locator('.results-header button');
    for (const [query, expected] of [
      ['day=2026-12-26', ['Tools & export']],
      ['day=2026-12-26&duration=1440', ['Add all 4 games', 'Tools & export']],
      ['day=2026-12-26&team=SWE', ['Add all 5 Sweden games', 'Tools & export']],
      ['day=2026-12-26&duration=1440&team=SWE', ['Add all 5 Sweden games', 'Tools & export']],
      ['day=2027-01-01', ['Tools & export']],
    ] as const) {
      await page.goto(`/?tz=America/Edmonton&${query}`);
      await expect(buttons, query).toHaveText([...expected]);
    }

    // Nothing to copy on a rest day: Share offers only the link.
    await page.getByTestId('share-menu-btn').click();
    await expect(page.getByTestId('share-copy-plan')).toBeDisabled();

    await page.goto(OPENING);
    await expect(page.locator('body')).not.toContainText('reminder included');
    await page.getByTestId('tools-menu-btn').click();
    await expect(page.getByRole('menu', { name: 'Tools & export' })).toBeVisible();
    await expect(page.getByRole('menuitem')).toHaveText([
      'Export & Feeds',
      /^Print schedule/,
      'Reminder lead time15 min',
    ]);
    await page.keyboard.press('Escape');

    // The file toast's steps open the dialog's own disclosure, already expanded.
    await addIcs(page, 'g01');
    await page.getByTestId('toast-import-steps').click();
    const help = page.getByTestId('calendar-help');
    await expect(help).toHaveCount(1);
    await expect(help.getByRole('list')).toBeVisible();
    await expect(help.locator('summary')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('add-btn-g01')).toBeFocused();
  });

  test('games are flat hairline rows that lead with puck drop and matchup, with one 44px action row at 390px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&team=SWE&theme=light');
    await expect(page.locator('.games-list article')).toHaveCount(4);

    const rows = await page.locator('.games-list article').evaluateAll((articles) =>
      articles.map((row) => {
        const boxed = [row, ...row.querySelectorAll('*')].filter((el) => {
          const cs = window.getComputedStyle(el);
          return (
            !el.closest('.cal-btn-primary, .nation-emblem') &&
            (cs.borderLeftWidth !== '0px' || cs.borderBottomWidth !== '0px' || cs.boxShadow !== 'none')
          );
        });
        const y = (selector: string) => row.querySelector(selector)!.getBoundingClientRect().top;
        return {
          rule: window.getComputedStyle(row).borderTopWidth,
          boxed: boxed.length,
          order: [y('.game-puckdrop'), y('.team-name'), y('.stage-tag'), y('.cal-btn')],
          actions: [...row.querySelectorAll('button')].map((el) => {
            const box = el.getBoundingClientRect();
            return { text: el.textContent, top: box.top, height: box.height };
          }),
        };
      })
    );
    expect(rows.map((row) => row.rule)).toEqual(['0px', '1px', '1px', '1px']);
    for (const row of rows) {
      expect(row.boxed).toBe(0);
      expect(row.order).toEqual([...row.order].sort((a, b) => a - b));
      expect(row.actions.map((action) => action.text)).toEqual(['Add to Calendar', 'Copy']);
      expect(row.actions[0].top).toBeCloseTo(row.actions[1].top, 0);
      expect(row.actions.map((action) => action.height)).toEqual([44, 44]);
    }
  });

  test('both menus follow the keyboard, close on Escape, Tab and outside click, and give focus back', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(OPENING);

    for (const [testId, name, count] of [
      ['add-btn-g01', 'Add to Calendar: Czechia vs Norway', 3],
      ['tools-menu-btn', 'Tools & export', 3],
    ] as const) {
      const trigger = page.getByTestId(testId);
      const menu = page.getByRole('menu', { name });
      const items = page.getByRole('menuitem');
      await expect(trigger).toHaveAccessibleName(name);
      await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');

      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(menu).toBeVisible();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(items).toHaveCount(count);
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(1)).toBeFocused();
      await page.keyboard.press('End');
      await expect(items.last()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(items.last()).toBeFocused();
      await page.keyboard.press('Home');
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();

      await page.keyboard.press('ArrowUp');
      await expect(items.last()).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(menu).toHaveCount(0);
      await expect(trigger).not.toBeFocused();

      await trigger.click();
      await expect(menu).toBeVisible();
      await page.locator('.brand-title').click();
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();

      await trigger.click();
      await trigger.click();
      await expect(menu).toHaveCount(0);
    }
  });

  test('Google and Outlook open from the menu in a new tab, by mouse and by keyboard', async ({
    page,
    context,
  }) => {
    await context.route(/calendar\.google\.com|outlook\.live\.com/, (route) =>
      route.fulfill({ contentType: 'text/html', body: 'calendar' })
    );
    await page.goto(OPENING);
    const trigger = page.getByTestId('add-btn-g01');
    await trigger.click();
    await expect(page.getByRole('menuitem')).toHaveText([
      'Apple & Outlook (.ics)',
      'Google Calendar (Web)',
      'Outlook (Web)',
    ]);

    const google = context.waitForEvent('page');
    await page.getByRole('menuitem', { name: 'Google Calendar (Web)' }).click();
    expect((await google).url()).toContain('calendar.google.com');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger).toContainText('Opened');
    // Nothing was downloaded, so there are no import steps to offer.
    await expect(page.getByTestId('calendar-toast')).toContainText('Opened Google Calendar');
    await expect(page.getByTestId('toast-import-steps')).toHaveCount(0);

    await page.bringToFront();
    await trigger.focus();
    await page.keyboard.press('ArrowUp');
    const outlook = context.waitForEvent('page');
    await page.keyboard.press('Space');
    expect((await outlook).url()).toContain('outlook.live.com');
  });

  test('menus are never clipped by the viewport or covered by another row', async ({ page }) => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 320, height: 568 },
      { width: 844, height: 390 },
      { width: 1280, height: 860 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&theme=light');
      for (const testId of ['tools-menu-btn', 'add-btn-g01', 'add-btn-g03', 'add-btn-g04']) {
        for (const block of ['start', 'center', 'end'] as const) {
          const trigger = page.getByTestId(testId);
          await trigger.evaluate((el, position) => el.scrollIntoView({ block: position }), block);
          await trigger.click();
          const hidden = await page.getByRole('menuitem').evaluateAll((items) =>
            items.filter((item) => {
              const box = item.getBoundingClientRect();
              return [
                [box.left + 3, box.top + 3],
                [box.right - 3, box.bottom - 3],
              ].some(([x, y]) => !item.contains(document.elementFromPoint(x, y)));
            }).length
          );
          expect(hidden, `${testId} ${block} at ${viewport.width}px`).toBe(0);
          await page.keyboard.press('Escape');
        }
      }
    }
  });

  test('file toast keeps its Import steps link long enough to reach by keyboard, and opens the import help', async ({
    page,
  }) => {
    await page.goto(OPENING);
    const trigger = page.getByTestId('add-btn-g01');
    const link = page.getByRole('button', { name: 'Import steps' });

    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('calendar-toast')).toContainText('Calendar file ready');
    await expect(trigger).toBeFocused();
    // Real time: a mocked jump would strand the toast's native exit animation.
    await page.waitForTimeout(6000);
    await expect(link).toBeVisible();

    for (let i = 0; i < 8 && !(await link.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(link).toBeFocused();

    await page.keyboard.press('Enter');
    const help = page.getByTestId('calendar-help');
    await expect(help.getByRole('list')).toBeVisible();
    await expect(help.locator('summary')).toBeFocused();
    await expect(page.getByTestId('calendar-toast')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();

    // When the game's row has gone by then, focus returns to the tools menu instead of nowhere.
    await addIcs(page, 'g01');
    await page.locator('#day-tab-2026-12-27').click();
    await expect(page.getByTestId('add-btn-g01')).toHaveCount(0);
    await link.click();
    await expect(help.getByRole('list')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tools-menu-btn')).toBeFocused();

    // Batch files offer the same steps.
    await page.getByRole('button', { name: 'All day window' }).click();
    await page.getByTestId('batch-ics-btn').click();
    await expect(link).toBeVisible();
  });

  test('every visible control is at least 44x44px at 390x844, on the page and in every overlay', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
      });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });

    const check = async (view: string, ...mustInclude: string[]) => {
      const readControls = () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              'a, button, input, select, textarea, summary, [tabindex], .resize-grip, ' +
                '[role="option"], [role="menuitem"], [role="slider"], [role="tab"]'
            ),
          ]
            .filter((el) => el.checkVisibility() && !el.matches('.skip-link:not(:focus)'))
            .map((el) => {
              // The window is drawn to time scale, so its grab area is a wider pseudo-element.
              const width = el.matches('.window-sled')
                ? parseFloat(getComputedStyle(el, '::before').width)
                : el.offsetWidth;
              return {
                label: `${el.dataset.testid ?? el.className} ${width}x${el.offsetHeight}`,
                small: width < 44 || el.offsetHeight < 44,
              };
            })
        );
      const controls = await readControls();
      for (const part of mustInclude) {
        expect(controls.some((c) => c.label.includes(part)), `${view}: ${part}`).toBe(true);
      }
      expect(controls.filter((c) => c.small).map((c) => c.label), view).toEqual([]);
    };

    await page.goto(OPENING);
    await expect(page.getByTestId('game-card-g01')).toBeVisible();
    await check('one game', 'add-btn-g01', 'copy-game-btn', 'tools-menu-btn', 'puck-marker', 'resize-');
    await page.keyboard.press('Tab');
    await check('skip link', 'skip-link');

    await page.getByTestId('tools-menu-btn').click();
    await check('tools menu', 'export-feeds-btn');
    await page.keyboard.press('Escape');
    await page.getByTestId('add-btn-g01').click();
    await check('calendar menu', 'outlook-btn-g01');
    await page.getByTestId('ics-btn-g01').click();
    await expect(page.getByTestId('toast-import-steps')).toBeVisible();
    await check('file toast', 'toast-import-steps', 'toast-dismiss-btn');
    await page.getByTestId('copy-game-btn-g01').click();
    await expect(page.getByTestId('snippet-fallback-panel')).toBeVisible();
    await check('manual copy panel', 'snippet-fallback-select-btn', 'snippet-fallback-close-btn');
    await page.keyboard.press('Escape');
    await page.getByTestId('rink-help-btn').click();
    await check('guide', 'help-close-btn');
    await page.keyboard.press('Escape');
    await page.getByTestId('next-puck-btn').click();
    await check('undo', 'undo-snap-btn');

    await useTool(page, 'export-feeds-btn');
    await check('custom download', 'builder-clear-btn', 'builder-download-btn', 'builder-reminder-0');
    await page.getByRole('tab', { name: 'Live calendar feed' }).click();
    await check('live feed', 'feed-show-link-btn', 'feed-copy-btn');
    await page.getByTestId('feed-show-link-btn').click();
    await check('live feed link', 'feed-link-input');
    await page.keyboard.press('Escape');

    await page.getByTestId('timezone-combobox').click();
    await page.getByTestId('timezone-combobox').fill('Stock');
    await check('timezone list', 'tz-option', 'timezone-search-clear');

    for (const [query, part] of [
      ['day=2026-12-28&team=SWE', 'nation-jump-btn'],
      ['day=2026-12-26&duration=1440', 'batch-ics-btn'],
      ['day=2027-01-01', 'rink-rest-btn'],
      ['day=2026-12-26&start=0&duration=240', 'empty-show-all-btn'],
    ] as const) {
      await page.goto(`/?tz=America/Edmonton&${query}`);
      await expect(page.getByTestId('results-heading')).toBeVisible();
      await check(query, part);
    }

    // The last view parks the window in the folded hours, only a few pixels wide: the grab area still hits it.
    const hits = await page.getByTestId('window-sled').evaluate((sled) => {
      const { left, width, top, height } = sled.getBoundingClientRect();
      return [-20, 20].map((dx) =>
        sled.contains(document.elementFromPoint(left + width / 2 + dx, top + height / 2))
      );
    });
    expect(hits).toEqual([true, true]);
  });

  test('on phones the toast stays clear of the row just used, at either end of the screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&duration=1440&theme=light');
    await page.evaluate(() => document.fonts.ready);
    const toast = page.getByTestId('calendar-toast');

    for (const [block, id] of [
      ['end', 'g02'],
      ['start', 'g03'],
    ] as const) {
      const row = page.getByTestId(`game-card-${id}`);
      for (const act of [
        () => addIcs(page, id),
        // Safari leaves focus on the page when a button is clicked.
        async () => {
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.getByTestId(`copy-game-btn-${id}`).evaluate((el) => {
            el.addEventListener('mousedown', (e) => e.preventDefault(), { once: true });
          });
          await page.getByTestId(`copy-game-btn-${id}`).click();
        },
      ]) {
        await row.evaluate((el, at) => el.scrollIntoView({ block: at, behavior: 'instant' }), block);
        await act();
        await expect(toast).toBeVisible();
        await page.waitForTimeout(500); // the toast springs into place
        const [rowBox, toastBox] = [(await row.boundingBox())!, (await toast.boundingBox())!];
        expect(toastBox.y, id).toBeGreaterThanOrEqual(0);
        expect(toastBox.y + toastBox.height, id).toBeLessThanOrEqual(844);
        expect(
          toastBox.y + toastBox.height <= rowBox.y || toastBox.y >= rowBox.y + rowBox.height,
          `${id} at ${block}`
        ).toBe(true);
        await page.getByRole('button', { name: 'Dismiss notification' }).click();
        await expect(toast).toHaveCount(0);
      }
    }
  });

  test('a single-game page is at most 1000px tall at 390x844 with its primary action in view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [query, id] of [
      ['tz=America/Edmonton&day=2026-12-26', 'g01'],
      // The tallest case: arena time and a next-day note as well.
      ['tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240', 'g03'],
    ] as const) {
      await page.goto(`/?${query}&theme=light`);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByTestId(`add-btn-${id}`)).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
        query
      ).toBeLessThanOrEqual(1000);
    }
  });
});

test.describe('pre-rendered crawlable schedule and JSON-LD (#20)', () => {
  type LdNode = Record<string, unknown>;

  test('raw / response (no JavaScript) carries the schedule overview for all 29 games, 10 nations, and parseable JSON-LD', async ({
    request,
  }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/html');
    const html = await res.text();

    const head = html.slice(0, html.indexOf('</head>'));
    const rootStart = html.indexOf('<div id="root">');
    expect(rootStart).toBeGreaterThan(head.length);
    const overviewHtml = html.slice(rootStart, html.indexOf('</section>', rootStart));
    expect(overviewHtml).toContain(`<section id="${PRERENDER_OVERVIEW_ID}"`);
    const text = overviewHtml
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ');

    expect(text).toContain('2027 IIHF World Junior Championship');
    expect(text).toContain('Dec 26, 2026 to Jan 5, 2027');
    expect(text).toContain('Rogers Place');
    expect(text).toContain('Marchant Crane Centrium');
    expect(text).toContain('Edmonton');
    expect(text).toContain('Red Deer');
    for (const team of Object.values(TEAMS)) expect(text, team.name).toContain(team.name);

    const rows = overviewHtml.match(/<tr id="game-g\d{2}">[\s\S]*?<\/tr>/g) ?? [];
    expect(rows).toHaveLength(29);
    for (const game of GAMES) {
      const row = rows.find((r) => r.startsWith(`<tr id="game-${game.id}">`));
      expect(row, game.id).toBeDefined();
      expect(row).toContain(`<td>${game.gameNumber}</td>`);
      expect(row).toContain(game.stageLabel);
      expect(row).toContain(game.arenaTimeLabel);
      expect(row).toContain(game.venue.arena);
      expect(row).toContain(`<time datetime="${game.utcStart}">`);
    }

    const blocks = [
      ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    ].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    const nodes: LdNode[] = [];
    for (const block of blocks) {
      const parsed = JSON.parse(block) as LdNode;
      expect(parsed['@context']).toBe('https://schema.org');
      nodes.push(...((parsed['@graph'] as LdNode[] | undefined) ?? [parsed]));
    }
    expect(nodes.filter((n) => n['@type'] === 'WebApplication')).toHaveLength(1);
    const tournament = nodes.find((n) => n['@id'] === 'https://worldjuniors.vercel.app/#tournament');
    expect(tournament?.['@type']).toBe('SportsEvent');
    expect(tournament?.image).toEqual(['https://worldjuniors.vercel.app/og-card.png']);
    expect(tournament?.organizer).toMatchObject({
      '@type': 'Organization',
      url: 'https://www.iihf.com/',
    });
    expect(tournament?.performer).toEqual(tournament?.competitor);
    const games = nodes.filter(
      (n) =>
        n['@type'] === 'SportsEvent' &&
        String(n['@id']).startsWith('https://worldjuniors.vercel.app/#game-')
    );
    expect(games).toHaveLength(29);
    for (const game of GAMES) {
      const event = games.find(
        (e) => e['@id'] === `https://worldjuniors.vercel.app/#game-${game.id}`
      );
      expect(event?.startDate).toBe(game.utcStart);
      expect(Date.parse(String(event?.endDate)) - Date.parse(game.utcStart)).toBe(
        game.durationMinutes * 60_000
      );
      expect(event?.image).toEqual(['https://worldjuniors.vercel.app/og-card.png']);
      expect(event?.organizer).toMatchObject({
        '@type': 'Organization',
        url: 'https://www.iihf.com/',
      });
      expect(event?.performer).toEqual([event?.awayTeam, event?.homeTeam]);
    }
  });

  test('without JavaScript the overview is the readable page', async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto('/');
    const overview = page.locator(`#${PRERENDER_OVERVIEW_ID}`);
    await expect(overview).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: '2027 IIHF World Junior Championship schedule' })
    ).toBeVisible();
    await expect(overview.locator('tbody tr')).toHaveCount(29);
    await expect(overview.locator('tbody time').first()).toBeVisible();
    await context.close();
  });

  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`React mounts over the pre-rendered overview with no flash, shift, or console noise (${vp.name}, ${theme})`, async ({
        page,
      }) => {
        const messages: string[] = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error' || msg.type() === 'warning') {
            messages.push(`${msg.type()}: ${msg.text()}`);
          }
        });
        page.on('pageerror', (err) => messages.push(`pageerror: ${String(err)}`));

        // Record the overview's rendered state while the document is still being parsed and
        // before React mounts, to prove it never takes up space or paints.
        await page.addInitScript(
          ({ overviewId }) => {
            const probe = {
              seen: false,
              maxHeight: 0,
              displays: [] as string[],
              interactive: null as null | { present: boolean; display: string; htmlClass: string },
            };
            (window as unknown as { __overviewProbe: typeof probe }).__overviewProbe = probe;
            const sample = () => {
              const el = document.getElementById(overviewId);
              if (!el) return;
              probe.seen = true;
              const display = getComputedStyle(el).display;
              if (!probe.displays.includes(display)) probe.displays.push(display);
              probe.maxHeight = Math.max(probe.maxHeight, el.getBoundingClientRect().height);
            };
            new MutationObserver(sample).observe(document, { childList: true, subtree: true });
            document.addEventListener('readystatechange', () => {
              if (document.readyState !== 'interactive') return;
              const el = document.getElementById(overviewId);
              probe.interactive = {
                present: Boolean(el),
                display: el ? getComputedStyle(el).display : '',
                htmlClass: document.documentElement.className,
              };
              sample();
            });
          },
          { overviewId: PRERENDER_OVERVIEW_ID }
        );

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?tz=America/Edmonton&day=2026-12-26&theme=${theme}`);
        await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
        await expect(page.getByTestId('results-heading')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        // createRoot replaced the overview: nothing left in the DOM or the accessibility tree.
        await expect(page.locator(`#${PRERENDER_OVERVIEW_ID}`)).toHaveCount(0);
        await expect(
          page.getByRole('heading', { name: '2027 IIHF World Junior Championship schedule' })
        ).toHaveCount(0);

        const probe = await page.evaluate(
          () => (window as unknown as { __overviewProbe: unknown }).__overviewProbe
        );
        expect(probe).toEqual({
          seen: true,
          maxHeight: 0,
          displays: ['none'],
          interactive: {
            present: true,
            display: 'none',
            htmlClass: expect.stringContaining(PRERENDER_JS_CLASS),
          },
        });

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        // Let late warnings (e.g. unused preloads) surface before asserting a clean console.
        await page.waitForTimeout(3500);
        expect(messages).toEqual([]);
      });
    }
  }
});

test.describe('clean-URL team and calendar landing pages (#21)', () => {
  type LdNode = Record<string, unknown>;
  const ORIGIN = 'https://worldjuniors.vercel.app';
  const FEEDS = getStaticFeedDefinitions();

  function canonicalHrefs(html: string): string[] {
    return (html.match(/<link\b[^>]*>/gis) ?? [])
      .filter((tag) => /\brel="canonical"/i.test(tag))
      .map((tag) => tag.match(/\bhref="([^"]*)"/i)?.[1] ?? '');
  }

  function jsonLdGraph(html: string): LdNode[] {
    const blocks = [
      ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    ].map((m) => m[1]);
    expect(blocks).toHaveLength(1);
    const parsed = JSON.parse(blocks[0]) as LdNode;
    expect(parsed['@context']).toBe('https://schema.org');
    return parsed['@graph'] as LdNode[];
  }

  function moduleScriptSrc(html: string): string | undefined {
    return html.match(/<script type="module"[^>]*\bsrc="([^"]+)"/)?.[1];
  }

  async function waitForServiceWorkerControl(page: import('@playwright/test').Page) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          });
          setTimeout(resolve, 4000);
        });
      }
    });
  }

  test('raw /canada, /usa and /calendar HTML carry their canonical, scoped JSON-LD and feed links; .html redirects and unknown paths fall back', async ({
    request,
  }) => {
    const rootHtml = await (await request.get('/')).text();
    const bundleSrc = moduleScriptSrc(rootHtml);
    expect(bundleSrc).toMatch(/^\/assets\/index-[\w-]+\.js$/);

    const cases = [
      { path: '/canada', code: 'CAN', name: 'Canada' },
      { path: '/usa', code: 'USA', name: 'United States' },
      { path: '/calendar', code: null, name: 'Calendar' },
    ] as const;
    const titles = new Set<string>();

    for (const { path, code, name } of cases) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(200);
      expect(res.headers()['content-type']).toContain('text/html');
      const html = await res.text();
      const head = html.slice(0, html.indexOf('</head>'));
      const body = html.slice(html.indexOf('<body>'));

      expect(canonicalHrefs(html)).toEqual([`${ORIGIN}${path}`]);
      expect(head).toContain(`<meta property="og:url" content="${ORIGIN}${path}" />`);
      const title = head.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
      expect(title).toContain(name);
      expect(title).toContain('2027 World Juniors');
      expect(titles.has(title)).toBe(false);
      titles.add(title);
      expect(moduleScriptSrc(html)).toBe(bundleSrc);
      expect(body).toContain(`<div id="root"><section id="${PRERENDER_OVERVIEW_ID}"`);

      const graph = jsonLdGraph(head);
      const tournament = graph.find((n) => n['@id'] === `${ORIGIN}/#tournament`);
      expect(tournament?.['@type']).toBe('SportsEvent');
      const games = graph.filter(
        (n) => n['@type'] === 'SportsEvent' && String(n['@id']).startsWith(`${ORIGIN}/#game-`)
      );
      const links = [...body.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]);

      if (code) {
        const feed = FEEDS.find((f) => f.nationCode === code)!;
        expect(games).toHaveLength(feed.games.length);
        for (const game of feed.games) {
          const event = games.find((e) => e['@id'] === `${ORIGIN}/#game-${game.id}`);
          expect(event?.startDate).toBe(game.utcStart);
        }
        expect(graph.find((n) => n['@type'] === 'SportsTeam')?.name).toBe(name);
        const rows = body.match(/<tr id="game-g\d{2}">[\s\S]*?<\/tr>/g) ?? [];
        expect(rows).toHaveLength(feed.games.length);
        for (const row of rows) expect(row).toMatch(/<time datetime="\d{4}-\d{2}-\d{2}T[\d:]+Z">/);
        expect(links).toContain(`${ORIGIN}${feed.path}`);
        expect(links).toContain(`webcal://worldjuniors.vercel.app${feed.path}`);
      } else {
        expect(games).toHaveLength(29);
        for (const feed of FEEDS) {
          expect(links).toContain(`${ORIGIN}${feed.path}`);
          expect(links).toContain(`webcal://worldjuniors.vercel.app${feed.path}`);
        }
      }
    }

    // cleanUrls: /canada.html 308-redirects to the clean URL, keeping the query.
    const redirect = await request.get('/canada.html?tz=UTC', { maxRedirects: 0 });
    expect(redirect.status()).toBe(308);
    expect(redirect.headers()['location']).toBe('/canada?tz=UTC');

    // Unknown paths still get the SPA shell with the root canonical.
    const unknown = await request.get('/narnia');
    expect(unknown.status()).toBe(200);
    expect(canonicalHrefs(await unknown.text())).toEqual([`${ORIGIN}/`]);
  });

  test('/sweden boots the interactive app with Sweden highlighted, no flash, a reload-safe clean URL, and a sensible clear', async ({
    page,
  }) => {
    const messages: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') messages.push(msg.text());
    });
    page.on('pageerror', (err) => messages.push(String(err)));
    await page.addInitScript(
      ({ overviewId }) => {
        const probe = { displays: [] as string[], maxHeight: 0 };
        (window as unknown as { __landingProbe: typeof probe }).__landingProbe = probe;
        const sample = () => {
          const el = document.getElementById(overviewId);
          if (!el) return;
          const display = getComputedStyle(el).display;
          if (!probe.displays.includes(display)) probe.displays.push(display);
          probe.maxHeight = Math.max(probe.maxHeight, el.getBoundingClientRect().height);
        };
        new MutationObserver(sample).observe(document, { childList: true, subtree: true });
      },
      { overviewId: PRERENDER_OVERVIEW_ID }
    );

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/sweden');
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('nation-select')).toHaveValue('SWE');
    await expect(page.locator('[data-day-key="2026-12-26"]')).toHaveAttribute(
      'data-nation-match',
      'true'
    );
    await expect(page.locator(`#${PRERENDER_OVERVIEW_ID}`)).toHaveCount(0);
    const probe = await page.evaluate(
      () => (window as unknown as { __landingProbe: unknown }).__landingProbe
    );
    expect(probe).toEqual({ displays: ['none'], maxHeight: 0 });

    // Same highlight as /?team=SWE, and the clean path survives the app's URL writes.
    await expect(page).toHaveURL(/\/sweden\?.*team=SWE/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${ORIGIN}/sweden`
    );
    await expect(page).toHaveTitle(/Sweden/);

    // URL state the app writes keeps working on reload.
    await page.getByTestId('clock-toggle-btn').click();
    await expect(page).toHaveURL(/\/sweden\?.*clock=24/);
    await page.reload();
    await expect(page.getByTestId('nation-select')).toHaveValue('SWE');
    await expect(page.getByTestId('clock-toggle-btn')).toHaveAttribute('aria-pressed', 'true');

    // Clearing the highlight lands on a working root URL that stays cleared after reload.
    await page.getByTestId('nation-clear-btn').click();
    await expect(page.getByTestId('nation-select')).toHaveValue('');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    expect(new URL(page.url()).searchParams.has('team')).toBe(false);
    await page.reload();
    await expect(page.getByTestId('nation-select')).toHaveValue('');

    // An explicit ?team= on a landing path wins over the path.
    await page.goto('/canada?team=SWE');
    await expect(page.getByTestId('nation-select')).toHaveValue('SWE');
    await page.goto('/canada');
    await expect(page.getByTestId('nation-select')).toHaveValue('CAN');

    // Unknown paths still boot the plain SPA shell.
    await page.goto('/narnia');
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('nation-select')).toHaveValue('');

    expect(messages).toEqual([]);
  });

  test('/calendar opens the live feed tab, and closing it leaves a usable, reload-safe page', async ({
    page,
  }) => {
    const messages: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') messages.push(msg.text());
    });
    page.on('pageerror', (err) => messages.push(String(err)));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/calendar');
    const modal = page.getByTestId('export-feeds-modal');
    const feedTab = page.getByRole('tab', { name: 'Live calendar feed' });
    await expect(modal).toBeInViewport();
    await expect(feedTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('export-feeds-close')).toBeFocused();
    await expect(page.getByTestId('feed-scope-select')).toHaveValue('all');
    await expect(page.getByTestId('nation-select')).toHaveValue('');
    await expect(page).toHaveURL(/\/calendar\?/);

    // Closing hands focus to the entry point, frees the page, and keeps the clean address.
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('tools-menu-btn')).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.locator('#day-tab-2026-12-27').click();
    await expect(page).toHaveURL(/\/calendar\?.*day=2026-12-27/);

    // The address still means "calendar feeds" after a reload.
    await page.reload();
    await expect(feedTab).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('export-feeds-close').click();
    await expect(modal).toHaveCount(0);

    // A shared window opens on the schedule instead.
    await page.getByTestId('share-menu-btn').click();
    await page.getByTestId('share-copy-link').click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/\?.*day=2026-12-27/);

    // The root page does not open the dialog.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(modal).toHaveCount(0);
    expect(messages).toEqual([]);
  });

  test('offline reload of a visited landing page shows its nation and never poisons the / shell', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/?tz=America/Edmonton&day=2026-12-26&theme=light');
    await waitForServiceWorkerControl(page);

    await page.goto('/canada?tz=America/Edmonton');
    await expect(page.getByTestId('nation-select')).toHaveValue('CAN');

    const readCache = () =>
      page.evaluate(async () => {
        const names = await caches.keys();
        const shellName = names.find((n) => n.startsWith('rink-window-shell-'));
        if (!shellName) return null;
        const cache = await caches.open(shellName);
        const root = await cache.match('/');
        const canada = await cache.match('/canada');
        const canonicalOf = (html: string) =>
          html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? null;
        return {
          root: root ? canonicalOf(await root.text()) : null,
          canada: canada ? canonicalOf(await canada.text()) : null,
        };
      });
    await expect.poll(readCache).toEqual({
      root: `${ORIGIN}/`,
      canada: `${ORIGIN}/canada`,
    });

    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('nation-select')).toHaveValue('CAN');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}/canada`);

    // The root shell is untouched: offline / shows no highlight and the root canonical.
    await page.goto('/?tz=America/Edmonton', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: '2027 World Juniors' })).toBeVisible();
    await expect(page.getByTestId('nation-select')).toHaveValue('');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}/`);

    // A landing page never visited online falls back to the shell with the nation from its path.
    await page.goto('/finland', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('nation-select')).toHaveValue('FIN');

    await context.setOffline(false);
    expect(errors).toEqual([]);
    await context.close();
  });
});

test.describe('Velocity-projected ice window physics', () => {
  test('rubber-bands progressively past both rink boards without horizontal overflow and springs back inside bounds on release', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240&theme=light');

    const track = page.locator('.rink-track');
    const sled = page.getByTestId('window-sled');
    const trackBox = (await track.boundingBox())!;
    const sledBox = (await sled.boundingBox())!;

    // Pull past the left board
    const startX = sledBox.x + sledBox.width / 2;
    const midY = sledBox.y + sledBox.height / 2;
    await page.mouse.move(startX, midY);
    await page.mouse.down();
    await page.mouse.move(startX - 120, midY, { steps: 8 });

    await expect(sled).toHaveAttribute('data-rubberband', 'left');
    const leftStretched = (await sled.boundingBox())!;
    expect(leftStretched.x).toBeLessThan(trackBox.x - 4);
    expect(leftStretched.x).toBeGreaterThan(trackBox.x - 36);

    const overflowDuringStretch = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflowDuringStretch).toBeLessThanOrEqual(1);

    await page.mouse.up();
    await expect(sled).not.toHaveAttribute('data-rubberband');
    await expect
      .poll(async () => Math.abs(((await sled.boundingBox())!.x) - trackBox.x))
      .toBeLessThan(2);

    // Jump to the right edge (20:00-24:00) and pull past the right board
    await page.goto('/?tz=Europe/Stockholm&day=2026-12-27&start=1200&duration=240&theme=light');
    const rightTrackBox = (await track.boundingBox())!;
    const rightSledBox = (await sled.boundingBox())!;
    const rStartX = rightSledBox.x + rightSledBox.width / 2;
    const rMidY = rightSledBox.y + rightSledBox.height / 2;

    await page.mouse.move(rStartX, rMidY);
    await page.mouse.down();
    await page.mouse.move(rStartX + 120, rMidY, { steps: 8 });

    await expect(sled).toHaveAttribute('data-rubberband', 'right');
    const rightStretched = (await sled.boundingBox())!;
    expect(rightStretched.x + rightStretched.width).toBeGreaterThan(
      rightTrackBox.x + rightTrackBox.width + 4
    );
    await page.mouse.up();
    await expect(sled).not.toHaveAttribute('data-rubberband');
  });

  test('a brisk flick projects beyond the raw release point and reduced motion skips momentum projection', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&start=675&duration=240&theme=light');

    const sled = page.getByTestId('window-sled');
    const initialBox = (await sled.boundingBox())!;
    const startX = initialBox.x + initialBox.width / 2;
    const midY = initialBox.y + initialBox.height / 2;

    // Fast 110px flick to the right (~15-30ms) should project noticeably further than +110px
    await page.mouse.move(startX, midY);
    await page.mouse.down();
    await page.mouse.move(startX + 110, midY, { steps: 4 });
    const atReleaseBox = (await sled.boundingBox())!;
    await page.mouse.up();

    await expect
      .poll(async () => (await sled.boundingBox())!.x)
      .toBeGreaterThan(atReleaseBox.x + 20);

    // Under prefers-reduced-motion: reduce, a fast flick settles immediately near the release point
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&start=675&duration=240&theme=light');
    const reducedInitial = (await sled.boundingBox())!;
    const rStartX = reducedInitial.x + reducedInitial.width / 2;
    const rMidY = reducedInitial.y + reducedInitial.height / 2;

    await page.mouse.move(rStartX, rMidY);
    await page.mouse.down();
    await page.mouse.move(rStartX + 110, rMidY, { steps: 4 });
    const reducedAtRelease = (await sled.boundingBox())!;
    await page.mouse.up();

    const reducedSettled = (await sled.boundingBox())!;
    expect(Math.abs(reducedSettled.x - reducedAtRelease.x)).toBeLessThan(12);
    await expect(sled).not.toHaveAttribute('data-gliding');
  });

  test('grabbing the window mid-glide catches it immediately at its live position without jumping', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/?tz=America/Edmonton&day=2026-12-26&start=675&duration=240&theme=light');

    const sled = page.getByTestId('window-sled');
    const initialBox = (await sled.boundingBox())!;

    // Trigger a long spring glide by clicking the last puck on the day (7:30 PM)
    await page.locator('[data-game-id="g04"]').click();
    await expect(sled).toHaveAttribute('data-gliding', 'true');

    // Wait briefly so the sled is partway through its glide, then catch it with pointerdown
    await page.waitForTimeout(55);
    const liveBeforeCatch = (await sled.boundingBox())!;
    expect(liveBeforeCatch.x).toBeGreaterThan(initialBox.x + 20);

    const downX = liveBeforeCatch.x + liveBeforeCatch.width / 2;
    const downY = liveBeforeCatch.y + liveBeforeCatch.height / 2;
    await page.mouse.move(downX, downY);
    await page.mouse.down();

    await expect(sled).not.toHaveAttribute('data-gliding');
    const caughtBox = (await sled.boundingBox())!;

    // Holding still must keep the sled frozen where it was caught (spring is stopped)
    await page.waitForTimeout(140);
    const heldBox = (await sled.boundingBox())!;
    expect(Math.abs(heldBox.x - caughtBox.x)).toBeLessThan(1);

    // Dragging +32px from the pointer-down position tracks 1:1 with zero jump
    await page.mouse.move(downX + 32, downY, { steps: 4 });
    const draggedBox = (await sled.boundingBox())!;
    expect(Math.abs(draggedBox.x - caughtBox.x - 32)).toBeLessThan(2);
    await page.mouse.up();
  });
});
