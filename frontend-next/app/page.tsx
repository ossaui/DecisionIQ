'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PAGE_TO_PATH } from '@/lib/navigation';
import type { NavPage } from '@/types/decisioniq';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let target = '/overview';
    try {
      const stored = localStorage.getItem('diq_page') as NavPage | null;
      if (stored && PAGE_TO_PATH[stored]) target = PAGE_TO_PATH[stored];
    } catch {
      // localStorage can be unavailable in private mode. Use the default route.
    }
    router.replace(target);
  }, [router]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface">
      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant" role="status">
        Opening DecisionIQ…
      </p>
    </main>
  );
}
