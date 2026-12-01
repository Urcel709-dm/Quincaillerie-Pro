import type { MetadataRoute } from 'next';

// Fiche d'identité de l'application installée : nom, logo et affichage plein écran.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Quincaillerie Pro',
    short_name: 'Quincaillerie',
    description: 'La gestion intelligente de votre quincaillerie.',
    lang: 'fr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#1f3a52',
    theme_color: '#1f3a52',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
