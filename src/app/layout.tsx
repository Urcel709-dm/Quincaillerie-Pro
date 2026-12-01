import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Quincaillerie Pro', template: '%s · Quincaillerie Pro' },
  description: 'La gestion intelligente de votre quincaillerie.',
};

export const viewport: Viewport = {
  themeColor: '#1f3a52',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
