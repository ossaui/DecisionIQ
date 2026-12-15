import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface p-6">
      <div className="diq-card max-w-lg flex flex-col gap-gutter-md">
        <span className="diq-pill bg-warning-container text-on-warning-container w-fit">404</span>
        <h1 className="font-headline text-headline-md">This page does not exist</h1>
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          The route is not part of the DecisionIQ workspace.
        </p>
        <Link href="/overview" className="diq-btn-primary w-fit">
          Open Overview
        </Link>
      </div>
    </main>
  );
}
