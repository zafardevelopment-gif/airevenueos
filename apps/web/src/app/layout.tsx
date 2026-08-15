import type { Metadata, Viewport } from 'next';
import { Space_Grotesk, IBM_Plex_Sans, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

/**
 * Fonts are self-hosted through next/font: no external requests at runtime
 * (which the strict CSP would block anyway), no layout shift, and no CDN
 * dependency for an operations tool people rely on daily.
 *
 * Three roles, per the design system:
 *   Space Grotesk — headings and key numbers only, never body copy
 *   IBM Plex Sans — all UI text
 *   IBM Plex Mono  — the machine's voice: transcripts, timestamps, IDs, metrics
 */

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'AI Revenue OS',
    template: '%s · AI Revenue OS',
  },
  description: 'Deploy an AI sales employee that calls, messages, and closes.',
};

export const viewport: Viewport = {
  themeColor: '#10131A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${plexSans.variable} ${plexMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
