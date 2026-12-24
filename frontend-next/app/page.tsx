'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/overview/');
  }, [router]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface">
      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant" role="status">
        Opening DecisionIQ…
      </p>
    </main>
  );
}
