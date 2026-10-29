// Renders Oyoo Foods app icons, adaptive icons and splash images from the brand mark.
// Usage: pnpm brand:assets
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BRAND = '#FF322E';
const WHITE = '#FFFFFF';
const mark = readFileSync(join(root, 'assets/brand/oyoo-mark.svg'), 'utf8');

// The mark's artwork (steam, bowl, smile, base) without the red tile.
const artwork = (fg, accent) => `
  <path d="M206 108c-22 26 22 44 0 70M256 96c-22 30 22 50 0 82M306 108c-22 26 22 44 0 70" stroke="${fg}" stroke-width="22" stroke-linecap="round" fill="none"/>
  <path d="M104 236h304c0 92-68 164-152 164S104 328 104 236z" fill="${fg}"/>
  <path d="M178 288c22 30 50 44 78 44s56-14 78-44" stroke="${accent}" stroke-width="20" stroke-linecap="round" fill="none"/>
  <rect x="196" y="404" width="120" height="22" rx="11" fill="${fg}"/>`;

const svg = (body, { bg = null, scale = 1 } = {}) => {
  const offset = (512 - 512 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    ${bg ? `<rect width="512" height="512" fill="${bg}"/>` : ''}
    <g transform="translate(${offset} ${offset}) scale(${scale})">${body}</g></svg>`;
};

function render(source, size, out) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, png);
  console.warn(`wrote ${out.replace(root, '.')}`);
}

// Full-bleed square icon (iOS masks the corners itself).
const fullBleedIcon = svg(artwork(WHITE, BRAND), { bg: BRAND, scale: 0.86 });
// Android adaptive icon layers: artwork must sit in the inner 66% safe zone.
const adaptiveForeground = svg(artwork(WHITE, BRAND), { scale: 0.6 });
const adaptiveBackground = svg('', { bg: BRAND });
const monochrome = svg(artwork('#000000', '#FFFFFF00'), { scale: 0.6 });
// Splash: white artwork drawn on the brand-red splash background configured in app.json.
const splash = svg(artwork(WHITE, BRAND));

for (const app of ['customer', 'rider', 'merchant']) {
  const dir = join(root, 'apps', app, 'assets');
  render(fullBleedIcon, 1024, join(dir, 'icon.png'));
  render(adaptiveForeground, 1024, join(dir, 'android-icon-foreground.png'));
  render(adaptiveBackground, 1024, join(dir, 'android-icon-background.png'));
  render(monochrome, 1024, join(dir, 'android-icon-monochrome.png'));
  render(splash, 1024, join(dir, 'splash-icon.png'));
  render(mark, 48, join(dir, 'favicon.png'));
}

const adminPublic = join(root, 'apps', 'admin', 'public');
mkdirSync(adminPublic, { recursive: true });
writeFileSync(join(adminPublic, 'oyoo-mark.svg'), mark);
render(mark, 180, join(adminPublic, 'apple-touch-icon.png'));
render(mark, 32, join(adminPublic, 'favicon-32.png'));
