import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || '.shots/proof');
fs.mkdirSync(outDir, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4174', '--strictPort'], {
  stdio: 'ignore',
});

async function waitForServer(url, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Preview server did not start in time');
}

const baseUrl = 'http://127.0.0.1:4174';
const consoleErrors = [];

const CASES = [
  { id: 'opening', query: 'tz=America/Edmonton&day=2026-12-26' },
  { id: 'tbd-quarterfinals', query: 'tz=America/Edmonton&day=2027-01-02&duration=360' },
  { id: 'midnight-stockholm', query: 'tz=Europe/Stockholm&day=2026-12-27&start=0&duration=240' },
];

const VIEWPORTS = [
  { id: 'desktop-1280', width: 1280, height: 860 },
  { id: 'mobile-390', width: 390, height: 844 },
];

const THEMES = ['dark', 'light'];

try {
  await waitForServer(baseUrl);
  const browser = await chromium.launch();

  const captures = [];
  for (const c of CASES) {
    for (const vp of VIEWPORTS) {
      for (const theme of THEMES) {
        const file = `${vp.id}-${theme}-${c.id}.png`;
        captures.push({
          file,
          url: `${baseUrl}/?${c.query}&theme=${theme}`,
          viewport: { width: vp.width, height: vp.height },
        });
      }
    }
  }

  for (const cap of captures) {
    const page = await browser.newPage({ viewport: cap.viewport, deviceScaleFactor: 2 });
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`${cap.file}: ${m.text()}`);
    });
    page.on('pageerror', (e) => consoleErrors.push(`${cap.file}: ${String(e)}`));
    await page.goto(cap.url, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, cap.file), fullPage: true });
    await page.close();
  }

  // Record live drag + magnetic snap + calendar-added interaction clip at 1280x760
  const videoTmpDir = path.join(outDir, '_video_tmp');
  fs.mkdirSync(videoTmpDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 760 },
    recordVideo: { dir: videoTmpDir, size: { width: 1280, height: 760 } },
  });
  const vpage = await ctx.newPage();
  vpage.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`clip: ${m.text()}`);
  });
  await vpage.goto(`${baseUrl}/?tz=America/Edmonton&day=2026-12-26&theme=light`, { waitUntil: 'networkidle' });
  await vpage.evaluate(() => document.fonts.ready);
  await vpage.waitForTimeout(600);

  const rink = vpage.getByTestId('rink-surface');
  const box = await rink.boundingBox();
  if (box) {
    const sled = vpage.getByTestId('window-sled');
    const sbox = await sled.boundingBox();
    if (sbox) {
      await vpage.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
      await vpage.mouse.down();
      await vpage.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.5, { steps: 24 });
      await vpage.waitForTimeout(250);
      await vpage.mouse.up();
      await vpage.waitForTimeout(700);
    }

    await vpage.mouse.move(box.x + box.width * 0.14, box.y + box.height * 0.5);
    await vpage.mouse.down();
    await vpage.mouse.move(box.x + box.width * 0.16, box.y + box.height * 0.5, { steps: 12 });
    await vpage.waitForTimeout(250);
    await vpage.mouse.up();
    await vpage.waitForTimeout(950);

    const dlPromise = vpage.waitForEvent('download');
    await vpage.getByTestId('ics-btn-g01').click();
    await dlPromise;
    await vpage.waitForTimeout(900);
  }

  const videoPath = await vpage.video()?.path();
  await ctx.close();
  if (videoPath && fs.existsSync(videoPath)) {
    fs.copyFileSync(videoPath, path.join(outDir, 'drag-snap-clip.webm'));
  }
  fs.rmSync(videoTmpDir, { recursive: true, force: true });

  await browser.close();
  console.log(JSON.stringify({ outDir, captures: captures.map((c) => c.file), clip: 'drag-snap-clip.webm', consoleErrors }, null, 2));
  if (consoleErrors.length > 0) {
    process.exit(1);
  }
} finally {
  server.kill('SIGTERM');
}
