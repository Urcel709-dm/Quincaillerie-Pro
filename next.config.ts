import type { NextConfig } from 'next';

// Politique de contenu : le site ne charge que ses propres fichiers et parle à Supabase.
// Next.js injecte de petits scripts en ligne : 'unsafe-inline' reste nécessaire pour les scripts.
const supabase = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
const supabaseHost = supabase.startsWith('https://') ? supabase.replace(/\/+$/, '') : 'https://*.supabase.co';
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseHost}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseHost} ${supabaseHost.replace('https://', 'wss://')}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Caméra (scanner de codes-barres) et accès aux imprimantes réservés à ce site.
const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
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
