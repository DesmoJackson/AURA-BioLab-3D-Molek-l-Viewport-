import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'AURA // BioLab – Interaktiver AlphaFold-Co-Pilot',
  description:
    'Interaktives wissenschaftliches Strukturbiologie-Dashboard mit Live-AlphaFold- & UniProt-Pipeline, 3D-Molekül-Viewport und sprachgesteuertem KI-Co-Pilot Aura.',
  openGraph: {
    title: 'AURA // BioLab – Interaktiver AlphaFold-Co-Pilot',
    description:
      'Interaktives wissenschaftliches Strukturbiologie-Dashboard mit Live-AlphaFold- & UniProt-Pipeline, 3D-Molekül-Viewport und sprachgesteuertem KI-Co-Pilot Aura.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AURA // BioLab – Interaktiver AlphaFold-Co-Pilot',
    description:
      'Interaktives wissenschaftliches Strukturbiologie-Dashboard mit Live-AlphaFold- & UniProt-Pipeline, 3D-Molekül-Viewport und sprachgesteuertem KI-Co-Pilot Aura.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="de"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="bg-[#F8FAFC] text-slate-900 antialiased selection:bg-blue-600 selection:text-white font-sans"
      >
        {children}
      </body>
    </html>
  );
}
