// Makes the app icons of the web app from the master artwork: node scripts/make-icons.mjs
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// The artwork is full-bleed and its logo lies inside the safe circle, so it also serves as the
// "maskable" icon that Android cuts into its own shape.
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable.png', 512],
]) {
  await sharp(path('../assets/icon.png'))
    .resize(size, size)
    .png({ compressionLevel: 9, palette: true })
    .toFile(path(`../apps/web/public/${name}`));
}
