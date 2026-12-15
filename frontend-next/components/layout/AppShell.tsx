'use client';
import React, { useState } from 'react';
import { CommandPalette, NAV_GROUPS } from '@/components/CommandPalette';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    page,
    setPage,
    datasets,
    activeDatasetId,
    setActiveDatasetId,
    activeDataset,
    activeVersionId,
    setActiveVersionId,
    theme,
    toggleTheme,
    globalSearch,
    setGlobalSearch,
    contextDetail,
    contextOpen,
    setContextOpen,
    setCommandOpen,
    toasts,
    pushToast,
    refreshWorkspace,
    analysisBusy,
    setAnalysisBusy,
    onboardingOpen,
    setOnboardingOpen,
  } = useWorkspace();

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);

  const toggleGroup = (g: string) => setCollapsedGroups((prev) => ({ ...prev, [g]: !prev[g] }));

  const handleRunAnalysis = async () => {
    if (!activeDatasetId) return;
    setAnalysisBusy(true);
    try {
      await api.analyzeDataset(activeDatasetId, false);
      await refreshWorkspace();
      pushToast('success', 'Full analytical pipeline completed.');
    } catch (err: any) {
      pushToast('error', `Analysis failed: ${err.message}`);
    } finally {
      setAnalysisBusy(false);
    }
  };

  const handleIndustrySwitch = async (ind: string) => {
    if (!activeDatasetId) return;
    try {
      await api.updateIndustry(activeDatasetId, ind);
      await refreshWorkspace();
      pushToast('info', `Switched adapter to ${ind}. Re-run pipeline or refresh pages to view updated domain KPIs.`);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded focus:bg-light-primary focus:text-light-on-primary"
      >
        Skip to content
      </a>
      {/* Sticky 56px Global Top Header matching DecisionIQ Precision */}
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-[1600px] mx-auto px-page-margin h-14 flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-md min-w-0">
            <button
              type="button"
              onClick={() => setSidebarMobileOpen((v) => !v)}
              className="lg:hidden p-1.5 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
              aria-label="Toggle navigation"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <button
              type="button"
              onClick={() => setPage('overview')}
              className="flex items-center gap-gutter-sm shrink-0"
            >
              <div className="w-8 h-8 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">analytics</span>
              </div>
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">DecisionIQ</span>
            </button>

            {/* Dataset Selector Pill */}
            <div className="hidden md:flex items-center gap-gutter-sm px-gutter-md py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="material-symbols-outlined text-[15px] text-light-secondary dark:text-dark-secondary">dataset</span>
              <select
                aria-label="Select dataset"
                value={activeDatasetId || ''}
                onChange={(e) => setActiveDatasetId(e.target.value || null)}
                className="bg-transparent font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface focus:outline-none max-w-[240px]"
              >
                {datasets.length === 0 && <option value="">No dataset loaded</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.id} className="bg-white dark:bg-dark-surface-container">
                    {d.name} ({d.row_count.toLocaleString()}×{d.column_count})
                  </option>
                ))}
              </select>
              {activeDataset?.is_demo && (
                <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                  DEMO
                </span>
              )}
            </div>

            {/* Version Selector */}
            {activeDataset?.versions && activeDataset.versions.length > 0 && (
              <select
                aria-label="Dataset version"
                value={activeVersionId || ''}
                onChange={(e) => setActiveVersionId(e.target.value)}
                className="hidden xl:block px-gutter-sm py-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm"
              >
                {activeDataset.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version_number} ({v.row_count.toLocaleString()} rows)
                  </option>
                ))}
              </select>
            )}

            {/* Industry Adapter Switcher */}
            {activeDataset && (
              <select
                aria-label="Industry adapter"
                value={activeDataset.industry}
                onChange={(e) => handleIndustrySwitch(e.target.value)}
                className="hidden lg:block px-gutter-sm py-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md"
              >
                <option value="generic">Generic</option>
                <option value="retail">Retail</option>
                <option value="banking">Banking</option>
                <option value="manufacturing">Manufacturing</option>
              </select>
            )}
          </div>

          <div className="flex items-center gap-gutter-sm">
            {/* Global Search / Command Palette Trigger */}
            <div className="hidden sm:flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="material-symbols-outlined text-[16px] text-light-outline">search</span>
              <input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search columns..."
                className="bg-transparent text-body-sm w-32 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className="font-mono text-mono-sm px-1.5 py-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant"
                title="Command Palette (Ctrl+K)"
              >
                Ctrl+K
              </button>
            </div>

            {activeDatasetId && (
              <button type="button" onClick={handleRunAnalysis} disabled={analysisBusy} className="diq-btn-secondary py-1.5 px-3 text-label-md">
                <span className="material-symbols-outlined text-[16px]">{analysisBusy ? 'sync' : 'play_arrow'}</span>
                <span className="hidden md:inline">{analysisBusy ? 'Analyzing...' : 'Run Pipeline'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPage('datasets')}
              className="diq-btn-primary py-1.5 px-3 text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]">upload_file</span>
              <span className="hidden sm:inline">Upload Data</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title="Toggle dark/light theme"
              aria-label="Toggle dark or light theme"
              className="p-2 rounded border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
            >
              <span className="material-symbols-outlined text-[18px]">{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span>
            </button>

            <button
              type="button"
              onClick={() => setContextOpen(!contextOpen)}
              title="Toggle context inspector panel"
              aria-label="Toggle context and evidence panel"
              aria-expanded={contextOpen}
              className={`p-2 rounded border border-light-outline-variant dark:border-dark-outline-variant ${
                contextOpen ? 'bg-light-primary text-light-on-primary' : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">dock_to_left</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Body: Persistent Left Sidebar + Content + Optional Context Panel */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto flex">
        {sidebarMobileOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setSidebarMobileOpen(false)}
            className="fixed inset-0 top-14 z-30 bg-black/30 lg:hidden"
          />
        )}
        <aside
          aria-label="Primary navigation"
          className={`${
            sidebarMobileOpen ? 'fixed inset-y-14 left-0 z-40 block' : 'hidden'
          } lg:block w-64 shrink-0 border-r border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg overflow-y-auto`}
        >
          <div className="flex flex-col gap-gutter-lg">
            {NAV_GROUPS.map((grp) => {
              const isCollapsed = !!collapsedGroups[grp.group];
              return (
                <div key={grp.group} className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.group)}
                    aria-expanded={!isCollapsed}
                    className="flex items-center justify-between px-2 py-1 text-label-sm font-label uppercase tracking-wider text-light-outline dark:text-dark-outline hover:text-light-on-surface"
                  >
                    <span>{grp.group}</span>
                    <span className="material-symbols-outlined text-[15px]">{isCollapsed ? 'expand_more' : 'expand_less'}</span>
                  </button>
                  {!isCollapsed &&
                    grp.items.map((item) => {
                      const active = page === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setPage(item.id);
                            setSidebarMobileOpen(false);
                          }}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center gap-gutter-sm px-2.5 py-2 rounded text-left font-label text-label-md transition-colors duration-state-change ${
                            active
                              ? 'bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary border-l-2 border-light-primary dark:border-dark-primary'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high hover:text-light-on-surface'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </aside>

        <main id="main-content" className="flex-1 min-w-0 px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
          {activeDataset?.is_demo && (
            <div className="flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-sm rounded-md bg-warning-container/70 text-on-warning-container border border-warning/30">
              <div className="flex items-center gap-gutter-sm text-body-sm">
                <span className="material-symbols-outlined text-[18px]">science</span>
                <span>
                  <strong>Demo Mode Active:</strong> Exploring isolated sample workspace <strong>{activeDataset.name}</strong>. Real user uploads are stored separately.
                </span>
              </div>
              <button type="button" onClick={() => setPage('datasets')} className="font-label text-label-md underline shrink-0">
                Upload Own Dataset
              </button>
            </div>
          )}

          {children}
        </main>

        {/* Collapsible Context Drawer */}
        {contextOpen && (
          <aside className="hidden xl:flex w-80 shrink-0 border-l border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex-col gap-gutter-lg">
            <div className="flex items-center justify-between pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 className="font-title text-title-md">Context & Evidence</h2>
              <button type="button" onClick={() => setContextOpen(false)} className="p-1 rounded hover:bg-light-surface-container-low">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            {contextDetail ? (
              <div className="flex flex-col gap-gutter-md">
                <div>
                  <div className="font-title text-title-md text-light-primary dark:text-dark-primary">{contextDetail.title}</div>
                  {contextDetail.subtitle && <p className="text-body-sm text-light-on-surface-variant mt-1">{contextDetail.subtitle}</p>}
                </div>
                {contextDetail.methodology && (
                  <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                    <div className="font-label text-label-sm uppercase text-light-outline mb-1">Methodology</div>
                    <p className="text-body-sm">{contextDetail.methodology}</p>
                  </div>
                )}
                {contextDetail.evidence && contextDetail.evidence.length > 0 && (
                  <div>
                    <div className="font-label text-label-sm uppercase text-light-outline mb-1">Supporting Evidence</div>
                    <ul className="list-disc pl-4 space-y-1 text-body-sm">
                      {contextDetail.evidence.map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {contextDetail.nextAction && (
                  <button
                    type="button"
                    onClick={() => setPage(contextDetail.nextAction!.page)}
                    className="diq-btn-primary w-full"
                  >
                    {contextDetail.nextAction.label}
                  </button>
                )}
              </div>
            ) : (
              <div className="text-body-sm text-light-on-surface-variant space-y-3">
                <p>Select any metric, correlation cell, anomaly card, or column to inspect its statistical methodology and supporting evidence.</p>
                {activeDataset && (
                  <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container space-y-2">
                    <div className="font-label text-label-md">Active Dataset</div>
                    <div className="font-mono text-mono-sm">{activeDataset.name}</div>
                    <div className="flex items-center justify-between text-body-sm">
                      <span>Adapter</span>
                      <StatusBadge status="computed" text={activeDataset.industry} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* First-Launch Onboarding Modal */}
      {onboardingOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-card-pad shadow-xl flex flex-col gap-gutter-lg">
            <div className="flex items-start justify-between">
              <div>
                <span className="diq-pill bg-success-container text-on-success-container mb-2">From Untrusted Data to Trusted Decisions</span>
                <h2 className="font-headline text-headline-md">Welcome to DecisionIQ</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem('diq_onboarded', '1');
                  setOnboardingOpen(false);
                }}
                className="p-1 rounded hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <p className="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              DecisionIQ guides you through an evidence-grounded analytical lifecycle: <strong>Upload → Understand → Validate → Analyze → Predict → Decide → Report</strong>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="font-label text-label-md text-light-primary">1. Data Trust</div>
                <p className="text-body-sm mt-1">Schema inference, contextual business validation, and reversible cleaning.</p>
              </div>
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="font-label text-label-md text-light-secondary">2. Predictive ML</div>
                <p className="text-body-sm mt-1">Feasibility-gated training, leak-free pipelines, forecasting, and SHAP/PDP.</p>
              </div>
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="font-label text-label-md text-warning">3. Decision Studio</div>
                <p className="text-body-sm mt-1">LP optimization, Monte Carlo scenarios, and reliability trust gates.</p>
              </div>
            </div>
            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem('diq_onboarded', '1');
                  setOnboardingOpen(false);
                  setPage('datasets');
                }}
                className="diq-btn-primary"
              >
                Load Sample or Upload Dataset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-gutter-lg py-gutter-md rounded-md shadow-md border text-body-sm font-label ${
              t.type === 'error'
                ? 'bg-light-error-container text-light-on-error-container border-light-error'
                : t.type === 'success'
                  ? 'bg-success-container text-on-success-container border-success'
                  : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high border-light-outline-variant'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>

      <CommandPalette />
    </div>
  );
};
