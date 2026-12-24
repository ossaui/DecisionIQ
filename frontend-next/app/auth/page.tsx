'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/providers/auth';

export default function AuthPage() {
  const { user, authenticate } = useAuth();
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (user) router.replace('/datasets/'); }, [user, router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await authenticate(email, password, register); router.replace('/datasets/'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen flex flex-col items-center px-5 py-8 justify-center">
      <div className="w-full max-w-[450px]">
        <Link href="/overview/" className="diq-brand mb-8 inline-flex"><span className="diq-brand-mark material-symbols-outlined text-[22px]">query_stats</span> DecisionIQ</Link>
        <section className="diq-card !p-7 sm:!p-9 diq-page-enter">
          <div className="w-12 h-12 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-light-primary flex items-center justify-center mb-5">
            <span className="material-symbols-outlined text-[27px]" aria-hidden="true">lock</span>
          </div>
          <h1 className="font-headline text-headline-lg">{register ? 'Create your workspace' : 'Welcome back'}</h1>
          <p className="text-body-md text-light-on-surface-variant mt-2 mb-6">Sign in to upload, manage, and revisit your personal datasets.</p>
          <div className="flex gap-1 p-1 bg-light-surface-container dark:bg-dark-surface-container rounded-lg mb-6">
            {[false, true].map(mode => <button key={String(mode)} type="button" disabled={busy} aria-pressed={register === mode} onClick={() => { setRegister(mode); setError(''); setPassword(''); }} className={`flex-1 py-2 rounded-md font-label text-label-md transition-colors ${register === mode ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'}`}>{mode ? 'Sign up' : 'Sign in'}</button>)}
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div><label htmlFor="email" className="block font-label text-label-md mb-2">Email address</label>
              <input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-lg px-3 py-3 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant" /></div>
            <div><label htmlFor="password" className="block font-label text-label-md mb-2">Password</label>
              <div className="relative"><input id="password" type={showPassword ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" className="w-full rounded-lg px-3 py-3 pr-12 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant" />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant" onClick={() => setShowPassword(v => !v)}><span className="material-symbols-outlined">{showPassword ? 'visibility_off' : 'visibility'}</span></button></div>
              {register && <p className="text-body-sm text-light-on-surface-variant mt-2">At least 12 characters. Use a unique password.</p>}</div>
            {error && <p role="alert" className="text-body-sm text-red-400 rounded-lg bg-red-500/10 border border-red-500/20 p-3">{error}</p>}
            <button type="submit" disabled={busy} className="diq-btn-primary w-full justify-center !py-3">{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}<span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_forward</span></button>
          </form>
          <div className="mt-6 pt-5 border-t border-light-outline-variant dark:border-dark-outline-variant text-body-sm text-light-on-surface-variant flex gap-2 items-start"><span className="material-symbols-outlined text-light-primary text-[18px]" aria-hidden="true">shield_lock</span><span>Personal datasets are scoped to your account. Public samples remain available without signing in.</span></div>
        </section>
        <Link href="/overview/" className="flex justify-center items-center gap-2 text-body-sm text-light-on-surface-variant mt-6 hover:text-light-primary"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span> Explore public workspaces</Link>
      </div>
    </main>
  );
}
