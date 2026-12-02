// Run with `node scripts/generate-brand-assets.cjs` after installing Sharp locally.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const out = path.resolve(__dirname, '../assets/images');
const canvas = { width: 1024, height: 1024 };
const transparent = { ...canvas, channels: 4, background: '#00000000' };

async function main() {
  const symbol = await fs.readFile(path.join(out, 'brand-symbol.png'));
  const foreground = await sharp(symbol).resize(560, 560).png().toBuffer();
  const alpha = await sharp(foreground).extractChannel('alpha').toBuffer();
  const monochrome = await sharp({
    create: { width: 560, height: 560, channels: 3, background: '#FFFFFF' },
  }).joinChannel(alpha).png().toBuffer();

  await Promise.all([
    fs.writeFile(path.join(out, 'splash-icon.png'), symbol),
    sharp({ create: transparent }).composite([{ input: foreground, gravity: 'centre' }]).png()
      .toFile(path.join(out, 'android-icon-foreground.png')),
    sharp({ create: transparent }).composite([{ input: monochrome, gravity: 'centre' }]).png()
      .toFile(path.join(out, 'android-icon-monochrome.png')),
    sharp({ create: { ...canvas, channels: 3, background: '#FFFFFF' } }).png()
      .toFile(path.join(out, 'android-icon-background.png')),
  ]);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
