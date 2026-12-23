#!/usr/bin/env node
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const entryPoint = fileURLToPath(new URL('../src/lib/bluesky.ts', import.meta.url));

const bundle = await build({
  entryPoints: [entryPoint],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node22',
});

const moduleCode = bundle.outputFiles[0].text;
const moduleUrl = `data:text/javascript;base64,${Buffer.from(moduleCode, 'utf8').toString('base64')}`;
const { runBlueskyDailyCli } = await import(moduleUrl);

process.exitCode = await runBlueskyDailyCli({
  argv: process.argv.slice(2),
  env: process.env,
});
