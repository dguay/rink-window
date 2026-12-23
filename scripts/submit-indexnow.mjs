#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

function printHelp() {
  console.log(
    [
      'Usage: node scripts/submit-indexnow.mjs [options]',
      '',
      'Options:',
      '  --dry-run              Validate key file and payload, print exact JSON to stdout, and exit without network requests',
      '  --verify-dist          Verify dist/sitemap.xml, dist/<key>.txt, and built HTML files match the generated payload',
      '  --public-dir <path>    Override public/ directory containing <key>.txt (default: ./public)',
      '  --dist-dir <path>      Override dist/ directory to verify (implies --verify-dist; default: ./dist)',
      '  --endpoint <url>       Override IndexNow submission endpoint (default: https://api.indexnow.org/indexnow)',
      '  -h, --help             Show this help message',
    ].join('\n')
  );
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    verifyDist: false,
    publicDir: path.join(REPO_ROOT, 'public'),
    distDir: path.join(REPO_ROOT, 'dist'),
    endpoint: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--verify-dist') {
      options.verifyDist = true;
    } else if (arg === '--public-dir') {
      const value = argv[++i];
      if (!value) throw new Error('--public-dir requires a path value');
      options.publicDir = path.resolve(value);
    } else if (arg === '--dist-dir') {
      const value = argv[++i];
      if (!value) throw new Error('--dist-dir requires a path value');
      options.distDir = path.resolve(value);
      options.verifyDist = true;
    } else if (arg === '--endpoint') {
      const value = argv[++i];
      if (!value) throw new Error('--endpoint requires a URL value');
      options.endpoint = value;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function readRootTextFiles(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Directory not found: ${dirPath}`);
  }
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.txt'))
    .map((entry) => ({
      fileName: entry.name,
      content: fs.readFileSync(path.join(dirPath, entry.name), 'utf8'),
    }));
}

function listFilesRecursive(dirPath, prefix = '') {
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(path.join(dirPath, entry.name), relPath));
    } else if (entry.isFile()) {
      results.push(relPath);
    }
  }
  return results;
}

async function withIndexNowModule(callback) {
  const server = await createServer({
    root: REPO_ROOT,
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const mod = await server.ssrLoadModule('/src/lib/indexnow.ts');
    return await callback(mod);
  } finally {
    await server.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const { payload, submitIndexNowPayload } = await withIndexNowModule((mod) => {
    const publicTextFiles = readRootTextFiles(options.publicDir);
    const keyFile = mod.selectIndexNowKeyFile(publicTextFiles);
    const generatedPayload = mod.buildIndexNowPayload({ keyFile });

    if (options.verifyDist) {
      if (!fs.existsSync(options.distDir) || !fs.statSync(options.distDir).isDirectory()) {
        throw new Error(
          `Built output directory not found: ${options.distDir}. Run "npm run build" before using --verify-dist.`
        );
      }

      const sitemapPath = path.join(options.distDir, 'sitemap.xml');
      if (!fs.existsSync(sitemapPath)) {
        throw new Error(`Built sitemap not found: ${sitemapPath}`);
      }
      const sitemapXml = fs.readFileSync(sitemapPath, 'utf8');

      const distKeyFileName = `${generatedPayload.key}.txt`;
      const distKeyPath = path.join(options.distDir, distKeyFileName);
      if (!fs.existsSync(distKeyPath)) {
        throw new Error(`Built IndexNow key file not found: ${distKeyPath}`);
      }
      const distKeyFile = {
        fileName: distKeyFileName,
        content: fs.readFileSync(distKeyPath, 'utf8'),
      };

      const builtFileNames = listFilesRecursive(options.distDir);
      mod.verifyBuiltIndexNowArtifacts({
        payload: generatedPayload,
        sitemapXml,
        distKeyFile,
        builtFileNames,
      });
    }

    return {
      payload: generatedPayload,
      submitIndexNowPayload: mod.submitIndexNowPayload,
    };
  });

  if (options.dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    console.error(
      `[indexnow] Dry run validated ${payload.urlList.length} URLs for ${payload.host}${options.verifyDist ? ' (dist/ verified)' : ''}; no network request sent.`
    );
    return;
  }

  const result = await submitIndexNowPayload(payload, {
    endpoint: options.endpoint,
  });

  console.log(
    `[indexnow] Submitted ${result.payload.urlList.length} URLs for ${result.payload.host} to ${result.endpoint} (HTTP ${result.status}${result.statusText ? ` ${result.statusText}` : ''}).`
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[indexnow] Error: ${message}`);
  process.exit(1);
});
