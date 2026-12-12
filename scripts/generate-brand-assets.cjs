const fs = require('node:fs');
const path = require('node:path');
const Jimp = require('jimp-compact');
const { PNG } = require('pngjs');
const assets = path.resolve(__dirname, '../assets');
const images = path.join(assets, 'images');
function save(name, image) {
  fs.writeFileSync(path.join(images, name), PNG.sync.write(image.bitmap));
}
async function main() {
  const artwork = await Jimp.read(path.join(images, 'icon.png'));
  save('favicon.png', artwork.clone().resize(64, 64));
  save('splash-icon.png', artwork);
  // Keep the full wordmark inside the circular Android launcher mask.
  const foreground = new Jimp(1024, 1024, 0);
  foreground.composite(artwork.clone().resize(460, 460), 282, 282);
  save('android-icon-foreground.png', foreground);
  save('android-icon-background.png', new Jimp(1024, 1024, 0xffffffff));
  // Extract the storefront above the wordmark for use beside live text.
  const symbol = artwork.clone().crop(245, 45, 535, 660);
  save('brand-symbol.png', symbol.clone().contain(512, 512));
  const mono = symbol.clone().scan(0, 0, 535, 660, function (x, y, i) {
    const pixels = this.bitmap.data;
    const coverage = 255 - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = coverage;
  });
  save('android-icon-monochrome.png', new Jimp(1024, 1024, 0)
    .composite(mono.contain(500, 500), 262, 262));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
