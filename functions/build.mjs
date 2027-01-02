// Bundles the functions with the shared domain package, so that the deployed folder is complete.
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

await build({
  entryPoints: [path('./src/index.ts')],
  outfile: path('./lib/index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: [
    'firebase-admin',
    'firebase-admin/*',
    'firebase-functions',
    'firebase-functions/*',
    'sharp',
  ],
  alias: { '@domain': path('../packages/domain/index.ts') },
  logLevel: 'warning',
});
