'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CommandPalette } from '@/components/CommandPalette';
import { AI_ANALYST_NAV_ITEM, NAV_GROUPS } from '@/lib/navigation';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useAuth } from '@/providers/auth';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '@/providers/workspace';
import type { NavPage } from '@/types/decisioniq';

const groupIcons: Record<string, string> = {
  Workspace: 'grid_view', 'Data Trust': 'verified_user', Analytics: 'monitoring',
  Predictive: 'model_training', Decision: 'tune', Resources: 'folder_open',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    page, setPage, datasets, activeDatasetId, setActiveDatasetId, activeDataset,
    activeVersionId, setActiveVersionId, theme, toggleTheme, globalSearch, setGlobalSearch,
    contextDetail, contextOpen, setContextOpen, setCommandOpen, toasts, pushToast,
    refreshWorkspace, analysisBusy, setAnalysisBusy, onboardingOpen, setOnboardingOpen,
  } = useWorkspace();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const router = useRouter();
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const activeGroup = NAV_GROUPS.find((group) => group.items.some((item) => item.id === page));
  const analystActive = page === AI_ANALYST_NAV_ITEM.id;
  const activeItem = analystActive ? AI_ANALYST_NAV_ITEM : activeGroup?.items.find((item) => item.id === page);

  const navigate = (id: NavPage) => {
    if (!user && (id === 'datasets' || id === 'projects')) router.push('/auth/');
    else setPage(id);
    setOpenGroup(null);
    setMobileOpen(false);
    if (id !== page) setContextOpen(false);
  };

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) setOpenGroup(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  useEffect(() => {
    setOpenGroup(null);
    setMobileOpen(false);
  }, [page]);

  const dismissOnboarding = () => {
    try { localStorage.setItem('diq_onboarded', '1'); } catch { /* private mode */ }
    setOnboardingOpen(false);
  };

  const handleRunAnalysis = async () => {
    if (!activeDatasetId || activeDataset?.is_demo || analysisBusy) return;
    setAnalysisBusy(true);
    try {
      await api.analyzeDataset(activeDatasetId, false);
      await refreshWorkspace();
      await queryClient.invalidateQueries();
      pushToast('success', 'Full analytical pipeline completed.');
    } catch (err: any) {
      pushToast('error', `Analysis failed: ${err.message}`);
    } finally {
      setAnalysisBusy(false);
    }
  };

  const handleIndustrySwitch = async (industry: string) => {
    if (!activeDatasetId) return;
    try {
      await api.updateIndustry(activeDatasetId, industry);
      await refreshWorkspace();
      await queryClient.invalidateQueries();
      pushToast('info', `Switched adapter to ${industry}. Re-run the pipeline for updated domain KPIs.`);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const handleClearDataset = async () => {
    if (!activeDatasetId) return;
    // Clear is a navigation action, not permanent deletion.
    setActiveDatasetId(null);
    setActiveVersionId(null);
    queryClient.clear();
  };

  const signOut = async () => {
    setSigningOut(true);
    try { await logout(); }
    catch { pushToast('error', 'Could not revoke your session. Check your connection and try again.'); }
    finally { setSigningOut(false); }
  };


  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded focus:bg-light-primary focus:text-light-on-primary">Skip to content</a>
      <header className="diq-topbar">
        <div className="diq-topbar-inner">
          <button type="button" onClick={() => navigate('overview')} className="diq-brand shrink-0" aria-label="DecisionIQ overview">
            <span className="diq-brand-mark material-symbols-outlined text-[22px]" aria-hidden="true">query_stats</span>
            DecisionIQ
          </button>
          <div ref={navRef} className="diq-nav" aria-label="Primary navigation">
            {NAV_GROUPS.map((group) => {
              const isActive = activeGroup?.group === group.group;
              const isOpen = openGroup === group.group;
              return (
                <div className="relative" key={group.group}>
                  <button type="button" aria-expanded={isOpen} aria-controls={`nav-${group.group.replace(/ /g, '-')}`} className={`diq-nav-item ${isActive ? 'is-active' : ''}`} onClick={() => setOpenGroup(isOpen ? null : group.group)}>
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{groupIcons[group.group]}</span>
                    {group.group}
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">expand_more</span>
                  </button>
                  {isOpen && (
                    <div id={`nav-${group.group.replace(/ /g, '-')}`} className="diq-menu">
                      {group.items.map((item) => (
                        <button key={item.id} type="button" aria-current={page === item.id ? 'page' : undefined} className="diq-menu-item" onClick={() => navigate(item.id)}>
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{item.icon}</span>
                          <span>{item.label}</span>
                          {page === item.id && <span className="material-symbols-outlined text-[15px] ml-auto" aria-hidden="true">check</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="diq-header-actions ml-auto flex items-center gap-2">
            <button type="button" onClick={() => navigate(AI_ANALYST_NAV_ITEM.id)} className="diq-analyst-button" aria-label={AI_ANALYST_NAV_ITEM.label} aria-current={analystActive ? 'page' : undefined} title="Open AI Analyst">
              <span className="material-symbols-outlined text-[18px] diq-analyst-icon" aria-hidden="true">{AI_ANALYST_NAV_ITEM.icon}</span>
              <span className="diq-analyst-label">{AI_ANALYST_NAV_ITEM.label}</span>
            </button>
            <div className="relative">
              <button type="button" className="diq-icon-button" aria-label={user ? 'Account menu' : 'Sign in'} title={user?.email || 'Sign in'} aria-expanded={user ? accountOpen : undefined} onClick={() => user ? setAccountOpen(v => !v) : router.push('/auth/')}>
                {user ? <span className="w-6 h-6 rounded-full bg-light-primary text-light-on-primary grid place-items-center text-label-md font-bold">{user.email[0].toUpperCase()}</span> : <span className="material-symbols-outlined text-[20px]">person</span>}
              </button>
              {user && accountOpen && <div className="diq-menu !left-auto right-0 min-w-[245px]">
                <div className="p-3 max-w-[280px]"><p className="text-label-sm text-light-on-surface-variant">Signed in as</p><p className="text-body-sm break-all mt-1">{user.email}</p></div>
                <button type="button" className="diq-menu-item" onClick={() => { setAccountOpen(false); navigate('datasets'); }}><span className="material-symbols-outlined text-[18px]">folder</span> My datasets</button>
                <button type="button" disabled={signingOut} className="diq-menu-item" onClick={signOut}><span className="material-symbols-outlined text-[18px]">logout</span>{signingOut ? 'Signing out…' : 'Logout'}</button>
              </div>}
            </div>
            <button type="button" onClick={() => setCommandOpen(true)} className="diq-icon-button" title="Search commands (Ctrl+K)" aria-label="Open command palette">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">search</span>
            </button>
            <button type="button" onClick={toggleTheme} className="diq-icon-button diq-theme-toggle" title="Toggle theme" aria-label="Toggle dark or light theme">
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span>
            </button>
            <button type="button" onClick={() => setContextOpen(!contextOpen)} title="Context & evidence" aria-label="Toggle context and evidence panel" aria-expanded={contextOpen} className="diq-icon-button">
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">dock_to_left</span>
            </button>
            <button ref={menuButton} type="button" onClick={() => setMobileOpen((v) => !v)} aria-expanded={mobileOpen} aria-controls="mobile-navigation" aria-label="Toggle navigation" className="diq-icon-button diq-mobile-menu-button">
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">{mobileOpen ? 'close' : 'menu'}</span>
            </button>
          </div>
        </div>
      </header>
      {mobileOpen && (
        <>
          <button type="button" aria-label="Close navigation" onClick={() => { setMobileOpen(false); menuButton.current?.focus(); }} className="fixed inset-0 z-30 bg-black/50 min-[1280px]:hidden" />
          <nav id="mobile-navigation" className="diq-drawer min-[1280px]:hidden !left-3 !right-auto" aria-label="All workspace modules">
            <div className="flex items-center justify-between pb-4">
              <h2 className="font-title text-title-md">Workspace modules</h2>
              <button type="button" className="diq-icon-button" aria-label="Close navigation" onClick={() => { setMobileOpen(false); menuButton.current?.focus(); }}><span className="material-symbols-outlined" aria-hidden="true">close</span></button>
            </div>
            <button type="button" className="diq-menu-item mb-4" aria-current={analystActive ? 'page' : undefined} onClick={() => navigate(AI_ANALYST_NAV_ITEM.id)}><span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">{AI_ANALYST_NAV_ITEM.icon}</span>{AI_ANALYST_NAV_ITEM.label}</button>
            {NAV_GROUPS.map((group) => <section key={group.group} className="mb-4">
              <p className="text-label-sm uppercase tracking-wider text-light-outline px-3 py-2">{group.group}</p>
              {group.items.map((item) => <button key={item.id} type="button" onClick={() => navigate(item.id)} className="diq-menu-item" aria-current={page === item.id ? 'page' : undefined}><span className="material-symbols-outlined text-[18px]" aria-hidden="true">{item.icon}</span>{item.label}</button>)}
            </section>)}
            <button type="button" onClick={toggleTheme} className="diq-btn-secondary w-full"><span className="material-symbols-outlined" aria-hidden="true">{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span> Switch theme</button>
          </nav>
        </>
      )}
      <main id="main-content" className="diq-content flex-1">
        <div className="diq-workspacebar">
          <div className="flex items-center gap-2 text-body-sm min-w-0">
            <span className="material-symbols-outlined text-[17px] text-light-primary" aria-hidden="true">dataset</span>
            <select aria-label="Select dataset" value={activeDatasetId || ''} onChange={(e) => setActiveDatasetId(e.target.value || null)}>
              <option value="">No dataset loaded</option>
              {datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.row_count.toLocaleString()}×{d.column_count})</option>)}
            </select>
            {activeDatasetId && (
              <button
                type="button"
                onClick={handleClearDataset}
                aria-label="Clear active dataset"
                title="Clear active dataset"
                className="diq-btn-secondary !px-2 !py-1 text-label-sm"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
                Clear
              </button>
            )}
            {activeDataset?.is_demo && <StatusBadge status="warning" text="Read-only sample" />}
          </div>
          {!!activeDataset?.versions?.length && <select aria-label="Dataset version" value={activeVersionId || ''} onChange={(e) => setActiveVersionId(e.target.value)}>
            {activeDataset.versions.map((v) => <option key={v.id} value={v.id}>v{v.version_number} · {v.row_count.toLocaleString()} rows</option>)}
          </select>}
          {activeDataset && <select aria-label="Industry adapter" value={activeDataset.industry} disabled={activeDataset.is_demo} onChange={(e) => handleIndustrySwitch(e.target.value)}>
            {['generic', 'retail', 'banking', 'manufacturing'].map((industry) => <option key={industry} value={industry}>{industry.charAt(0).toUpperCase() + industry.slice(1)}</option>)}
          </select>}
          <div className="flex items-center flex-wrap gap-2 sm:ml-auto">
            {page === 'explorer' && <input value={globalSearch} onChange={(e) => setGlobalSearch(e.target.value)} placeholder="Filter columns…" aria-label="Search columns" />}
            {activeDatasetId && !activeDataset?.is_demo && <button type="button" onClick={handleRunAnalysis} disabled={analysisBusy} className="diq-btn-secondary text-label-md">
              <span className={`material-symbols-outlined text-[16px] ${analysisBusy ? 'animate-spin' : ''}`} aria-hidden="true">{analysisBusy ? 'sync' : 'play_arrow'}</span>
              {analysisBusy ? 'Analyzing…' : 'Run pipeline'}
            </button>}
            {page !== 'overview' && <button type="button" onClick={() => navigate('datasets')} className="diq-btn-secondary text-label-md"><span className="material-symbols-outlined text-[16px]" aria-hidden="true">upload_file</span>Upload data</button>}
          </div>
        </div>
        {page !== 'overview' && <div className="flex items-center gap-2 text-label-md text-light-on-surface-variant mb-4">
          <button type="button" onClick={() => navigate('overview')} className="hover:text-light-primary">Workspace</button>
          {activeGroup && <><span className="material-symbols-outlined text-[14px]" aria-hidden="true">chevron_right</span>{activeGroup.group}</>}
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">chevron_right</span><span className="text-light-on-surface">{activeItem?.label}</span>
        </div>}
        {onboardingOpen && page !== 'overview' && <div className="diq-card !p-3 flex items-center justify-between gap-3 mb-5 text-body-sm">
          <span>Start by uploading your dataset or exploring an isolated sample.</span>
          <div className="flex gap-2"><button type="button" className="diq-btn-secondary" onClick={() => { dismissOnboarding(); navigate('datasets'); }}>Get started</button><button className="diq-icon-button" type="button" aria-label="Dismiss introduction" onClick={dismissOnboarding}><span className="material-symbols-outlined" aria-hidden="true">close</span></button></div>
        </div>}
        <div className="diq-page-enter" key={page}>{children}</div>
      </main>

      {contextOpen && <aside className="diq-drawer" aria-label="Context and evidence">
        <div className="flex items-center justify-between mb-5 pb-4 border-b border-light-outline-variant">
          <h2 className="font-title text-title-md">Context & evidence</h2>
          <button type="button" onClick={() => setContextOpen(false)} aria-label="Close context panel" className="diq-icon-button"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span></button>
        </div>
        {contextDetail ? <div className="space-y-5">
          <div><h3 className="font-headline text-headline-md">{contextDetail.title}</h3>{contextDetail.subtitle && <p className="text-body-sm text-light-on-surface-variant mt-1">{contextDetail.subtitle}</p>}</div>
          {contextDetail.methodology && <div className="diq-card !p-4"><h4 className="text-label-md text-light-primary mb-2">Methodology</h4><p className="text-body-sm break-words">{contextDetail.methodology}</p></div>}
          {!!contextDetail.evidence?.length && <div><h4 className="text-label-md text-light-primary mb-2">Supporting evidence</h4><ul className="list-disc pl-4 space-y-2 text-body-sm break-words">{contextDetail.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
          {contextDetail.nextAction && <button type="button" onClick={() => navigate(contextDetail.nextAction!.page)} className="diq-btn-primary w-full">{contextDetail.nextAction.label}</button>}
        </div> : <div className="space-y-4 text-body-sm text-light-on-surface-variant">
          <p>Select a metric, correlation cell or column to inspect the underlying evidence.</p>
          {activeDataset && <div className="diq-card !p-4 space-y-2"><h3 className="font-title text-title-md text-light-on-surface">{activeDataset.name}</h3><p>{activeDataset.row_count.toLocaleString()} rows · {activeDataset.column_count} columns</p><StatusBadge status="computed" text={activeDataset.industry} /></div>}
        </div>}
      </aside>}

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm px-2" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`diq-page-enter px-4 py-3 rounded-xl shadow-xl border text-body-sm font-label ${t.type === 'error' ? 'bg-light-error-container text-light-on-error-container border-light-error' : t.type === 'success' ? 'bg-success-container text-on-success-container border-success/40' : 'bg-light-surface-container-lowest border-light-outline-variant'}`}>{t.message}</div>)}
      </div>
      <CommandPalette />
    </div>
  );
};
