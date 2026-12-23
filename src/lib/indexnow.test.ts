import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  buildIndexNowKeyLocation,
  buildIndexNowPayload,
  buildIndexNowUrlList,
  deriveIndexNowHost,
  extractSitemapUrls,
  INDEXNOW_ENDPOINT,
  INDEXNOW_MAX_URLS,
  isValidIndexNowKey,
  parseIndexNowOrigin,
  selectIndexNowKeyFile,
  submitIndexNowPayload,
  validateIndexNowKey,
  validateIndexNowKeyFile,
  validateIndexNowPayload,
  verifyBuiltIndexNowArtifacts,
  type IndexNowPayload,
} from './indexnow';
import { buildSitemapXml, SITEMAP_SITE_PATHS } from './seo';
import { SITE_ORIGIN } from './site';

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const CLI_SCRIPT = path.join(REPO_ROOT, 'scripts/submit-indexnow.mjs');
const SHIPPED_KEY = '194b2865cf52e8452de52e48f057c92a';
const SHIPPED_KEY_FILENAME = `${SHIPPED_KEY}.txt`;

function readShippedKeyFile() {
  const filePath = path.join(PUBLIC_DIR, SHIPPED_KEY_FILENAME);
  return {
    fileName: SHIPPED_KEY_FILENAME,
    content: fs.readFileSync(filePath, 'utf8'),
  };
}

describe('IndexNow key validation', () => {
  it('accepts valid IndexNow keys (8-128 ASCII letters, digits, hyphens)', () => {
    expect(isValidIndexNowKey(SHIPPED_KEY)).toBe(true);
    expect(isValidIndexNowKey('abcd1234')).toBe(true);
    expect(isValidIndexNowKey('A-b-C-1-2-3-4-5')).toBe(true);
    expect(isValidIndexNowKey('a'.repeat(128))).toBe(true);
    expect(validateIndexNowKey(SHIPPED_KEY)).toBe(SHIPPED_KEY);
  });

  it('rejects keys with invalid length or disallowed characters', () => {
    for (const invalid of [
      '',
      'abc1234', // 7 chars (too short)
      'a'.repeat(129), // 129 chars (too long)
      'valid_key_1234', // underscore disallowed
      'valid.key.1234', // dot disallowed
      'valid key 1234', // space disallowed
      'valid/key/1234', // slash disallowed
      'valid!key!1234', // punctuation disallowed
      'café12345678', // non-ASCII disallowed
    ]) {
      expect(isValidIndexNowKey(invalid), `expected invalid: ${invalid}`).toBe(false);
      expect(() => validateIndexNowKey(invalid)).toThrow(/8-128/);
    }
  });

  it('validates the shipped public/<key>.txt verification file and tolerates trailing newlines', () => {
    const shipped = readShippedKeyFile();
    expect(validateIndexNowKeyFile(shipped)).toBe(SHIPPED_KEY);
    expect(
      validateIndexNowKeyFile({
        fileName: `public/${SHIPPED_KEY_FILENAME}`,
        content: `${SHIPPED_KEY}\r\n`,
      })
    ).toBe(SHIPPED_KEY);
  });

  it('rejects key files with wrong extension, invalid key syntax, empty content, or filename/content mismatch', () => {
    expect(() =>
      validateIndexNowKeyFile({ fileName: `${SHIPPED_KEY}.json`, content: SHIPPED_KEY })
    ).toThrow(/\.txt/);
    expect(() =>
      validateIndexNowKeyFile({ fileName: 'short.txt', content: 'short' })
    ).toThrow(/8-128/);
    expect(() =>
      validateIndexNowKeyFile({ fileName: SHIPPED_KEY_FILENAME, content: '   \n' })
    ).toThrow(/empty/);
    expect(() =>
      validateIndexNowKeyFile({
        fileName: SHIPPED_KEY_FILENAME,
        content: `${SHIPPED_KEY}\nextra-line`,
      })
    ).toThrow(/8-128/);
    expect(() =>
      validateIndexNowKeyFile({
        fileName: SHIPPED_KEY_FILENAME,
        content: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      })
    ).toThrow(/mismatch/);
  });

  it('selects the single IndexNow key file while ignoring robots.txt', () => {
    const shipped = readShippedKeyFile();
    const selected = selectIndexNowKeyFile([
      { fileName: 'robots.txt', content: 'User-agent: *\nAllow: /\n' },
      shipped,
    ]);
    expect(selected).toEqual(shipped);

    expect(() =>
      selectIndexNowKeyFile([{ fileName: 'robots.txt', content: 'User-agent: *\n' }])
    ).toThrow(/No IndexNow verification key file/);
    expect(() =>
      selectIndexNowKeyFile([
        shipped,
        { fileName: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.txt', content: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      ])
    ).toThrow(/Expected exactly one/);
  });
});

describe('IndexNow origin and host validation', () => {
  it('derives the canonical host and keyLocation from SITE_ORIGIN', () => {
    expect(parseIndexNowOrigin(SITE_ORIGIN)).toEqual({
      origin: 'https://worldjuniors.vercel.app',
      host: 'worldjuniors.vercel.app',
    });
    expect(deriveIndexNowHost()).toBe('worldjuniors.vercel.app');
    expect(parseIndexNowOrigin('https://example.test/')).toEqual({
      origin: 'https://example.test',
      host: 'example.test',
    });
    expect(buildIndexNowKeyLocation(SHIPPED_KEY)).toBe(
      `https://worldjuniors.vercel.app/${SHIPPED_KEY}.txt`
    );
  });

  it('rejects invalid origins, non-HTTPS schemes, paths, queries, credentials, and non-public hosts', () => {
    for (const badOrigin of [
      '',
      '   ',
      'worldjuniors.vercel.app',
      'not-a-url',
      'http://worldjuniors.vercel.app',
      'ftp://worldjuniors.vercel.app',
      'https://user:pass@worldjuniors.vercel.app',
      'https://worldjuniors.vercel.app/canada',
      'https://worldjuniors.vercel.app?team=CAN',
      'https://worldjuniors.vercel.app#top',
      'https://localhost',
      'https://127.0.0.1',
      'https://[::1]',
    ]) {
      expect(() => parseIndexNowOrigin(badOrigin), `expected rejection: ${badOrigin}`).toThrow();
    }
  });
});

describe('IndexNow URL derivation, deduplication, and payload generation', () => {
  it('derives the full canonical URL list covering root, all 10 nations, /calendar, and /picks in sync with sitemap.xml', () => {
    const urls = buildIndexNowUrlList();
    expect(urls).toHaveLength(SITEMAP_SITE_PATHS.length);
    expect(urls[0]).toBe('https://worldjuniors.vercel.app/');

    const expectedRoutes = [
      '/',
      '/canada',
      '/czechia',
      '/finland',
      '/germany',
      '/latvia',
      '/norway',
      '/slovakia',
      '/sweden',
      '/switzerland',
      '/usa',
      '/calendar',
      '/picks',
    ];
    for (const route of expectedRoutes) {
      expect(urls).toContain(`${SITE_ORIGIN}${route}`);
    }

    // Must stay 1:1 with buildSitemapXml()
    expect(urls).toEqual(extractSitemapUrls(buildSitemapXml()));
  });

  it('strips queries/fragments and deduplicates paths while preserving order', () => {
    const urls = buildIndexNowUrlList([
      '/',
      '/?tz=America/Edmonton&day=2026-12-26',
      '/#rink',
      '/canada',
      'canada',
      '/canada?team=CAN',
      { path: '/calendar#feeds', lastmod: '2026-12-22' },
      { path: '/calendar' },
      '/picks?p=abc',
    ]);
    expect(urls).toEqual([
      'https://worldjuniors.vercel.app/',
      'https://worldjuniors.vercel.app/canada',
      'https://worldjuniors.vercel.app/calendar',
      'https://worldjuniors.vercel.app/picks',
    ]);
  });

  it('rejects empty path lists, empty paths, full/cross-origin URLs, and lists exceeding the 10,000 URL cap', () => {
    expect(() => buildIndexNowUrlList([])).toThrow(/at least one/);
    expect(() => buildIndexNowUrlList([''])).toThrow(/must not be empty/);
    expect(() => buildIndexNowUrlList(['https://evil.example/canada'])).toThrow(/relative site path/);
    expect(() => buildIndexNowUrlList(['//evil.example/canada'])).toThrow(/relative site path/);

    const oversized = Array.from({ length: INDEXNOW_MAX_URLS + 1 }, (_, idx) => `/p-${idx}`);
    expect(() => buildIndexNowUrlList(oversized)).toThrow(/at most 10000/);
  });

  it('builds and validates the complete IndexNow payload from the shipped key file', () => {
    const payload = buildIndexNowPayload({ keyFile: readShippedKeyFile() });
    expect(payload).toEqual({
      host: 'worldjuniors.vercel.app',
      key: SHIPPED_KEY,
      keyLocation: `https://worldjuniors.vercel.app/${SHIPPED_KEY}.txt`,
      urlList: buildIndexNowUrlList(),
    });
    expect(validateIndexNowPayload(payload)).toEqual(payload);
  });

  it('rejects inconsistent payloads and keyFile/key mismatches', () => {
    expect(() => buildIndexNowPayload({})).toThrow(/requires either keyFile or key/);
    expect(() =>
      buildIndexNowPayload({
        keyFile: readShippedKeyFile(),
        key: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      })
    ).toThrow(/mismatch/);

    const valid = buildIndexNowPayload({ keyFile: readShippedKeyFile() });
    expect(() =>
      validateIndexNowPayload({
        ...valid,
        keyLocation: 'https://other.example/194b2865cf52e8452de52e48f057c92a.txt',
      })
    ).toThrow(/keyLocation/);

    expect(() =>
      validateIndexNowPayload({
        ...valid,
        urlList: ['https://other.example/'],
      })
    ).toThrow(/must be an HTTPS URL on host/);

    expect(() =>
      validateIndexNowPayload({
        ...valid,
        urlList: ['https://worldjuniors.vercel.app/?tz=UTC'],
      })
    ).toThrow(/without query or fragment/);

    expect(() =>
      validateIndexNowPayload({
        ...valid,
        urlList: ['https://worldjuniors.vercel.app/', 'https://worldjuniors.vercel.app/'],
      })
    ).toThrow(/duplicate URL/);
  });
});

describe('built dist/ artifact verification', () => {
  it('passes when dist/sitemap.xml, dist/<key>.txt, and built HTML files match the payload', () => {
    const keyFile = readShippedKeyFile();
    const payload = buildIndexNowPayload({ keyFile });
    const sitemapXml = buildSitemapXml();
    const builtFileNames = [
      'index.html',
      'sitemap.xml',
      'robots.txt',
      SHIPPED_KEY_FILENAME,
      ...SITEMAP_SITE_PATHS.filter((p) => p !== '/').map((p) => `${p.slice(1)}.html`),
    ];

    expect(() =>
      verifyBuiltIndexNowArtifacts({
        payload,
        sitemapXml,
        distKeyFile: keyFile,
        builtFileNames,
      })
    ).not.toThrow();
  });

  it('fails clearly on key mismatch, sitemap drift, or missing built HTML pages', () => {
    const keyFile = readShippedKeyFile();
    const payload = buildIndexNowPayload({ keyFile });
    const sitemapXml = buildSitemapXml();

    expect(() =>
      verifyBuiltIndexNowArtifacts({
        payload,
        sitemapXml,
        distKeyFile: {
          fileName: 'cccccccccccccccccccccccccccccccc.txt',
          content: 'cccccccccccccccccccccccccccccccc',
        },
      })
    ).toThrow(/does not match payload key/);

    expect(() =>
      verifyBuiltIndexNowArtifacts({
        payload,
        sitemapXml: buildSitemapXml(['/']),
        distKeyFile: keyFile,
      })
    ).toThrow(/missing from dist\/sitemap\.xml/);

    expect(() =>
      verifyBuiltIndexNowArtifacts({
        payload,
        sitemapXml: buildSitemapXml([...SITEMAP_SITE_PATHS, '/extra-route']),
        distKeyFile: keyFile,
      })
    ).toThrow(/extra in dist\/sitemap\.xml/);

    expect(() =>
      verifyBuiltIndexNowArtifacts({
        payload,
        sitemapXml,
        distKeyFile: keyFile,
        builtFileNames: ['index.html', 'sitemap.xml', SHIPPED_KEY_FILENAME],
      })
    ).toThrow(/Expected built page "dist\/canada\.html"/);
  });
});

describe('IndexNow HTTP submission helper', () => {
  const payload = buildIndexNowPayload({ keyFile: readShippedKeyFile() });

  it('POSTs the validated JSON payload to the official endpoint and succeeds on 200 and 202', async () => {
    for (const status of [200, 202]) {
      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;
      const fakeFetch: typeof fetch = async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        return new Response('', { status, statusText: status === 200 ? 'OK' : 'Accepted' });
      };

      const result = await submitIndexNowPayload(payload, { fetchImpl: fakeFetch });
      expect(capturedUrl).toBe(INDEXNOW_ENDPOINT);
      expect(capturedInit?.method).toBe('POST');
      expect((capturedInit?.headers as Record<string, string>)['Content-Type']).toBe(
        'application/json; charset=utf-8'
      );
      expect(JSON.parse(String(capturedInit?.body))).toEqual(payload);
      expect(result.status).toBe(status);
      expect(result.payload).toEqual(payload);
    }
  });

  it('throws a clear diagnostic error on non-2xx responses and network failures', async () => {
    const fake403: typeof fetch = async () =>
      new Response('Key not found at keyLocation', { status: 403, statusText: 'Forbidden' });
    await expect(submitIndexNowPayload(payload, { fetchImpl: fake403 })).rejects.toThrow(
      /HTTP 403 Forbidden.*verification key.*Key not found at keyLocation/
    );

    const fake500: typeof fetch = async () =>
      new Response('Internal error', { status: 500, statusText: 'Internal Server Error' });
    await expect(submitIndexNowPayload(payload, { fetchImpl: fake500 })).rejects.toThrow(
      /HTTP 500 Internal Server Error.*Internal error/
    );

    const fakeNetworkError: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    await expect(submitIndexNowPayload(payload, { fetchImpl: fakeNetworkError })).rejects.toThrow(
      /network error: ECONNREFUSED/
    );
  });
});

describe('CLI script (scripts/submit-indexnow.mjs)', () => {
  it('prints the exact validated IndexNow JSON payload in --dry-run mode without network requests', async () => {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_SCRIPT, '--dry-run'], {
      cwd: REPO_ROOT,
    });
    const parsed = JSON.parse(stdout) as IndexNowPayload;
    expect(parsed).toEqual(buildIndexNowPayload({ keyFile: readShippedKeyFile() }));
    expect(stderr).toMatch(/Dry run validated 13 URLs/);
  }, 15_000);

  it('verifies built dist artifacts with --dist-dir and fails when an artifact is missing', async () => {
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-dist-'));
    try {
      fs.writeFileSync(path.join(tmpDist, 'sitemap.xml'), buildSitemapXml(), 'utf8');
      fs.writeFileSync(path.join(tmpDist, SHIPPED_KEY_FILENAME), SHIPPED_KEY, 'utf8');
      fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html>', 'utf8');
      for (const route of SITEMAP_SITE_PATHS) {
        if (route === '/') continue;
        fs.writeFileSync(path.join(tmpDist, `${route.slice(1)}.html`), '<!doctype html>', 'utf8');
      }

      const ok = await execFileAsync(
        process.execPath,
        [CLI_SCRIPT, '--dry-run', '--dist-dir', tmpDist],
        { cwd: REPO_ROOT }
      );
      expect(JSON.parse(ok.stdout)).toEqual(buildIndexNowPayload({ keyFile: readShippedKeyFile() }));
      expect(ok.stderr).toMatch(/dist\/ verified/);

      // Remove one built landing page and confirm verification fails clearly.
      fs.unlinkSync(path.join(tmpDist, 'canada.html'));
      await expect(
        execFileAsync(process.execPath, [CLI_SCRIPT, '--dry-run', '--dist-dir', tmpDist], {
          cwd: REPO_ROOT,
        })
      ).rejects.toThrow(/dist\/canada\.html/);
    } finally {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    }
  }, 15_000);

  it('POSTs live payload to the configured endpoint and fails clearly on non-2xx responses', async () => {
    let responseStatus = 202;
    let responseBody = '';
    const receivedBodies: string[] = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        receivedBodies.push(Buffer.concat(chunks).toString('utf8'));
        res.statusCode = responseStatus;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(responseBody);
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind local mock IndexNow server');
    }
    const endpoint = `http://127.0.0.1:${address.port}/indexnow`;

    try {
      const ok = await execFileAsync(
        process.execPath,
        [CLI_SCRIPT, '--endpoint', endpoint],
        { cwd: REPO_ROOT }
      );
      expect(ok.stdout).toMatch(/Submitted 13 URLs.*HTTP 202/);
      expect(receivedBodies).toHaveLength(1);
      expect(JSON.parse(receivedBodies[0])).toEqual(
        buildIndexNowPayload({ keyFile: readShippedKeyFile() })
      );

      responseStatus = 422;
      responseBody = 'Host mismatch';
      await expect(
        execFileAsync(process.execPath, [CLI_SCRIPT, '--endpoint', endpoint], {
          cwd: REPO_ROOT,
        })
      ).rejects.toThrow(/HTTP 422.*Host mismatch/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 15_000);
});
