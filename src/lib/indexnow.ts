import { SITEMAP_SITE_PATHS, type SitemapEntry } from './seo';
import { buildCanonicalUrl, SITE_ORIGIN } from './site';

/**
 * Pure IndexNow payload builder, validator, and submission helper.
 *
 * Derives the canonical host, verification key location, and deduplicated URL list from
 * `SITE_ORIGIN` (`src/lib/site.ts`), `SITEMAP_SITE_PATHS` (`src/lib/seo.ts`), and the shipped
 * IndexNow verification key file (`public/<key>.txt`). Pure functions only (no Node `fs` APIs).
 */

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_KEY_MIN_LENGTH = 8;
export const INDEXNOW_KEY_MAX_LENGTH = 128;
export const INDEXNOW_MAX_URLS = 10_000;

/**
 * Official IndexNow key syntax: 8 to 128 characters using ASCII letters, digits, or hyphens.
 * See https://www.indexnow.org/documentation
 */
export const INDEXNOW_KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

/** Valid public domain host (at least two DNS labels, non-numeric TLD). */
const DOMAIN_HOST_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const IGNORED_TEXT_FILES = new Set(['robots.txt']);

export interface IndexNowKeyFile {
  /** File name or path (e.g. `194b2865cf52e8452de52e48f057c92a.txt` or `public/<key>.txt`). */
  fileName: string;
  /** UTF-8 file contents. */
  content: string;
}

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export interface BuildIndexNowPayloadOptions {
  /** Verified key value (optional if `keyFile` is provided). */
  key?: string;
  /** Shipped verification key file (`public/<key>.txt`) to validate filename/content agreement. */
  keyFile?: IndexNowKeyFile;
  /** Canonical HTTPS origin (defaults to `SITE_ORIGIN`). */
  origin?: string;
  /** Site paths to include (defaults to `SITEMAP_SITE_PATHS`). */
  sitePaths?: readonly (string | SitemapEntry)[];
}

export interface VerifyBuiltIndexNowArtifactsOptions {
  payload: IndexNowPayload;
  sitemapXml: string;
  distKeyFile: IndexNowKeyFile;
  /** Optional list of relative filenames in `dist/` to verify built HTML and static assets exist. */
  builtFileNames?: readonly string[];
}

export interface IndexNowSubmissionResult {
  endpoint: string;
  status: number;
  statusText: string;
  body: string;
  payload: IndexNowPayload;
}

export interface SubmitIndexNowOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function getBaseName(filePath: string): string {
  const segments = filePath.split(/[\\/]/);
  return segments[segments.length - 1] ?? '';
}

function isValidPublicDomainHostname(hostname: string): boolean {
  if (!DOMAIN_HOST_PATTERN.test(hostname)) return false;
  const labels = hostname.split('.');
  const tld = labels[labels.length - 1] ?? '';
  // Reject numeric-only TLDs (e.g. IPv4 addresses like 127.0.0.1).
  return /[a-z]/i.test(tld);
}

/** Returns true when `key` matches the official IndexNow key format (8-128 chars of `[A-Za-z0-9-]`). */
export function isValidIndexNowKey(key: string): boolean {
  return INDEXNOW_KEY_PATTERN.test(key);
}

/** Validates an IndexNow verification key string and returns it unchanged. */
export function validateIndexNowKey(key: string, label: string = 'IndexNow key'): string {
  if (!isValidIndexNowKey(key)) {
    throw new Error(
      `${label} must be ${INDEXNOW_KEY_MIN_LENGTH}-${INDEXNOW_KEY_MAX_LENGTH} ASCII letters, digits, or hyphens (received ${JSON.stringify(key)})`
    );
  }
  return key;
}

/**
 * Validates a shipped IndexNow verification key file (`<key>.txt`):
 * - filename must end with `.txt` and have a valid IndexNow key as its stem,
 * - content (ignoring optional surrounding whitespace/trailing newline) must be a valid key,
 * - filename stem and file content must match exactly.
 */
export function validateIndexNowKeyFile(keyFile: IndexNowKeyFile): string {
  const baseName = getBaseName(keyFile.fileName);
  if (!baseName.endsWith('.txt')) {
    throw new Error(`IndexNow key file must end with .txt (received ${JSON.stringify(keyFile.fileName)})`);
  }

  const fileStem = baseName.slice(0, -'.txt'.length);
  validateIndexNowKey(fileStem, `IndexNow key filename "${baseName}"`);

  const contentKey = keyFile.content.trim();
  if (!contentKey) {
    throw new Error(`IndexNow key file "${baseName}" is empty`);
  }
  validateIndexNowKey(contentKey, `IndexNow key file content in "${baseName}"`);

  if (contentKey !== fileStem) {
    throw new Error(
      `IndexNow key filename/content mismatch in "${baseName}": filename has "${fileStem}" but content has "${contentKey}"`
    );
  }

  return contentKey;
}

/**
 * Selects and validates the single IndexNow verification key file from a directory's root `.txt`
 * entries, ignoring non-key crawler files such as `robots.txt`.
 */
export function selectIndexNowKeyFile(files: readonly IndexNowKeyFile[]): IndexNowKeyFile {
  const candidates = files.filter((file) => {
    const baseName = getBaseName(file.fileName);
    return baseName.endsWith('.txt') && !IGNORED_TEXT_FILES.has(baseName.toLowerCase());
  });

  if (candidates.length === 0) {
    throw new Error('No IndexNow verification key file (<key>.txt) found');
  }
  if (candidates.length > 1) {
    const names = candidates.map((file) => getBaseName(file.fileName)).sort();
    throw new Error(`Expected exactly one IndexNow verification key file, found ${candidates.length}: ${names.join(', ')}`);
  }

  validateIndexNowKeyFile(candidates[0]);
  return candidates[0];
}

/**
 * Validates a canonical HTTPS site origin and derives its normalized origin and `host`.
 * Rejects non-HTTPS origins, credentials, paths, query strings, fragments, and non-domain hosts.
 */
export function parseIndexNowOrigin(origin: string = SITE_ORIGIN): { origin: string; host: string } {
  if (typeof origin !== 'string' || origin.trim().length === 0) {
    throw new Error('IndexNow origin must be a non-empty HTTPS URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(`Invalid IndexNow origin URL: ${JSON.stringify(origin)}`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`IndexNow origin must use https: (received ${JSON.stringify(origin)})`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`IndexNow origin must not contain credentials (received ${JSON.stringify(origin)})`);
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(
      `IndexNow origin must not include a path, query string, or fragment (received ${JSON.stringify(origin)})`
    );
  }
  if (!isValidPublicDomainHostname(parsed.hostname)) {
    throw new Error(`IndexNow origin has an invalid public host "${parsed.hostname}"`);
  }

  return {
    origin: parsed.origin,
    host: parsed.host,
  };
}

/** Derives the IndexNow `host` value from a validated canonical origin (defaults to `SITE_ORIGIN`). */
export function deriveIndexNowHost(origin: string = SITE_ORIGIN): string {
  return parseIndexNowOrigin(origin).host;
}

/** Builds the canonical `keyLocation` URL (`https://<host>/<key>.txt`). */
export function buildIndexNowKeyLocation(key: string, origin: string = SITE_ORIGIN): string {
  const validKey = validateIndexNowKey(key);
  const normalized = parseIndexNowOrigin(origin);
  return buildCanonicalUrl(`/${validKey}.txt`, normalized.origin);
}

/**
 * Derives the deduplicated list of canonical URLs to submit to IndexNow from `sitePaths` and
 * `origin` (defaulting to `SITEMAP_SITE_PATHS` and `SITE_ORIGIN`).
 */
export function buildIndexNowUrlList(
  sitePaths: readonly (string | SitemapEntry)[] = SITEMAP_SITE_PATHS,
  origin: string = SITE_ORIGIN
): string[] {
  const normalized = parseIndexNowOrigin(origin);
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const entry of sitePaths) {
    const rawPath = (typeof entry === 'string' ? entry : entry.path).trim();
    if (!rawPath) {
      throw new Error('IndexNow site path must not be empty');
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(rawPath) || rawPath.startsWith('//')) {
      throw new Error(
        `IndexNow site path must be a relative site path, not a URL (received ${JSON.stringify(rawPath)})`
      );
    }

    const canonicalUrl = buildCanonicalUrl(rawPath, normalized.origin);
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(canonicalUrl);
    } catch {
      throw new Error(`Derived invalid canonical URL ${JSON.stringify(canonicalUrl)} from ${JSON.stringify(rawPath)}`);
    }

    if (parsedUrl.origin !== normalized.origin || parsedUrl.host !== normalized.host) {
      throw new Error(
        `Canonical URL ${JSON.stringify(canonicalUrl)} does not match host "${normalized.host}"`
      );
    }

    if (seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);
    urls.push(canonicalUrl);
  }

  if (urls.length === 0) {
    throw new Error('IndexNow payload requires at least one canonical URL');
  }
  if (urls.length > INDEXNOW_MAX_URLS) {
    throw new Error(
      `IndexNow supports at most ${INDEXNOW_MAX_URLS} URLs per request (received ${urls.length})`
    );
  }

  return urls;
}

/** Validates a complete IndexNow JSON payload against host, key, keyLocation, and URL invariants. */
export function validateIndexNowPayload(payload: IndexNowPayload): IndexNowPayload {
  const validKey = validateIndexNowKey(payload.key);
  const { origin, host } = parseIndexNowOrigin(`https://${payload.host}`);

  if (payload.host !== host) {
    throw new Error(`IndexNow host "${payload.host}" is not normalized (expected "${host}")`);
  }

  const expectedKeyLocation = `${origin}/${validKey}.txt`;
  if (payload.keyLocation !== expectedKeyLocation) {
    throw new Error(
      `IndexNow keyLocation "${payload.keyLocation}" must equal "${expectedKeyLocation}"`
    );
  }

  if (!Array.isArray(payload.urlList) || payload.urlList.length === 0) {
    throw new Error('IndexNow payload urlList must be a non-empty array');
  }
  if (payload.urlList.length > INDEXNOW_MAX_URLS) {
    throw new Error(
      `IndexNow payload urlList exceeds ${INDEXNOW_MAX_URLS} URLs (received ${payload.urlList.length})`
    );
  }

  const seen = new Set<string>();
  for (const url of payload.urlList) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`IndexNow urlList contains invalid URL: ${JSON.stringify(url)}`);
    }
    if (parsed.protocol !== 'https:' || parsed.host !== host) {
      throw new Error(
        `IndexNow urlList entry "${url}" must be an HTTPS URL on host "${host}"`
      );
    }
    if (parsed.search || parsed.hash) {
      throw new Error(`IndexNow urlList entry "${url}" must be canonical without query or fragment`);
    }
    if (seen.has(url)) {
      throw new Error(`IndexNow urlList contains duplicate URL: "${url}"`);
    }
    seen.add(url);
  }

  return payload;
}

/** Builds and validates a complete IndexNow submission payload. */
export function buildIndexNowPayload(options: BuildIndexNowPayloadOptions): IndexNowPayload {
  let resolvedKey: string;
  if (options.keyFile) {
    resolvedKey = validateIndexNowKeyFile(options.keyFile);
    if (options.key !== undefined) {
      const explicitKey = validateIndexNowKey(options.key);
      if (explicitKey !== resolvedKey) {
        throw new Error(
          `IndexNow key mismatch: explicit key "${explicitKey}" does not match key file "${resolvedKey}"`
        );
      }
    }
  } else if (options.key !== undefined) {
    resolvedKey = validateIndexNowKey(options.key);
  } else {
    throw new Error('buildIndexNowPayload requires either keyFile or key');
  }

  const { origin, host } = parseIndexNowOrigin(options.origin ?? SITE_ORIGIN);
  const keyLocation = buildIndexNowKeyLocation(resolvedKey, origin);
  const urlList = buildIndexNowUrlList(options.sitePaths ?? SITEMAP_SITE_PATHS, origin);

  return validateIndexNowPayload({
    host,
    key: resolvedKey,
    keyLocation,
    urlList,
  });
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/** Extracts `<loc>` URLs in document order from a `sitemap.xml` string. */
export function extractSitemapUrls(sitemapXml: string): string[] {
  const matches = Array.from(sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g));
  return matches.map((match) => unescapeXml(match[1].trim()));
}

/**
 * Verifies that built `dist/` artifacts (`dist/sitemap.xml`, `dist/<key>.txt`, and optionally the
 * built HTML files) match the validated IndexNow payload.
 */
export function verifyBuiltIndexNowArtifacts(options: VerifyBuiltIndexNowArtifactsOptions): void {
  const payload = validateIndexNowPayload(options.payload);

  const distKey = validateIndexNowKeyFile(options.distKeyFile);
  if (distKey !== payload.key) {
    throw new Error(
      `Built IndexNow key "${distKey}" in dist/ does not match payload key "${payload.key}"`
    );
  }

  const sitemapUrls = extractSitemapUrls(options.sitemapXml);
  if (sitemapUrls.length === 0) {
    throw new Error('Built sitemap.xml contains no <loc> URLs');
  }

  const sitemapSet = new Set<string>();
  for (const url of sitemapUrls) {
    if (sitemapSet.has(url)) {
      throw new Error(`Built sitemap.xml contains duplicate URL: "${url}"`);
    }
    sitemapSet.add(url);
  }

  const payloadSet = new Set(payload.urlList);
  const missingFromSitemap = payload.urlList.filter((url) => !sitemapSet.has(url));
  const extraInSitemap = sitemapUrls.filter((url) => !payloadSet.has(url));

  if (missingFromSitemap.length > 0 || extraInSitemap.length > 0) {
    const details: string[] = [];
    if (missingFromSitemap.length > 0) {
      details.push(`missing from dist/sitemap.xml: ${missingFromSitemap.join(', ')}`);
    }
    if (extraInSitemap.length > 0) {
      details.push(`extra in dist/sitemap.xml: ${extraInSitemap.join(', ')}`);
    }
    throw new Error(`IndexNow payload URLs do not match dist/sitemap.xml (${details.join('; ')})`);
  }

  if (options.builtFileNames) {
    const fileSet = new Set(options.builtFileNames.map((name) => name.replace(/^\/+/, '')));
    const requiredStaticFiles = ['sitemap.xml', `${payload.key}.txt`];
    for (const fileName of requiredStaticFiles) {
      if (!fileSet.has(fileName)) {
        throw new Error(`Expected built file "dist/${fileName}" was not found`);
      }
    }

    for (const url of payload.urlList) {
      const pathname = new URL(url).pathname;
      if (pathname === '/') {
        if (!fileSet.has('index.html')) {
          throw new Error('Expected built root page "dist/index.html" was not found');
        }
        continue;
      }
      const slug = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
      const cleanHtml = `${slug}.html`;
      const nestedIndex = `${slug}/index.html`;
      if (!fileSet.has(cleanHtml) && !fileSet.has(nestedIndex)) {
        throw new Error(
          `Expected built page "dist/${cleanHtml}" (or "dist/${nestedIndex}") for "${url}" was not found`
        );
      }
    }
  }
}

const STATUS_HINTS: Readonly<Record<number, string>> = {
  400: 'Bad request (invalid IndexNow payload format)',
  403: 'Forbidden (verification key not valid or not yet served at keyLocation)',
  422: 'Unprocessable entity (URLs do not belong to host or key does not match schema)',
  429: 'Too many requests (rate limited by IndexNow endpoint)',
};

/**
 * Submits a validated IndexNow payload via HTTP POST to the official IndexNow endpoint.
 * Throws a detailed Error on non-2xx responses or network failures.
 */
export async function submitIndexNowPayload(
  payload: IndexNowPayload,
  options: SubmitIndexNowOptions = {}
): Promise<IndexNowSubmissionResult> {
  const validPayload = validateIndexNowPayload(payload);
  const endpoint = options.endpoint ?? INDEXNOW_ENDPOINT;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;

  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch is unavailable in this runtime');
  }

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'rink-window-indexnow/1.0',
      },
      body: JSON.stringify(validPayload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`IndexNow submission to ${endpoint} failed due to network error: ${reason}`);
  }

  let body = '';
  try {
    body = (await response.text()).trim();
  } catch {
    body = '';
  }

  if (response.status < 200 || response.status >= 300) {
    const hint = STATUS_HINTS[response.status];
    const truncatedBody = body.length > 500 ? `${body.slice(0, 500)}...` : body;
    const parts = [
      `IndexNow submission to ${endpoint} failed with HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`,
    ];
    if (hint) parts.push(`(${hint})`);
    if (truncatedBody) parts.push(`Response: ${truncatedBody}`);
    throw new Error(parts.join(' '));
  }

  return {
    endpoint,
    status: response.status,
    statusText: response.statusText,
    body,
    payload: validPayload,
  };
}
