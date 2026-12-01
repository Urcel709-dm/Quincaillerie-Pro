import Link from 'next/link';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" className="text-xl font-bold">
        Quincaillerie Pro
      </Link>
      {children}
    </main>
  );
}
