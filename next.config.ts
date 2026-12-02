import type { NextConfig } from 'next';

// Caméra (scanner de codes-barres) et accès aux imprimantes réservés à ce site.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), bluetooth=(self), usb=(self), serial=(self), microphone=(), geolocation=()',
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Justificatifs de dépenses (4 Mo au plus, voir validations/expenses) : la limite par défaut est 1 Mo.
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Une mise à jour du service worker doit être prise en compte aussitôt.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
    ];
  },
};

export default nextConfig;
