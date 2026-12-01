import Image from 'next/image';
import { cn } from '@/lib/utils';

/** Logo et nom. */
export function Brand({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-bold', className)}>
      <Image src="/logo.svg" alt="" width={size} height={size} unoptimized priority />
      Quincaillerie Pro
    </span>
  );
}
