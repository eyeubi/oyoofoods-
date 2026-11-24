// Renders Oyoo Food app icons, adaptive icons and splash images from the logo in assets/brand.
// Usage: pnpm brand:assets
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BRAND = '#FF5D00';
const brandDir = join(root, 'assets/brand');
const read = (name) => readFileSync(join(brandDir, name), 'utf8');
// The round logo (no app label): favicons and the admin dashboard.
const logo = read('oyoo-logo.svg');
// Inner markup of a 1000 × 1000 artwork file, so it can be placed on a background and scaled.
const inner = (src) => src.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const svg = (body, { bg = null, scale = 1 } = {}) => {
  const offset = (1000 - 1000 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">
    ${bg ? `<rect width="1000" height="1000" fill="${bg}"/>` : ''}
    <g transform="translate(${offset} ${offset}) scale(${scale})">${body}</g></svg>`;
};

function render(source, size, out) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, png);
  console.warn(`wrote ${out.replace(root, '.')}`);
}

for (const app of ['customer', 'rider', 'merchant']) {
  const dir = join(root, 'apps', app, 'assets');
  // White lettering, scooter and app name (customer / rider / merchant), without the disc.
  const art = inner(read(`icon-art-${app}.svg`));
  const mono = inner(read(`icon-art-mono-${app}.svg`));
  // Full-bleed square icon (iOS masks the corners itself).
  render(svg(art, { bg: BRAND, scale: 0.95 }), 1024, join(dir, 'icon.png'));
  // Android adaptive icon layers: artwork must sit in the inner 66% safe zone.
  render(svg(art, { scale: 0.74 }), 1024, join(dir, 'android-icon-foreground.png'));
  render(svg('', { bg: BRAND }), 1024, join(dir, 'android-icon-background.png'));
  render(svg(mono, { scale: 0.74 }), 1024, join(dir, 'android-icon-monochrome.png'));
  // Splash: the artwork on the brand-orange splash background configured in app.json.
  render(svg(art), 1024, join(dir, 'splash-icon.png'));
  render(logo, 48, join(dir, 'favicon.png'));
}

const adminPublic = join(root, 'apps', 'admin', 'public');
mkdirSync(adminPublic, { recursive: true });
writeFileSync(join(adminPublic, 'oyoo-mark.svg'), logo);
// Home-screen icons for the dashboard (web app manifest), labelled ADMIN.
const adminArt = inner(read('icon-art-admin.svg'));
const adminLogo = read('oyoo-logo-admin.svg');
render(svg(adminArt, { bg: BRAND, scale: 0.95 }), 180, join(adminPublic, 'apple-touch-icon.png'));
render(adminLogo, 192, join(adminPublic, 'icon-192.png'));
render(adminLogo, 512, join(adminPublic, 'icon-512.png'));
render(svg(adminArt, { bg: BRAND, scale: 0.74 }), 512, join(adminPublic, 'icon-maskable-512.png'));
render(logo, 32, join(adminPublic, 'favicon-32.png'));
