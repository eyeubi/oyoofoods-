import type { MetadataRoute } from 'next';
import { BRAND_NAME, palette } from '@oyoo/theme';

/** Lets administrators add the dashboard to a phone's home screen and open it full screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND_NAME} Admin`,
    short_name: 'Oyoo Admin',
    description: `${BRAND_NAME} operations dashboard`,
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: palette.white,
    theme_color: palette.brand,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
