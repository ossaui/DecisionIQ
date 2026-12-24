'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth';
import { api } from '@/lib/api/client';
import { PAGE_TO_PATH, pageFromPathname } from '@/lib/navigation';
import type { ContextDetail, DatasetItem, NavPage, ProjectItem } from '@/types/decisioniq';

interface Toast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface WorkspaceContextValue {
  page: NavPage;
  setPage: (p: NavPage) => void;
  projects: ProjectItem[];
  datasets: DatasetItem[];
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  activeDatasetId: string | null;
  setActiveDatasetId: (id: string | null) => void;
  activeDataset: DatasetItem | null;
  activeVersionId: string | null;
  setActiveVersionId: (id: string | null) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  globalSearch: string;
  setGlobalSearch: (s: string) => void;
  contextDetail: ContextDetail | null;
  setContextDetail: (d: ContextDetail | null) => void;
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toasts: Toast[];
  pushToast: (type: Toast['type'], message: string) => void;
  refreshWorkspace: () => Promise<void>;
  analysisBusy: boolean;
  setAnalysisBusy: (b: boolean) => void;
  onboardingOpen: boolean;
  setOnboardingOpen: (b: boolean) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const router = useRouter();
  const { user } = useAuth();
  const selectionKey = `diq_dataset_id:${user?.id || "public"}`;
  const pathname = usePathname();
  const page = pageFromPathname(pathname);

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('proj_default');
  const [activeDatasetId, setActiveDatasetIdState] = useState<string | null>(null);
  const [activeDataset, setActiveDataset] = useState<DatasetItem | null>(null);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [themeReady, setThemeReady] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [contextDetail, setContextDetail] = useState<ContextDetail | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  // Read persisted state after mount. This avoids a server/client hydration mismatch.
  useEffect(() => {
    try {
      const storedTheme = localStorage.getItem('diq_theme');
      if (storedTheme === 'light' || storedTheme === 'dark') setTheme(storedTheme);
      const storedDataset = sessionStorage.getItem(selectionKey);
      if (storedDataset) setActiveDatasetIdState(storedDataset);
      if (!localStorage.getItem('diq_onboarded')) setOnboardingOpen(true);
    } catch {
      // localStorage can be unavailable in private mode.
    } finally {
      setThemeReady(true);
    }
  }, []);

  useEffect(() => {
    if (!themeReady) return;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('diq_theme', theme);
    } catch {
      // Ignore storage failures.
    }
  }, [theme, themeReady]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setContextOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const setPage = useCallback(
    (p: NavPage) => {
      try {
        localStorage.setItem('diq_page', p);
      } catch {
        // Ignore storage failures.
      }
      router.push(PAGE_TO_PATH[p]);
    },
    [router],
  );

  const setActiveDatasetId = useCallback((id: string | null) => {
    setActiveDatasetIdState(id);
    try {
      if (id) sessionStorage.setItem(selectionKey, id);
      else sessionStorage.removeItem(selectionKey);
    } catch {
      // Ignore storage failures.
    }
  }, [selectionKey]);

  const pushToast = useCallback((type: Toast['type'], message: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const [projList, dsList] = await Promise.all([api.listProjects(), api.listDatasets()]);
      setProjects(projList);
      setDatasets(dsList);
      const currentId =
        activeDatasetId && dsList.some((d) => d.id === activeDatasetId) ? activeDatasetId : null;
      if (currentId !== activeDatasetId) setActiveDatasetId(currentId);
      if (currentId) {
        const detail = await api.getDataset(currentId);
        setActiveDataset(detail);
        setActiveVersionId(detail.active_version_id || null);
      } else {
        setActiveDataset(null);
        setActiveVersionId(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      pushToast('error', `Workspace sync error: ${message}`);
    }
  }, [activeDatasetId, pushToast, setActiveDatasetId]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (!activeDatasetId) {
      setActiveDataset(null);
      return;
    }
    api
      .getDataset(activeDatasetId)
      .then((detail) => {
        setActiveDataset(detail);
        setActiveVersionId(detail.active_version_id || null);
      })
      .catch(() => setActiveDataset(null));
  }, [activeDatasetId]);

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  return (
    <WorkspaceContext.Provider
      value={{
        page,
        setPage,
        projects,
        datasets,
        activeProjectId,
        setActiveProjectId,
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
        setContextDetail,
        contextOpen,
        setContextOpen,
        commandOpen,
        setCommandOpen,
        toasts,
        pushToast,
        refreshWorkspace,
        analysisBusy,
        setAnalysisBusy,
        onboardingOpen,
        setOnboardingOpen,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
};
