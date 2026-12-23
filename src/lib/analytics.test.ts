import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { withoutSharedPicks } from './analytics';
import {
  buildServiceWorkerSource,
  VERCEL_INSIGHTS_SCRIPT_PATH,
} from '../../vite/staticPublishPlugin';

const REPO_ROOT = path.resolve(__dirname, '../..');
const ORIGIN = 'https://rink-window.vercel.app';

type FetchEvent = {
  request: { method: string; url: string; mode: string };
  respondWith: (response: Promise<unknown>) => void;
  waitUntil: (promise: unknown) => void;
};

class FakeResponse {
  constructor(
    readonly body: unknown,
    readonly init: { status?: number; headers?: Record<string, string> } = {}
  ) {}
  get status() {
    return this.init.status ?? 200;
  }
}

/**
 * Runs the generated service worker in a sandbox with a controllable network and records
 * every cache write, so tests observe what the worker does with a request.
 */
function loadServiceWorker(precacheUrls: readonly string[]) {
  const source = buildServiceWorkerSource(precacheUrls, 'analytics01');
  const listeners = new Map<string, (event: FetchEvent) => void>();
  const cacheWrites: string[] = [];
  const network = { online: true, requests: [] as string[] };

  const sandbox = {
    self: {
      location: new URL(ORIGIN),
      addEventListener: (type: string, listener: (event: FetchEvent) => void) =>
        listeners.set(type, listener),
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    },
    caches: {
      open: () =>
        Promise.resolve({
          match: () => Promise.resolve(undefined),
          put: (key: string) => {
            cacheWrites.push(typeof key === 'string' ? key : String(key));
            return Promise.resolve();
          },
        }),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(true),
    },
    fetch: (input: { url?: string } | string) => {
      network.requests.push(typeof input === 'string' ? input : String(input.url));
      if (!network.online) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(
        Object.assign(new FakeResponse('ok', { status: 200 }), {
          ok: true,
          type: 'basic',
          redirected: false,
          headers: { get: () => 'application/javascript' },
          clone() {
            return this;
          },
        })
      );
    },
    URL,
    Request: class {},
    Response: FakeResponse,
    Headers: class {},
  };
  vm.runInNewContext(source, sandbox);
  const onFetch = listeners.get('fetch');
  expect(onFetch).toBeDefined();

  return {
    source,
    network,
    cacheWrites,
    /** Dispatches a fetch event; resolves to the worker's response, or null when it passes on. */
    async dispatch(pathname: string, mode = 'no-cors', method = 'GET') {
      let responded: Promise<unknown> | null = null;
      const pending: unknown[] = [];
      onFetch!({
        request: { method, url: `${ORIGIN}${pathname}`, mode },
        respondWith: (response) => {
          responded = response;
        },
        waitUntil: (promise) => pending.push(promise),
      });
      const response = responded ? await responded : null;
      await Promise.all(pending);
      return response as FakeResponse | null;
    },
  };
}

describe('cookie-free Vercel Web Analytics wiring', () => {
  it('never reports the picks or the name of a shared link, however its address was typed', () => {
    const report = (address: string) => withoutSharedPicks({ type: 'pageview' as const, url: `${ORIGIN}${address}` }).url;
    for (const page of ['/picks', '/Picks', '/PICKS/', '/picks.html', '/pick', '/']) {
      expect(report(`${page}?p=2etgdm&by=Sam`)).toBe(`${ORIGIN}${page}`);
      expect(report(`${page}?by=Sam`)).toBe(`${ORIGIN}${page}`);
    }
    expect(report('/?day=2026-12-26&by=Sam')).toBe(`${ORIGIN}/?day=2026-12-26`);
    const other = '/canada?tz=America/Edmonton&day=2026-12-26';
    expect(report(other)).toBe(`${ORIGIN}${other}`);
  });

  it('excludes /_vercel/* from the SPA catch-all rewrite so analytics scripts and beacons reach Vercel', () => {
    const config = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8')) as {
      rewrites: { source: string; destination: string }[];
    };
    const spaRegex = new RegExp(`^${config.rewrites[0].source}$`);

    expect(spaRegex.test(VERCEL_INSIGHTS_SCRIPT_PATH)).toBe(false);
    expect(spaRegex.test('/_vercel/insights/view')).toBe(false);
    expect(spaRegex.test('/_vercel/insights/event')).toBe(false);
    expect(spaRegex.test('/_vercel/speed-insights/script.js')).toBe(false);

    // SPA routes, including look-alike paths, still rewrite to the HTML shell
    expect(spaRegex.test('/')).toBe(true);
    expect(spaRegex.test('/schedule')).toBe(true);
    expect(spaRegex.test('/vercel/insights')).toBe(true);
  });

  it('service worker sends /_vercel/* analytics to the network only, never caches it, and answers offline with an empty 204', async () => {
    const sw = loadServiceWorker([
      '/',
      '/assets/index-test.js',
      VERCEL_INSIGHTS_SCRIPT_PATH,
      '/_vercel/insights/view',
    ]);

    // Never precached
    expect(sw.source).not.toContain(`"${VERCEL_INSIGHTS_SCRIPT_PATH}"`);
    expect(sw.source).not.toContain('"/_vercel/insights/view"');

    // Online: the request reaches the network and nothing is stored
    const online = await sw.dispatch(VERCEL_INSIGHTS_SCRIPT_PATH);
    expect(online?.status).toBe(200);
    expect(sw.network.requests).toHaveLength(1);
    await sw.dispatch('/_vercel/insights/view', 'cors');
    expect(sw.network.requests).toHaveLength(2);
    expect(sw.cacheWrites).toEqual([]);

    // Offline: an empty 204 instead of a network error, still nothing stored
    sw.network.online = false;
    const offline = await sw.dispatch(VERCEL_INSIGHTS_SCRIPT_PATH);
    expect(offline?.status).toBe(204);
    expect(offline?.body).toBeNull();
    expect(sw.cacheWrites).toEqual([]);

    // Beacons sent with POST pass through the worker untouched
    expect(await sw.dispatch('/_vercel/insights/view', 'cors', 'POST')).toBeNull();

    // Control: ordinary shell assets are still cached by the worker
    sw.network.online = true;
    await sw.dispatch('/assets/index-test.js');
    expect(sw.cacheWrites).toEqual(['/assets/index-test.js']);
  });
});
