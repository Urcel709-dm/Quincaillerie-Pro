import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Mouvements' };

export default function Page() {
  return <ComingSoon href="/inventory/movements" />;
}
