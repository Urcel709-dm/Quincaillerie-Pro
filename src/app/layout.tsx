import type { Metadata, Viewport } from 'next';
import { InlineScript } from '@/components/inline-script';
import { InstallBanner } from '@/components/install-banner';
import { PwaRegister } from '@/components/pwa-register';
import { BOOT_SCRIPT } from '@/lib/boot-script';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Quincaillerie Pro', template: '%s · Quincaillerie Pro' },
  description: 'La gestion intelligente de votre quincaillerie.',
  applicationName: 'Quincaillerie Pro',
  appleWebApp: { capable: true, title: 'Quincaillerie', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#1f3a52',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme est posé avant l'affichage par le script ci-dessous.
    <html lang="fr" suppressHydrationWarning>
      <head>
        <InlineScript html={BOOT_SCRIPT} />
      </head>
      <body className="min-h-dvh">
        {children}
        <InstallBanner />
        <PwaRegister />
      </body>
    </html>
  );
}
