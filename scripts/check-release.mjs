// A real release must not contain the sign-in that the tests use: node scripts/check-release.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const assets = fileURLToPath(new URL('../dist/assets', import.meta.url));
const leaked = readdirSync(assets).filter(
  (name) => name.endsWith('.js') && readFileSync(`${assets}/${name}`, 'utf8').includes('e2eSignIn'),
);
if (leaked.length > 0) {
  process.stderr.write(`The test sign-in is in the release: ${leaked.join(', ')}\n`);
  process.exit(1);
}
process.stdout.write('The release has no test sign-in.\n');
