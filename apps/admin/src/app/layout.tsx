import type { Metadata, Viewport } from 'next';
import { BRAND_NAME, lightColors, palette, radii, spacing } from '@oyoo/theme';
import './globals.css';

export const metadata: Metadata = {
  title: { default: `${BRAND_NAME} Admin`, template: `%s · ${BRAND_NAME} Admin` },
  description: `${BRAND_NAME} operations dashboard`,
  icons: { icon: '/favicon-32.png', apple: '/apple-touch-icon.png' },
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'Oyoo Admin', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: palette.brand };

// Theme tokens from @oyoo/theme become CSS variables so no stylesheet hard-codes brand colors.
const cssVars = [
  ...Object.entries(lightColors).map(([k, v]) => `--color-${k}: ${v};`),
  ...Object.entries(spacing).map(([k, v]) => `--space-${k}: ${v}px;`),
  ...Object.entries(radii).map(([k, v]) => `--radius-${k}: ${v}px;`),
].join('');

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <style>{`:root{${cssVars}}`}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
